// The controller: which screen is shown, what each tap does, timers and sync.
import { $, $$, esc, today, nowIso, normPhone, waNumber, telHref, money, fmtMoment, fmtDay, dayOf, addDays } from './util.js';
import { state, load, loadDemo, onChange, commit, remove, byId, visible, setCfg, setProducts, backupJson, importJson, refresh, currentSession } from './store.js';
import { cloud, configured, pull, connect, connectLink, readConnectCode, signIn, signOut, headers, onPulled, secondStep } from './cloud.js';
import { CLOUD_URL } from './backend.js';
import { knownHere, remember, status as codeStatus, askCode } from './verify.js';
import * as F from './casefile.js';
import { useIncomeApi, useIncomeServer, realIncomeApi, loadIncome, refreshIncome, connectIncome, income } from './income.js';
import { realApi, demoApi, checkFile } from './shared.js';
import * as M from './model.js';
import * as V from './views.js';
import { parseLead } from './parse.js';
import { formsFor, formMessage } from './siteforms.js';
import { icon } from './icons.js';
import { office, loadOffice, realOffice, demoOffice, entryText, fillEntries, openFile, entriesOf, unreadOf, unreadAll } from './office.js';
import { demoCases, demoProducts, demoFiles, demoIncome, demoDebts } from './demo.js';
import { debtById, newDebtId, putDebt, leftOf } from './debts.js';
import { products, productById, productOf, productFor, amounts, firstPay, snapshot } from './products.js';

const ui = { tab: 'today', leads: 'open', clients: 'process', numbers: 'month', month: '', kind: 'all', whole: '', biz: '', bizf: 'month', plat: 'all', cplat: 'all', q: '' };
let sheet = null; // { kind, id, draft }
// The quick tidy of inquiries with no next step. Kept apart from the sheet, so opening the
// client form from it and coming back keeps the place, the skips and the undo list.
let tidy = null; // { ids, skip, history, counts, front, pending, lockUntil }

// ---------- Rendering ----------

const TABS = [
  ['today', 'היום', 'today'],
  ['leads', 'פניות', 'inbox'],
  // Filled a details form (on the site or in Google) and waits for the payment, every questionnaire
  // from the site, and the links to send.
  ['forms', 'טפסים', 'form'],
  ['clients', 'לקוחות', 'people'],
  // Clients whose account came back and who owe nothing move here, out of the working list.
  ['handled', 'לקוחות סגורים', 'folderCheck', 'סגורים'],
  // One question to a screen: what came in, who still owes, who is billed, how the work goes.
  ['flow', 'הכנסות', 'coin'],
  ['money', 'לגבות', 'bell'],
  ['biz', 'לקוחות שיווק', 'briefcase'],
  ['numbers', 'ביצועים', 'chart'],
];

// A phone shows these and "עוד"; a computer shows all.
let linMade = null; // Lin's new password, only while its sheet is open
const PHONE = ['today', 'leads', 'forms', 'clients', 'flow'];

// The search is on every screen, at the top.
function viewHtml() {
  return V.withSearch(screenHtml(), ui.q);
}
function screenHtml() {
  switch (ui.tab) {
    case 'leads': return V.leadsView(ui.leads, ui.q, ui.plat);
    case 'forms': return V.formsView(ui.q);
    case 'clients': return V.clientsView(ui.clients, ui.q, ui.cplat);
    case 'handled': return V.handledView(ui.q);
    case 'flow': return V.flowView(ui.month, ui.kind, ui.whole);
    case 'money': return V.moneyView();
    case 'numbers': return V.numbersView(ui.numbers);
    case 'biz': return V.bizView(ui.biz, ui.bizf);
    default: return V.todayView(ui.q);
  }
}

// Without a sign-in on this device the app shows only the sign-in screen: no clients, no money.
const gated = () => configured() && (!currentSession() || !secondStep.ok);
// The second step: an approved sign-in opens at once and is checked again in the background.
let stepping = null;
// The link in the questionnaire mail (?form=7) opens that client.
function openFromLink() {
  const no = +new URLSearchParams(location.search).get('form') || 0;
  if (!no || !office.loaded) return;
  history.replaceState(null, '', location.pathname);
  const c = visible().find((x) => entriesOf(x).some((e) => e.id === no));
  if (c) openSheet('case', c.id);
  else toast('השאלון עוד לא נכנס לתיק. הוא יופיע בסנכרון הבא');
}
function step2() {
  if (!configured() || !currentSession()) return;
  if (!stepping) stepping = runStep2().finally(() => (stepping = null));
}
async function runStep2() {
  const el = $('#app');
  try {
    const t = (await headers()).Authorization.slice(7);
    if (!currentSession()) return renderView();
    if (knownHere(t) && !secondStep.ok) {
      secondStep.ok = true;
      renderView();
      pull();
    }
    const st = await codeStatus(t);
    if (st.ok) remember(t, true);
    else {
      remember(t, false);
      secondStep.ok = false;
      if (sheet) closeSheet();
      document.body.classList.add('gated');
      el.dataset.view = 'code';
      $('#nav').innerHTML = '';
      await askCode(el, t, st.mail, () => (signOut(), location.reload()));
    }
    if (secondStep.ok) return;
    secondStep.ok = true;
    renderView();
    pull();
  } catch (e) {
    if (secondStep.ok) return;
    el.dataset.view = 'code';
    document.body.classList.add('gated');
    el.innerHTML = `<div class="gate"><h1>אי אפשר לבדוק את הכניסה</h1><p class="hint">${esc(e.message)}</p><button class="btn primary" data-act="step2">לנסות שוב</button></div>`;
  }
}

function renderGate() {
  document.body.classList.add('gated');
  if (currentSession()) return step2WaitView();
  // Redraws (timers, sync) never wipe what he is typing.
  if ($('#app').dataset.view === 'gate') return;
  if (sheet) closeSheet();
  $('#app').dataset.view = 'gate';
  $('#app').innerHTML = V.gateView(state.cfg.signinEmail);
  $('#nav').innerHTML = '';
  const first = state.cfg.signinEmail ? '#g_pw' : '#g_email';
  setTimeout(() => $(first)?.focus(), 50);
}

// Between the password and the code (or while an approved sign-in is being read).
function step2WaitView() {
  const el = $('#app');
  if (el.dataset.view === 'code' || el.dataset.view === 'wait') return;
  el.dataset.view = 'wait';
  $('#nav').innerHTML = '';
  el.innerHTML = '<div class="gate"><p class="hint">בודק את הכניסה…</p></div>';
}

document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'gate') return;
  e.preventDefault();
  const email = $('#g_email').value.trim();
  const pw = $('#g_pw').value;
  const msg = $('#gateMsg');
  const go = $('#gateGo');
  if (!email || !pw) return (msg.textContent = 'צריך אימייל וסיסמה');
  msg.textContent = '';
  go.disabled = true;
  go.textContent = 'נכנס…';
  try {
    await signIn(email, pw);
    // Lin's login is sent to her own screen and is never kept here, her email included.
    if (!currentSession()) return;
    setCfg({ signinEmail: email });
    secondStep.ok = false;
    renderView();
    step2();
  } catch (err) {
    msg.textContent = err.message || 'הכניסה נכשלה';
    go.disabled = false;
    go.textContent = 'כניסה';
    $('#g_pw').select();
  }
});

function renderView() {
  if (gated()) return renderGate();
  document.body.classList.remove('gated');
  const active = document.activeElement;
  const searching = active && active.dataset && active.dataset.input === 'q';
  const pos = searching ? active.selectionStart : null;
  $('#app').innerHTML = viewHtml();
  $('#app').dataset.view = ui.tab;
  // The search field keeps its cursor while typing; a screen without one just ignores it.
  const s = searching ? $('[data-input="q"]') : null;
  if (s) {
    s.focus();
    s.setSelectionRange(pos, pos);
  }
  renderNav();
}

// Who is signed in and whether everything is saved. Computer only.
function navFoot() {
  const st = !configured() ? 'off' : cloud.status;
  return `<button class="navfoot" data-act="settings"><i class="${st}"></i><span><b>${esc(currentSession()?.email || 'הדגמה')}</b><small>${{ off: 'לא מחובר', ok: 'הכול שמור ומסונכרן', err: 'הסנכרון נכשל', login: 'צריך להתחבר' }[st] || 'מסנכרן…'}</small></span>${icon('gear', 'sm')}</button>`;
}

