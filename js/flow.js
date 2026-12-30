// The money that really came in, one line per payment: when, from whom, for what, how, how much.
// Two sources: the receipts in the accounting app (morning), by the day of each payment and with
// VAT, and the payments he wrote on release cases. Many release payments are in both; those are
// counted once, as the receipt. Pure functions: the screens and the tests feed them.
import { monthKey, addDays, today } from './util.js';
import { prevMonth, nextMonth } from './model.js';
import { clientKey } from './income.js';

export const FLOW_FROM = '2026-01';
// What the money was for.
export const KINDS = { mkt: 'שיווק וקמפיינים', rel: 'שחרורי חשבונות', site: 'אתרים, אחסון ורישיונות' };
export const WAYS = { 0: 'ניכוי במקור', 1: 'מזומן', 2: 'צ׳ק', 3: 'אשראי', 4: 'העברה בנקאית', 5: 'פייפאל', 10: 'אפליקציית תשלום', 11: 'אחר' };

const REL = /שי?חרור|אימות|פריצה|נחסם|חסום|סייבר|שיחזור|שחזור|טיפול ?צ? ?(ב|ה|וחי|ראשוני|שני)|וו?א?ו?ט+צ?ס? ?אפ/;
const MKT = /קמפ|שיווק|קידום|קידם|פרסום|ממומן|אורגני|קישור|PPC|META|מאמר|מודעות|פייסבוק|אינסטגרם|גוגל/i;
const SITE = /אי?חסון|דומ[יצ]|אלמנטור|נגישות|קרוק?ו|אתר|דף נחיתה|שף נחיתה|קטלוג|רי?שיון|תוספים/;
export function kindOf(what) {
  const w = what || '';
  if (/שי?חרור/.test(w)) return 'rel';
  if (MKT.test(w) && !/^(אימות|טיפול)/.test(w)) return 'mkt';
  if (SITE.test(w)) return 'site';
  if (REL.test(w)) return 'rel';
  return '';
}
const wayOf = (note) =>
  /ביט|פייבוקס|paybox|bit/i.test(note) ? 10 : /העבר/.test(note) ? 4 : /מזומן/.test(note) ? 1 : /אשראי/.test(note) ? 3 : /צ.?ק/.test(note) ? 2 : null;

