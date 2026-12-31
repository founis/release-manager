// What each screen shows. Every function returns HTML; app.js wires the taps
// through data-act attributes.
import { state, visible } from './store.js';
import { cloud, configured } from './cloud.js';
import { icon } from './icons.js';
import {
  esc, money, since, ago, fmtDay, fmtMoment, relDay, today, dayOf, daysBetween, daysUntil, fmtPhone, telHref,
  monthKey, monthName, addDays, minutesSince,
} from './util.js';
import {
  PLATFORMS, platformOf, STAGES, SOURCES, CHANNELS, PROBLEMS, LOST_REASONS, DROP_REASONS, paid, owed, isOpen, isWon, inProcess, isDone,
  owedDays, owedDueDay, isDue, track, leadHeat, followupDue, needsNext, releaseFrom, paidEdit, inForms, FORM_LABEL,
  caseNo, personOf, caseState, personSizes, peopleOf, isRunning,
  periodStats, dayStats, monthStats, monthRange, prevMonth, nextMonth, closedDay, undated, activeMonths,
} from './model.js';
import { products, productOf, productOptions, amounts, firstPay } from './products.js';
import { files, fileOf, docsOf, linStatus, linPaid, invoiceNo, invoiceOf, invoiceCheck, searchWords, hasApi } from './casefile.js';
import { LIN_STATUS, SOLVED, DOC_KINDS, FILE_ACCEPT, brandBlock } from './shared.js';
import { income, monthIncome, marketingClients, clientDocs, freshness, amountOf, isOpenDoc, hasData, missingRows, DOC_NAMES, openInvoicesByClient, lastMonths } from './income.js';
import { moneyIn, monthFlow, notYet, ahead, KINDS, WAYS, FLOW_FROM } from './flow.js';
import { SITE_FORMS, formUrl, formLabel, formMessage, allForms } from './siteforms.js';
import { office, entriesOf, entryHtml, threadHtml, unreadAll, unreadOf } from './office.js';
import { openDebts, debtById, paidOf, leftOf } from './debts.js';

export const VERSION = '4.22.0';
const PAY_WAYS = ['ביט', 'העברה', 'מזומן', 'אשראי', 'פייבוקס'];

const who = (c) => esc(c.name || fmtPhone(c.phone) || 'ללא שם');
const plural = (n, one, many) => (n === 1 ? one : n + ' ' + many);

// Each person gets a round mark with their initials, coloured by the kind of account
// that is stuck, so a list can be read at a glance.
const TONE = {
  'וואטסאפ נחסם': 'wa',
  'וואטסאפ נפרץ': 'wa',
  'פייסבוק': 'fb',
  'אינסטגרם': 'ig',
  'עמוד עסקי': 'biz',
  'אימות עסק': 'biz',
  'גוגל / ג׳ימייל': 'g',
  'יוטיוב': 'g',
  'טיקטוק': 'tt',
};
const mark = (key, cls = '') => `<i class="pm ${key} ${cls}" aria-hidden="true">${icon('p' + key)}</i>`;
function avatar(c) {
  const words = (c.name || '').trim().split(/\s+/).filter((w) => /^\p{L}/u.test(w));
  const ini = words.slice(0, 2).map((w) => w[0]).join('');
  return `<span class="av ${TONE[c.problem] || ''}" aria-hidden="true">${ini ? esc(ini) : icon('phone', 'xs')}${mark(platformOf(c))}</span>`;
}

function quick(c) {
  if (!c.phone) return '';
  return `<span class="quick">
    <button class="qbtn wa" data-act="wa" data-id="${c.id}" aria-label="וואטסאפ">${icon('wa', 'sm')}</button>
    <button class="qbtn" data-act="call" data-id="${c.id}" aria-label="חיוג">${icon('phone', 'sm')}</button>
  </span>`;
}

export function timerChip(c) {
  const heat = leadHeat(c, state.cfg.alertMin);
  return `<span class="timer ${heat}" data-since="${c.entered_at}">${icon('clock', 'sm')}${since(c.entered_at)}</span>`;
}

export function trackHtml(c) {
  const t = track(c);
  if (!t) return '';
  let mid;
  if (t.done) mid = `<b>${c.case_closed ? 'נסגר' : 'שוחרר'} ${fmtDay(c.released_on)}</b>`;
  else if (t.late) mid = `<b class="late-tx">באיחור של ${plural(-t.left, 'יום', 'ימים')}</b>`;
  else if (t.left === 0) mid = '<b>משתחרר היום</b>';
  else mid = `<b>יום ${t.elapsed} מתוך ${t.total}</b>`;
  return `<div class="track ${t.late ? 'late' : ''} ${t.done ? 'done' : ''}">
    <div class="rail"><i style="width:${t.done ? 100 : t.pct}%"></i></div>
    <div class="track-l"><span>${c.blocked_on ? 'נחסם ' : 'התחלה '}${fmtDay(t.start)}</span>${mid}<span>שחרור ${fmtDay(c.release)}</span></div>
  </div>`;
}

const meta = (...parts) => parts.filter(Boolean).map(esc).join(', ');

// The inquiry number beside the name, in search results.
const noMark = (c) => (caseNo(c) ? ` <span class="small">מס׳ ${caseNo(c)}</span>` : '');

// "3 פניות" beside the name when the same person (phone or email) came more than once.
// Counted once per drawing of the screen, then forgotten, so an edit is seen at the next drawing.
let sizes = null;
const manyMark = (c) => {
  if (!sizes) {
    sizes = personSizes(visible());
    queueMicrotask(() => (sizes = null));
  }
  const n = sizes.get(c.id) || 1;
  return n > 1 ? `<span class="tag">${n} פניות</span>` : '';
};
// The name line of a row. With the mark, a long name is shortened and the mark stays whole.
const nameLine = (c, showNo) => {
  const name = who(c) + (showNo === true ? noMark(c) : '');
  const many = manyMark(c);
  return many ? `<div class="t many"><span class="nm">${name}</span>${many}</div>` : `<div class="t">${name}</div>`;
};

function leadRow(c, showNo) {
  const isNew = c.stage === 'new';
  const due = followupDue(c);
  const heat = isNew ? leadHeat(c, state.cfg.alertMin) : due ? 'late' : '';
  // When the inquiry came in is always on the row: beside the timer, or instead of the reminder.
  const came = c.entered_at ? 'נכנסה ' + fmtMoment(c.entered_at) : '';
  let line;
  let first = '';
  if (isNew) line = timerChip(c) + (c.entered_at ? ` <span class="small">${esc(fmtMoment(c.entered_at))}</span>` : '');
  else if (c.stage === 'lost') {
    line = `<span class="tag">לא נסגר</span>${c.lost_reason ? ` <span class="small">${esc(c.lost_reason)}</span>` : ''}`;
    first = came;
  } else {
    const tag = inForms(c)
      ? `<span class="tag blue">${FORM_LABEL}</span>`
      : `<span class="tag ${c.stage === 'quoted' ? 'blue' : 'amber'}">${STAGES[c.stage]}${c.stage === 'quoted' && c.amount ? ' ' + money(c.amount) : ''}</span>`;
    const fu = c.followup_at ? `<span class="small ${due ? 'late-tx' : ''}">לחזור ${esc(fmtMoment(c.followup_at))}</span>` : `<span class="small">${esc(came)}</span>`;
    if (c.followup_at) first = came;
    line = tag + ' ' + fu;
  }
  const m = meta(first, c.problem, c.source);
  return `<div class="row ${heat === 'late' || heat === 'warm' ? heat : ''}" role="button" tabindex="0" data-act="open" data-id="${c.id}">
    ${avatar(c)}<div class="main">${nameLine(c, showNo)}<div class="chipline">${line}</div>${m ? `<div class="m">${m}</div>` : ''}</div>
    ${isOpen(c) ? quick(c) : ''}
  </div>`;
}

// When the rest of the money is collected, in a few words.
function collectWhen(c) {
  if (!(owed(c) > 0)) return '';
  if (isDue(c)) return owedDays(c) > 0 ? 'לגבות, עברו ' + plural(owedDays(c), 'יום', 'ימים') : 'לגבות היום';
  if (c.collect_on) return 'לגבות ב־' + fmtDay(c.collect_on);
  return c.release ? 'לגבות בשחרור' : 'לגבות בשחרור, אין צפי';
}

// A closed client: when it ended and how long it took.
function doneWords(c) {
  const n = c.blocked_on && c.released_on ? daysBetween(c.blocked_on, c.released_on) : null;
  return (c.case_closed ? 'נסגר ' : 'שוחרר ') + fmtDay(c.released_on) + (n > 0 ? ', אחרי ' + plural(n, 'יום', 'ימים') : '');
}

// Every client row says how much is left to collect, out of what, so a debt cannot hide.
// In "לקוחות סגורים" (handled) the row also says whether Lin was paid for the case.
function clientRow(c, handled, showNo) {
  const o = owed(c);
  const p = paid(c);
  const price = +c.amount || 0;
  const due = isDue(c);
  let right;
  if (!(price > 0)) right = '<span class="tag amber">חסר מחיר</span>';
  else if (o > 0)
    right = `<div class="big ${due ? 'late-tx' : ''}">${money(o)}</div><div class="small">${p > 0 ? 'שולם ' + money(p) + ' מ־' + money(price) : 'עוד לא שילם'}</div>`;
  else right = isDone(c) ? '<span class="tag green">טופל</span>' : `<span class="tag green">שולם ${money(price)}</span>`;
  if (handled && +c.lin_cost > 0)
    right += `<div class="small ${linPaid(c) ? '' : 'late-tx'}">${linPaid(c) ? 'לין: שולם' : 'לשלם ללין ' + money(c.lin_cost)}</div>`;
  return `<div class="row ${due ? 'late' : ''}" role="button" tabindex="0" data-act="open" data-id="${c.id}">
    ${avatar(c)}<div class="main">${nameLine(c, showNo)}<div class="m">${handled ? meta(c.problem, doneWords(c)) : meta(c.problem, collectWhen(c))}</div></div>
    <div class="end">${right}</div>
    ${handled ? '' : trackHtml(c)}
  </div>`;
}

// Search over inquiries and clients together: name, phone, email, the inquiry number, the account
// email we opened, the account link and Lin's invoice number. The inquiry with that number comes first.
function searchHits(q) {
  const s = q.trim().toLowerCase();
  const digits = s.replace(/\D/g, '');
  const isNo = (c) => !!digits && String(caseNo(c) || '') === digits;
  return visible()
    .filter(
      (c) =>
        (c.name || '').toLowerCase().includes(s) ||
        isNo(c) ||
        (digits.length >= 3 && (c.phone || '').replace(/\D/g, '').includes(digits)) ||
        (s.length >= 3 && searchWords(c).includes(s))
    )
    .sort((a, b) => isNo(b) - isNo(a) || (b.entered_at || '').localeCompare(a.entered_at || ''));
}
const searchBox = (q) =>
  `<div class="searchbox">${icon('search', 'sm')}<input class="search" type="search" placeholder="חיפוש: שם, טלפון, מייל, מספר פנייה או חשבונית" value="${esc(q || '')}" data-input="q" aria-label="חיפוש"></div>`;
// One row per person: someone who came more than once is one client-file row, not a row per
// inquiry. An exact inquiry number still shows that inquiry itself, first.
const searchResults = (q) => {
  const hits = searchHits(q);
  if (!hits.length) return '<div class="sec list empty">לא נמצא אף אחד לפי מה שהוקלד.</div>';
  const digits = q.replace(/\D/g, '');
  const groupOf = new Map();
  for (const g of peopleOf(visible())) for (const c of g) groupOf.set(c.id, g);
  const seen = new Set();
  const rows = [];
  for (const c of hits) {
    const g = groupOf.get(c.id) || [c];
    const exact = !!digits && String(caseNo(c) || '') === digits;
    if (!exact && g.length > 1) {
      if (seen.has(g[0].id)) continue;
      seen.add(g[0].id);
      rows.push(folderRow(g));
    } else rows.push(isWon(c) ? clientRow(c, false, true) : leadRow(c, true));
  }
  return `<div class="sec list">${rows.join('')}</div>`;
};

// ic = [icon name, colour] marks what kind of list it is.
const section = (title, rows, extra = '', ic = null) =>
  rows.length
    ? `<section class="sec"><div class="sec-h">${ic ? `<span class="ico ${ic[1]}">${icon(ic[0], 'xs')}</span>` : ''}<h2>${title}</h2><span class="n">${rows.length}</span><span class="grow"></span>${extra}</div><div class="list">${rows.join('')}</div></section>`
    : '';

// Two columns side by side on a computer; one after the other on a phone.
const cols = (a, b) => (a && b ? `<div class="cols"><div>${a}</div><div>${b}</div></div>` : a + b);

// The filter row of a list screen. Each choice also says how many people are in it.
// items: [value, label, count, hot]
const tally = (k, items, current) =>
  `<div class="tally">${items
    .map(
      ([v, l, n, hot]) =>
        `<button class="${current === v ? 'on' : ''} ${hot ? 'hot' : ''}" data-act="filter" data-k="${k}" data-v="${v}" aria-pressed="${current === v}"><span class="v">${n}</span><span class="k">${l}</span></button>`
    )
    .join('')}</div>`;

// The platforms, each with how many people are in it now and how many of them still wait for an
// answer. A tap shows only that platform, a second tap shows all of them again.
const platBar = (k, list, current, late = () => false) => {
  const cells = PLATFORMS.map((p) => ({ ...p, all: list.filter((c) => platformOf(c) === p.key) })).filter((p) => p.all.length || p.key === current || p.key !== 'other');
  return `<div class="plats" role="group" aria-label="סינון לפי פלטפורמה">${cells
    .map((p) => {
      const hot = p.all.filter(late).length;
      const on = current === p.key;
      return `<button class="plat ${p.key}${on ? ' on' : ''}${p.all.length ? '' : ' zero'}${hot ? ' hot' : ''}" data-act="filter" data-k="${k}" data-v="${on ? 'all' : p.key}" aria-pressed="${on}" aria-label="${p.name}, ${p.all.length}">${mark(p.key)}<span class="pn">${p.name}</span><b>${p.all.length}</b></button>`;
    })
    .join('')}</div>`;
};
// One lane per platform that has someone in it: side by side on a computer, one under the other on a phone.
const lanes = (list, row, late = () => false) =>
  `<div class="lanes">${PLATFORMS.map((p) => ({ ...p, all: list.filter((c) => platformOf(c) === p.key) }))
    .filter((p) => p.all.length)
    .map((p) => {
      const hot = p.all.filter(late).length;
      return `<section class="lane ${p.key}"><header>${mark(p.key)}<h2>${p.name}</h2><span class="n">${p.all.length}</span>${hot ? `<span class="lh">${hot === 1 ? 'אחת מחכה לתשובה' : hot + ' מחכות לתשובה'}</span>` : ''}</header><div class="list">${p.all.map((c) => row(c)).join('')}</div></section>`;
    })
    .join('')}</div>`;

// A section heading for blocks that are not lists of people.
const secHead = (title, ic) =>
  `<div class="sec-h">${ic ? `<span class="ico ${ic[1]}">${icon(ic[0], 'xs')}</span>` : ''}<h2>${title}</h2></div>`;

// ---------- היום ----------

export function todayData() {
  const all = visible();
  const now = Date.now();
  const waiting = all.filter((c) => c.stage === 'new').sort((a, b) => a.entered_at.localeCompare(b.entered_at));
  // Filled the details form and waits for the payment to be written down (unless he set a reminder
  // for later), and anyone already here who sent a form he has not looked at yet.
  const formDay = (c) => c.form_at || c.form_pending_at || '';
  const forms = all
    .filter((c) => (inForms(c) && (!c.followup_at || followupDue(c, now))) || (c.form_pending_at && c.stage !== 'new' && !inForms(c)))
    .sort((a, b) => formDay(a).localeCompare(formDay(b)));
  const followups = all.filter((c) => followupDue(c, now) && !c.form_pending_at && !inForms(c)).sort((a, b) => a.followup_at.localeCompare(b.followup_at));
  const releases = all
    .filter((c) => isWon(c) && !c.released_on && c.release && daysUntil(c.release) <= state.cfg.remindDays)
    .sort((a, b) => a.release.localeCompare(b.release));
  const collect = all.filter(isDue).sort((a, b) => owedDays(b) - owedDays(a) || owed(b) - owed(a));
  const owedAll = all.filter(isWon).reduce((s, c) => s + owed(c), 0);
  const won = all.filter(isWon);
  // Money that came in this month, by the day of each payment (same count as the money screen).
  const month = monthKey(today());
  const inMonth = won.flatMap((c) => c.payments || []).filter((p) => monthKey(p.day) === month).reduce((s, p) => s + (+p.amount || 0), 0);
  const noPrice = won.filter((c) => !(+c.amount > 0)).length;
  const noRelease = won.filter((c) => !c.release && !c.released_on);
  const noNext = all.filter(needsNext).length;
  return { waiting, forms, followups, releases, collect, owedAll, inMonth, noPrice, noRelease, noNext };
}

// A person who filled a form: where they stand, and how long ago the form came in.
function formRow(c) {
  const waitsPay = inForms(c);
  const tag = isWon(c)
    ? '<span class="tag green">לקוח</span>'
    : waitsPay
      ? `<span class="tag blue">${FORM_LABEL}</span>`
      : `<span class="tag ${c.stage === 'quoted' ? 'blue' : 'amber'}">${STAGES[c.stage]}</span>`;
  const when = waitsPay ? `<span class="small">${ago(c.form_at)}, מחכה לתשלום</span>` : `<span class="small">מילא טופס ${ago(c.form_pending_at)}</span>`;
  return `<div class="row warm" role="button" tabindex="0" data-act="open" data-id="${c.id}">
    ${avatar(c)}<div class="main"><div class="t">${who(c)}</div><div class="chipline">${tag} ${when}</div><div class="m">${meta(c.entered_at ? 'פנה ' + fmtMoment(c.entered_at) : '', c.problem)}</div></div>
    ${quick(c)}
  </div>`;
}

// Inquiries with no next step, as one row that opens the quick tidy, one inquiry at a time.
const tidyRow = (n) =>
  `<button class="row" data-act="tidy"><div class="main"><div class="t">${n === 1 ? 'פנייה אחת בלי צעד הבא' : n + ' פניות בלי צעד הבא'}</div><div class="m">אין תזכורת לחזור ${n === 1 ? 'אליה' : 'אליהן'}. עוברים אחת אחת ומחליטים: לחזור, לא נסגר או שילם.</div></div><span class="tag amber">לסדר</span></button>`;

// Missing details that hide money or releases. Shown on Today until they are filled in.
function todoHtml(d) {
  const rows = [];
  if (d.noNext) rows.push(tidyRow(d.noNext));
  if (d.noPrice)
    rows.push(`<button class="row" data-act="goto" data-tab="clients" data-k="clients" data-v="noprice"><div class="main"><div class="t">${d.noPrice === 1 ? 'לקוח אחד בלי מחיר' : d.noPrice + ' לקוחות בלי מחיר'}</div><div class="m">בלי מחיר לא רואים כמה הם חייבים</div></div><span class="tag amber">להשלים</span></button>`);
  const calc = d.noRelease.filter((c) => c.blocked_on).length;
  if (calc)
    rows.push(`<button class="row" data-act="calcReleaseAll"><div class="main"><div class="t">${calc === 1 ? 'לקוח אחד בלי צפי שחרור' : calc + ' לקוחות בלי צפי שחרור'}</div><div class="m">לחשב לפי יום החסימה ועוד ${plural(+state.cfg.blockDays, 'יום', 'ימים')}</div></div><span class="tag amber">לחשב</span></button>`);
  const noBlock = d.noRelease.length - calc;
  if (noBlock)
    rows.push(`<button class="row" data-act="goto" data-tab="clients" data-k="clients" data-v="process"><div class="main"><div class="t">${noBlock === 1 ? 'לקוח אחד בלי יום חסימה' : noBlock + ' לקוחות בלי יום חסימה'}</div><div class="m">בלי יום חסימה אין צפי שחרור</div></div><span class="tag amber">להשלים</span></button>`);
  return rows.length ? `<section class="sec"><div class="sec-h"><span class="ico amber">${icon('edit', 'xs')}</span><h2>להשלים</h2></div><div class="list">${rows.join('')}</div></section>` : '';
}

export function urgentCount() {
  const d = todayData();
  const late = d.waiting.filter((c) => leadHeat(c, state.cfg.alertMin) === 'late').length;
  return late + d.forms.length + d.followups.length + d.collect.length + d.releases.filter((c) => daysUntil(c.release) <= 0).length;
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'לילה טוב' : h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : h < 22 ? 'ערב טוב' : 'לילה טוב';
}

