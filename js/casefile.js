// His side of the shared client file: what Lin and he filled beside each case (account details,
// her status and invoice) and the documents. Loaded after every sync and kept in memory only;
// the cases themselves stay where they were (store.js, cloud.js).
import { state, setCfg, refresh } from './store.js';
import { normInvoice } from './shared.js';

export const files = { byCase: new Map(), invoices: new Map(), docs: new Map(), loaded: false, error: '' };
let api = null;
export const useApi = (a) => (api = a);
export const hasApi = () => !!api;

export async function loadAll() {
  if (!api) return;
  try {
    const [rows, invs, docs] = await Promise.all([api.files(), api.invoices(), api.docs()]);
    files.byCase = new Map(rows.map((r) => [r.case_id, r]));
    files.invoices = new Map(invs.map((i) => [i.number, i]));
    files.docs = new Map();
    for (const d of docs) {
      if (!files.docs.has(d.case_id)) files.docs.set(d.case_id, []);
      files.docs.get(d.case_id).push(d);
    }
    files.loaded = true;
    files.error = '';
    await carryOldLinFields();
  } catch (e) {
    files.error = e.message || 'לא נטען';
    files.notReady = !!e.notReady;
  }
  refresh();
}

// Once: the invoice number and "paid to Lin" he typed in the case before this version move into
// the shared file, where Lin sees and fills them too. Nothing typed in the shared file is replaced.
async function carryOldLinFields() {
  if (!api.real || state.cfg.linFieldsCarried) return;
  const todo = state.cases.filter((c) => !c.deleted && c.stage === 'won' && (c.lin_invoice || c.lin_paid === true));
  for (const c of todo) {
    const f = files.byCase.get(c.id) || {};
    const patch = {};
    if (c.lin_invoice && !f.invoice_no) patch.invoice_no = c.lin_invoice;
    if (c.lin_paid === true && !f.status) patch.status = 'paid';
    if (Object.keys(patch).length) files.byCase.set(c.id, await api.saveFile(c.id, patch));
  }
  setCfg({ linFieldsCarried: true });
}

export const fileOf = (c) => (c && files.byCase.get(c.id)) || null;
export const docsOf = (c) => (c && files.docs.get(c.id)) || [];

// Lin's status of a case: '' in work, 'closed' waiting for payment, 'paid'. Until the shared file
// has one, the old "שילמת ללין" of the case counts.
export function linStatus(c) {
  const f = fileOf(c);
  if (f && f.status) return f.status;
  return c.lin_paid === true ? 'paid' : '';
}
export const linPaid = (c) => linStatus(c) === 'paid';
export const invoiceNo = (c) => (fileOf(c) && fileOf(c).invoice_no) || normInvoice(c.lin_invoice);
export const invoiceOf = (c) => files.invoices.get(invoiceNo(c)) || null;

// The cases an invoice covers, and how its total compares with Lin's fees on them.
export function invoiceCheck(inv) {
  const cases = state.cases.filter((c) => !c.deleted && invoiceNo(c) === inv.number);
  const sum = cases.reduce((s, c) => s + (+c.lin_cost || 0), 0);
  const missing = cases.filter((c) => !(+c.lin_cost > 0)).length;
  const total = inv.total == null || inv.total === '' ? null : +inv.total;
  const gap = total == null ? null : Math.round((total - sum) * 100) / 100;
  // A total that is the fees plus 18% is the same amount with VAT.
  const withVat = total != null && sum > 0 && Math.abs(total - sum * 1.18) < 1;
  return { cases, sum, missing, total, gap, ok: gap === 0 && !missing, withVat };
}

// Extra words a client is found by: emails, the account link, the invoice number.
export function searchWords(c) {
  const f = fileOf(c) || {};
  return [c.email, f.acct_email, f.acct_link, invoiceNo(c), f.platform].filter(Boolean).join(' ').toLowerCase();
}

export async function saveFile(c, patch) {
  if (!api) throw new Error('אין חיבור לענן');
  files.byCase.set(c.id, await api.saveFile(c.id, patch));
  refresh();
}
export async function saveFiles(ids, patch) {
  const rows = await api.saveFiles(ids, patch);
  for (const r of rows) files.byCase.set(r.case_id, r);
  refresh();
}
export async function saveInvoice(inv, file) {
  const row = await api.saveInvoice(inv, file);
  files.invoices.set(row.number, row);
  refresh();
  return row;
}
export async function addDoc(c, kind, file) {
  const row = await api.addDoc(c.id, kind, file);
  if (!files.docs.has(c.id)) files.docs.set(c.id, []);
  files.docs.get(c.id).unshift(row);
  refresh();
  return row;
}
export const link = (path) => api.link(path);
