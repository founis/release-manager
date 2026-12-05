// Cloud sync with the business's own database (Supabase, table "cases").
// Each case is stored whole; the newest edit wins. Deletions are kept as a flag so
// another device cannot bring a deleted case back.
import { state, setCfg, replaceAll, refresh, setPushHook, setProductsHook } from './store.js';
import { fromLegacy } from './model.js';
import { nowIso } from './util.js';

export const cloud = { status: 'off', error: '' };

export const configured = () => !!(state.cfg.cloudUrl && state.cfg.cloudKey);
const base = () => state.cfg.cloudUrl.replace(/\/+$/, '');

function setStatus(s, error = '') {
  if (cloud.status !== s || cloud.error !== error) {
    cloud.status = s;
    cloud.error = error;
    refresh();
  }
}

// ---------- Sign-in (used once the database requires a password) ----------

async function authCall(path, body) {
  const res = await fetch(base() + '/auth/v1/' + path, {
    method: 'POST',
    headers: { apikey: state.cfg.cloudKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error_description || data.msg || data.message || 'שגיאה ' + res.status);
  return data;
}

function keepSession(d) {
  setCfg({
    session: {
      access_token: d.access_token,
      refresh_token: d.refresh_token,
      expires_at: d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600),
      email: d.user?.email || state.cfg.session?.email || '',
    },
  });
}

export async function signIn(email, password) {
  keepSession(await authCall('token?grant_type=password', { email, password }));
  return pull();
}

export async function signUp(email, password) {
  const d = await authCall('signup', { email, password });
  if (d.access_token) keepSession(d);
  return d;
}

export function signOut() {
  setCfg({ session: null });
  setStatus('login');
}

async function token() {
  const s = state.cfg.session;
  if (!s) return state.cfg.cloudKey;
  if (s.expires_at * 1000 - 60000 > Date.now()) return s.access_token;
  try {
    keepSession(await authCall('token?grant_type=refresh_token', { refresh_token: s.refresh_token }));
    return state.cfg.session.access_token;
  } catch {
    setCfg({ session: null });
    return state.cfg.cloudKey;
  }
}

async function headers(extra = {}) {
  return {
    apikey: state.cfg.cloudKey,
    Authorization: 'Bearer ' + (await token()),
    'Content-Type': 'application/json',
    ...extra,
  };
}

// ---------- Sync ----------

const toRow = (c) => ({ id: c.id, data: c, updated_at: c.updated_at, deleted: !!c.deleted });

async function upsert(cases) {
  if (!cases.length) return;
  const res = await fetch(base() + '/rest/v1/cases', {
    method: 'POST',
    headers: await headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(cases.map(toRow)),
  });
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('login'), { login: true });
  if (!res.ok) throw new Error('שמירה בענן נכשלה (' + res.status + ')');
}

let pushTimer = null;
const queue = new Map();
setPushHook((c) => {
  if (!configured()) return;
  queue.set(c.id, c);
  clearTimeout(pushTimer);
  pushTimer = setTimeout(flush, 400);
});

async function flush() {
  const batch = [...queue.values()];
  queue.clear();
  try {
    await upsert(batch);
    setCfg({ lastSync: new Date().toISOString() });
    setStatus('ok');
  } catch (e) {
    // Not lost: the next pull sees the local copy is newer and sends it again.
    setStatus(e.login ? 'login' : 'err', e.message);
  }
}

// Timestamps come back from the database as "+00:00" and from the browser as "Z",
// so they are compared as moments, never as text.
const stamp = (c) => Date.parse(c && c.updated_at) || 0;

let pulling = false;
export async function pull() {
  if (!configured() || state.cfg.demo || pulling) return false;
  pulling = true;
  try {
    // 1. Everything that needs the network is fetched first.
    const res = await fetch(base() + '/rest/v1/cases?select=id,data,updated_at,deleted&limit=10000&order=updated_at.desc', {
      headers: await headers(),
    });
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error('login'), { login: true });
    if (!res.ok) throw new Error('הענן לא עונה (' + res.status + ')');
    const rows = await res.json();
    const legacy = state.cfg.legacyCloudDone ? null : await legacyCloudCases();

    // 2. Then the merge runs in one go against the list as it is NOW, so a lead
    //    saved while the request was on its way is kept.
    const local = new Map(state.cases.map((c) => [c.id, c]));
    const merged = new Map();
    const toSend = [];
    for (const r of rows) {
      const remote = { ...r.data, id: r.id, updated_at: r.updated_at, deleted: !!r.deleted };
      const mine = local.get(r.id);
      if (mine && stamp(mine) > stamp(remote)) {
        merged.set(r.id, mine);
        toSend.push(mine);
      } else merged.set(r.id, remote);
      local.delete(r.id);
    }
    for (const c of local.values()) {
      merged.set(c.id, c);
      toSend.push(c);
    }
    for (const c of legacy || []) {
      if (merged.has(c.id)) continue;
      merged.set(c.id, c);
      toSend.push(c);
    }
    const list = [...merged.values()].sort((a, b) => (b.entered_at || '').localeCompare(a.entered_at || ''));
    replaceAll(list);

    // 3. Local-only and newer cases go up. If this fails they stay newer here and go next time.
    await upsert(toSend);
    // 4. The products list, on its own: if it fails, the cases are still synced.
    try {
      await syncProducts();
    } catch {
      // stays on this device; the next sync tries again
    }
    if (legacy) setCfg({ legacyCloudDone: true });
    setCfg({ lastSync: new Date().toISOString() });
    setStatus('ok');
    return true;
  } catch (e) {
    setStatus(e.login ? 'login' : 'err', e.message);
    return false;
  } finally {
    pulling = false;
  }
}

