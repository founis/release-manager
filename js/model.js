// The business model: one record ("case") per person who contacted the business,
// from the first message until the account is released and fully paid.
import { today, daysBetween, daysUntil, dayOf, minutesSince, addDays, nowIso, uid, normPhone } from './util.js';

// Two kinds of record: an inquiry (new, talking, quoted, lost) and a client. An inquiry
// becomes a client only when he pays; the stored value stays 'won'.
export const STAGES = { new: 'חדשה', talking: 'בשיחה', quoted: 'הצעת מחיר', won: 'לקוח', lost: 'לא נסגר' };
export const OPEN_STAGES = ['new', 'talking', 'quoted'];

// Source and channel use the same wording as the leads-and-closings Google Sheet.
// Problem types are finer than the sheet's dropdown and are mapped when filling it.
export const SOURCES = ['גוגל', 'פייסבוק / אינסטגרם', 'טיקטוק', 'אתר – לא ממומן', 'המלצה', 'לקוח חוזר', 'לא יודע'];
export const CHANNELS = ['וואטסאפ', 'שיחה', 'טופס באתר', 'אחר'];
export const PROBLEMS = ['וואטסאפ נחסם', 'וואטסאפ נפרץ', 'פייסבוק', 'אינסטגרם', 'עמוד עסקי', 'אימות עסק', 'גוגל / ג׳ימייל', 'יוטיוב', 'טיקטוק', 'אחר'];
// The platform an inquiry belongs to: the inquiries screen is divided by it. A business page and a
// business verification are both handled at Facebook. Anything not listed here is "אחר".
export const PLATFORMS = [
  { key: 'wa', name: 'וואטסאפ', problems: ['וואטסאפ נחסם', 'וואטסאפ נפרץ'] },
  { key: 'ig', name: 'אינסטגרם', problems: ['אינסטגרם'] },
  { key: 'fb', name: 'פייסבוק', problems: ['פייסבוק', 'עמוד עסקי', 'אימות עסק'] },
  { key: 'g', name: 'גוגל ויוטיוב', problems: ['גוגל / ג׳ימייל', 'יוטיוב'] },
  { key: 'tt', name: 'טיקטוק', problems: ['טיקטוק'] },
  { key: 'other', name: 'אחר', problems: [] },
];
export const platformOf = (c) => (PLATFORMS.find((p) => p.problems.includes(c.problem)) || PLATFORMS[PLATFORMS.length - 1]).key;
export const LOST_REASONS = ['יקר לו', 'לא ענה', 'הסתדר לבד', 'הלך למתחרה', 'לא רלוונטי', 'אחר'];
// Reasons to really delete an inquiry. Anything else is "לא נסגר", which keeps it in the numbers.
export const DROP_REASONS = ['ספאם או פרסומת', 'כפול, כבר קיים', 'טעות או בדיקה'];

export function newCase(fields = {}) {
  const at = nowIso();
  return {
    id: uid(),
    name: '',
    phone: '',
    stage: 'new',
    source: '',
    channel: '',
    problem: '',
    entered_at: at,
    first_contact_at: null,
    quoted_at: null,
    closed_at: null,
    lost_at: null,
    lost_reason: '',
    followup_at: null,
    amount: 0,
    blocked_on: null,
    release: null,
    released_on: null,
    payments: [],
    notes: '',
    log: [{ at, text: 'פנייה נכנסה' }],
    updated_at: at,
    ...fields,
  };
}

export const paid = (c) => (c.payments || []).reduce((s, p) => s + (+p.amount || 0), 0);
export const owed = (c) => (c.stage === 'won' ? Math.max(0, (+c.amount || 0) - paid(c)) : 0);
export const isOpen = (c) => OPEN_STAGES.includes(c.stage);
export const isWon = (c) => c.stage === 'won';
export const isReleased = (c) => !!c.released_on;
export const isDone = (c) => isWon(c) && isReleased(c) && owed(c) === 0;
export const inProcess = (c) => isWon(c) && !isDone(c);