// One sentence that says what matters most right now, and a button straight to it.
function heroLine(d, collectSum) {
  if (d.waiting.length) {
    const first = d.waiting[0];
    const n = d.waiting.length;
    const lead = n === 1 ? 'פנייה אחת מחכה לתשובה' : n + ' פניות מחכות לתשובה';
    const wait = n === 1 ? `היא מחכה ${since(first.entered_at)}` : `הראשונה מחכה ${since(first.entered_at)}`;
    return { say: `${lead}. ${wait}.`, go: first, goLabel: 'לפנייה של ' + who(first) };
  }
  if (d.forms.length) {
    const n = d.forms.length;
    const pay = d.forms.filter(inForms).length;
    const say =
      pay === n
        ? n === 1 ? 'מישהו מילא טופס ומחכה שתרשום תשלום.' : n + ' אנשים מילאו טופס ומחכים שתרשום תשלום.'
        : n === 1 ? 'מישהו מילא טופס ומחכה שתעבור עליו.' : n + ' אנשים מילאו טופס ומחכים שתעבור עליהם.';
    return { say, go: d.forms[0], goLabel: 'לכרטיס של ' + who(d.forms[0]) };
  }
  if (d.followups.length) {
    const n = d.followups.length;
    return { say: n === 1 ? 'לקוח אחד מחכה שתחזור אליו.' : n + ' לקוחות מחכים שתחזור אליהם.', go: d.followups[0], goLabel: 'לכרטיס של ' + who(d.followups[0]) };
  }
  if (d.collect.length) {
    const n = d.collect.length;
    return {
      say: n === 1 ? `לקוח אחד צריך לשלם לך עכשיו: ${money(collectSum)}.` : `${n} לקוחות צריכים לשלם לך עכשיו: ${money(collectSum)}.`,
      go: d.collect[0],
      goLabel: 'לכרטיס של ' + who(d.collect[0]),
    };
  }
  if (d.releases.length) {
    const n = d.releases.length;
    const late = d.releases.filter((c) => daysUntil(c.release) < 0).length;
    const say = late
      ? late === 1 ? 'שחרור אחד עבר את התאריך. כדאי לבדוק מה קורה איתו.' : late + ' שחרורים עברו את התאריך. כדאי לבדוק מה קורה איתם.'
      : n === 1 ? 'שחרור אחד מגיע היום או מחר.' : n + ' שחרורים מגיעים היום ומחר.';
    return { say, go: d.releases[0], goLabel: 'לכרטיס של ' + who(d.releases[0]) };
  }
  if (d.noPrice)
    return {
      say: `אין משהו דחוף. אבל ${d.noPrice === 1 ? 'ללקוח אחד' : 'ל־' + d.noPrice + ' לקוחות'} חסר מחיר, ולכן לא רואים כמה הם חייבים.`,
      goAttrs: 'data-act="goto" data-tab="clients" data-k="clients" data-v="noprice"',
      goLabel: 'להשלים מחירים',
    };
  if (d.owedAll) return { say: `אין משהו דחוף. נשאר לגבות ${money(d.owedAll)} בהמשך.` };
  return { say: 'הכל מטופל. אין משהו דחוף עכשיו.' };
}

// The four numbers of the home screen, in the order he works: what came in, what to collect, what is due.
// Each opens the screen that explains it, and none repeats what the lists below already say.
function homeNumbers(d, collectSum) {
  const s = flowOf(monthKey(today()));
  const day = today();
  const inDay = flowAll().lines.reduce((a, l) => a + (l.day === day ? l.sum : 0), 0);
  const sold = todaySales(visible());
  const cell = (go, k, v, sub, hot) => `<button class="cell" ${go}><div class="k">${k}</div><div class="v ${hot ? 'late-tx' : ''}">${v}</div><div class="d">${sub}</div></button>`;
  return `<div class="band b4 home">
    ${cell(`data-act="goto" data-tab="flow" data-k="month" data-v="${s.m}"`, 'נכנס החודש', money(s.total), s.before ? deltaOf(s.total, s.before.total) + 'מול ' + monthName(prevMonth(s.m)) : 'מכל העסקים')}
    ${cell(`data-act="goto" data-tab="numbers" data-k="numbers" data-v="${s.m}"`, 'נכנס היום', money(inDay), sold.deals.length ? plural(sold.deals.length, 'עסקה אחת נסגרה', 'עסקאות נסגרו') : 'לא נסגרה עסקה')}
    ${cell('data-act="tab" data-tab="money"', 'לגבות מלקוחות', money(d.owedAll), collectSum ? money(collectSum) + ' כבר עכשיו' : 'שום דבר לא באיחור', collectSum)}
    ${cell('data-act="tab" data-tab="clients"', 'שחרורים קרובים', d.releases.length, d.releases.some((c) => daysUntil(c.release) < 0) ? plural(d.releases.filter((c) => daysUntil(c.release) < 0).length, 'אחד עבר את התאריך', 'עברו את התאריך') : 'לפי התאריך הצפוי')}
  </div>`;
}

// What to do most, one tap away.
const quickBar = () =>
  `<div class="qbar">
    <button data-act="goto" data-tab="clients" data-k="clients" data-v="owed">${icon('coin', 'sm')}<span>רישום תשלום</span></button>
    <button data-act="goto" data-tab="forms">${icon('form', 'sm')}<span>שליחת שאלון</span></button>
    <button data-act="newDebt">${icon('briefcase', 'sm')}<span>חייב חדש</span></button>
  </div>`;

// What Lin wrote and he has not opened yet, newest first, one row per case.
function linNews() {
  const seen = new Set();
  const rows = [];
  for (const u of unreadAll()) {
    const c = visible().find((x) => x.id === u.case_id);
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    const n = unreadOf(c.id);
    rows.push(`<div class="row warm" role="button" tabindex="0" data-act="open" data-id="${c.id}">${avatar(c)}<div class="main"><div class="t">${who(c)}</div><div class="m wrap">${esc(u.body)}</div><div class="chipline">${u.kind === 'ask' ? '<span class="tag amber">צריכה תשובה</span> ' : ''}<span class="small">${ago(u.at)}${n > 1 ? ', ועוד ' + (n - 1) : ''}</span></div></div></div>`);
  }
  return section('עדכונים מלין', rows, '', ['chat', 'blue']);
}

export function todayView(q) {
  if (q) return header('היום') + searchBox(q) + searchResults(q);
  const d = todayData();
  const collectSum = d.collect.reduce((s, c) => s + owed(c), 0);
  const h = heroLine(d, collectSum);
  const hero = `<section class="hero"><div class="lead">
    <div class="hi">${greeting()}, ${esc(fmtDay(today(), true))}</div>
    <p class="say">${h.say}</p>
    ${h.go || h.goAttrs ? `<button class="go" ${h.goAttrs || `data-act="open" data-id="${h.go.id}"`}>${h.goLabel}${icon('arrow', 'xs')}</button>` : ''}</div>
    ${quickBar()}
  </section>${homeNumbers(d, collectSum)}`;

  const collectSec = section('לגבות עכשיו', d.collect.map((c) => clientRow(c)), '', ['coin', 'red']);
  const releaseSec = section('שחרורים', d.releases.map((c) => clientRow(c)), '', ['calendar', 'blue']);
  const people =
    section('מחכים לתשובה', d.waiting.map(leadRow), '', ['clock', 'red']) +
    section('מילאו טופס', d.forms.map(formRow), '', ['inbox', 'blue']) +
    section('לחזור אליהם', d.followups.map(leadRow), '', ['bell', 'amber']);
  const accounts =
    collectSec + releaseSec;

  const todo = todoHtml(d);
  const news = linNews();
  return (
    header('היום') +
    searchBox(q) +
    hero +
    ((news + people ? cols(news + people, accounts + todo) : cols(collectSec, releaseSec + todo)) ||
      `<div class="sec list empty"><b>אין משהו דחוף עכשיו</b>פנייה חדשה נכנסה? לחץ על "פנייה חדשה".</div>`) +
    flowChart('')
  );
}

// ---------- פניות ----------

export function leadsView(filter, q, plat = 'all') {
  // Each person is in one place only: someone who filled the form moved on to the "טפסים" tab.
  const all = visible().filter((c) => !isWon(c) && !inForms(c));
  if (filter === 'form') filter = 'open';
  const step = (c) => c.stage;
  const counts = { open: 0, new: 0, talking: 0, quoted: 0, lost: 0 };
  for (const c of all) {
    counts[step(c)] = (counts[step(c)] || 0) + 1;
    if (isOpen(c)) counts.open++;
  }
  const formsN = formsData().waiting.length;
  const lateNew = all.some((c) => c.stage === 'new' && leadHeat(c, state.cfg.alertMin) === 'late');
  const noNext = all.filter(needsNext).length;
  const gone = state.cases.filter((c) => c.deleted).length;
  const filters =
    tally(
      'leads',
      [['open', 'פתוחות', counts.open], ['new', 'מחכות לתשובה', counts.new, lateNew], ['talking', 'בשיחה', counts.talking], ['quoted', 'הצעת מחיר', counts.quoted]],
      filter
    ) +
    `<div class="tally-foot">${formsN ? `<button class="pill warn" data-act="tab" data-tab="forms">מילאו טופס, בלשונית טפסים<span class="c">${formsN}</span></button>` : ''}${gone ? `<button class="pill" data-act="trash">נמחקו לאחרונה<span class="c">${gone}</span></button>` : ''}<button class="pill ${filter === 'lost' ? 'on' : ''}" data-act="filter" data-k="leads" data-v="lost" aria-pressed="${filter === 'lost'}">לא נסגרו<span class="c">${counts.lost}</span></button></div>` +
    (noNext && filter !== 'lost' && filter !== 'new' ? `<section class="sec"><div class="list">${tidyRow(noNext)}</div></section>` : '');
  const inStep = all.filter((c) => (filter === 'open' ? isOpen(c) : step(c) === filter));
  const isNew = (c) => c.stage === 'new';
  const platName = (PLATFORMS.find((p) => p.key === plat) || {}).name;
  const list = inStep.filter((c) => !platName || platformOf(c) === plat);
  const rank = { new: 0, talking: 1, quoted: 1 };
  list.sort((a, b) => {
    if (filter === 'lost') return (b.lost_at || '').localeCompare(a.lost_at || '');
    const ra = rank[a.stage] ?? 2, rb = rank[b.stage] ?? 2;
    if (ra !== rb) return ra - rb;
    if (a.stage === 'new') return a.entered_at.localeCompare(b.entered_at);
    return (a.followup_at || '9').localeCompare(b.followup_at || '9') || b.entered_at.localeCompare(a.entered_at);
  });
  const empty = {
    open: 'אין פניות פתוחות. כל פנייה חדשה תופיע כאן עם שעון שסופר כמה זמן היא מחכה.',
    new: 'אין פניות שמחכות לתשובה.',
    talking: 'אין פניות בשיחה.',
    quoted: 'אין הצעות מחיר פתוחות.',
    lost: 'אין פניות שלא נסגרו.',
  }[filter];
  // Divided by platform. Inside each one, whoever nobody answered yet comes first.
  const body = lanes(list, leadRow, isNew);
  return (
    header('פניות', counts.new ? plural(counts.new, 'פנייה אחת מחכה לתשובה', 'פניות מחכות לתשובה') : 'כל הפניות טופלו') +
    searchBox(q) +
    (q ? searchResults(q) : filters + platBar('plat', inStep, plat, isNew) + (list.length ? body : `<div class="sec list empty">${platName ? `אין כאן פניות של ${platName}. <button class="link" data-act="filter" data-k="plat" data-v="all">לכל הפלטפורמות</button>` : empty}</div>`))
  );
}

// ---------- טפסים ----------

// Everyone who filled a details form (on the site or in Google) and has not paid yet waits here. "שילם" writes the
// payment down, and only then the person moves on to the clients. Below them, anyone already here
// who sent another form that he has not looked at yet, then every questionnaire ever filled on
// the site, and the forms to send.
export function formsData() {
  const all = visible();
  const waiting = all.filter(inForms).sort((a, b) => (a.form_at || '').localeCompare(b.form_at || ''));
  const sent = all
    .filter((c) => c.form_pending_at && c.stage !== 'new' && !inForms(c))
    .sort((a, b) => (b.form_pending_at || '').localeCompare(a.form_pending_at || ''));
  return { waiting, sent };
}

export const formsCount = () => {
  const d = formsData();
  return d.waiting.length + d.sent.length;
};

// The conversation with Lin about this client. She sees only clients who paid.
const updatesCard = (c) =>
  office.loaded && isWon(c) ? `<div class="card" id="linTalk"><h4>עדכונים עם לין</h4>${threadHtml(c.id, office.drafts[c.id], c.name || '')}</div>` : '';

function formPayRow(c) {
  const quoted = +c.amount > 0 ? 'הצעה ' + money(c.amount) : '';
  const m = meta(c.entered_at ? 'פנה ' + fmtMoment(c.entered_at) : '', c.problem, quoted);
  return `<div class="row" role="button" tabindex="0" data-act="open" data-id="${c.id}">
    ${avatar(c)}<div class="main"><div class="t">${who(c)}</div><div class="chipline"><span class="tag blue">${FORM_LABEL}</span> <span class="small">${ago(c.form_at)}, מחכה לתשלום</span></div>${m ? `<div class="m">${m}</div>` : ''}</div>
    <button class="btn primary paybtn" data-act="win" data-id="${c.id}">${icon('coin', 'sm')}שילם</button>
  </div>`;
}

function siteFormRow({ c, f }) {
  const state = isOpen(c) ? (inForms(c) ? FORM_LABEL : STAGES[c.stage]) : isWon(c) ? 'לקוח' : STAGES.lost;
  return `<div class="row" role="button" tabindex="0" data-act="open" data-id="${c.id}">
    ${avatar(c)}<div class="main"><div class="t">${who(c)}</div><div class="m">${esc(formLabel(f.slug))}</div><div class="chipline"><span class="tag${isWon(c) ? ' green' : isOpen(c) ? ' blue' : ''}">${state}</span> <span class="small">${esc(fmtMoment(f.at))}</span></div></div>
  </div>`;
}

const sendFormRow = (f) => `<div class="row sendform"><div class="main"><div class="t">${esc(f.label)}</div>
    <div class="actions wrap"><a class="btn small-btn" href="https://wa.me/?text=${encodeURIComponent(formMessage(f))}" target="_blank" rel="noopener noreferrer">${icon('wa', 'sm')}וואטסאפ</a><button class="btn small-btn" data-act="copy" data-v="${esc(formUrl(f))}">העתקת קישור</button><a class="btn small-btn" href="${esc(formUrl(f))}" target="_blank" rel="noopener noreferrer">פתיחה</a></div></div></div>`;

export function formsView(q) {
  const { waiting, sent } = formsData();
  const n = waiting.length;
  const filled = allForms(visible());
  const body =
    (n || sent.length
      ? cols(
          section('מחכים לתשלום', waiting.map(formPayRow), '', ['form', 'blue']),
          section('שלחו עוד טופס', sent.map(formRow), '', ['inbox', 'amber'])
        )
      : `<div class="sec list empty"><b>אין כרגע מי שמחכה לתשלום</b>כשמישהו ממלא שאלון, הוא מגיע לכאן לבד עם מה שמילא. כשהוא משלם לוחצים "שילם", רושמים כמה ואיך, והוא עובר ללקוחות.</div>`) +
    cols(section('כל השאלונים שמולאו', filled.map(siteFormRow), '', ['clip', 'blue']), section('שליחת שאלון ללקוח', SITE_FORMS.map(sendFormRow), '', ['wa', 'green']));
  return (
    header('טפסים', n ? plural(n, 'אחד מילא טופס ומחכה לתשלום', 'מילאו טופס ומחכים לתשלום') : 'אין מי שמחכה לתשלום') +
    searchBox(q) +
    (q ? searchResults(q) : body)
  );
}

// ---------- לקוחות ----------

export function clientsView(filter, q, plat = 'all') {
  // A client whose account came back and who owes nothing moves to "לקוחות סגורים" (its own
  // tab), so this list holds only work still open: waiting for release, or money to collect.
  // "חסר מחיר" still lists handled ones too: without a price nobody knows if they paid in full.
  const won = visible().filter(isWon);
  const all = won.filter((c) => !isDone(c));
  const noPrice = (c) => !(+c.amount > 0);
  // Every client once: one folder per person who paid at least once, latest activity first.
  const lastAt = (g) => g.reduce((m, x) => ((x.closed_at || x.entered_at || '') > m ? x.closed_at || x.entered_at || '' : m), '');
  const folders = peopleOf(visible())
    .filter((g) => g.some(isWon))
    .sort((a, b) => lastAt(b).localeCompare(lastAt(a)));
  const counts = {
    process: all.filter((c) => !c.released_on).length,
    owed: all.filter((c) => owed(c) > 0).length,
    all: all.length,
    folders: folders.length,
    noprice: won.filter(noPrice).length,
  };
  const dueAny = all.some(isDue);
  const filters =
    tally(
      'clients',
      [['process', 'ממתינים לשחרור', counts.process], ['owed', 'נשאר לגבות', counts.owed, dueAny], ['all', 'בטיפול עכשיו', counts.all], ['folders', 'כולל סגורים', counts.folders]],
      filter
    ) +
    (counts.noprice || filter === 'noprice'
      ? `<div class="tally-foot"><button class="pill ${filter === 'noprice' ? 'on' : ''} ${counts.noprice ? 'warn' : ''}" data-act="filter" data-k="clients" data-v="noprice" aria-pressed="${filter === 'noprice'}">חסר מחיר<span class="c">${counts.noprice}</span></button></div>`
      : '');
  let list = (filter === 'noprice' ? won : all).filter((c) =>
    filter === 'process' ? !c.released_on : filter === 'owed' ? owed(c) > 0 : filter === 'noprice' ? noPrice(c) : true
  );
  list.sort((a, b) =>
    filter === 'process'
      ? (a.release || '9').localeCompare(b.release || '9')
      : filter === 'owed'
      ? owedDays(b) - owedDays(a) || owed(b) - owed(a)
      : (b.closed_at || '').localeCompare(a.closed_at || '')
  );
  const inFilter = list;
  const byPlat = filter !== 'folders' && PLATFORMS.some((p) => p.key === plat);
  if (byPlat) list = list.filter((c) => platformOf(c) === plat);
  const rows = filter === 'folders' ? folders.map(folderRow) : list.map((c) => clientRow(c));
  let body = `<div class="sec list">${rows.join('')}</div>`;
  if (filter === 'folders') {
    body = `<p class="note">כל לקוח מופיע פעם אחת. בתיקייה שלו: כל הפניות, המסמכים, פרטי החשבון, התשלומים וההערות.</p>` + body;
  } else if (filter === 'noprice') {
    body = `<p class="note">לקוחות שנרשמו בלי מחיר, ולכן לא רואים כמה הם חייבים. פתח כל אחד ולחץ "רישום מחיר ותשלום".</p>` + body;
  } else if (filter === 'process') {
    // Grouped by when the account should come back, so a late one cannot hide in the list.
    const left = (c) => (c.release ? daysUntil(c.release) : null);
    const group = (test) => list.filter((c) => test(left(c))).map((c) => clientRow(c));
    body =
      section('עבר תאריך השחרור', group((d) => d !== null && d < 0), '', ['clock', 'red']) +
      section('משתחררים השבוע', group((d) => d !== null && d >= 0 && d <= 7), '', ['unlock', 'blue']) +
      section('בהמשך', group((d) => d !== null && d > 7), '', ['calendar', 'grey']) +
      section(
        'בלי תאריך שחרור',
        group((d) => d === null),
        list.some((c) => !c.release && c.blocked_on) ? '<button class="link" data-act="calcReleaseAll">לחשב לפי יום החסימה</button>' : '',
        ['edit', 'grey']
      );
  } else if (filter === 'owed') {
    body =
      section('לגבות עכשיו', list.filter(isDue).map((c) => clientRow(c)), '', ['coin', 'red']) +
      section('לגבות בהמשך', list.filter((c) => !isDue(c)).map((c) => clientRow(c)), '', ['calendar', 'blue']);
  }
  const owedSum = all.reduce((s, c) => s + owed(c), 0);
  return (
    header('לקוחות', plural(counts.process, 'לקוח אחד ממתין לשחרור', 'לקוחות ממתינים לשחרור') + (owedSum ? ', נשאר לגבות ' + money(owedSum) : '')) +
    searchBox(q) +
    (q
      ? searchResults(q)
      : filters + (filter === 'folders' ? '' : platBar('cplat', inFilter, plat)) + (rows.length ? body : `<div class="sec list empty">${filter === 'noprice' ? 'לכל הלקוחות יש מחיר.' : 'אין כאן לקוחות כרגע.'}</div>`))
  );
}

// ---------- לקוחות סגורים ----------

// The account came back and nothing is owed. One section per month of release, newest first.
export function handledView(q) {
  const list = visible()
    .filter(isDone)
    .sort((a, b) => (b.released_on || '').localeCompare(a.released_on || ''));
  const months = [...new Set(list.map((c) => monthKey(c.released_on)))];
  const linOpen = list.filter((c) => +c.lin_cost > 0 && !linPaid(c));
  const unpriced = list.filter((c) => !(+c.amount > 0)).length;
  const body = list.length
    ? (unpriced ? `<p class="note">${unpriced === 1 ? 'לתיק אחד חסר מחיר' : 'ל־' + unpriced + ' תיקים חסר מחיר'}, אז לא ידוע אם שולם הכול.</p>` : '') +
      months
        .map((m) =>
          section(
            'שוחררו ב' + monthName(m) + (m.slice(0, 4) !== today().slice(0, 4) ? ' ' + m.slice(0, 4) : ''),
            list.filter((c) => monthKey(c.released_on) === m).map((c) => clientRow(c, true)),
            '',
            ['check', 'green']
          )
        )
        .join('')
    : `<div class="sec list empty"><b>עוד אין לקוחות סגורים</b>לקוח עובר לכאן כשהחשבון שלו שוחרר והכול שולם.</div>`;
  return (
    header('לקוחות סגורים', plural(list.length, 'תיק אחד', 'תיקים') + (linOpen.length ? ', לשלם ללין ' + money(linOpen.reduce((s, c) => s + +c.lin_cost, 0)) : '')) +
    searchBox(q) +
    (q ? searchResults(q) : body)
  );
}

