import { User, UserRole } from '../../types';
import { AuthSession, ProfileUpdate, RegisterInput } from './types';

// Contract for EUC5 (SSD-1). Implemented by the mock adapter now and the HTTP adapter in Phase D1.
export interface AuthApi {
  register(input: RegisterInput): Promise<AuthSession>;
  /** With requiredRole, an account without that role gets no session: ApiError 'forbidden'. */
  /** identifier: an email address or a phone number (SRS 3.2.1). */
  login(identifier: string, password: string, requiredRole?: UserRole): Promise<AuthSession>;
  me(accessToken: string): Promise<User>;
  logout(accessToken: string): Promise<void>;
  /** Updates name, email and photo. avatarUrl: undefined keeps it, null removes it. */
  updateProfile(accessToken: string, input: ProfileUpdate): Promise<User>;
}

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;
export const NAME_MIN_LENGTH = 2;
export const NAME_MAX_LENGTH = 50;
export const EMAIL_MAX_LENGTH = 254;
export const LOGIN_MAX_ATTEMPTS = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

// local@domain.tld: no spaces, one @, no leading/trailing or doubled dots, a 2+ letter TLD.
const EMAIL_RE = /^[A-Za-z0-9._%+'-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/;
// Latin or Urdu letters, spaces, and the punctuation real names use (Dr. Ali, O'Neil, Al-Haq).
const NAME_LETTERS = 'A-Za-z\\u00C0-\\u024F\\u0600-\\u06FF';
const NAME_RE = new RegExp(`^[${NAME_LETTERS}][${NAME_LETTERS} .'-]*$`);

// Validators return a code; screens turn it into English or Urdu text.
export type ValidationCode =
  | 'email_required'
  | 'email_invalid'
  | 'email_long'
  | 'password_required'
  | 'password_short'
  | 'password_long'
  | 'password_weak'
  | 'password_spaces'
  | 'password_confirm_required'
  | 'password_mismatch'
  | 'name_required'
  | 'name_short'
  | 'name_long'
  | 'name_invalid'
  | 'phone_invalid'
  | 'phone_taken'
  | 'identifier_required'
  | 'current_password_required'
  | 'current_password_wrong';

export const validationMessages: Record<ValidationCode, string> = {
  email_required: 'Enter your email address.',
  email_invalid: 'Enter a valid email address, for example name@example.com.',
  email_long: `Email address must be ${EMAIL_MAX_LENGTH} characters or fewer.`,
  password_required: 'Enter your password.',
  password_short: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
  password_long: `Password must be ${PASSWORD_MAX_LENGTH} characters or fewer.`,
  password_weak: 'Password must include at least one letter and one number.',
  password_spaces: 'Password cannot start or end with a space.',
  password_confirm_required: 'Enter your password again.',
  password_mismatch: 'Passwords do not match.',
  name_required: 'Enter your full name.',
  name_short: `Name must be at least ${NAME_MIN_LENGTH} characters.`,
  name_long: `Name must be ${NAME_MAX_LENGTH} characters or fewer.`,
  name_invalid: 'Name can only contain letters, spaces, hyphens, apostrophes and full stops.',
  phone_invalid: 'Enter a valid mobile number, for example 0300 1234567 or +92 300 1234567.',
  phone_taken: 'An account with this phone number already exists.',
  identifier_required: 'Enter your email address or phone number.',
  current_password_required: 'Enter your current password to change your email.',
  current_password_wrong: 'Your current password is not correct.',
};

/**
 * A phone number as +<country code><number>, or null if it is not one. Pakistani mobiles may be
 * typed as 03001234567, 0092 300 1234567 or +92-300-1234567; other countries need the + prefix.
 */
export function normalizePhone(raw: string): string | null {
  const s = raw.trim().replace(/[\s()-]/g, '');
  if (/^03\d{9}$/.test(s)) return `+92${s.slice(1)}`;
  if (/^0092\d{10}$/.test(s)) return `+${s.slice(2)}`;
  if (/^\+92\d{10}$/.test(s)) return /^\+923\d{9}$/.test(s) ? s : null;
  if (/^\+[1-9]\d{7,14}$/.test(s)) return s;
  return null;
}

export function validatePhone(phone: string): ValidationCode | null {
  return normalizePhone(phone) ? null : 'phone_invalid';
}

/** Sign-in takes an email address or a phone number (SRS 3.2.1). */
export const isEmailIdentifier = (identifier: string) => identifier.includes('@');

export function validateIdentifier(identifier: string): ValidationCode | null {
  if (!identifier.trim()) return 'identifier_required';
  return isEmailIdentifier(identifier) ? validateEmail(identifier) : validatePhone(identifier);
}

export function validateEmail(email: string): ValidationCode | null {
  const v = email.trim();
  if (!v) return 'email_required';
  if (v.length > EMAIL_MAX_LENGTH) return 'email_long';
  const local = v.split('@')[0];
  if (!EMAIL_RE.test(v) || v.includes('..') || local.startsWith('.') || local.endsWith('.')) return 'email_invalid';
  return null;
}

// ---------- Email typo suggestions ----------

// Real domains people often mistype. Known ones are never "corrected", so mail.com stays mail.com.
const COMMON_EMAIL_DOMAINS = [
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'rocketmail.com', 'hotmail.com', 'outlook.com',
  'live.com', 'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com',
  'gmx.com', 'mail.com', 'email.com', 'zoho.com', 'yandex.com', 'yahoo.co.uk', 'hotmail.co.uk',
];

// Endings that are almost always a slip of the finger, and what was meant.
const TLD_TYPOS: Record<string, string> = {
  con: 'com', cmo: 'com', ocm: 'com', comm: 'com', coom: 'com', cpm: 'com', vom: 'com', xom: 'com', 'com.com': 'com',
  nte: 'net', ner: 'net', nett: 'net', ogr: 'org', orgg: 'org', pkk: 'pk',
};

// Edits needed to turn a into b, counting a swap of two neighbouring letters as one.
function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/**
 * A likely correction for a mistyped email domain ("ali@gmial.con" → "ali@gmail.com"), or null when
 * the address looks right. Only a suggestion: the person decides, since unusual domains are real too.
 */
export function suggestEmail(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  const at = email.lastIndexOf('@');
  if (at < 1) return null;
  const local = email.slice(0, at);
  let domain = email.slice(at + 1).replace(/\.+$/, '');
  if (!domain || COMMON_EMAIL_DOMAINS.includes(domain)) return null;

  // A common provider with a letter or two wrong: gmial.com, gamil.con, hotmial.com, outlok.com.
  let best: string | null = null;
  let bestDistance = Infinity;
  for (const known of COMMON_EMAIL_DOMAINS) {
    const distance = editDistance(domain, known);
    if (distance < bestDistance) {
      best = known;
      bestDistance = distance;
    }
  }
  const allowed = domain.length >= 8 ? 2 : 1;
  if (best && bestDistance <= allowed) {
    // The same provider under a country ending is real (hotmail.fr, yahoo.co.in), unless the
    // ending is the start of the right one cut short (gmail.co → gmail.com).
    const cut = (d: string) => [d.slice(0, d.lastIndexOf('.')), d.slice(d.lastIndexOf('.') + 1)];
    const [name, tld] = cut(domain);
    const [bestName, bestTld] = cut(best);
    const countryVersion = name === bestName && tld.length === 2 && !bestTld.startsWith(tld);
    if (!countryVersion) return `${local}@${best}`;
  }

  // Any other domain with a mistyped ending: company.con → company.com.
  for (const [typo, fixed] of Object.entries(TLD_TYPOS)) {
    if (domain.endsWith(`.${typo}`)) {
      domain = `${domain.slice(0, -typo.length)}${fixed}`;
      return `${local}@${domain}`;
    }
  }
  return null;
}

// Full rules, used when an account sets a new password.
export function validatePassword(password: string): ValidationCode | null {
  if (!password) return 'password_required';
  if (password.length < PASSWORD_MIN_LENGTH) return 'password_short';
  if (password.length > PASSWORD_MAX_LENGTH) return 'password_long';
  if (password !== password.trim()) return 'password_spaces';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'password_weak';
  return null;
}

// The second copy typed on sign-up. Compared exactly: a space or a capital letter counts.
export function validatePasswordConfirm(password: string, confirm: string): ValidationCode | null {
  if (!confirm) return 'password_confirm_required';
  if (confirm !== password) return 'password_mismatch';
  return null;
}

export function validateName(name: string): ValidationCode | null {
  const v = name.trim().replace(/\s+/g, ' ');
  if (!v) return 'name_required';
  if (v.length < NAME_MIN_LENGTH) return 'name_short';
  if (v.length > NAME_MAX_LENGTH) return 'name_long';
  if (!NAME_RE.test(v)) return 'name_invalid';
  return null;
}

// 0–4, used by the strength meter on Register step 1.
export function passwordStrength(password: string): number {
  let score = 0;
  if (password.length >= PASSWORD_MIN_LENGTH) score++;
  if (/\d/.test(password)) score++;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password) || password.length >= 12) score++;
  return score;
}
