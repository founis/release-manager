// Lin's screen. Her own page with her own sign-in: it never loads his app, never keeps a client on
// the phone, and reads only what the server gives her (lin_cases() and the shared files; see
// lin-docs.sql). She sees the clients, their account details and documents, and her own fee per
// case; never what a client paid. She closes cases, uploads the letter and the power of attorney,
// and adds her invoices.
import { $, $$, esc, money, fmtDay, fmtMoment, today, fmtPhone, waNumber, telHref } from './util.js';
import { icon } from './icons.js';
import { CLOUD_KEY, authCall, sessionFrom, roleOf, LIN_SESSION_KEY } from './backend.js';
import { realApi, demoApi, checkFile, normInvoice, LIN_STATUS, SOLVED, DOC_KINDS, FILE_ACCEPT, brandBlock } from './shared.js';
import { demoCases, demoFiles, linRows } from './demo.js';

const demo = new URLSearchParams(location.search).has('demo');
const data = { cases: [], files: new Map(), invoices: new Map(), docs: new Map(), loaded: false, error: '' };
const ui = { tab: 'cases', filter: 'work', q: '', role: '', roleKnown: false, email: '', screen: 'loading', msg: '' };
// Him, looking at her screen: only once the server said who this login is, so Lin never gets his menu.
const isOwner = () => !demo && ui.roleKnown && ui.role !== 'lin';
let sheet = null; // { kind, id, draft }
let api = null;

// ---------- her sign-in, kept apart from his ----------

const session = {
  get: () => {
    try {
      return JSON.parse(localStorage.getItem(LIN_SESSION_KEY) || 'null');
    } catch {
      return null;
    }
  },
  set: (s) => (s ? localStorage.setItem(LIN_SESSION_KEY, JSON.stringify(s)) : localStorage.removeItem(LIN_SESSION_KEY)),
};
const needLogin = () => Object.assign(new Error('צריך להיכנס'), { login: true });

// The sign-in is renewed once at a time, and ends only when the server clearly refuses it
// (not on a dropped connection), so a weak signal on the phone never signs her out.
let renewing = null;
async function token() {
  const s = session.get();
  if (!s) throw needLogin();
  if (s.expires_at * 1000 - 60000 > Date.now()) return s.access_token;
  if (!renewing) renewing = renew(s).finally(() => (renewing = null));
  return renewing;
}
async function renew(s) {
  try {
    const d = await authCall('token?grant_type=refresh_token', { refresh_token: s.refresh_token });
    const fresh = { ...sessionFrom(d, s.email), user_id: d.user?.id || s.user_id };
    session.set(fresh);
    return fresh.access_token;
  } catch (e) {
    // Another tab may have renewed it a moment ago.
    const now = session.get();
    if (now && now.refresh_token !== s.refresh_token && now.expires_at * 1000 > Date.now()) return now.access_token;
    if (e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) {
      session.set(null);
      throw Object.assign(needLogin(), { expired: true });
    }
    throw new Error(e.status ? e.message : 'אין חיבור לאינטרנט כרגע. כדאי לנסות שוב בעוד רגע');
  }
}
async function headers(extra = {}) {
  return { apikey: CLOUD_KEY, Authorization: 'Bearer ' + (await token()), 'Content-Type': 'application/json', ...extra };
}

function signOut() {
  const s = session.get();
  // His exit from her screen ends only this sign-in, so his app stays signed in.
  const scope = isOwner() ? '?scope=local' : '';
  ui.roleKnown = false;
  if (s && s.access_token) authCall('logout' + scope, {}, { bearer: s.access_token }).catch(() => {});
  session.set(null);
  Object.assign(data, { cases: [], files: new Map(), invoices: new Map(), docs: new Map(), loaded: false });
  ui.screen = 'signin';
  closeSheet();
  render();
}

// ---------- data ----------

async function loadAll() {
  try {
    const [cases, files, invoices, docs] = await Promise.all([api.cases(), api.files(), api.invoices(), api.docs()]);
    data.cases = cases;
    data.files = new Map(files.map((f) => [f.case_id, f]));
    data.invoices = new Map(invoices.map((i) => [i.number, i]));
    data.docs = new Map();
    for (const d of docs) {
      if (!data.docs.has(d.case_id)) data.docs.set(d.case_id, []);
      data.docs.get(d.case_id).push(d);
    }
    data.loaded = true;
    data.error = '';
  } catch (e) {
    if (e.login) {
      // The sign-in ended, or this login is not allowed to see the list.
      session.set(null);
      ui.screen = 'signin';
      ui.msg = e.expired ? 'הכניסה פגה. צריך להיכנס שוב.' : 'לחשבון הזה אין הרשאה למסך הזה.';
    } else data.error = e.message;
  }
  render();
}

const fileOf = (id) => data.files.get(id) || {};
const statusOf = (id) => fileOf(id).status || '';
const docsOf = (id) => data.docs.get(id) || [];
const byId = (id) => data.cases.find((c) => c.id === id);
// The case number the server gives (lin_cases().no); empty until the server has given one.
const caseNo = (c) => (c && +c.no > 0 ? +c.no : null);

function invoiceCheck(inv) {
  const cases = data.cases.filter((c) => fileOf(c.id).invoice_no === inv.number);
  const sum = cases.reduce((s, c) => s + (+c.lin_cost || 0), 0);
  const total = inv.total == null || inv.total === '' ? null : +inv.total;
  const gap = total == null ? null : Math.round((total - sum) * 100) / 100;
  const missing = cases.filter((c) => !(+c.lin_cost > 0)).length;
  const withVat = total != null && sum > 0 && Math.abs(total - sum * 1.18) < 1;
  return { cases, sum, total, gap, missing, ok: gap === 0 && !missing, withVat };
}

// ---------- screens ----------