// ---------- כסף ----------

// A month as he says it: "נובמבר", with the year only when it is not this year.
const monthLabel = (m) => monthName(m) + (m.slice(0, 4) !== today().slice(0, 4) ? ' ' + m.slice(0, 4) : '');

// ---------- הכנסות: כמה נכנס, ממי, על מה ואיך ----------
// Money that really came in, by the day it was paid. Every other money screen answers one other
// question: "לגבות" who still owes, "לקוחות שיווק" who was billed, "ביצועים" what was sold.

let memo = null; // worked out once per drawing
function flowAll() {
  if (!memo) {
    memo = moneyIn(income.docs, visible().filter(isWon));
    queueMicrotask(() => (memo = null));
  }
  return memo;
}
const flowMonth = (v) => {
  const cur = monthKey(today());
  return /^\d{4}-\d{2}$/.test(v || '') && v >= FLOW_FROM && v <= cur ? v : cur;
};
// A running month is compared with the month before up to the same day.
function flowOf(m) {
  const cur = m === monthKey(today());
  const { lines } = flowAll();
  const s = monthFlow(lines, m, cur ? +today().slice(8, 10) : 31);
  const before = prevMonth(m) >= FLOW_FROM ? monthFlow(lines, prevMonth(m), cur ? +today().slice(8, 10) : 31) : null;
  return { ...s, cur, before };
}
const deltaOf = (n, was) => {
  const p = was > 0 ? Math.round(((n - was) / was) * 100) : null;
  return p === null ? '' : `<span class="dlt ${p > 0 ? 'up' : p < 0 ? 'down' : ''}" dir="ltr">${p > 0 ? '+' : ''}${p}%</span> `;
};
const wayName = (k) => WAYS[k] || 'לא נרשם איך';

function flowPicker(m) {
  const cur = monthKey(today());
  const prev = prevMonth(m) >= FLOW_FROM ? prevMonth(m) : null;
  const next = m < cur ? nextMonth(m) : null;
  const arr = (k, ic, l) => `<button class="arr" ${k ? `data-act="filter" data-k="month" data-v="${k}" aria-label="${l}: ${monthFull(k)}"` : `disabled aria-label="אין ${l}"`}>${icon(ic, 'sm')}</button>`;
  return `<div class="seg pnav" role="group" aria-label="בחירת חודש">${arr(prev, 'chevR', 'החודש הקודם')}<button class="on" aria-pressed="true">${m === cur ? 'החודש, ' + monthName(m) : monthFull(m)}</button>${arr(next, 'chevL', 'החודש הבא')}${m !== cur ? `<button data-act="filter" data-k="month" data-v="${cur}">חזרה לחודש הזה</button>` : ''}</div>`;
}

const kindBar = (s) => `<div class="kbar" aria-hidden="true">${Object.keys(KINDS).map((k) => (s.kinds[k] > 0 ? `<i class="${k}" style="flex:${s.kinds[k]}"></i>` : '')).join('')}</div>`;

// What is still expected: every open sum the system knows of, each with the screen that handles it.
function comingRows() {
  const inv = openInvoicesByClient(income.docs, income.sync);
  const won = visible().filter((c) => owed(c) > 0);
  const debt = openDebts();
  const next = ahead(flowAll().lines);
  const rows = [
    ['חשבוניות שיווק פתוחות', inv.reduce((a, c) => a + c.open, 0), plural(inv.length, 'לקוח אחד', 'לקוחות') + ', כולל מע״מ'],
    ['יתרות של לקוחות שחרור', won.reduce((a, c) => a + owed(c), 0), plural(won.length, 'לקוח אחד', 'לקוחות')],
    ['חובות שרשמת', debt.reduce((a, d) => a + leftOf(d), 0), plural(debt.length, 'חייב אחד', 'חייבים')],
    ['תשלומי אשראי עתידיים', Object.values(next).reduce((a, n) => a + n, 0), Object.keys(next).sort().map((k) => monthName(k)).join(', ')],
  ].filter((r) => r[1] > 0);
  return { rows, total: rows.reduce((a, r) => a + r[1], 0) };
}

function flowRow(l) {
  const act = l.c ? `data-act="open" data-id="${l.c.id}"` : l.src === 'hm' ? `data-act="bizclient" data-key="${esc(l.key)}"` : '';
  const what = l.c && l.src === 'app' ? l.what : (l.what || KINDS[l.kind]).split(' + ')[0];
  return `<div class="fr" ${act ? `role="button" tabindex="0" ${act}` : ''}>
    <span class="fd">${esc(fmtDay(l.day))}</span>
    <span class="fn"><b>${esc(l.name || 'בלי שם')}</b><small><i class="sw ${l.kind}"></i>${esc(what)}${l.part ? ', תשלום ' + l.part : ''}</small></span>
    <span class="fw">${esc(l.way === null ? (l.src === 'app' ? 'לא נרשם איך' : '') : wayName(l.way))}</span>
    <span class="fs">${l.src === 'app' ? 'נרשם במערכת' : 'חשבונית ירוקה'}</span>
    <span class="fa">${money(l.sum)}</span></div>`;
}

// What needs his eye so the numbers stay right. Each item says what to do about it.
function flowChecks(s) {
  const out = [];
  const maybe = flowAll().maybe.filter((x) => monthKey(x.line.day) === s.m);
  if (maybe.length) {
    const sum = maybe.reduce((a, x) => a + x.line.sum, 0);
    out.push(`<div class="chk"><h3>אולי אותו כסף נספר פעמיים: ${money(sum)}</h3><p>אותו סכום באותם ימים, בשם אחר במערכת ובחשבונית ירוקה. עד שתענה, שניהם נספרים.</p>${maybe
      .map((x) => `<div class="mb"><div><b>${esc(x.line.name)}</b> במערכת, <b>${esc(x.r.name)}</b> בחשבונית ירוקה<small>${money(x.line.sum)}, ${esc(fmtDay(x.r.day))}</small></div><div class="mbb"><button class="btn" data-act="samePay" data-id="${x.caseId}" data-i="${x.i}" data-doc="${esc(x.r.doc)}">אותו תשלום</button><button class="btn" data-act="samePay" data-id="${x.caseId}" data-i="${x.i}" data-doc="none">שני תשלומים</button></div></div>`)
      .join('')}</div>`);
  }
  if (s.cur && hasData()) {
    const late = notYet(flowAll().lines, s.m, income.docs);
    if (late.length)
      out.push(`<div class="chk"><h3>משלמים קבועים שעוד לא שילמו החודש: ${money(late.reduce((a, c) => a + c.usual, 0))}</h3><p>שילמו לפחות פעמיים בשלושת החודשים הקודמים, ואין להם חשבונית פתוחה.</p>${late
        .map((c) => `<button class="mb" data-act="bizclient" data-key="${esc(c.key)}"><div><b>${esc(c.name)}</b><small>שילם לאחרונה ${esc(fmtDay(c.last))}</small></div><b>${money(c.usual)}</b></button>`)
        .join('')}</div>`);
  }
  const no = s.lines.filter((l) => l.src === 'app');
  if (no.length && hasData())
    out.push(`<details class="chk"><summary><h3>בלי מסמך בחשבונית ירוקה: ${money(no.reduce((a, l) => a + l.sum, 0))}</h3><p>${plural(no.length, 'תשלום אחד שרשמת במערכת ולא נמצאה לו קבלה', 'תשלומים שרשמת במערכת ולא נמצאה להם קבלה')}. כדאי לעבור עליהם עם הנהלת החשבונות.</p></summary>${no
      .map((l) => `<button class="mb" data-act="open" data-id="${l.c.id}"><div><b>${esc(l.name)}</b><small>${esc(fmtDay(l.day))}</small></div><b>${money(l.sum)}</b></button>`)
      .join('')}</details>`);
  return out.length ? `<section class="sec">${secHead('לבדוק')}<div class="card chks">${out.join('')}</div></section>` : '';
}

function flowChart(sel) {
  const cur = monthKey(today());
  const { lines } = flowAll();
  const data = lastMonths(cur, 12).filter((k) => k >= FLOW_FROM).map((k) => monthFlow(lines, k, k === cur ? +today().slice(8, 10) : 31));
  const top = Math.max(1, ...data.map((d) => d.total));
  return `<section class="sec"><div class="sec-h"><h2>לפי חודשים</h2><span class="grow"></span><span class="legend2">${Object.entries(KINDS).map(([k, l]) => `<i class="sw ${k}"></i>${l}`).join('')}</span></div>
    <div class="card ychart">${data
      .map(
        (d) => `<button class="${d.m === sel ? 'on' : ''}" data-act="goto" data-tab="flow" data-k="month" data-v="${d.m}" aria-label="${monthFull(d.m)}: ${money(d.total)}" title="${monthFull(d.m)}: ${money(d.total)}"><em>${Math.round(d.total / 1000)}K</em><span class="col">${['site', 'rel', 'mkt'].map((k) => (d.kinds[k] > 0 ? `<i class="${k}" style="height:${(d.kinds[k] / top) * 100}%"></i>` : '')).join('')}</span><b>${esc(monthName(d.m).length > 3 ? monthName(d.m).slice(0, 3) + '׳' : monthName(d.m))}</b></button>`
      )
      .join('')}</div></section>`;
}

export function flowView(v, kind = 'all', whole = '') {
  const m = flowMonth(v);
  const s = flowOf(m);
  const inM = s.cur ? 'החודש' : 'ב' + monthName(m);
  const till = s.cur ? 'עד אותו יום ב' + monthName(prevMonth(m)) : 'ב' + monthName(prevMonth(m));
  const pct = (n) => (s.total ? Math.round((n / s.total) * 100) : 0);
  const k = KINDS[kind] ? kind : 'all';
  const list = k === 'all' ? s.lines : s.lines.filter((l) => l.kind === k);
  const src = Object.entries(KINDS)
    .map(([key, label]) => `<button class="${k === key ? 'on' : ''}" data-act="filter" data-k="kind" data-v="${k === key ? 'all' : key}" aria-pressed="${k === key}"><i class="sw ${key}"></i><span>${label}</span><b>${money(s.kinds[key])}</b><em>${pct(s.kinds[key])}%</em><small>${s.before ? deltaOf(s.kinds[key], s.before.kinds[key]) : ''}</small></button>`)
    .join('');
  const top = `<section class="card flow">
      <div class="fmain"><div class="k">נכנס ${inM}</div><div class="v">${money(s.total)}</div>
        ${s.before ? `<div class="d">${deltaOf(s.total, s.before.total)}${till} נכנסו ${money(s.before.total)}</div>` : ''}
        <dl><dt>בלי מע״מ</dt><dd>${money(s.total - s.vat)}</dd><dt>מע״מ בתוך הסכום</dt><dd>${money(s.vat)}</dd><dt>תשלומים</dt><dd>${s.lines.length}, מ־${s.people.length} לקוחות</dd></dl>
      </div>
      <div class="fsrc"><h2>מאיפה הכסף</h2>${kindBar(s)}${src}</div></section>`;
  const max = (s.people[0] && s.people[0].sum) || 1;
  const people = s.people
    .slice(0, 8)
    .map((w) => `<button class="hb" ${w.l.c ? `data-act="open" data-id="${w.l.c.id}"` : w.l.src === 'hm' ? `data-act="bizclient" data-key="${esc(w.l.key)}"` : 'disabled'}><span>${esc(w.name || 'בלי שם')}</span><b>${money(w.sum)}</b><i><u class="${w.l.kind}" style="width:${(w.sum / max) * 100}%"></u></i></button>`)
    .join('');
  const ways = Object.entries(s.ways).sort((a, b) => b[1] - a[1]);
  const wayRows = ways.map(([key, n]) => `<div class="hb"><span>${wayName(key)}</span><b>${money(n)}</b><i><u class="way" style="width:${(n / ways[0][1]) * 100}%"></u></i></div>`).join('');
  const co = comingRows();
  const coming = s.cur && co.total
    ? `<section class="sec"><div class="sec-h"><h2>עוד אמור להיכנס: ${money(co.total)}</h2><span class="grow"></span><button class="link" data-act="tab" data-tab="money">למי לגבות</button></div><div class="card kvs">${co.rows.map(([l, n, d]) => `<div><span>${l}<small>${esc(d)}</small></span><b>${money(n)}</b></div>`).join('')}</div></section>`
    : '';
  const ledger = `<section class="sec"><div class="sec-h"><h2>${k === 'all' ? 'כל התשלומים' : KINDS[k]} ${inM}</h2><span class="n">${list.length}</span><span class="grow"></span>${k !== 'all' ? '<button class="link" data-act="filter" data-k="kind" data-v="all">להציג הכול</button>' : ''}</div>
    <div class="list ledger">${list.length ? (whole === m ? list : list.slice(0, 15)).map(flowRow).join('') : '<div class="empty">לא נכנס כסף ' + inM + '</div>'}</div>${list.length > 15 && whole !== m ? `<button class="btn more" data-act="filter" data-k="whole" data-v="${m}">להציג את כל ${list.length} התשלומים</button>` : ''}</section>`;
  const nodata = hasData() ? '' : `<div class="warnbox">${income.loaded || !configured() ? 'חשבונית ירוקה לא מחוברת, ולכן כאן רק התשלומים שרשמת במערכת.' : 'טוען את הנתונים מחשבונית ירוקה…'}</div>`;
  return (
    header('הכנסות', 'כסף שנכנס בפועל, לפי יום התשלום, מכל העסקים') +
    `<div class="toolbar">${flowPicker(m)}${incomeBar()}</div>` +
    nodata +
    top +
    `<div class="cols wide"><div>${flowChart(m)}${ledger}</div><div>${coming}${flowChecks(s)}<section class="sec">${secHead('ממי נכנס הכי הרבה')}<div class="card hbs">${people || '<div class="empty">אין עדיין</div>'}</div></section>
      <section class="sec">${secHead('איך שילמו')}<div class="card hbs">${wayRows || '<div class="empty">אין עדיין</div>'}</div></section></div></div>`
  );
}

export function moneyView() {
  const all = visible();
  const won = all.filter(isWon);
  const owing = won.filter((c) => owed(c) > 0);
  const owedAll = owing.reduce((s, c) => s + owed(c), 0);
  const due = owing.filter(isDue).sort((a, b) => owedDays(b) - owedDays(a) || owed(b) - owed(a));
  const dueSum = due.reduce((s, c) => s + owed(c), 0);
  const later = owing.filter((c) => !isDue(c)).sort((a, b) => (owedDueDay(a) || a.release || '9').localeCompare(owedDueDay(b) || b.release || '9'));
  const noPrice = won.filter((c) => !(+c.amount > 0)).length;
  // His side: Lin's fee per case that he has not paid her yet.
  const linOpen = won.filter((c) => +c.lin_cost > 0 && !linPaid(c)).sort((a, b) => (a.released_on || '9').localeCompare(b.released_on || '9'));
  const linRows = linOpen.map(
    (c) => `<div class="row" role="button" tabindex="0" data-act="open" data-id="${c.id}">
      ${avatar(c)}<div class="main"><div class="t">${who(c)}</div><div class="m">${meta(c.problem, c.released_on ? 'שוחרר ' + fmtDay(c.released_on) : 'עוד לא שוחרר')}</div></div>
      <div class="end"><div class="big">${money(c.lin_cost)}</div>${linStatus(c) === 'closed' ? '<div class="small">לין סגרה</div>' : ''}</div></div>`
  );
  // Lin's invoices that are not paid yet, each with how its total compares with her fees.
  const invRows = [...files.invoices.values()]
    .filter((i) => !i.paid_on)
    .sort((a, b) => (b.issued_on || b.created_at || '').localeCompare(a.issued_on || a.created_at || ''))
    .map(invoiceRow);

  const inv = hasData() ? openInvoicesByClient(income.docs, income.sync).reduce((a, c) => a + c.open, 0) : 0;
  const mine = openDebts().reduce((a, d) => a + leftOf(d), 0);
  const linSum = linOpen.reduce((a, c) => a + +c.lin_cost, 0);
  const cell = (k, v, d, hot) => `<div class="cell"><div class="k">${k}</div><div class="v ${hot ? 'late-tx' : ''}">${money(v)}</div><div class="d">${d}</div></div>`;
  const stats = `<div class="band b4">${cell('סה״כ חייבים לי', owedAll + inv + mine, 'שחרורים, חשבוניות וחובות שרשמת')}${cell('לקוחות שחרור', owedAll, dueSum ? money(dueSum) + ' לגבות עכשיו' : owing.length ? 'שום דבר לא באיחור' : 'כולם שילמו', dueSum)}${cell('חשבוניות וחובות', inv + mine, 'חשבוניות שיווק כולל מע״מ')}${cell('לשלם ללין', linSum, linOpen.length ? plural(linOpen.length, 'תיק אחד', 'תיקים') : 'הכול שולם')}</div>`;
  const missing = noPrice
    ? `<div class="warnbox">${noPrice === 1 ? 'ללקוח אחד' : 'ל־' + noPrice + ' לקוחות'} אין מחיר, ולכן הם לא נספרים בסכום. <button class="link" data-act="goto" data-tab="clients" data-k="clients" data-v="noprice" style="color:inherit;font-weight:600;text-decoration:underline">להשלים מחירים</button></div>`
    : '';

  return (
    header('לגבות', 'מי חייב לך, כמה ומתי') +
    stats +
    missing +
    cols(
      section('לגבות עכשיו', due.map((c) => clientRow(c)), '', ['coin', 'red']) +
        section('לגבות בהמשך', later.map((c) => clientRow(c)), '', ['calendar', 'blue']),
      debtsSec()
    ) +
    cols(
      section('חשבוניות של לין לתשלום', invRows, '', ['clip', 'amber']),

      section('לשלם ללין' + (linOpen.length ? ': ' + money(linOpen.reduce((s, c) => s + +c.lin_cost, 0)) : ''), linRows, '', ['coin', 'amber'])
    ) +
    ''
  );
}

// ---------- מספרים ----------
// First what was sold and done: today, and a month he moves through with the arrows (this month
// unless he picked another), or the last 90 days / everything. Then the inquiries of that period.

const monthFull = (m) => monthName(m) + ' ' + m.slice(0, 4);

// The period: a month "YYYY-MM", '90' or 'all'. The old 'month' and 'prev' still mean this month
// and last month. A month after this one is shown as this month.
function periodOf(period) {
  const t = today();
  const cur = monthKey(t);
  if (period === '90') return { cur, from: addDays(t, -89), to: t, label: '90 הימים האחרונים', inLabel: 'ב־90 הימים האחרונים' };
  if (period === 'all') return { cur, from: '2000-01-01', to: t, label: 'מההתחלה', inLabel: 'מההתחלה' };
  let m = period === 'prev' ? prevMonth(cur) : /^\d{4}-\d{2}$/.test(period || '') ? period : cur;
  if (m > cur) m = cur;
  const [from, to] = monthRange(m);
  return { cur, m, from, to, label: m === cur ? 'החודש' : monthLabel(m), inLabel: m === cur ? 'בחודש הזה' : 'ב' + monthLabel(m) };
}

// One row of chips: the month with an arrow on each side, then "90 יום" and "הכל".
// On a right-to-left screen the earlier month is on the right.
function periodPicker(p) {
  const m = p.m || p.cur;
  const prev = prevMonth(m);
  const next = p.m && p.m < p.cur ? nextMonth(p.m) : null;
  const chip = (v, label, on) =>
    `<button class="${on ? 'on' : ''}" data-act="filter" data-k="numbers" data-v="${v}" aria-pressed="${on}">${label}</button>`;
  return `<div class="seg pnav" role="group" aria-label="בחירת תקופה">
    <button class="arr" data-act="filter" data-k="numbers" data-v="${prev}" aria-label="החודש הקודם: ${monthFull(prev)}">${icon('chevR', 'sm')}</button>
    ${chip(m, p.m ? (p.m === p.cur ? 'החודש, ' + monthName(m) : monthFull(m)) : 'החודש', !!p.m)}
    <button class="arr" ${next ? `data-act="filter" data-k="numbers" data-v="${next}" aria-label="החודש הבא: ${monthFull(next)}"` : 'disabled aria-label="אין חודש הבא"'}>${icon('chevL', 'sm')}</button>
    ${chip('90', '90 יום', !p.m && p.from !== '2000-01-01')}${chip('all', 'הכל', !p.m && p.from === '2000-01-01')}
  </div>`;
}

// A deal in a list: what it was, its price, and what is still owed on it today.
function dealRow(c, metaText) {
  const price = +c.amount || 0;
  const o = owed(c);
  const end = !(price > 0)
    ? '<span class="tag amber">חסר מחיר</span>'
    : `<div class="big">${money(price)}</div><div class="small ${o > 0 ? (isDue(c) ? 'late-tx' : '') : 'ok-tx'}">${o > 0 ? 'נשאר ' + money(o) : 'שולם הכל'}</div>`;
  return `<div class="row" role="button" tabindex="0" data-act="open" data-id="${c.id}">
    ${avatar(c)}<div class="main">${nameLine(c)}<div class="m">${meta(c.problem, metaText)}</div></div>
    <div class="end">${end}</div></div>`;
}
const payRow = (p) => `<div class="row" role="button" tabindex="0" data-act="open" data-id="${p.c.id}">
    ${avatar(p.c)}<div class="main">${nameLine(p.c)}<div class="m">${meta('תשלום', p.note)}</div></div>
    <div class="end big ok-tx">${money(p.amount)}</div></div>`;