export function payState(c) {
  if (!isWon(c)) return null;
  const p = paid(c);
  if (p <= 0) return 'none';
  return owed(c) > 0 ? 'partial' : 'paid';
}

// The rest of the money is collected on the day he chose ("collect_on"), or by default
// once the account is released. A release that is late is shown as a late release, not as a debt.
export function owedDueDay(c) {
  if (owed(c) <= 0) return null;
  return c.collect_on || c.released_on || null;
}
// Due today or earlier: shown on Today, in the badge and in "לגבות עכשיו".
export const isDue = (c) => {
  const d = owedDueDay(c);
  return !!d && d <= today();
};
export function owedDays(c) {
  const d = owedDueDay(c);
  return d && d <= today() ? daysBetween(d, today()) : 0;
}

export function releaseFrom(blockedOn, days) {
  return blockedOn ? addDays(blockedOn, +days || 0) : null;
}

// Progress of the waiting period between the block and the expected release.
export function track(c) {
  if (!isWon(c) || !c.release) return null;
  const start = c.blocked_on || dayOf(c.closed_at) || today();
  const total = Math.max(1, daysBetween(start, c.release));
  const elapsed = Math.max(0, daysBetween(start, c.released_on || today()));
  return {
    start,
    total,
    elapsed: Math.min(elapsed, total),
    left: daysUntil(c.release),
    pct: Math.min(100, Math.round((elapsed / total) * 100)),
    late: !c.released_on && daysUntil(c.release) < 0,
    done: !!c.released_on,
  };
}

// How urgent an unanswered lead is, by minutes since it came in.
export function leadHeat(c, alertMin, now = Date.now()) {
  const m = minutesSince(c.entered_at, now);
  if (m >= alertMin) return 'late';
  if (m >= alertMin / 2) return 'warm';
  return 'fresh';
}

export const followupDue = (c, now = Date.now()) =>
  isOpen(c) && c.stage !== 'new' && c.followup_at && new Date(c.followup_at).getTime() <= now;

// An inquiry in progress with no next step: nobody will remind him about it, so it gets lost.
export const needsNext = (c) => isOpen(c) && c.stage !== 'new' && !c.followup_at && !c.form_at;

// Filled the Google details form and has not paid yet: waits in "מילאו טופס" until the payment is
// written down (then he is a client). A field and not a stage, so an older copy of the app that
// does not know it still lists the person, as "בשיחה".
export const FORM_LABEL = 'מילא טופס';
export const inForms = (c) => isOpen(c) && !!c.form_at;

// Someone who sent the details form already talked to him, so a fresh or closed inquiry opens
// again as a conversation. The first-contact time is left alone, so response times stay true.
export function markForm(c, at = nowIso(), text = 'מילא טופס פרטים') {
  if (c.stage === 'new') c.stage = 'talking';
  if (c.stage === 'lost') {
    c.stage = 'talking';
    c.lost_at = null;
    c.lost_reason = '';
  }
  c.form_at = at;
  addLog(c, text, at);
}

export function addLog(c, text, at = nowIso()) {
  c.log = [{ at, text }, ...(c.log || [])].slice(0, 200);
}

// ---------- Moving a case between stages ----------

export function markContacted(c) {
  if (!c.first_contact_at) c.first_contact_at = nowIso();
  if (c.stage === 'new') {
    c.stage = 'talking';
    addLog(c, 'יצרת קשר');
  }
}