// ---------- Is it the same person? ----------
const norm = (s) => String(s || '').toLowerCase().replace(/["'׳״.,()\-–]/g, ' ').replace(/ם/g, 'מ').replace(/ן/g, 'נ').replace(/ץ/g, 'צ').replace(/ף/g, 'פ').replace(/ך/g, 'כ');
const words = (s) => norm(s).split(/\s+/).filter((w) => w.length > 1 && !/^\d/.test(w) && w !== 'בעמ' && w !== 'בע');
// 2 = surely (every word of the shorter name, at least two of them), 1 = one word in common, 0 = no.
export function sameName(a, b) {
  const x = words(a);
  const y = words(b);
  if (!x.length || !y.length) return 0;
  const hit = x.filter((w) => y.includes(w)).length;
  if (hit >= 2 || (hit === 1 && x.length === 1 && y.length === 1)) return 2;
  return hit ? 1 : 0;
}

// Some receipts carry the client's ID number inside the name. The screen shows only the name.
// The same phone (its last eight digits) or the same mail address is the same person, whatever the name.
const digits = (p) => String(p || '').replace(/\D/g, '').slice(-8);
const mail = (e) => String(e || '').trim().toLowerCase();
const known = (m, r) => (r.tel && r.tel.length === 8 && r.tel === m.tel) || (r.mail && r.mail === m.mail);
const clean = (n) => String(n || '').replace(/\b\d{7,9}\b/g, '').replace(/\s+/g, ' ').trim();

const live = (d) => d && d.kind === 'doc' && !d.internal && +d.status !== 3 && +d.status !== 4;
const apart = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000;

// Every receipt as lines, one per payment (a card in installments has one a month, some still ahead).
export function receipts(docs) {
  const byNo = new Map();
  const last = new Map(); // what a client was last billed for, for receipts that say nothing
  for (const d of docs) if (live(d) && d.what && [300, 305, 320].includes(+d.type)) byNo.set(d.biz + d.number, d);
  const billed = new Map();
  const out = [];
  for (const d of [...docs].sort((a, b) => (a.date || '').localeCompare(b.date || ''))) {
    if (!live(d)) continue;
    const key = clientKey(d);
    if (d.biz === 'hm' && [300, 305, 320].includes(+d.type) && kindOf(d.what)) {
      last.set(key, d.what);
      billed.set(key + ':' + Math.round(+d.ex_vat + +d.vat), d.what); // the same client and the same sum say it best
    }
    if (![320, 400].includes(+d.type) || !d.pay) continue;
    const ref = byNo.get(d.biz + ((d.what || '').match(/\d{4,}/) || [''])[0]);
    const what = ref ? ref.what : kindOf(d.what) ? d.what : billed.get(key + ':' + Math.round(d.pay.reduce((a, p) => a + +p[2], 0))) || last.get(key) || d.what || '';
    const kind = d.biz === 'sf' ? 'rel' : kindOf(what) || 'mkt';
    const vatPart = d.biz === 'sf' ? 0 : +d.type === 400 ? 18 / 118 : +d.vat / (+d.ex_vat + +d.vat) || 0;
    d.pay.forEach(([day, way, sum], i) => {
      if (sum) out.push({ id: d.id + ':' + i, doc: d.id, day, sum: +sum, vat: sum * vatPart, name: clean(d.client), what, kind, way: +way, src: d.biz, key, number: d.number, tel: digits(d.tel), mail: mail(d.mail), part: d.pay.length > 1 ? i + 1 + ' מתוך ' + d.pay.length : '' });
    });
  }
  return out;
}

// All the money, each shekel once. cases: the release clients with the payments he wrote.
// A payment on a case is the same money as a receipt when the phone, the mail or the name fits, or when the sum is equal,
// the day close and part of the name fits. Equal sums on nearly the same day under different names
// are only a suspicion: both stay counted, and the screen asks him. p.doc keeps his answer:
// a receipt's id ("same money") or "none" ("two payments").
export function moneyIn(docs, cases) {
  const rec = receipts(docs);
  const left = new Map(); // by document: how much of it is not yet matched to a case payment
  for (const r of rec) left.set(r.doc, (left.get(r.doc) || 0) + r.sum);
  const first = new Map();
  for (const r of rec) if (!first.has(r.doc)) first.set(r.doc, r);
  const mine = [];
  for (const c of cases)
    (c.payments || []).forEach((p, i) => {
      if (p.day && +p.amount) mine.push({ c, p, i, sum: +p.amount, name: c.name || '', tel: digits(c.phone), mail: mail(c.email) });
    });
  const owner = new Map(); // document -> case
  const take = (m, id) => {
    left.set(id, (left.get(id) || 0) - m.sum);
    owner.set(id, m.c);
    m.doc = id;
  };
  for (const m of mine) if (m.p.doc && m.p.doc !== 'none' && left.has(m.p.doc)) take(m, m.p.doc);
  const pass = (ok) => {
    for (const m of mine) {
      if (m.doc || m.p.doc) continue;
      let best = null;
      for (const r of first.values()) {
        if (left.get(r.doc) < m.sum * 0.97 - 1) continue;
        const gap = apart(r.day, m.p.day);
        if (gap <= 45 && ok(m, r, gap) && (!best || gap < best.gap)) best = { r, gap };
      }
      if (best) take(m, best.r.doc);
    }
  };
  const same = (m, r) => Math.abs(left.get(r.doc) - m.sum) < 2;
  pass((m, r) => known(m, r) && same(m, r));
  pass((m, r) => known(m, r));
  pass((m, r, gap) => sameName(m.name, r.name) === 2 && same(m, r));
  pass((m, r, gap) => sameName(m.name, r.name) === 2 && gap <= 21);
  pass((m, r, gap) => sameName(m.name, r.name) === 1 && same(m, r) && gap <= 10 && (r.src === 'sf' || r.kind === 'rel' || words(m.name).length === 1));
  const lines = rec.map((r) => (owner.has(r.doc) ? { ...r, kind: 'rel', c: owner.get(r.doc) } : r));
  const maybe = [];
  const used = new Set(owner.keys());
  for (const m of mine) {
    if (m.doc) continue;
    const l = { id: m.c.id + ':' + m.i, day: m.p.day, sum: m.sum, vat: 0, name: m.name, what: m.c.problem || '', kind: 'rel', way: wayOf(m.p.note || ''), src: 'app', c: m.c, part: '' };
    lines.push(l);
    if (m.p.doc) continue;
    const r = [...first.values()].find((x) => !used.has(x.doc) && Math.abs(left.get(x.doc) - m.sum) < 2 && apart(x.day, m.p.day) <= 1);
    if (r) {
      used.add(r.doc);
      maybe.push({ line: l, r, caseId: m.c.id, i: m.i });
    }
  }
  lines.sort((a, b) => b.day.localeCompare(a.day) || b.sum - a.sum);
  return { lines, maybe };
}

const add = (o, k, n) => (o[k] = (o[k] || 0) + n);
// One month in numbers. upTo: only until this day of the month (to compare a running month fairly).
export function monthFlow(lines, m, upTo = 31) {
  const pick = lines.filter((l) => monthKey(l.day) === m && +l.day.slice(8, 10) <= upTo);
  const s = { m, lines: pick, total: 0, vat: 0, kinds: { mkt: 0, rel: 0, site: 0 }, ways: {}, people: [] };
  const who = new Map();
  for (const l of pick) {
    s.total += l.sum;
    s.vat += l.vat;
    s.kinds[l.kind] += l.sum;
    add(s.ways, l.way === null ? 'x' : l.way, l.sum);
    const k = l.c ? 'c:' + l.c.id : l.key;
    if (!who.has(k)) who.set(k, { k, name: l.name, sum: 0, n: 0, l });
    const w = who.get(k);
    w.sum += l.sum;
    w.n++;
  }
  s.people = [...who.values()].sort((a, b) => b.sum - a.sum);
  return s;
}

// Marketing and hosting clients who paid in at least two of the three months before, the last of
// them included or the one before it, and have not paid yet this month.
export function notYet(lines, m, docs = []) {
  const ms = [prevMonth(m), prevMonth(prevMonth(m)), prevMonth(prevMonth(prevMonth(m)))];
  const by = new Map();
  const paid = new Set();
  for (const l of lines) {
    if (l.kind === 'rel' || !l.key) continue;
    const mk = monthKey(l.day);
    if (mk === m) paid.add(l.key);
    if (!ms.includes(mk)) continue;
    if (!by.has(l.key)) by.set(l.key, { key: l.key, name: l.name, months: {}, last: '' });
    const c = by.get(l.key);
    add(c.months, mk, l.sum);
    if (l.day > c.last) c.last = l.day;
  }
  const open = new Set(docs.filter((d) => live(d) && +d.status === 0 && +d.opened > 0).map(clientKey));
  return [...by.values()]
    .filter((c) => !paid.has(c.key) && !open.has(c.key) && Object.keys(c.months).length >= 2)
    .map((c) => ({ ...c, usual: c.months[monthKey(c.last)] }))
    .sort((a, b) => b.usual - a.usual);
}

// Card installments already agreed, by the month they come in.
export function ahead(lines, after = today()) {
  const out = {};
  for (const l of lines) if (l.day > after) add(out, monthKey(l.day), l.sum);
  return out;
}
export { prevMonth, nextMonth, addDays };
