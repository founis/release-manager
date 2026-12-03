// What each screen shows. Every function returns HTML; app.js wires the taps
// through data-act attributes.
import { state, visible } from './store.js';
import { cloud, configured } from './cloud.js';
import { icon } from './icons.js';
import {
  esc, money, since, ago, fmtDay, fmtMoment, relDay, today, dayOf, daysBetween, daysUntil, fmtPhone,
  monthKey, monthName, addDays, minutesSince,
} from './util.js';
import {
  STAGES, SOURCES, CHANNELS, PROBLEMS, LOST_REASONS, paid, owed, isOpen, isWon, inProcess, isDone,
  owedDays, owedDueDay, track, leadHeat, followupDue, releaseFrom,
} from './model.js';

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
  'גוגל / ג׳ימייל': 'g',
};
function avatar(c) {
  const words = (c.name || '').trim().split(/\s+/).filter((w) => /^\p{L}/u.test(w));
  const ini = words.slice(0, 2).map((w) => w[0]).join('');
  return `<span class="av ${TONE[c.problem] || ''}" aria-hidden="true">${ini ? esc(ini) : icon('phone', 'xs')}</span>`;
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
  if (t.done) mid = `<b>שוחרר ${fmtDay(c.released_on)}</b>`;
  else if (t.late) mid = `<b class="late-tx">באיחור של ${plural(-t.left, 'יום', 'ימים')}</b>`;
  else if (t.left === 0) mid = '<b>משתחרר היום</b>';
  else mid = `<b>יום ${t.elapsed} מתוך ${t.total}</b>`;
  return `<div class="track ${t.late ? 'late' : ''} ${t.done ? 'done' : ''}">
    <div class="rail"><i style="width:${t.done ? 100 : t.pct}%"></i></div>
    <div class="track-l"><span>${c.blocked_on ? 'נחסם ' : 'נסגר '}${fmtDay(t.start)}</span>${mid}<span>שחרור ${fmtDay(c.release)}</span></div>
  </div>`;
}

const meta = (...parts) => parts.filter(Boolean).map(esc).join('  ·  ');

function leadRow(c) {
  const isNew = c.stage === 'new';
  const due = followupDue(c);
  const heat = isNew ? leadHeat(c, state.cfg.alertMin) : due ? 'late' : '';
  let line;
  if (isNew) line = timerChip(c);
  else if (c.stage === 'lost') line = `<span class="tag">לא נסגר</span>${c.lost_reason ? ` <span class="small">${esc(c.lost_reason)}</span>` : ''}`;
  else {
    const tag = `<span class="tag ${c.stage === 'quoted' ? 'blue' : 'amber'}">${STAGES[c.stage]}${c.stage === 'quoted' && c.amount ? ' ' + money(c.amount) : ''}</span>`;
    const fu = c.followup_at ? `<span class="small ${due ? 'late-tx' : ''}">לחזור ${esc(fmtMoment(c.followup_at))}</span>` : `<span class="small">פנה ${ago(c.entered_at)}</span>`;
    line = tag + ' ' + fu;
  }
  return `<div class="row ${heat === 'late' || heat === 'warm' ? heat : ''}" role="button" tabindex="0" data-act="open" data-id="${c.id}">
    ${avatar(c)}<div class="main"><div class="t">${who(c)}</div><div class="chipline">${line}</div>${c.problem || c.source ? `<div class="m">${meta(c.problem, c.source)}</div>` : ''}</div>
    ${isOpen(c) ? quick(c) : ''}
  </div>`;
}

function clientRow(c, { showOwed } = {}) {
  const o = owed(c);
  const p = paid(c);
  let right = '';
  if (showOwed || o > 0) {
    const d = owedDays(c);
    right = `<div class="big ${d > 0 ? 'late-tx' : ''}">${money(o)}</div><div class="small">${d > 0 ? 'חייב כבר ' + plural(d, 'יום', 'ימים') : p > 0 ? 'שילם ' + money(p) : c.released_on ? 'עוד לא שילם' : 'ישלם בשחרור'}</div>`;
  } else if (isDone(c)) right = '<span class="tag green">הושלם</span>';
  else if (!(+c.amount > 0)) right = '<span class="tag">בלי מחיר</span>';
  else right = '<span class="tag green">שולם</span>';
  return `<div class="row" role="button" tabindex="0" data-act="open" data-id="${c.id}">
    ${avatar(c)}<div class="main"><div class="t">${who(c)}</div><div class="m">${meta(c.problem, c.amount ? 'עסקה ' + money(c.amount) : '')}</div></div>
    <div class="end">${right}</div>
    ${trackHtml(c)}
  </div>`;
}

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

// A section heading for blocks that are not lists of people.
const secHead = (title, ic) =>
  `<div class="sec-h">${ic ? `<span class="ico ${ic[1]}">${icon(ic[0], 'xs')}</span>` : ''}<h2>${title}</h2></div>`;

// ---------- היום ----------

export function todayData() {
  const all = visible();
  const now = Date.now();
  const waiting = all.filter((c) => c.stage === 'new').sort((a, b) => a.entered_at.localeCompare(b.entered_at));
  const followups = all.filter((c) => followupDue(c, now)).sort((a, b) => a.followup_at.localeCompare(b.followup_at));
  const releases = all
    .filter((c) => isWon(c) && !c.released_on && c.release && daysUntil(c.release) <= state.cfg.remindDays)
    .sort((a, b) => a.release.localeCompare(b.release));
  const collect = all.filter((c) => owedDueDay(c)).sort((a, b) => owedDays(b) - owedDays(a) || owed(b) - owed(a));
  return { waiting, followups, releases, collect };
}

