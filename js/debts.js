// Money clients owe him outside the release cases (mostly marketing clients): typed by him in the
// tab "שיווק", or added for him from his computer. Kept on this device first, then in the cloud
// table "settings" (his login only, Lin never reads it), one row per debtor ("debt-..."), so two
// devices, or the computer and a phone, never wipe each other's list: per debtor the newer copy wins.
import { state, setCfg, refresh } from './store.js';
import { nowIso } from './util.js';

export const DEBT_ID = /^debt-[A-Za-z0-9_-]{1,60}$/;

export const debts = () => (Array.isArray(state.cfg.debts) ? state.cfg.debts : []);
export const debtById = (id) => debts().find((d) => d.id === id) || null;
export const newDebtId = () => 'debt-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export const paidOf = (d) => (d.payments || []).reduce((s, p) => s + (+p.amount || 0), 0);
export const leftOf = (d) => Math.max(0, (+d.amount || 0) - paidOf(d));
export const isOpenDebt = (d) => !!d && !d.deleted && leftOf(d) > 0;
// Still owing, the oldest first.
export const openDebts = () =>
  debts()
    .filter(isOpenDebt)
    .sort((a, b) => (a.since || '').localeCompare(b.since || '') || (a.name || '').localeCompare(b.name || ''));

let hook = null; // set by the cloud module: sends one debtor
export const setDebtHook = (fn) => (hook = fn);

// Every change goes through here: stamp it, keep it on this device, send it to the cloud.
export function putDebt(d) {
  const x = { ...d, updated_at: nowIso() };
  setCfg({ debts: [...debts().filter((o) => o.id !== x.id), x] });
  if (hook && !state.cfg.demo) hook(x);
  refresh();
  return x;
}

// What goes into the cloud row: everything but the row's own id and time.
export function rowOf(d) {
  const { id, updated_at, ...data } = d;
  return { id, data, updated_at };
}

// Timestamps come back from the database as "+00:00" and from the browser as "Z".
const stamp = (d) => Date.parse(d && d.updated_at) || 0;

// The cloud rows joined with the list here. Returns the joined list and the debtors that are
// newer here (or only here), which go up.
export function mergeDebts(rows, mine = debts()) {
  const here = new Map(mine.map((d) => [d.id, d]));
  const list = [];
  const send = [];
  for (const r of rows || []) {
    if (!r || !DEBT_ID.test(r.id) || !r.data) continue;
    const remote = { ...r.data, id: r.id, updated_at: r.updated_at };
    const m = here.get(r.id);
    if (m && stamp(m) > stamp(remote)) {
      list.push(m);
      send.push(m);
    } else list.push(remote);
    here.delete(r.id);
  }
  for (const m of here.values()) {
    list.push(m);
    send.push(m);
  }
  return { list, send };
}
