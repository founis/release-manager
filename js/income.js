// What came in from all his businesses, as the accounting app (morning) has it: every document of
// the marketing business (with VAT) and of the exempt business (account releases). A loader that
// runs outside this app copies them into the cloud table "income"; this file only reads them.
// Kept in memory only, on his screen only: Lin's screen never imports this file, and the table
// answers only his login.
import { monthKey } from './util.js';
import { prevMonth, nextMonth, monthRange } from './model.js';
import { CLOUD_URL } from './backend.js';

export const BIZ = { hm: 'שיווק', sf: 'שחרור חשבונות' };
export const income = { docs: [], sync: null, loaded: false, notReady: false, error: '', connected: false, fetchError: '' };
// The two sources: the cloud table (years back) and what the site's server took from morning itself.
let base = { docs: [], sync: null };
let fresh = null; // { at, from, to, key, err, open:[ids], docs }
let server = null;
export const useIncomeServer = (s) => (server = s);

// The server's copy of a document always wins. An invoice that morning no longer lists as open was paid.
export function mergeIncome(b, f) {
  if (!f || !f.at) return { docs: b.docs, sync: b.sync };
  const by = new Map(b.docs.map((d) => [d.id, d]));
  for (const d of f.docs || []) by.set(d.id, d);
  addPays(by, f.extra);
  const open = new Set(f.open || []);
  const docs = [...by.values()].map((d) => (d.biz === 'hm' && +d.status === 0 && +d.opened > 0 && !open.has(d.id) ? { ...d, status: 1, opened: 0 } : d));
  return { docs, sync: { ...(b.sync || {}), at: f.at, to: f.to, from: '', rows: 0 } };
}
// The older documents were copied without how they were paid and for what. The server keeps that part
// packed, by document number: [texts, per type: number steps, text of each, payments that are not one
// card payment on the day of the document], and the receipts the copy never had.
function addPays(by, x) {
  if (!x) return;
  const [texts, groups, add, contacts = []] = x;
  const no = new Map([...by.values()].map((d) => [d.biz + d.type + '-' + +d.number, d]));
  const day = (n) => '20' + String(n).slice(0, 2) + '-' + String(n).slice(2, 4) + '-' + String(n).slice(4, 6);
  for (const [k, g] of Object.entries(groups)) {
    const biz = k[0] === 'h' ? 'hm' : 'sf';
    let n = 0;
    g.n.forEach((step, i) => {
      n += step;
      const d = no.get(biz + k.slice(1) + '-' + n);
      if (!d || d.pay) return;
      const p = g.p[n];
      const paid = [320, 400].includes(+d.type);
      const pay = !paid ? undefined : Array.isArray(p) ? p.map(([a, w, s]) => [day(a), w, s]) : [[d.date, p === undefined ? 3 : p, Math.round((+d.ex_vat + +d.vat) * 100) / 100]];
      by.set(d.id, { ...d, what: texts[g.w[i]] || '', ...(pay && { pay }) });
    });
  }
  for (const [n, date, ref, w, pay] of add) {
    const of = no.get('hm320-' + ref) || no.get('hm305-' + ref);
    if (!of || no.has('hm400-' + n)) continue;
    const id = 'r' + n;
    by.set(id, { id, kind: 'doc', biz: 'hm', type: 400, number: String(n), date: day(date), status: 1, client_id: of.client_id, client: of.client, client_tax: of.client_tax, ex_vat: 0, vat: 0, opened: 0, internal: !!of.internal, what: texts[w] || '', pay: pay.map(([a, y, s]) => [a ? day(a) : day(date), y, s]) });
  }
  // Phone and mail of clients, given by the number of one document of theirs.
  const of = new Map();
  for (const d of by.values()) of.set(d.biz + +d.number, d);
  const contact = new Map();
  for (const [n, tel, mail] of contacts) if (of.has(n)) contact.set(clientKey(of.get(n)), { tel, mail });
  for (const d of [...by.values()]) if (d.tel === undefined && contact.has(clientKey(d))) by.set(d.id, { ...d, ...contact.get(clientKey(d)) });
}
async function loadFresh() {
  if (!server) return;
  try {
    const got = await server.get(fresh && fresh.at);
    fresh = got.same ? { ...fresh, ...got } : got;
    income.connected = !!got.key;
    income.fetchError = got.err || '';
  } catch {
    // The cloud copy still shows; the next sync asks again.
  }
}
const apply = () => Object.assign(income, mergeIncome(base, fresh), { loaded: true, notReady: false, error: '' });
// "עדכון מחשבונית ירוקה": the server reads morning now, and the screen takes the result.
export async function refreshIncome() {
  const r = await server.sync();
  await loadFresh();
  apply();
  return r;
}
export async function connectIncome(id, secret) {
  const r = await server.connect(id, secret);
  await loadFresh();
  apply();
  return r;
}