export function urgentCount() {
  const d = todayData();
  const late = d.waiting.filter((c) => leadHeat(c, state.cfg.alertMin) === 'late').length;
  return late + d.followups.length + d.releases.filter((c) => daysUntil(c.release) <= 0).length;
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
  if (d.followups.length) {
    const n = d.followups.length;
    return { say: n === 1 ? 'לקוח אחד מחכה שתחזור אליו.' : n + ' לקוחות מחכים שתחזור אליהם.', go: d.followups[0], goLabel: 'לכרטיס של ' + who(d.followups[0]) };
  }
  if (d.releases.length) {
    const n = d.releases.length;
    const late = d.releases.filter((c) => daysUntil(c.release) < 0).length;
    const say = late
      ? late === 1 ? 'שחרור אחד עבר את התאריך. כדאי לבדוק מה קורה איתו.' : late + ' שחרורים עברו את התאריך. כדאי לבדוק מה קורה איתם.'
      : n === 1 ? 'שחרור אחד מגיע היום או מחר.' : n + ' שחרורים מגיעים היום ומחר.';
    return { say, go: d.releases[0], goLabel: 'לכרטיס של ' + who(d.releases[0]) };
  }
  if (collectSum) return { say: `יש ${money(collectSum)} לגבות מלקוחות שכבר שוחררו.`, go: d.collect[0], goLabel: 'לכרטיס של ' + who(d.collect[0]) };
  return { say: 'הכל מטופל. אין משהו דחוף עכשיו.' };
}

export function todayView() {
  const d = todayData();
  const collectSum = d.collect.reduce((s, c) => s + owed(c), 0);
  const lateLeads = d.waiting.filter((c) => leadHeat(c, state.cfg.alertMin) === 'late').length;
  const h = heroLine(d, collectSum);
  const hero = `<section class="hero">
    <div class="hi">${greeting()}, ${esc(fmtDay(today(), true))}</div>
    <p class="say">${h.say}</p>
    ${h.go ? `<button class="go" data-act="open" data-id="${h.go.id}">${h.goLabel}${icon('arrow', 'xs')}</button>` : ''}
    <div class="kpis">
      <button data-act="tab" data-tab="leads" class="${lateLeads ? 'hot' : ''}"><span class="v">${d.waiting.length}</span><span class="k">מחכים לתשובה</span></button>
      <button data-act="tab" data-tab="clients"><span class="v">${d.releases.length}</span><span class="k">שחרורים קרובים</span></button>
      <button data-act="tab" data-tab="money" class="${collectSum ? 'hot' : ''}"><span class="v">${money(collectSum)}</span><span class="k">לגבות עכשיו</span></button>
    </div>
  </section>`;

  const people =
    section('מחכים לתשובה', d.waiting.map(leadRow), '', ['clock', 'red']) +
    section('לחזור אליהם', d.followups.map(leadRow), '', ['bell', 'amber']);
  const accounts =
    section('שחרורים', d.releases.map((c) => clientRow(c)), '', ['calendar', 'blue']) +
    section('לגבות', d.collect.map((c) => clientRow(c, { showOwed: true })), '', ['coin', 'green']);

  return (
    header('היום') +
    hero +
    (cols(people, accounts) ||
      `<div class="sec list empty"><b>אין משהו דחוף עכשיו</b>פנייה חדשה נכנסה? לחץ על "פנייה חדשה".</div>`)
  );
}

// ---------- פניות ----------

export function leadsView(filter) {
  const all = visible().filter((c) => !isWon(c));
  const counts = { open: 0, new: 0, talking: 0, quoted: 0, lost: 0 };
  for (const c of all) {
    counts[c.stage]++;
    if (isOpen(c)) counts.open++;
  }
  const lateNew = all.some((c) => c.stage === 'new' && leadHeat(c, state.cfg.alertMin) === 'late');
  const filters =
    tally(
      'leads',
      [['open', 'פתוחות', counts.open], ['new', 'מחכות לתשובה', counts.new, lateNew], ['talking', 'בשיחה', counts.talking], ['quoted', 'הצעת מחיר', counts.quoted]],
      filter
    ) +
    `<div class="tally-foot"><button class="pill ${filter === 'lost' ? 'on' : ''}" data-act="filter" data-k="leads" data-v="lost" aria-pressed="${filter === 'lost'}">לא נסגרו<span class="c">${counts.lost}</span></button></div>`;
  let list = all.filter((c) => (filter === 'open' ? isOpen(c) : c.stage === filter));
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
  // All open leads: the ones nobody answered yet, beside the ones already in progress.
  const body =
    filter === 'open'
      ? cols(
          section('מחכות לתשובה', list.filter((c) => c.stage === 'new').map(leadRow), '', ['clock', 'red']),
          section('בטיפול', list.filter((c) => c.stage !== 'new').map(leadRow), '', ['bell', 'amber'])
        )
      : `<div class="sec list">${list.map(leadRow).join('')}</div>`;
  return (
    header('פניות', counts.new ? plural(counts.new, 'פנייה אחת מחכה לתשובה', 'פניות מחכות לתשובה') : 'כל הפניות טופלו') +
    filters +
    (list.length ? body : `<div class="sec list empty">${empty}</div>`)
  );
}

// ---------- לקוחות ----------