const releaseRow = (c, metaText) => `<div class="row" role="button" tabindex="0" data-act="open" data-id="${c.id}">
    ${avatar(c)}<div class="main">${nameLine(c)}<div class="m">${meta(c.problem, metaText)}</div></div>
    <div class="end"><span class="tag green">שוחרר</span></div></div>`;

// Today: the deals closed today, the money that came in today and the accounts released today.
export function todaySales(all = visible()) {
  return dayStats(all, today());
}
function todayCard(all) {
  const s = todaySales(all);
  const ids = new Set(s.deals.map((c) => c.id));
  const rows = [
    ...s.deals.map((c) => dealRow(c, 'עסקה חדשה')),
    ...s.pays.filter((p) => !ids.has(p.c.id)).map(payRow),
    ...s.releases.map((c) => releaseRow(c, 'החשבון חזר')),
  ];
  return `<section class="sec">${secHead('היום, ' + esc(fmtDay(today(), true)), ['today', 'green'])}
    <div class="band b3">
      <div class="cell"><div class="v">${s.deals.length}</div><div class="k">${s.deals.length === 1 ? 'עסקה נסגרה' : 'עסקאות נסגרו'}</div>${s.deals.length ? `<div class="d">בשווי ${money(s.value)}</div>` : ''}</div>
      <div class="cell"><div class="v">${money(s.income)}</div><div class="k">שולם היום על שחרורים</div>${s.pays.length ? `<div class="d">${plural(s.pays.length, 'תשלום אחד', 'תשלומים')}</div>` : ''}</div>
      <div class="cell"><div class="v">${s.releases.length}</div><div class="k">${s.releases.length === 1 ? 'חשבון שוחרר' : 'חשבונות שוחררו'}</div></div>
    </div>
    ${rows.length ? `<div class="list mt">${rows.join('')}</div>` : '<p class="note">היום עוד לא נסגרה עסקה ולא נרשם תשלום.</p>'}
  </section>`;
}

// What was sold and done in the period, as one strip of six numbers.
function salesBand(p, s) {
  const prevS = p.m ? monthStats(visible(), prevMonth(p.m)) : null;
  const prevName = p.m ? monthLabel(prevMonth(p.m)) : '';
  const avg = s.priced ? money(s.value / s.priced) : '—';
  // In a month, the money cell opens that month's payments on the money screen.
  const income = `<div class="v">${money(s.income)}</div><div class="k">שולם על שחרורים</div><div class="d">${
    prevS ? 'ב' + prevName + ': ' + money(prevS.income) : plural(s.pays.length, 'תשלום אחד', 'תשלומים')
  }</div>`;
  return `<div class="band">
    <div class="cell"><div class="v">${s.deals.length}</div><div class="k">${s.deals.length === 1 ? 'עסקה נסגרה' : 'עסקאות נסגרו'}</div>${prevS ? `<div class="d">ב${prevName}: ${prevS.deals.length}</div>` : ''}</div>
    <div class="cell"><div class="v">${money(s.value)}</div><div class="k">שווי העסקאות</div>${s.noPrice ? `<div class="d">${plural(s.noPrice, 'עסקה אחת בלי מחיר', 'עסקאות בלי מחיר')}</div>` : ''}</div>
    ${p.m ? `<button class="cell" data-act="goto" data-tab="flow" data-k="month" data-v="${p.m}" aria-label="התשלומים של ${monthFull(p.m)}">${income}</button>` : `<div class="cell">${income}</div>`}
    <div class="cell"><div class="v ${s.deals.some(isDue) ? 'late-tx' : ''}">${money(s.left)}</div><div class="k">נשאר לגבות מהן</div><div class="d">נכון להיום${s.deals.some(isDue) ? ', חלק לגבות עכשיו' : ''}</div></div>
    <div class="cell"><div class="v">${s.releases.length}</div><div class="k">${s.releases.length === 1 ? 'חשבון שוחרר' : 'חשבונות שוחררו'}</div></div>
    <div class="cell"><div class="v">${avg}</div><div class="k">עסקה ממוצעת</div></div>
  </div>`;
}

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

function median(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
const fmtMinutes = (m) => (m === null ? '—' : m < 60 ? Math.round(m) + ' דק׳' : m < 1440 ? (m / 60).toFixed(1).replace('.0', '') + ' שעות' : (m / 1440).toFixed(1).replace('.0', '') + ' ימים');

export function numbersView(period) {
  const p = periodOf(period);
  const { from, to } = p;
  const inRange = (day) => day && day >= from && day <= to;
  const all = visible();
  const s = periodStats(all, from, to);
  // Leads that came in during the period, and what became of them.
  const cohort = all.filter((c) => inRange(dayOf(c.entered_at)) && !c.legacy);
  const contacted = cohort.filter((c) => c.first_contact_at);
  const quoted = cohort.filter((c) => c.quoted_at || isWon(c));
  const formC = cohort.filter((c) => c.form_at || isWon(c));
  const wonC = cohort.filter(isWon);
  const lostC = cohort.filter((c) => c.stage === 'lost');
  const response = median(contacted.map((c) => minutesSince(c.entered_at, new Date(c.first_contact_at).getTime())));
  // Clients brought in from a sheet of closed deals only: real deals, but not leads.
  const importedIn = all.filter((c) => c.imported_from && inRange(dayOf(c.entered_at)));
  const toRelease = median(s.releases.map((c) => daysBetween(c.blocked_on || closedDay(c), c.released_on)).filter((n) => n >= 0));
  const noDay = undated(all).length;

  const leadsBand = `<div class="band b4">
    <div class="cell"><div class="v">${cohort.length}</div><div class="k">פניות נכנסו</div></div>
    <div class="cell"><div class="v">${cohort.length ? pct(wonC.length, cohort.length) + '%' : '—'}</div><div class="k">הפכו ללקוחות</div><div class="d">${plural(wonC.length, 'לקוח אחד', 'לקוחות')}</div></div>
    <div class="cell"><div class="v">${fmtMinutes(response)}</div><div class="k">זמן תגובה (חציון)</div><div class="d">מהפנייה ועד שיצרת קשר</div></div>
    <div class="cell"><div class="v">${toRelease === null ? '—' : Math.round(toRelease) + ' ימים'}</div><div class="k">עד שחרור (חציון)</div><div class="d">מהחסימה ועד שהחשבון חזר</div></div>
  </div>`;

  const step = (lbl, n) => `<div class="fstep"><div class="lbl"><span>${lbl}</span><b>${n}${cohort.length ? ' (' + pct(n, cohort.length) + '%)' : ''}</b></div><div class="fbar"><i style="width:${pct(n, cohort.length)}%"></i></div></div>`;
  const funnel = cohort.length
    ? `<section class="sec">${secHead('מה קרה לפניות', ['inbox', 'blue'])}<div class="funnel">
        ${step('נכנסו', cohort.length)}${step('דיברת איתם', contacted.length)}${step('קיבלו הצעת מחיר', quoted.length)}${step('מילאו טופס', formC.length)}${step('הפכו ללקוחות', wonC.length)}
      </div>${lostC.length ? `<p class="note">${plural(lostC.length, 'פנייה אחת לא נסגרה', 'פניות לא נסגרו')}: ${reasonSummary(lostC)}</p>` : ''}</section>`
    : importedIn.length
      ? `<div class="sec list empty"><b>לא נרשמו פניות באפליקציה ${p.inLabel}</b>${plural(importedIn.length, 'לקוח אחד נכנס', 'לקוחות נכנסו')} מהטבלה "${esc(importedIn[0].imported_from)}". בטבלה יש רק מי שכבר הפך ללקוח, ולכן אין כאן אחוז סגירה או זמן תגובה.</div>`
      : `<div class="sec list empty"><b>אין פניות ${p.inLabel}</b>כשתרשום פניות, תראה כאן כמה הפכו ללקוחות ומאיפה הן הגיעו.</div>`;

  // The deals of the period, newest first, and the accounts released in it.
  const dealsTitle = (p.m ? (p.m === p.cur ? 'העסקאות של החודש' : 'העסקאות של ' + monthLabel(p.m)) : 'העסקאות ' + p.inLabel) + (s.value ? ': ' + money(s.value) : '');
  const deals = s.deals.length
    ? section(dealsTitle, s.deals.map((c) => dealRow(c, 'נסגרה ' + fmtDay(closedDay(c)))), '', ['coin', 'green'])
    : `<div class="sec list empty"><b>לא נסגרו עסקאות ${p.inLabel}</b>עסקה נספרת ביום שבו הפנייה הפכה ללקוח.</div>`;
  const released = section('שוחררו ' + p.inLabel, s.releases.map((c) => releaseRow(c, fmtDay(c.released_on))), '', ['unlock', 'green']);

  return (
    header('ביצועים', 'פניות, סגירות ושחרורים' + (p.m ? ', ' + monthFull(p.m) : ', ' + p.label)) +
    periodPicker(p) +
    (p.m === p.cur ? todayCard(all) : '') +
    `<section class="sec">${secHead('מה נמכר ' + p.inLabel, ['coin', 'green'])}${salesBand(p, s)}${
      noDay ? `<p class="note">${noDay === 1 ? 'ללקוח אחד אין תאריך שבו הפך ללקוח, ולכן הוא לא נספר באף חודש.' : 'ל־' + noDay + ' לקוחות אין תאריך שבו הפכו ללקוחות, ולכן הם לא נספרים באף חודש.'}</p>` : ''
    }</section>` +
    cols(deals + released, monthsTable(all, p.m)) +
    `<section class="sec">${secHead('פניות ' + p.inLabel, ['inbox', 'blue'])}${leadsBand}</section>` +
    cols(funnel, breakdown('לפי מקור', cohort, 'source', SOURCES, ['people', 'blue']) + breakdown('לפי סוג בעיה', cohort, 'problem', PROBLEMS, ['unlock', 'blue']))
  );
}

function reasonSummary(lost) {
  const m = {};
  for (const c of lost) m[c.lost_reason || 'לא צוין'] = (m[c.lost_reason || 'לא צוין'] || 0) + 1;
  return Object.entries(m)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => esc(k) + ' ' + v)
    .join(', ');
}

function breakdown(title, cohort, key, order, ic) {
  if (!cohort.length) return '';
  const g = {};
  for (const c of cohort) {
    const k = c[key] || 'לא צוין';
    g[k] = g[k] || { n: 0, won: 0, value: 0 };
    g[k].n++;
    if (isWon(c)) {
      g[k].won++;
      g[k].value += +c.amount || 0;
    }
  }
  const keys = Object.keys(g).sort((a, b) => g[b].n - g[a].n || order.indexOf(a) - order.indexOf(b));
  const rows = keys
    .map(
      (k) =>
        `<tr><td>${key === 'problem' ? `<span class="tone ${TONE[k] || ''}"></span>` : ''}${esc(k)}</td><td class="n">${g[k].n}</td><td class="n">${g[k].won}</td><td class="n">${pct(g[k].won, g[k].n)}%</td><td class="n">${money(g[k].value)}</td></tr>`
    )
    .join('');
  return `<section class="sec">${secHead(title, ic)}<div class="list"><table class="t">
    <thead><tr><th></th><th class="n">פניות</th><th class="n">לקוחות</th><th class="n">אחוז</th><th class="n">שווי</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

// Every month since the first deal, newest first: deals, their value, the money that came in and
// the releases. A tap on a month shows it at the top.
function monthsTable(all, sel) {
  const cur = monthKey(today());
  const rows = activeMonths(all, cur, 24).map((m) => {
    const s = monthStats(all, m);
    return `<tr class="${m === sel ? 'on' : ''}" role="button" tabindex="0" data-act="goto" data-tab="numbers" data-k="numbers" data-v="${m}" aria-label="להציג את ${monthFull(m)}">
      <td>${m === cur ? 'החודש' : monthLabel(m)}</td><td class="n">${s.deals.length}</td><td class="n">${money(s.value)}</td><td class="n">${money(s.income)}</td><td class="n">${s.releases.length}</td></tr>`;
  });
  return `<section class="sec">${secHead('לפי חודשים', ['calendar', 'blue'])}<div class="list"><table class="t months">
    <thead><tr><th></th><th class="n">עסקאות</th><th class="n">שווי</th><th class="n">נכנס</th><th class="n">שוחררו</th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
    <p class="note">שווי = מחירי העסקאות שנסגרו בחודש. נכנס = הכסף ששולם בחודש, גם על עסקאות מחודשים קודמים. לחיצה על חודש מציגה אותו למעלה.</p></section>`;
}

// ---------- שיווק: כמה הכנסתי מכל העסקים ----------
// What came in from both businesses in a month, as the accounting app (morning) has it, and the
// marketing clients behind it. Read only: the numbers come from morning and nothing here changes them.

function bizMonthOf(v) {
  const cur = monthKey(today());
  const m = /^\d{4}-\d{2}$/.test(v || '') ? v : cur;
  return m > cur ? cur : m;
}

function bizPicker(m, cur) {
  const prev = prevMonth(m);
  const next = m < cur ? nextMonth(m) : null;
  return `<div class="seg pnav" role="group" aria-label="בחירת חודש">
    <button class="arr" data-act="filter" data-k="biz" data-v="${prev}" aria-label="החודש הקודם: ${monthFull(prev)}">${icon('chevR', 'sm')}</button>
    <button class="on" data-act="filter" data-k="biz" data-v="${m}" aria-pressed="true">${m === cur ? 'החודש, ' + monthName(m) : monthFull(m)}</button>
    <button class="arr" ${next ? `data-act="filter" data-k="biz" data-v="${next}" aria-label="החודש הבא: ${monthFull(next)}"` : 'disabled aria-label="אין חודש הבא"'}>${icon('chevL', 'sm')}</button>
    ${m !== cur ? `<button data-act="filter" data-k="biz" data-v="${cur}">חזרה לחודש הזה</button>` : ''}
  </div>`;
}

// When the numbers were last copied from morning. Past two days it says so in red.
function freshText() {
  const f = freshness(income.sync);
  const miss = missingRows();
  const lost = miss ? ` <span class="late-tx">${miss === 1 ? 'מסמך אחד לא נטען' : miss + ' מסמכים לא נטענו'}, ולכן הסכומים חסרים. הסנכרון הבא ינסה שוב.</span>` : '';
  if (!f.at) return '<span class="late-tx">לא ידוע מתי עודכן לאחרונה</span>' + lost;
  return (f.stale ? `<span class="late-tx">עודכן ${ago(f.at)}, ייתכן שחסרים מסמכים חדשים</span>` : 'עודכן ' + ago(f.at)) + lost;
}

const initials = (name) =>
  (name || '')
    .trim()
    .split(/\s+/)
    .filter((w) => /^\p{L}/u.test(w))
    .slice(0, 2)
    .map((w) => w[0])
    .join('');

// The account-release money of a month: the payments recorded in the app (the same count as
// "נכנס החודש" and the money screen). The exempt business receipts in morning are the same money
// and are often issued late or not at all, so they are not used for the total.
function appPaidIn(m) {
  return visible()
    .filter(isWon)
    .flatMap((c) => c.payments || [])
    .filter((p) => p.day && monthKey(p.day) === m)
    .reduce((s, p) => s + (+p.amount || 0), 0);
}
// Both businesses of a month: marketing from morning (before VAT), releases from the app.
function allIncome(m) {
  const hm = monthIncome(income.docs, m).hm;
  const rel = appPaidIn(m);
  return { hm, rel, total: hm + rel };
}


// ---------- Who owes him money (tabs "שיווק" and "כסף") ----------
// The debtors he wrote down (in the app, or added for him from the computer): anyone, a client or a
// friend, with only a name and a sum. In "שיווק" they come with the marketing invoices still open in
// morning (the same sums as "פתוח לתשלום"); in "כסף" alone, with one line that leads to those
// invoices. A payment written here is only a note on the debt: the income figures come from morning.
function debtsSec() {
  const mine = openDebts();
  const inv = hasData() ? openInvoicesByClient(income.docs, income.sync) : [];
  const mineRow = (d) => {
    const bits = [d.what, d.since ? 'מ־' + fmtDay(d.since) : '', paidOf(d) > 0 ? 'שילם ' + money(paidOf(d)) + ' מתוך ' + money(d.amount) : '']
      .filter(Boolean)
      .join(', ');
    return `<div class="row" role="button" tabindex="0" data-act="debt" data-id="${esc(d.id)}">
      <span class="av" aria-hidden="true">${esc(initials(d.name)) || icon('people', 'xs')}</span>
      <div class="main"><div class="t">${esc(d.name)}</div><div class="m">${esc(bits)}</div></div>
      <div class="end"><div class="big">${money(leftOf(d))}</div></div></div>`;
  };
  const invRow = (c) => {
    const bits = (c.n === 1 ? 'חשבונית פתוחה במורנינג' : c.n + ' חשבוניות פתוחות במורנינג') + (c.oldest ? ' מ־' + fmtDay(c.oldest) : '');
    return `<div class="row" role="button" tabindex="0" data-act="bizclient" data-key="${esc(c.key)}">
      <span class="av" aria-hidden="true">${esc(initials(c.name)) || icon('people', 'xs')}</span>
      <div class="main"><div class="t">${esc(c.name)}</div><div class="m">${esc(bits)}${c.unsure ? ' · <span class="late-tx">ייתכן ששולמה: לא נבדקה בעדכון האחרון</span>' : ''}</div></div>
      <div class="end"><div class="big">${money(c.open)}</div><span class="tag amber">חשבונית</span></div></div>`;
  };
  const rows = [...mine.map(mineRow), ...inv.map(invRow)];
  return `<section class="sec">
    <div class="sec-h"><span class="ico amber">${icon('coin', 'xs')}</span><h2>חשבוניות פתוחות וחובות</h2><span class="n">${rows.length || ''}</span><span class="grow"></span><button class="link" data-act="newDebt">+ חייב חדש</button></div>
    <div class="list">${rows.length ? rows.join('') : '<div class="empty">אין חשבוניות פתוחות או חובות. מישהו חייב לך כסף? לחץ "חייב חדש": מספיק שם וסכום.</div>'}</div>
    ${inv.length ? '<p class="note">חשבונית יורדת מכאן כשהיא נסגרת בחשבונית ירוקה.</p>' : ''}</section>`;
}

export function bizView(v, f = 'month') {
  const cur = monthKey(today());
  const m = bizMonthOf(v);
  const head = header('לקוחות שיווק', 'מי חויב בחשבונית ירוקה, וכמה, ' + monthFull(m));
  if (!hasData()) {
    const msg = income.error
      ? 'ההכנסות לא נטענו (' + esc(income.error) + '). הסנכרון הבא ינסה שוב.'
      : income.notReady || !configured() || income.loaded
        ? 'חשבונית ירוקה עוד לא מחוברת. מחברים פעם אחת, והנתונים מתעדכנים לבד.'
        : 'טוען את ההכנסות…';
    return head + `<section class="sec"><div class="empty"><b>עוד אין כאן נתונים</b>${msg}</div>${incomeBar()}</section>`;
  }
  const docs = income.docs;
  const s = allIncome(m);
  const pm = prevMonth(m);
  const p = allIncome(pm);
  const inLabel = m === cur ? 'החודש' : 'ב' + monthName(m);
  const all = marketingClients(docs, m);
  const paidList = all.filter((c) => c.month !== 0);
  const oweList = all.filter((c) => c.open > 0);
  const openSum = oweList.reduce((a, c) => a + c.open, 0);
  const pick = f === 'all' ? all : f === 'owe' ? oweList : paidList;
  // Against the month before. A month still running is only partly billed, so it says by how much, not good or bad.
  const was = (n, before) => {
    const pct = before > 0 ? Math.round(((n - before) / before) * 100) : null;
    return `<div class="d">${pct === null ? '' : `<span class="dlt ${pct > 0 ? 'up' : pct < 0 ? 'down' : ''}" dir="ltr">${pct > 0 ? '+' : ''}${pct}%</span> `}ב${monthName(pm)}: ${money(before)}</div>`;
  };
  const regular = all.filter((c) => c.active >= 3 && (c.month || c.prev));
  const cell = (k, v, d, hot) => `<div class="cell"><div class="k">${k}</div><div class="v ${hot ? 'late-tx' : ''}">${v}</div>${d}</div>`;
  const band = `<div class="band b4">${cell('חויבו ' + inLabel, money(s.hm), was(s.hm, p.hm))}${cell('לקוחות שחויבו', paidList.length, `<div class="d">ב${monthName(pm)}: ${all.filter((c) => c.prev !== 0).length}</div>`)}${cell('לקוחות קבועים', regular.length, '<div class="d">חויבו 3 חודשים ויותר בשנה</div>')}${cell('חשבוניות פתוחות', money(openSum), `<div class="d">${oweList.length ? plural(oweList.length, 'לקוח אחד', 'לקוחות') + ', כולל מע״מ' : 'הכול שולם'}</div>`, openSum)}</div>`;
  const empty = { month: 'אף לקוח שיווק לא חויב ' + inLabel, all: 'אין לקוחות שיווק בשנה האחרונה', owe: 'אין חשבוניות פתוחות' }[f] || '';
  const listSec = `<section class="sec">${secHead('לקוחות השיווק')}
    ${tally('bizf', [['month', 'חויבו ' + inLabel, paidList.length], ['all', 'כל הלקוחות', all.length], ['owe', 'חשבונית פתוחה', oweList.length, oweList.length > 0]], f).replace('class="tally"', 'class="tally t3"')}
    <div class="list mt">${pick.length ? bizTable(pick, m, pm, inLabel) : `<div class="empty">${empty}</div>`}</div></section>`;
  return `${head}<div class="toolbar">${bizPicker(m, cur)}${incomeBar()}</div>
    ${band}
    ${listSec}
    <p class="note">כאן רואים מה חויב, לפני מע״מ ולפי תאריך החשבונית, גם אם עוד לא שולם. כמה כסף נכנס בפועל רואים ב"הכנסות".</p>`;
}

// When the numbers were taken, and the button that takes them now.
function incomeBar() {
  return `<div class="incbar"><span class="small">${freshText()}${income.fetchError ? `<br><span class="late-tx">${esc(income.fetchError)}</span>` : ''}</span><button class="btn primary" data-act="takeIncome">${icon('refresh', 'sm')}עדכון מחשבונית ירוקה</button></div>`;
}


// The clients as a table on a computer, as rows on a phone.
function bizTable(list, m, pm, inLabel) {
  return `<div class="bt"><div class="bth"><span>לקוח</span><span>${inLabel === 'החודש' ? 'החודש' : monthName(m)}</span><span>${monthName(pm)}</span><span>ממוצע לחודש</span><span>12 חודשים</span><span>חשבונית אחרונה</span><span>פתוח</span></div>${list
    .map(
      (c) => `<div class="btr" role="button" tabindex="0" data-act="bizclient" data-key="${esc(c.key)}">
      <span class="nm"><span class="av" aria-hidden="true">${esc(initials(c.name)) || icon('people', 'xs')}</span><b>${esc(c.name)}</b></span>
      <span data-l="${inLabel}"><b>${c.month ? money(c.month) : '<i class="faint">לא חויב</i>'}</b></span>
      <span data-l="${monthName(pm)}">${c.prev ? money(c.prev) : '<i class="faint">0</i>'}</span>
      <span class="wide">${c.active ? money(c.avg) : ''}</span><span class="wide">${money(c.year)}</span><span class="wide">${c.last ? esc(fmtDay(c.last)) : ''}</span>
      <span class="op">${c.open > 0 ? `<span class="tag amber">${money(c.open)}</span>` : ''}</span></div>`
    )
    .join('')}</div>`;
}

// Connecting morning, once. The key goes straight to his server, sealed there, and never comes back.
export const incomeKeySheet = () => `<div class="grab"></div>
    <div class="sheet-h"><h3>חיבור חשבונית ירוקה</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <p class="hint">עושים את זה פעם אחת. אחר כך הכפתור מביא את הנתונים בלחיצה, והם גם מתעדכנים לבד כל כמה שעות.</p>
    <ol class="howto"><li>נכנסים לחשבונית ירוקה, לעסק <b>האשטאג מדיה</b>.</li><li>אזור אישי, כלים למפתחים, מפתחות API, הוספת מפתח.</li><li>מעתיקים לכאן את המזהה ואת הסוד.</li></ol>
    <a class="btn" href="https://app.greeninvoice.co.il/" target="_blank" rel="noopener noreferrer">פתיחת חשבונית ירוקה</a>
    <div class="field"><label for="ik_id">מזהה המפתח (ID)</label><input id="ik_id" class="input" dir="ltr" autocomplete="off" spellcheck="false"></div>
    <div class="field"><label for="ik_secret">הסוד (Secret)</label><input id="ik_secret" class="input" type="password" dir="ltr" autocomplete="new-password"></div>
    <p class="gate-msg late-tx" id="ikMsg" role="alert"></p>
    <button class="btn primary" style="width:100%;margin-top:14px" data-act="saveIncomeKey">חיבור ועדכון</button>
    <p class="hint">המערכת רק קוראת חשבוניות. היא לא מוציאה, לא משנה ולא מוחקת שום דבר בחשבונית ירוקה. המפתח נשמר מוצפן בשרת שלך.</p>`;

// Lin's way in. The password is made on this screen, shown once, and kept nowhere here.
export function linLoginSheet(made) {
  const url = new URL('lin.html', location.href).href.split('?')[0];
  const head = `<div class="grab"></div><div class="sheet-h"><h3>הכניסה של לין</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>`;
  if (!made)
    return `${head}<p class="hint">שם המשתמש של לין הוא המייל שלה. הלחיצה יוצרת לה סיסמה חדשה, והסיסמה הקודמת מפסיקה לעבוד.</p>
    <button class="btn primary" style="width:100%;margin-top:14px" data-act="makeLinPassword">יצירת סיסמה ללין</button>`;
  const text = `היי לין, זו הכניסה שלך למערכת:\n${url}\nשם משתמש: ${made.mail}\nסיסמה: ${made.pw}\nאחרי הסיסמה יגיע קוד למייל שלך. כדאי להחליף סיסמה אחרי הכניסה הראשונה.`;
  return `${head}<dl class="kv" style="margin-top:6px"><dt>כתובת</dt><dd dir="ltr">${esc(url)}</dd><dt>שם משתמש</dt><dd dir="ltr">${esc(made.mail)}</dd><dt>סיסמה</dt><dd dir="ltr"><b>${esc(made.pw)}</b></dd></dl>
    <div class="actions" style="margin-top:14px"><a class="btn primary" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer">${icon('wa', 'sm')}שליחה בוואטסאפ</a><button class="btn" data-act="copy" data-v="${esc(text)}">העתקה</button></div>
    <p class="hint">הסיסמה מוצגת רק עכשיו. אם היא הלכה לאיבוד, יוצרים חדשה מאותו מקום.</p>`;
}

// One marketing client: their invoices, newest first.
export function bizClientSheet(key) {
  const docs = clientDocs(income.docs, key);
  if (!docs.length) return null;
  const c = marketingClients(income.docs, monthKey(today())).find((x) => x.key === key);
  const name = (c && c.name) || docs[0].client || 'לקוח';
  const rows = docs
    .map((d) => {
      const open = isOpenDoc(d) ? `<span class="tag amber">פתוח ${money(d.opened)}</span>` : '';
      return `<div class="row"><div class="main"><div class="t">${esc(DOC_NAMES[d.type] || 'מסמך')} ${esc(d.number || '')}</div><div class="m">${esc(fmtDay(d.date, true))}</div></div>
        <div class="end"><div class="big ${amountOf(d) < 0 ? 'late-tx' : ''}">${money(amountOf(d))}</div>${open}</div></div>`;
    })
    .join('');
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>${esc(name)}</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <dl class="kv" style="margin-top:6px">
      <dt>ב־12 החודשים האחרונים</dt><dd>${money(c ? c.year : 0)}</dd>
      <dt>חודשים שחויב</dt><dd>${c ? c.active : 0}${c && c.active ? ', ממוצע ' + money(c.avg) + ' לחודש' : ''}</dd>
      <dt>פתוח לתשלום</dt><dd>${c && c.open > 0 ? `<span class="late-tx">${money(c.open)}</span> (כולל מע״מ)` : 'אין'}</dd>
    </dl>
    <p class="note">הסכומים לפני מע״מ, כפי שהם במורנינג. מכאן רק רואים, ושום דבר לא משתנה במורנינג.</p>
    <div class="sec list" style="margin-top:10px">${rows}</div>`;
}