function renderNav() {
  const waiting = visible().filter((c) => c.stage === 'new').length;
  const forms = V.formsCount();
  const dots = { today: unreadAll().length, leads: waiting, forms };
  const extra = !PHONE.includes(ui.tab);
  // The name block shows only on a computer, where the tabs become a side column.
  $('#nav').innerHTML = `<div class="brand"><img class="mark" src="logo.png" alt=""><span><b>CyberGuard</b><small>${state.cfg.demo ? 'נתוני הדגמה' : 'מנהל השחרורים'}</small></span></div><div class="nav-in">${TABS.map(
    ([k, l, ic, short], i) =>
      `${i === 0 ? '<p class="navh">עבודה שוטפת</p>' : i === 5 ? '<p class="navh">כסף ונתונים</p>' : ''}<button class="${ui.tab === k ? 'on' : ''}${PHONE.includes(k) ? '' : ' more'}" data-act="tab" data-tab="${k}" aria-label="${l}"${ui.tab === k ? ' aria-current="page"' : ''}>${
        dots[k] ? `<span class="dot${k !== 'leads' ? ' blue' : ''}">${dots[k]}</span>` : ''
      }${icon(ic)}${short ? `<span class="lf">${l}</span><span class="ls">${short}</span>` : `<span>${l}</span>`}</button>`
  ).join('')}<button class="morebtn${extra ? ' on' : ''}" data-act="more">${icon('more')}<span>עוד</span></button></div>${navFoot()}`;
  if (navigator.setAppBadge) {
    const n = V.urgentCount();
    (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  }
}

function sheetHtml() {
  const c = sheet.id ? byId(sheet.id) : null;
  const d = sheet.draft;
  switch (sheet.kind) {
    case 'case': return c && !c.deleted ? V.caseSheet(c) : null;
    case 'person': return c && !c.deleted ? V.personSheet(c) : null;
    case 'new': return V.newLeadSheet(d);
    case 'win': return V.winSheet(c, d);
    case 'quote': return V.quoteSheet(c, d);
    case 'lose': return V.loseSheet(c);
    case 'pay': return V.paySheet(c, d);
    case 'edit': return V.editSheet(c, d);
    case 'wa': return V.waSheet(c, waTemplates(c));
    case 'settings': return V.settingsSheet(d);
    case 'product': return V.productSheet(d);
    case 'drop': return c && !c.deleted ? V.dropSheet(c) : null;
    case 'trash': return V.trashSheet();
    case 'tidy': return V.tidySheet(tidyCurrent(), tidyInfo());
    case 'acct': return c && !c.deleted ? V.acctSheet(c, d) : null;
    case 'lin': return c && !c.deleted ? V.linSheet(c, d) : null;
    case 'invoice': return V.invoiceSheet(d.number);
    case 'bizclient': return V.bizClientSheet(d.key);
    case 'debt': return V.debtSheet(d);
    case 'incomekey': return V.incomeKeySheet();
    case 'linlogin': return V.linLoginSheet(linMade);
    case 'more': return `<div class="grab"></div><div class="sheet-h"><h3>עוד</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div><div class="moregrid">${TABS.filter(([k]) => !PHONE.includes(k))
      .map(([k, l, ic]) => `<button data-act="tab" data-tab="${k}">${icon(ic)}<span>${l}</span></button>`)
      .join('')}<button data-act="settings">${icon('gear')}<span>הגדרות</span></button></div>`;
  }
  return null;
}

function renderSheet() {
  if (!sheet) return;
  const html = sheetHtml();
  if (html === null) return closeSheet();
  const el = $('#sheet');
  const top = el.scrollTop;
  el.innerHTML = html;
  el.scrollTop = top;
  if (sheet.kind === 'case') fillEntries(el, () => sheet && sheet.kind === 'case' && renderSheet());
}

// While typing, only the parts that depend on the typed value change, so the keyboard stays open.
function liveUpdate() {
  if (!sheet) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = sheetHtml() || '';
  $$('[data-live]', $('#sheet')).forEach((el) => {
    const n = tmp.querySelector(`[data-live="${el.dataset.live}"]`);
    // Unchanged parts stay as they are, so a tap that is landing on them is not lost.
    if (n && n.outerHTML !== el.outerHTML) el.replaceWith(n);
  });
}

function openSheet(kind, id = null, draft = {}) {
  sheet = { kind, id, draft };
  renderSheet();
  $('#sheet').scrollTop = 0;
  $('#sheet').classList.add('open');
  $('#sheet').classList.toggle('wide', kind === 'case');
  $('#sheetBack').classList.add('open');
  $('#sheet').setAttribute('aria-hidden', 'false');
}

function closeSheet() {
  if (tidy) tidy.pending = null;
  sheet = null;
  $('#sheet').classList.remove('open');
  $('#sheetBack').classList.remove('open');
  $('#sheet').setAttribute('aria-hidden', 'true');
}

let toastTimer;
function toast(text, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(text)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => {
    t.classList.remove('show');
    action.run();
  };
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), action ? 6000 : 2600);
}

// ---------- WhatsApp ----------

const PROBLEM_WORDS = {
  'וואטסאפ נחסם': 'חסימת הוואטסאפ',
  'וואטסאפ נפרץ': 'הוואטסאפ שנפרץ',
  'פייסבוק': 'חשבון הפייסבוק',
  'אינסטגרם': 'חשבון האינסטגרם',
  'עמוד עסקי': 'העמוד העסקי',
  'אימות עסק': 'אימות העסק',
  'גוגל / ג׳ימייל': 'חשבון הגוגל',
  'יוטיוב': 'ערוץ היוטיוב',
  'טיקטוק': 'חשבון הטיקטוק',
};

// The quote in words: price, how it is paid, how long it takes and what happens if it fails.
function quoteText(c, n, about) {
  const amount = +c.amount || 0;
  const p = c.product || null;
  let price = money(amount) + (c.vat === true ? ' כולל מע״מ' : '');
  if (p && p.vat && c.vat === true) {
    const a = amounts(p, true);
    if (a.total === amount) price = `${money(p.price)} + מע״מ (סה״כ ${money(amount)})`;
  }
  const lines = [`היי${n}, מסכם את מה שדיברנו לגבי ${about}:`, `המחיר: ${price}.`];
  if (p) {
    const first = firstPay(p, c.vat === true, amount);
    lines.push(first < amount ? `תשלום: ${money(first)} בתחילת העבודה, והיתרה ${money(amount - first)} בסיום הטיפול.` : 'התשלום מלא בתחילת העבודה.');
    if (p.days) lines.push(`זמן טיפול משוער: ${p.days}.`);
    if (p.terms) lines.push(p.terms);
  }
  lines.push('אפשר להתחיל כבר היום.');
  return lines.join('\n');
}

function waTemplates(c) {
  const n = c.name ? ' ' + c.name.trim().split(/\s+/)[0] : '';
  const about = PROBLEM_WORDS[c.problem] || (c.product ? c.product.name : 'החשבון שלך');
  const o = M.owed(c);
  if (!M.isWon(c)) {
    return [
      ...(c.stage === 'quoted' && +c.amount > 0 ? [{ label: 'הצעת המחיר', text: quoteText(c, n, about) }] : []),
      ...formsFor(c.problem).map((f) => ({ label: 'שאלון. ' + f.label, text: formMessage(f, n) })),
      { label: 'מענה ראשון', text: `היי${n}, ראיתי את הפנייה שלך לגבי ${about}. אפשר לדבר עכשיו כמה דקות?` },
      { label: 'לא הצלחתי להשיג', text: `היי${n}, ניסיתי להתקשר אליך לגבי ${about}. מתי נוח לך שנדבר?` },
      { label: 'מעקב אחרי הצעת מחיר', text: `היי${n}, רציתי לבדוק אם נשארו שאלות לגבי ההצעה. אפשר להתחיל כבר היום.` },
      { label: 'פנייה ישנה: עדיין צריך?', text: `היי${n}, פנית אלינו לפני כמה זמן לגבי ${about}. עדיין צריך עזרה? אשמח לעזור.` },
    ];
  }
  return [
    { label: 'עדכון: אני על זה', text: `היי${n}, עדכון קצר: אני מטפל ב${about} ואעדכן אותך ברגע שיש התקדמות.` },
    { label: 'החשבון שוחרר', text: `היי${n}, החשבון שלך שוחרר בהצלחה!${o > 0 ? ` נשאר להסדיר ${money(o)}.` : ' תודה שבחרת בנו.'}` },
    { label: 'תזכורת תשלום', text: `היי${n}, תזכורת לגבי התשלום על ${about}${o > 0 ? `: ${money(o)}` : ''}. תודה!` },
  ];
}

// The first WhatsApp or call to a new lead counts as contact, so the timer stops by itself.
// Writing or calling someone who filled a form also means he saw the form.
function touch(c) {
  if (c.stage !== 'new') {
    if (!c.first_contact_at || c.form_pending_at) {
      if (!c.first_contact_at) c.first_contact_at = nowIso();
      c.form_pending_at = null;
      commit(c);
    }
    return;
  }
  const before = JSON.parse(JSON.stringify(c));
  M.markContacted(c);
  commit(c);
  toast('סימנתי שיצרת קשר', { label: 'ביטול', run: () => commit(Object.assign(c, before)) });
}