let api = null;
export const useIncomeApi = (a) => (api = a);

// The rows of the table, read with his login. No table yet (it is created only after his yes)
// means an empty screen that says so, never a failed sync. The server hands out at most a set
// number of rows per request, so the documents come in pages; the sync row first, so nothing is
// fetched again when the loader has not run since the last time.
export function realIncomeApi(getHeaders) {
  async function get(query) {
    const res = await fetch(CLOUD_URL + '/rest/v1/income?' + query, { headers: await getHeaders() });
    if (res.ok) return res.json();
    const e = await res.json().catch(() => ({}));
    if (res.status === 404 || e.code === 'PGRST205' || e.code === '42P01') throw Object.assign(new Error('not ready'), { notReady: true });
    if (res.status === 401 || res.status === 403) throw new Error('צריך להיכנס מחדש');
    throw new Error('ההכנסות לא נטענו (' + res.status + ')');
  }
  return {
    sync: async () => (await get('select=id,data,updated_at&id=eq.sync'))[0] || null,
    async all() {
      const out = [];
      for (let off = 0; off < 200000; off += PAGE) {
        const page = await get('select=id,data,updated_at&order=id.asc&limit=' + PAGE + '&offset=' + off);
        out.push(...page);
        if (page.length < PAGE) break;
      }
      return out;
    },
  };
}
export const PAGE = 1000;

export function takeRows(rows) {
  const docs = [];
  let sync = null;
  for (const r of rows || []) {
    const d = r && r.data;
    if (!d) continue;
    if (d.kind === 'sync') sync = { ...d, at: d.at || r.updated_at };
    else if (d.kind === 'doc') docs.push({ ...d, id: r.id });
  }
  return { docs, sync };
}

export async function loadIncome() {
  if (!api) return;
  await loadFresh();
  try {
    const s = await api.sync();
    const at = s && s.data && s.data.at;
    // Nothing new since the last read: keep what is here.
    if (income.loaded && at && base.sync && base.sync.at === at) return apply();
    const got = takeRows(await api.all());
    // The sync row asked on its own counts even if a short read left it out of the pages.
    const sync = got.sync || (s && s.data ? { ...s.data, at: at || s.updated_at } : null);
    base = { docs: got.docs, sync };
    apply();
  } catch (e) {
    if (fresh && fresh.at) return apply();
    Object.assign(income, { loaded: false, notReady: !!e.notReady, error: e.notReady ? '' : e.message || 'לא נטען' });
  }
}

// The loader has run at least once and something came back.
export const hasData = () => income.loaded && (!!income.sync || income.docs.length > 0);
// Fewer documents here than the loader says the table holds: part of them did not arrive.
export const missingRows = () => (income.sync && +income.sync.rows > income.docs.length ? +income.sync.rows - income.docs.length : 0);

// ---------- What counts ----------
// Marketing: tax invoices (305), tax invoice-receipts (320) and credit notes (330), before VAT.
// Account releases (exempt, no VAT): receipts (400). Cancelled documents (4) and the documents
// that cancel them (3) never count, and neither does money moved between his own businesses.
const LIVE = new Set([0, 1, 2]);
export function counts(d) {
  if (!d || d.kind !== 'doc' || d.internal || !LIVE.has(+d.status) || !d.date) return false;
  if (d.biz === 'hm') return [305, 320, 330].includes(+d.type);
  if (d.biz === 'sf') return +d.type === 400;
  return false;
}
// A credit note takes money off, whatever sign it was stored with.
export const amountOf = (d) => (+d.type === 330 ? -Math.abs(+d.ex_vat || 0) : +d.ex_vat || 0);
// A client is known by morning's id, then by tax id, then by name.
export const clientKey = (d) => d.client_id || (d.client_tax ? 't:' + d.client_tax : 'n:' + String(d.client || '').trim());

const inMonth = (d, m) => monthKey(d.date) === m;
export const isOpenDoc = (d) => +d.status === 0 && +d.opened > 0 && [300, 305].includes(+d.type);

export function monthIncome(docs, m) {
  let hm = 0;
  let sf = 0;
  let n = 0;
  for (const d of docs) {
    if (!counts(d) || !inMonth(d, m)) continue;
    if (d.biz === 'hm') hm += amountOf(d);
    else sf += amountOf(d);
    n++;
  }
  return { m, hm, sf, total: hm + sf, n };
}