// One debtor: what is left, a payment, the details. A new debtor gets only the details.
export function debtSheet(d) {
  const x = d.id ? debtById(d.id) : null;
  if (d.id && (!x || x.deleted)) return null;
  const need = !String(d.name || '').trim() ? 'name' : !(+d.amount > 0) ? 'sum' : '';
  const left = x ? leftOf(x) : 0;
  const pay = +d.pay || 0;
  const payNeed = !(pay > 0) ? 'pay' : pay > left ? 'payOver' : '';
  const summary = x
    ? `<dl class="kv" style="margin-top:6px"><dt>החוב</dt><dd>${money(x.amount)}</dd><dt>שילם</dt><dd>${money(paidOf(x))}</dd><dt>נשאר</dt><dd><b class="${left > 0 ? 'late-tx' : ''}">${left > 0 ? money(left) : 'שולם הכל'}</b></dd>${
        x.phone ? `<dt>טלפון</dt><dd><a href="${telHref(x.phone)}" dir="ltr">${esc(fmtPhone(x.phone))}</a></dd>` : ''
      }</dl>`
    : '';
  const payBlock =
    x && left > 0
      ? `<section class="sec">${secHead('שילם עכשיו', ['coin', 'green'])}
      <div class="field"><label for="d_pay">כמה שילם</label>${chipsKV('pay', [[String(left), 'הכל: ' + money(left)]], String(d.pay ?? ''))}
        <input id="d_pay" class="input" style="margin-top:8px" type="number" inputmode="numeric" data-draft="pay" value="${esc(d.pay ?? '')}" placeholder="או סכום אחר"></div>
      <div class="field"><label for="d_payday">מתי שילם</label><input id="d_payday" class="input" type="date" data-draft="payDay" value="${esc(d.payDay || today())}"></div>
      <div data-live="pay">${saveBtn('payDebt', x.id, payNeed, 'רישום התשלום')}</div></section>`
      : '';
  const history = x && (x.payments || []).length
    ? `<section class="sec">${secHead('תשלומים שנרשמו', ['calendar', 'blue'])}<div class="list">${x.payments
        .slice()
        .sort((a, b) => (b.day || '').localeCompare(a.day || ''))
        .map((p) => `<div class="row"><div class="main"><div class="t">${money(p.amount)}</div><div class="m">${esc(fmtDay(p.day, true))}</div></div></div>`)
        .join('')}</div></section>`
    : '';
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>${x ? esc(x.name) : 'חייב חדש'}</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    ${x && x.what ? `<div class="sub" style="color:var(--muted)">${esc(x.what)}</div>` : ''}
    ${summary}${payBlock}${history}
    ${x ? `<section class="sec">${secHead('פרטים', ['edit', 'blue'])}` : ''}
    <div class="field"><label for="d_name">מי חייב לך</label><input id="d_name" class="input" data-draft="name" value="${esc(d.name || '')}" autocomplete="off"></div>
    <div class="field"><label for="d_amount">כמה הוא חייב ₪</label><input id="d_amount" class="input big" type="number" inputmode="numeric" data-draft="amount" value="${esc(d.amount ?? '')}"></div>
    <div class="field"><label for="d_what">על מה (לא חובה)</label><input id="d_what" class="input" data-draft="what" value="${esc(d.what || '')}" placeholder="למשל: הלוואה, או ניהול קמפיינים נובמבר" autocomplete="off"></div>
    <div class="field"><label for="d_since">מאיזה תאריך הוא חייב</label><input id="d_since" class="input" type="date" data-draft="since" value="${esc(d.since || today())}"></div>
    <div class="field"><label for="d_phone">טלפון (לא חובה)</label><input id="d_phone" class="input" type="tel" inputmode="tel" data-draft="phone" value="${esc(d.phone || '')}" autocomplete="off"></div>
    <div class="field"><label for="d_note">הערה (לא חובה)</label><textarea id="d_note" class="input" data-draft="note">${esc(d.note || '')}</textarea></div>
    ${x ? `<button class="btn ghost danger" data-act="delDebt" data-id="${esc(x.id)}" style="margin-top:6px">מחיקה מרשימת החייבים</button></section>` : ''}
    <div class="sticky-save" data-live="save">${saveBtn('saveDebt', x ? x.id : '', need, x ? 'שמירת הפרטים' : 'שמירה')}</div>`;
}

// ---------- Header ----------

export function header(title, sub) {
  const st = !configured() ? 'off' : cloud.status;
  const stTitle = { off: 'לא מחובר לענן', ok: 'מסונכרן', err: 'הסנכרון נכשל', login: 'צריך להתחבר' }[st] || '';
  return `<header class="top">
    <div class="grow"><h1>${title}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}</div>
    <button class="iconbtn sync ${st}" data-act="settings" aria-label="הגדרות, ${stTitle}" title="${stTitle}">${icon('gear')}</button>
  </header>`;
}

// The search on every screen. A screen that has its own keeps it; on the others a search replaces
// the screen with the results until the box is cleared.
export function withSearch(html, q) {
  if (html.includes('data-input="q"')) return html;
  const at = html.indexOf('</header>') + 9;
  return html.slice(0, at) + searchBox(q) + (q ? searchResults(q) : html.slice(at));
}

// ---------- Case card ----------

function responded(c) {
  const t = since(c.entered_at, new Date(c.first_contact_at).getTime());
  return t === 'עכשיו' ? 'יצרת קשר מיד' : 'יצרת קשר אחרי ' + t;
}

// The money of one client: deal, paid, left to collect, and when. Always at the top of the card.
function moneyBox(c) {
  const price = +c.amount || 0;
  const p = paid(c);
  const o = owed(c);
  if (!(price > 0)) {
    return `<div class="mbox none">
      <div class="mb-say"><b>עוד לא נרשם מחיר לעסקה</b><span>${p ? 'שולם עד עכשיו ' + money(p) + '. ' : ''}כמה עלתה העסקה וכמה הוא כבר שילם?</span></div>
      <div class="actions"><button class="btn primary" data-act="pay" data-id="${c.id}">${icon('coin', 'sm')}רישום מחיר ותשלום</button></div>
    </div>`;
  }
  const pct = Math.min(100, Math.round((p / price) * 100));
  const due = isDue(c);
  let when = '';
  if (o > 0) {
    if (due) when = `<span class="late-tx">${owedDays(c) > 0 ? 'היה צריך לגבות לפני ' + plural(owedDays(c), 'יום', 'ימים') : 'לגבות היום'}</span>`;
    else if (c.collect_on) when = `לגבות ב${esc(fmtDay(c.collect_on, true))} (${relDay(c.collect_on)})`;
    else if (c.release) when = `לגבות בשחרור (צפוי ${fmtDay(c.release)})`;
    else when = '<span class="warm-tx">לגבות בשחרור, אבל אין צפי שחרור, אז לא תקבל תזכורת. קבע יום לגבייה או חשב צפי שחרור.</span>';
  } else when = '<span class="ok-tx">שולם במלואו</span>';
  const over = p > price ? `<p class="mb-when warm-tx">שולם ${money(p - price)} יותר מהמחיר. בדוק את המחיר או את התשלומים.</p>` : '';
  return `<div class="mbox ${o > 0 ? (due ? 'due' : '') : 'paid'}">
    <div class="mb3">
      <div><span>סכום העסקה</span><b>${money(price)}</b></div>
      <div><span>שולם בפועל</span><b>${money(p)}</b></div>
      <div class="rest"><span>יתרה לתשלום</span><b>${money(o)}</b></div>
    </div>
    <div class="paybar" role="img" aria-label="שולם ${pct} אחוז מהעסקה"><i style="width:${pct}%"></i></div>
    <p class="mb-when">${when}</p>${over}
    ${o > 0 ? `<div class="actions"><button class="btn primary" data-act="pay" data-id="${c.id}">${icon('coin', 'sm')}קיבלתי תשלום</button>${c.phone ? `<button class="btn" data-act="wa" data-id="${c.id}">${icon('wa', 'sm')}תזכורת תשלום</button>` : ''}</div>` : ''}
    <div class="mb-foot"><button class="link" data-act="price" data-id="${c.id}">שינוי מחיר</button>${o > 0 ? `<button class="link" data-act="pay" data-id="${c.id}" data-when="1">שינוי מועד הגבייה</button>` : ''}</div>
  </div>`;
}

const filledWhere = (c) => ((c.forms || []).length ? 'מה שמילא נמצא למטה, תחת "השאלון".' : 'מה שמילא כתוב בהערות למטה.');

export function caseSheet(c) {
  let hero = '';
  if (c.stage === 'new') {
    hero = `<div class="hero-line">נכנס <b>${ago(c.entered_at)}</b>, ועוד לא יצרת קשר.</div>`;
  } else if (isOpen(c)) {
    hero = `<div class="hero-line">נכנס <b>${ago(c.entered_at)}</b>${c.first_contact_at ? ', ' + responded(c) : ''}.</div>`;
    if (c.stage === 'quoted' && +c.amount > 0)
      hero += `<div class="hero-line">הצעת מחיר <b>${money(c.amount)}</b>${c.product ? ' על ' + esc(c.product.name) : ''}${c.quoted_at ? ', נשלחה ' + ago(c.quoted_at) : ''}. <button class="link" data-act="quote" data-id="${c.id}">שינוי</button></div>`;
  } else if (isWon(c)) {
    const t = track(c);
    const parts = [];
    if (c.closed_at) {
      const n = Math.max(0, daysBetween(dayOf(c.closed_at), today()));
      parts.push(n === 0 ? 'הפך ללקוח <b>היום</b>' : n === 1 ? 'הפך ללקוח <b>אתמול</b>' : `לקוח כבר <b>${n} ימים</b>`);
    }
    if (t && !t.done) parts.push(t.late ? `<span class="late-tx">השחרור באיחור של ${plural(-t.left, 'יום', 'ימים')}</span>` : t.left === 0 ? 'משתחרר היום' : `נשארו <b>${plural(t.left, 'יום', 'ימים')}</b> לשחרור`);
    hero = (parts.length ? `<div class="hero-line">${parts.join(', ')}.</div>` : '') + moneyBox(c);
  } else if (c.stage === 'lost') {
    hero = `<div class="hero-line">לא נסגר${c.lost_reason ? ': ' + esc(c.lost_reason) : ''}.</div>`;
  }

  const contact = c.phone
    ? `<div class="actions"><button class="btn wa" data-act="wa" data-id="${c.id}">${icon('wa', 'sm')}וואטסאפ</button><button class="btn" data-act="call" data-id="${c.id}">${icon('phone', 'sm')}חיוג</button></div>`
    : '';

  let flow = '';
  if (isOpen(c) || c.stage === 'lost') {
    // The steps in his order: inquiry, conversation, quote, details form. Paying makes a client.
    const at = inForms(c) ? 'form' : c.stage;
    const st = ['new', 'talking', 'quoted', 'form']
      .map((s) => `<button class="${at === s ? 'on' : ''}" data-act="stage" data-id="${c.id}" data-v="${s}">${s === 'form' ? FORM_LABEL : STAGES[s]}</button>`)
      .join('');
    flow = `<div class="card"><h4>איפה הפנייה עומדת</h4><div class="stagebar" style="grid-template-columns:repeat(4,1fr);margin-top:0">${st}</div>
      <div class="actions"><button class="btn primary" data-act="win" data-id="${c.id}">${icon('check', 'sm')}שילם: העברה ללקוחות</button><button class="btn" data-act="lose" data-id="${c.id}">לא נסגר</button></div></div>`;
    if (isOpen(c) && c.stage !== 'new') {
      const fu = [['1h', 'בעוד שעה'], ['eve', 'הערב'], ['tmr', 'מחר בבוקר'], ['3d', 'בעוד 3 ימים']]
        .map(([k, l]) => `<button class="chip" data-act="followup" data-id="${c.id}" data-v="${k}">${l}</button>`)
        .join('');
      flow += `<div class="card"><h4>להזכיר לי לחזור אליו${c.followup_at ? ` (כרגע: ${esc(fmtMoment(c.followup_at))})` : ''}</h4><div class="chips">${fu}${c.followup_at ? `<button class="chip" data-act="followup" data-id="${c.id}" data-v="none">בלי תזכורת</button>` : ''}</div></div>`;
    }
  } else if (isWon(c)) {
    const tr = trackHtml(c);
    flow = `<div class="card"><h4>שחרור החשבון</h4>${
      tr ||
      (c.blocked_on
        ? `<p class="hint" style="margin:0">נחסם ב־${fmtDay(c.blocked_on)}, ואין צפי שחרור.</p><div class="actions"><button class="btn primary" data-act="calcRelease" data-id="${c.id}">לחשב צפי שחרור (${plural(+state.cfg.blockDays, 'יום', 'ימים')} מהחסימה)</button></div>`
        : `<p class="hint" style="margin:0">אין יום חסימה ואין צפי שחרור. <button class="link" data-act="edit" data-id="${c.id}">להוסיף את יום החסימה</button></p>`)
    }${
      !c.released_on
        ? `<div class="actions"><button class="btn" data-act="released" data-id="${c.id}">${icon('check', 'sm')}החשבון שוחרר</button><button class="btn" data-act="closeCase" data-id="${c.id}">${icon('folderCheck', 'sm')}סגירת התיק</button></div><p class="hint" style="margin:8px 0 0">"סגירת התיק" מתאים גם למי שטופל בלי שחרור או לא דרך לין.</p>`
        : `<div class="actions"><button class="btn ghost" data-act="reopenCase" data-id="${c.id}">החזרה לטיפול</button></div>`
    }</div>`;
  }

  const kv = [
    ['טלפון', c.phone ? `<a href="tel:${esc(c.phone)}" dir="ltr">${esc(fmtPhone(c.phone))}</a>` : ''],
    ['מייל', c.email ? `<a href="mailto:${esc(c.email)}" dir="ltr">${esc(c.email)}</a>` : ''],
    ['בעיה', esc(c.problem)],
    ['מוצר', c.product ? esc(c.product.name) + (c.product.vat ? (c.vat === true ? ' · עם מע״מ' : c.vat === false ? ' · בלי מע״מ' : '') : '') + planWords(c) : ''],
    ['מקור', esc(c.source)],
    ['פנה דרך', esc(c.channel)],
    [c.stage === 'quoted' ? 'הצעת מחיר' : 'מחיר', !isWon(c) && c.amount ? money(c.amount) : ''],
    ['נחסם', c.blocked_on ? fmtDay(c.blocked_on) : ''],
    ['צפי שחרור', c.release ? fmtDay(c.release) + (c.released_on ? '' : ' (' + relDay(c.release) + ')') : ''],
    [c.case_closed ? 'התיק נסגר' : 'שוחרר', c.released_on ? fmtDay(c.released_on) : ''],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`)
    .join('');

  const pays = (c.payments || []).length
    ? `<div class="card"><h4>תשלומים</h4><dl class="kv">${c.payments
        .map((x) => `<dt>${fmtDay(x.day)}</dt><dd>${money(x.amount)}${x.note ? ' · ' + esc(x.note) : ''} <button class="link small" data-act="unpay" data-id="${c.id}" data-p="${x.id}" style="color:var(--faint)">מחיקה</button></dd>`)
        .join('')}</dl></div>`
    : '';

  // A form that came in by itself and he has not looked at yet. What it said is in the notes.
  const formNote = inForms(c)
    ? `<div class="card"><h4>מילא טופס ${ago(c.form_at)}, מחכה לתשלום</h4><p class="hint" style="margin:0">${filledWhere(c)} כשהוא משלם, לוחצים למטה "שילם: העברה ללקוחות" ורושמים כמה שילם ואיך.</p></div>`
    : c.form_pending_at
    ? `<div class="card"><h4>מילא טופס ${ago(c.form_pending_at)}</h4><p class="hint" style="margin:0">${filledWhere(c)}</p><div class="actions"><button class="btn primary" data-act="formSeen" data-id="${c.id}">${icon('check', 'sm')}ראיתי</button></div></div>`
    : '';

  const log = (c.log || []).slice(0, 30).map((l) => `<li><span class="x">${esc(l.text)}</span><span class="w">${esc(fmtMoment(l.at))}</span></li>`).join('');
  const undo = isWon(c) && !(c.payments || []).length ? `<button class="btn ghost" data-act="unwin" data-id="${c.id}">החזרה לפניות</button>` : '';

  return `<div class="grab"></div>
    <div class="sheet-h">${avatar(c)}<h3>${who(c)}</h3><button class="iconbtn" data-act="edit" data-id="${c.id}" aria-label="עריכת פרטים">${icon('edit')}</button><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div><span class="tag ${isWon(c) ? 'green' : c.stage === 'lost' ? '' : 'blue'}">${isWon(c) ? 'לקוח' : 'פנייה: ' + (inForms(c) ? FORM_LABEL : STAGES[c.stage])}</span> ${caseNo(c) ? `<span class="tag">פנייה מס׳ ${caseNo(c)}</span> ` : ''}${c.stage === 'new' ? timerChip(c) : ''}</div>
    <div class="casecols"><div>${formNote}${hero}${contact}${flow}${updatesCard(c)}
    ${kv ? `<div class="card"><h4>פרטים</h4><dl class="kv">${kv}</dl>${!c.problem || !c.source ? `<button class="btn ghost" style="margin-top:10px;width:100%" data-act="edit" data-id="${c.id}">להשלים פרטים חסרים</button>` : ''}</div>` : `<div class="card"><button class="btn" style="width:100%" data-act="edit" data-id="${c.id}">להוסיף פרטים</button></div>`}
    ${pays}
    <div class="card"><h4>הערות</h4><textarea class="input" data-note="${c.id}" placeholder="מה סיכמתם, מה חסר, כל דבר שחשוב לזכור">${esc(c.notes)}</textarea></div>
    ${personCard(c)}<div class="card"><h4>מה קרה עד עכשיו</h4><ul class="timeline">${log}</ul></div></div>
    <div>${formsCard(c)}${docsCard(c)}${acctCard(c)}${isWon(c) ? linCard(c) : ''}</div></div>
    <div class="actions">${undo}<button class="btn danger ghost" data-act="delete" data-id="${c.id}">מחיקת ${isWon(c) ? 'הלקוח' : 'הפנייה'}</button></div>`;
}