// ---------- Taps ----------

function followupTime(k) {
  const d = new Date();
  if (k === '1h') return new Date(Date.now() + 3600000).toISOString();
  if (k === 'eve') {
    d.setHours(19, 0, 0, 0);
    if (d.getTime() <= Date.now()) return new Date(Date.now() + 3600000).toISOString();
    return d.toISOString();
  }
  if (k === 'tmr') d.setDate(d.getDate() + 1);
  if (k === '3d') d.setDate(d.getDate() + 3);
  if (k === '7d') d.setDate(d.getDate() + 7);
  if (k === '14d') d.setDate(d.getDate() + 14);
  d.setHours(9, 0, 0, 0);
  return d.toISOString();
}

const toLocalInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const LIN_WORDS = { '': 'בטיפול', closed: 'נסגר, ממתין לתשלום', paid: 'שולם ללין' };
function csv() {
  const cols = ['שם', 'טלפון', 'שלב', 'מקור', 'פנה דרך', 'בעיה', 'פנה ב', 'הפך ללקוח ב', 'מחיר', 'שולם', 'נשאר לגבות', 'לגבות ב', 'נחסם', 'צפי שחרור', 'שוחרר', 'עלות מול לין', 'מצב מול לין', 'חשבונית של לין', 'מייל מאובטח', 'פלטפורמה', 'סיבה שלא נסגר', 'הערות'];
  // A name from a website form could start like a formula; Excel then shows it as plain text.
  const q = (v) => {
    let t = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
    return '"' + t.replace(/"/g, '""') + '"';
  };
  const rows = visible().map((c) =>
    [c.name, c.phone, M.inForms(c) ? M.FORM_LABEL : M.STAGES[c.stage], c.source, c.channel, c.problem, dayOf(c.entered_at), dayOf(c.closed_at), c.amount || '', M.paid(c) || '', M.owed(c) || '', M.owedDueDay(c) || (M.owed(c) ? 'בשחרור' : ''), c.blocked_on, c.release, c.released_on, c.lin_cost || '', M.isWon(c) ? LIN_WORDS[F.linStatus(c)] : '', F.invoiceNo(c), F.fileOf(c)?.acct_email || '', F.fileOf(c)?.platform || '', c.lost_reason, c.notes]
      .map(q)
      .join(',')
  );
  return '﻿' + [cols.map(q).join(','), ...rows].join('\r\n');
}

// Someone already here with this phone: a matter still running first, else the newest inquiry.
function dupOf(phone) {
  const p = normPhone(phone);
  if (p.length < 9) return null;
  const all = visible()
    .filter((c) => normPhone(c.phone) === p)
    .sort((a, b) => (b.entered_at || '').localeCompare(a.entered_at || ''));
  return all.find(M.isRunning) || all[0] || null;
}
// What the new-inquiry form says about that person.
function setDup(d) {
  const dup = dupOf(d.phone);
  d.dup = dup ? dup.name || dup.phone : '';
  d.dupId = dup ? dup.id : '';
  d.dupRunning = !!dup && M.isRunning(dup);
  d.dupNo = dup ? M.caseNo(dup) : null;
  d.dupN = dup ? M.personOf(dup, visible()).length : 0;
}

function applyParsed(found) {
  const d = sheet.draft;
  const got = [];
  if (found.phone) {
    d.phone = found.phone;
    got.push('מספר');
  }
  if (found.name && !d.name) {
    d.name = found.name;
    got.push('שם');
  }
  if (found.problem && !d.problem) {
    d.problem = found.problem;
    got.push('סוג בעיה');
  }
  if (found.message) d.message = found.message;
  if (!d.channel) d.channel = 'וואטסאפ';
  setDup(d);
  d.found = got.length ? 'מילאתי: ' + got.join(', ') + '. בדוק ושמור.' : 'לא מצאתי מספר בטקסט. אפשר להקליד אותו.';
  renderSheet();
}

// The product and the VAT choice are kept on the case with a copy of the product.
function setProduct(c, p, vat) {
  if (!p) {
    if (c.product) M.addLog(c, 'הוסר המוצר ' + c.product.name);
    c.product = null;
    c.vat = null;
    return;
  }
  const v = p.vat ? vat === '1' : null;
  if (!c.product || c.product.id !== p.id) M.addLog(c, 'מוצר: ' + p.name + (p.vat ? (v ? ', עם מע״מ' : ', בלי מע״מ') : ''));
  c.product = snapshot(p);
  c.vat = v;
}

// A tap on a save button that is not ready: go to what is missing, light it up and say what to do.
function showNeed(need) {
  const amount = sheet.kind === 'quote' ? '#q_amount' : '#w_amount';
  const where = {
    vat: ['#f_vat', 'בחר כאן אם העסקה עם מע״מ או בלי. המחיר יתמלא לבד.'],
    amount: [amount, 'כתוב כאן את המחיר.'],
    paid: ['#w_paid', 'כתוב כאן כמה שילם.'],
    over: ['#w_paid', 'הסכום ששילם גדול מהמחיר. תקן כאן.'],
    name: ['#d_name', 'כתוב כאן את שם הלקוח.'],
    sum: ['#d_amount', 'כתוב כאן כמה הוא חייב.'],
    pay: ['#d_pay', 'כתוב כאן כמה שילם, או לחץ "הכל".'],
    payOver: ['#d_pay', 'הסכום גדול ממה שנשאר לו לשלם. תקן כאן.'],
  }[need];
  if (!where) return;
  const el = $(where[0], $('#sheet'));
  toast(where[1]);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const box = el.closest('.field') || el;
  box.classList.remove('flash');
  void box.offsetWidth;
  box.classList.add('flash');
  setTimeout(() => box.classList.remove('flash'), 1800);
  if (el.matches('input')) el.focus({ preventScroll: true });
}

// Picking a product, or with/without VAT, fills the price (and in the client form the first payment).
function priceFromProduct(g) {
  const d = sheet.draft;
  const c = byId(sheet.id);
  if (g === 'prod') d.vat = '';
  const p = productOf(c, d.prod);
  if (!p) return;
  const win = sheet.kind === 'win';
  if (p.vat && !d.vat) {
    d.amount = '';
    if (win) d.paidNow = '';
    return;
  }
  const total = amounts(p, d.vat === '1').total;
  d.amount = String(total);
  if (win) d.paidNow = String(firstPay(p, d.vat === '1', total));
}

// ---------- Quick tidy ----------

// The inquiry shown now: the one just brought back by "ביטול" first, then the list as it
// was when the tidy started (newest first), skipping what was decided or skipped.
function tidyOk(id) {
  const c = byId(id);
  return c && !c.deleted && M.needsNext(c) && !tidy.skip.has(id) ? c : null;
}
function tidyCurrent() {
  if (!tidy) return null;
  if (tidy.front) {
    const c = tidyOk(tidy.front);
    if (c) return c;
    tidy.front = null;
  }
  for (const id of tidy.ids) {
    const c = tidyOk(id);
    if (c) return c;
  }
  return null;
}
function tidyInfo() {
  const left = tidy.ids.filter((id) => tidyOk(id)).length;
  const skipped = tidy.ids.filter((id) => tidy.skip.has(id) && byId(id) && M.needsNext(byId(id))).length;
  // How many reminders already fall on each day, so a whole batch does not land on one morning.
  const fuOn = {};
  for (const c of visible()) if (M.isOpen(c) && c.followup_at) fuOn[dayOf(c.followup_at)] = (fuOn[dayOf(c.followup_at)] || 0) + 1;
  const last = tidy.history[tidy.history.length - 1];
  return { start: tidy.ids.length, left, skipped, counts: tidy.counts, fuOn, last: last ? last.text : '' };
}
function startTidy() {
  const ids = visible()
    .filter(M.needsNext)
    .sort((a, b) => (b.entered_at || '').localeCompare(a.entered_at || ''))
    .map((c) => c.id);
  tidy = { ids, skip: new Set(), history: [], counts: { fu: 0, lost: 0, won: 0, drop: 0 }, front: null, pending: null, lockUntil: 0 };
}
// After each decision the next card appears; taps for a moment after that are ignored, so a
// double tap cannot decide the next inquiry before it was read.
function tidyNext(entry) {
  if (entry) {
    tidy.history.push(entry);
    if (entry.kind !== 'skip') tidy.counts[entry.kind]++;
  }
  tidy.lockUntil = Date.now() + 600;
  openSheet('tidy');
}
const firstName = (c) => (c.name || fmtPhoneShort(c.phone) || 'ללא שם').trim().split(/\s+/)[0];
const fmtPhoneShort = (p) => (p || '').replace(/\D/g, '').slice(-4);

const actions = {
  step2: () => ($('#app').dataset.view = '', step2(), renderView()),
  more: () => openSheet('more'),
  entryRetry(el) {
    office.full.delete(+el.dataset.n);
    renderSheet();
  },
  // Takes the invoices from morning now. The first time it asks for the key.
  async takeIncome(el) {
    if (state.cfg.demo) return toast('בהדגמה אין חיבור לחשבונית ירוקה');
    if (!income.connected) return openSheet('incomekey');
    if (el.classList.contains('busy')) return;
    el.classList.add('busy');
    el.disabled = true;
    try {
      const r = await refreshIncome();
      toast('עודכן מחשבונית ירוקה, ' + r.count + ' מסמכים נבדקו');
    } catch (e) {
      toast(e.message);
    }
    refresh();
  },
  // His answer about two equal sums: the same money (the receipt's id) or two payments ("none").
  samePay(el) {
    const c = byId(el.dataset.id);
    const p = c && c.payments && c.payments[+el.dataset.i];
    if (!p) return;
    p.doc = el.dataset.doc;
    commit(c);
    toast(p.doc === 'none' ? 'נרשם: שני תשלומים שונים' : 'נרשם: אותו תשלום, נספר פעם אחת');
  },
  incomeKey: () => openSheet('incomekey'),
  async saveIncomeKey(el) {
    const id = $('#ik_id').value.trim();
    const secret = $('#ik_secret').value.trim();
    const msg = $('#ikMsg');
    if (!id || !secret) return (msg.textContent = 'צריך להדביק גם את המזהה וגם את הסוד');
    msg.textContent = '';
    el.disabled = true;
    el.textContent = 'מתחבר ומביא נתונים…';
    try {
      const r = await connectIncome(id, secret);
      closeSheet();
      refresh();
      toast('חשבונית ירוקה מחוברת, ' + r.count + ' מסמכים הגיעו');
    } catch (e) {
      msg.textContent = e.message;
      el.disabled = false;
      el.textContent = 'חיבור ועדכון';
    }
  },
  qfile: (el) => openFile(+el.dataset.e, +el.dataset.n, toast),
  copyEntry(el) {
    const e = office.full.get(+el.dataset.n);
    if (e) actions.copy({ dataset: { v: entryText(e) } });
  },
  async sendUpdate(el) {
    const id = el.dataset.id;
    const body = (office.drafts[id] || '').trim();
    if (!body) return toast('צריך לכתוב מה העדכון');
    try {
      const u = await office.api.send({ case_id: id, kind: el.dataset.k, body, name: el.dataset.name });
      office.updates.unshift(u);
      office.drafts[id] = '';
      document.activeElement?.blur?.();
      renderSheet();
      toast(u.mailed ? 'נשלח ללין' : 'נשמר בתיק, אבל המייל לא יצא');
    } catch (e) {
      toast('לא נשלח: ' + e.message);
    }
  },
  tab(el) {
    if (sheet && sheet.kind === 'more') closeSheet();
    ui.tab = el.dataset.tab;
    ui.q = '';
    renderView();
    window.scrollTo(0, 0);
  },
  filter(el) {
    ui[el.dataset.k] = el.dataset.v;
    renderView();
  },
  goto(el) {
    ui.tab = el.dataset.tab;
    ui.q = '';
    if (el.dataset.k) ui[el.dataset.k] = el.dataset.v;
    renderView();
    window.scrollTo(0, 0);
  },
  open(el) {
    const id = el.dataset.id;
    openSheet('case', id);
    // Opening the client marks what Lin wrote as read.
    if (unreadOf(id))
      office.api.seen(id).then(() => {
        office.updates.forEach((u) => u.case_id === id && u.who === 'lin' && !u.seen && (u.seen = nowIso()));
        renderView();
      }).catch(() => {});
  },
  // A marketing client from morning: their invoices.
  bizclient(el) {
    openSheet('bizclient', null, { key: el.dataset.key });
  },
  // ---------- Debtors (tab "שיווק") ----------
  newDebt() {
    openSheet('debt', null, { name: '', amount: '', what: '', since: today(), phone: '', note: '' });
  },
  debt(el) {
    const x = debtById(el.dataset.id);
    if (!x) return;
    openSheet('debt', null, { id: x.id, name: x.name || '', amount: String(x.amount ?? ''), what: x.what || '', since: x.since || '', phone: x.phone || '', note: x.note || '', pay: '', payDay: today() });
  },
  saveDebt(el) {
    const d = sheet.draft;
    const name = String(d.name || '').trim();
    if (!name || !(+d.amount > 0)) return showNeed(el.dataset.need);
    const fields = { name, amount: +d.amount, what: String(d.what || '').trim(), since: d.since || today(), phone: String(d.phone || '').trim(), note: String(d.note || '').trim() };
    const x = d.id ? debtById(d.id) : null;
    if (x) {
      // A payment typed above and not yet recorded is recorded with the details, never dropped.
      const pay = +d.pay || 0;
      const next = { ...x, ...fields };
      if (pay > 0 && pay > leftOf(next)) return showNeed('payOver');
      if (pay > 0) next.payments = [...(x.payments || []), { day: d.payDay || today(), amount: pay }];
      const n = putDebt(next);
      closeSheet();
      toast(pay > 0 ? 'נשמר, ונרשם תשלום של ' + money(pay) + (leftOf(n) > 0 ? '. נשאר ' + money(leftOf(n)) : '. שולם הכל') : 'הפרטים של ' + name + ' נשמרו');
    } else {
      const n = putDebt({ id: newDebtId(), ...fields, payments: [], by: 'app' });
      closeSheet();
      toast(name + ' נוסף לחייבים: ' + money(leftOf(n)));
    }
  },
  payDebt(el) {
    const d = sheet.draft;
    const x = debtById(d.id);
    if (!x) return;
    const pay = +d.pay || 0;
    if (!(pay > 0) || pay > leftOf(x)) return showNeed(el.dataset.need);
    const before = x;
    const n = putDebt({ ...x, payments: [...(x.payments || []), { day: d.payDay || today(), amount: pay }] });
    const undo = { label: 'ביטול', run: () => putDebt(before) };
    if (leftOf(n) > 0) {
      Object.assign(d, { pay: '', payDay: today() });
      renderSheet();
      toast('נרשם תשלום של ' + money(pay) + '. נשאר ' + money(leftOf(n)), undo);
    } else {
      closeSheet();
      toast(n.name + ' שילם הכל וירד מהרשימה', undo);
    }
  },
  delDebt(el) {
    const x = debtById(el.dataset.id);
    if (!x || !confirm('למחוק את ' + x.name + ' מרשימת החייבים?')) return;
    putDebt({ ...x, deleted: true });
    closeSheet();
    toast(x.name + ' נמחק מהרשימה', { label: 'ביטול', run: () => putDebt({ ...x, deleted: false }) });
  },
  // The client file: every inquiry of this person.
  person(el) {
    openSheet('person', el.dataset.id);
  },
  // A new inquiry for someone already here, with what is known about them filled in.
  newFor(el) {
    const c = byId(el.dataset.id);
    if (!c) return;
    const group = M.personOf(c, visible());
    const d = {
      state: 'פנייה חדשה, עוד לא דיברנו',
      phone: c.phone || '',
      name: (group.find((x) => x.name) || c).name || '',
      email: (group.find((x) => x.email) || {}).email || '',
      source: group.some(M.isWon) ? 'לקוח חוזר' : '',
    };
    setDup(d);
    openSheet('new', null, d);
  },
  close() {
    // The client form opened from the tidy goes back to the tidy, not out of it.
    if (sheet && sheet.kind === 'win' && tidy && tidy.pending) {
      tidy.pending = null;
      return openSheet('tidy');
    }
    closeSheet();
  },
  settings: () => openSheet('settings', null, { email: state.cfg.session?.email || '' }),
  newLead: () => openSheet('new', null, { state: 'פנייה חדשה, עוד לא דיברנו' }),

  wa(el) {
    openSheet('wa', el.dataset.id);
  },
  sendWa(el) {
    const c = byId(el.dataset.id);
    const t = waTemplates(c)[+el.dataset.i];
    const num = waNumber(c.phone);
    if (!num) return toast('אין מספר טלפון');
    window.open('https://wa.me/' + num + '?text=' + encodeURIComponent(t.text), '_blank');
    openSheet('case', c.id);
    touch(c);
  },
  call(el) {
    const c = byId(el.dataset.id);
    if (!c.phone) return toast('אין מספר טלפון');
    touch(c);
    location.href = telHref(c.phone);
  },

  stage(el) {
    const c = byId(el.dataset.id);
    const v = el.dataset.v;
    // "מילא טופס": he waits for the payment there, and leaves it by paying (or "לא נסגר").
    if (v === 'form') {
      if (M.inForms(c)) return;
      M.markForm(c, nowIso(), 'סימנת שמילא טופס');
      commit(c);
      return toast('עבר ל"מילאו טופס". כשישלם, לוחצים "שילם"');
    }
    // A step back from the form takes him out of "מילאו טופס".
    if (M.inForms(c)) {
      c.form_at = null;
      M.addLog(c, 'הוצא מ"מילאו טופס"');
      if (c.stage === v) return commit(c);
      if (v !== 'quoted') commit(c);
    }
    // A quote always comes with its price.
    if (v === 'quoted') return actions.quote(el);
    if (c.stage === v) return;
    M.setStage(c, v);
    commit(c);
  },
  quote(el) {
    const c = byId(el.dataset.id);
    if (tidy) tidy.pending = null;
    // From the client form, the price already typed there carries over.
    const from = sheet && sheet.kind === 'win' ? sheet.draft : null;
    const typed = from && +from.amount > 0 ? from.amount : '';
    // The product: the one already on the quote, the one picked in the client form, or (only when no
    // price was agreed yet) the one set for this problem, so an agreed price is never replaced.
    const p = productOf(c, from && from.prod) || (c.product ? productOf(c, c.product.id) : null) || (!typed && !(+c.amount > 0) ? productFor(c.problem) : null);
    const vat = from && from.prod ? from.vat || '' : c.product ? (c.vat === true ? '1' : c.vat === false ? '0' : '') : '';
    let amount = typed || (+c.amount > 0 ? c.amount : '');
    if (!amount && p && !p.vat) amount = amounts(p, false).total;
    if (!amount && !p) amount = state.cfg.prices[c.problem] || '';
    openSheet('quote', c.id, { amount, prod: p ? p.id : '', vat, fu: 'tmr' });
  },
  formSeen(el) {
    const c = byId(el.dataset.id);
    if (!c || !c.form_pending_at) return;
    const was = c.form_pending_at;
    c.form_pending_at = null;
    commit(c);
    toast('סימנתי שראית את הטופס', { label: 'ביטול', run: () => commit(Object.assign(c, { form_pending_at: was })) });
  },
  calcRelease(el) {
    const c = byId(el.dataset.id);
    if (!M.fillRelease(c, state.cfg.blockDays)) return;
    commit(c);
    toast('צפי השחרור: ' + fmtDay(c.release, true));
  },
  calcReleaseAll() {
    const list = visible().filter((c) => M.isWon(c) && !c.release && !c.released_on && c.blocked_on);
    if (!list.length) return;
    const days = state.cfg.blockDays;
    if (!confirm(`לחשב צפי שחרור ל־${list.length} לקוחות: יום החסימה ועוד ${days} ימים? אפשר לשנות כל אחד אחר כך בעריכה.`)) return;
    for (const c of list) {
      M.fillRelease(c, days);
      commit(c, { silent: true });
    }
    refresh();
    toast('חושב צפי שחרור ל־' + list.length + ' לקוחות');
  },
  saveQuote(el) {
    const c = byId(el.dataset.id);
    const d = sheet.draft;
    const p = productOf(c, d.prod);
    if (!(+d.amount > 0) || (p && p.vat && !d.vat)) return showNeed(el.dataset.need);
    M.setStage(c, 'quoted', { amount: +d.amount });
    setProduct(c, p, d.vat);
    if (d.fu === 'none') c.followup_at = null;
    else if (d.fu) {
      c.followup_at = followupTime(d.fu);
      M.addLog(c, 'תזכורת לחזור: ' + fmtMoment(c.followup_at));
    }
    commit(c);
    openSheet('case', c.id);
    toast('הצעת המחיר נשמרה. הוא נשאר בפניות עד שישלם.', c.phone ? { label: 'לשלוח בוואטסאפ', run: () => openSheet('wa', c.id) } : null);
  },
  win(el) {
    const c = byId(el.dataset.id);
    // The product of the quote, or (only when no price was agreed yet) the one set for this problem.
    // The first payment is its advance.
    const p = c.product ? productOf(c, c.product.id) : !(+c.amount > 0) ? productFor(c.problem) : null;
    const vat = c.product ? (c.vat === true ? '1' : c.vat === false ? '0' : '') : '';
    let amount = +c.amount > 0 ? +c.amount : '';
    if (!amount && p && !p.vat) amount = amounts(p, false).total;
    if (!amount && !p) amount = state.cfg.prices[c.problem] || '';
    const paidNow = p && +amount > 0 && (!p.vat || vat) ? String(firstPay(p, vat === '1', +amount)) : '';
    openSheet('win', c.id, {
      amount, prod: p ? p.id : '', vat, paidNow, note: '', day: today(), collect: '',
      blocked_on: today(), days: state.cfg.blockDays,
    });
  },
  saveWin(el) {
    const c = byId(el.dataset.id);
    const d = sheet.draft;
    // A client is someone who paid: price and a first payment are both required.
    const p = productOf(c, d.prod);
    if (!(+d.amount > 0) || !(+d.paidNow > 0) || M.paid(c) + +d.paidNow > +d.amount || (p && p.vat && !d.vat)) return showNeed(el.dataset.need);
    setProduct(c, p, d.vat);
    // What this case costs with Lin, when the product says so and nothing was typed for this client.
    if (p && +p.lin > 0 && !(+c.lin_cost > 0)) c.lin_cost = +p.lin;
    M.makeClient(c, {
      amount: +d.amount, paidNow: +d.paidNow, day: d.day || today(), note: d.note || '',
      blocked_on: d.blocked_on || null, release: M.releaseFrom(d.blocked_on, d.days), collect_on: d.collect || null,
    });
    commit(c);
    const said = M.owed(c) > 0 ? 'עבר ללקוחות. נשאר לגבות ' + money(M.owed(c)) : 'עבר ללקוחות. שולם במלואו';
    if (tidy && tidy.pending && tidy.pending.id === c.id) {
      const before = tidy.pending.before;
      tidy.pending = null;
      tidyNext({ id: c.id, before, kind: 'won', text: firstName(c) + ': עבר ללקוחות' });
      return toast(said);
    }
    openSheet('case', c.id);
    toast(said);
  },
  unwin(el) {
    const c = byId(el.dataset.id);
    if ((c.payments || []).length || !confirm('להחזיר לפניות? הוא יופיע שוב ברשימת הפניות.')) return;
    M.backToLeads(c);
    commit(c);
    toast('הוחזר לפניות');
  },
  lose(el) {
    openSheet('lose', el.dataset.id);
  },
  saveLose(el) {
    const c = byId(el.dataset.id);
    M.setStage(c, 'lost', { lost_reason: el.dataset.v });
    commit(c);
    openSheet('case', c.id);
  },
  followup(el) {
    const c = byId(el.dataset.id);
    if (el.dataset.v === 'none') {
      c.followup_at = null;
      M.addLog(c, 'בוטלה התזכורת');
    } else {
      c.followup_at = followupTime(el.dataset.v);
      M.addLog(c, 'תזכורת לחזור: ' + fmtMoment(c.followup_at));
    }
    commit(c);
    toast(c.followup_at ? 'אזכיר לך ' + fmtMoment(c.followup_at) : 'התזכורת בוטלה');
  },
  pay(el) {
    const c = byId(el.dataset.id);
    // Without an expected release, "at release" would never remind him: suggest a week instead.
    const known = c.release || c.released_on;
    const base = { day: today(), note: '', collect: c.collect_on || (known ? '' : addDays(today(), 7)) };
    if (el.dataset.when) openSheet('pay', c.id, { ...base, whenOnly: true, amount: '' });
    else if (+c.amount > 0) openSheet('pay', c.id, { ...base, amount: M.owed(c) || '' });
    else openSheet('pay', c.id, { ...base, needPrice: true, price: state.cfg.prices[c.problem] || '', amount: '' });
  },
  price(el) {
    const c = byId(el.dataset.id);
    openSheet('pay', c.id, { needPrice: true, price: c.amount || '', amount: '', day: today(), note: '', collect: c.collect_on || (c.release || c.released_on ? '' : addDays(today(), 7)) });
  },
  savePay(el) {
    const c = byId(el.dataset.id);
    const d = sheet.draft;
    const add = d.whenOnly ? 0 : +d.amount || 0;
    const price = d.needPrice ? +d.price || 0 : +c.amount || 0;
    if (d.needPrice ? !(price > 0) : !(add > 0) && !d.whenOnly) return;
    if (M.paid(c) + add > price) return;
    if (d.needPrice && price !== +c.amount) {
      const had = +c.amount > 0;
      c.amount = price;
      M.addLog(c, (had ? 'המחיר עודכן ל־' : 'נרשם מחיר: ') + money(price));
    }
    if (add > 0) M.addPayment(c, add, d.day || today(), d.note || '');
    M.setCollect(c, d.collect || null);
    commit(c);
    openSheet('case', c.id);
    toast(M.owed(c) > 0 ? 'נשמר. נשאר לגבות ' + money(M.owed(c)) : 'נשמר. שולם במלואו');
  },
  unpay(el) {
    const c = byId(el.dataset.id);
    const p = c.payments.find((x) => x.id === el.dataset.p);
    if (!p || !confirm('למחוק את התשלום של ' + money(p.amount) + '?')) return;
    c.payments = c.payments.filter((x) => x.id !== p.id);
    M.addLog(c, 'נמחק תשלום של ' + money(p.amount));
    commit(c);
  },
  // A client who is finished without a release (a verification, or handled not through Lin). Kept out of
  // the release statistics, and leaves Lin's working list too.
  closeCase(el) {
    const c = byId(el.dataset.id);
    const left = M.owed(c);
    if (left > 0) return toast('נשאר לגבות ' + money(left) + '. קודם רושמים תשלום או משנים את המחיר', { label: 'רישום תשלום', run: () => actions.pay({ dataset: { id: c.id } }) });
    c.released_on = today();
    c.release_approx = true;
    c.case_closed = true;
    M.addLog(c, 'התיק נסגר');
    commit(c);
    closeSheet();
    toast('עבר ללקוחות סגורים', { label: 'ביטול', run: () => actions.reopenCase({ dataset: { id: c.id } }) });
  },
  reopenCase(el) {
    const c = byId(el.dataset.id);
    if (c.case_closed) c.release_approx = false;
    c.released_on = null;
    c.case_closed = false;
    M.addLog(c, 'הוחזר לטיפול');
    commit(c);
    toast('חזר לרשימת הלקוחות');
  },
  released(el) {
    const c = byId(el.dataset.id);
    M.markReleased(c);
    commit(c);
    toast(!M.isDone(c) ? 'סומן שוחרר' : +c.amount > 0 ? 'סומן שוחרר, עבר ללקוחות סגורים' : 'סומן שוחרר, עבר ללקוחות סגורים. חסר לו מחיר', { label: 'הודעה ללקוח', run: () => openSheet('wa', c.id) });
  },
  edit(el) {
    const c = byId(el.dataset.id);
    openSheet('edit', c.id, {
      name: c.name, phone: c.phone, problem: c.problem, source: c.source, channel: c.channel, amount: c.amount || '',
      blocked_on: c.blocked_on, release: c.release, released_on: c.released_on, collect_on: c.collect_on || '', entered_local: toLocalInput(c.entered_at),
      // "שולם בפועל" starts at what is recorded; paid0 tells an untouched field from a changed one.
      ...(M.isWon(c) ? { paid: String(M.paid(c)), paid0: String(M.paid(c)) } : {}),
    });
  },
  saveEdit(el) {
    const c = byId(el.dataset.id);
    const d = sheet.draft;
    // Same check as the screen: paid above the deal, or lower than the recorded payments, does not save.
    const pe = M.paidEdit(c, d);
    if (pe.block) return;
    const blockedChanged = (d.blocked_on || null) !== (c.blocked_on || null);
    Object.assign(c, {
      name: (d.name || '').trim(), phone: normPhone(d.phone), problem: d.problem || '', source: d.source || '', channel: d.channel || '',
      amount: +d.amount || 0,
    });
    // A higher "שולם בפועל" is one payment of the difference, before the collect day is worked out.
    if (pe.add > 0) M.addPayment(c, pe.add, today(), '');
    if (M.isWon(c)) {
      const releaseTouched = (d.release || null) !== (c.release || null);
      c.blocked_on = d.blocked_on || null;
      if (releaseTouched) c.release = d.release || null;
      else if (blockedChanged && c.blocked_on) c.release = M.releaseFrom(c.blocked_on, state.cfg.blockDays);
      else M.fillRelease(c, state.cfg.blockDays); // an empty expected release is computed from the block day
      c.released_on = d.released_on || null;
      M.setCollect(c, d.collect_on || null);
    }
    if (d.entered_local) c.entered_at = new Date(d.entered_local).toISOString();
    M.addLog(c, 'הפרטים עודכנו');
    commit(c);
    openSheet('case', c.id);
  },
  delete(el) {
    const c = byId(el.dataset.id);
    // An open inquiry: spam, a duplicate or a test is deleted; anything else is "לא נסגר".
    if (M.isOpen(c)) return openSheet('drop', c.id);
    if (!confirm('למחוק את ' + (c.name || c.phone || 'הרשומה') + '? אפשר להחזיר אחר כך מ"נמחקו לאחרונה".')) return;
    c.deleted_at = nowIso();
    M.addLog(c, 'נמחק');
    remove(c);
    closeSheet();
    toast('נמחק', { label: 'ביטול', run: () => actions.undelete({ dataset: { id: c.id } }) });
  },
  saveDrop(el) {
    const c = byId(el.dataset.id);
    c.deleted_reason = el.dataset.v;
    c.deleted_at = nowIso();
    M.addLog(c, 'נמחק: ' + el.dataset.v);
    remove(c);
    closeSheet();
    toast('נמחק', { label: 'ביטול', run: () => actions.undelete({ dataset: { id: c.id } }) });
  },
  trash: () => openSheet('trash'),
  undelete(el) {
    const c = byId(el.dataset.id);
    if (!c || !c.deleted) return;
    c.deleted = false;
    c.deleted_reason = '';
    c.deleted_at = null;
    M.addLog(c, 'הוחזר אחרי מחיקה');
    commit(c);
    if (sheet && sheet.kind === 'trash') renderSheet();
    toast('הוחזר', { label: 'לפתוח', run: () => openSheet('case', c.id) });
  },

  tidy() {
    // Coming back to an unfinished tidy keeps its place; otherwise a new one starts.
    if (!tidy || !tidyCurrent()) startTidy();
    tidy.pending = null;
    openSheet('tidy');
  },
  tidyAgain() {
    tidy.skip.clear();
    tidy.lockUntil = Date.now() + 600;
    openSheet('tidy');
  },
  tidyDo(el) {
    if (!tidy || Date.now() < tidy.lockUntil) return;
    const c = tidyCurrent();
    // Only the inquiry on the screen is decided, never the next one.
    if (!c || c.id !== el.dataset.id) return;
    const k = el.dataset.k;
    const v = el.dataset.v;
    const before = JSON.stringify(c);
    const name = firstName(c);
    if (k === 'skip') return tidyNext((tidy.skip.add(c.id), { id: c.id, kind: 'skip', text: 'דילגת על ' + name }));
    if (k === 'fu') {
      c.followup_at = followupTime(v);
      M.addLog(c, 'תזכורת לחזור: ' + fmtMoment(c.followup_at));
      commit(c);
      return tidyNext({ id: c.id, before, kind: 'fu', text: name + ': לחזור ' + fmtMoment(c.followup_at) });
    }
    if (k === 'lost') {
      M.setStage(c, 'lost', { lost_reason: v });
      commit(c);
      return tidyNext({ id: c.id, before, kind: 'lost', text: name + ': לא נסגר, ' + v });
    }
    if (k === 'drop') {
      c.deleted_reason = v;
      c.deleted_at = nowIso();
      M.addLog(c, 'נמחק: ' + v);
      remove(c);
      return tidyNext({ id: c.id, before, kind: 'drop', text: name + ': נמחק, ' + v });
    }
  },
  tidyUndo() {
    const h = tidy && tidy.history.pop();
    if (!h) return;
    if (h.kind === 'skip') tidy.skip.delete(h.id);
    else {
      // The whole record goes back as it was, including not deleted.
      commit(JSON.parse(h.before));
      tidy.counts[h.kind]--;
    }
    tidy.front = h.id;
    tidy.lockUntil = Date.now() + 600;
    openSheet('tidy');
    toast('בוטל. ' + firstName(byId(h.id)) + ' חזר לרשימה');
  },
  tidyWin(el) {
    if (!tidy || Date.now() < tidy.lockUntil) return;
    const c = tidyCurrent();
    if (!c || c.id !== el.dataset.id) return;
    const before = JSON.stringify(c);
    actions.win(el);
    // An old inquiry was not blocked today: the block day stays empty until he types it.
    sheet.draft.blocked_on = '';
    tidy.pending = { id: c.id, before };
    renderSheet();
  },
  tidyWa(el) {
    const c = byId(el.dataset.id);
    const t = waTemplates(c).find((x) => x.label.startsWith('פנייה ישנה'));
    const num = waNumber(c.phone);
    if (!num || !t) return toast('אין מספר טלפון');
    window.open('https://wa.me/' + num + '?text=' + encodeURIComponent(t.text), '_blank');
    touch(c);
  },

  pick(el) {
    const d = sheet.draft;
    const g = el.dataset.g;
    const single = ['state', 'paidNow', 'collect', 'fu', 'vat', 'pvat', 'plan'];
    d[g] = d[g] === el.dataset.v && !single.includes(g) ? '' : el.dataset.v;
    if ((sheet.kind === 'quote' || sheet.kind === 'win') && (g === 'prod' || g === 'vat')) priceFromProduct(g);
    renderSheet();
  },
  async paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) return toast('הלוח ריק. העתק קודם את המספר או ההודעה בוואטסאפ.');
      applyParsed(parseLead(text));
    } catch {
      toast('לא הצלחתי לקרוא מהלוח. הדבק ישירות בשדה הטלפון.');
      $('#f_phone')?.focus();
    }
  },
  saveLead() {
    const d = sheet.draft;
    if (!d.phone && !d.name) return;
    const c = M.newCase({
      name: (d.name || '').trim(), phone: normPhone(d.phone), email: d.email || '', channel: d.channel || '', source: d.source || '', problem: d.problem || '',
      notes: d.message ? 'ההודעה הראשונה: ' + d.message.trim() : '',
    });
    if (d.state === 'כבר דיברנו' || d.state === 'כבר שילם') M.markContacted(c);
    commit(c);
    if (d.state === 'כבר שילם') {
      actions.win({ dataset: { id: c.id } });
    } else {
      closeSheet();
      toast('הפנייה נשמרה', { label: 'לפתוח', run: () => openSheet('case', c.id) });
    }
  },

  product(el) {
    const p = productById(el.dataset.id);
    openSheet('product', null, p
      ? { id: p.id, name: p.name, problem: p.problem || '', price: p.price || '', pvat: p.vat ? '1' : '0', plan: p.plan || '', advance: p.advance || '', days: p.days || '', terms: p.terms || '', lin: p.lin || '' }
      : { name: '', problem: '', price: '', pvat: '', plan: '', advance: '', days: '', terms: '', lin: '' });
  },
  saveProduct() {
    const d = sheet.draft;
    if (!V.productReady(d)) return;
    const p = {
      id: d.id || 'p' + Date.now().toString(36), name: d.name.trim(), problem: d.problem || '', price: +d.price, vat: d.pvat === '1',
      plan: d.plan, advance: d.plan === 'split' ? +d.advance : 0, days: (d.days || '').trim(), terms: (d.terms || '').trim(), lin: +d.lin || 0,
    };
    const list = products().slice();
    const i = list.findIndex((x) => x.id === p.id);
    if (i < 0) list.push(p);
    else list[i] = p;
    setProducts(list);
    openSheet('settings', null, { email: state.cfg.session?.email || '' });
    toast('המוצר נשמר');
  },
  delProduct() {
    const d = sheet.draft;
    if (!d.id || !confirm('למחוק את המוצר ' + (d.name || '') + '? לקוחות והצעות שכבר נשמרו איתו לא משתנים.')) return;
    setProducts(products().filter((x) => x.id !== d.id));
    openSheet('settings', null, { email: state.cfg.session?.email || '' });
    toast('המוצר נמחק');
  },

  async syncNow() {
    toast((await pull()) ? 'מסונכרן' : 'הסנכרון נכשל: ' + (cloud.error || 'אין חיבור'));
    renderSheet();
  },
  linLogin() {
    linMade = null;
    openSheet('linlogin');
  },
  async makeLinPassword(el) {
    if (state.cfg.demo) {
      linMade = { mail: 'lin@example.com', pw: 'demo-demo-demo' };
      return renderSheet();
    }
    el.disabled = true;
    // Letters and digits that cannot be mistaken for one another, in groups that are easy to type.
    const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
    const pw = Array.from({ length: 4 }, () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => abc[n % abc.length]).join('')).join('-');
    try {
      const res = await fetch(CLOUD_URL + '/rest/v1/rpc/set_lin_password', { method: 'POST', headers: await headers(), body: JSON.stringify({ p: pw }) });
      if (!res.ok) throw new Error('הסיסמה לא נשמרה (' + res.status + '). הסיסמה הקודמת עדיין עובדת.');
      linMade = { mail: await res.json(), pw };
    } catch (e) {
      el.disabled = false;
      return toast(e.message);
    }
    renderSheet();
  },
  linScreen() {
    location.href = 'lin.html';
  },
  async copyConnect() {
    try {
      await navigator.clipboard.writeText(connectLink());
      toast('הכתובת הועתקה. פותחים אותה במכשיר השני ונכנסים עם האימייל והסיסמה.');
    } catch {
      prompt('הכתובת של האפליקציה. פותחים אותה במכשיר השני ונכנסים עם האימייל והסיסמה:', connectLink());
    }
  },
  async connect() {
    try {
      const { url, key } = readConnectCode(sheet.draft.code || '');
      const ok = await connect(url, key);
      toast(ok ? 'מחובר לענן' : cloud.status === 'login' ? 'מחובר לענן. עכשיו צריך להיכנס עם סיסמה' : 'החיבור נכשל: ' + (cloud.error || ''));
    } catch {
      toast('קוד החיבור לא תקין');
    }
    renderSheet();
  },
  async signIn() {
    const d = sheet.draft;
    if (!d.email || !d.password) return toast('צריך אימייל וסיסמה');
    try {
      await signIn(d.email.trim(), d.password);
      d.password = '';
      toast('נכנסת');
    } catch (e) {
      toast('הכניסה נכשלה: ' + e.message);
    }
    renderSheet();
  },
  signOut() {
    signOut();
    closeSheet();
    renderView();
  },
  setPin() {
    const p = prompt('קוד חדש של 4 ספרות:');
    if (p === null) return;
    if (!/^\d{4}$/.test(p)) return toast('הקוד צריך להיות 4 ספרות');
    setCfg({ pin: p });
    toast('הקוד נשמר');
    renderSheet();
  },
  clearPin() {
    setCfg({ pin: null });
    toast('הקוד בוטל');
    renderSheet();
  },
  backup() {
    download('גיבוי-מנהל-השחרורים-' + today() + '.json', backupJson(), 'application/json');
  },
  restore() {
    $('#restoreFile').click();
  },
  csv() {
    download('לקוחות-ופניות-' + today() + '.csv', csv(), 'text/csv;charset=utf-8');
  },

  // ---------- the full client file ----------
  acct(el) {
    const f = F.fileOf(byId(el.dataset.id)) || {};
    openSheet('acct', el.dataset.id, { acct_email: f.acct_email, acct_link: f.acct_link, platform: f.platform, issue: f.issue, key_phone: f.key_phone, key_email: f.key_email });
  },
  async saveAcct(el) {
    const c = byId(el.dataset.id);
    const d = sheet.draft;
    await saveShared(c, { acct_email: d.acct_email, acct_link: d.acct_link, platform: d.platform, issue: d.issue, key_phone: d.key_phone, key_email: d.key_email }, 'פרטי החשבון נשמרו');
  },
  linEdit(el) {
    const c = byId(el.dataset.id);
    const f = F.fileOf(c) || {};
    openSheet('lin', c.id, { lin_cost: c.lin_cost || '', invoice_no: F.invoiceNo(c), status: F.linStatus(c), sent_on: f.sent_on || '', solved: f.solved || '', note: f.note || '' });
  },
  async saveLin(el) {
    const c = byId(el.dataset.id);
    const d = sheet.draft;
    const cost = +d.lin_cost || 0;
    if (cost !== (+c.lin_cost || 0)) {
      c.lin_cost = cost;
      M.addLog(c, cost ? 'העלות מול לין: ' + money(cost) : 'העלות מול לין נמחקה');
      commit(c);
    }
    await saveShared(c, { invoice_no: d.invoice_no, status: d.status || '', sent_on: d.sent_on || null, solved: d.solved || '', note: d.note }, 'נשמר');
  },
  async linStatus(el) {
    const c = byId(el.dataset.id);
    const v = el.dataset.v;
    if (F.linStatus(c) === v) return;
    try {
      await F.saveFile(c, { status: v });
      toast('מול לין: ' + { '': 'בטיפול', closed: 'נסגר, ממתין לתשלום', paid: 'שולם' }[v]);
    } catch (e) {
      toast('לא נשמר: ' + e.message);
    }
  },
  invoice(el) {
    if (!F.files.invoices.get(el.dataset.n)) return toast('החשבונית הזו עוד לא הועלתה');
    openSheet('invoice', null, { number: el.dataset.n });
  },
  async invoicePaid(el) {
    const number = el.dataset.n;
    const paidNow = el.dataset.v === '1';
    const inv = F.files.invoices.get(number);
    if (!inv) return;
    const k = F.invoiceCheck(inv);
    if (paidNow && !k.ok && !k.withVat && !confirm('הסכום בחשבונית לא מתאים לעלויות של התיקים. לסמן ששולמה בכל זאת?')) return;
    try {
      await F.saveInvoice({ number, paid_on: paidNow ? today() : null });
      // The cases of a paid invoice are paid; taking the mark back leaves them waiting again.
      await F.saveFiles(k.cases.map((c) => c.id), { status: paidNow ? 'paid' : 'closed' });
      toast(paidNow ? 'סומן ששילמת ללין את החשבונית' : 'הסימון בוטל');
    } catch (e) {
      toast('לא נשמר: ' + e.message);
    }
  },
  async openDoc(el) {
    // The new tab opens now, inside the tap, so the phone does not block it; the link comes after.
    const w = window.open('', '_blank');
    if (w) w.opener = null;
    try {
      const url = await F.link(el.dataset.path);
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
};

// Saves the shared part of a client file, then goes back to the card.
async function saveShared(c, patch, done) {
  if (!sheet || sheet.draft.busy) return;
  sheet.draft.busy = true;
  renderSheet();
  try {
    await F.saveFile(c, patch);
    openSheet('case', c.id);
    toast(done);
  } catch (e) {
    if (sheet) sheet.draft.busy = false;
    renderSheet();
    toast('לא נשמר: ' + e.message);
  }
}

// A document chosen in the card goes straight up to the client's file.
async function uploadDoc(input) {
  const c = byId(input.dataset.id);
  const file = input.files && input.files[0];
  input.value = '';
  if (!c || !file) return;
  const bad = checkFile(file);
  if (bad) return toast(bad);
  toast('מעלה את הקובץ…');
  try {
    await F.addDoc(c, input.dataset.upload, file);
    M.addLog(c, 'הועלה מסמך: ' + ({ letter: 'המכתב של לין', poa: 'ייפוי כוח', other: 'מסמך', private: 'מסמך פרטי' }[input.dataset.upload] || 'מסמך'));
    commit(c);
    toast('הקובץ נשמר בתיק');
  } catch (e) {
    toast('ההעלאה נכשלה: ' + e.message);
  }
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
  if (e.key === 'Escape' && sheet) closeSheet();
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.input === 'q') {
    ui.q = t.value;
    renderView();
    return;
  }
  if (t.dataset.update) office.drafts[t.dataset.update] = t.value;
  if (sheet && t.dataset.draft) {
    sheet.draft[t.dataset.draft] = t.value;
    if (sheet.kind === 'new' && t.dataset.draft === 'phone') setDup(sheet.draft);
    liveUpdate();
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.note) {
    const c = byId(t.dataset.note);
    if (c && c.notes !== t.value) {
      c.notes = t.value;
      commit(c, { silent: true });
      toast('ההערה נשמרה');
    }
  } else if (t.dataset.cfg) {
    const v = +t.value;
    if (v > 0) setCfg({ [t.dataset.cfg]: v });
    renderView();
  } else if (t.dataset.price !== undefined && t.dataset.price) {
    setCfg({ prices: { ...state.cfg.prices, [t.dataset.price]: +t.value || 0 } });
  } else if (sheet && t.dataset.draft) {
    sheet.draft[t.dataset.draft] = t.value;
    liveUpdate();
  } else if (t.dataset.upload) {
    uploadDoc(t);
  } else if (t.id === 'restoreFile' && t.files[0]) {
    t.files[0].text().then((text) => {
      try {
        toast('שוחזרו ' + importJson(text) + ' רשומות');
      } catch {
        toast('הקובץ הזה לא גיבוי של האפליקציה');
      }
      t.value = '';
    });
  }
});