// ---------- Products (table "settings", row "products") ----------
// The whole list travels as one value and the newest list wins, so a deleted product
// stays deleted. A device that never changed its list has no stamp, and an empty list
// without a stamp never goes up: a new phone cannot wipe the list.

const PRODUCTS_ROW = 'products';
const listOf = (row) => (row && row.data && Array.isArray(row.data.products) ? row.data.products : []);

async function upsertProducts() {
  if (!state.cfg.productsAt) setCfg({ productsAt: nowIso() });
  const res = await fetch(base() + '/rest/v1/settings', {
    method: 'POST',
    headers: await headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify([{ id: PRODUCTS_ROW, data: { products: state.cfg.products || [] }, updated_at: state.cfg.productsAt }]),
  });
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('login'), { login: true });
  if (!res.ok) throw new Error('שמירת המוצרים בענן נכשלה (' + res.status + ')');
}

function takeCloudList(row) {
  setCfg({ products: listOf(row), productsAt: row.updated_at });
  refresh();
}

async function syncProducts() {
  const res = await fetch(base() + '/rest/v1/settings?select=id,data,updated_at&id=eq.' + PRODUCTS_ROW, { headers: await headers() });
  if (!res.ok) return; // no table or no access yet: the list stays on this device
  const row = (await res.json())[0];
  const mine = state.cfg.products || [];
  const at = Date.parse(state.cfg.productsAt) || 0;
  if (!row) {
    if (at || mine.length) await upsertProducts();
    return;
  }
  const cloudAt = Date.parse(row.updated_at) || 0;
  if (!at) {
    // First sync on this device. Products typed here before syncing join the cloud list.
    const theirs = listOf(row);
    const extra = mine.filter((p) => p && p.id && !theirs.some((t) => t.id === p.id || t.name === p.name));
    if (!extra.length) return takeCloudList(row);
    setCfg({ products: [...theirs, ...extra], productsAt: nowIso() });
    refresh();
    await upsertProducts();
    return;
  }
  if (cloudAt > at) return takeCloudList(row);
  if (at > cloudAt) await upsertProducts();
}

let productsTimer = null;
setProductsHook(() => {
  if (!configured()) return;
  clearTimeout(productsTimer);
  productsTimer = setTimeout(async () => {
    try {
      await upsertProducts();
      setStatus('ok');
    } catch (e) {
      // Not lost: the list here is newer, so the next sync sends it again.
      setStatus(e.login ? 'login' : 'err', e.message);
    }
  }, 400);
});

// The old version kept customers in the "clients" table. They are read once and
// carried over; the old table itself is left untouched. Clients that were deleted
// in the old version stay deleted.
async function legacyCloudCases() {
  try {
    const res = await fetch(base() + '/rest/v1/clients?select=*&limit=5000', { headers: await headers() });
    if (!res.ok) return null; // try again next time
    const gone = new Set(state.cfg.legacyDeleted || []);
    return (await res.json())
      .filter((r) => !gone.has(r.id))
      .map((r) =>
        fromLegacy({
          id: r.id, name: r.name, phone: r.phone, service: r.service, release: r.release_date,
          amount: r.amount, pay: r.pay, paidAmount: r.paid_amount, notes: r.notes, status: r.status,
          created: r.created, releasedOn: r.released_on, paidOn: r.paid_on, updated_at: r.updated_at,
        })
      );
  } catch {
    return null; // try again next time
  }
}

export function connect(url, key) {
  setCfg({ cloudUrl: url.trim(), cloudKey: key.trim() });
  return pull();
}

// Link that connects another device: #connect=base64(url|key)
export function connectLink() {
  const code = btoa(unescape(encodeURIComponent(state.cfg.cloudUrl + '|' + state.cfg.cloudKey)));
  return location.origin + location.pathname + '#connect=' + encodeURIComponent(code);
}
export function readConnectCode(text) {
  const m = String(text).match(/connect=([^&\s]+)/);
  const code = m ? m[1] : String(text).trim();
  const [url, key] = decodeURIComponent(escape(atob(decodeURIComponent(code)))).split('|');
  if (!url || !key) throw new Error('bad code');
  return { url, key };
}