export function setStage(c, stage, extra = {}) {
  const at = nowIso();
  if (stage !== 'new' && !c.first_contact_at) c.first_contact_at = at;
  c.stage = stage;
  if (stage === 'quoted') {
    c.quoted_at = at;
    if (extra.amount) c.amount = +extra.amount;
    addLog(c, 'נשלחה הצעת מחיר' + (c.amount ? ' של ₪' + c.amount.toLocaleString('he-IL') : ''));
  } else if (stage === 'won') {
    c.closed_at = at;
    c.lost_at = null;
    c.lost_reason = '';
    c.followup_at = null;
    Object.assign(c, extra);
    addLog(c, 'עבר ללקוחות' + (c.amount ? ', עסקה של ₪' + (+c.amount).toLocaleString('he-IL') : ''));
  } else if (stage === 'lost') {
    c.lost_at = at;
    c.lost_reason = extra.lost_reason || '';
    c.followup_at = null;
    addLog(c, 'לא נסגר' + (c.lost_reason ? ': ' + c.lost_reason : ''));
  } else if (stage === 'talking') {
    addLog(c, 'חזר לשיחה');
  } else if (stage === 'new') {
    addLog(c, 'הוחזר לפניות חדשות');
  }
}

export function addPayment(c, amount, day = today(), note = '') {
  c.payments = [...(c.payments || []), { id: uid(), day, amount: +amount, note }];
  addLog(c, 'התקבל תשלום של ₪' + (+amount).toLocaleString('he-IL') + (note ? ' (' + note + ')' : ''));
  if (isWon(c) && owed(c) === 0) c.collect_on = null;
}

// "שולם בפועל" in the edit screen. Empty or unchanged: the payments stay as they are.
// More than what is recorded: one payment of the difference, dated today.
// Less: not here, because it would rewrite dated payments; the wrong payment is deleted in the card.
// The screen and the save use this same check.
export function paidEdit(c, d) {
  const before = paid(c);
  const typed = String(d.paid ?? '').trim();
  const touched = isWon(c) && typed !== '' && typed !== String(d.paid0 ?? '');
  const to = touched ? Math.max(0, +typed || 0) : before;
  const price = +d.amount || 0;
  const over = isWon(c) && price > 0 && to > price;
  const down = touched && to < before;
  return { before, to, add: touched ? Math.max(0, to - before) : 0, over, down, block: over || down };
}

// An inquiry becomes a client when he pays: the price and the first payment are saved together.
export function makeClient(c, { amount, paidNow, day, note, blocked_on, release, collect_on }) {
  setStage(c, 'won', { amount: +amount, blocked_on: blocked_on || null, release: release || null });
  // He became a client on the day he paid: an old inquiry that paid last month counts in last month.
  if (day && day < today()) c.closed_at = new Date(day + 'T12:00:00').toISOString();
  addPayment(c, +paidNow, day || today(), note || '');
  setCollect(c, collect_on);
}

// When to collect what is left: a day, or null for "when the account is released".
export function setCollect(c, day) {
  const next = owed(c) > 0 ? day || null : null;
  if ((c.collect_on || null) === next) return;
  c.collect_on = next;
  if (owed(c) > 0) addLog(c, next ? 'לגבות את היתרה ב־' + next.split('-').reverse().slice(0, 2).map(Number).join('.') : 'לגבות את היתרה בשחרור');
}

// A client recorded by mistake goes back to the inquiries. Only possible with no payments,
// because a client is someone who paid.
export function backToLeads(c) {
  c.stage = +c.amount > 0 ? 'quoted' : 'talking';
  c.closed_at = null;
  c.collect_on = null;
  addLog(c, 'הוחזר לפניות');
}

// Clients brought in from a sheet have a block day but no expected release: compute it.
export function fillRelease(c, days) {
  if (c.release || c.released_on || !c.blocked_on) return false;
  c.release = releaseFrom(c.blocked_on, days);
  addLog(c, 'חושב צפי שחרור לפי יום החסימה: ' + c.release.split('-').reverse().slice(0, 2).map(Number).join('.'));
  return true;
}

export function markReleased(c, day = today()) {
  c.released_on = day;
  addLog(c, 'החשבון שוחרר');
}

