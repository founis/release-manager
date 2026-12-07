// The parts of a client file that he and Lin share, kept beside the cases on the server:
// account details, Lin's status and invoice, the documents. Used by his app and by Lin's screen.
// Two versions with the same calls: the real one (the database) and a demo one (memory only,
// for ?demo=1), so the screens never know which one they talk to.
import { CLOUD_URL, CLOUD_KEY } from './backend.js';

// What the person may type in a client file. Anything else is dropped before it is sent.
export const FILE_FIELDS = ['acct_email', 'acct_link', 'platform', 'issue', 'key_phone', 'key_email', 'sent_on', 'solved', 'status', 'invoice_no', 'note'];
export const LIN_STATUS = { '': 'בטיפול', closed: 'נסגר, ממתין לתשלום', paid: 'שולם' };
export const SOLVED = { '': 'עוד לא ידוע', yes: 'כן', no: 'לא' };
// 'private' is his only: kept in its own folder (owner/), which the server never shows Lin.
export const DOC_KINDS = { letter: 'המכתב של לין', poa: 'ייפוי כוח', other: 'מסמך אחר', private: 'מסמך פרטי' };
const docFolder = (kind) => (kind === 'private' ? 'owner/' : 'case/');
export const MAX_FILE = 10 * 1024 * 1024;
export const FILE_ACCEPT = 'application/pdf,image/*,.doc,.docx';

// The CyberGuard mark above the sign-in screens (his and Lin's).
export const brandBlock = () =>
  '<div class="gate-brand"><img src="logo.png" alt="" width="88" height="88"><b class="gate-word" dir="ltr">Cyber<span>Guard</span></b></div>';

// Invoice numbers are compared without spaces, so "1001 " and "1001" are one invoice.
export const normInvoice = (v) => String(v ?? '').replace(/\s+/g, '').slice(0, 40);

function clean(patch) {
  const out = {};
  for (const k of FILE_FIELDS) {
    if (!(k in patch)) continue;
    let v = patch[k] ?? '';
    if (k === 'sent_on') v = v || null;
    else if (k === 'invoice_no') v = normInvoice(v);
    else v = String(v).trim().slice(0, k === 'note' ? 2000 : 300);
    out[k] = v;
  }
  return out;
}

const ext = (file) => {
  const m = /\.([a-z0-9]{1,5})$/i.exec(file.name || '');
  if (m) return m[1].toLowerCase();
  return { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic' }[file.type] || 'bin';
};
const stampName = (prefix, file) => prefix + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext(file);

export function checkFile(file) {
  if (!file) return 'לא נבחר קובץ';
  if (file.size > MAX_FILE) return 'הקובץ גדול מ־10MB. אפשר לצלם שוב באיכות נמוכה יותר או לשמור כ־PDF';
  if (file.type && !/^(application\/pdf|image\/|application\/(msword|vnd\.openxmlformats-officedocument\.wordprocessingml\.document))/.test(file.type))
    return 'סוג הקובץ לא נתמך. אפשר PDF, תמונה או קובץ וורד';
  return '';
}

// ---------- the real one ----------

export function realApi(getHeaders) {
  async function rest(path, opt = {}) {
    const res = await fetch(CLOUD_URL + '/rest/v1/' + path, { ...opt, headers: await getHeaders(opt.headers || {}) });
    if (res.status === 401 || res.status === 403) throw Object.assign(new Error('צריך להיכנס מחדש'), { login: true });
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      // The new tables are created only after his yes (lin-docs.sql); until then this part waits.
      if (e.code === 'PGRST205' || e.code === 'PGRST202' || e.code === '42P01')
        throw Object.assign(new Error('החלק הזה עוד לא הופעל בענן'), { notReady: true });
      throw new Error(e.code === '23505' ? 'כבר קיים' : 'השמירה בענן נכשלה (' + res.status + ')');
    }
    return res.status === 204 ? null : res.json();
  }
  async function storage(path, opt) {
    const h = await getHeaders();
    delete h['Content-Type'];
    const res = await fetch(CLOUD_URL + '/storage/v1/' + path, { ...opt, headers: { ...h, ...(opt.headers || {}) } });
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      const msg = String(e.message || e.error || '');
      if (/mime|type/i.test(msg)) throw new Error('סוג הקובץ לא נתמך. אפשר PDF, תמונה או קובץ וורד');
      if (/size|large/i.test(msg) || res.status === 413) throw new Error('הקובץ גדול מדי');
      throw new Error('העלאת הקובץ נכשלה (' + res.status + ')');
    }
    return res.json().catch(() => ({}));
  }
  const objectPath = (p) => p.split('/').map(encodeURIComponent).join('/');
  async function put(path, file) {
    await storage('object/docs/' + objectPath(path), {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream', 'x-upsert': 'false', 'cache-control': 'no-store' },
      body: file,
    });
  }

  return {
    real: true,
    // Lin's list: only the fields the server lets her see (see lin-docs.sql, lin_cases()).
    cases: () => rest('rpc/lin_cases', { method: 'POST', body: '{}' }),
    files: () => rest('case_shared?select=*&limit=10000'),
    async saveFile(caseId, patch) {
      const rows = await rest('case_shared', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify([{ case_id: caseId, ...clean(patch) }]),
      });
      return rows[0];
    },
    // Several files at once with the same change (an invoice number, a status).
    async saveFiles(caseIds, patch) {
      if (!caseIds.length) return [];
      return rest('case_shared', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify(caseIds.map((id) => ({ case_id: id, ...clean(patch) }))),
      });
    },
    invoices: () => rest('lin_invoices?select=*&order=created_at.desc&limit=2000'),
    async saveInvoice(inv, file) {
      const row = { number: normInvoice(inv.number) };
      if ('total' in inv) row.total = inv.total === '' || inv.total == null ? null : +inv.total;
      if ('issued_on' in inv) row.issued_on = inv.issued_on || null;
      if ('paid_on' in inv) row.paid_on = inv.paid_on || null;
      if ('note' in inv) row.note = String(inv.note || '').slice(0, 1000);
      if (file) {
        row.file_path = 'invoice/' + stampName('inv', file);
        await put(row.file_path, file);
      }
      const rows = await rest('lin_invoices', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
        body: JSON.stringify([row]),
      });
      return rows[0];
    },
    docs: () => rest('case_docs?select=*&order=created_at.desc&limit=10000'),
    async addDoc(caseId, kind, file) {
      const path = docFolder(kind) + caseId + '/' + stampName(kind, file);
      await put(path, file);
      const rows = await rest('case_docs', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify([{ case_id: caseId, kind, path, name: String(file.name || '').slice(0, 200), mime: file.type || '', size: file.size || 0 }]),
      });
      return rows[0];
    },
    // A link that works for 5 minutes. Documents are never public and never kept on the phone.
    async link(path) {
      const d = await storage('object/sign/docs/' + objectPath(path), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expiresIn: 300 }),
      });
      if (!d.signedURL) throw new Error('לא הצלחתי לפתוח את הקובץ');
      return CLOUD_URL + '/storage/v1' + d.signedURL;
    },
  };
}

