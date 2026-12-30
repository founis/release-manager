// The questionnaires (every answer, the ID number and the files) and the updates between Lin and him.
// They are kept by the site's server at /form/api/ and open only with the sign-in of this system.
// Used by his app and by Lin's screen. Nothing of it is kept on the device.
import { esc, fmtMoment, normPhone } from './util.js';
import { icon } from './icons.js';

export const UPDATE_KINDS = { msg: 'עדכון', ask: 'צריך תשובה', doc: 'מסמך', status: 'סטטוס' };

export function realOffice(getToken) {
  async function call(path, body) {
    const res = await fetch('/form/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'X-CG-Token': await getToken(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'השרת לא ענה (' + res.status + ')');
    return res;
  }
  return {
    entries: async () => (await call('entries')).json(),
    entry: async (id) => (await call('entry?id=' + (+id || 0))).json(),
    file: async (id, n) => (await call('file?id=' + (+id || 0) + '&n=' + (+n || 0))).blob(),
    updates: async () => (await call('updates')).json(),
    send: async (u) => (await call('updates', u)).json(),
    seen: async (case_id) => (await call('seen', { case_id })).json(),
    income: {
      get: async (since) => (await call('income' + (since ? '?since=' + encodeURIComponent(since) : ''))).json(),
      sync: async () => (await call('income-sync', { go: 1 })).json(),
      connect: async (id, secret) => (await call('income-key', { id, secret })).json(),
    },
  };
}

export function demoOffice(me, cases) {
  const at = (h) => new Date(Date.now() - h * 3600000).toISOString();
  const by = (n) => cases.find((c) => c.name === n) || cases[0] || { id: 'x' };
  const g = by('גיל ברק'), h = by('הדס נחום');
  const answers = [
    ['פרטים אישיים', 'שם מלא', 'גיל ברק', 'name'], ['פרטים אישיים', 'מספר תעודת זהות', '000000000', 'id_number'], ['פרטים אישיים', 'מספר הטלפון של החשבון החסום', '050-0000000', 'phone'],
    ['המכשיר', 'סוג המכשיר ודגם', 'iPhone 14 Pro', 'device'], ['המכשיר', 'מספר ה-IMEI', '000000000000000', 'imei'],
    ['החסימה', 'באיזה תאריך נחסם החשבון?', '05.12.2026', 'blocked_date'], ['החסימה', 'מהי הודעת השגיאה המדויקת?', 'המספר הזה לא יכול להשתמש בוואטסאפ', 'error_text'],
    ['החסימה', 'השתלשלות העניינים', 'קמתי בבוקר והחשבון היה חסום.\nלא קיבלתי שום אזהרה לפני כן.', 'story'],
  ];
  const E = { id: 1, slug: 'whatsapp', title: 'שחזור חשבון וואטסאפ חסום', at: at(50), name: 'גיל ברק', phone: g.phone, email: '', answers, files: [{ n: 0, label: 'צילום רישיון או דרכון', field: 'license_passport', name: 'דרכון.jpg', ext: 'jpg', size: 420000 }, { n: 1, label: 'צילום מסך של החסימה', field: 'app_screenshot', name: 'מסך.png', ext: 'png', size: 210000 }] };
  const U = [
    { id: 3, case_id: g.id, who: 'lin', kind: 'ask', body: 'חסר לי צילום מסך של הודעת החסימה. אפשר לבקש ממנו?', at: at(2), seen: null },
    { id: 2, case_id: h.id, who: 'lin', kind: 'doc', body: 'העליתי את המכתב. נשלח היום בדואר רשום.', at: at(5), seen: null },
    { id: 1, case_id: g.id, who: 'owner', kind: 'msg', body: 'הלקוח שילם, אפשר להתחיל.', at: at(30), seen: at(29) },
  ];
  return {
    entries: async () => [{ id: 1, slug: E.slug, title: E.title, at: E.at, name: E.name, phones: [g.phone], email: '' }],
    entry: async () => E,
    file: async () => new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#ddd"/></svg>'], { type: 'image/svg+xml' }),
    updates: async () => U.map((u) => ({ ...u })),
    send: async (u) => (U.unshift({ id: U.length + 1, who: me, at: new Date().toISOString(), seen: null, kind: 'msg', ...u }), { ...U[0], mailed: true }),
    seen: async (id) => (U.forEach((u) => u.case_id === id && u.who !== me && (u.seen = new Date().toISOString())), {}),
  };
}

// Everything loaded, and the questionnaire each case belongs to: the number kept on the case, else
// the same phone, else the same email, else exactly the same name. Newest first.
export const office = { api: null, me: '', entries: [], full: new Map(), updates: [], drafts: {}, loaded: false, error: '' };
export async function loadOffice() {
  if (!office.api) return;
  try {
    [office.entries, office.updates] = await Promise.all([office.api.entries(), office.api.updates()]);
    office.loaded = true;
    office.error = '';
  } catch (e) {
    office.error = e.message;
  }
}
export function entriesOf(c) {
  const nos = new Set((c.forms || []).map((f) => +f.no));
  if (nos.size) return office.entries.filter((e) => nos.has(e.id));
  const p = normPhone(c.phone), m = (c.email || '').trim().toLowerCase(), n = (c.name || '').trim();
  const pick = [(e) => p.length >= 9 && e.phones.some((x) => normPhone(x) === p), (e) => !!m && (e.email || '').toLowerCase() === m, (e) => n.includes(' ') && (e.name || '').trim() === n];
  for (const f of pick) {
    const hit = office.entries.filter(f);
    if (hit.length) return hit;
  }
  return [];
}
export const updatesOf = (id) => office.updates.filter((u) => u.case_id === id);
export const unreadOf = (id) => updatesOf(id).filter((u) => u.who !== office.me && !u.seen).length;
export const unreadAll = () => office.updates.filter((u) => u.who !== office.me && !u.seen);

const size = (n) => (n > 1048576 ? (n / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(n / 1024)) + 'KB');
const isUrl = (v) => /^https?:\/\/\S+$/i.test(v || '');

// A filled questionnaire: the files first, then every answer with a copy button.
export function entryHtml(id) {
  const e = office.full.get(+id);
  if (!e) return `<p class="hint" data-needentry="${+id}">טוען את השאלון…</p>`;
  if (e.error) return `<p class="hint">השאלון לא נטען: ${esc(e.error)}. <button class="link" data-act="entryRetry" data-n="${+id}">לנסות שוב</button></p>`;
  let sec = '';
  const rows = e.answers
    .map(([s, q, a]) => {
      const h = s !== sec ? `<h5>${esc((sec = s))}</h5>` : '';
      return `${h}<div class="qa"><span>${esc(q)}</span><b>${!a ? '<i class="faint">לא מולא</i>' : isUrl(a) ? `<a href="${esc(a)}" target="_blank" rel="noopener noreferrer" dir="ltr">${esc(a)}</a>` : `<bdi>${esc(a)}</bdi>`}</b>${a ? `<button class="cp" data-act="copy" data-v="${esc(a)}" aria-label="העתקה: ${esc(q)}">${icon('copy', 'xs')}</button>` : ''}</div>`;
    })
    .join('');
  const files = e.files
    .map((f) => `<button class="qfile" data-act="qfile" data-e="${e.id}" data-n="${f.n}"><span class="ic">${icon(/^(jpg|png|webp|gif|heic|heif)$/.test(f.ext) ? 'image' : 'clip', 'sm')}</span><span><b>${esc(f.label)}</b><small>${esc(f.ext.toUpperCase())}, ${size(f.size)}</small></span></button>`)
    .join('');
  return `${files ? `<div class="qfiles">${files}</div>` : ''}<div class="qform">${rows}</div>
    <div class="actions"><button class="btn" data-act="copyEntry" data-n="${e.id}">${icon('copy', 'sm')}העתקת כל הפרטים</button></div>`;
}
export const entryText = (e) => {
  let sec = '';
  return [e.title, ...e.answers.filter((x) => x[2]).flatMap(([s, q, a]) => [...(s !== sec ? ['', (sec = s)] : []), q.replace(/[:?]\s*$/, '') + ': ' + a])].join('\n');
};
// Loads what the drawn screen asked for, then draws again.
export async function fillEntries(root, redraw) {
  const ids = [...root.querySelectorAll('[data-needentry]')].map((x) => +x.dataset.needentry).filter((id) => id && !office.full.has(id));
  if (!ids.length || !office.api) return;
  for (const id of new Set(ids)) {
    try {
      office.full.set(id, await office.api.entry(id));
    } catch (e) {
      office.full.set(id, { error: e.message });
    }
  }
  redraw();
}
export async function openFile(id, n, fail) {
  const w = window.open('', '_blank');
  try {
    const url = URL.createObjectURL(await office.api.file(id, n));
    if (w) w.location.replace(url);
    else location.assign(url);
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (e) {
    if (w) w.close();
    fail('הקובץ לא נפתח: ' + e.message);
  }
}

// The conversation about one case, oldest first, and a box to write in.
const NAMES = { lin: 'לין', owner: 'שלומי' };
export function threadHtml(id, draft, name) {
  const list = updatesOf(id).slice().reverse();
  const other = office.me === 'lin' ? 'שלומי' : 'לין';
  return `<div class="thread">${
    list.length
      ? list
          .map((u) => `<div class="up ${u.who === office.me ? 'mine' : 'theirs'} ${u.kind}"><p>${esc(u.body)}</p><span>${u.who === office.me ? 'אני' : NAMES[u.who]}, ${esc(fmtMoment(u.at))}${u.kind === 'ask' ? '. מחכה לתשובה' : ''}${u.who === office.me && u.seen ? '. נקרא' : ''}</span></div>`)
          .join('')
      : `<p class="hint" style="margin:0">עוד אין עדכונים בתיק הזה. מה ש${office.me === 'lin' ? 'תכתבי' : 'תכתוב'} כאן יגיע ל${other} גם במייל.</p>`
  }</div>
  <textarea class="input" data-update="${esc(id)}" placeholder="${office.me === 'lin' ? 'מה התקדם בתיק?' : 'מה לכתוב ללין?'}" aria-label="עדכון ל${other}">${esc(draft || '')}</textarea>
  <div class="actions"><button class="btn primary" data-act="sendUpdate" data-id="${esc(id)}" data-k="msg" data-name="${esc(name)}">שליחת עדכון ל${other}</button><button class="btn" data-act="sendUpdate" data-id="${esc(id)}" data-k="ask" data-name="${esc(name)}">צריך תשובה</button></div>`;
}
