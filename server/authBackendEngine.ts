import crypto from 'node:crypto';
import type { UserProfile, UserRole } from '../src/types/auth.ts';
import {
  isSupabaseDurableStoreEnabled,
  readJsonStore,
  registerStoreReloader,
  writeJsonStore,
} from './jsonPersistence.ts';

export interface StoredAuthUser {
  id: string;
  fullNameBn: string;
  phone: string;
  email: string | null;
  role: UserRole;
  isActive: boolean;
  passwordSalt: string;
  passwordHash: string;
  tokenVersion: number;
  isDefaultDemoAccount: boolean;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface DemoCredentialHint {
  hasDefaultDemo: boolean;
  demoPhone: string | null;
  demoEmail: string | null;
  demoPassword: string | null;
}

export interface LoginResult {
  accessToken: string;
  user: UserProfile;
}

export interface UpdateOwnCredentialsInput {
  currentPassword: string;
  fullNameBn?: string;
  phone?: string;
  email?: string | null;
  newPassword?: string;
}

export interface UpdateOwnCredentialsResult {
  user: UserProfile;
  accessToken?: string;
}

export interface CreateUserInput {
  fullNameBn?: string;
  phone: string;
  email?: string | null;
  password: string;
  role?: UserRole;
}

export interface AdminUpdateUserInput {
  fullNameBn?: string;
  phone?: string;
  email?: string | null;
  role?: UserRole;
  isActive?: boolean;
  newPassword?: string;
}

interface SessionRecord {
  token: string;
  userId: string;
  tokenVersion: number;
  expiresAtMs: number;
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const BENGALI_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;
const AUTH_STORE_FILE = 'auth-store.json';
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

interface SignedSessionPayload {
  uid: string;
  fullNameBn: string;
  phone: string | null;
  email: string | null;
  role: UserRole;
  tv: number;
  exp: number;
}

let warnedMissingSessionSecret = false;

export function getBootstrappedAdminEmail(): string {
  return (
    process.env.BOOTSTRAPPED_ADMIN_EMAIL?.trim().toLowerCase() ||
    process.env.ADMIN_EMAIL?.trim().toLowerCase() ||
    ''
  );
}

export function getSessionSigningSecret(): string {
  const explicit = process.env.SESSION_SECRET?.trim();
  if (explicit && explicit.length >= 16) return explicit;
  const adminPw = process.env.ADMIN_PASSWORD?.trim();
  if (adminPw && adminPw.length >= 6) {
    if (!warnedMissingSessionSecret) {
      warnedMissingSessionSecret = true;
      console.warn(
        '[mfm-auth] SESSION_SECRET is not set; deriving session signing key from ADMIN_PASSWORD. Set a 32+ char SESSION_SECRET in Vercel Environment Variables for best security.'
      );
    }
    return crypto.createHash('sha256').update(`mfm-session:${adminPw}`).digest('hex');
  }
  if (!warnedMissingSessionSecret) {
    warnedMissingSessionSecret = true;
    console.warn(
      '[mfm-auth] SESSION_SECRET is missing or shorter than 16 chars; using an ephemeral per-instance secret. Password sessions will reset on cold start until SESSION_SECRET is configured.'
    );
  }
  return EPHEMERAL_FALLBACK_SECRET;
}

function signSessionPayload(payload: SignedSessionPayload): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSigningSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `mfm1.${encodedPayload}.${sig}`;
}

function parseAndVerifySignedToken(token: string): SignedSessionPayload | null {
  if (!token.startsWith('mfm1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSessionSigningSecret())
      .update(encodedPayload)
      .digest('base64url');
    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (providedBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) return null;

    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as Partial<SignedSessionPayload>;

    if (
      !payload.uid ||
      typeof payload.exp !== 'number' ||
      Date.now() > payload.exp ||
      (payload.role !== 'admin' && payload.role !== 'accountant' && payload.role !== 'viewer')
    ) {
      return null;
    }

    return {
      uid: payload.uid,
      fullNameBn: typeof payload.fullNameBn === 'string' ? payload.fullNameBn : 'ব্যবহারকারী',
      phone: typeof payload.phone === 'string' ? payload.phone : null,
      email: typeof payload.email === 'string' ? payload.email : null,
      role: payload.role,
      tv: typeof payload.tv === 'number' ? payload.tv : 1,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

export function normalizeBengaliDigits(input: string): string {
  let out = input;
  for (let i = 0; i < BENGALI_DIGITS.length; i += 1) {
    out = out.replaceAll(BENGALI_DIGITS[i], String(i));
  }
  return out;
}

export function normalizePhoneNumber(raw: string): string | null {
  const ascii = normalizeBengaliDigits(raw).trim();
  const compact = ascii.replace(/[\s\-().]/g, '');
  let candidate = compact;
  if (candidate.startsWith('+8801')) {
    candidate = candidate.slice(3);
  } else if (candidate.startsWith('8801')) {
    candidate = candidate.slice(2);
  }
  if (/^01[3-9]\d{8}$/.test(candidate)) {
    return candidate;
  }
  return null;
}

export function normalizeEmailAddress(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function hashPassword(plainPassword: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(plainPassword, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(plainPassword: string, salt: string, expectedHashHex: string): boolean {
  try {
    const derived = crypto.scryptSync(plainPassword, salt, 64);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function toSafeUserProfile(user: StoredAuthUser): UserProfile {
  return {
    id: user.id,
    email: user.email,
    fullNameBn: user.fullNameBn,
    phone: user.phone,
    role: user.role,
    isActive: user.isActive,
  };
}

class AuthBackendStore {
  private users: StoredAuthUser[] = [];
  private sessions = new Map<string, SessionRecord>();
  private revokedTokens = new Set<string>();

  constructor() {
    this.reloadFromPersistence();
    if (!isSupabaseDurableStoreEnabled() && this.users.length > 0 && !readJsonStore<{ users?: StoredAuthUser[] }>(AUTH_STORE_FILE)) {
      this.persistUsers();
    }
    registerStoreReloader(AUTH_STORE_FILE, () => this.reloadFromPersistence());
  }

  private createBootstrapAdminFromEnv(): StoredAuthUser | null {
    const rawPassword = process.env.ADMIN_PASSWORD?.trim() ?? '';
    const normalizedPhone = normalizePhoneNumber(process.env.ADMIN_PHONE ?? '');
    const normalizedEmail = normalizeEmailAddress(process.env.ADMIN_EMAIL);

    if (rawPassword.length < 6 || (!normalizedPhone && !normalizedEmail)) {
      return null;
    }

    const nowIso = new Date().toISOString();
    const adminCreds = hashPassword(rawPassword);
    const fullNameBn = process.env.ADMIN_NAME_BN?.trim() || 'প্রধান অ্যাডমিন';

    return {
      id: 'usr-admin-bootstrap',
      fullNameBn,
      phone: normalizedPhone ?? '',
      email: normalizedEmail,
      role: 'admin',
      isActive: true,
      passwordSalt: adminCreds.salt,
      passwordHash: adminCreds.hash,
      tokenVersion: 1,
      isDefaultDemoAccount: false,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
  }

  /**
   * Merges the env-configured bootstrap admin without ever wiping out or overwriting
   * previously persisted staff users or modified admin credentials.
   */
  private mergeBootstrapAdminIfMissing(existingUsers: StoredAuthUser[]): StoredAuthUser[] {
    const normalizedPhone = normalizePhoneNumber(process.env.ADMIN_PHONE ?? '');
    const normalizedEmail = normalizeEmailAddress(process.env.ADMIN_EMAIL);

    const alreadyPresent = existingUsers.some(
      (u) =>
        u.id === 'usr-admin-bootstrap' ||
        (normalizedPhone && u.phone === normalizedPhone) ||
        (normalizedEmail && u.email && u.email.toLowerCase() === normalizedEmail)
    );
    if (alreadyPresent) {
      return existingUsers;
    }

    const bootstrapAdmin = this.createBootstrapAdminFromEnv();
    if (!bootstrapAdmin) {
      return existingUsers;
    }

    return [...existingUsers, bootstrapAdmin];
  }

  reloadFromPersistence(): void {
    const saved = readJsonStore<{ users?: StoredAuthUser[] }>(AUTH_STORE_FILE);
    const persistedUsers =
      saved && Array.isArray(saved.users)
        ? saved.users.filter((u): u is StoredAuthUser => Boolean(u && u.id))
        : [];
    this.users = this.mergeBootstrapAdminIfMissing(persistedUsers);
  }

  private persistUsers(): void {
    writeJsonStore(AUTH_STORE_FILE, { users: this.users });
  }

  private issueSession(user: StoredAuthUser): string {
    const token = signSessionPayload({
      uid: user.id,
      fullNameBn: user.fullNameBn,
      phone: user.phone || null,
      email: user.email,
      role: user.role,
      tv: user.tokenVersion,
      exp: Date.now() + SESSION_TTL_MS,
    });
    this.sessions.set(token, {
      token,
      userId: user.id,
      tokenVersion: user.tokenVersion,
      expiresAtMs: Date.now() + SESSION_TTL_MS,
    });
    return token;
  }

  private revokeUserSessions(userId: string): void {
    for (const [token, session] of this.sessions.entries()) {
      if (session.userId === userId) {
        this.sessions.delete(token);
        this.revokedTokens.add(token);
      }
    }
  }

  getDemoHint(): DemoCredentialHint {
    return {
      hasDefaultDemo: false,
      demoPhone: null,
      demoEmail: null,
      demoPassword: null,
    };
  }

  loginWithIdentifier(identifier: string, password: string): LoginResult {
    const rawId = identifier.trim();
    const normalizedPhone = normalizePhoneNumber(rawId);
    const normalizedEmail = rawId.includes('@') ? normalizeEmailAddress(rawId) : null;

    if (!normalizedPhone && !normalizedEmail) {
      throw new Error('সঠিক ১১ ডিজিটের মোবাইল নম্বর অথবা ইমেইল ঠিকানা লিখুন।');
    }

    const user = this.users.find((u) => {
      if (normalizedPhone && u.phone === normalizedPhone) return true;
      if (normalizedEmail && u.email && u.email.toLowerCase() === normalizedEmail) return true;
      return false;
    });

    if (!user) {
      // Constant-work dummy hash check
      verifyPassword(password, '0000000000000000', '00'.repeat(64));
      throw new Error('মোবাইল নম্বর/ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।');
    }

    const validPassword = verifyPassword(password, user.passwordSalt, user.passwordHash);
    if (!validPassword) {
      throw new Error('মোবাইল নম্বর/ইমেইল অথবা পাসওয়ার্ড সঠিক নয়।');
    }

    if (!user.isActive) {
      throw new Error(
        'আপনার এক্সেস সাময়িকভাবে নিষ্ক্রিয় করা হয়েছে। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।'
      );
    }

    const accessToken = this.issueSession(user);
    return {
      accessToken,
      user: toSafeUserProfile(user),
    };
  }

  loginWithVerifiedGoogleEmail(params: {
    email: string;
    displayName: string;
    role: UserRole;
  }): LoginResult {
    const normalizedEmail = normalizeEmailAddress(params.email);
    if (!normalizedEmail) {
      throw new Error('অবৈধ গুগল ইমেইল ঠিকানা।');
    }

    let user = this.users.find(
      (u) => u.email && u.email.toLowerCase() === normalizedEmail
    );

    if (!user) {
      const nowIso = new Date().toISOString();
      const { salt, hash } = hashPassword(crypto.randomBytes(24).toString('hex'));
      const uniqueNum = String(Date.now()).slice(-8);
      user = {
        id: `usr-g-${crypto.randomUUID().slice(0, 8)}`,
        fullNameBn: params.displayName.trim() || 'মাদ্রাসা ব্যবহারকারী',
        phone: `019${uniqueNum}`,
        email: normalizedEmail,
        role: params.role,
        isActive: true,
        passwordSalt: salt,
        passwordHash: hash,
        tokenVersion: 1,
        isDefaultDemoAccount: false,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      };
      this.users.push(user);
      this.persistUsers();
    }

    if (!user.isActive) {
      throw new Error(
        'আপনার এক্সেস সাময়িকভাবে নিষ্ক্রিয় করা হয়েছে। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।'
      );
    }

    const accessToken = this.issueSession(user);
    return {
      accessToken,
      user: toSafeUserProfile(user),
    };
  }

  ensureGoogleUserRecord(params: {
    email: string;
    displayName: string;
    role: UserRole;
  }): UserProfile {
    const normalizedEmail = normalizeEmailAddress(params.email);
    if (!normalizedEmail) {
      throw new Error('অবৈধ গুগল ইমেইল ঠিকানা।');
    }

    let user = this.users.find(
      (u) => u.email && u.email.toLowerCase() === normalizedEmail
    );

    if (!user) {
      const nowIso = new Date().toISOString();
      const { salt, hash } = hashPassword(crypto.randomBytes(24).toString('hex'));
      const stableSuffix = crypto
        .createHash('sha256')
        .update(normalizedEmail)
        .digest('hex')
        .slice(0, 8);
      const uniqueNum = String(parseInt(stableSuffix, 16) % 100000000).padStart(8, '0');
      user = {
        id: `usr-g-${stableSuffix}`,
        fullNameBn: params.displayName.trim() || 'মাদ্রাসা ব্যবহারকারী',
        phone: `019${uniqueNum}`,
        email: normalizedEmail,
        role: params.role,
        isActive: true,
        passwordSalt: salt,
        passwordHash: hash,
        tokenVersion: 1,
        isDefaultDemoAccount: false,
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
      };
      this.users.push(user);
      this.persistUsers();
    } else {
      const bootstrappedEmail = getBootstrappedAdminEmail();
      if (bootstrappedEmail && user.role !== params.role && normalizedEmail === bootstrappedEmail) {
        user.role = 'admin';
        user.isActive = true;
        user.updatedAtIso = new Date().toISOString();
        this.persistUsers();
      }
    }

    if (!user.isActive) {
      throw new Error(
        'আপনার এক্সেস সাময়িকভাবে নিষ্ক্রিয় করা হয়েছে। অনুগ্রহ করে অ্যাডমিনের সাথে যোগাযোগ করুন।'
      );
    }

    return toSafeUserProfile(user);
  }

  verifySessionToken(token: string | null | undefined): UserProfile | null {
    if (!token || this.revokedTokens.has(token)) return null;

    if (token.startsWith('mfm1.')) {
      const payload = parseAndVerifySignedToken(token);
      if (!payload) return null;

      const user = this.users.find((u) => u.id === payload.uid);
      if (user) {
        if (!user.isActive || user.tokenVersion !== payload.tv) {
          this.revokedTokens.add(token);
          this.sessions.delete(token);
          return null;
        }
        return toSafeUserProfile(user);
      }

      // Cold-started serverless instance without /tmp state: trust verified HMAC payload
      return {
        id: payload.uid,
        email: payload.email,
        fullNameBn: payload.fullNameBn,
        phone: payload.phone,
        role: payload.role,
        isActive: true,
      };
    }

    const session = this.sessions.get(token);
    if (!session) return null;

    if (Date.now() > session.expiresAtMs) {
      this.sessions.delete(token);
      return null;
    }

    const user = this.users.find((u) => u.id === session.userId);
    if (!user || !user.isActive || user.tokenVersion !== session.tokenVersion) {
      this.sessions.delete(token);
      return null;
    }

    return toSafeUserProfile(user);
  }

  logout(token: string | null | undefined): void {
    if (!token) return;
    this.sessions.delete(token);
    this.revokedTokens.add(token);
    if (this.revokedTokens.size > 2000) {
      const oldest = this.revokedTokens.values().next().value;
      if (oldest) this.revokedTokens.delete(oldest);
    }
  }

  updateOwnCredentials(
    userId: string,
    input: UpdateOwnCredentialsInput
  ): UpdateOwnCredentialsResult {
    const user = this.users.find((u) => u.id === userId);
    if (!user) {
      throw new Error('ব্যবহারকারীর অ্যাকাউন্ট পাওয়া যায়নি।');
    }

    if (!verifyPassword(input.currentPassword, user.passwordSalt, user.passwordHash)) {
      throw new Error('বর্তমান পাসওয়ার্ডটি সঠিক নয়। পুনরায় যাচাই করুন।');
    }

    let nextPhone = user.phone;
    if (typeof input.phone === 'string' && input.phone.trim() !== '') {
      const normalized = normalizePhoneNumber(input.phone);
      if (!normalized) {
        throw new Error('সঠিক ১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর দিন (যেমন: ০১৭১১০০০০০১)।');
      }
      const phoneConflict = this.users.find((u) => u.id !== user.id && u.phone === normalized);
      if (phoneConflict) {
        throw new Error('এই মোবাইল নম্বরটি ইতোমধ্যে অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে।');
      }
      nextPhone = normalized;
    }

    let nextEmail = user.email;
    if (input.email !== undefined) {
      if (input.email === null || input.email.trim() === '') {
        nextEmail = null;
      } else {
        const normalized = normalizeEmailAddress(input.email);
        if (!normalized) {
          throw new Error('সঠিক ইমেইল ঠিকানা লিখুন।');
        }
        const emailConflict = this.users.find(
          (u) => u.id !== user.id && u.email && u.email.toLowerCase() === normalized
        );
        if (emailConflict) {
          throw new Error('এই ইমেইল ঠিকানাটি ইতোমধ্যে অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে।');
        }
        nextEmail = normalized;
      }
    }

    const nextName =
      typeof input.fullNameBn === 'string' && input.fullNameBn.trim().length >= 2
        ? input.fullNameBn.trim()
        : user.fullNameBn;

    let credentialsChanged = nextPhone !== user.phone || nextEmail !== user.email;
    let rotatedToken: string | undefined;

    if (typeof input.newPassword === 'string' && input.newPassword.length > 0) {
      if (input.newPassword.length < 6) {
        throw new Error('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      }
      const nextHash = hashPassword(input.newPassword);
      user.passwordSalt = nextHash.salt;
      user.passwordHash = nextHash.hash;
      user.tokenVersion += 1;
      credentialsChanged = true;
      this.revokeUserSessions(user.id);
      rotatedToken = this.issueSession(user);
    }

    user.fullNameBn = nextName;
    user.phone = nextPhone;
    user.email = nextEmail;
    if (credentialsChanged) {
      user.isDefaultDemoAccount = false;
    }
    user.updatedAtIso = new Date().toISOString();

    this.persistUsers();

    return {
      user: toSafeUserProfile(user),
      accessToken: rotatedToken,
    };
  }

  listUsers(): UserProfile[] {
    return this.users.map(toSafeUserProfile);
  }

  createUserByAdmin(input: CreateUserInput): UserProfile {
    const normalizedPhone = normalizePhoneNumber(input.phone);
    if (!normalizedPhone) {
      throw new Error('সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন (যেমন: ০১৮১২৩৪৫৬৭৮)।');
    }

    if (this.users.some((u) => u.phone === normalizedPhone)) {
      throw new Error('এই মোবাইল নম্বরের জন্য ইতোমধ্যে একটি অ্যাকাউন্ট রয়েছে।');
    }

    let normalizedEmail: string | null = null;
    if (input.email && input.email.trim() !== '') {
      normalizedEmail = normalizeEmailAddress(input.email);
      if (!normalizedEmail) {
        throw new Error('সঠিক ইমেইল ঠিকানা দিন অথবা ঘরটি খালি রাখুন।');
      }
      if (this.users.some((u) => u.email && u.email.toLowerCase() === normalizedEmail)) {
        throw new Error('এই ইমেইল ঠিকানাটি ইতোমধ্যে ব্যবহৃত হচ্ছে।');
      }
    }

    if (!input.password || input.password.length < 6) {
      throw new Error('পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
    }

    const role: UserRole =
      input.role === 'admin' || input.role === 'viewer' ? input.role : 'accountant';
    const fullNameBn =
      input.fullNameBn && input.fullNameBn.trim().length >= 2
        ? input.fullNameBn.trim()
        : role === 'admin'
          ? 'সহকারী অ্যাডমিন'
          : 'সহকারী হিসাবরক্ষক';

    const { salt, hash } = hashPassword(input.password);
    const nowIso = new Date().toISOString();

    const created: StoredAuthUser = {
      id: `usr-${crypto.randomUUID().slice(0, 8)}`,
      fullNameBn,
      phone: normalizedPhone,
      email: normalizedEmail,
      role,
      isActive: true,
      passwordSalt: salt,
      passwordHash: hash,
      tokenVersion: 1,
      isDefaultDemoAccount: false,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    this.users.push(created);
    this.persistUsers();
    return toSafeUserProfile(created);
  }

  updateUserByAdmin(targetUserId: string, input: AdminUpdateUserInput): UserProfile {
    const target = this.users.find((u) => u.id === targetUserId);
    if (!target) {
      throw new Error('নির্বাচিত ব্যবহারকারীকে পাওয়া যায়নি।');
    }

    const nextRole = input.role ?? target.role;
    const nextIsActive = input.isActive !== undefined ? input.isActive : target.isActive;

    // Last active admin protection
    if (
      target.role === 'admin' &&
      target.isActive &&
      (nextRole !== 'admin' || !nextIsActive)
    ) {
      const otherActiveAdmins = this.users.filter(
        (u) => u.id !== target.id && u.role === 'admin' && u.isActive
      );
      if (otherActiveAdmins.length === 0) {
        throw new Error(
          'সিস্টেমে অন্তত একজন সক্রিয় অ্যাডমিন থাকা আবশ্যক। শেষ সক্রিয় অ্যাডমিনকে নিষ্ক্রিয় বা ভূমিকা পরিবর্তন করা যাবে না।'
        );
      }
    }

    if (typeof input.phone === 'string' && input.phone.trim() !== '') {
      const normalized = normalizePhoneNumber(input.phone);
      if (!normalized) {
        throw new Error('সঠিক ১১ ডিজিটের মোবাইল নম্বর দিন।');
      }
      if (this.users.some((u) => u.id !== target.id && u.phone === normalized)) {
        throw new Error('এই মোবাইল নম্বরটি অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে।');
      }
      if (normalized !== target.phone) {
        target.isDefaultDemoAccount = false;
      }
      target.phone = normalized;
    }

    if (input.email !== undefined) {
      if (input.email === null || input.email.trim() === '') {
        target.email = null;
      } else {
        const normalized = normalizeEmailAddress(input.email);
        if (!normalized) {
          throw new Error('সঠিক ইমেইল ঠিকানা দিন।');
        }
        if (
          this.users.some(
            (u) => u.id !== target.id && u.email && u.email.toLowerCase() === normalized
          )
        ) {
          throw new Error('এই ইমেইল ঠিকানাটি অন্য অ্যাকাউন্টে ব্যবহৃত হচ্ছে।');
        }
        target.email = normalized;
      }
    }

    if (typeof input.fullNameBn === 'string' && input.fullNameBn.trim().length >= 2) {
      target.fullNameBn = input.fullNameBn.trim();
    }

    let shouldRevoke = false;

    if (typeof input.newPassword === 'string' && input.newPassword.length > 0) {
      if (input.newPassword.length < 6) {
        throw new Error('নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।');
      }
      const nextHash = hashPassword(input.newPassword);
      target.passwordSalt = nextHash.salt;
      target.passwordHash = nextHash.hash;
      target.isDefaultDemoAccount = false;
      shouldRevoke = true;
    }

    if (nextRole !== target.role || nextIsActive !== target.isActive) {
      shouldRevoke = true;
    }

    target.role = nextRole;
    target.isActive = nextIsActive;

    if (shouldRevoke) {
      target.tokenVersion += 1;
      this.revokeUserSessions(target.id);
    }

    target.updatedAtIso = new Date().toISOString();
    this.persistUsers();
    return toSafeUserProfile(target);
  }
}

export const authBackendStore = new AuthBackendStore();
