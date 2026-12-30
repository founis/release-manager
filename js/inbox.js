// Forms that come in by themselves: the website forms and the Google detail forms.
// Each form waits in the cloud (table "inbox") until a device turns it into an inquiry here,
// or adds it to a matter still running for the same person (same phone, else same email).
// A person whose earlier matter is finished gets a new inquiry with its own number.
// Pure logic: it gets the waiting forms and the cases, and returns the cases to save.
import { newCase, addLog, markForm, isWon, isRunning, caseNo } from './model.js';
import { normPhone } from './util.js';
import { parseLead } from './parse.js';
import { readQuestionnaire, formLabel } from './siteforms.js';

const text = (v, n = 600) => String(v ?? '').trim().slice(0, n);
const isoOr = (v, fallback) => (v && !isNaN(Date.parse(v)) ? new Date(v).toISOString() : fallback);
const phonesOf = (list) => [...new Set(list.map(normPhone).filter((p) => p.length >= 9))];

// The kind of problem, from the form's own words (site choice, Google form name or platform).
export function problemOf(...words) {
  for (const w of words) {
    if (!w) continue;
    const p = parseLead(w).problem;
    if (p) return p;
  }
  return 'אחר';
}

// Where a website inquiry came from, by the tracking the form keeps.
export function siteSource(t = {}) {
  const src = String(t.utm_source || '').toLowerCase();
  if (t.gclid || t.gbraid || t.wbraid || /^(google|adwords)/.test(src)) return 'גוגל';
  if (t.fbclid || /^(facebook|fb|instagram|ig|meta)/.test(src)) return 'פייסבוק / אינסטגרם';
  if (/tiktok/.test(src)) return 'טיקטוק';
  return 'אתר – לא ממומן';
}

// One form, in the same shape whatever it came from.
function read(row) {
  const p = row.payload || {};
  const at = isoOr(p.at, isoOr(row.created_at, new Date().toISOString()));
  // A questionnaire from the site is the same step as the Google details form, with every answer.
  if (p.kind === 'questionnaire') {
    const form = readQuestionnaire(p, at);
    const label = formLabel(form.slug);
    return {
      kind: 'gform',
      at,
      name: text(p.name, 80),
      phones: phonesOf([].concat(p.phones || [], p.phone || [])),
      email: text(p.email, 120).toLowerCase(),
      problem: problemOf(form.slug === 'meta-verification' ? 'אימות עסק' : '', p.platform, label),
      channel: 'טופס באתר',
      note: '',
      form,
      logText: 'מילא שאלון באתר: ' + label,
    };
  }
  if (row.source === 'gform') {
    const tab = text(p.tab, 80);
    const lines = [
      'טופס פרטים בגוגל' + (tab ? ': ' + tab : ''),
      p.platform ? 'פלטפורמה: ' + text(p.platform, 80) : '',
      p.event_date ? 'תאריך: ' + text(p.event_date, 40) : '',
      text(p.description, 500),
    ].filter(Boolean);
    return {
      kind: 'gform',
      at,
      name: text(p.name, 80),
      phones: phonesOf([].concat(p.phones || [], p.phone || [])),
      email: text(p.email, 120).toLowerCase(),
      problem: problemOf(p.platform, tab),
      note: lines.join('\n'),
      logText: 'מילא טופס פרטים' + (tab ? ': ' + tab : ''),
    };
  }
  const lines = [
    'טופס באתר' + (p.problem ? ': ' + text(p.problem, 200) : ''),
    text(p.message, 500),
    ...(Array.isArray(p.details) ? p.details.slice(0, 6).map((d) => text(d, 200)) : []),
  ].filter(Boolean);
  return {
    kind: 'site',
    at,
    name: text(p.name, 80),
    phones: phonesOf([p.phone || '']),
    rawPhone: text(p.phone, 40),
    email: text(p.email, 120).toLowerCase(),
    problem: problemOf(p.problem, p.message),
    source: siteSource(p.track || {}),
    note: lines.join('\n'),
    logText: 'מילא טופס באתר' + (p.problem ? ': ' + text(p.problem, 80) : ''),
  };
}

const newest = (a, b) => (Date.parse(b.updated_at) || 0) - (Date.parse(a.updated_at) || 0);

// Everyone already here for this person: same phone first, then same email, newest first.
// Deleted cases never match.
function findAll(cases, f) {
  const live = cases.filter((c) => !c.deleted);
  for (const p of f.phones) {
    const hit = live.filter((c) => normPhone(c.phone) === p);
    if (hit.length) return hit.sort(newest);
  }
  if (f.email) return live.filter((c) => (c.email || '').toLowerCase() === f.email).sort(newest);
  return [];
}

