// Sample data for checking the screens (?demo=1). Never saved anywhere.
// Every name is invented and every number is a placeholder (050-00000xx).
import { newCase, addPayment, addLog } from './model.js';
import { today, addDays } from './util.js';

const minsAgo = (m) => new Date(Date.now() - m * 60000).toISOString();
const daysAgo = (d, h = 10) => {
  const x = new Date();
  x.setDate(x.getDate() - d);
  x.setHours(h, 12, 0, 0);
  return x.toISOString();
};
let n = 0;
const fake = () => '05000000' + String(++n).padStart(2, '0');

// Sample products for the demo only. Placeholder prices and wording, not the owner's.
export const demoProducts = () => [
  { id: 'demo-wa', name: 'וואטסאפ חסום', problem: 'וואטסאפ נחסם', price: 1500, vat: true, plan: 'split', advance: 500, days: 'כמה שבועות', terms: 'אם החשבון לא משתחרר, הכסף חוזר.', lin: 0 },
  { id: 'demo-ig', name: 'אינסטגרם / פייסבוק', problem: 'אינסטגרם', price: 1500, vat: true, plan: 'full', advance: 0, days: 'כמה שבועות', terms: '', lin: 0 },
  { id: 'demo-page', name: 'עמוד עסקי', problem: 'עמוד עסקי', price: 1500, vat: false, plan: 'full', advance: 0, days: '', terms: '', lin: 0 },
];

