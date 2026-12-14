// Local state: every case and the settings live in this device's storage first,
// then sync to the cloud. The previous version's data is migrated, never deleted.
import { nowIso } from './util.js';
import { fromLegacy } from './model.js';

const CASES_KEY = 'rm4_cases';
const CFG_KEY = 'rm4_cfg';
const LEGACY_CASES = 'rm_clients_v1';
const LEGACY_CFG = 'rm_cfg_v1';

const DEFAULT_CFG = {
  alertMin: 60, // a new lead turns red after this many minutes without contact
  blockDays: 60, // usual waiting period between a block and a release
  remindDays: 1, // show releases this many days ahead
  cloudUrl: '',
  cloudKey: '',
  session: null, // sign-in tokens once the cloud requires a password
  lastSync: null,
  lastBriefDay: null,
  pin: null,
  prices: {}, // usual price per problem type (older versions; the products list replaces it)
  products: [], // what he sells: name, price, VAT, advance, time and terms, typed in the settings
  productsAt: '', // when the products list last changed; the newest list wins between devices
  debts: [], // clients who owe him money outside the release cases (debts.js), one cloud row each
  legacyCloudDone: false,
  demo: false,
};

export const state = { cases: [], cfg: { ...DEFAULT_CFG } };
const listeners = new Set();

export const onChange = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn());

let pushHook = null; // set by the cloud module
export const setPushHook = (fn) => (pushHook = fn);
let productsHook = null; // set by the cloud module
export const setProductsHook = (fn) => (productsHook = fn);

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

// Demo mode shows sample data and never writes to this device or the cloud.
export function loadDemo(cases, products = [], debts = []) {
  state.cfg = { ...DEFAULT_CFG, demo: true, products, debts };
  state.cases = cases;
}

export function load() {
  const cases = read(CASES_KEY);
  const cfg = read(CFG_KEY);
  state.cfg = { ...DEFAULT_CFG, ...(cfg || {}) };
  if (Array.isArray(cases)) {
    state.cases = cases;
  } else {
    migrateLegacyLocal();
  }
}

// First run of the new version on a device that used the old one.
function migrateLegacyLocal() {
  const old = read(LEGACY_CASES);
  const oldCfg = read(LEGACY_CFG) || {};
  state.cases = Array.isArray(old) ? old.map(fromLegacy) : [];
  if (oldCfg.cloudUrl) state.cfg.cloudUrl = oldCfg.cloudUrl;
  if (oldCfg.cloudKey) state.cfg.cloudKey = oldCfg.cloudKey;
  if (oldCfg.blockDays) state.cfg.blockDays = +oldCfg.blockDays;
  if (oldCfg.pin) state.cfg.pin = oldCfg.pin;
  // Clients deleted in the old version may still sit in its cloud table: keep them out.
  if (Array.isArray(oldCfg.deletedIds)) state.cfg.legacyDeleted = oldCfg.deletedIds;
  state.cfg.migratedFrom = { at: nowIso(), count: state.cases.length };
  saveCases();
  saveCfg();
}

export const saveCases = () => {
  if (!state.cfg.demo) localStorage.setItem(CASES_KEY, JSON.stringify(state.cases));
};
// Another open tab of the app may renew the sign-in at any moment, and each renewal works only
// once: renewing with an older one makes the database end the sign-in everywhere on this device.
// So the sign-in kept on the device is the one that counts. This tab takes it when it is newer (or
// when this tab has none), and only a real change of the sign-in (signing in, a renewal, signing
// out, a refusal) writes it. Any other save keeps the sign-in exactly as it is kept.
const newerSession = (a, b) =>
  !!a && !!b && (a.user_id || a.email) === (b.user_id || b.email) &&
  a.refresh_token !== b.refresh_token && +a.expires_at > +b.expires_at;
