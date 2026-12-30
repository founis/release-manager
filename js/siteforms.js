// The questionnaires at app.cyberguard.co.il/form/ (WordPress plugin "CyberGuard Forms"): their addresses,
// and the filled ones as they are kept on a case (case.forms, newest first). The files (license,
// passport, screenshots) and the ID number stay on the site, and open there with his login.
const SITE = 'https://cyberguard.co.il';
const APP = 'https://app.cyberguard.co.il';
export const SITE_FORMS = [
  { slug: 'disabled', label: 'פייסבוק / אינסטגרם: חשבון הושבת', problems: ['פייסבוק', 'אינסטגרם', 'עמוד עסקי'] },
  { slug: 'hacked', label: 'פייסבוק / אינסטגרם: חשבון נפרץ', problems: ['פייסבוק', 'אינסטגרם', 'עמוד עסקי'] },
  { slug: 'lost-access', label: 'פייסבוק / אינסטגרם: איבוד גישה', problems: ['פייסבוק', 'אינסטגרם', 'עמוד עסקי'] },
  { slug: 'whatsapp', label: 'וואטסאפ: חשבון חסום', problems: ['וואטסאפ נחסם', 'וואטסאפ נפרץ'] },
  { slug: 'tiktok', label: 'טיקטוק: שחרור חשבון', problems: ['טיקטוק'] },
  { slug: 'google', label: 'גוגל / ג׳ימייל / יוטיוב: שחרור חשבון', problems: ['גוגל / ג׳ימייל', 'יוטיוב'] },
  { slug: 'meta-verification', label: 'אימות עסק במטא', problems: ['אימות עסק'] },
];
export const formUrl = (f) => `${APP}/form/${f.slug}/`;
export const formLabel = (slug) => (SITE_FORMS.find((f) => f.slug === slug) || {}).label || 'שאלון';
export const formsFor = (problem) => SITE_FORMS.filter((f) => f.problems.includes(problem));
export const formMessage = (f, name = '') =>
  `היי${name}, כדי שנוכל לטפל במקרה שלך נבקש למלא את השאלון הבא ביסודיות:\n${formUrl(f)}\nאם משהו לא ברור, אנחנו פה לעזור.`;
// Always built here from the number, never taken from what came in.
export const entryUrl = (no) => `${SITE}/wp-admin/admin.php?page=cyberguard-forms&entry=${Math.trunc(+no) || 0}`;

const text = (v, n) => String(v ?? '').trim().slice(0, n);

// One filled questionnaire from the inbox, in the shape kept on the case.
export function readQuestionnaire(p, at) {
  return {
    no: Math.trunc(+p.entry) || 0,
    slug: SITE_FORMS.some((f) => f.slug === p.slug) ? p.slug : '',
    at,
    files: Math.max(0, Math.trunc(+p.files) || 0),
    answers: (Array.isArray(p.answers) ? p.answers : [])
      .slice(0, 60)
      .filter(Array.isArray)
      .map(([s, q, a]) => [text(s, 80), text(q, 300), text(a, 4000)]),
  };
}

// Every filled questionnaire on these cases, newest first.
export const allForms = (cases) =>
  cases.flatMap((c) => (c.forms || []).map((f) => ({ c, f }))).sort((a, b) => String(b.f.at).localeCompare(String(a.f.at)));
