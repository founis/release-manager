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

// Sample debtors for the tab "שיווק" (invented names, placeholder phones).
export const demoDebts = () => [
  { id: 'debt-demo1', name: 'סטודיו לוטם', phone: '0500000091', amount: 2400, what: 'ניהול קמפיינים נובמבר', since: addDays(today(), -24), note: '', payments: [{ day: addDays(today(), -6), amount: 800 }], updated_at: daysAgo(6) },
  { id: 'debt-demo2', name: 'מאפיית הכיכר', phone: '', amount: 1200, what: 'דף נחיתה', since: addDays(today(), -9), note: 'אמר שמעביר עד סוף החודש', payments: [], updated_at: daysAgo(9) },
  { id: 'debt-demo3', name: 'גלריה ישנה', phone: '', amount: 500, what: 'אחסון', since: addDays(today(), -60), note: '', payments: [{ day: addDays(today(), -40), amount: 500 }], updated_at: daysAgo(40) },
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
  add({ name: 'נועה פרץ', source: 'גוגל', channel: 'וואטסאפ', problem: 'אינסטגרם', stage: 'talking', entered_at: daysAgo(1), first_contact_at: daysAgo(1, 10), form_at: minsAgo(50), forms: [{ no: 0, slug: 'hacked', at: minsAgo(50), files: 2, answers: [['פרטים אישיים', 'שם מלא', 'נועה פרץ'], ['החשבון', 'באיזה פלטפורמה החשבון שלך נמצא', 'אינסטגרם'], ['החשבון', 'קישור לפרופיל (במידה ויש)', 'https://example.com/demo-account'], ['מה קרה', 'תאריך פריצת החשבון', '02.12.2026'], ['מה קרה', 'תיאור המקרה והשתלשלות העניינים', 'קיבלתי הודעה עם קישור.\nאחרי שנכנסתי הסיסמה הוחלפה.'], ['מה קרה', 'שמות המשתמש של החשבונות האחרים', '']] }] }, (c) => addLog(c, 'מילא טופס פרטים: פריצה פייסבוק-אינסטגרם', c.form_at));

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

  // Closed today with a first payment today, so "נמכר היום" has something to show.
  won({ name: 'עידו שגיא', source: 'גוגל', channel: 'וואטסאפ', problem: 'וואטסאפ נחסם', amount: 1500, entered_at: minsAgo(60 * 3), closed_at: minsAgo(20), blocked_on: addDays(today(), -1), release: addDays(today(), 59) }, [[500, today(), 'ביט']]);
  // A client from four months ago who wrote again today: two inquiries in one client file.
  const back = L.find((c) => c.name === 'תמר אוחיון');
  add({ name: 'תמר אוחיון', phone: back.phone, source: 'לקוח חוזר', channel: 'וואטסאפ', problem: 'אינסטגרם', entered_at: minsAgo(22) });

  // Inquiry numbers in the order the inquiries came in. In the real app the server gives them.
  [...L].sort((a, b) => a.entered_at.localeCompare(b.entered_at)).forEach((c, i) => (c.no = 1001 + i));
  return L;
}

// The shared client files of the demo: account details, Lin's status and invoices. Lin's fee is set
// on a few sample clients here (memory only), so the invoice check has something to compare.
export function demoFiles(cases) {
  const by = (name) => cases.find((c) => c.name === name);
  const days = (n) => addDays(today(), n);
  const files = [];
  const fee = (name, cost, file) => {
    const c = by(name);
    if (!c) return;
    c.lin_cost = cost;
    files.push({ case_id: c.id, acct_email: '', acct_link: '', platform: '', issue: '', key_phone: '', key_email: '', sent_on: null, solved: '', status: '', invoice_no: '', note: '', updated_at: new Date().toISOString(), ...file });
  };
  fee('משה דהן', 600, { acct_email: 'demo.secure1@example.com', platform: 'וואטסאפ', issue: 'נפרץ', sent_on: days(-28), solved: 'yes', status: 'paid', invoice_no: '2041', key_phone: 'DEMO-1111-2222', key_email: 'DEMO-AAAA-BBBB' });
  fee('סיגל פרץ', 500, { acct_email: 'demo.secure2@example.com', acct_link: 'https://example.com/demo-account', platform: 'פייסבוק', issue: 'חשבון מושבת', sent_on: days(-36), solved: 'yes', status: 'closed', invoice_no: '2057' });
  fee('אלון רביבו', 700, { platform: 'עמוד עסקי', sent_on: days(-90), solved: 'yes', status: 'closed', invoice_no: '2057' });
  fee('תמר אוחיון', 400, { platform: 'וואטסאפ', solved: 'yes', status: 'closed' });
  fee('גיל ברק', 600, { acct_email: 'demo.secure3@example.com', platform: 'וואטסאפ', issue: 'נחסם', sent_on: days(-20) });
  return {
    files,
    invoices: [
      { number: '2041', total: 600, issued_on: days(-3), paid_on: days(-1), note: '', file_path: '', created_at: new Date().toISOString() },
      { number: '2057', total: 1200, issued_on: days(-1), paid_on: null, note: '', file_path: '', created_at: new Date().toISOString() },
    ],
    // Invented documents for the client with two inquiries, so the client file shows its material.
    docs: (() => {
      const tamar = cases.filter((c) => c.name === 'תמר אוחיון').sort((a, b) => a.entered_at.localeCompare(b.entered_at));
      if (tamar.length < 2) return [];
      const doc = (c, kind, name, d) => ({ id: 'demo-doc-' + kind + '-' + c.id, case_id: c.id, kind, name, path: (kind === 'private' ? 'owner/' : 'case/') + c.id + '/' + name, created_at: new Date(Date.now() + d * 86400000).toISOString() });
      return [
        doc(tamar[0], 'letter', 'מכתב-לין.pdf', -124),
        doc(tamar[0], 'poa', 'ייפוי-כוח.pdf', -124),
        doc(tamar[1], 'private', 'צילום-מסך.png', 0),
      ];
    })(),
  };
}

