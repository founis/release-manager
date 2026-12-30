// Cloud sync with the business's own database (Supabase, table "cases").
// Each case is stored whole; the newest edit wins. Deletions are kept as a flag so
// another device cannot bring a deleted case back.
import { state, setCfg, replaceAll, putMany, refresh, setPushHook, setProductsHook, currentSession, setNumbers } from './store.js';
import { fromLegacy } from './model.js';
import { nowIso } from './util.js';
import { applyInbox, healForms } from './inbox.js';
import { mergeDebts, rowOf, setDebtHook } from './debts.js';
import { CLOUD_URL, CLOUD_KEY, authCall, sessionFrom, roleOf, LIN_SESSION_KEY } from './backend.js';

export const cloud = { status: 'off', error: '' };
// Nothing is asked from the database until the second step of the sign-in is done (js/verify.js).
export const secondStep = { ok: false };

// The one database this app ever talks to is fixed in backend.js.
export { CLOUD_URL };
export const configured = () => !state.cfg.demo;
const base = () => CLOUD_URL;

function setStatus(s, error = '') {
  if (cloud.status !== s || cloud.error !== error) {
    cloud.status = s;
    cloud.error = error;
    refresh();
  }
}

// ---------- Sign-in (used once the database requires a password) ----------

function keepSession(d) {
  const s = sessionFrom(d, state.cfg.session?.email);
  if (!s.user_id && state.cfg.session?.user_id) s.user_id = state.cfg.session.user_id;
  setCfg({ session: s });
}

// Lin's login opens her own screen: it is never kept here, and nothing of his is loaded or sent.
export async function signIn(email, password) {
  const d = await authCall('token?grant_type=password', { email, password });
  const s = sessionFrom(d, email);
  if ((await roleOf(s)) === 'lin') {
    localStorage.setItem(LIN_SESSION_KEY, JSON.stringify(s));
    location.href = 'lin.html';
    return false;
  }
  keepSession(d);
  return pull();
}

export async function signUp(email, password) {
  const d = await authCall('signup', { email, password });
  if (d.access_token) keepSession(d);
  return d;
}

// Signing out also ends the session in the database, so a copied token stops working.
export function signOut() {
  secondStep.ok = false;
  const s = state.cfg.session;
  if (s && s.access_token)
    fetch(base() + '/auth/v1/logout', { method: 'POST', headers: { apikey: CLOUD_KEY, Authorization: 'Bearer ' + s.access_token } }).catch(() => {});
  setCfg({ session: null });
  setStatus('login');
}

// The server's own "no" to a renewal, as opposed to no answer at all.
const refused = (e) => e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429;

let renewing = null;
async function token() {
  const s = currentSession();
  if (!s) return CLOUD_KEY;
  if (s.expires_at * 1000 - 60000 > Date.now()) return s.access_token;
  // One renewal at a time: the sync and the client file ask for it together.
  if (!renewing) renewing = renew(s).finally(() => (renewing = null));
  return renewing;
}

async function renew(s) {
  try {
    keepSession(await authCall('token?grant_type=refresh_token', { refresh_token: s.refresh_token }));
    return state.cfg.session.access_token;
  } catch (e) {
    // Another tab may have renewed it a moment ago.
    const now = currentSession();
    if (now && now.refresh_token !== s.refresh_token && now.expires_at * 1000 > Date.now()) return now.access_token;
    // Only a clear "no" from the server ends the sign-in. A dropped connection, a page closed half
    // way or a busy server keep it, and the next sync simply tries again.
    if (refused(e)) {
      setCfg({ session: null });
      return CLOUD_KEY;
    }
    throw new Error(e.status ? e.message : 'אין חיבור לאינטרנט כרגע. הסנכרון ינסה שוב לבד');
  }
}

export async function headers(extra = {}) {
  return {
    apikey: CLOUD_KEY,
    Authorization: 'Bearer ' + (await token()),
    'Content-Type': 'application/json',
    ...extra,
  };
}

// ---------- Sync ----------

// The inquiry number lives in its own column ("no"), filled by the server, and is never sent from
// here, so no device can overwrite it. Until a sync shows the column exists, nothing asks for it.
const toRow = (c) => ({ id: c.id, data: c, updated_at: c.updated_at, deleted: !!c.deleted });
let hasNo = null;
const noOf = (r) => (+r.no > 0 ? +r.no : null);

async function upsert(cases) {
  if (!cases.length) return;
  const res = await fetch(base() + '/rest/v1/cases' + (hasNo ? '?select=id,no' : ''), {
    method: 'POST',
    headers: await headers({ Prefer: 'resolution=merge-duplicates,' + (hasNo ? 'return=representation' : 'return=minimal') }),
    body: JSON.stringify(cases.map(toRow)),
  });
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('login'), { login: true });
  if (!res.ok) throw new Error('שמירה בענן נכשלה (' + res.status + ')');
  // A new inquiry gets its number right away.
  if (hasNo) setNumbers(await res.json().catch(() => []));
}