export function demoCases() {
  n = 0;
  const L = [];
  const add = (f, fn) => {
    const c = newCase({ phone: fake(), ...f });
    c.log = [{ at: c.entered_at, text: 'פנייה נכנסה' }];
    if (fn) fn(c);
    L.push(c);
  };

  add({ name: 'אורטל ביטון', source: 'גוגל', channel: 'וואטסאפ', problem: 'וואטסאפ נחסם', entered_at: minsAgo(8) });
  add({ name: '', source: 'פייסבוק / אינסטגרם', channel: 'וואטסאפ', problem: 'אינסטגרם', entered_at: minsAgo(41) });
  add({ name: 'רועי שמעוני', source: 'גוגל', channel: 'שיחה', problem: 'וואטסאפ נפרץ', entered_at: minsAgo(134) });

  add({ name: 'דנה מזרחי', source: 'טיקטוק', channel: 'וואטסאפ', problem: 'פייסבוק', stage: 'talking', entered_at: minsAgo(60 * 26), first_contact_at: minsAgo(60 * 26 - 9), followup_at: minsAgo(25) }, (c) => addLog(c, 'יצרת קשר', c.first_contact_at));
  add({ name: 'יוסי אלמוג', source: 'המלצה', channel: 'שיחה', problem: 'עמוד עסקי', stage: 'quoted', amount: 1500, entered_at: daysAgo(2), first_contact_at: daysAgo(2, 11), quoted_at: daysAgo(1), followup_at: new Date(Date.now() + 18 * 3600000).toISOString() });
  add({ name: 'נועה פרץ', source: 'גוגל', channel: 'וואטסאפ', problem: 'אינסטגרם', stage: 'talking', entered_at: daysAgo(1), first_contact_at: daysAgo(1, 10), form_at: minsAgo(50), notes: 'טופס פרטים בגוגל: פריצה פייסבוק-אינסטגרם\nפלטפורמה: אינסטגרם' }, (c) => addLog(c, 'מילא טופס פרטים: פריצה פייסבוק-אינסטגרם', c.form_at));

  add({ name: 'מיכל אברהם', source: 'גוגל', channel: 'וואטסאפ', problem: 'וואטסאפ נחסם', stage: 'lost', lost_reason: 'יקר לו', entered_at: daysAgo(6), first_contact_at: daysAgo(6, 11), lost_at: daysAgo(5) });
  add({ name: 'שי לוי', source: 'פייסבוק / אינסטגרם', channel: 'וואטסאפ', problem: 'אינסטגרם', stage: 'lost', lost_reason: 'לא ענה', entered_at: daysAgo(9), first_contact_at: daysAgo(9, 14), lost_at: daysAgo(7) });
  add({ name: 'בני גבאי', source: 'גוגל', channel: 'שיחה', problem: 'וואטסאפ נפרץ', stage: 'lost', lost_reason: 'הסתדר לבד', entered_at: daysAgo(14), first_contact_at: daysAgo(14, 12), lost_at: daysAgo(13) });

  const won = (f, pays = []) =>
    add({ stage: 'won', first_contact_at: new Date(Date.parse(f.entered_at) + 14 * 60000).toISOString(), closed_at: new Date(Date.parse(f.entered_at) + 3 * 3600000).toISOString(), ...f }, (c) => {
      for (const [amt, d, note] of pays) addPayment(c, amt, d, note);
    });
  won({ name: 'גיל ברק', source: 'גוגל', channel: 'וואטסאפ', problem: 'וואטסאפ נחסם', amount: 1800, entered_at: daysAgo(23), blocked_on: addDays(today(), -25), release: addDays(today(), 35), collect_on: addDays(today(), -2) }, [[1000, addDays(today(), -23), 'ביט']]);
  won({ name: 'רונית גולן', source: 'לא יודע', channel: 'וואטסאפ', problem: 'וואטסאפ נחסם', amount: 0, entered_at: daysAgo(12), blocked_on: addDays(today(), -12) });
  won({ name: 'עומר פרידמן', source: 'גוגל', channel: 'שיחה', problem: 'פייסבוק', amount: 1600, entered_at: daysAgo(4), blocked_on: addDays(today(), -4), release: addDays(today(), 56), collect_on: addDays(today(), 7) }, [[800, addDays(today(), -4), 'העברה']]);
  won({ name: 'הדס נחום', source: 'המלצה', channel: 'שיחה', problem: 'וואטסאפ נחסם', amount: 1400, entered_at: daysAgo(58), blocked_on: addDays(today(), -60), release: today() }, [[500, addDays(today(), -58), 'העברה']]);
  won({ name: 'אבי כהן', source: 'גוגל', channel: 'וואטסאפ', problem: 'וואטסאפ נחסם', amount: 1100, entered_at: daysAgo(63), blocked_on: addDays(today(), -63), release: addDays(today(), -3) });
  won({ name: 'סיגל פרץ', source: 'פייסבוק / אינסטגרם', channel: 'וואטסאפ', problem: 'פייסבוק', amount: 900, entered_at: daysAgo(40), blocked_on: addDays(today(), -38), release: addDays(today(), -6), released_on: addDays(today(), -5) }, [[300, addDays(today(), -40), 'ביט']]);
  won({ name: 'משה דהן', source: 'גוגל', channel: 'טופס באתר', problem: 'וואטסאפ נפרץ', amount: 1500, entered_at: daysAgo(30), blocked_on: addDays(today(), -30), release: addDays(today(), -2), released_on: addDays(today(), -2) }, [[750, addDays(today(), -30), 'אשראי'], [750, addDays(today(), -2), 'אשראי']]);
  won({ name: 'נועה ששון', source: 'טיקטוק', channel: 'וואטסאפ', problem: 'אינסטגרם', amount: 1300, entered_at: daysAgo(8), blocked_on: addDays(today(), -9), release: addDays(today(), 51) }, [[1300, addDays(today(), -8), 'העברה']]);
  won({ name: 'אלון רביבו', source: 'לקוח חוזר', channel: 'שיחה', problem: 'עמוד עסקי', amount: 2200, entered_at: daysAgo(95), blocked_on: addDays(today(), -95), release: addDays(today(), -35), released_on: addDays(today(), -34) }, [[2200, addDays(today(), -34), 'העברה']]);
  won({ name: 'תמר אוחיון', source: 'גוגל', channel: 'וואטסאפ', problem: 'וואטסאפ נחסם', amount: 1200, entered_at: daysAgo(125), blocked_on: addDays(today(), -125), release: addDays(today(), -65), released_on: addDays(today(), -64) }, [[1200, addDays(today(), -64), 'ביט']]);

  return L;
}