export function clientsView(filter, q) {
  let all = visible().filter(isWon);
  const counts = {
    process: all.filter((c) => !c.released_on).length,
    owed: all.filter((c) => owed(c) > 0).length,
    done: all.filter(isDone).length,
    all: all.length,
  };
  const overdue = all.some((c) => owedDueDay(c));
  const filters = tally(
    'clients',
    [['process', 'ממתינים לשחרור', counts.process], ['owed', 'חייבים', counts.owed, overdue], ['done', 'הושלמו', counts.done], ['all', 'כולם', counts.all]],
    filter
  );
  let list = all.filter((c) =>
    filter === 'process' ? !c.released_on : filter === 'owed' ? owed(c) > 0 : filter === 'done' ? isDone(c) : true
  );
  if (q) {
    const s = q.trim().toLowerCase();
    const digits = s.replace(/\D/g, '');
    list = visible().filter(
      (c) => (c.name || '').toLowerCase().includes(s) || (digits.length >= 3 && (c.phone || '').replace(/\D/g, '').includes(digits))
    );
  }
  list.sort((a, b) =>
    filter === 'process'
      ? (a.release || '9').localeCompare(b.release || '9')
      : filter === 'owed'
      ? owedDays(b) - owedDays(a) || owed(b) - owed(a)
      : (b.closed_at || '').localeCompare(a.closed_at || '')
  );
  const rows = list.map((c) => (isWon(c) ? clientRow(c) : leadRow(c)));
  let body = `<div class="sec list">${rows.join('')}</div>`;
  if (!q && filter === 'process') {
    // Grouped by when the account should come back, so a late one cannot hide in the list.
    const left = (c) => (c.release ? daysUntil(c.release) : null);
    const group = (test) => list.filter((c) => test(left(c))).map((c) => clientRow(c));
    body =
      section('עבר תאריך השחרור', group((d) => d !== null && d < 0), '', ['clock', 'red']) +
      section('משתחררים השבוע', group((d) => d !== null && d >= 0 && d <= 7), '', ['unlock', 'blue']) +
      section('בהמשך', group((d) => d !== null && d > 7), '', ['calendar', 'grey']) +
      section('בלי תאריך שחרור', group((d) => d === null), '', ['edit', 'grey']);
  } else if (!q && filter === 'owed') {
    body =
      section('חייבים לך עכשיו', list.filter((c) => owedDueDay(c)).map((c) => clientRow(c, { showOwed: true })), '', ['coin', 'red']) +
      section('ישלמו בשחרור', list.filter((c) => !owedDueDay(c)).map((c) => clientRow(c, { showOwed: true })), '', ['calendar', 'blue']);
  }
  return (
    header('לקוחות', plural(counts.process, 'לקוח אחד ממתין לשחרור', 'לקוחות ממתינים לשחרור')) +
    `<div class="searchbox">${icon('search', 'sm')}<input class="search" type="search" placeholder="חיפוש לפי שם או טלפון" value="${esc(q || '')}" data-input="q" aria-label="חיפוש"></div>` +
    (q ? '' : filters) +
    (rows.length ? body : `<div class="sec list empty">${q ? 'לא נמצא לקוח בשם או בטלפון הזה.' : 'אין כאן לקוחות כרגע.'}</div>`)
  );
}

// ---------- כסף ----------

export function moneyView() {
  const all = visible();
  const won = all.filter(isWon);
  const m = monthKey(today());
  const pays = won.flatMap((c) => (c.payments || []).map((p) => ({ ...p, c })));
  const thisMonth = pays.filter((p) => monthKey(p.day) === m).reduce((s, p) => s + p.amount, 0);
  const prevKey = monthKey(addDays(m + '-01', -1));
  const lastMonth = pays.filter((p) => monthKey(p.day) === prevKey).reduce((s, p) => s + p.amount, 0);
  const owedAll = won.reduce((s, c) => s + owed(c), 0);
  const due = won.filter((c) => owedDueDay(c));
  const dueSum = due.reduce((s, c) => s + owed(c), 0);
  const upcoming = won.filter((c) => owed(c) > 0 && !owedDueDay(c)).sort((a, b) => (a.release || '9').localeCompare(b.release || '9'));
  due.sort((a, b) => owedDays(b) - owedDays(a) || owed(b) - owed(a));
  const recent = pays.sort((a, b) => b.day.localeCompare(a.day)).slice(0, 12);

  // Who owes comes first; the bar splits all unpaid money into "owed now" and "comes in at release".
  const later = owedAll - dueSum;
  const nowPct = owedAll ? Math.round((dueSum / owedAll) * 100) : 0;
  const split = owedAll
    ? `<div class="split" aria-hidden="true">${dueSum ? `<i class="now" style="width:${nowPct}%"></i>` : ''}${later ? `<i class="later" style="width:${100 - nowPct}%"></i>` : ''}</div>
      <div class="legend"><span><i class="sw now"></i>עכשיו <b>${money(dueSum)}</b></span><span><i class="sw later"></i>בשחרור <b>${money(later)}</b> · ${plural(upcoming.length, 'לקוח אחד', 'לקוחות')}</span><span>סך הכל פתוח <b>${money(owedAll)}</b></span></div>`
    : '';
  const stats = `<div class="mtop">
    <div class="mcard">
      <div class="k">חייבים לך עכשיו</div>
      <div class="v ${dueSum ? 'late-tx' : ''}">${money(dueSum)}</div>
      <div class="d">${due.length ? plural(due.length, 'לקוח אחד שכבר שוחרר ועוד לא שילם', 'לקוחות שכבר שוחררו ועוד לא שילמו') : 'אף לקוח משוחרר לא חייב לך כרגע'}</div>
      ${split}
    </div>
    <div class="mcard">
      <div class="k">נכנס החודש</div>
      <div class="v">${money(thisMonth)}</div>
      <div class="d">חודש שעבר: ${money(lastMonth)}</div>
    </div>
  </div>`;

  const payRows = recent.map(
    (p) => `<div class="row" role="button" tabindex="0" data-act="open" data-id="${p.c.id}">
      ${avatar(p.c)}<div class="main"><div class="t">${who(p.c)}</div><div class="m">${esc(fmtDay(p.day))}${p.note ? '  ·  ' + esc(p.note) : ''}</div></div>
      <div class="end big ok-tx">${money(p.amount)}</div></div>`
  );
  return (
    header('כסף', 'מי חייב, כמה ומאיזה יום') +
    stats +
    cols(
      section('חייבים לך עכשיו', due.map((c) => clientRow(c, { showOwed: true })), '', ['coin', 'red']) +
        section('ישלמו בשחרור', upcoming.map((c) => clientRow(c, { showOwed: true })), '', ['calendar', 'blue']),
      section('תשלומים אחרונים', payRows, '', ['check', 'green'])
    ) +
    (!due.length && !upcoming.length && !recent.length ? `<div class="sec list empty"><b>אין עדיין תשלומים</b>כשתסגור עסקה ותרשום תשלום, הוא יופיע כאן.</div>` : '')
  );
}