// The 12 months that end with m, oldest first.
export function lastMonths(m, n = 12) {
  const out = [m];
  while (out.length < n) out.unshift(prevMonth(out[0]));
  return out;
}

// The marketing clients around month m: what each one brought in that month and the one before,
// over the last 12 months, and what is still open on their invoices today.
export function marketingClients(docs, m) {
  const year = new Set(lastMonths(m));
  const pm = prevMonth(m);
  const end = monthRange(m)[1];
  const by = new Map();
  const get = (d) => {
    const k = clientKey(d);
    if (!by.has(k)) by.set(k, { key: k, name: '', nameAt: '', month: 0, prev: 0, year: 0, months: new Set(), last: '', open: 0, n: 0 });
    return by.get(k);
  };
  for (const d of docs) {
    if (d.biz !== 'hm' || d.kind !== 'doc') continue;
    // Money still open on an invoice, as of today. Only an open document (0): one marked closed
    // by hand may still carry an amount, but it is not waiting for money.
    if (isOpenDoc(d)) get(d).open += +d.opened;
    if (!counts(d) || d.date > end) continue;
    const c = get(d);
    if ((d.date || '') >= c.nameAt && d.client) Object.assign(c, { name: String(d.client).trim(), nameAt: d.date });
    const mk = monthKey(d.date);
    const a = amountOf(d);
    if (mk === m) c.month += a;
    if (mk === pm) c.prev += a;
    if (year.has(mk)) {
      c.year += a;
      if (a > 0) c.months.add(mk);
      c.n++;
    }
    if (d.date > c.last) c.last = d.date;
  }
  return [...by.values()]
    .filter((c) => c.n > 0 || c.open > 0)
    .map((c) => ({ ...c, name: c.name || 'לקוח בלי שם', active: c.months.size, avg: c.months.size ? c.year / c.months.size : 0 }))
    .sort((a, b) => b.month - a.month || b.prev - a.prev || (b.last || '').localeCompare(a.last || ''));
}

// Marketing invoices still open today, by client, the oldest first (for the debtors list). The same
// documents and sums as "פתוח לתשלום". The loader re-reads only its last months (sync.from on), so
// an open invoice dated before that may have been paid since: it is marked unsure.
export function openInvoicesByClient(docs, sync) {
  const from = (sync && sync.from) || '';
  const by = new Map();
  for (const d of docs || []) {
    if (d.biz !== 'hm' || d.kind !== 'doc' || !isOpenDoc(d)) continue;
    const k = clientKey(d);
    if (!by.has(k)) by.set(k, { key: k, name: '', open: 0, n: 0, oldest: '', unsure: false });
    const c = by.get(k);
    if (!c.name && d.client) c.name = String(d.client).trim();
    c.open += +d.opened;
    c.n++;
    if (d.date && (!c.oldest || d.date < c.oldest)) c.oldest = d.date;
    if (from && d.date && d.date < from) c.unsure = true;
  }
  return [...by.values()]
    .map((c) => ({ ...c, name: c.name || 'לקוח בלי שם' }))
    .sort((a, b) => (a.oldest || '').localeCompare(b.oldest || ''));
}

// One client's documents, newest first, for the client card.
export function clientDocs(docs, key) {
  return docs
    .filter((d) => d.biz === 'hm' && d.kind === 'doc' && clientKey(d) === key && (counts(d) || isOpenDoc(d)))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || String(b.number).localeCompare(String(a.number)));
}

// Months from the first document up to upTo, newest first.
export function incomeMonths(docs, upTo, max = 24) {
  let first = upTo;
  for (const d of docs) if (counts(d) && monthKey(d.date) < first) first = monthKey(d.date);
  const out = [];
  for (let m = upTo; m >= first && out.length < max; m = prevMonth(m)) out.push(m);
  return out;
}

// When the loader last ran. Past two days the figure on screen may be old, and the screen says so.
export function freshness(sync, now = Date.now()) {
  const at = sync && Date.parse(sync.at);
  if (!at) return { at: null, hours: null, stale: true };
  const hours = (now - at) / 3600000;
  return { at: new Date(at).toISOString(), hours, stale: hours > 48 };
}

export const DOC_NAMES = { 300: 'חשבון עסקה', 305: 'חשבונית מס', 320: 'חשבונית מס קבלה', 330: 'זיכוי', 400: 'קבלה' };
export { nextMonth };
