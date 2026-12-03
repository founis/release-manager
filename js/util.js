// Small helpers shared by every module. Dates are local (Israel) days as "YYYY-MM-DD"
// and moments as ISO strings.

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const uid = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const nowIso = () => new Date().toISOString();

export function isoDay(d = new Date()) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
export const today = () => isoDay();
export const dayOf = (iso) => (iso ? isoDay(new Date(iso)) : null);

export function addDays(day, n) {
  const d = new Date(day + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return isoDay(d);
}
export function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000);
}
export const daysUntil = (day) => (day ? daysBetween(today(), day) : null);
export const monthKey = (day) => (day ? day.slice(0, 7) : '');

const HE_MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
export const monthName = (key) => HE_MONTHS[+key.slice(5, 7) - 1] || key;

export function fmtDay(day, long) {
  if (!day) return '';
  const d = new Date(day + 'T00:00:00');
  return long
    ? d.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'long' })
    : d.getDate() + '.' + (d.getMonth() + 1);
}
export function fmtTime(iso) {
  return new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
}
export function fmtMoment(iso) {
  if (!iso) return '';
  const day = dayOf(iso);
  const n = daysBetween(day, today());
  const pre = n === 0 ? 'היום' : n === 1 ? 'אתמול' : n === -1 ? 'מחר' : fmtDay(day);
  return pre + ' ' + fmtTime(iso);
}

// "12 דק׳", "3 ש׳ 20 דק׳", "יומיים"
export function since(iso, now = Date.now()) {
  if (!iso) return '';
  const m = Math.max(0, Math.floor((now - new Date(iso)) / 60000));
  if (m < 1) return 'עכשיו';
  if (m < 60) return m + ' דק׳';
  const h = Math.floor(m / 60);
  if (h < 24) {
    const r = m % 60;
    return h + ' ש׳' + (r && h < 6 ? ' ' + r + ' דק׳' : '');
  }
  const d = Math.floor(h / 24);
  return d === 1 ? 'יום' : d === 2 ? 'יומיים' : d + ' ימים';
}
// "לפני 3 ש׳" or "הרגע"
export const ago = (iso, now) => {
  const t = since(iso, now);
  return t === 'עכשיו' ? 'הרגע' : 'לפני ' + t;
};
export const minutesSince = (iso, now = Date.now()) => (iso ? Math.floor((now - new Date(iso)) / 60000) : 0);

export function relDay(day) {
  const n = daysUntil(day);
  if (n === null) return '';
  if (n === 0) return 'היום';
  if (n === 1) return 'מחר';
  if (n === -1) return 'אתמול';
  return n > 1 ? 'בעוד ' + n + ' ימים' : 'לפני ' + -n + ' ימים';
}

export const money = (n) => '₪' + Math.round(+n || 0).toLocaleString('he-IL');

export function waNumber(phone) {
  const p = (phone || '').replace(/\D/g, '');
  if (!p) return '';
  return p.startsWith('972') ? p : '972' + p.replace(/^0/, '');
}
export const telHref = (phone) => 'tel:' + (phone || '').replace(/[^\d+]/g, '');
export function fmtPhone(p) {
  const d = (p || '').replace(/\D/g, '');
  if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3);
  if (d.startsWith('972') && d.length === 12) return '0' + d.slice(3, 5) + '-' + d.slice(5);
  return p || '';
}
export function normPhone(p) {
  let d = (p || '').replace(/\D/g, '');
  if (d.startsWith('972')) d = '0' + d.slice(3);
  return d;
}