export function currentSession() {
  if (!state.cfg.demo) {
    const kept = (read(CFG_KEY) || {}).session;
    if (kept && (!state.cfg.session || newerSession(kept, state.cfg.session))) state.cfg.session = kept;
  }
  return state.cfg.session;
}
export const saveCfg = (withSession = false) => {
  if (state.cfg.demo) return;
  const kept = read(CFG_KEY);
  const out = { ...state.cfg };
  if (kept && !withSession) {
    currentSession();
    out.session = kept.session || null;
  }
  localStorage.setItem(CFG_KEY, JSON.stringify(out));
};

export const visible = () => state.cases.filter((c) => !c.deleted);
export const byId = (id) => state.cases.find((c) => c.id === id);

// Every change goes through here: stamp it, save it, send it to the cloud.
export function commit(c, { silent } = {}) {
  c.updated_at = nowIso();
  const i = state.cases.findIndex((x) => x.id === c.id);
  if (i < 0) state.cases.unshift(c);
  else state.cases[i] = c;
  saveCases();
  if (pushHook && !state.cfg.demo) pushHook(c);
  if (!silent) emit();
}

export function remove(c) {
  c.deleted = true;
  commit(c);
}

// Cases that came in from outside (the forms inbox): stamped and saved here in one go.
// The caller sends them to the cloud itself, so they skip the push hook.
export function putMany(list) {
  const at = nowIso();
  for (const c of list) {
    c.updated_at = at;
    const i = state.cases.findIndex((x) => x.id === c.id);
    if (i < 0) state.cases.unshift(c);
    else state.cases[i] = c;
  }
  saveCases();
  emit();
}

// Inquiry numbers come from the server after a save. A number changes nothing else, so it is
// kept without a new stamp and without sending the case again.
export function setNumbers(rows) {
  let changed = false;
  for (const r of rows || []) {
    const c = byId(r.id);
    if (c && +r.no > 0 && c.no !== +r.no) {
      c.no = +r.no;
      changed = true;
    }
  }
  if (changed) {
    saveCases();
    emit();
  }
}

export function replaceAll(cases) {
  state.cases = cases;
  saveCases();
  emit();
}

export const refresh = emit;

export function setCfg(patch) {
  Object.assign(state.cfg, patch);
  saveCfg('session' in patch);
}

// Every change to the products list goes through here: stamp it, save it, send it to the cloud.
export function setProducts(list) {
  setCfg({ products: list, productsAt: nowIso() });
  if (productsHook && !state.cfg.demo) productsHook();
}

export function backupJson() {
  return JSON.stringify({ app: 'release-manager', version: 4, at: nowIso(), cases: state.cases, products: state.cfg.products || [], debts: state.cfg.debts || [] }, null, 1);
}

// Accepts a backup from this version or from the old one.
export function importJson(text) {
  const data = JSON.parse(text);
  let incoming = [];
  if (Array.isArray(data)) incoming = data;
  else if (Array.isArray(data.cases)) incoming = data.cases;
  else if (Array.isArray(data.clients)) incoming = data.clients;
  // A backup from the old version also lists the clients deleted there; keep them out
  // of the one-time copy from the old cloud table too.
  const oldDeleted = data.cfg && Array.isArray(data.cfg.deletedIds) ? data.cfg.deletedIds : [];
  if (oldDeleted.length) setCfg({ legacyDeleted: [...new Set([...(state.cfg.legacyDeleted || []), ...oldDeleted])] });
  // Products from the backup join the list here; one with the same name here stays as it is.
  if (Array.isArray(data.products) && data.products.length) {
    const have = state.cfg.products || [];
    const extra = data.products.filter((p) => p && p.id && !have.some((h) => h.id === p.id || h.name === p.name));
    if (extra.length) setProducts([...have, ...extra]);
  }
  const cases = incoming.map((x) => (x.stage ? x : fromLegacy(x)));
  const stamp = (c) => Date.parse(c && c.updated_at) || 0;
  let added = 0;
  for (const c of cases) {
    const cur = byId(c.id);
    if (!cur || stamp(c) > stamp(cur)) {
      added++;
      commit(c, { silent: true });
    }
  }
  emit();
  return added;
}