// The questionnaires he filled on the site, with every answer. The ID number and the files are not
// copied here: they stay on the site, encrypted, and open there.
function formsCard(c) {
  // Connected to the site: the whole questionnaire, with the ID number and the files.
  const own = office.loaded ? entriesOf(c) : [];
  if (own.length) return own.map((e) => `<div class="card"><h4>השאלון: ${esc(formLabel(e.slug))}</h4><p class="hint" style="margin:0">מולא ${esc(fmtMoment(e.at))}</p>${entryHtml(e.id)}</div>`).join('');
  return (c.forms || [])
    .map((f, i) => {
      let sec = '';
      const rows = f.answers
        .map(([s, q, a]) => {
          const h = s !== sec ? `<h5>${esc((sec = s))}</h5>` : '';
          const v = !a ? '<span class="faint">לא מולא</span>' : isUrl(a) ? `<a href="${esc(a)}" target="_blank" rel="noopener noreferrer" dir="ltr">${esc(a)}</a>` : `<bdi>${esc(a)}</bdi>`;
          return `${h}<div class="qa"><span>${esc(q)}</span><b>${v}</b></div>`;
        })
        .join('');
      return `<div class="card"><h4>השאלון: ${esc(formLabel(f.slug))}</h4><p class="hint" style="margin:0">מולא ${esc(fmtMoment(f.at))}${f.files ? ', ' + plural(f.files, 'קובץ אחד מצורף', 'קבצים מצורפים') : ''}. הקבצים ותעודת הזהות ייטענו בסנכרון הבא.</p>
        <details class="qform"${i ? '' : ' open'}><summary>התשובות</summary>${rows}</details></div>`;
    })
    .join('');
}

// ---------- One person, every inquiry (תיק לקוח) ----------

const timesWord = (n) => (n === 1 ? 'פעם אחת' : n + ' פעמים');

// On an inquiry's card: how many inquiries this person made, and the way into the client file.
function personCard(c) {
  if (!c.phone && !c.email) return '';
  const group = personOf(c, visible());
  const won = group.filter(isWon).length;
  const paidAll = group.reduce((s, x) => s + paid(x), 0);
  const line =
    group.length === 1
      ? 'זו הפנייה הראשונה שלו.'
      : `${group.length} פניות.${won ? ' לקוח ' + timesWord(won) + (paidAll ? ', שילם עד היום ' + money(paidAll) : '') + '.' : ''}`;
  return `<div class="card"><h4>תיק הלקוח</h4><p class="hint" style="margin:0">${line}</p>
    <div class="actions"><button class="btn" data-act="person" data-id="${c.id}">לפתוח את תיק הלקוח</button></div></div>`;
}

// One client in a list: the client file as one row, whatever the number of inquiries.
function folderRow(g) {
  const newest = g[0];
  const named = g.find((x) => x.name) || newest;
  const lead = g.find(isRunning) || newest;
  const owedAll = g.reduce((s, x) => s + owed(x), 0);
  const paidAll = g.reduce((s, x) => s + paid(x), 0);
  const due = g.some((x) => owed(x) > 0 && isDue(x));
  const right =
    owedAll > 0
      ? `<div class="big ${due ? 'late-tx' : ''}">${money(owedAll)}</div><div class="small">נשאר לגבות</div>`
      : paidAll > 0
      ? `<div class="small">שילם ${money(paidAll)}</div>`
      : '';
  const name = who(named);
  const many = g.length > 1 ? `<span class="tag">${g.length} פניות</span>` : '';
  return `<div class="row ${due ? 'late' : ''}" role="button" tabindex="0" data-act="person" data-id="${newest.id}">
    ${avatar(named)}<div class="main">${many ? `<div class="t many"><span class="nm">${name}</span>${many}</div>` : `<div class="t">${name}</div>`}<div class="m">${meta(lead.problem, caseState(lead))}</div></div>
    <div class="end">${right}</div></div>`;
}

// One inquiry inside the client file, with all its material: where it stands, its money, the
// documents, the account details, the payments and the notes. Each stays under its own inquiry,
// because every inquiry can be a different account. Adding and changing is done in the inquiry.
function folderItem(c) {
  const docs = docsOf(c);
  const acct = acctKv(fileOf(c) || {});
  let money1 = '';
  if (isWon(c)) {
    const price = +c.amount || 0;
    const o = owed(c);
    money1 = price > 0 ? `מחיר ${money(price)}, ${o > 0 ? `<span class="${isDue(c) ? 'late-tx' : ''}">נשאר ${money(o)}</span>` : 'שולם הכול'}` : '<span class="warm-tx">חסר מחיר</span>';
  } else if (c.stage === 'quoted' && +c.amount > 0) money1 = 'הצעת מחיר ' + money(c.amount);
  const docList = docs
    .map(
      (d) => `<li><span class="x"><b>${esc(DOC_KINDS[d.kind] || 'מסמך')}</b>${d.kind === 'private' ? ' <span class="faint">(לין לא רואה)</span>' : ''}${d.name ? ' · ' + esc(d.name) : ''}</span><span class="w">${esc(fmtMoment(d.created_at))}</span>
        <button class="btn small-btn" data-act="openDoc" data-path="${esc(d.path)}">פתיחה</button></li>`
    )
    .join('');
  const pays = (c.payments || []).map((x) => `<dt>${fmtDay(x.day)}</dt><dd>${money(x.amount)}${x.note ? ' · ' + esc(x.note) : ''}</dd>`).join('');
  const part = (title, html) => (html ? `<div class="fsub">${title}</div>${html}` : '');
  return `<div class="card folder-item">
    <h4>${caseNo(c) ? 'פנייה מס׳ ' + caseNo(c) : 'פנייה'} <span class="faint">· ${esc(fmtDay(dayOf(c.entered_at)))}</span></h4>
    <p class="hint" style="margin:0">${meta(c.problem || 'בלי סוג בעיה', caseState(c))}</p>
    ${money1 ? `<p class="hint" style="margin:4px 0 0">${money1}</p>` : ''}
    ${part('מסמכים', docList ? `<ul class="docs">${docList}</ul>` : '')}
    ${part('פרטי החשבון', acct ? `<dl class="kv">${acct}</dl>` : '')}
    ${part('תשלומים', pays ? `<dl class="kv">${pays}</dl>` : '')}
    ${part('הערות', c.notes ? `<p class="note-text">${esc(c.notes)}</p>` : '')}
    <div class="actions"><button class="btn ghost" data-act="open" data-id="${c.id}">לפתוח את הפנייה</button></div>
  </div>`;
}

// The client file: the person, the totals, and every inquiry they ever made with all its
// material, newest first.
export function personSheet(c) {
  const group = personOf(c, visible());
  const named = group.find((x) => x.name) || c;
  const withPhone = group.find((x) => x.phone);
  const email = (group.find((x) => x.email) || {}).email || '';
  const first = group[group.length - 1];
  const won = group.filter(isWon).length;
  const paidAll = group.reduce((s, x) => s + paid(x), 0);
  const owedAll = group.reduce((s, x) => s + owed(x), 0);
  const contact = withPhone
    ? `<div class="actions"><button class="btn wa" data-act="wa" data-id="${withPhone.id}">${icon('wa', 'sm')}וואטסאפ</button><button class="btn" data-act="call" data-id="${withPhone.id}">${icon('phone', 'sm')}חיוג</button></div>`
    : '';
  const kv = [
    ['טלפון', withPhone ? `<a href="tel:${esc(withPhone.phone)}" dir="ltr">${esc(fmtPhone(withPhone.phone))}</a>` : ''],
    ['מייל', email ? `<a href="mailto:${esc(email)}" dir="ltr">${esc(email)}</a>` : ''],
    ['פנה לראשונה', first.entered_at ? fmtDay(dayOf(first.entered_at)) : ''],
    ['פניות', group.length + (won ? ', לקוח ' + timesWord(won) : '')],
    ['שילם עד היום', paidAll ? money(paidAll) : ''],
    ['נשאר לגבות', owedAll ? `<span class="late-tx">${money(owedAll)}</span>` : ''],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`)
    .join('');
  const wait = fileState();
  return `<div class="grab"></div>
    <div class="sheet-h">${avatar(named)}<h3>${who(named)}</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div><span class="tag">תיק לקוח</span></div>
    ${contact}
    <div class="card"><h4>פרטים</h4><dl class="kv">${kv}</dl></div>
    <div class="sec-h" style="margin-top:16px"><h2>${group.length === 1 ? 'הפנייה והחומר שלה' : 'כל הפניות והחומר שלהן'}</h2><span class="n">${group.length}</span></div>
    ${wait ? `<div class="card">${wait}</div>` : ''}
    ${group.map(folderItem).join('')}
    <div class="actions"><button class="btn" data-act="newFor" data-id="${(withPhone || c).id}">${icon('plus', 'sm')}פנייה חדשה ללקוח הזה</button></div>`;
}

// ---------- The full client file: account, Lin, documents ----------
// These parts live beside the case on the server (casefile.js), so Lin can see and fill them too.

// A short line for when the shared parts are not there yet.
function fileState() {
  if (!hasApi() || (!state.cfg.demo && !state.cfg.session)) return '<p class="hint" style="margin:0">החלק הזה נשמר בענן. צריך להתחבר בהגדרות.</p>';
  if (!files.loaded)
    return `<p class="hint" style="margin:0">${
      files.notReady ? 'החלק הזה עוד לא הופעל בענן.' : files.error ? 'לא נטען מהענן: ' + esc(files.error) + '. ינסה שוב בסנכרון הבא.' : 'נטען מהענן…'
    }</p>`;
  return '';
}

const copyBtn = (v) => `<button class="link small" data-act="copy" data-v="${esc(v)}">העתקה</button>`;
const isUrl = (v) => /^https?:\/\/\S+$/i.test(v || '');
const byWhom = (f) => (f && f.updated_by && state.cfg.session?.user_id && f.updated_by !== state.cfg.session.user_id ? 'לין' : '');

function acctKv(f) {
  return [
    ['מייל מאובטח', f.acct_email ? `<span dir="ltr">${esc(f.acct_email)}</span> ${copyBtn(f.acct_email)}` : ''],
    ['קישור לחשבון', f.acct_link ? (isUrl(f.acct_link) ? `<a href="${esc(f.acct_link)}" target="_blank" rel="noopener noreferrer" dir="ltr">פתיחה</a> ${copyBtn(f.acct_link)}` : `<span dir="ltr">${esc(f.acct_link)}</span>`) : ''],
    ['פלטפורמה', esc(f.platform)],
    ['תקלה', esc(f.issue)],
    ['מפתח טלפון', f.key_phone ? `<span dir="ltr" class="key">${esc(f.key_phone)}</span> ${copyBtn(f.key_phone)}` : ''],
    ['מפתח מייל', f.key_email ? `<span dir="ltr" class="key">${esc(f.key_email)}</span> ${copyBtn(f.key_email)}` : ''],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`)
    .join('');
}

function acctCard(c) {
  const wait = fileState();
  const kv = acctKv(fileOf(c) || {});
  const btn = `<button class="btn ghost" style="margin-top:10px;width:100%" data-act="acct" data-id="${c.id}">${kv ? 'עריכת פרטי החשבון' : 'להוסיף פרטי חשבון'}</button>`;
  return `<div class="card"><h4>פרטי החשבון</h4>${wait || (kv ? `<dl class="kv">${kv}</dl>` : '<p class="hint" style="margin:0">עוד לא נרשמו המייל המאובטח, הקישור והמפתחות.</p>') + btn}</div>`;
}

