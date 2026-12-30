// Reads text copied from WhatsApp (a message, a contact, or just a number) and pulls
// out the phone, the name and the kind of problem, so a new lead needs no typing.
import { normPhone } from './util.js';

const PHONE = /(?:\+?972[\s\-]?|0)(?:5\d|[2-489]|7\d)[\s\-]?\d{3}[\s\-]?\d{4}/;

const PROBLEM_RULES = [
  // Meta business verification (its own Google form): before the Facebook rule, its text says פייסבוק too.
  [/אימות\s+(ה)?עסק|business\s+verification/i, 'אימות עסק'],
  [/(וואטסא?פ|ווטסאפ|וטסאפ|whatsapp|וצאפ).{0,40}(פרצ|נפרץ|השתלט|גנב|פריצ)|(פרצ|נפרץ|השתלט|פריצ).{0,40}(וואטסא?פ|ווטסאפ|whatsapp)/i, 'וואטסאפ נפרץ'],
  [/(וואטסא?פ|ווטסאפ|וטסאפ|whatsapp|וצאפ).{0,40}(חסו?ם|נחסם|חסימ|banned|נעול)|(חסו?ם|נחסם|חסימ|נעול).{0,40}(וואטסא?פ|ווטסאפ|whatsapp)/i, 'וואטסאפ נחסם'],
  [/(עמוד|דף)\s+ה?עסקי|(עמוד|דף)\s+(הפייסבוק\s+)?של\s+העסק|business page/i, 'עמוד עסקי'],
  [/אינסטגרם|אינסטה|instagram/i, 'אינסטגרם'],
  [/פייסבוק|פייס\b|facebook/i, 'פייסבוק'],
  [/טיק\s?טוק|tik\s?tok/i, 'טיקטוק'],
  [/יו\s?טיוב|you\s?tube/i, 'יוטיוב'],
  [/ג.?ימייל|gmail|גוגל|google/i, 'גוגל / ג׳ימייל'],
  [/וואטסא?פ|ווטסאפ|whatsapp/i, 'וואטסאפ נחסם'],
];

export function parseLead(raw) {
  const text = String(raw || '').trim();
  const out = { phone: '', name: '', problem: '', message: '' };
  if (!text) return out;

  const pm = text.match(PHONE);
  if (pm) out.phone = normPhone(pm[0]);

  // "[2.12.2026, 21:30] Name: message"  or  "Name: message"
  const sender = text.match(/^\s*(?:\[[^\]]*\]\s*)?([^:\n\[\]]{2,40}):\s*([\s\S]*)$/);
  if (sender) {
    const who = sender[1].trim();
    if (!PHONE.test(who) && !/\d{2}:\d{2}/.test(who)) out.name = who;
    out.message = sender[2].trim();
  } else if (!pm || text.replace(pm[0], '').trim().length > 3) {
    out.message = pm ? text.replace(pm[0], '').trim() : text;
  }

  for (const [re, label] of PROBLEM_RULES) {
    if (re.test(text)) {
      out.problem = label;
      break;
    }
  }
  return out;
}
