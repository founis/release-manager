// The one database this app ever talks to, and signing in to it. His app and Lin's screen both
// use this file, so the address lives in one place: no link, code or stored setting can send a
// sign-in or a client anywhere else. The publishable key is public by design; every table is
// locked on the server to the people allowed to see it.
export const CLOUD_URL = 'https://nvdfacyxilcppnuraohl.supabase.co';
export const CLOUD_KEY = 'sb_publishable_i2sNiJ78cVvlxavFFUEnsA_ZQ82RIv8';

export async function authCall(path, body, { method = 'POST', bearer } = {}) {
  const res = await fetch(CLOUD_URL + '/auth/v1/' + path, {
    method,
    headers: { apikey: CLOUD_KEY, 'Content-Type': 'application/json', ...(bearer ? { Authorization: 'Bearer ' + bearer } : {}) },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok)
    throw Object.assign(new Error(authWords(data.error_description || data.msg || data.message || '', res.status)), { status: res.status });
  return data;
}

// The sign-in errors he or Lin may see, in plain words.
function authWords(msg, status) {
  if (/invalid login credentials/i.test(msg)) return 'האימייל או הסיסמה לא נכונים';
  if (/password should be at least|weak password/i.test(msg)) return 'הסיסמה קצרה מדי. צריך לפחות 8 תווים';
  if (/same password|different from the old/i.test(msg)) return 'זו הסיסמה הקודמת. צריך לבחור סיסמה חדשה';
  if (/rate limit|too many/i.test(msg)) return 'יותר מדי ניסיונות. כדאי לחכות כמה דקות ולנסות שוב';
  if (/expired|invalid.*(token|jwt)/i.test(msg)) return 'הקישור או הכניסה פגו. צריך להיכנס מחדש';
  return msg || 'שגיאה ' + status;
}

// A session as both screens keep it.
export const sessionFrom = (d, email) => ({
  access_token: d.access_token,
  refresh_token: d.refresh_token,
  expires_at: +d.expires_at || Math.floor(Date.now() / 1000) + (+d.expires_in || 3600),
  email: d.user?.email || email || '',
  user_id: d.user?.id || '',
});

// Who this login is: 'lin' for Lin, '' for him. The answer comes from the server (table "staff"),
// never from an id written in this public code. Until that table exists, everyone is him.
export async function roleOf(s) {
  const res = await fetch(CLOUD_URL + '/rest/v1/staff?select=role&user_id=eq.' + encodeURIComponent(s.user_id || ''), {
    headers: { apikey: CLOUD_KEY, Authorization: 'Bearer ' + s.access_token },
  });
  if (res.ok) {
    const rows = await res.json().catch(() => []);
    return (Array.isArray(rows) && rows[0] && rows[0].role) || '';
  }
  const err = await res.json().catch(() => ({}));
  if (res.status === 404 || err.code === 'PGRST205' || err.code === '42P01') return '';
  throw new Error('לא הצלחתי לבדוק את ההרשאה (' + res.status + '). כדאי לנסות שוב');
}

// Lin's sign-in is kept apart from his, under its own name, and holds only the sign-in itself.
export const LIN_SESSION_KEY = 'rm4_lin_session';