// Pasting a whole WhatsApp message into the phone field reads it like the paste button.
document.addEventListener('paste', (e) => {
  const t = e.target;
  if (!sheet || sheet.kind !== 'new' || t.dataset.draft !== 'phone') return;
  const text = e.clipboardData?.getData('text') || '';
  if (/[^\d\s\-+()]/.test(text)) {
    e.preventDefault();
    applyParsed(parseLead(text));
  }
});

$('#sheetBack').addEventListener('click', closeSheet);

// ---------- PIN lock ----------

function lockScreen() {
  if (!state.cfg.pin || state.cfg.demo || gated()) return;
  let typed = '';
  const el = document.createElement('div');
  el.className = 'lock';
  const draw = () => {
    el.innerHTML = `<div class="lock-in"><h2>הקלד קוד</h2><div class="pins">${[0, 1, 2, 3].map((i) => `<i class="${i < typed.length ? 'f' : ''}"></i>`).join('')}</div>
      <div class="keys">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map((k) => (k === '' ? '<span></span>' : `<button data-k="${k}">${k}</button>`)).join('')}</div></div>`;
  };
  el.addEventListener('click', (e) => {
    const k = e.target.closest('[data-k]')?.dataset.k;
    if (k === undefined) return;
    e.stopPropagation();
    typed = k === '⌫' ? typed.slice(0, -1) : (typed + k).slice(0, 4);
    if (typed.length === 4) {
      if (typed === state.cfg.pin) return el.remove();
      typed = '';
      navigator.vibrate?.(80);
    }
    draw();
  });
  draw();
  document.body.appendChild(el);
}