const who = (c) => esc(c.name || fmtPhone(c.phone) || 'ללא שם');
const initials = (c) => esc((c.name || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('') || '?');
const STATUS_TAG = { '': 'blue', closed: 'amber', paid: 'green' };
const statusTag = (st) => `<span class="tag ${STATUS_TAG[st]}">${LIN_STATUS[st]}</span>`;
const plural = (n, one, many) => (n === 1 ? one : n + ' ' + many);

function header(title, sub) {
  return `<header class="top"><div class="grow"><h1>${title}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>
    <button class="iconbtn" data-act="menu" aria-label="יציאה ופרטים">${icon('gear')}</button></header>${
    isOwner() ? '<div class="lin-banner">אתה רואה את המסך כמו שלין רואה אותו. השינויים כאן נשמרים באמת.</div>' : ''
  }${demo ? '<div class="lin-banner">הדגמה: שמות ומספרים מומצאים, ושום דבר לא נשמר.</div>' : ''}`;
}

const FILTERS = [
  ['work', 'בטיפול', (c) => !statusOf(c.id)],
  ['closed', 'ממתין לתשלום', (c) => statusOf(c.id) === 'closed'],
  ['paid', 'שולם', (c) => statusOf(c.id) === 'paid'],
  ['all', 'הכול', () => true],
];

function caseRow(c) {
  const f = fileOf(c.id);
  const st = statusOf(c.id);
  const docs = docsOf(c.id);
  const parts = [caseNo(c) ? 'מס׳ ' + caseNo(c) : '', f.platform || c.problem, f.invoice_no ? 'חשבונית ' + f.invoice_no : '', docs.length ? plural(docs.length, 'מסמך אחד', 'מסמכים') : ''].filter(Boolean);
  return `<div class="row" role="button" tabindex="0" data-act="open" data-id="${esc(c.id)}">
    <span class="av">${initials(c)}</span>
    <div class="main"><div class="t">${who(c)}</div><div class="m">${esc(parts.join('  ·  '))}</div></div>
    <div class="end">${statusTag(st)}${+c.lin_cost > 0 ? `<div class="small">${money(c.lin_cost)}</div>` : ''}</div></div>`;
}

function matches(c, q) {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const f = fileOf(c.id);
  const digits = s.replace(/\D/g, '');
  return (
    [c.name, c.email, f.acct_email, f.acct_link, f.invoice_no, f.platform].filter(Boolean).join(' ').toLowerCase().includes(s) ||
    (digits.length >= 3 && (c.phone || '').replace(/\D/g, '').includes(digits)) ||
    (!!digits && String(caseNo(c) || '') === digits)
  );
}

function casesView() {
  const counts = Object.fromEntries(FILTERS.map(([k, , fn]) => [k, data.cases.filter(fn).length]));
  const fn = FILTERS.find(([k]) => k === ui.filter)[2];
  const list = ui.q ? data.cases.filter((c) => matches(c, ui.q)) : data.cases.filter(fn);
  const body = !data.loaded
    ? `<div class="sec list empty">${data.error ? 'לא הצלחתי לטעון: ' + esc(data.error) + ' <button class="link" data-act="reload">לנסות שוב</button>' : 'טוען…'}</div>`
    : list.length
    ? `<div class="sec list">${list.map(caseRow).join('')}</div>`
    : `<div class="sec list empty">${ui.q ? 'לא נמצא אף תיק לפי מה שהוקלד.' : 'אין תיקים כאן.'}</div>`;
  return (
    header('התיקים', data.loaded ? plural(data.cases.length, 'תיק אחד', 'תיקים') + ', ' + plural(counts.closed, 'אחד ממתין לתשלום', 'ממתינים לתשלום') : '') +
    `<div class="tally">${FILTERS.map(([k, l]) => `<button class="${ui.filter === k && !ui.q ? 'on' : ''}" data-act="filter" data-v="${k}" aria-pressed="${ui.filter === k}"><span class="v">${counts[k]}</span><span class="k">${l}</span></button>`).join('')}</div>` +
    `<div class="searchbox">${icon('search', 'sm')}<input class="search" type="search" placeholder="חיפוש: שם, טלפון, מייל, מספר תיק או חשבונית" value="${esc(ui.q)}" data-input="q" aria-label="חיפוש"></div>` +
    body
  );
}

function invoiceRow(inv) {
  const k = invoiceCheck(inv);
  const say = !k.cases.length ? 'אין תיקים מסומנים' : plural(k.cases.length, 'תיק אחד', 'תיקים') + (k.ok || k.withVat ? '' : k.gap != null ? `, <span class="warm-tx">פער ${money(Math.abs(k.gap))}</span>` : '');
  return `<div class="row" role="button" tabindex="0" data-act="invoice" data-n="${esc(inv.number)}">
    <div class="main"><div class="t">חשבונית ${esc(inv.number)}</div><div class="m">${inv.issued_on ? esc(fmtDay(inv.issued_on)) + '  ·  ' : ''}${say}</div></div>
    <div class="end"><div class="big">${inv.total != null ? money(inv.total) : '—'}</div><div class="small">${inv.paid_on ? 'שולמה ' + esc(fmtDay(inv.paid_on)) : 'ממתינה לתשלום'}</div></div></div>`;
}

function invoicesView() {
  const all = [...data.invoices.values()].sort((a, b) => (b.issued_on || b.created_at || '').localeCompare(a.issued_on || a.created_at || ''));
  const open = all.filter((i) => !i.paid_on);
  const paid = all.filter((i) => i.paid_on);
  const waiting = data.cases.filter((c) => statusOf(c.id) === 'closed' && !fileOf(c.id).invoice_no);
  const sec = (title, rows) => (rows.length ? `<section class="sec"><div class="sec-h"><h2>${title}</h2><span class="n">${rows.length}</span></div><div class="list">${rows.join('')}</div></section>` : '');
  return (
    header('חשבוניות', open.length ? plural(open.length, 'חשבונית אחת ממתינה לתשלום', 'חשבוניות ממתינות לתשלום') : 'אין חשבוניות שממתינות לתשלום') +
    `<div class="actions"><button class="btn primary" data-act="newInvoice">${icon('plus', 'sm')}חשבונית חדשה</button></div>` +
    (waiting.length ? `<p class="note">${plural(waiting.length, 'תיק אחד נסגר ועוד אין לו', 'תיקים נסגרו ועוד אין להם')} חשבונית.</p>` : '') +
    sec('ממתינות לתשלום', open.map(invoiceRow)) +
    sec('שולמו', paid.map(invoiceRow)) +
    (!all.length && data.loaded ? '<div class="sec list empty"><b>עוד אין חשבוניות</b>כשתוציאי חשבונית, מעלים אותה כאן ומסמנים את התיקים שהיא מכסה.</div>' : '')
  );
}

function caseSheet(c) {
  const f = fileOf(c.id);
  const st = statusOf(c.id);
  const docs = docsOf(c.id);
  const has = (k) => docs.some((d) => d.kind === k);
  const kv = (rows) =>
    rows
      .filter(([, v]) => v)
      .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`)
      .join('');
  const copy = (v) => `<button class="link small" data-act="copy" data-v="${esc(v)}">העתקה</button>`;
  const details = kv([
    ['טלפון', c.phone ? `<a href="${esc(telHref(c.phone))}" dir="ltr">${esc(fmtPhone(c.phone))}</a>` : ''],
    ['מייל', c.email ? `<span dir="ltr">${esc(c.email)}</span>` : ''],
    ['בעיה', esc(c.problem)],
    ['נחסם', c.blocked_on ? fmtDay(c.blocked_on) : ''],
    ['צפי שחרור', c.release ? fmtDay(c.release) : ''],
    ['שוחרר', c.released_on ? fmtDay(c.released_on) : ''],
    ['התשלום שלך', +c.lin_cost > 0 ? money(c.lin_cost) : ''],
  ]);
  const acct = kv([
    ['מייל מאובטח', f.acct_email ? `<span dir="ltr">${esc(f.acct_email)}</span> ${copy(f.acct_email)}` : ''],
    ['קישור לחשבון', f.acct_link ? (/^https?:\/\/\S+$/i.test(f.acct_link) ? `<a href="${esc(f.acct_link)}" target="_blank" rel="noopener noreferrer">פתיחה</a> ${copy(f.acct_link)}` : `<span dir="ltr">${esc(f.acct_link)}</span>`) : ''],
    ['פלטפורמה', esc(f.platform)],
    ['תקלה', esc(f.issue)],
    ['מפתח טלפון', f.key_phone ? `<span dir="ltr" class="key">${esc(f.key_phone)}</span> ${copy(f.key_phone)}` : ''],
    ['מפתח מייל', f.key_email ? `<span dir="ltr" class="key">${esc(f.key_email)}</span> ${copy(f.key_email)}` : ''],
    ['המכתב נשלח', f.sent_on ? fmtDay(f.sent_on) : ''],
    ['נפתר', f.solved ? SOLVED[f.solved] : ''],
    ['הערה', f.note ? esc(f.note) : ''],
  ]);
  const docList = docs
    .map((d) => `<li><span class="x"><b>${esc(DOC_KINDS[d.kind] || 'מסמך')}</b>${d.name ? ' · ' + esc(d.name) : ''}</span><span class="w">${esc(fmtMoment(d.created_at))}</span><button class="btn small-btn" data-act="openDoc" data-path="${esc(d.path)}">פתיחה</button></li>`)
    .join('');
  const upload = (kind, label, primary) =>
    `<label class="btn${primary ? '' : ' ghost'} upload">${icon('clip', 'sm')}${label}<input type="file" accept="${FILE_ACCEPT}" data-upload="${kind}" data-id="${esc(c.id)}" hidden></label>`;
  const invRow = f.invoice_no ? data.invoices.get(f.invoice_no) : null;
  const num = waNumber(c.phone);
  return `<div class="grab"></div>
    <div class="sheet-h"><span class="av">${initials(c)}</span><h3>${who(c)}</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div>${statusTag(st)}${caseNo(c) ? ` <span class="tag">תיק מס׳ ${caseNo(c)}</span>` : ''}</div>
    ${c.phone ? `<div class="actions">${num ? `<a class="btn wa" href="https://wa.me/${esc(num)}" target="_blank" rel="noopener noreferrer">${icon('wa', 'sm')}וואטסאפ</a>` : ''}<a class="btn" href="${esc(telHref(c.phone))}">${icon('phone', 'sm')}חיוג</a></div>` : ''}
    <div class="card"><h4>איפה התיק עומד</h4>
      <div class="stagebar" style="grid-template-columns:repeat(3,1fr);margin:0">${Object.entries(LIN_STATUS)
        .map(([v, l]) => `<button class="${st === v ? 'on' : ''}" data-act="status" data-id="${esc(c.id)}" data-v="${v}">${l}</button>`)
        .join('')}</div>
      ${st ? `<div class="field"><label for="inv_no">מספר חשבונית</label><div class="two" style="grid-template-columns:1fr auto;align-items:end"><input id="inv_no" class="input" dir="ltr" inputmode="numeric" value="${esc(f.invoice_no || '')}" data-invno="${esc(c.id)}"><button class="btn" data-act="saveInvNo" data-id="${esc(c.id)}">שמירה</button></div></div>
        ${invRow ? `<p class="hint">החשבונית הועלתה${invRow.paid_on ? ' ושולמה ב־' + esc(fmtDay(invRow.paid_on)) : ' וממתינה לתשלום'}. <button class="link" data-act="invoice" data-n="${esc(invRow.number)}">לפרטים</button></p>` : f.invoice_no ? '<p class="hint">עוד לא הועלתה חשבונית עם המספר הזה. מעלים אותה ב"חשבוניות".</p>' : ''}` : ''}
    </div>
    <div class="card"><h4>מסמכים</h4>${docList ? `<ul class="docs">${docList}</ul>` : ''}
      ${!has('letter') || !has('poa') ? `<p class="hint" style="margin:${docList ? '10px' : '0'} 0 0">חסר: ${[!has('letter') ? 'המכתב' : '', !has('poa') ? 'ייפוי הכוח' : ''].filter(Boolean).join(' ו')}.</p>` : ''}
      <div class="actions wrap">${upload('letter', 'העתק המכתב', !has('letter'))}${upload('poa', 'ייפוי כוח', has('letter') && !has('poa'))}${upload('other', 'מסמך אחר')}</div></div>
    <div class="card"><h4>פרטי החשבון</h4>${acct ? `<dl class="kv">${acct}</dl>` : '<p class="hint" style="margin:0">עוד לא נרשמו פרטי החשבון.</p>'}
      <button class="btn ghost" style="margin-top:10px;width:100%" data-act="edit" data-id="${esc(c.id)}">${acct ? 'עריכה' : 'למלא פרטי חשבון'}</button>
      ${f.updated_at ? `<p class="hint" style="margin:8px 0 0">עודכן ${esc(fmtMoment(f.updated_at))}</p>` : ''}</div>
    <div class="card"><h4>פרטי הלקוח</h4><dl class="kv">${details}</dl></div>`;
}

function editSheet(c, d) {
  const f = (k, label, type = 'text', ltr = true) =>
    `<div class="field"><label for="e_${k}">${label}</label><input id="e_${k}" class="input" type="${type}"${ltr ? ' dir="ltr"' : ''} data-draft="${k}" value="${esc(d[k] || '')}"></div>`;
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>פרטי החשבון: ${who(c)}</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    ${f('acct_email', 'המייל המאובטח שפתחנו לחשבון', 'email')}
    ${f('acct_link', 'קישור לחשבון', 'url')}
    <div class="two">${f('platform', 'פלטפורמה', 'text', false)}${f('issue', 'תקלה', 'text', false)}</div>
    ${f('key_phone', 'מפתח טלפון')}
    ${f('key_email', 'מפתח מייל')}
    <div class="field"><label for="e_sent">המכתב נשלח ב</label><input id="e_sent" class="input" type="date" data-draft="sent_on" value="${esc(d.sent_on || '')}"></div>
    <div class="field"><label>נפתר?</label><div class="chips">${Object.entries(SOLVED)
      .map(([v, l]) => `<button type="button" class="chip ${(d.solved || '') === v ? 'on' : ''}" data-act="pick" data-g="solved" data-v="${v}">${l}</button>`)
      .join('')}</div></div>
    <div class="field"><label for="e_note">הערה</label><textarea id="e_note" class="input" data-draft="note">${esc(d.note || '')}</textarea></div>
    <div class="sticky-save"><button class="btn primary" data-act="saveEdit" data-id="${esc(c.id)}" ${d.busy ? 'disabled' : ''}>${d.busy ? 'שומר…' : 'שמירה'}</button></div>`;
}

// A new invoice: number, total, date, the file, and the cases it covers. The cases already marked
// "closed" without an invoice are ticked to start with.
// Cases that already carry this invoice number (typed in the case card) belong to it.
const linkedTo = (number) => (number ? data.cases.filter((c) => fileOf(c.id).invoice_no === number).map((c) => c.id) : []);
const pickedIds = (d) => [...new Set([...d.picked, ...linkedTo(normInvoice(d.number))])];

function newInvoiceSheet(d) {
  const linked = linkedTo(normInvoice(d.number));
  const ids = pickedIds(d);
  const pick = data.cases
    .filter((c) => linked.includes(c.id) || (statusOf(c.id) !== 'paid' && (!fileOf(c.id).invoice_no || d.picked.includes(c.id))))
    .sort((a, b) => (statusOf(b.id) === 'closed') - (statusOf(a.id) === 'closed'));
  const picked = data.cases.filter((c) => ids.includes(c.id));
  const sum = picked.reduce((s, c) => s + (+c.lin_cost || 0), 0);
  const total = d.total === '' || d.total == null ? null : +d.total;
  const gap = total == null ? null : Math.round((total - sum) * 100) / 100;
  const vat = total != null && sum > 0 && Math.abs(total - sum * 1.18) < 1;
  const ready = normInvoice(d.number) && picked.length && !d.busy;
  const check = !picked.length
    ? '<p class="hint">מסמנים למטה את התיקים שהחשבונית מכסה.</p>'
    : total == null
    ? `<p class="hint">סכום התיקים שסומנו: ${money(sum)}.</p>`
    : gap === 0 || vat
    ? `<div class="okbox">הסכום מתאים${vat ? ' כולל מע״מ' : ''}: ${money(total)} בחשבונית, ${money(sum)} לפי התיקים.</div>`
    : `<div class="warnbox">הסכום לא מתאים: ${money(total)} בחשבונית, ${money(sum)} לפי התיקים שסומנו (פער ${money(Math.abs(gap))}). אפשר לשמור בכל זאת, וזה יופיע אצלו כפער.</div>`;
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>חשבונית חדשה</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="two">
      <div class="field"><label for="n_num">מספר חשבונית</label><input id="n_num" class="input" dir="ltr" inputmode="numeric" data-draft="number" value="${esc(d.number || '')}"></div>
      <div class="field"><label for="n_total">סכום ₪</label><input id="n_total" class="input" type="number" inputmode="decimal" data-draft="total" value="${esc(d.total ?? '')}"></div>
    </div>
    <div class="field"><label for="n_day">תאריך החשבונית</label><input id="n_day" class="input" type="date" data-draft="issued_on" value="${esc(d.issued_on || today())}"></div>
    <div class="field" data-live="file"><label>קובץ החשבונית</label><label class="btn ghost upload" style="width:100%">${icon('clip', 'sm')}${d.file ? esc(d.file.name) : 'בחירת קובץ (PDF או תמונה)'}<input type="file" accept="${FILE_ACCEPT}" data-invfile="1" hidden></label></div>
    <div data-live="check">${check}</div>
    <div class="field" data-live="pick"><label>התיקים שהחשבונית מכסה</label>${
      pick.length
        ? `<div class="picklist">${pick
            .map(
              (c) => `<label><input type="checkbox" data-pickcase="${esc(c.id)}" ${ids.includes(c.id) ? 'checked' : ''}${linked.includes(c.id) ? ' disabled' : ''}><span class="t">${who(c)}<div class="m">${linked.includes(c.id) ? 'כבר מסומן עם המספר הזה' : esc(LIN_STATUS[statusOf(c.id)])}</div></span><span class="end">${+c.lin_cost > 0 ? money(c.lin_cost) : '—'}</span></label>`
            )
            .join('')}</div>`
        : '<p class="hint">אין תיקים פתוחים בלי חשבונית.</p>'
    }</div>
    <div class="sticky-save" data-live="save"><button class="btn primary" data-act="saveInvoice" ${ready ? '' : 'disabled'}>${d.busy ? 'שומר…' : 'שמירת החשבונית'}</button></div>`;
}

function invoiceSheet(number) {
  const inv = data.invoices.get(number);
  if (!inv) return null;
  const k = invoiceCheck(inv);
  const verdict = !k.cases.length
    ? '<div class="warnbox">אף תיק לא מסומן עם החשבונית הזו.</div>'
    : k.total == null
    ? ''
    : k.ok || k.withVat
    ? `<div class="okbox">הסכום מתאים${k.withVat ? ' כולל מע״מ' : ''}: ${money(k.total)} בחשבונית, ${money(k.sum)} לפי התיקים.</div>`
    : `<div class="warnbox">לא מתאים: ${money(k.total)} בחשבונית, ${money(k.sum)} לפי התיקים (פער ${money(Math.abs(k.gap))}).</div>`;
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>חשבונית ${esc(inv.number)}</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <dl class="kv" style="margin-top:6px"><dt>סכום</dt><dd>${inv.total != null ? money(inv.total) : '—'}</dd>${inv.issued_on ? `<dt>תאריך</dt><dd>${esc(fmtDay(inv.issued_on, true))}</dd>` : ''}
      <dt>תשלום</dt><dd>${inv.paid_on ? 'שולמה ב־' + esc(fmtDay(inv.paid_on)) : 'ממתינה לתשלום'}</dd></dl>
    ${verdict}
    <div class="actions">${inv.file_path ? `<button class="btn" data-act="openDoc" data-path="${esc(inv.file_path)}">${icon('clip', 'sm')}פתיחת הקובץ</button>` : `<label class="btn upload">${icon('clip', 'sm')}העלאת קובץ החשבונית<input type="file" accept="${FILE_ACCEPT}" data-invupload="${esc(inv.number)}" hidden></label>`}</div>
    ${k.cases.length ? `<div class="sec list" style="margin-top:14px">${k.cases.map(caseRow).join('')}</div>` : ''}
    <div class="sticky-save">${
      inv.paid_on
        ? `<button class="btn ghost" data-act="invoicePaid" data-n="${esc(inv.number)}" data-v="0">ביטול הסימון ששולמה</button>`
        : `<button class="btn primary" data-act="invoicePaid" data-n="${esc(inv.number)}" data-v="1">${icon('check', 'sm')}קיבלתי את התשלום</button>`
    }</div>`;
}

function menuSheet() {
  const s = session.get();
  if (isOwner())
    return `<div class="grab"></div>
    <div class="sheet-h"><h3>המסך של לין</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <p class="hint">מחובר כ־${esc(s?.email || '')}. זה המסך של לין, כמו שהיא רואה אותו.</p>
    <div class="actions"><button class="btn primary" data-act="myApp">חזרה לאפליקציה שלי</button><button class="btn" data-act="reload">רענון</button><button class="btn" data-act="pwEdit">החלפת סיסמה</button><button class="btn danger ghost" data-act="signOut">יציאה מהמסך הזה</button></div>`;
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>החשבון שלך</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <p class="hint">${demo ? 'מצב הדגמה.' : 'מחוברת בתור ' + esc(s?.email || '')}</p>
    <p class="hint">לקוחות לא נשמרים בטלפון הזה. כל פתיחה טוענת אותם מחדש מהשרת.</p>
    <div class="actions"><button class="btn" data-act="reload">רענון</button>${demo ? '' : '<button class="btn" data-act="pwEdit">החלפת סיסמה</button><button class="btn danger ghost" data-act="signOut">יציאה</button>'}</div>`;
}

// A new password from inside the screen. Her first password is a temporary one he gives her.
function passwordSheet(d) {
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>החלפת סיסמה</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <p class="hint">${isOwner() ? 'סיסמה שרק אתה יודע' : 'סיסמה שרק את יודעת'}, לפחות 8 תווים. אחרי השמירה הסיסמה הקודמת כבר לא עובדת.</p>
    <div class="field"><label for="np1">סיסמה חדשה</label><input id="np1" class="input" type="password" autocomplete="new-password" data-draft="pw1" value="${esc(d.pw1 || '')}"></div>
    <div class="field"><label for="np2">שוב, לאישור</label><input id="np2" class="input" type="password" autocomplete="new-password" data-draft="pw2" value="${esc(d.pw2 || '')}"></div>
    <div class="sticky-save"><button class="btn primary" data-act="changePassword">שמירת הסיסמה</button></div>`;
}

function signinView() {
  if (ui.screen === 'setpw')
    return `<div class="signin">${brandBlock()}<h1>בחירת סיסמה</h1><p class="hint">${ui.msg || 'בוחרים סיסמה לכניסה למסך התיקים. לפחות 8 תווים.'}</p>
      <div class="field"><label for="pw1">סיסמה חדשה</label><input id="pw1" class="input" type="password" autocomplete="new-password" data-in="pw1"></div>
      <div class="field"><label for="pw2">שוב, לאישור</label><input id="pw2" class="input" type="password" autocomplete="new-password" data-in="pw2"></div>
      <button class="btn primary" data-act="setPassword">שמירת הסיסמה וכניסה</button></div>`;
  if (ui.screen === 'forgot')
    return `<div class="signin">${brandBlock()}<h1>שכחתי סיסמה</h1><p class="hint">${ui.msg || 'נשלח למייל שלך קישור לבחירת סיסמה חדשה.'}</p>
      <div class="field"><label for="em">אימייל</label><input id="em" class="input" type="email" dir="ltr" autocomplete="username" data-in="email" value="${esc(ui.email)}"></div>
      <button class="btn primary" data-act="sendReset">שליחת קישור</button>
      <p class="hint" style="text-align:center"><button class="link" data-act="toSignin">חזרה לכניסה</button></p></div>`;
  return `<div class="signin">${brandBlock()}<h1>מסך התיקים</h1><p class="hint">${ui.msg || 'כניסה עם האימייל והסיסמה שלך.'}</p>
    <div class="field"><label for="em">אימייל</label><input id="em" class="input" type="email" dir="ltr" autocomplete="username" data-in="email" value="${esc(ui.email)}"></div>
    <div class="field"><label for="pw">סיסמה</label><input id="pw" class="input" type="password" autocomplete="current-password" data-in="pw"></div>
    <button class="btn primary" data-act="signIn">כניסה</button>
    <p class="hint" style="text-align:center"><button class="link" data-act="toForgot">שכחתי סיסמה</button></p></div>`;
}

const inputs = {};

function render() {
  const signedOut = ['signin', 'setpw', 'forgot'].includes(ui.screen);
  $('#nav').style.display = signedOut || ui.screen === 'loading' ? 'none' : '';
  if (signedOut) {
    $('#app').innerHTML = signinView();
    return;
  }
  if (ui.screen === 'loading') {
    $('#app').innerHTML = '<div class="sec list empty">טוען…</div>';
    return;
  }
  const active = document.activeElement;
  const searching = active && active.dataset && active.dataset.input === 'q';
  const pos = searching ? active.selectionStart : null;
  $('#app').innerHTML = ui.tab === 'invoices' ? invoicesView() : casesView();
  if (searching) {
    const s = $('[data-input="q"]');
    if (s) {
      s.focus();
      s.setSelectionRange(pos, pos);
    }
  }
  $('#nav').innerHTML = `<div class="brand"><span class="mark">${icon('unlock', 'sm')}</span><span><b>מסך התיקים</b><small>לין</small></span></div><div class="nav-in">${[
    ['cases', 'תיקים', 'folderCheck'],
    ['invoices', 'חשבוניות', 'clip'],
  ]
    .map(([k, l, ic]) => `<button class="${ui.tab === k ? 'on' : ''}" data-act="tab" data-tab="${k}"${ui.tab === k ? ' aria-current="page"' : ''}>${icon(ic)}<span>${l}</span></button>`)
    .join('')}</div>`;
  renderSheet();
}

function sheetHtml() {
  const c = sheet.id ? byId(sheet.id) : null;
  switch (sheet.kind) {
    case 'case': return c ? caseSheet(c) : null;
    case 'edit': return c ? editSheet(c, sheet.draft) : null;
    case 'newInvoice': return newInvoiceSheet(sheet.draft);
    case 'invoice': return invoiceSheet(sheet.draft.number);
    case 'menu': return menuSheet();
    case 'password': return passwordSheet(sheet.draft);
  }
  return null;
}
function renderSheet() {
  if (!sheet) return;
  const a = document.activeElement;
  if (a && $('#sheet').contains(a) && a.matches('input:not([type=checkbox]):not([type=file]), textarea')) return liveUpdate();
  const html = sheetHtml();
  if (html === null) return closeSheet();
  const el = $('#sheet');
  const top = el.scrollTop;
  el.innerHTML = html;
  el.scrollTop = top;
}
function liveUpdate() {
  const tmp = document.createElement('div');
  tmp.innerHTML = sheetHtml() || '';
  $$('[data-live]', $('#sheet')).forEach((el) => {
    const n = tmp.querySelector(`[data-live="${el.dataset.live}"]`);
    if (n && n.outerHTML !== el.outerHTML) el.replaceWith(n);
  });
}
function openSheet(kind, id = null, draft = {}) {
  sheet = { kind, id, draft };
  const el = $('#sheet');
  el.innerHTML = sheetHtml() || '';
  el.scrollTop = 0;
  el.classList.add('open');
  $('#sheetBack').classList.add('open');
  el.setAttribute('aria-hidden', 'false');
}
function closeSheet() {
  sheet = null;
  $('#sheet').classList.remove('open');
  $('#sheetBack').classList.remove('open');
  $('#sheet').setAttribute('aria-hidden', 'true');
}

let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

// ---------- what each tap does ----------

async function saving(fn, done) {
  if (sheet) sheet.draft.busy = true;
  renderSheet();
  try {
    await fn();
    if (done) toast(done);
    return true;
  } catch (e) {
    if (e.login) return signOut(), false;
    toast('לא נשמר: ' + e.message);
    return false;
  } finally {
    if (sheet) sheet.draft.busy = false;
    render();
  }
}

async function setFile(id, patch) {
  const row = await api.saveFile(id, patch);
  data.files.set(id, row);
}

const actions = {
  tab(el) {
    ui.tab = el.dataset.tab;
    ui.q = '';
    render();
    window.scrollTo(0, 0);
  },
  filter(el) {
    ui.filter = el.dataset.v;
    ui.q = '';
    render();
  },
  open: (el) => openSheet('case', el.dataset.id),
  close: () => closeSheet(),
  menu: () => openSheet('menu'),
  myApp: () => (location.href = './'),
  pwEdit: () => openSheet('password', null, { pw1: '', pw2: '' }),
  async changePassword() {
    const { pw1 = '', pw2 = '' } = sheet.draft;
    if (pw1.length < 8) return toast('הסיסמה צריכה להיות לפחות 8 תווים');
    if (pw1 !== pw2) return toast('שתי הסיסמאות לא זהות');
    try {
      await authCall('user', { password: pw1 }, { method: 'PUT', bearer: await token() });
      sheet.draft = {};
      closeSheet();
      toast('הסיסמה הוחלפה');
    } catch (e) {
      if (e.login) return signOut();
      toast('לא נשמר: ' + e.message);
    }
  },
  reload() {
    closeSheet();
    data.loaded = false;
    render();
    loadAll();
  },
  signOut,
  async status(el) {
    const id = el.dataset.id;
    const v = el.dataset.v;
    if (statusOf(id) === v) return;
    await saving(() => setFile(id, { status: v }), v === 'closed' ? 'סומן: נסגר, ממתין לתשלום. אפשר להוסיף מספר חשבונית' : 'סומן: ' + LIN_STATUS[v]);
  },
  async saveInvNo(el) {
    const id = el.dataset.id;
    const v = normInvoice($(`[data-invno="${id}"]`)?.value);
    await saving(() => setFile(id, { invoice_no: v }), v ? 'מספר החשבונית נשמר' : 'מספר החשבונית נמחק');
  },
  edit(el) {
    const f = fileOf(el.dataset.id);
    openSheet('edit', el.dataset.id, { acct_email: f.acct_email, acct_link: f.acct_link, platform: f.platform, issue: f.issue, key_phone: f.key_phone, key_email: f.key_email, sent_on: f.sent_on || '', solved: f.solved || '', note: f.note });
  },
  pick(el) {
    sheet.draft[el.dataset.g] = el.dataset.v;
    renderSheet();
  },
  async saveEdit(el) {
    const id = el.dataset.id;
    const d = sheet.draft;
    const ok = await saving(() => setFile(id, { acct_email: d.acct_email, acct_link: d.acct_link, platform: d.platform, issue: d.issue, key_phone: d.key_phone, key_email: d.key_email, sent_on: d.sent_on || null, solved: d.solved || '', note: d.note }), 'נשמר');
    if (ok) openSheet('case', id);
  },
  newInvoice() {
    const picked = data.cases.filter((c) => statusOf(c.id) === 'closed' && !fileOf(c.id).invoice_no).map((c) => c.id);
    openSheet('newInvoice', null, { number: '', total: '', issued_on: today(), picked, file: null });
  },
  async saveInvoice() {
    const d = sheet.draft;
    const number = normInvoice(d.number);
    const ids = pickedIds(d);
    if (!number || !ids.length) return;
    if (data.invoices.has(number) && !confirm('כבר יש חשבונית מספר ' + number + '. לעדכן אותה ולהוסיף לה את התיקים שסומנו?')) return;
    const ok = await saving(async () => {
      const inv = await api.saveInvoice({ number, total: d.total, issued_on: d.issued_on || null }, d.file || null);
      data.invoices.set(inv.number, inv);
      // The cases it covers get the number, and are closed (a case already paid stays paid).
      const rows = await api.saveFiles(ids, { invoice_no: number });
      for (const r of rows) data.files.set(r.case_id, r);
      const open = ids.filter((id) => !statusOf(id));
      if (open.length) for (const r of await api.saveFiles(open, { status: 'closed' })) data.files.set(r.case_id, r);
    }, 'החשבונית נשמרה');
    if (ok) openSheet('invoice', null, { number });
  },
  invoice: (el) => openSheet('invoice', null, { number: el.dataset.n }),
  async invoicePaid(el) {
    const number = el.dataset.n;
    const paid = el.dataset.v === '1';
    const k = invoiceCheck(data.invoices.get(number));
    await saving(async () => {
      data.invoices.set(number, await api.saveInvoice({ number, paid_on: paid ? today() : null }));
      for (const r of await api.saveFiles(k.cases.map((c) => c.id), { status: paid ? 'paid' : 'closed' })) data.files.set(r.case_id, r);
    }, paid ? 'סומן ששולמה' : 'הסימון בוטל');
  },
  async openDoc(el) {
    const w = window.open('', '_blank');
    if (w) w.opener = null;
    try {
      const url = await api.link(el.dataset.path);
      if (w) w.location.replace(url);
      else location.assign(url);
    } catch (e) {
      if (w) w.close();
      toast('לא הצלחתי לפתוח: ' + e.message);
    }
  },
  async copy(el) {
    try {
      await navigator.clipboard.writeText(el.dataset.v);
      toast('הועתק');
    } catch {
      prompt('להעתקה:', el.dataset.v);
    }
  },

  // sign-in
  toForgot() {
    ui.screen = 'forgot';
    ui.msg = '';
    render();
  },
  toSignin() {
    ui.screen = 'signin';
    ui.msg = '';
    render();
  },
  async signIn() {
    const email = (inputs.email || ui.email || '').trim();
    if (!email || !inputs.pw) return toast('צריך אימייל וסיסמה');
    try {
      const d = await authCall('token?grant_type=password', { email, password: inputs.pw });
      inputs.pw = '';
      await enter(sessionFrom(d, email));
    } catch (e) {
      toast('הכניסה נכשלה: ' + e.message);
    }
  },
  async sendReset() {
    const email = (inputs.email || '').trim();
    if (!email) return toast('צריך אימייל');
    try {
      await authCall('recover', { email });
      ui.msg = 'אם האימייל רשום, נשלח אליו קישור. פותחים אותו מהטלפון הזה ובוחרים סיסמה. לא הגיע מייל תוך כמה דקות? מבקשים סיסמה זמנית חדשה.';
      render();
    } catch (e) {
      toast('לא נשלח: ' + e.message);
    }
  },
  async setPassword() {
    const a = inputs.pw1 || '';
    if (a.length < 8) return toast('הסיסמה צריכה להיות לפחות 8 תווים');
    if (a !== inputs.pw2) return toast('שתי הסיסמאות לא זהות');
    try {
      const user = await authCall('user', { password: a }, { method: 'PUT', bearer: pending.access_token });
      inputs.pw1 = inputs.pw2 = '';
      await enter(sessionFrom({ ...pending, user }, user.email));
      pending = null;
      toast('הסיסמה נשמרה');
    } catch (e) {
      toast('לא נשמר: ' + e.message);
    }
  },
};

// After any sign-in: she stays here; he gets a choice to look at her screen or go to his app.
async function enter(s) {
  const role = await roleOf(s);
  session.set(s);
  ui.role = role;
  ui.roleKnown = true;
  ui.msg = '';
  ui.screen = 'main';
  render();
  loadAll();
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = actions[el.dataset.act];
  if (fn) {
    e.preventDefault();
    fn(el);
  }
});
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="button"][data-act]')) {
    e.preventDefault();
    e.target.click();
  }
  if (e.key === 'Enter' && e.target.dataset.in) actions[ui.screen === 'setpw' ? 'setPassword' : ui.screen === 'forgot' ? 'sendReset' : 'signIn']();
  if (e.key === 'Escape' && sheet) closeSheet();
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.in) inputs[t.dataset.in] = t.value;
  else if (t.dataset.input === 'q') {
    ui.q = t.value;
    render();
  } else if (sheet && t.dataset.draft) {
    sheet.draft[t.dataset.draft] = t.value;
    liveUpdate();
  }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.pickcase && sheet) {
    const id = t.dataset.pickcase;
    sheet.draft.picked = t.checked ? [...new Set([...sheet.draft.picked, id])] : sheet.draft.picked.filter((x) => x !== id);
    liveUpdate();
  } else if (t.dataset.invfile && sheet) {
    const file = t.files && t.files[0];
    const bad = checkFile(file);
    if (bad) return toast(bad);
    sheet.draft.file = file;
    renderSheet();
  } else if (t.dataset.invupload) {
    const file = t.files && t.files[0];
    const bad = checkFile(file);
    t.value = '';
    if (bad) return toast(bad);
    const number = t.dataset.invupload;
    await saving(async () => data.invoices.set(number, await api.saveInvoice({ number }, file)), 'הקובץ נשמר');
  } else if (t.dataset.upload) {
    const file = t.files && t.files[0];
    const id = t.dataset.id;
    const kind = t.dataset.upload;
    t.value = '';
    const bad = checkFile(file);
    if (bad) return toast(bad);
    toast('מעלה את הקובץ…');
    await saving(async () => {
      const row = await api.addDoc(id, kind, file);
      if (!data.docs.has(id)) data.docs.set(id, []);
      data.docs.get(id).unshift(row);
    }, 'הקובץ נשמר בתיק');
  } else if (sheet && t.dataset.draft) {
    sheet.draft[t.dataset.draft] = t.value;
    liveUpdate();
  }
});
$('#sheetBack').addEventListener('click', closeSheet);