// The record a form belongs to: a matter of this person still running. A details form also brings
// back the person's last inquiry if it did not close. Anything else starts a new inquiry.
function findMatch(all, f) {
  const running = all.find(isRunning);
  if (running) return running;
  if (f.kind === 'gform' && all[0] && all[0].stage === 'lost') return all[0];
  return null;
}

// rows: waiting forms from the cloud, any order. cases: everything on this device, deleted too.
// Returns the new and changed cases (copies), ready to be saved. A form already turned into a
// case (its id is on a case, even a deleted one) is never taken twice.
export function applyInbox(rows, cases) {
  const seen = new Set();
  for (const c of cases) for (const id of c.inbox_ids || []) seen.add(+id);
  let work = [...cases];
  const changed = new Map();

  for (const row of [...rows].sort((a, b) => +a.id - +b.id)) {
    const id = +row.id;
    if (!id || seen.has(id) || (row.payload && row.payload.test)) continue;
    seen.add(id);
    const f = read(row);
    const before = findAll(work, f);
    const match = findMatch(before, f);

    if (match) {
      const c = changed.get(match.id) || JSON.parse(JSON.stringify(match));
      if (f.kind === 'gform' && !isWon(c)) {
        // The details form moves an inquiry on to "מילאו טופס", where it waits for the payment.
        markForm(c, f.at, f.logText);
      } else {
        // A client who sent a form, or an inquiry that wrote again on the site: a flag on Today
        // until he writes, calls or taps "ראיתי".
        addLog(c, f.logText, f.at);
        if (c.stage !== 'new') c.form_pending_at = f.at;
      }
      if (!c.name && f.name) c.name = f.name;
      if (!c.email && f.email) c.email = f.email;
      if ((!c.problem || c.problem === 'אחר') && f.problem !== 'אחר') c.problem = f.problem;
      if (f.note) c.notes = (c.notes ? c.notes + '\n\n' : '') + f.note;
      if (f.form) c.forms = [f.form, ...(c.forms || [])];
      c.inbox_ids = [...(c.inbox_ids || []), id];
      changed.set(c.id, c);
      work = work.map((x) => (x.id === c.id ? c : x));
      continue;
    }

    // A new inquiry: nobody with this phone or email, or a person whose earlier matter is finished.
    // A website form is a fresh inquiry that waits for an answer; a Google detail form comes from
    // someone already in a conversation, so it goes straight to "מילאו טופס".
    const site = f.kind === 'site';
    const prev = before[0] || null;
    const back = prev ? 'פנייה חוזרת' + (caseNo(prev) ? ' (הקודמת: מס׳ ' + caseNo(prev) + ')' : '') : '';
    const first = site ? 'פנייה נכנסה מטופס באתר' : f.logText;
    const c = newCase({
      id: 'in-' + id,
      name: f.name || (prev && prev.name) || '',
      phone: f.phones[0] || (site ? f.rawPhone : '') || (prev && prev.phone) || '',
      email: f.email || (prev && prev.email) || '',
      stage: site ? 'new' : 'talking',
      source: site ? f.source : prev && before.some(isWon) ? 'לקוח חוזר' : '',
      channel: site ? 'טופס באתר' : f.channel || 'אחר',
      problem: f.problem,
      entered_at: f.at,
      notes: f.note,
      ...(f.form ? { forms: [f.form] } : {}),
      log: [{ at: f.at, text: back ? first + '. ' + back : first }],
      inbox_ids: [id],
      form_at: site ? null : f.at,
      form_pending_at: null,
      updated_at: f.at,
    });
    changed.set(c.id, c);
    work = [c, ...work];
  }
  return [...changed.values()];
}

// Questionnaires that an older copy of the app (another device not updated yet) took as a plain site
// form: the case is there, without the answers. rows: questionnaire forms already taken. Returns the
// cases with the answers added. A questionnaire that is already on some case is left alone.
export function healForms(rows, cases) {
  const live = cases.filter((c) => !c.deleted);
  const have = new Set(live.flatMap((c) => (c.forms || []).map((f) => f.no)));
  const changed = new Map();
  for (const row of [...rows].sort((a, b) => +b.id - +a.id)) {
    const p = row.payload || {};
    if (p.kind !== 'questionnaire' || p.test || !(+p.entry > 0) || have.has(+p.entry)) continue;
    const at = live.find((c) => (c.inbox_ids || []).some((i) => +i === +row.id));
    if (!at) continue;
    const c = changed.get(at.id) || JSON.parse(JSON.stringify(at));
    const f = readQuestionnaire(p, isoOr(p.at, isoOr(row.created_at, new Date().toISOString())));
    c.forms = [f, ...(c.forms || [])];
    if (c.stage === 'new') markForm(c, f.at, 'מילא שאלון באתר: ' + formLabel(f.slug));
    have.add(f.no);
    changed.set(c.id, c);
  }
  return [...changed.values()];
}