// ---------- מספרים ----------

function periodRange(period) {
  const t = today();
  if (period === 'month') return [monthKey(t) + '-01', t, 'החודש'];
  if (period === 'prev') {
    const end = addDays(monthKey(t) + '-01', -1);
    return [monthKey(end) + '-01', end, 'חודש שעבר'];
  }
  if (period === '90') return [addDays(t, -89), t, '90 הימים האחרונים'];
  return ['2000-01-01', t, 'מההתחלה'];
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
  const [from, to, label] = periodRange(period);
  const inRange = (day) => day && day >= from && day <= to;
  const all = visible();
  // Leads that came in during the period, and what became of them.
  const cohort = all.filter((c) => inRange(dayOf(c.entered_at)) && !c.legacy);
  const contacted = cohort.filter((c) => c.first_contact_at);
  const quoted = cohort.filter((c) => c.quoted_at || isWon(c));
  const wonC = cohort.filter(isWon);
  const lostC = cohort.filter((c) => c.stage === 'lost');
  const closedIn = all.filter((c) => isWon(c) && inRange(dayOf(c.closed_at)));
  const income = all.flatMap((c) => c.payments || []).filter((p) => inRange(p.day)).reduce((s, p) => s + p.amount, 0);
  const dealValue = closedIn.reduce((s, c) => s + (+c.amount || 0), 0);
  // Deals whose price was never written down would drag the average toward zero.
  const priced = closedIn.filter((c) => +c.amount > 0);
  const response = median(contacted.map((c) => minutesSince(c.entered_at, new Date(c.first_contact_at).getTime())));
  // A release date that was only estimated (e.g. brought in from a sheet) is left out.
  const releasedIn = all.filter((c) => c.released_on && inRange(c.released_on) && !c.release_approx);
  // Clients brought in from a sheet of closed deals only: real deals, but not leads.
  const importedIn = all.filter((c) => c.imported_from && inRange(dayOf(c.entered_at)));
  const toRelease = median(releasedIn.map((c) => daysBetween(c.blocked_on || dayOf(c.closed_at), c.released_on)).filter((n) => n >= 0));

  const seg = [['month', 'החודש'], ['prev', 'חודש שעבר'], ['90', '90 יום'], ['all', 'הכל']]
    .map(([k, l]) => `<button class="${period === k ? 'on' : ''}" data-act="filter" data-k="numbers" data-v="${k}">${l}</button>`)
    .join('');

  const stats = `<div class="band">
    <div class="cell"><div class="v">${cohort.length}</div><div class="k">פניות נכנסו</div></div>
    <div class="cell"><div class="v">${cohort.length ? pct(wonC.length, cohort.length) + '%' : '—'}</div><div class="k">נסגרו מתוכן</div><div class="d">${cohort.length || !closedIn.length ? wonC.length + ' עסקאות' : plural(closedIn.length, 'עסקה אחת נסגרה', 'עסקאות נסגרו')}</div></div>
    <div class="cell"><div class="v">${money(income)}</div><div class="k">נכנס לקופה</div><div class="d">עסקאות שנסגרו: ${money(dealValue)}</div></div>
    <div class="cell"><div class="v">${priced.length ? money(dealValue / priced.length) : '—'}</div><div class="k">עסקה ממוצעת</div>${priced.length < closedIn.length ? `<div class="d">${plural(closedIn.length - priced.length, 'עסקה אחת בלי מחיר', 'עסקאות בלי מחיר')}</div>` : ''}</div>
    <div class="cell"><div class="v">${fmtMinutes(response)}</div><div class="k">זמן תגובה (חציון)</div><div class="d">מהפנייה ועד שיצרת קשר</div></div>
    <div class="cell"><div class="v">${toRelease === null ? '—' : Math.round(toRelease) + ' ימים'}</div><div class="k">עד שחרור (חציון)</div><div class="d">${plural(releasedIn.length, 'שחרור אחד', 'שחרורים')}</div></div>
  </div>`;

  const step = (lbl, n) => `<div class="fstep"><div class="lbl"><span>${lbl}</span><b>${n}${cohort.length ? ' (' + pct(n, cohort.length) + '%)' : ''}</b></div><div class="fbar"><i style="width:${pct(n, cohort.length)}%"></i></div></div>`;
  const funnel = cohort.length
    ? `<section class="sec">${secHead('מה קרה לפניות', ['inbox', 'blue'])}<div class="funnel">
        ${step('נכנסו', cohort.length)}${step('דיברת איתם', contacted.length)}${step('קיבלו הצעת מחיר', quoted.length)}${step('נסגרו', wonC.length)}
      </div>${lostC.length ? `<p class="note">${plural(lostC.length, 'פנייה אחת לא נסגרה', 'פניות לא נסגרו')}: ${reasonSummary(lostC)}</p>` : ''}</section>`
    : importedIn.length
      ? `<div class="sec list empty"><b>לא נרשמו פניות באפליקציה ב${label}</b>${plural(importedIn.length, 'לקוח אחד נכנס', 'לקוחות נכנסו')} מהטבלה "${esc(importedIn[0].imported_from)}". בטבלה יש רק מי שכבר סגר, ולכן אין כאן אחוז סגירה או זמן תגובה.</div>`
      : `<div class="sec list empty"><b>אין פניות ב${label}</b>כשתרשום פניות, תראה כאן כמה נסגרו ומאיפה הן הגיעו.</div>`;

  return (
    header('מספרים', label) +
    `<div class="seg">${seg}</div>` +
    stats +
    cols(funnel + incomeBars(all), breakdown('לפי מקור', cohort, 'source', SOURCES, ['people', 'blue']) + breakdown('לפי סוג בעיה', cohort, 'problem', PROBLEMS, ['unlock', 'blue']))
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
    <thead><tr><th></th><th class="n">פניות</th><th class="n">נסגרו</th><th class="n">אחוז</th><th class="n">שווי</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function incomeBars(all) {
  const months = [];
  let k = monthKey(today());
  for (let i = 0; i < 6; i++) {
    months.unshift(k);
    k = monthKey(addDays(k + '-01', -1));
  }
  const sums = Object.fromEntries(months.map((m) => [m, 0]));
  for (const c of all) for (const p of c.payments || []) if (sums[monthKey(p.day)] !== undefined) sums[monthKey(p.day)] += p.amount;
  const max = Math.max(1, ...Object.values(sums));
  const cur = monthKey(today());
  const bars = months
    .map((m) => `<div class="b ${m === cur ? 'cur' : ''}"><em>${sums[m] ? Math.round(sums[m] / 100) / 10 + 'K' : ''}</em><i style="height:${Math.round((sums[m] / max) * 100)}%"></i><span>${monthName(m)}</span></div>`)
    .join('');
  return `<section class="sec">${secHead('הכנסות לפי חודש', ['coin', 'green'])}<div class="list"><div class="bars">${bars}</div><p class="note" style="margin:8px 14px 12px">לפי יום התשלום, באלפי שקלים</p></div></section>`;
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

// ---------- Case card ----------

function responded(c) {
  const t = since(c.entered_at, new Date(c.first_contact_at).getTime());
  return t === 'עכשיו' ? 'יצרת קשר מיד' : 'יצרת קשר אחרי ' + t;
}

export function caseSheet(c) {
  const o = owed(c);
  const p = paid(c);
  let hero = '';
  if (c.stage === 'new') {
    hero = `<div class="hero-line">נכנס <b>${ago(c.entered_at)}</b>, ועוד לא יצרת קשר.</div>`;
  } else if (isOpen(c)) {
    hero = `<div class="hero-line">נכנס <b>${ago(c.entered_at)}</b>${c.first_contact_at ? ', ' + responded(c) : ''}.</div>`;
  } else if (isWon(c)) {
    const t = track(c);
    const parts = [];
    if (c.closed_at) {
      const n = Math.max(0, daysBetween(dayOf(c.closed_at), today()));
      parts.push(n === 0 ? 'נסגר <b>היום</b>' : n === 1 ? 'נסגר <b>אתמול</b>' : `נסגר לפני <b>${n} ימים</b>`);
    }
    if (t && !t.done) parts.push(t.late ? `<span class="late-tx">השחרור באיחור של ${plural(-t.left, 'יום', 'ימים')}</span>` : t.left === 0 ? 'משתחרר היום' : `נשארו <b>${plural(t.left, 'יום', 'ימים')}</b> לשחרור`);
    hero = `<div class="hero-line">${parts.join(', ')}.</div>` +
      (o > 0
        ? `<div class="hero-line">${owedDays(c) > 0 ? `<span class="late-tx">חייב <b>${money(o)}</b> כבר ${plural(owedDays(c), 'יום', 'ימים')}</span>` : `נשאר לשלם <b>${money(o)}</b>${c.released_on ? '' : ' בשחרור'}`}${p ? ` (שילם ${money(p)})` : ''}.</div>`
        : c.amount ? `<div class="hero-line ok-tx">שולם במלואו: ${money(p)}.</div>` : '<div class="hero-line">עוד לא נרשם מחיר לעסקה.</div>') +
      trackHtml(c);
  } else if (c.stage === 'lost') {
    hero = `<div class="hero-line">לא נסגר${c.lost_reason ? ': ' + esc(c.lost_reason) : ''}.</div>`;
  }

  const contact = c.phone
    ? `<div class="actions"><button class="btn wa" data-act="wa" data-id="${c.id}">${icon('wa', 'sm')}וואטסאפ</button><button class="btn" data-act="call" data-id="${c.id}">${icon('phone', 'sm')}חיוג</button></div>`
    : '';

  let flow = '';
  if (isOpen(c) || c.stage === 'lost') {
    const st = ['new', 'talking', 'quoted']
      .map((s) => `<button class="${c.stage === s ? 'on' : ''}" data-act="stage" data-id="${c.id}" data-v="${s}">${STAGES[s]}</button>`)
      .join('');
    flow = `<div class="stagebar" style="grid-template-columns:repeat(3,1fr)">${st}</div>
      <div class="actions"><button class="btn primary" data-act="win" data-id="${c.id}">${icon('check', 'sm')}נסגר</button><button class="btn" data-act="lose" data-id="${c.id}">לא נסגר</button></div>`;
    if (isOpen(c) && c.stage !== 'new') {
      const fu = [['1h', 'בעוד שעה'], ['eve', 'הערב'], ['tmr', 'מחר בבוקר'], ['3d', 'בעוד 3 ימים']]
        .map(([k, l]) => `<button class="chip" data-act="followup" data-id="${c.id}" data-v="${k}">${l}</button>`)
        .join('');
      flow += `<div class="card"><h4>להזכיר לי לחזור אליו${c.followup_at ? ` (כרגע: ${esc(fmtMoment(c.followup_at))})` : ''}</h4><div class="chips">${fu}${c.followup_at ? `<button class="chip" data-act="followup" data-id="${c.id}" data-v="none">בלי תזכורת</button>` : ''}</div></div>`;
    }
  } else if (isWon(c)) {
    flow = `<div class="actions">
      ${!(+c.amount > 0) ? `<button class="btn primary" data-act="pay" data-id="${c.id}">מחיר ותשלום</button>` : o > 0 ? `<button class="btn primary" data-act="pay" data-id="${c.id}">קיבלתי תשלום</button>` : ''}
      ${!c.released_on ? `<button class="btn" data-act="released" data-id="${c.id}">${icon('check', 'sm')}שוחרר</button>` : ''}
    </div>`;
  }

  const kv = [
    ['טלפון', c.phone ? `<a href="tel:${esc(c.phone)}" dir="ltr">${esc(fmtPhone(c.phone))}</a>` : ''],
    ['בעיה', esc(c.problem)],
    ['מקור', esc(c.source)],
    ['פנה דרך', esc(c.channel)],
    ['מחיר', c.amount ? money(c.amount) : ''],
    ['שולם', isWon(c) && c.amount ? money(p) : ''],
    ['נשאר לשלם', isWon(c) && c.amount ? money(o) : ''],
    ['נחסם', c.blocked_on ? fmtDay(c.blocked_on) : ''],
    ['צפי שחרור', c.release ? fmtDay(c.release) + (c.released_on ? '' : ' (' + relDay(c.release) + ')') : ''],
    ['שוחרר', c.released_on ? fmtDay(c.released_on) : ''],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`)
    .join('');

  const pays = (c.payments || []).length
    ? `<div class="card"><h4>תשלומים</h4><dl class="kv">${c.payments
        .map((x) => `<dt>${fmtDay(x.day)}</dt><dd>${money(x.amount)}${x.note ? ' · ' + esc(x.note) : ''} <button class="link small" data-act="unpay" data-id="${c.id}" data-p="${x.id}" style="color:var(--faint)">מחיקה</button></dd>`)
        .join('')}</dl></div>`
    : '';

  const log = (c.log || []).slice(0, 30).map((l) => `<li><span class="x">${esc(l.text)}</span><span class="w">${esc(fmtMoment(l.at))}</span></li>`).join('');

  return `<div class="grab"></div>
    <div class="sheet-h">${avatar(c)}<h3>${who(c)}</h3><button class="iconbtn" data-act="edit" data-id="${c.id}" aria-label="עריכת פרטים">${icon('edit')}</button><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div><span class="tag ${isWon(c) ? 'green' : c.stage === 'lost' ? '' : 'blue'}">${STAGES[c.stage]}</span> ${c.stage === 'new' ? timerChip(c) : ''}</div>
    ${hero}${contact}${flow}
    ${kv ? `<div class="card"><h4>פרטים</h4><dl class="kv">${kv}</dl>${!c.problem || !c.source ? `<button class="btn ghost" style="margin-top:10px;width:100%" data-act="edit" data-id="${c.id}">להשלים פרטים חסרים</button>` : ''}</div>` : `<div class="card"><button class="btn" style="width:100%" data-act="edit" data-id="${c.id}">להוסיף פרטים</button></div>`}
    ${pays}
    <div class="card"><h4>הערות</h4><textarea class="input" data-note="${c.id}" placeholder="מה סיכמתם, מה חסר, כל דבר שחשוב לזכור">${esc(c.notes)}</textarea></div>
    <div class="card"><h4>מה קרה עד עכשיו</h4><ul class="timeline">${log}</ul></div>
    <div class="actions"><button class="btn danger ghost" data-act="delete" data-id="${c.id}">מחיקת ${isWon(c) ? 'הלקוח' : 'הפנייה'}</button></div>`;
}

// ---------- Forms ----------

const chips = (group, options, current) =>
  `<div class="chips">${options.map((o) => `<button type="button" class="chip ${current === o ? 'on' : ''}" data-act="pick" data-g="${group}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;

export function newLeadSheet(d) {
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>פנייה חדשה</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <button class="paste" data-act="paste">${icon('clip', 'sm')}הדבקה מוואטסאפ</button>
    <p class="hint">העתק בוואטסאפ את המספר או את ההודעה, ולחץ כאן. המספר, השם וסוג הבעיה יתמלאו לבד.</p>
    ${d.found ? `<div class="found">${esc(d.found)}</div>` : ''}
    <div class="field"><label for="f_phone">טלפון</label><input id="f_phone" class="input big" type="tel" inputmode="tel" autocomplete="off" data-draft="phone" value="${esc(d.phone || '')}" placeholder="050-0000000"></div>
    <div data-live="dup">${d.dup ? `<div class="warnbox">המספר הזה כבר קיים: ${esc(d.dup)}. <button class="link" data-act="open" data-id="${d.dupId}" style="color:inherit;font-weight:600;text-decoration:underline">לפתוח אותו</button></div>` : ''}</div>
    <div class="field"><label for="f_name">שם (לא חובה)</label><input id="f_name" class="input" data-draft="name" value="${esc(d.name || '')}" autocomplete="off"></div>
    <div class="field"><label>פנה דרך</label>${chips('channel', CHANNELS, d.channel)}</div>
    <div class="field"><label>מאיפה הגיע</label>${chips('source', SOURCES, d.source)}</div>
    <div class="field"><label>מה הבעיה</label>${chips('problem', PROBLEMS, d.problem)}</div>
    <div class="field"><label>מה המצב</label>${chips('state', ['פנייה חדשה, עוד לא דיברנו', 'כבר דיברנו', 'כבר סגרנו'], d.state || 'פנייה חדשה, עוד לא דיברנו')}</div>
    ${d.message ? `<div class="field"><label>ההודעה שלו</label><textarea class="input" data-draft="message">${esc(d.message)}</textarea></div>` : ''}
    <div class="sticky-save" data-live="save"><button class="btn primary" data-act="saveLead" ${!(d.phone || d.name) ? 'disabled' : ''}>${d.state === 'כבר סגרנו' ? 'המשך לסגירה' : 'שמירה'}</button></div>`;
}

export function winSheet(c, d) {
  const release = releaseFrom(d.blocked_on, d.days);
  const halves = d.amount ? [['0', 'עוד לא שילם'], [String(Math.round(d.amount / 2)), 'חצי: ' + money(d.amount / 2)], [String(d.amount), 'הכל: ' + money(d.amount)]] : [];
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>סגירת עסקה</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="sub" style="color:var(--muted)">${who(c)}${c.problem ? ', ' + esc(c.problem) : ''}</div>
    <div class="field"><label for="w_amount">מחיר שסגרתם ₪</label><input id="w_amount" class="input big" type="number" inputmode="numeric" data-draft="amount" value="${d.amount || ''}"></div>
    <div class="field"><label>כמה שילם עכשיו</label><div data-live="paid">${halves.length ? `<div class="chips">${halves.map(([v, l]) => `<button type="button" class="chip ${String(d.paidNow ?? '0') === v ? 'on' : ''}" data-act="pick" data-g="paidNow" data-v="${v}">${l}</button>`).join('')}</div>` : ''}</div>
      <input class="input" style="margin-top:8px" type="number" inputmode="numeric" data-draft="paidNow" value="${d.paidNow && d.paidNow !== '0' ? d.paidNow : ''}" placeholder="סכום אחר"></div>
    <div class="two">
      <div class="field"><label for="w_block">יום החסימה</label><input id="w_block" class="input" type="date" data-draft="blocked_on" value="${esc(d.blocked_on || '')}"></div>
      <div class="field"><label for="w_days">ימים עד שחרור</label><input id="w_days" class="input" type="number" inputmode="numeric" data-draft="days" value="${esc(d.days ?? '')}"></div>
    </div>
    <p class="hint" data-live="rel">${release ? 'צפי שחרור: <b>' + fmtDay(release, true) + '</b>' : 'בלי יום חסימה אין צפי שחרור. אפשר להוסיף אחר כך.'}</p>
    <div class="sticky-save" data-live="save"><button class="btn primary" data-act="saveWin" data-id="${c.id}" ${!d.amount ? 'disabled' : ''}>סגירת העסקה</button></div>`;
}

export function loseSheet(c) {
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>למה לא נסגר?</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="sub" style="color:var(--muted)">${who(c)}</div>
    <div class="field"><div class="chips">${LOST_REASONS.map((r) => `<button class="chip" data-act="saveLose" data-id="${c.id}" data-v="${esc(r)}">${esc(r)}</button>`).join('')}</div></div>
    <p class="hint">הסיבות מצטברות במסך המספרים, כדי שתראה מה מפיל עסקאות.</p>`;
}

// One sheet for both cases: a deal with no price yet gets the price and what was paid so far
// together; a priced deal just records the next payment. The totals update while typing.
export function paySheet(c, d) {
  const needPrice = !!d.needPrice;
  const price = needPrice ? +d.price || 0 : +c.amount || 0;
  const before = paid(c);
  const now = +d.amount || 0;
  const left = Math.max(0, price - before - now);
  const canSave = needPrice ? price > 0 : now > 0;
  const sum = price
    ? `<div class="card" data-live="sum"><dl class="kv"><dt>מחיר</dt><dd>${money(price)}</dd><dt>שולם</dt><dd>${money(before + now)}</dd><dt>נשאר לשלם</dt><dd><b>${money(left)}</b></dd></dl></div>`
    : '<div class="card" data-live="sum"><p class="hint" style="margin:0">כתוב את המחיר, ותראה כאן כמה נשאר לשלם.</p></div>';
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>${needPrice ? 'מחיר ותשלום' : 'קיבלתי תשלום'}</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="sub" style="color:var(--muted)">${who(c)}${c.problem ? ', ' + esc(c.problem) : ''}</div>
    ${needPrice ? `<div class="field"><label for="p_price">מחיר העסקה ₪</label><input id="p_price" class="input big" type="number" inputmode="numeric" data-draft="price" value="${esc(d.price ?? '')}"></div>` : ''}
    <div class="field"><label for="p_amount">${needPrice ? 'כמה שילם עד עכשיו ₪' : 'כמה שילם עכשיו ₪'}</label><input id="p_amount" class="input${needPrice ? '' : ' big'}" type="number" inputmode="numeric" data-draft="amount" value="${esc(d.amount ?? '')}"${needPrice ? ' placeholder="ריק אם עוד לא שילם"' : ''}></div>
    <div class="field"><label for="p_day">תאריך התשלום</label><input id="p_day" class="input" type="date" data-draft="day" value="${esc(d.day || today())}"></div>
    <div class="field"><label>איך שילם</label>${chips('note', ['ביט', 'העברה', 'מזומן', 'אשראי', 'פייבוקס'], d.note)}</div>
    ${sum}
    <div class="sticky-save" data-live="save"><button class="btn primary" data-act="savePay" data-id="${c.id}" ${canSave ? '' : 'disabled'}>${needPrice ? 'שמירה' : 'רישום התשלום'}</button></div>`;
}

export function editSheet(c, d) {
  const won = isWon(c);
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>עריכת פרטים</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="field"><label for="e_name">שם</label><input id="e_name" class="input" data-draft="name" value="${esc(d.name || '')}"></div>
    <div class="field"><label for="e_phone">טלפון</label><input id="e_phone" class="input" type="tel" dir="ltr" data-draft="phone" value="${esc(d.phone || '')}"></div>
    <div class="field"><label>מה הבעיה</label>${chips('problem', PROBLEMS, d.problem)}</div>
    <div class="field"><label>מאיפה הגיע</label>${chips('source', SOURCES, d.source)}</div>
    <div class="field"><label>פנה דרך</label>${chips('channel', CHANNELS, d.channel)}</div>
    <div class="field"><label for="e_amount">מחיר ₪</label><input id="e_amount" class="input" type="number" inputmode="numeric" data-draft="amount" value="${esc(d.amount || '')}"></div>
    ${won ? `<div class="two">
      <div class="field"><label for="e_block">יום החסימה</label><input id="e_block" class="input" type="date" data-draft="blocked_on" value="${esc(d.blocked_on || '')}"></div>
      <div class="field"><label for="e_rel">צפי שחרור</label><input id="e_rel" class="input" type="date" data-draft="release" value="${esc(d.release || '')}"></div>
    </div>
    <div class="field"><label for="e_released">שוחרר בפועל</label><input id="e_released" class="input" type="date" data-draft="released_on" value="${esc(d.released_on || '')}"></div>` : ''}
    <div class="field"><label for="e_entered">מתי פנה</label><input id="e_entered" class="input" type="datetime-local" data-draft="entered_local" value="${esc(d.entered_local || '')}"></div>
    <div class="sticky-save"><button class="btn primary" data-act="saveEdit" data-id="${c.id}">שמירת השינויים</button></div>`;
}

export function waSheet(c, templates) {
  return `<div class="grab"></div>
    <div class="sheet-h"><h3>הודעה ל${who(c)}</h3><button class="iconbtn" data-act="close" aria-label="סגירה">${icon('close')}</button></div>
    <div class="list sec" style="margin-top:8px">${templates
      .map((t, i) => `<button class="row" data-act="sendWa" data-id="${c.id}" data-i="${i}"><div class="main"><div class="t">${esc(t.label)}</div><div class="m" style="white-space:normal">${esc(t.text)}</div></div></button>`)
      .join('')}</div>`;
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
        ? `${login}<div class="actions"><button class="btn" data-act="syncNow">לסנכרן עכשיו</button><button class="btn" data-act="copyConnect">קישור לחיבור טלפון</button></div>`
        : `<div class="field"><label for="s_code">קוד חיבור</label><input id="s_code" class="input" dir="ltr" data-draft="code" placeholder="הדבק כאן את קישור החיבור"></div><div class="actions"><button class="btn primary" data-act="connect">חיבור</button></div>`}
    </div>
    <div class="card"><h4>זמנים</h4>
      <div class="field" style="margin-top:0"><label for="s_alert">אחרי כמה דקות בלי מענה פנייה נצבעת באדום</label><input id="s_alert" class="input" type="number" inputmode="numeric" data-cfg="alertMin" value="${state.cfg.alertMin}"></div>
      <div class="field"><label for="s_days">כמה ימים בדרך כלל מהחסימה עד השחרור</label><input id="s_days" class="input" type="number" inputmode="numeric" data-cfg="blockDays" value="${state.cfg.blockDays}"></div>
    </div>
    <div class="card"><h4>מחיר רגיל לפי בעיה</h4><p class="hint" style="margin-top:0">ממלא את המחיר לבד כשסוגרים עסקה.</p>
      <div class="two">${PROBLEMS.map((p) => `<div class="field" style="margin-top:8px"><label>${esc(p)}</label><input class="input" type="number" inputmode="numeric" data-price="${esc(p)}" value="${esc(state.cfg.prices[p] || '')}"></div>`).join('')}</div>
    </div>
    <div class="card"><h4>קוד נעילה</h4><p class="hint" style="margin-top:0">${state.cfg.pin ? 'האפליקציה ננעלת בקוד של 4 ספרות.' : 'אין קוד נעילה.'}</p>
      <div class="actions"><button class="btn" data-act="setPin">${state.cfg.pin ? 'החלפת קוד' : 'הגדרת קוד'}</button>${state.cfg.pin ? '<button class="btn" data-act="clearPin">ביטול הקוד</button>' : ''}</div>
    </div>
    <div class="card"><h4>גיבוי</h4>
      <div class="actions"><button class="btn" data-act="backup">הורדת גיבוי</button><button class="btn" data-act="restore">שחזור מגיבוי</button></div>
      <div class="actions"><button class="btn" data-act="csv">ייצוא לאקסל</button></div>
      <input type="file" id="restoreFile" accept=".json,application/json" hidden>
    </div>
    <p class="note" style="text-align:center">מנהל השחרורים 4${state.cfg.demo ? ', מצב הדגמה (שום דבר לא נשמר)' : ''}</p>`;
}