// ---------- What was sold and done, by day or by month ----------
// A deal counts on the day the inquiry became a client (closed_at, read as an Israel day, so a deal
// closed just after midnight on the 1st belongs to the new month). Money counts on the day it came
// in, and only from clients (the same count as the money screen). A release counts on the day the
// account came back; a release day that was only estimated (brought in from a sheet) is left out.

const pad2 = (n) => String(n).padStart(2, '0');
// The next month of "YYYY-MM", and the previous one.
export const nextMonth = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return mo === 12 ? y + 1 + '-01' : y + '-' + pad2(mo + 1);
};
export const prevMonth = (m) => {
  const [y, mo] = m.split('-').map(Number);
  return mo === 1 ? y - 1 + '-12' : y + '-' + pad2(mo - 1);
};
// First and last day of a month.
export const monthRange = (m) => [m + '-01', addDays(nextMonth(m) + '-01', -1)];

export const closedDay = (c) => dayOf(c.closed_at);

export function periodStats(all, from, to) {
  const inR = (d) => !!d && d >= from && d <= to;
  const won = all.filter(isWon);
  const deals = won.filter((c) => inR(closedDay(c))).sort((a, b) => (b.closed_at || '').localeCompare(a.closed_at || ''));
  const pays = won
    .flatMap((c) => (c.payments || []).filter((p) => inR(p.day)).map((p) => ({ ...p, c })))
    .sort((a, b) => b.day.localeCompare(a.day));
  const releases = won.filter((c) => inR(c.released_on) && !c.release_approx).sort((a, b) => b.released_on.localeCompare(a.released_on));
  const value = deals.reduce((s, c) => s + (+c.amount || 0), 0);
  const priced = deals.filter((c) => +c.amount > 0).length;
  return {
    from,
    to,
    deals,
    value,
    priced,
    noPrice: deals.length - priced,
    pays,
    income: pays.reduce((s, p) => s + (+p.amount || 0), 0),
    payers: new Set(pays.map((p) => p.c.id)).size,
    releases,
    // What these deals still owe today (for an old month too: it is today's balance).
    left: deals.reduce((s, c) => s + owed(c), 0),
  };
}
export const dayStats = (all, day) => periodStats(all, day, day);
export const monthStats = (all, m) => periodStats(all, ...monthRange(m));

// Clients with no day they became clients: they cannot be put in any month.
export const undated = (all) => all.filter((c) => isWon(c) && !closedDay(c));

// Every month from the first deal, payment or release up to the given month, newest first.
export function activeMonths(all, upTo, max = 36) {
  let first = upTo;
  for (const c of all) {
    if (!isWon(c)) continue;
    const days = [closedDay(c), c.release_approx ? null : c.released_on, ...(c.payments || []).map((p) => p.day)];
    for (const d of days) if (d && d.slice(0, 7) < first) first = d.slice(0, 7);
  }
  const out = [];
  for (let k = upTo; k >= first && out.length < max; k = prevMonth(k)) out.push(k);
  return out;
}

// ---------- The previous version of the app (until July 2026) ----------

const OLD_SERVICE = {
  'וואטסאפ': 'וואטסאפ נחסם',
  'Google / Gmail': 'גוגל / ג׳ימייל',
  'פייסבוק': 'פייסבוק',
  'אינסטגרם': 'אינסטגרם',
};

export function fromLegacy(o) {
  const created = o.created || dayOf(o.updated_at) || today();
  const at = created + 'T09:00:00';
  const amount = +o.amount || 0;
  const payments = [];
  if (o.pay === 'paid' && amount > 0) payments.push({ id: uid(), day: o.paidOn || created, amount, note: '' });
  else if (o.pay === 'partial' && +o.paidAmount > 0)
    payments.push({ id: uid(), day: o.paidOn || created, amount: +o.paidAmount, note: '' });
  const released = o.releasedOn || (o.status === 'done' ? o.release || created : null);
  return newCase({
    id: o.id,
    name: o.name || '',
    phone: o.phone || '',
    stage: 'won',
    source: 'לא יודע',
    problem: OLD_SERVICE[o.service] || 'אחר',
    entered_at: at,
    first_contact_at: at,
    closed_at: at,
    amount,
    release: o.release || null,
    released_on: released,
    payments,
    notes: o.notes || '',
    log: [{ at, text: 'הועבר מהגרסה הקודמת של האפליקציה' }],
    updated_at: o.updated_at || at,
    legacy: true,
  });
}