// ---------- the demo one: memory only, gone on reload ----------

export function demoApi(seed = {}) {
  const files = new Map((seed.files || []).map((f) => [f.case_id, { ...f }]));
  const invoices = new Map((seed.invoices || []).map((i) => [i.number, { ...i }]));
  const docs = [...(seed.docs || [])];
  const blobs = new Map();
  const now = () => new Date().toISOString();
  const wait = () => new Promise((r) => setTimeout(r, 120));
  const blank = (id) => ({ case_id: id, acct_email: '', acct_link: '', platform: '', issue: '', key_phone: '', key_email: '', sent_on: null, solved: '', status: '', invoice_no: '', note: '' });
  const save = (id, patch) => {
    const row = { ...(files.get(id) || blank(id)), ...clean(patch), updated_at: now() };
    files.set(id, row);
    return { ...row };
  };
  return {
    real: false,
    cases: async () => (await wait(), (seed.cases || []).map((c) => ({ ...c }))),
    files: async () => (await wait(), [...files.values()].map((f) => ({ ...f }))),
    saveFile: async (id, patch) => (await wait(), save(id, patch)),
    saveFiles: async (ids, patch) => (await wait(), ids.map((id) => save(id, patch))),
    invoices: async () => (await wait(), [...invoices.values()].map((i) => ({ ...i }))),
    async saveInvoice(inv, file) {
      await wait();
      const number = normInvoice(inv.number);
      const row = { number, total: null, issued_on: null, paid_on: null, note: '', file_path: '', created_at: now(), ...invoices.get(number) };
      for (const k of ['total', 'issued_on', 'paid_on', 'note']) if (k in inv) row[k] = k === 'total' ? (inv.total === '' || inv.total == null ? null : +inv.total) : inv[k] || (k === 'note' ? '' : null);
      if (file) {
        row.file_path = 'invoice/' + stampName('inv', file);
        blobs.set(row.file_path, URL.createObjectURL(file));
      }
      row.updated_at = now();
      invoices.set(number, row);
      return { ...row };
    },
    // Lin's demo hides his private documents, as the server does.
    docs: async () => (await wait(), docs.filter((d) => !(seed.lin && d.kind === 'private')).map((d) => ({ ...d }))),
    async addDoc(caseId, kind, file) {
      await wait();
      if (seed.lin && kind === 'private') throw new Error('אין הרשאה');
      const path = docFolder(kind) + caseId + '/' + stampName(kind, file);
      blobs.set(path, URL.createObjectURL(file));
      const row = { id: 'd' + Math.random().toString(36).slice(2), case_id: caseId, kind, path, name: file.name || '', mime: file.type || '', size: file.size || 0, created_at: now() };
      docs.unshift(row);
      return { ...row };
    },
    async link(path) {
      await wait();
      const u = blobs.get(path);
      if (!u) throw new Error('בהדגמה אפשר לפתוח רק קבצים שהועלו עכשיו');
      return u;
    },
  };
}