// The list of cases, with the number column once the server has it.
async function fetchCases() {
  const url = (withNo) => base() + '/rest/v1/cases?select=id,' + (withNo ? 'no,' : '') + 'data,updated_at,deleted&limit=10000&order=updated_at.desc';
  if (hasNo !== false) {
    const res = await fetch(url(true), { headers: await headers() });
    if (res.status !== 400) {
      if (res.ok) hasNo = true;
      return res;
    }
    const err = await res.clone().json().catch(() => ({}));
    if (err.code !== '42703') return res;
    hasNo = false; // no number column on the server yet: everything else works as before
  }
  return fetch(url(false), { headers: await headers() });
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
let pulledHook = async () => {};
export const onPulled = (fn) => (pulledHook = fn);
export async function pull() {
  if (!configured() || state.cfg.demo || pulling || !secondStep.ok) return false;
  // Every table answers only his login, so without it nothing is asked and nothing is sent.
  if (!currentSession()) {
    setStatus('login');
    return false;
  }
  pulling = true;
  try {
    // 1. Everything that needs the network is fetched first.
    const res = await fetchCases();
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
      if (noOf(r)) remote.no = noOf(r);
      const mine = local.get(r.id);
      // The server's number counts in both cases, also when the copy here is newer.
      if (mine && noOf(r)) mine.no = noOf(r);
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
    // 4b. The debtors list (tab "שיווק"), on its own as well.
    try {
      await syncDebts();
    } catch {
      // stays on this device; the next sync tries again
    }
    // 5. Forms that came in by themselves (website, Google forms). On its own too.
    try {
      await takeInbox();
    } catch {
      // the forms stay waiting in the cloud; the next sync takes them
    }
    // 6. The parts of each client file kept beside the cases (account details, Lin, documents).
    try {
      await pulledHook();
    } catch {
      // shown in the client card as "not loaded"; the next sync tries again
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

// ---------- Forms inbox (table "inbox") ----------
// The website and the Google forms drop each form into the inbox; only the signed-in owner
// can read it. A form becomes an inquiry here (or a line in an existing person's file), the
// cases go up, and only then is the form marked as taken. If anything fails on the way the
// form stays waiting, and a form already on a case is never taken twice.

async function takeInbox() {
  if (!state.cfg.session) return;
  await takeNew();
  await completeForms();
}

async function completeForms() {
  const res = await fetch(base() + '/rest/v1/inbox?select=id,created_at,payload&payload->>kind=eq.questionnaire&done_at=not.is.null&test=is.false&order=id.desc&limit=60', {
    headers: await headers(),
  });
  if (!res.ok) return;
  const rows = await res.json();
  const changed = Array.isArray(rows) ? healForms(rows, state.cases) : [];
  if (!changed.length) return;
  putMany(changed);
  await upsert(changed);
}

async function takeNew() {
  const res = await fetch(base() + '/rest/v1/inbox?select=id,created_at,source,payload&done_at=is.null&test=is.false&order=id.asc&limit=100', {
    headers: await headers(),
  });
  if (!res.ok) return;
  const rows = await res.json();
  if (!Array.isArray(rows) || !rows.length) return;
  const changed = applyInbox(rows, state.cases);
  if (changed.length) {
    putMany(changed);
    await upsert(changed);
  }
  const ids = rows.map((r) => +r.id).filter(Boolean);
  await fetch(base() + '/rest/v1/inbox?id=in.(' + ids.join(',') + ')', {
    method: 'PATCH',
    headers: await headers({ Prefer: 'return=minimal' }),
    body: JSON.stringify({ done_at: nowIso() }),
  });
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

// ---------- Debtors (table "settings", one row per debtor "debt-...") ----------
// A row per debtor, never the whole list, so a debtor added from the computer is not wiped by a
// phone that still holds the older list.

async function upsertDebts(list) {
  if (!list.length) return;
  const res = await fetch(base() + '/rest/v1/settings', {
    method: 'POST',
    headers: await headers({ Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify(list.map(rowOf)),
  });
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('login'), { login: true });
  if (!res.ok) throw new Error('שמירת החייבים בענן נכשלה (' + res.status + ')');
}

async function syncDebts() {
  const res = await fetch(base() + '/rest/v1/settings?select=id,data,updated_at&id=like.debt-*', { headers: await headers() });
  if (!res.ok) return; // no access yet: the list stays on this device
  const { list, send } = mergeDebts(await res.json());
  setCfg({ debts: list });
  refresh();
  await upsertDebts(send);
}

setDebtHook((d) => {
  if (!configured() || !currentSession()) return;
  upsertDebts([d])
    .then(() => setStatus('ok'))
    // Not lost: the copy here is newer, so the next sync sends it again.
    .catch((e) => setStatus(e.login ? 'login' : 'err', e.message));
});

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

// Older versions connected a device with a link that carried a database address. The address is
// now fixed, so a link or code is only accepted when it names this same database, and even then it
// changes nothing: the device just signs in.
export function connect(url) {
  if (String(url || '').trim().replace(/\/+$/, '').toLowerCase() !== CLOUD_URL) {
    setStatus('err', 'הקישור מכוון לשרת אחר, ולכן לא חיברתי אותו');
    return Promise.resolve(false);
  }
  return pull();
}

// The app's own address, to open it on another device and sign in there.
export function connectLink() {
  return location.origin + location.pathname;
}
export function readConnectCode(text) {
  const m = String(text).match(/connect=([^&\s]+)/);
  const code = m ? m[1] : String(text).trim();
  const [url, key] = decodeURIComponent(escape(atob(decodeURIComponent(code)))).split('|');
  if (!url || !key) throw new Error('bad code');
  return { url, key };
}