// ---------- One person, every inquiry ----------
// Each inquiry has its own number. The server gives it when the inquiry is first saved there, so
// two devices never give the same number; until then the inquiry has none.
export const caseNo = (c) => (c && +c.no > 0 ? +c.no : null);

// A matter still running: an inquiry in progress, or a client not yet released or not fully paid.
// A form from the same person goes into it. Anything after a finished matter is a new inquiry.
export const isRunning = (c) => isOpen(c) || (isWon(c) && !isDone(c));

const phoneKey = (c) => {
  const p = normPhone(c.phone);
  return p.length >= 9 ? 'p' + p : '';
};
const mailKey = (c) => {
  const m = String(c.email || '').trim().toLowerCase();
  return m.includes('@') ? 'm' + m : '';
};

// Everyone who is the same person as c: the same phone or the same email, also through another
// inquiry (phone on one, email on both). Newest inquiry first. Deleted ones are not passed in.
export function personOf(c, all) {
  const group = new Set([c]);
  const keys = new Set([phoneKey(c), mailKey(c)].filter(Boolean));
  let grew = keys.size > 0;
  while (grew) {
    grew = false;
    for (const x of all) {
      if (group.has(x)) continue;
      const k = [phoneKey(x), mailKey(x)].filter(Boolean);
      if (k.some((y) => keys.has(y))) {
        group.add(x);
        k.forEach((y) => keys.add(y));
        grew = true;
      }
    }
  }
  return [...group].sort((a, b) => (b.entered_at || '').localeCompare(a.entered_at || ''));
}

// Everyone, one group per person (the same grouping as personOf): the same phone or the same
// email, also through another inquiry. Each group is newest first. A case with no phone and no
// email is a group of its own.
export function peopleOf(all) {
  const parent = new Map();
  const find = (k) => {
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r);
    while (parent.get(k) !== r) {
      const n = parent.get(k);
      parent.set(k, r);
      k = n;
    }
    return r;
  };
  for (const c of all) {
    const ks = [phoneKey(c), mailKey(c)].filter(Boolean);
    ks.forEach((k) => parent.has(k) || parent.set(k, k));
    if (ks.length === 2 && find(ks[0]) !== find(ks[1])) parent.set(find(ks[0]), find(ks[1]));
  }
  const groups = new Map();
  for (const c of all) {
    const k = phoneKey(c) || mailKey(c);
    const r = k ? find(k) : 'id:' + c.id;
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(c);
  }
  return [...groups.values()].map((g) => g.sort((a, b) => (b.entered_at || '').localeCompare(a.entered_at || '')));
}

// How many inquiries each person has: a map from case id to the size of its person's group.
export function personSizes(all) {
  const out = new Map();
  for (const g of peopleOf(all)) for (const c of g) out.set(c.id, g.length);
  return out;
}

// How one inquiry ended or where it stands, in a few words, for the client file.
export function caseState(c) {
  if (isOpen(c)) return 'פנייה: ' + (inForms(c) ? FORM_LABEL : STAGES[c.stage]);
  if (c.stage === 'lost') return 'לא נסגר' + (c.lost_reason ? ': ' + c.lost_reason : '');
  if (isDone(c)) return 'טופל';
  if (c.released_on) return 'שוחרר, נשאר לגבות';
  return 'לקוח, בטיפול';
}