// ---------- Start ----------

// An invitation or "forgot password" link from the database lands here (the site address); the page
// that sets a password is lin.html, for Lin and for him alike.
if (/[#&](access_token|error_code)=/.test(location.hash) && /type=(invite|recovery|magiclink|signup)|error_code=/.test(location.hash))
  location.replace('lin.html' + location.hash);

const demo = new URLSearchParams(location.search).has('demo');
if (demo) loadDemo(demoCases(), demoProducts(), demoDebts());
else load();

// The shared parts of each client file: the database, or memory in the demo.
F.useApi(demo ? demoApi(demoFiles(state.cases)) : realApi(headers));
useIncomeApi(demo ? { sync: async () => demoIncome().find((r) => r.id === 'sync'), all: async () => demoIncome() } : realIncomeApi(headers));
// After every sync: the parts of each client file, then the income from morning (each on its own).
onPulled(async () => {
  await Promise.all([F.loadAll(), loadOffice()]);
  await loadIncome();
  openFromLink();
  refresh();
});
office.me = 'owner';
if (!demo) useIncomeServer({ get: (s) => office.api.income.get(s), sync: () => office.api.income.sync(), connect: (a, b) => office.api.income.connect(a, b) });
office.api = demo ? demoOffice('owner', state.cases) : realOffice(async () => currentSession() ? (await headers()).Authorization.slice(7) : '');
if (demo) Promise.all([F.loadAll(), loadOffice()]).then(loadIncome).then(refresh);

// Redraw the open case after any change, except while a field in it is being typed in.
const typingInSheet = () => {
  const a = document.activeElement;
  return !!a && $('#sheet').contains(a) && a.matches('input, textarea, select');
};
onChange(() => {
  renderView();
  if (sheet && (sheet.kind === 'case' || sheet.kind === 'person' || sheet.kind === 'invoice' || sheet.kind === 'bizclient' || sheet.kind === 'debt') && !typingInSheet()) renderSheet();
  else if (sheet && sheet.kind === 'settings') liveUpdate();
});

$('#fab').innerHTML = icon('plus') + '<span>פנייה חדשה</span>';
renderView();
lockScreen();

// An old "connect" link opens the app and nothing more: the database is fixed, he only signs in.
if (location.hash.includes('connect=')) history.replaceState(null, '', location.pathname);
if (configured()) step2();

if (state.cfg.migratedFrom && !state.cfg.migratedShown && !demo) {
  setCfg({ migratedShown: true });
  if (state.cfg.migratedFrom.count) toast('הועברו ' + state.cfg.migratedFrom.count + ' לקוחות מהגרסה הקודמת');
}

// Live timers and periodic sync.
setInterval(() => {
  if (document.hidden) return;
  if (!(document.activeElement && document.activeElement.dataset && document.activeElement.dataset.input === 'q')) renderView();
  $$('#sheet [data-since]').forEach((el) => {
    const c = byId(sheet?.id);
    if (c) el.outerHTML = V.timerChip(c);
  });
}, 30000);
setInterval(() => {
  if (!document.hidden && configured() && !(sheet && $('#sheet').contains(document.activeElement))) pull();
}, 60000);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now();
    return;
  }
  if (state.cfg.pin && hiddenAt && Date.now() - hiddenAt > 120000 && !$('.lock')) lockScreen();
  renderView();
  if (configured()) pull();
});

if ('serviceWorker' in navigator && !demo && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
