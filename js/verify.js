// The second step of every sign-in: a code sent to the account's own email. The server at /form/api/
// checks it and remembers the sign-in for 30 days; here only the number of the approved sign-in is
// kept, so an approved device opens at once, also without a connection.
import { esc } from './util.js';
import { brandBlock } from './shared.js';

const KEY = 'rm4_2fa';
export const sidOf = (token) => {
  try {
    return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).session_id || '';
  } catch {
    return '';
  }
};
const kept = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
};
export const knownHere = (token) => !!token && kept().includes(sidOf(token));
export function remember(token, ok) {
  const id = sidOf(token);
  const list = kept().filter((x) => x !== id);
  localStorage.setItem(KEY, JSON.stringify((ok ? [id, ...list] : list).slice(0, 6)));
}
async function call(token, path, body) {
  const res = await fetch('/form/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { 'X-CG-Token': token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(d.error || 'השרת לא ענה (' + res.status + ')'), { status: res.status, wait: d.wait });
  return d;
}
export const status = (t) => call(t, 'status');
export const sendCode = (t) => call(t, 'send-code', { go: 1 });
export const checkCode = (t, code) => call(t, 'check-code', { code });

export const codeView = (mail) => `<form class="gate" id="codeGate" novalidate>${brandBlock()}
    <h1>קוד אימות</h1>
    <p class="hint">שלחנו קוד בן 6 ספרות אל <bdi dir="ltr">${esc(mail || 'המייל שלך')}</bdi>. לא הגיע? כדאי לבדוק בספאם.</p>
    <div class="field"><label for="g_code">הקוד מהמייל</label><input id="g_code" class="input code" dir="ltr" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></div>
    <p class="gate-msg late-tx" id="codeMsg" role="alert"></p>
    <button class="btn primary" type="submit" id="codeGo">אישור</button>
    <div class="gate-links"><button type="button" class="link" id="codeAgain">לשלוח קוד חדש</button><button type="button" class="link" id="codeOut">להתחבר עם חשבון אחר</button></div>
  </form>`;

// Draws the step inside el and answers when the code is right. out: leaving this account.
export async function askCode(el, token, mail, out) {
  el.innerHTML = codeView(mail);
  const $ = (id) => el.querySelector('#' + id);
  const say = (t, ok) => {
    const m = $('codeMsg');
    if (m) (m.textContent = t), m.classList.toggle('late-tx', !ok);
  };
  const send = () => sendCode(token).then(() => say('קוד חדש נשלח', true)).catch((e) => say(e.message));
  sendCode(token).catch((e) => e.wait || say(e.message));
  $('g_code').focus();
  return new Promise((done) => {
    $('codeAgain').onclick = send;
    $('codeOut').onclick = out;
    const go = async () => {
      const code = $('g_code').value.replace(/\D/g, '');
      if (code.length !== 6) return say('הקוד הוא 6 ספרות');
      $('codeGo').disabled = true;
      try {
        await checkCode(token, code);
        remember(token, true);
        done(true);
      } catch (e) {
        say(e.message);
        if ($('codeGo')) $('codeGo').disabled = false;
        $('g_code')?.select();
      }
    };
    el.querySelector('form').onsubmit = (e) => (e.preventDefault(), e.stopPropagation(), go());
    $('g_code').oninput = (e) => e.target.value.replace(/\D/g, '').length === 6 && go();
  });
}