// ---------- start ----------

let pending = null; // an invite or reset link, until the new password is saved

function start() {
  if (demo) {
    const cases = demoCases();
    const seed = demoFiles(cases);
    api = demoApi({ ...seed, cases: linRows(cases), lin: true });
    ui.role = 'lin';
    ui.screen = 'main';
    render();
    return loadAll();
  }
  api = realApi(headers);
  const h = new URLSearchParams(location.hash.slice(1));
  if (location.hash) history.replaceState(null, '', location.pathname);
  if (h.get('error_code') || h.get('error')) {
    ui.screen = 'forgot';
    ui.msg = /expired/i.test(h.get('error_code') || h.get('error_description') || '')
      ? 'הקישור פג תוקף. אפשר לבקש קישור חדש כאן.'
      : 'הקישור לא עבד. אפשר לבקש קישור חדש כאן.';
    return render();
  }
  if (h.get('access_token') && h.get('refresh_token')) {
    pending = { access_token: h.get('access_token'), refresh_token: h.get('refresh_token'), expires_at: h.get('expires_at'), expires_in: h.get('expires_in') };
    ui.screen = 'setpw';
    ui.msg = h.get('type') === 'invite' ? 'ברוכה הבאה. בוחרים סיסמה, ומעכשיו נכנסים איתה.' : '';
    return render();
  }
  const s = session.get();
  if (!s) {
    ui.screen = 'signin';
    return render();
  }
  ui.email = s.email || '';
  token()
    .then(() => enter(session.get()))
    .catch((e) => {
      if (e.login) {
        ui.screen = 'signin';
        render();
      } else {
        ui.screen = 'main';
        data.error = e.message;
        render();
      }
    });
}
start();

// Fresh data when she comes back to the screen, so two people never work on an old list.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && ui.screen === 'main' && !(sheet && $('#sheet').contains(document.activeElement))) loadAll();
});
