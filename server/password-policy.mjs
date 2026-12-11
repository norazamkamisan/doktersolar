// Rules for new login passwords (set in Settings by an admin). Existing passwords keep working
// until they are next changed.

export const MIN_PASSWORD = 10;

// Common passwords and patterns people reach for, lower-case. A password is refused if it is one
// of these, or one of these followed by digits or symbols ("password123!", "sayang2026").
const COMMON = new Set([
  '123456', '1234567', '12345678', '123456789', '1234567890', '0123456789', '987654321', '111111', '000000', '123123',
  'password', 'passw0rd', 'p@ssw0rd', 'p@ssword', 'qwerty', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '1qaz2wsx', 'qazwsx',
  'abc123', 'abcd1234', 'iloveyou', 'letmein', 'welcome', 'admin', 'administrator', 'login', 'master', 'secret',
  'sunshine', 'princess', 'football', 'monkey', 'dragon', 'shadow', 'superman', 'trustno1', 'whatever', 'starwars',
  'changeme', 'default', 'guest', 'test', 'testing', 'computer', 'internet', 'samsung', 'google', 'facebook',
  'malaysia', 'kualalumpur', 'selangor', 'sayang', 'sayangku', 'cintaku', 'bismillah', 'allahuakbar', 'alhamdulillah', 'assalamualaikum',
  'solar', 'solarpanel', 'solarpower', 'doktersolar', 'tenaga', 'tnb', 'gamaenergy', 'pumarsolar', 'greenmagnitude', 'company',
]);

const base = (pw) => pw.toLowerCase().replace(/[\d\W_]+$/, '');

/** Why `password` can't be used, or null when it's fine. */
export function passwordProblem(password, loginId = '') {
  const pw = String(password ?? '');
  if (pw.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters.`;
  const lower = pw.toLowerCase();
  if (COMMON.has(lower) || COMMON.has(base(pw)) || /^(.)\1+$/.test(pw) || /^\d+$/.test(pw)) {
    return 'That password is too common or easy to guess. Use a longer phrase or a mix of words.';
  }
  const id = String(loginId ?? '').trim().toLowerCase();
  if (id.length >= 3 && lower.includes(id)) return "The password can't contain the login ID.";
  return null;
}