// What Lin's list returns for the demo: the same fields as lin_cases() in lin-docs.sql, and no others.
export const linRows = (cases) =>
  cases
    .filter((c) => !c.deleted && c.stage === 'won')
    .map((c) => ({ id: c.id, name: c.name || '', phone: c.phone || '', email: c.email || '', problem: c.problem || '', closed_at: c.closed_at, blocked_on: c.blocked_on, release: c.release, released_on: c.released_on, lin_cost: +c.lin_cost > 0 ? +c.lin_cost : null, no: +c.no > 0 ? +c.no : null }));

// The demo's income documents, as the morning loader would put them in the cloud table "income".
// Invented businesses and placeholder sums. Includes the cases the counting must leave out:
// a cancelled invoice and its cancelling note, money between his own businesses, a credit note.
export function demoIncome() {
  const t = today();
  const ym = (back) => {
    const d = new Date(t + 'T12:00:00');
    d.setDate(1);
    d.setMonth(d.getMonth() - back);
    return d.toISOString().slice(0, 7);
  };
  const day = (back, dd) => {
    const m = ym(back);
    const last = back === 0 ? +t.slice(8, 10) : 28;
    return m + '-' + String(Math.min(dd, last)).padStart(2, '0');
  };
  const rows = [];
  let no = 60000;
  const doc = (biz, type, date, client, ex_vat, extra = {}) => {
    no++;
    rows.push({
      id: 'demo-' + biz + '-' + no,
      data: { kind: 'doc', biz, type, number: String(no), date, status: 1, client_id: 'demo-' + client, client, ex_vat, vat: biz === 'hm' ? Math.round(ex_vat * 0.18) : 0, opened: 0, internal: false, what: biz === 'hm' ? (ex_vat < 1600 ? 'אחסון אתר' : 'ניהול קמפיינים') : 'שחרור חשבון', pay: [320, 400].includes(type) ? [[date, no % 3 ? 3 : 4, biz === 'hm' ? Math.round(ex_vat * 1.18) : ex_vat]] : [], ...extra },
      updated_at: new Date().toISOString(),
    });
  };
  // Monthly retainers: [client, price, from month back, to month back (0 = this month), day]
  const retainers = [
    ['סטודיו לבנדר', 3200, 23, 0, 3],
    ['מאפיית שקדיה', 1800, 20, 0, 5],
    ['קליניקת אורנים', 4500, 14, 0, 2],
    ['מוסך גלבוע', 2400, 18, 3, 10],
    ['פרחי נורית', 1500, 9, 0, 12],
    ['יוגה בגבעה', 1200, 6, 1, 8],
    ['חומוס הנמל', 2800, 11, 0, 20],
  ];
  for (const [client, price, from, to, dd] of retainers)
    for (let b = from; b >= to; b--) {
      if (b === 0 && dd > +t.slice(8, 10)) continue;
      doc('hm', 320, day(b, dd), client, price);
    }
  // One-off projects (website builds, campaigns).
  doc('hm', 305, day(16, 14), 'עורכי דין כהן לוי', 8500);
  doc('hm', 305, day(7, 22), 'מסעדת הגפן', 6200);
  doc('hm', 305, day(2, 17), 'מכון כושר אופק', 4800);
  // Open this month: an invoice not paid yet.
  doc('hm', 305, day(0, 1), 'מסעדת הגפן', 3500, { status: 0, opened: 4130 });
  // A credit note last month on a retainer.
  doc('hm', 330, day(1, 25), 'מאפיית שקדיה', -600);
  // An invoice cancelled and reissued: neither the cancelled one nor its cancelling note count.
  doc('hm', 305, day(1, 15), 'חומוס הנמל', 9900, { status: 4 });
  doc('hm', 330, day(1, 15), 'חומוס הנמל', -9900, { status: 3 });
  // The exempt business: receipts for account releases.
  for (let b = 23; b >= 0; b--) {
    const k = 1 + ((b * 7) % 4);
    for (let i = 0; i < k; i++) {
      const dd = 3 + i * 6;
      if (b === 0 && dd > +t.slice(8, 10)) continue;
      doc('sf', 400, day(b, dd), 'לקוח שחרור ' + (b * 10 + i), [900, 1500, 1800, 2500][(b + i) % 4]);
    }
  }
  // Money moved between his own businesses: never income.
  doc('sf', 400, day(4, 2), 'העברה בין העסקים', 10000, { internal: true });
  rows.push({ id: 'sync', data: { kind: 'sync', at: new Date(Date.now() - 3 * 3600000).toISOString(), rows: rows.length }, updated_at: new Date().toISOString() });
  return rows;
}