const STATUS_TAG = { '': 'blue', closed: 'amber', paid: 'green' };
function linCard(c) {
  const wait = fileState();
  const f = fileOf(c) || {};
  const st = linStatus(c);
  const inv = invoiceNo(c);
  const invRow = invoiceOf(c);
  const kv = [
    ['העלות מול לין', +c.lin_cost > 0 ? money(c.lin_cost) : '<span class="faint">לא נרשמה</span>'],
    ['חשבונית', inv ? (invRow ? `<button class="link" data-act="invoice" data-n="${esc(inv)}">${esc(inv)}</button>${invRow.paid_on ? ' · שולמה' : ''}` : esc(inv) + ' <span class="faint">(לין עוד לא העלתה אותה)</span>') : ''],
    ['המכתב נשלח', f.sent_on ? fmtDay(f.sent_on) : ''],
    ['נפתר', f.solved ? SOLVED[f.solved] : ''],
    ['הערה של לין', f.note ? esc(f.note) : ''],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`)
    .join('');
  const by = byWhom(f);
  const when = f.updated_at ? `<p class="hint" style="margin:8px 0 0">${by ? by + ' עדכנה' : 'עודכן'} ${esc(fmtMoment(f.updated_at))}</p>` : '';
  const bar = wait
    ? ''
    : `<div class="stagebar" style="grid-template-columns:repeat(3,1fr);margin:0 0 12px">${Object.entries(LIN_STATUS)
        .map(([v, l]) => `<button class="${st === v ? 'on' : ''}" data-act="linStatus" data-id="${c.id}" data-v="${v}">${l}</button>`)
        .join('')}</div>`;
  return `<div class="card"><h4>מול לין <span class="tag ${STATUS_TAG[st]}">${LIN_STATUS[st]}</span></h4>${bar}<dl class="kv">${kv}</dl>${when}${
    wait || `<button class="btn ghost" style="margin-top:10px;width:100%" data-act="linEdit" data-id="${c.id}">עריכה: עלות, חשבונית, מכתב</button>`
  }</div>`;
}

const fileInput = (c, kind, label, primary) =>
  `<label class="btn${primary ? '' : ' ghost'} upload">${icon('clip', 'sm')}${label}<input type="file" accept="${FILE_ACCEPT}" data-upload="${kind}" data-id="${c.id}" hidden></label>`;

function docsCard(c) {
  const wait = fileState();
  const docs = docsOf(c);
  const has = (k) => docs.some((d) => d.kind === k);
  const list = docs
    .map(
      (d) => `<li><span class="x"><b>${esc(DOC_KINDS[d.kind] || 'מסמך')}</b>${d.kind === 'private' ? ' <span class="faint">(לין לא רואה)</span>' : ''}${d.name ? ' · ' + esc(d.name) : ''}</span><span class="w">${esc(fmtMoment(d.created_at))}</span>
        <button class="btn small-btn" data-act="openDoc" data-path="${esc(d.path)}">פתיחה</button></li>`
    )
    .join('');
  const missing = [!has('letter') ? 'המכתב של לין' : '', !has('poa') ? 'ייפוי הכוח' : ''].filter(Boolean);
  return `<div class="card"><h4>מסמכים</h4>${
    wait ||
    `${list ? `<ul class="docs">${list}</ul>` : ''}${missing.length && isWon(c) ? `<p class="hint" style="margin:${list ? '10px' : '0'} 0 0">חסר: ${missing.join(' ו')}.</p>` : !list ? '<p class="hint" style="margin:0">עוד אין מסמכים.</p>' : ''}
    <div class="actions wrap">${fileInput(c, 'letter', 'המכתב של לין', !has('letter') && isWon(c))}${fileInput(c, 'poa', 'ייפוי כוח')}${fileInput(c, 'other', 'מסמך אחר')}${fileInput(c, 'private', 'מסמך פרטי')}</div>
    <p class="hint" style="margin:8px 0 0">לין רואה את כל המסמכים של לקוח שסגר, חוץ מ"מסמך פרטי". הסכם חתום או כל דבר שיש בו מחיר כדאי להעלות כמסמך פרטי.</p>`
  }</div>`;
}

export function acctSheet(c, d) {
  const f = (k, label, type = 'text', ltr = true) =>
    `<div class="field"><label for="a_${k}">${label}</label><input id="a_${k}" class="input" type="${type}"${ltr ? ' dir="ltr"' : ''} data-draft="${k}" value="${esc(d[k] || '')}"></div>`;
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>פרטי החשבון של ${who(c)}</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <p class="hint">מה שנרשם כאן נראה גם ללין, והיא יכולה למלא ולתקן.</p>
    ${f('acct_email', 'המייל המאובטח שפתחנו לחשבון', 'email')}
    ${f('acct_link', 'קישור לחשבון', 'url')}
    <div class="two">${f('platform', 'פלטפורמה', 'text', false)}${f('issue', 'תקלה', 'text', false)}</div>
    ${f('key_phone', 'מפתח טלפון')}
    ${f('key_email', 'מפתח מייל')}
    <div class="sticky-save"><button class="btn primary" data-act="saveAcct" data-id="${c.id}" ${d.busy ? 'disabled' : ''}>${d.busy ? 'שומר…' : 'שמירה'}</button></div>`;
}

export function linSheet(c, d) {
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>מול לין: ${who(c)}</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="two">
      <div class="field"><label for="l_cost">העלות מול לין ₪</label><input id="l_cost" class="input" type="number" inputmode="numeric" data-draft="lin_cost" value="${esc(d.lin_cost || '')}"></div>
      <div class="field"><label for="l_inv">מספר החשבונית של לין</label><input id="l_inv" class="input" dir="ltr" data-draft="invoice_no" value="${esc(d.invoice_no || '')}"></div>
    </div>
    <p class="hint">לין רואה את העלות הזו, כי זה התשלום שלה. כמה הלקוח שילם לך היא לא רואה.</p>
    <div class="field"><label>איפה התיק עומד</label>${chipsKV('status', Object.entries(LIN_STATUS), d.status)}</div>
    <div class="field"><label for="l_sent">המכתב נשלח ב</label><input id="l_sent" class="input" type="date" data-draft="sent_on" value="${esc(d.sent_on || '')}"></div>
    <div class="field"><label>נפתר?</label>${chipsKV('solved', Object.entries(SOLVED), d.solved)}</div>
    <div class="field"><label for="l_note">הערה (לין רואה)</label><textarea id="l_note" class="input" data-draft="note">${esc(d.note || '')}</textarea></div>
    <div class="sticky-save"><button class="btn primary" data-act="saveLin" data-id="${c.id}" ${d.busy ? 'disabled' : ''}>${d.busy ? 'שומר…' : 'שמירה'}</button></div>`;
}

function invoiceRow(inv) {
  const k = invoiceCheck(inv);
  const say = !k.cases.length
    ? '<span class="warm-tx">אף תיק לא מסומן עם החשבונית הזו</span>'
    : plural(k.cases.length, 'תיק אחד', 'תיקים') + (k.ok ? '' : k.withVat ? ', כולל מע״מ' : k.gap != null ? `, <span class="warm-tx">פער ${money(Math.abs(k.gap))}</span>` : '');
  return `<div class="row" role="button" tabindex="0" data-act="invoice" data-n="${esc(inv.number)}">
    <div class="main"><div class="t">חשבונית ${esc(inv.number)}</div><div class="m">${inv.issued_on ? esc(fmtDay(inv.issued_on)) + '  ·  ' : ''}${say}</div></div>
    <div class="end"><div class="big">${inv.total != null ? money(inv.total) : '—'}</div><div class="small">${inv.paid_on ? 'שולמה ' + esc(fmtDay(inv.paid_on)) : 'לא שולמה'}</div></div></div>`;
}

export function invoiceSheet(number) {
  const inv = files.invoices.get(number);
  if (!inv) return null;
  const k = invoiceCheck(inv);
  const rows = k.cases
    .map(
      (c) => `<div class="row" role="button" tabindex="0" data-act="open" data-id="${c.id}"><div class="main"><div class="t">${who(c)}</div><div class="m">${esc(LIN_STATUS[linStatus(c)])}</div></div>
      <div class="end big">${+c.lin_cost > 0 ? money(c.lin_cost) : '<span class="tag amber">חסרה עלות</span>'}</div></div>`
    )
    .join('');
  let verdict;
  if (!k.cases.length) verdict = '<div class="warnbox">אף תיק לא מסומן עם החשבונית הזו. לין מסמנת את התיקים כשהיא מעלה את החשבונית, ואפשר גם בכרטיס של כל לקוח.</div>';
  else if (k.total == null) verdict = '<div class="warnbox">לא נרשם סכום לחשבונית, אז אין עם מה להשוות.</div>';
  else if (k.ok) verdict = `<div class="okbox">הסכום מתאים: ${money(k.total)} בחשבונית, ${money(k.sum)} לפי העלויות של התיקים.</div>`;
  else if (k.withVat) verdict = `<div class="okbox">הסכום מתאים כולל מע״מ: ${money(k.sum)} עלויות ועוד 18%, ${money(k.total)} בחשבונית.</div>`;
  else
    verdict = `<div class="warnbox">לא מתאים: בחשבונית ${money(k.total)}, לפי העלויות של התיקים ${money(k.sum)}. ${k.gap > 0 ? 'החשבונית גבוהה ב־' : 'החשבונית נמוכה ב־'}${money(Math.abs(k.gap))}.${
      k.missing ? ' ' + (k.missing === 1 ? 'לתיק אחד' : 'ל־' + k.missing + ' תיקים') + ' לא נרשמה עלות.' : ''
    }</div>`;
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>חשבונית ${esc(inv.number)} של לין</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <dl class="kv" style="margin-top:6px">
      <dt>סכום</dt><dd>${inv.total != null ? money(inv.total) : '—'}</dd>
      ${inv.issued_on ? `<dt>תאריך</dt><dd>${esc(fmtDay(inv.issued_on, true))}</dd>` : ''}
      <dt>תשלום</dt><dd>${inv.paid_on ? 'שולמה ב־' + esc(fmtDay(inv.paid_on)) : '<span class="late-tx">עוד לא שולמה</span>'}</dd>
      ${inv.note ? `<dt>הערה</dt><dd>${esc(inv.note)}</dd>` : ''}
    </dl>
    ${verdict}
    <div class="actions">${inv.file_path ? `<button class="btn" data-act="openDoc" data-path="${esc(inv.file_path)}">${icon('clip', 'sm')}פתיחת החשבונית</button>` : '<span class="hint">לין עוד לא העלתה את הקובץ</span>'}</div>
    ${rows ? `<div class="sec list" style="margin-top:14px">${rows}</div>` : ''}
    <div class="sticky-save">${
      inv.paid_on
        ? `<button class="btn ghost" data-act="invoicePaid" data-n="${esc(inv.number)}" data-v="0">ביטול הסימון ששולמה</button>`
        : `<button class="btn primary" data-act="invoicePaid" data-n="${esc(inv.number)}" data-v="1">${icon('check', 'sm')}שילמתי ללין את החשבונית</button>`
    }</div>`;
}

// ---------- Forms ----------

const chips = (group, options, current) =>
  `<div class="chips">${options.map((o) => `<button type="button" class="chip ${current === o ? 'on' : ''}" data-act="pick" data-g="${group}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
// Same, when the stored value differs from the label: pairs of [value, label].
const chipsKV = (group, pairs, current) =>
  `<div class="chips">${pairs.map(([v, l]) => `<button type="button" class="chip ${(current ?? '') === v ? 'on' : ''}" data-act="pick" data-g="${group}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;

// When to collect what is left. Empty value = when the account is released.
function collectField(c, d, left, hasRelease) {
  if (!(left > 0)) return '<div data-live="collect"></div>';
  const released = !!(c && c.released_on);
  const opts = [['', released ? 'עכשיו (כבר שוחרר)' : hasRelease ? 'בשחרור' : 'בשחרור (אין צפי)']];
  if (!released) opts.push([today(), 'היום']);
  opts.push([addDays(today(), 1), 'מחר'], [addDays(today(), 7), 'בעוד שבוע'], [addDays(today(), 14), 'בעוד שבועיים']);
  const cur = d.collect || '';
  if (cur && !opts.some(([v]) => v === cur)) opts.push([cur, fmtDay(cur)]);
  const hint =
    !cur && !released && !hasRelease
      ? '<div class="warnbox">אין צפי שחרור, אז "בשחרור" לא יזכיר לך לגבות. עדיף לבחור יום.</div>'
      : '<p class="hint">מהיום הזה הלקוח יופיע במסך "היום" ברשימה "לגבות עכשיו".</p>';
  return `<div class="field" data-live="collect"><label>מתי לגבות את היתרה של ${money(left)}</label>${chipsKV('collect', opts, cur)}${hint}</div>`;
}

// The live totals of a payment form.
function sumBox(price, paidTotal, left, warn) {
  if (!price) return '<div class="card" data-live="sum"><p class="hint" style="margin:0">כתוב את המחיר, ותראה כאן כמה נשאר לגבות.</p></div>';
  return `<div class="card" data-live="sum"><dl class="kv"><dt>סכום העסקה</dt><dd>${money(price)}</dd><dt>שולם בפועל</dt><dd>${money(paidTotal)}</dd><dt>יתרה לתשלום</dt><dd><b>${money(left)}</b></dd></dl>${
    warn ? `<div class="warnbox">${warn}</div>` : ''
  }</div>`;
}

// How the deal is paid, from the product kept on the case: " · מקדמה ₪1,180".
function planWords(c) {
  const p = c.product;
  if (!p || !(+c.amount > 0)) return '';
  const first = firstPay(p, c.vat === true, +c.amount);
  return first < +c.amount ? ' · מקדמה ' + money(first) : ' · הכול מראש';
}

// The product choice in the quote and client forms. A product with VAT asks every time
// whether this deal is with or without it (it depends on which business issues the receipt).
function productField(c, d) {
  const opts = productOptions(c);
  if (!opts.length) return `<p class="hint">רוצה שהמחיר, המקדמה והתנאים יתמלאו לבד? מגדירים מוצרים בהגדרות, תחת "מוצרים ומחירים".</p>`;
  const p = productOf(c, d.prod);
  let vat = '';
  if (p && p.vat) {
    // Until it is picked the form cannot be saved, so it says so here too (the save button jumps here).
    vat = `<div class="field" id="f_vat"><label>עם מע״מ או בלי?${d.vat ? '' : ' <span class="req">חובה לבחור</span>'}</label>${chipsKV('vat', [['1', 'עם מע״מ: ' + money(amounts(p, true).total)], ['0', 'בלי מע״מ: ' + money(amounts(p, false).total)]], d.vat)}
      <p class="hint">לפי העסק שמוציא לו את הקבלה.</p></div>`;
  }
  return `<div class="field"><label>מוצר</label>${chipsKV('prod', opts, d.prod)}</div>${vat}`;
}

// A save button that is not ready yet says what is missing, and a tap on it jumps to that field
// (a disabled button ignores taps, so it only looks faded).
const NEED = {
  vat: 'חסר: עם מע״מ או בלי', amount: 'חסר: המחיר', paid: 'חסר: כמה שילם', over: 'הסכום ששילם גדול מהמחיר',
  name: 'חסר: השם', sum: 'חסר: כמה הוא חייב', pay: 'חסר: כמה שילם', payOver: 'יותר ממה שנשאר',
};
function saveBtn(act, id, need, label) {
  return need
    ? `<button class="btn primary off" data-act="${act}" data-id="${id}" data-need="${need}" aria-disabled="true">${NEED[need]}</button>`
    : `<button class="btn primary" data-act="${act}" data-id="${id}">${label}</button>`;
}

// Payment plan, time and terms of the chosen product, for the price typed.
function planBox(c, d, amount) {
  const p = productOf(c, d.prod);
  if (!p || !(amount > 0) || (p.vat && !d.vat)) return '<div data-live="plan"></div>';
  const first = firstPay(p, d.vat === '1', amount);
  const lines = [first < amount ? `תשלום: <b>${money(first)}</b> בתחילת העבודה, והיתרה <b>${money(amount - first)}</b> בסיום הטיפול.` : 'התשלום מלא בתחילת העבודה.'];
  if (p.days) lines.push('זמן טיפול: ' + esc(p.days) + '.');
  if (p.terms) lines.push(esc(p.terms));
  return `<div class="card" data-live="plan"><p style="margin:0">${lines.join('<br>')}</p></div>`;
}

// Someone with this phone is already here. A matter still running is better continued than
// opened twice; after a finished one, saving opens a new inquiry in the same client file.
function dupBox(d) {
  const linkStyle = 'color:inherit;font-weight:600;text-decoration:underline';
  return d.dupRunning
    ? `<div class="warnbox">יש לו פנייה פתוחה${d.dupNo ? ' (מס׳ ' + d.dupNo + ')' : ''}: ${esc(d.dup)}. כדאי להמשיך בה ולא לפתוח עוד אחת. <button class="link" data-act="open" data-id="${d.dupId}" style="${linkStyle}">לפתוח אותה</button></div>`
    : `<div class="warnbox">${esc(d.dup)} כבר פנה בעבר (${plural(d.dupN, 'פנייה אחת', 'פניות')}). השמירה פותחת לו פנייה חדשה באותו תיק לקוח. <button class="link" data-act="person" data-id="${d.dupId}" style="${linkStyle}">לפתוח את תיק הלקוח</button></div>`;
}

export function newLeadSheet(d) {
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>פנייה חדשה</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <button class="paste" data-act="paste">${icon('clip', 'sm')}הדבקה מוואטסאפ</button>
    <p class="hint">העתק בוואטסאפ את המספר או את ההודעה, ולחץ כאן. המספר, השם וסוג הבעיה יתמלאו לבד.</p>
    ${d.found ? `<div class="found">${esc(d.found)}</div>` : ''}
    <div class="field"><label for="f_phone">טלפון</label><input id="f_phone" class="input big" type="tel" inputmode="tel" autocomplete="off" data-draft="phone" value="${esc(d.phone || '')}" placeholder="050-0000000"></div>
    <div data-live="dup">${d.dup ? dupBox(d) : ''}</div>
    <div class="field"><label for="f_name">שם (לא חובה)</label><input id="f_name" class="input" data-draft="name" value="${esc(d.name || '')}" autocomplete="off"></div>
    <div class="field"><label>פנה דרך</label>${chips('channel', CHANNELS, d.channel)}</div>
    <div class="field"><label>מאיפה הגיע</label>${chips('source', SOURCES, d.source)}</div>
    <div class="field"><label>מה הבעיה</label>${chips('problem', PROBLEMS, d.problem)}</div>
    <div class="field"><label>מה המצב</label>${chips('state', ['פנייה חדשה, עוד לא דיברנו', 'כבר דיברנו', 'כבר שילם'], d.state || 'פנייה חדשה, עוד לא דיברנו')}</div>
    ${d.message ? `<div class="field"><label>ההודעה שלו</label><textarea class="input" data-draft="message">${esc(d.message)}</textarea></div>` : ''}
    <div class="sticky-save" data-live="save"><button class="btn primary" data-act="saveLead" ${!(d.phone || d.name) ? 'disabled' : ''}>${d.state === 'כבר שילם' ? 'המשך: מחיר ותשלום' : 'שמירה'}</button></div>`;
}

// An inquiry becomes a client here, and only with a first payment.
export function winSheet(c, d) {
  const price = +d.amount || 0;
  const now = +d.paidNow || 0;
  const before = paid(c);
  const left = Math.max(0, price - before - now);
  const over = price > 0 && before + now > price;
  const release = releaseFrom(d.blocked_on, d.days);
  const p = productOf(c, d.prod);
  const needVat = !!(p && p.vat && !d.vat);
  const first = p && price ? firstPay(p, d.vat === '1', price) : 0;
  const opts = price ? [[String(Math.round(price / 2)), 'חצי: ' + money(price / 2)], [String(price), 'הכל: ' + money(price)]] : [];
  if (first && first < price && !opts.some(([v]) => +v === first)) opts.unshift([String(first), 'מקדמה: ' + money(first)]);
  // What still blocks saving. The button says it, and a tap on it jumps to that field.
  const need = needVat ? 'vat' : !price ? 'amount' : !now ? 'paid' : over ? 'over' : '';
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>העברה ללקוחות</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="sub" style="color:var(--muted)">${who(c)}${c.problem ? ', ' + esc(c.problem) : ''}</div>
    <p class="hint">לקוח הוא מי ששילם. סיכמתם מחיר והוא עוד לא שילם? <button class="link" data-act="quote" data-id="${c.id}">לשמור כהצעת מחיר</button>, והוא יישאר בפניות.</p>
    ${productField(c, d)}
    <div class="field"><label for="w_amount">סכום העסקה ₪</label><input id="w_amount" class="input big" type="number" inputmode="numeric" data-draft="amount" value="${esc(d.amount ?? '')}"></div>
    <div class="field"><label for="w_paid">כמה שילם</label><div data-live="paid">${opts.length ? chipsKV('paidNow', opts, String(d.paidNow ?? '')) : ''}</div>
      <input id="w_paid" class="input" style="margin-top:8px" type="number" inputmode="numeric" data-draft="paidNow" value="${esc(d.paidNow ?? '')}" placeholder="${opts.length ? 'או סכום אחר' : 'הסכום ששילם'}"></div>
    <div class="field"><label>איך שילם</label>${chips('note', PAY_WAYS, d.note)}</div>
    <div class="field"><label for="w_day">תאריך התשלום</label><input id="w_day" class="input" type="date" data-draft="day" value="${esc(d.day || today())}"></div>
    ${sumBox(price, before + now, left, over ? 'הסכום ששילם גדול מהמחיר.' : '')}
    ${collectField(c, d, left, !!release)}
    <div class="two">
      <div class="field"><label for="w_block">יום החסימה</label><input id="w_block" class="input" type="date" data-draft="blocked_on" value="${esc(d.blocked_on || '')}"></div>
      <div class="field"><label for="w_days">ימים עד שחרור</label><input id="w_days" class="input" type="number" inputmode="numeric" data-draft="days" value="${esc(d.days ?? '')}"></div>
    </div>
    <p class="hint" data-live="rel">${release ? 'צפי שחרור: <b>' + fmtDay(release, true) + '</b>' : 'בלי יום חסימה אין צפי שחרור. אפשר להוסיף אחר כך.'}</p>
    <div class="sticky-save" data-live="save">${saveBtn('saveWin', c.id, need, 'העברה ללקוחות')}</div>`;
}

// A price offered to an inquiry. He stays an inquiry until he pays.
export function quoteSheet(c, d) {
  const p = productOf(c, d.prod);
  const needVat = !!(p && p.vat && !d.vat);
  const need = needVat ? 'vat' : !(+d.amount > 0) ? 'amount' : '';
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>הצעת מחיר</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="sub" style="color:var(--muted)">${who(c)}${c.problem ? ', ' + esc(c.problem) : ''}</div>
    ${productField(c, d)}
    <div class="field"><label for="q_amount">המחיר שהצעת ₪</label><input id="q_amount" class="input big" type="number" inputmode="numeric" data-draft="amount" value="${esc(d.amount ?? '')}"></div>
    ${planBox(c, d, +d.amount || 0)}
    <div class="field"><label>מתי להזכיר לך לחזור אליו</label>${chipsKV('fu', [['tmr', 'מחר בבוקר'], ['3d', 'בעוד 3 ימים'], ['none', 'בלי תזכורת']], d.fu)}</div>
    <p class="hint">הוא נשאר בפניות עם המחיר הזה. אחרי השמירה אפשר לשלוח לו את ההצעה בוואטסאפ. כשהוא משלם, לוחצים "שילם: העברה ללקוחות" והמחיר והמקדמה כבר ממולאים.</p>
    <div class="sticky-save" data-live="save">${saveBtn('saveQuote', c.id, need, 'שמירת הצעת המחיר')}</div>`;
}

export function loseSheet(c) {
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>למה לא נסגר?</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="sub" style="color:var(--muted)">${who(c)}</div>
    <div class="field"><div class="chips">${LOST_REASONS.map((r) => `<button class="chip" data-act="saveLose" data-id="${c.id}" data-v="${esc(r)}">${esc(r)}</button>`).join('')}</div></div>
    <p class="hint">הסיבות מצטברות במסך המספרים, כדי שתראה מה מפיל עסקאות.</p>`;
}

// Deleting an inquiry asks why. Spam, a duplicate or a test is really deleted; any other
// reason is "לא נסגר", so it leaves the open list but stays on record.
export function dropSheet(c) {
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>למה למחוק?</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="sub" style="color:var(--muted)">${who(c)}</div>
    <div class="field"><label>למחוק</label><div class="chips">${DROP_REASONS.map((r) => `<button class="chip" data-act="saveDrop" data-id="${c.id}" data-v="${esc(r)}">${esc(r)}</button>`).join('')}</div></div>
    <div class="field"><label>או לא למחוק, אלא לסמן "לא נסגר"</label><div class="chips">${LOST_REASONS.map((r) => `<button class="chip" data-act="saveLose" data-id="${c.id}" data-v="${esc(r)}">${esc(r)}</button>`).join('')}</div></div>
    <p class="hint">"לא נסגר" מוציא אותו מהפניות הפתוחות, והוא נשמר ברשימה "לא נסגרו" עם הסיבה. בפניות שנרשמות באפליקציה הסיבות נספרות גם במסך המספרים.</p>`;
}

// Deleted records keep all their details and can be brought back.
export function trashSheet() {
  const at = (c) => c.deleted_at || c.updated_at || '';
  const list = state.cases.filter((c) => c.deleted).sort((a, b) => at(b).localeCompare(at(a)));
  const rows = list
    .map(
      (c) => `<div class="row">${avatar(c)}<div class="main"><div class="t">${who(c)}</div><div class="m">${meta(isWon(c) ? 'לקוח' : 'פנייה', c.problem)}</div><div class="m">${esc('נמחק ' + ago(at(c)) + (c.deleted_reason ? ', ' + c.deleted_reason : ''))}</div></div>
      <button class="btn" style="flex:none;padding-inline:16px" data-act="undelete" data-id="${c.id}">להחזיר</button></div>`
    )
    .join('');
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>נמחקו לאחרונה</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <p class="hint">כל מי שנמחק נשמר כאן עם כל הפרטים שלו. "להחזיר" מחזיר אותו בדיוק למקום שבו היה.</p>
    ${rows ? `<div class="list sec" style="margin-top:8px">${rows}</div>` : '<div class="sec list empty">אין רשומות שנמחקו.</div>'}`;
}

// ---------- Quick tidy: open inquiries with no next step, one at a time ----------

const TIDY_FU = [['tmr', 'מחר בבוקר', 1], ['3d', 'בעוד 3 ימים', 3], ['7d', 'בעוד שבוע', 7], ['14d', 'בעוד שבועיים', 14]];

// t: { start, left, skipped, counts, last }. c: the inquiry shown now, or null when done.
export function tidySheet(c, t) {
  const close = `<button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button>`;
  const undo = t.last ? `<div class="tidy-last"><span>${esc(t.last)}</span><button class="link" data-act="tidyUndo">ביטול</button></div>` : '';
  if (!c) {
    const k = t.counts;
    const parts = [
      k.fu && plural(k.fu, 'אחת עם תזכורת לחזור', 'עם תזכורת לחזור'),
      k.lost && plural(k.lost, 'אחת לא נסגרה', 'לא נסגרו'),
      k.won && plural(k.won, 'אחת עברה ללקוחות', 'עברו ללקוחות'),
      k.drop && plural(k.drop, 'אחת נמחקה', 'נמחקו'),
    ].filter(Boolean);
    const decided = k.fu + k.lost + k.won + k.drop;
    return `<div class="grab"></div>
      <div class="sheet-h"><h3>${!t.skipped ? 'סיימת' : t.skipped === 1 ? 'נשארה רק אחת, שדילגת עליה' : 'נשארו רק ' + t.skipped + ', שדילגת עליהן'}</h3>${close}</div>${undo}
      <div class="card"><p style="margin:0">${decided ? `סידרת ${plural(decided, 'פנייה אחת', 'פניות')}${parts.length ? ': ' + parts.join(', ') : ''}.` : 'לא נשארו פניות בלי צעד הבא.'}</p>
        ${k.fu ? '<p class="hint">התזכורות יופיעו במסך "היום" ברשימה "לחזור אליהם", ביום שבחרת.</p>' : ''}</div>
      <div class="actions">${t.skipped ? '<button class="btn" data-act="tidyAgain">לעבור על מה שדילגתי</button>' : ''}<button class="btn primary" data-act="close">סגירה</button></div>`;
  }
  const done = t.start - t.left;
  const pctDone = t.start ? Math.round((done / t.start) * 100) : 0;
  const quotedLine = c.stage === 'quoted' && +c.amount > 0 ? `<span class="tag blue">הצעת מחיר ${money(c.amount)}</span> ` : '';
  const fu = TIDY_FU.map(([k, l, n]) => {
    const has = t.fuOn[addDays(today(), n)] || 0;
    return `<button class="chip" data-act="tidyDo" data-k="fu" data-v="${k}" data-id="${c.id}">${l}${has ? `<span class="c">כבר ${has}</span>` : ''}</button>`;
  }).join('');
  const lost = LOST_REASONS.map((r) => `<button class="chip" data-act="tidyDo" data-k="lost" data-v="${esc(r)}" data-id="${c.id}">${esc(r)}</button>`).join('');
  const drop = DROP_REASONS.map((r) => `<button class="chip" data-act="tidyDo" data-k="drop" data-v="${esc(r)}" data-id="${c.id}">${esc(r)}</button>`).join('');
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>סידור פניות</h3>${close}</div>
    <div class="tidy-prog"><div class="paybar" role="img" aria-label="סודרו ${done} מתוך ${t.start}"><i style="width:${pctDone}%"></i></div>
      <span>נשארו ${t.left}${t.skipped ? ', ודילגת על ' + t.skipped : ''}</span></div>
    ${undo}
    <div class="card tidy-card">
      <div class="tidy-who">${avatar(c)}<div class="main"><div class="t">${who(c)}</div><div class="m">${meta(c.phone ? fmtPhone(c.phone) : '', c.problem, c.source)}</div></div></div>
      <div class="hero-line">${quotedLine}פנה <b>${ago(c.entered_at)}</b>${c.first_contact_at ? ', וכבר יצרת איתו קשר' : ''}.</div>
      ${c.notes ? `<p class="tidy-note">${esc(c.notes)}</p>` : ''}
      ${c.phone ? `<div class="actions"><button class="btn wa" data-act="tidyWa" data-id="${c.id}">${icon('wa', 'sm')}עדיין צריך?</button><button class="btn" data-act="call" data-id="${c.id}">${icon('phone', 'sm')}חיוג</button></div>` : ''}
    </div>
    <div class="card"><h4>לחזור אליו</h4><div class="chips">${fu}</div></div>
    <div class="card"><h4>לא נסגר, כי</h4><div class="chips">${lost}</div></div>
    <div class="actions"><button class="btn primary" data-act="tidyWin" data-id="${c.id}">${icon('check', 'sm')}שילם: העברה ללקוחות</button></div>
    <div class="card"><h4>למחוק</h4><div class="chips">${drop}</div><p class="hint">אפשר להחזיר מ"נמחקו לאחרונה" בתחתית מסך הפניות.</p></div>
    <div class="actions"><button class="btn ghost" data-act="tidyDo" data-k="skip" data-id="${c.id}">לדלג, אחליט אחר כך</button></div>`;
}

// One sheet for payments and price: a client with no price gets the price and what was
// paid so far together; "שינוי מחיר" fixes the price; otherwise it records the next payment.
// The totals and the "when to collect the rest" choice update while typing.
export function paySheet(c, d) {
  const needPrice = !!d.needPrice;
  const hadPrice = +c.amount > 0;
  const price = needPrice ? +d.price || 0 : +c.amount || 0;
  const before = paid(c);
  const now = +d.amount || 0;
  const left = Math.max(0, price - before - now);
  const over = price > 0 && before + now > price;
  const canSave = (needPrice ? price > 0 : now > 0 || d.whenOnly) && !over;
  const warn = over
    ? needPrice
      ? `המחיר נמוך ממה ששולם (${money(before + now)}).`
      : `זה יותר ממה שנשאר לגבות (${money(Math.max(0, price - before))}). אם המחיר השתנה, לחץ "שינוי מחיר" קודם.`
    : '';
  const title = d.whenOnly ? 'מתי לגבות' : needPrice ? (hadPrice ? 'שינוי מחיר' : 'מחיר ותשלום') : 'קיבלתי תשלום';
  const amountLabel = needPrice ? (hadPrice ? 'תשלום חדש עכשיו ₪ (לא חובה)' : 'כמה שילם עד עכשיו ₪') : 'כמה שילם עכשיו ₪';
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>${title}</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="sub" style="color:var(--muted)">${who(c)}${c.problem ? ', ' + esc(c.problem) : ''}</div>
    ${needPrice ? `<div class="field"><label for="p_price">סכום העסקה ₪</label><input id="p_price" class="input big" type="number" inputmode="numeric" data-draft="price" value="${esc(d.price ?? '')}"></div>` : ''}
    ${d.whenOnly ? '' : `<div class="field"><label for="p_amount">${amountLabel}</label><input id="p_amount" class="input${needPrice ? '' : ' big'}" type="number" inputmode="numeric" data-draft="amount" value="${esc(d.amount ?? '')}"${needPrice ? ' placeholder="ריק אם לא שילם"' : ''}></div>
    <div class="field"><label>איך שילם</label>${chips('note', PAY_WAYS, d.note)}</div>
    <div class="field"><label for="p_day">תאריך התשלום</label><input id="p_day" class="input" type="date" data-draft="day" value="${esc(d.day || today())}"></div>`}
    ${sumBox(price, before + now, left, warn)}
    ${collectField(c, d, left, !!(c.release || c.released_on))}
    <div class="sticky-save" data-live="save"><button class="btn primary" data-act="savePay" data-id="${c.id}" ${canSave ? '' : 'disabled'}>${d.whenOnly ? 'שמירה' : needPrice ? 'שמירה' : 'רישום התשלום'}</button></div>`;
}

// Deal, paid and what is left, in the words he uses. "יתרה לתשלום" is worked out, not typed.
function editMoney(c, d, pe) {
  const price = +d.amount || 0;
  const left = Math.max(0, price - pe.to);
  let msg = '';
  if (pe.over) msg = `<div class="warnbox">שולם בפועל (${money(pe.to)}) יותר מסכום העסקה (${money(price)}). תקן את אחד מהם.</div>`;
  else if (pe.down) msg = `<div class="warnbox">כבר נרשמו תשלומים של ${money(pe.before)}. כדי להוריד, מחק בכרטיס את התשלום שנרשם בטעות, ברשימת התשלומים.</div>`;
  else if (pe.add > 0) msg = `<p class="hint">ההפרש של ${money(pe.add)} יירשם כתשלום של היום. תשלום מתאריך אחר נרשם בכרטיס, ב"קיבלתי תשלום".</p>`;
  const shown = !(price > 0) ? '<span class="faint">חסר סכום עסקה</span>' : pe.over ? '<span class="faint">לא ברור, בדוק את הסכומים</span>' : left > 0 ? money(left) : '<span class="ok-tx">שולם הכול</span>';
  return `<div data-live="left"><div class="field"><label>יתרה לתשלום</label><div class="input ro">${shown}</div></div>${msg}</div>`;
}

export function editSheet(c, d) {
  const won = isWon(c);
  const pe = paidEdit(c, d);
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>עריכת פרטים</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="field"><label for="e_name">שם</label><input id="e_name" class="input" data-draft="name" value="${esc(d.name || '')}"></div>
    <div class="field"><label for="e_phone">טלפון</label><input id="e_phone" class="input" type="tel" dir="ltr" data-draft="phone" value="${esc(d.phone || '')}"></div>
    <div class="field"><label>מה הבעיה</label>${chips('problem', PROBLEMS, d.problem)}</div>
    <div class="field"><label>מאיפה הגיע</label>${chips('source', SOURCES, d.source)}</div>
    <div class="field"><label>פנה דרך</label>${chips('channel', CHANNELS, d.channel)}</div>
    ${won ? `<div class="two">
      <div class="field"><label for="e_amount">סכום העסקה ₪</label><input id="e_amount" class="input" type="number" inputmode="numeric" data-draft="amount" value="${esc(d.amount || '')}"></div>
      <div class="field"><label for="e_paid">שולם בפועל ₪</label><input id="e_paid" class="input" type="number" inputmode="numeric" data-draft="paid" value="${esc(d.paid ?? '')}"></div>
    </div>
    ${editMoney(c, d, pe)}` : `<div class="field"><label for="e_amount">הצעת מחיר ₪</label><input id="e_amount" class="input" type="number" inputmode="numeric" data-draft="amount" value="${esc(d.amount || '')}"></div>`}
    ${won ? `<div class="two">
      <div class="field"><label for="e_block">יום החסימה</label><input id="e_block" class="input" type="date" data-draft="blocked_on" value="${esc(d.blocked_on || '')}"></div>
      <div class="field"><label for="e_rel">צפי שחרור</label><input id="e_rel" class="input" type="date" data-draft="release" value="${esc(d.release || '')}"></div>
    </div>
    <div class="two">
      <div class="field"><label for="e_released">שוחרר בפועל</label><input id="e_released" class="input" type="date" data-draft="released_on" value="${esc(d.released_on || '')}"></div>
      <div class="field"><label for="e_collect">לגבות את היתרה ב</label><input id="e_collect" class="input" type="date" data-draft="collect_on" value="${esc(d.collect_on || '')}"></div>
    </div>
    <p class="hint">בלי יום לגבייה, היתרה נגבית בשחרור. העלות מול לין, החשבונית שלה והתשלום לה נמצאים בכרטיס, בחלק "מול לין".</p>` : ''}
    <div class="field"><label for="e_entered">מתי פנה</label><input id="e_entered" class="input" type="datetime-local" data-draft="entered_local" value="${esc(d.entered_local || '')}"></div>
    <div class="sticky-save" data-live="save"><button class="btn primary" data-act="saveEdit" data-id="${c.id}" ${pe.block ? 'disabled' : ''}>שמירת השינויים</button></div>`;
}

export function waSheet(c, templates) {
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>הודעה ל${who(c)}</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="list sec" style="margin-top:8px">${templates
      .map((t, i) => `<button class="row" data-act="sendWa" data-id="${c.id}" data-i="${i}"><div class="main"><div class="t">${esc(t.label)}</div><div class="m" style="white-space:pre-line">${esc(t.text)}</div></div></button>`)
      .join('')}</div>`;
}

// The first screen when this device is not signed in: nothing of the business shows before it.
export function gateView(email) {
  return `<form class="gate" id="gate" novalidate>${brandBlock()}
    <h1>מנהל השחרורים</h1>
    <p class="hint">כניסה עם האימייל והסיסמה שלך.</p>
    <div class="field"><label for="g_email">אימייל</label><input id="g_email" class="input" type="email" dir="ltr" autocomplete="username" inputmode="email" value="${esc(email || '')}"></div>
    <div class="field"><label for="g_pw">סיסמה</label><input id="g_pw" class="input" type="password" dir="ltr" autocomplete="current-password"></div>
    <p class="gate-msg late-tx" id="gateMsg" role="alert"></p>
    <button class="btn primary" type="submit" id="gateGo">כניסה</button>
  </form>`;
}

export function settingsSheet(d) {
  const st = !configured() ? 'off' : cloud.status;
  const lines = {
    off: 'האפליקציה לא מחוברת לענן. הנתונים שמורים רק במכשיר הזה.',
    ok: 'מחובר לענן. עדכון אחרון: ' + (state.cfg.lastSync ? fmtMoment(state.cfg.lastSync) : 'עוד לא'),
    err: 'הסנכרון נכשל: ' + (cloud.error || 'אין חיבור'),
    login: 'הענן נעול בסיסמה. התחבר כדי לראות את הנתונים.',
  };
  const s = state.cfg.session;
  const login = configured()
    ? s
      ? `<p class="hint">מחובר כ־${esc(s.email)}. <button class="link" data-act="signOut" style="color:var(--signal)">התנתקות</button></p>`
      : `<div class="field"><label for="s_email">אימייל</label><input id="s_email" class="input" type="email" dir="ltr" autocomplete="username" data-draft="email" value="${esc(d.email || '')}"></div>
         <div class="field"><label for="s_pw">סיסמה</label><input id="s_pw" class="input" type="password" dir="ltr" autocomplete="current-password" data-draft="password"></div>
         <div class="actions"><button class="btn primary" data-act="signIn">כניסה</button></div>`
    : '';
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>הגדרות</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="card"><h4>ענן</h4><p style="margin:0" class="${st === 'err' || st === 'login' ? 'late-tx' : ''}">${esc(lines[st])}</p>
      ${configured()
        ? `${login}<div class="actions"><button class="btn" data-act="syncNow">לסנכרן עכשיו</button><button class="btn" data-act="copyConnect">כתובת האפליקציה למכשיר אחר</button></div>`
        : `<div class="field"><label for="s_code">קוד חיבור</label><input id="s_code" class="input" dir="ltr" data-draft="code" placeholder="הדבק כאן את קישור החיבור"></div><div class="actions"><button class="btn primary" data-act="connect">חיבור</button></div>`}
    </div>
    ${configured() && s
      ? `<div class="card"><h4>המסך של לין</h4><p class="hint" style="margin-top:0">רואים את התיקים בדיוק כמו שלין רואה אותם. בפעם הראשונה בכל מכשיר נכנסים שם עם האימייל והסיסמה שלך.</p>
      <div class="actions"><button class="btn" data-act="linLogin">${icon('people', 'sm')}שם משתמש וסיסמה ללין</button><button class="btn" data-act="linScreen">פתיחת המסך של לין</button></div></div>`
      : ''}
    <div class="card"><h4>זמנים</h4>
      <div class="field" style="margin-top:0"><label for="s_alert">אחרי כמה דקות בלי מענה פנייה נצבעת באדום</label><input id="s_alert" class="input" type="number" inputmode="numeric" data-cfg="alertMin" value="${state.cfg.alertMin}"></div>
      <div class="field"><label for="s_days">כמה ימים בדרך כלל מהחסימה עד השחרור</label><input id="s_days" class="input" type="number" inputmode="numeric" data-cfg="blockDays" value="${state.cfg.blockDays}"></div>
    </div>
    ${productsCard()}
    <div class="card"><h4>קוד נעילה</h4><p class="hint" style="margin-top:0">${state.cfg.pin ? 'האפליקציה ננעלת בקוד של 4 ספרות.' : 'אין קוד נעילה.'}</p>
      <div class="actions"><button class="btn" data-act="setPin">${state.cfg.pin ? 'החלפת קוד' : 'הגדרת קוד'}</button>${state.cfg.pin ? '<button class="btn" data-act="clearPin">ביטול הקוד</button>' : ''}</div>
    </div>
    <div class="card"><h4>גיבוי</h4>
      <div class="actions"><button class="btn" data-act="backup">הורדת גיבוי</button><button class="btn" data-act="restore">שחזור מגיבוי</button></div>
      <div class="actions"><button class="btn" data-act="csv">ייצוא לאקסל</button><button class="btn" data-act="trash">נמחקו לאחרונה</button></div>
      <input type="file" id="restoreFile" accept=".json,application/json" hidden>
    </div>
    <p class="note" style="text-align:center">מנהל השחרורים, גרסה ${VERSION}${state.cfg.demo ? ', מצב הדגמה (שום דבר לא נשמר)' : ''}</p>`;
}

// ---------- Products ----------

const priceWords = (p) => money(p.price) + (p.vat ? ' + מע״מ' : '');
const planName = (p) => (p.plan === 'split' && +p.advance > 0 ? 'מקדמה ' + money(p.advance) + ', היתרה בסיום' : 'הכול מראש');

function productsCard() {
  const list = products();
  const rows = list
    .map((p) => `<button class="row" data-act="product" data-id="${esc(p.id)}"><div class="main"><div class="t">${esc(p.name)}</div><div class="m" style="white-space:normal">${priceWords(p)} · ${planName(p)}${p.days ? ' · ' + esc(p.days) : ''}</div></div>${icon('edit', 'sm')}</button>`)
    .join('');
  return `<div class="card"><h4>מוצרים ומחירים</h4><p class="hint" style="margin-top:0">${
    list.length ? 'בהצעת מחיר בוחרים מוצר, והמחיר, המקדמה, זמן הטיפול והתנאים מתמלאים לבד.' : 'עוד אין מוצרים. מוסיפים כל שירות עם המחיר, המקדמה ותנאי ההחזר שלו, ואז הצעת מחיר נבנית בלחיצה.'
  } המוצרים שמורים במכשיר הזה בלבד.</p>
    ${rows ? `<div class="list sec" style="margin-top:8px">${rows}</div>` : ''}
    <div class="actions"><button class="btn" data-act="product">${icon('plus', 'sm')}הוספת מוצר</button></div></div>`;
}

// Everything a product needs before it can be saved.
export function productReady(d) {
  if (!(d.name || '').trim() || !(+d.price > 0) || !d.pvat || !d.plan) return false;
  return d.plan !== 'split' || (+d.advance > 0 && +d.advance < +d.price);
}

export function productSheet(d) {
  const price = +d.price || 0;
  const split = d.plan === 'split';
  const p = { price, vat: d.pvat === '1', plan: d.plan, advance: +d.advance || 0 };
  let sum = '';
  if (price > 0 && d.pvat && d.plan) {
    const w = amounts(p, true);
    const wo = amounts(p, false);
    const pay = (a) => (a.first < a.total ? `${money(a.first)} מקדמה, ${money(a.total - a.first)} בסיום` : 'הכול מראש');
    sum = p.vat
      ? `עם מע״מ: <b>${money(w.total)}</b> (${pay(w)}).<br>בלי מע״מ: <b>${money(wo.total)}</b> (${pay(wo)}).`
      : `הלקוח משלם <b>${money(wo.total)}</b> (${pay(wo)}).`;
  }
  const missing = !(d.name || '').trim() ? 'כתוב שם למוצר' : !(price > 0) ? 'כתוב מחיר' : !d.pvat ? 'בחר אם המחיר הוא לפני מע״מ' : !d.plan ? 'בחר איך משלמים'
    : split && !(+d.advance > 0) ? 'כתוב את המקדמה' : split && +d.advance >= price ? 'המקדמה צריכה להיות קטנה מהמחיר' : '';
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>${d.id ? 'עריכת מוצר' : 'מוצר חדש'}</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="field"><label for="pr_name">שם המוצר</label><input id="pr_name" class="input" data-draft="name" value="${esc(d.name || '')}" placeholder="למשל: וואטסאפ חסום"></div>
    <div class="field"><label>לאיזו בעיה הוא מתאים</label>${chips('problem', PROBLEMS, d.problem)}<p class="hint">בפנייה עם הבעיה הזו, המוצר ייבחר לבד בהצעת המחיר. לא חובה.</p></div>
    <div class="field"><label for="pr_price">מחיר ₪</label><input id="pr_price" class="input big" type="number" inputmode="numeric" data-draft="price" value="${esc(d.price ?? '')}"></div>
    <div class="field"><label>המחיר הזה</label>${chipsKV('pvat', [['1', 'לפני מע״מ (+ מע״מ)'], ['0', 'סופי, בלי מע״מ']], d.pvat)}</div>
    <div class="field"><label>איך משלמים</label>${chipsKV('plan', [['split', 'מקדמה, והיתרה בסיום'], ['full', 'הכול מראש']], d.plan)}</div>
    ${split ? `<div class="field"><label for="pr_adv">מקדמה ₪${d.pvat === '1' ? ' (לפני מע״מ)' : ''}</label><input id="pr_adv" class="input" type="number" inputmode="numeric" data-draft="advance" value="${esc(d.advance ?? '')}"></div>` : ''}
    <div class="card" data-live="psum">${sum ? `<p style="margin:0">${sum}</p>` : '<p class="hint" style="margin:0">כתוב מחיר ובחר מע״מ ותשלום, ותראה כאן כמה הלקוח משלם.</p>'}</div>
    <div class="field"><label for="pr_days">זמן טיפול</label><input id="pr_days" class="input" data-draft="days" value="${esc(d.days || '')}" placeholder="למשל: 3–6 שבועות"></div>
    <div class="field"><label for="pr_terms">מה קורה אם לא מצליחים</label><textarea id="pr_terms" class="input" data-draft="terms" placeholder="למשל: אם החשבון לא משתחרר בזמן הזה, הכסף חוזר במלואו.">${esc(d.terms || '')}</textarea><p class="hint">המשפט הזה נכנס כמו שהוא להודעת הצעת המחיר בוואטסאפ.</p></div>
    <div class="field"><label for="pr_lin">עלות מול לין ₪ (לא חובה)</label><input id="pr_lin" class="input" type="number" inputmode="numeric" data-draft="lin" value="${esc(d.lin ?? '')}"><p class="hint">אם תמלא, היא תירשם לבד בכל לקוח חדש של המוצר הזה.</p></div>
    ${d.id ? `<div class="actions"><button class="btn danger ghost" data-act="delProduct">מחיקת המוצר</button></div>` : ''}
    <div class="sticky-save" data-live="save"><button class="btn primary" data-act="saveProduct" ${missing ? 'disabled' : ''}>${missing || 'שמירת המוצר'}</button></div>`;
}
