import express, { type NextFunction, type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { z } from 'zod';
import {
  authBackendStore,
  getBootstrappedAdminEmail,
  getSessionSigningSecret,
} from './server/authBackendEngine.ts';
import { expenseBackendStore } from './server/expenseBackendEngine.ts';
import { feeBackendStore, type BackendStudentRef } from './server/feeBackendEngine.ts';
import { invoiceBackendStore } from './server/invoiceBackendEngine.ts';
import {
  flushDirtyJsonStores,
  hasDirtyJsonStores,
  hydrateAllJsonStores,
  initSyncFolderWatching,
  logStorageModeOnce,
  reloadAllRegisteredStoresFromSyncFolder,
} from './server/jsonPersistence.ts';
import {
  createSyncBackupPayload,
  getSyncStatusSnapshot,
  isSyncFolderStoreEnabled,
  restoreSyncBackupPayload,
  stopSyncFolderWatcher,
  type SyncBackupPayload,
} from './server/syncFolderStore.ts';
import { paymentBackendStore } from './server/paymentBackendEngine.ts';
import { receiptBackendStore } from './server/receiptBackendEngine.ts';
import { studentsBackendStore } from './server/studentsBackendEngine.ts';
import { waiverArrearsBackendStore } from './server/waiverArrearsBackendEngine.ts';
import type { UserProfile, UserRole } from './src/types/auth.ts';

const DURABLE_SAVE_ERROR_BN =
  'ডেটাবেসে তথ্য সংরক্ষণ করা যায়নি। অনুগ্রহ করে ইন্টারনেট সংযোগ যাচাই করে আবার চেষ্টা করুন।';
const DURABLE_LOAD_ERROR_BN =
  'ডেটাবেস থেকে তথ্য লোড করা যায়নি। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।';

async function commitDurableWrite(res: Response, sendSuccess: () => void): Promise<void> {
  try {
    await flushDirtyJsonStores();
    sendSuccess();
  } catch (err) {
    console.error('[mfm-storage] Durable Supabase upsert failed:', err);
    if (!res.headersSent) {
      res.status(503).json({ error: DURABLE_SAVE_ERROR_BN });
    }
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseClientConfig {
  apiKey?: string;
  projectId?: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseAppletConfig(): FirebaseClientConfig {
  const candidates = [
    path.resolve(__dirname, 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];
  for (const configPath of candidates) {
    try {
      if (fs.existsSync(configPath)) {
        return JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseClientConfig;
      }
    } catch {
      // Try next candidate cleanly
    }
  }
  return {};
}

const firebaseAppletConfig = loadFirebaseAppletConfig();

const yearMonthRegex = /^\d{4}-(0[1-9]|1[0-2])$/;
const billingMonthFirstDayRegex = /^\d{4}-(0[1-9]|1[0-2])-01$/;

const invoicePreviewBodySchema = z.object({
  billingMonth: z
    .string()
    .regex(billingMonthFirstDayRegex, 'বিলিং মাস অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) হতে হবে।'),
  excludedStudentIds: z.array(z.string().trim().min(1).max(120)).max(600).default([]),
});

const invoiceGenerateBodySchema = z.object({
  billingMonth: z
    .string()
    .regex(billingMonthFirstDayRegex, 'বিলিং মাস অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) হতে হবে।'),
  excludedStudentIds: z.array(z.string().trim().min(1).max(120)).max(600).default([]),
  noteBn: z.string().trim().max(200).nullable().optional(),
});

const feeLineItemSchema = z.object({
  key: z.enum([
    'admission_form',
    'admission_fee',
    'session_fee',
    'accommodation_charge',
    'monthly_hostel_fee',
    'monthly_tuition_fee',
    'examination_fee',
    'madrasah_sports_dress',
    'book_khata_diary_syllabus',
    'study_tour',
    'magazine_generator_fee',
    'board_charge',
    'edu_culture_id_card',
  ]),
  amountPaisa: z.number().int().min(0).max(50000000),
  monthLabelBn: z.string().trim().max(120).nullable().optional(),
});

const paymentAllocationPreviewSchema = z
  .object({
    studentId: z.string().trim().min(1, 'শিক্ষার্থী নির্বাচন করুন'),
    invoiceIds: z.array(z.string().trim().min(1).max(120)).max(36).default([]),
    amountPaisa: z.number().int().min(0).max(50000000),
    allowExcessAsCredit: z.boolean().default(false),
    feeItems: z.array(feeLineItemSchema).max(20).optional(),
    tuitionMonthLabelBn: z.string().trim().max(120).nullable().optional(),
  })
  .refine(
    (data) =>
      data.invoiceIds.length > 0 ||
      (data.feeItems?.some((item) => item.amountPaisa > 0) ?? false),
    {
      message: 'অন্তত একটি বকেয়া বিল অথবা ফি খাত নির্বাচন করুন',
      path: ['invoiceIds'],
    }
  );

const collectStudentPaymentSchema = z
  .object({
    studentId: z.string().trim().min(1, 'শিক্ষার্থী নির্বাচন করুন'),
    invoiceIds: z.array(z.string().trim().min(1).max(120)).max(36).default([]),
    amountPaisa: z.number().int().positive('টাকার পরিমাণ শূন্যের চেয়ে বেশি হতে হবে').max(50000000),
    paymentMethod: z.enum(['cash', 'bkash', 'nagad', 'bank', 'other']),
    transactionRef: z.string().trim().max(64).nullable().optional(),
    noteBn: z.string().trim().max(180).nullable().optional(),
    idempotencyKey: z.string().trim().min(8, 'আইডেমপোটেন্সি কী আবশ্যক').max(128),
    allowExcessAsCredit: z.boolean().default(false),
    feeItems: z.array(feeLineItemSchema).max(20).optional(),
    tuitionMonthLabelBn: z.string().trim().max(120).nullable().optional(),
    rollNo: z.string().trim().max(30).nullable().optional(),
  })
  .refine(
    (data) =>
      data.invoiceIds.length > 0 ||
      (data.feeItems?.some((item) => item.amountPaisa > 0) ?? false),
    {
      message: 'অন্তত একটি বকেয়া বিল অথবা ফি খাত নির্বাচন করুন',
      path: ['invoiceIds'],
    }
  );

const createWaiverRequestSchema = z.object({
  studentId: z.string().trim().min(1, 'শিক্ষার্থী নির্বাচন করুন'),
  waiverType: z.enum(['full', 'partial']),
  waiverPaisa: z.number().int().min(0).max(20000000),
  effectiveBillingMonth: z
    .string()
    .regex(billingMonthFirstDayRegex, 'কার্যকর বিলিং মাস অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) হতে হবে।'),
  reasonBn: z.string().trim().min(3, 'ছাড়ের কারণ কমপক্ষে ৩ অক্ষরে লিখুন').max(240),
  approveImmediately: z.boolean().default(false),
});

const decideWaiverSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  decisionNoteBn: z.string().trim().max(240).nullable().optional(),
});

const madrasaProfileUpdateSchema = z.object({
  madrasaNameBn: z.string().trim().min(3, 'মাদ্রাসার নাম কমপক্ষে ৩ অক্ষরে লিখুন').max(140),
  madrasaTaglineBn: z.string().trim().max(160).default(''),
  addressBn: z.string().trim().min(5, 'মাদ্রাসার ঠিকানা লিখুন').max(240),
  phoneBn: z.string().trim().min(6, 'মাদ্রাসার ফোন নম্বর লিখুন').max(80),
  email: z.string().trim().email('সঠিক ইমেইল দিন').nullable().optional().or(z.literal('')),
  footerNoteBn: z.string().trim().max(240).default(''),
});

const classDefaultBodySchema = z.object({
  classNameBn: z.string().trim().min(1, 'শ্রেণি নির্বাচন করুন').max(80),
  defaultMonthlyFeePaisa: z.number().int().min(0).max(20000000),
  effectiveFromMonth: z.string().regex(yearMonthRegex, 'সঠিক মাস (YYYY-MM) প্রদান করুন'),
  noteBn: z.string().trim().max(200).nullable().optional(),
});

const studentScheduleBodySchema = z.object({
  studentId: z.string().trim().min(1, 'শিক্ষার্থী নির্বাচন করুন'),
  feeMode: z.enum(['class_default', 'custom_override', 'full_waiver']),
  customFeePaisa: z.number().int().min(0).max(20000000),
  waiverType: z.enum(['none', 'partial', 'full']),
  waiverPaisa: z.number().int().min(0).max(20000000),
  effectiveFromMonth: z.string().regex(yearMonthRegex, 'সঠিক মাস (YYYY-MM) প্রদান করুন'),
  reasonBn: z.string().trim().max(240).nullable().optional(),
});

const syncStudentsSchema = z.object({
  students: z
    .array(
      z.object({
        id: z.string().min(1),
        studentCode: z.string().min(1),
        fullNameBn: z.string().min(1),
        fatherNameBn: z.string(),
        guardianPhone: z.string().nullable().optional(),
        classNameBn: z.string().min(1),
        isActive: z.boolean(),
        isArchived: z.boolean(),
        customMonthlyFeePaisa: z.number().int().min(0).optional(),
      })
    )
    .max(600),
});

const authLoginSchema = z.object({
  identifier: z.string().trim().min(1, 'মোবাইল নম্বর অথবা ইমেইল লিখুন').max(140),
  password: z.string().min(1, 'পাসওয়ার্ড লিখুন').max(128),
});

const authChangeCredentialsSchema = z.object({
  currentPassword: z.string().min(1, 'বর্তমান পাসওয়ার্ড লিখুন').max(128),
  fullNameBn: z.string().trim().min(2, 'নাম কমপক্ষে ২ অক্ষরের হতে হবে').max(100).optional(),
  phone: z.string().trim().min(11, '১১ ডিজিটের মোবাইল নম্বর দিন').max(30).optional(),
  email: z.string().trim().max(140).nullable().optional(),
  newPassword: z.string().max(128).optional(),
});

const authCreateUserSchema = z.object({
  fullNameBn: z.string().trim().max(100).optional(),
  phone: z.string().trim().min(11, '১১ ডিজিটের মোবাইল নম্বর দিন').max(30),
  email: z.string().trim().max(140).nullable().optional(),
  password: z.string().min(6, 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে').max(128),
  role: z.enum(['admin', 'accountant', 'viewer']).optional(),
});

const authUpdateUserSchema = z.object({
  fullNameBn: z.string().trim().min(2, 'নাম কমপক্ষে ২ অক্ষরের হতে হবে').max(100).optional(),
  phone: z.string().trim().min(11, '১১ ডিজিটের মোবাইল নম্বর দিন').max(30).optional(),
  email: z.string().trim().max(140).nullable().optional(),
  role: z.enum(['admin', 'accountant', 'viewer']).optional(),
  isActive: z.boolean().optional(),
  newPassword: z.string().max(128).optional(),
});

const googleLoginSchema = z.object({
  idToken: z.string().trim().min(20, 'বৈধ গুগল টোকেন প্রদান করুন').max(8192),
});

const studentPayloadSchema = z.object({
  fullNameBn: z.string().trim().min(1, 'শিক্ষার্থীর নাম লিখুন').max(140),
  fatherNameBn: z.string().trim().max(140).default(''),
  guardianPhone: z.string().trim().max(32).default(''),
  classNameBn: z.string().trim().min(1, 'শ্রেণি নির্বাচন করুন').max(80),
  sectionNameBn: z.string().trim().max(60).default(''),
  admissionDate: z.string().trim().max(20).default(() => new Date().toISOString().slice(0, 10)),
  status: z.enum(['active', 'inactive', 'transferred']).default('active'),
  isResidential: z.boolean().default(false),
  customMonthlyFeePaisa: z.number().int().min(0).max(50000000).default(0),
  customBoardingFeePaisa: z.number().int().min(0).max(50000000).default(0),
  waiverPaisa: z.number().int().min(0).max(50000000).default(0),
});

const createExpenseSchema = z.object({
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'সঠিক তারিখ (YYYY-MM-DD) দিন'),
  category: z.enum([
    'salary',
    'boarding_bazar',
    'utilities',
    'maintenance_rent',
    'books_stationery',
    'other',
  ]),
  titleBn: z.string().trim().min(2, 'খরচের বিবরণ কমপক্ষে ২ অক্ষরে লিখুন').max(180),
  amountPaisa: z.number().int().positive('খরচের পরিমাণ শূন্যের চেয়ে বেশি হতে হবে').max(50000000),
  paymentMethod: z.enum(['cash', 'bkash', 'nagad', 'bank', 'other']),
  paidToBn: z.string().trim().max(140).nullable().optional(),
  noteBn: z.string().trim().max(260).nullable().optional(),
});

interface AuthenticatedRequest extends Request {
  authUser?: UserProfile;
}

function extractBearerToken(req: Request): string | null {
  const authHeader = req.header('authorization');
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1].trim() : null;
}

const FIREBASE_TOKEN_CACHE_TTL_MS = 2 * 60 * 1000;
const FIREBASE_TOKEN_CACHE_MAX = 200;
const verifiedFirebaseTokenCache = new Map<
  string,
  { user: UserProfile; expiresAtMs: number }
>();

function looksLikeJwt(token: string): boolean {
  return !token.startsWith('mfm1.') && token.split('.').length === 3 && token.length > 60;
}

function hashTokenCacheKey(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function pruneFirebaseTokenCache(): void {
  const now = Date.now();
  for (const [k, entry] of verifiedFirebaseTokenCache.entries()) {
    if (entry.expiresAtMs <= now) {
      verifiedFirebaseTokenCache.delete(k);
    }
  }
  while (verifiedFirebaseTokenCache.size > FIREBASE_TOKEN_CACHE_MAX) {
    const oldest = verifiedFirebaseTokenCache.keys().next().value;
    if (!oldest) break;
    verifiedFirebaseTokenCache.delete(oldest);
  }
}

async function verifyFirebaseIdTokenAndResolveUser(idToken: string): Promise<{
  user: UserProfile | null;
  status: number;
  error?: string;
}> {
  const cacheKey = hashTokenCacheKey(idToken);
  const cached = verifiedFirebaseTokenCache.get(cacheKey);
  if (cached && cached.expiresAtMs > Date.now()) {
    return { user: cached.user, status: 200 };
  }

  const apiKey = firebaseAppletConfig.apiKey;
  const projectId = firebaseAppletConfig.projectId;
  const databaseId = firebaseAppletConfig.firestoreDatabaseId || '(default)';
  if (!apiKey || !projectId) {
    return { user: null, status: 503, error: 'ফায়ারবেস কনফিগারেশন অনুপস্থিত।' };
  }

  try {
    const verifyRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!verifyRes.ok) {
      return { user: null, status: 401, error: 'গুগল টোকেন যাচাই করা যায়নি। পুনরায় লগইন করুন।' };
    }

    const verifyJson = (await verifyRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
      }>;
    };
    const fbUser = verifyJson.users?.[0];
    const email = fbUser?.email?.trim().toLowerCase() ?? '';
    const uid = fbUser?.localId?.trim() ?? '';

    if (!fbUser || !email || !uid || !fbUser.emailVerified) {
      return { user: null, status: 401, error: 'ভেরিফায়েড গুগল ইমেইল পাওয়া যায়নি।' };
    }

    let resolvedRole: UserRole | null = null;
    const bootstrappedAdminEmail = getBootstrappedAdminEmail();
    if (bootstrappedAdminEmail && email === bootstrappedAdminEmail) {
      resolvedRole = 'admin';
    } else {
      const fsBase = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        projectId
      )}/databases/${encodeURIComponent(databaseId)}/documents`;

      const adminDocRes = await fetch(`${fsBase}/admins/${encodeURIComponent(uid)}`, {
        headers: { Authorization: `Bearer ${idToken}` },
      }).catch(() => null);

      if (adminDocRes?.ok) {
        resolvedRole = 'admin';
      } else {
        const staffDocRes = await fetch(`${fsBase}/staff_members/${encodeURIComponent(uid)}`, {
          headers: { Authorization: `Bearer ${idToken}` },
        }).catch(() => null);

        if (staffDocRes?.ok) {
          const staffDoc = (await staffDocRes.json()) as {
            fields?: {
              isActive?: { booleanValue?: boolean };
              role?: { stringValue?: string };
            };
          };
          if (staffDoc.fields?.isActive?.booleanValue) {
            const r = staffDoc.fields.role?.stringValue;
            if (r === 'admin' || r === 'accountant' || r === 'viewer') {
              resolvedRole = r;
            }
          }
        }
      }

      // Resolve pending active staff_invites by verified Google email so invited staff
      // don't get 403 on /api/* before the client finishes claiming staff_members/{uid}.
      if (!resolvedRole) {
        const inviteQueryRes = await fetch(`${fsBase}:runQuery`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${idToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'staff_invites' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'email' },
                  op: 'EQUAL',
                  value: { stringValue: email },
                },
              },
              limit: 5,
            },
          }),
        }).catch(() => null);

        if (inviteQueryRes?.ok) {
          const rows = (await inviteQueryRes.json()) as Array<{
            document?: {
              fields?: {
                isActive?: { booleanValue?: boolean };
                role?: { stringValue?: string };
              };
            };
          }>;
          for (const row of rows) {
            const fields = row.document?.fields;
            if (fields?.isActive?.booleanValue) {
              const r = fields.role?.stringValue;
              if (r === 'admin' || r === 'accountant' || r === 'viewer') {
                resolvedRole = r;
                break;
              }
            }
          }
        }
      }

      if (!resolvedRole) {
        const existingLocal = authBackendStore
          .listUsers()
          .find((u) => u.email && u.email.toLowerCase() === email && u.isActive);
        if (existingLocal) {
          resolvedRole = existingLocal.role;
        }
      }
    }

    if (!resolvedRole) {
      return {
        user: null,
        status: 403,
        error:
          'এই গুগল ইমেইলটি এখনো মাদ্রাসার জন্য অনুমোদিত নয়। অনুগ্রহ করে অ্যাডমিনের মাধ্যমে ইমেইল আমন্ত্রণ যোগ করুন।',
      };
    }

    const user = authBackendStore.ensureGoogleUserRecord({
      email,
      displayName: fbUser.displayName ?? 'মাদ্রাসা ব্যবহারকারী',
      role: resolvedRole,
    });

    if (hasDirtyJsonStores()) {
      try {
        await flushDirtyJsonStores();
      } catch (saveErr) {
        console.error('[mfm-storage] Durable Supabase upsert failed (google-auth):', saveErr);
        return {
          user: null,
          status: 503,
          error: DURABLE_SAVE_ERROR_BN,
        };
      }
    }

    pruneFirebaseTokenCache();
    verifiedFirebaseTokenCache.set(cacheKey, {
      user,
      expiresAtMs: Date.now() + FIREBASE_TOKEN_CACHE_TTL_MS,
    });
    return { user, status: 200 };
  } catch (err) {
    return {
      user: null,
      status: 500,
      error: err instanceof Error ? err.message : 'গুগল সেশন যাচাই করতে সমস্যা হয়েছে।',
    };
  }
}

async function resolveRequestUserAsync(req: AuthenticatedRequest): Promise<{
  user: UserProfile | null;
  hasBearer: boolean;
}> {
  const token = extractBearerToken(req);
  if (!token) {
    return { user: null, hasBearer: false };
  }

  const verified = authBackendStore.verifySessionToken(token);
  if (verified) {
    req.authUser = verified;
    return { user: verified, hasBearer: true };
  }

  if (looksLikeJwt(token)) {
    const fbResult = await verifyFirebaseIdTokenAndResolveUser(token);
    if (fbResult.user) {
      req.authUser = fbResult.user;
      return { user: fbResult.user, hasBearer: true };
    }
  }

  return { user: null, hasBearer: true };
}

function requireVerifiedSession(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'অনুমোদিত সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।' });
    return;
  }
  void resolveRequestUserAsync(req)
    .then(({ user }) => {
      if (!user) {
        res.status(401).json({ error: 'আপনার সেশন মেয়াদোত্তীর্ণ বা বাতিল হয়েছে। পুনরায় লগইন করুন।' });
        return;
      }
      req.authUser = user;
      next();
    })
    .catch(() => {
      res.status(401).json({ error: 'সেশন যাচাই করা যায়নি। পুনরায় লগইন করুন।' });
    });
}

function requireVerifiedAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  requireVerifiedSession(req, res, () => {
    if (req.authUser?.role !== 'admin') {
      res.status(403).json({ error: 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন এই অংশটি পরিচালনা করতে পারবেন।' });
      return;
    }
    next();
  });
}

function requireActiveRole(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  void resolveRequestUserAsync(req)
    .then(({ user }) => {
      if (!user) {
        res.status(401).json({ error: 'অনুমোদিত সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।' });
        return;
      }
      req.authUser = user;
      next();
    })
    .catch(() => {
      res.status(401).json({ error: 'অনুমোদিত সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।' });
    });
}

function requireAdminRole(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  void resolveRequestUserAsync(req)
    .then(({ user }) => {
      if (!user) {
        res.status(401).json({ error: 'অনুমোদিত সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।' });
        return;
      }
      if (user.role !== 'admin') {
        res.status(403).json({
          error: 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন শ্রেণি বা শিক্ষার্থীর ফি কনফিগারেশন পরিবর্তন করতে পারবেন।',
        });
        return;
      }
      req.authUser = user;
      next();
    })
    .catch(() => {
      res.status(401).json({ error: 'অনুমোদিত সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।' });
    });
}

function requireCollectorRole(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  void resolveRequestUserAsync(req)
    .then(({ user }) => {
      if (!user) {
        res.status(401).json({ error: 'অনুমোদিত সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।' });
        return;
      }
      if (user.role !== 'admin' && user.role !== 'accountant') {
        res.status(403).json({
          error: 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন বা হিসাবরক্ষক শিক্ষার্থীদের ফি আদায় করতে পারবেন।',
        });
        return;
      }
      req.authUser = user;
      next();
    })
    .catch(() => {
      res.status(401).json({ error: 'অনুমোদিত সেশন পাওয়া যায়নি। পুনরায় লগইন করুন।' });
    });
}

function getActorName(req: AuthenticatedRequest): string {
  return req.authUser?.fullNameBn ?? 'অ্যাডমিন';
}

export function createExpressApp() {
  logStorageModeOnce();

  const app = express();
  app.use((_req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });
  app.use(express.json({ limit: '5mb' }));

  // Hydrate all 8 backend engines from durable Supabase mfm_state_store before handling /api/*
  // so concurrent Vercel Lambda containers never serve stale students or lose staff access.
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const reqPath = req.path;
    if (
      reqPath === '/auth/demo-hint' ||
      (req.method === 'GET' && reqPath.startsWith('/print-snapshots/ps1.'))
    ) {
      next();
      return;
    }
    hydrateAllJsonStores()
      .then(() => {
        next();
      })
      .catch((err: unknown) => {
        console.error('[mfm-storage] Durable Supabase hydration failed:', err);
        if (!res.headersSent) {
          res.status(503).json({ error: DURABLE_LOAD_ERROR_BN });
        }
      });
  });

  // --- Authentication, Self-Credentials & Simple Access Management API ---

  app.get('/api/auth/demo-hint', (_req, res) => {
    res.json(authBackendStore.getDemoHint());
  });

  app.post('/api/auth/login', (req, res) => {
    const parsed = authLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'অবৈধ লগইন তথ্য।' });
      return;
    }
    try {
      const result = authBackendStore.loginWithIdentifier(
        parsed.data.identifier,
        parsed.data.password
      );
      res.json(result);
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'লগইন সম্পন্ন করা যায়নি।',
      });
    }
  });

  app.post('/api/auth/google-login', async (req, res) => {
    const parsed = googleLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'অবৈধ গুগল টোকেন।' });
      return;
    }

    const verified = await verifyFirebaseIdTokenAndResolveUser(parsed.data.idToken);
    if (!verified.user) {
      res.status(verified.status).json({
        error: verified.error ?? 'গুগল সেশন যাচাই করতে সমস্যা হয়েছে।',
      });
      return;
    }

    res.json({
      accessToken: parsed.data.idToken,
      user: verified.user,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractBearerToken(req);
    if (token) {
      verifiedFirebaseTokenCache.delete(hashTokenCacheKey(token));
    }
    authBackendStore.logout(token);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireVerifiedSession, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  app.post(
    '/api/auth/change-credentials',
    requireVerifiedSession,
    async (req: AuthenticatedRequest, res) => {
      const parsed = authChangeCredentialsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'অবৈধ তথ্য।' });
        return;
      }
      try {
        const result = authBackendStore.updateOwnCredentials(req.authUser!.id, {
          currentPassword: parsed.data.currentPassword,
          fullNameBn: parsed.data.fullNameBn,
          phone: parsed.data.phone,
          email: parsed.data.email,
          newPassword: parsed.data.newPassword,
        });
        await commitDurableWrite(res, () => {
          res.json(result);
        });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'তথ্য হালনাগাদ করা যায়নি।',
        });
      }
    }
  );

  app.get('/api/auth/users', requireVerifiedAdmin, (_req, res) => {
    res.json({ users: authBackendStore.listUsers() });
  });

  app.post('/api/auth/users', requireVerifiedAdmin, async (req, res) => {
    const parsed = authCreateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'অবৈধ ব্যবহারকারীর তথ্য।' });
      return;
    }
    try {
      const created = authBackendStore.createUserByAdmin({
        fullNameBn: parsed.data.fullNameBn,
        phone: parsed.data.phone,
        email: parsed.data.email ?? null,
        password: parsed.data.password,
        role: parsed.data.role,
      });
      await commitDurableWrite(res, () => {
        res.status(201).json({ user: created });
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'নতুন এক্সেস তৈরি করা যায়নি।',
      });
    }
  });

  app.patch('/api/auth/users/:userId', requireVerifiedAdmin, async (req, res) => {
    const parsed = authUpdateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'অবৈধ আপডেট তথ্য।' });
      return;
    }
    try {
      const updated = authBackendStore.updateUserByAdmin(req.params.userId, {
        fullNameBn: parsed.data.fullNameBn,
        phone: parsed.data.phone,
        email: parsed.data.email,
        role: parsed.data.role,
        isActive: parsed.data.isActive,
        newPassword: parsed.data.newPassword,
      });
      await commitDurableWrite(res, () => {
        res.json({ user: updated });
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'ব্যবহারকারীর তথ্য হালনাগাদ করা যায়নি।',
      });
    }
  });

  // --- Fee Configuration Backend API (All calculations executed server-side) ---

  app.get('/api/fees/overview', requireActiveRole, (req, res) => {
    const rawMonth = typeof req.query.month === 'string' ? req.query.month : '2026-12';
    const month = yearMonthRegex.test(rawMonth) ? rawMonth : '2026-12';
    const overview = feeBackendStore.getOverview(month);
    res.json(overview);
  });

  app.get('/api/fees/students/:studentId/history', requireActiveRole, (req, res) => {
    try {
      const rawMonth = typeof req.query.month === 'string' ? req.query.month : '2026-12';
      const month = yearMonthRegex.test(rawMonth) ? rawMonth : '2026-12';
      const history = feeBackendStore.getStudentFeeHistory(req.params.studentId, month);
      res.json(history);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'শিক্ষার্থীর ফি ইতিহাস পাওয়া যায়নি।',
      });
    }
  });

  app.post('/api/fees/preview-calculation', requireActiveRole, (req, res) => {
    const parsed = studentScheduleBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'অবৈধ ইনপুট।' });
      return;
    }
    try {
      const preview = feeBackendStore.previewStudentFeeCalculation({
        studentId: parsed.data.studentId,
        feeMode: parsed.data.feeMode,
        customFeePaisa: parsed.data.customFeePaisa,
        waiverType: parsed.data.waiverType,
        waiverPaisa: parsed.data.waiverPaisa,
        effectiveFromMonth: parsed.data.effectiveFromMonth,
        reasonBn: parsed.data.reasonBn ?? null,
      });
      res.json(preview);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'ফি হিসাব করা যায়নি।',
      });
    }
  });

  app.post('/api/fees/class-defaults', requireAdminRole, async (req, res) => {
    const parsed = classDefaultBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'অবৈধ শ্রেণি ফি তথ্য।' });
      return;
    }
    try {
      const created = feeBackendStore.setClassDefaultFee(
        {
          classNameBn: parsed.data.classNameBn,
          defaultMonthlyFeePaisa: parsed.data.defaultMonthlyFeePaisa,
          effectiveFromMonth: parsed.data.effectiveFromMonth,
          noteBn: parsed.data.noteBn ?? null,
        },
        getActorName(req)
      );
      await commitDurableWrite(res, () => {
        res.status(201).json(created);
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'শ্রেণির ডিফল্ট ফি সংরক্ষণ করা যায়নি।',
      });
    }
  });

  app.post('/api/fees/student-schedules', requireAdminRole, async (req, res) => {
    const parsed = studentScheduleBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'অবৈধ ফি তথ্য।' });
      return;
    }
    try {
      const created = feeBackendStore.setStudentFeeSchedule(
        {
          studentId: parsed.data.studentId,
          feeMode: parsed.data.feeMode,
          customFeePaisa: parsed.data.customFeePaisa,
          waiverType: parsed.data.waiverType,
          waiverPaisa: parsed.data.waiverPaisa,
          effectiveFromMonth: parsed.data.effectiveFromMonth,
          reasonBn: parsed.data.reasonBn ?? null,
        },
        getActorName(req)
      );
      await commitDurableWrite(res, () => {
        res.status(201).json(created);
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'শিক্ষার্থীর ফি সংরক্ষণ করা যায়নি।',
      });
    }
  });

  app.post('/api/fees/sync-students', requireActiveRole, async (req, res) => {
    const parsed = syncStudentsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'অবৈধ শিক্ষার্থী তালিকা।' });
      return;
    }
    feeBackendStore.syncStudents(parsed.data.students as BackendStudentRef[]);
    await commitDurableWrite(res, () => {
      res.json({ ok: true });
    });
  });

  // --- Monthly Fee Invoice Generation Backend API ---

  app.get('/api/invoices/preview', requireActiveRole, (req, res) => {
    const rawMonth =
      typeof req.query.billingMonth === 'string' ? req.query.billingMonth : '2026-12-01';
    if (!billingMonthFirstDayRegex.test(rawMonth)) {
      res.status(400).json({ error: 'বিলিং মাস অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) হতে হবে।' });
      return;
    }
    try {
      const preview = invoiceBackendStore.previewMonthlyInvoices(rawMonth, []);
      res.json(preview);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'ইনভয়েস প্রিভিউ তৈরি করা যায়নি।',
      });
    }
  });

  app.post('/api/invoices/preview', requireActiveRole, (req, res) => {
    const parsed = invoicePreviewBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'অবৈধ প্রিভিউ অনুরোধ।',
      });
      return;
    }
    try {
      const preview = invoiceBackendStore.previewMonthlyInvoices(
        parsed.data.billingMonth,
        parsed.data.excludedStudentIds
      );
      res.json(preview);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'ইনভয়েস প্রিভিউ তৈরি করা যায়নি।',
      });
    }
  });

  app.post('/api/invoices/generate', requireAdminRole, async (req, res) => {
    const parsed = invoiceGenerateBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'অবৈধ ইনভয়েস জেনারেশন তথ্য।',
      });
      return;
    }
    try {
      const result = invoiceBackendStore.generateMonthlyInvoicesTx(
        {
          billingMonth: parsed.data.billingMonth,
          excludedStudentIds: parsed.data.excludedStudentIds,
          noteBn: parsed.data.noteBn ?? null,
        },
        getActorName(req)
      );
      await commitDurableWrite(res, () => {
        res.status(201).json(result);
      });
    } catch (err) {
      res.status(409).json({
        error: err instanceof Error ? err.message : 'মাসিক ইনভয়েস তৈরি করা যায়নি।',
      });
    }
  });

  app.get('/api/invoices', requireActiveRole, (req, res) => {
    const rawMonth =
      typeof req.query.billingMonth === 'string' && req.query.billingMonth.trim() !== ''
        ? req.query.billingMonth.trim()
        : undefined;
    if (rawMonth && !billingMonthFirstDayRegex.test(rawMonth)) {
      res.status(400).json({ error: 'বিলিং মাস অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) হতে হবে।' });
      return;
    }
    res.json({
      invoices: invoiceBackendStore.listInvoices(rawMonth),
      batches: invoiceBackendStore.listBatches(),
    });
  });

  app.get('/api/invoices/batches', requireActiveRole, (_req, res) => {
    res.json({ batches: invoiceBackendStore.listBatches() });
  });

  // --- Student Fee Collection & Allocation Backend API ---

  app.get('/api/payments/class-summary', requireActiveRole, (_req, res) => {
    res.json(paymentBackendStore.getClassCollectionOverview());
  });

  app.get('/api/payments/accounts', requireActiveRole, (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const className = typeof req.query.className === 'string' ? req.query.className : '';
    res.json({ accounts: paymentBackendStore.searchStudentAccounts(q, className) });
  });

  app.get('/api/payments/accounts/:studentId', requireActiveRole, (req, res) => {
    try {
      const account = paymentBackendStore.getStudentFeeAccount(req.params.studentId);
      res.json(account);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'শিক্ষার্থীর ফি অ্যাকাউন্ট পাওয়া যায়নি।',
      });
    }
  });

  app.post('/api/payments/preview-allocation', requireCollectorRole, (req, res) => {
    const parsed = paymentAllocationPreviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'অবৈধ বণ্টন প্রিভিউ অনুরোধ।',
      });
      return;
    }
    try {
      const preview = paymentBackendStore.previewAllocation({
        studentId: parsed.data.studentId,
        invoiceIds: parsed.data.invoiceIds,
        amountPaisa: parsed.data.amountPaisa,
        allowExcessAsCredit: parsed.data.allowExcessAsCredit,
        feeItems: parsed.data.feeItems,
        tuitionMonthLabelBn: parsed.data.tuitionMonthLabelBn ?? null,
      });
      res.json(preview);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'বণ্টন প্রিভিউ তৈরি করা যায়নি।',
      });
    }
  });

  app.post('/api/payments/collect', requireCollectorRole, async (req, res) => {
    const parsed = collectStudentPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'অবৈধ পেমেন্ট তথ্য।',
      });
      return;
    }
    try {
      const receipt = paymentBackendStore.collectStudentPaymentTx(
        {
          studentId: parsed.data.studentId,
          invoiceIds: parsed.data.invoiceIds,
          amountPaisa: parsed.data.amountPaisa,
          paymentMethod: parsed.data.paymentMethod,
          transactionRef: parsed.data.transactionRef ?? null,
          noteBn: parsed.data.noteBn ?? null,
          idempotencyKey: parsed.data.idempotencyKey,
          allowExcessAsCredit: parsed.data.allowExcessAsCredit,
          feeItems: parsed.data.feeItems,
          tuitionMonthLabelBn: parsed.data.tuitionMonthLabelBn ?? null,
          rollNo: parsed.data.rollNo ?? null,
        },
        getActorName(req)
      );
      await commitDurableWrite(res, () => {
        res.status(receipt.duplicateReplayed ? 200 : 201).json(receipt);
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'পেমেন্ট সংরক্ষণ করা যায়নি।',
      });
    }
  });

  // Strict Financial Rule: Never allow accountants or anyone to delete payment history
  app.delete('/api/payments/:paymentId', requireActiveRole, (_req, res) => {
    res.status(403).json({
      error: 'পেমেন্ট ইতিহাস স্থায়ীভাবে অপরিবর্তনীয়। হিসাবরক্ষক বা অন্য কেউ পেমেন্ট মুছে ফেলতে পারবেন না।',
    });
  });

  // --- Fee Waiver Approval & Arrears Management Backend API ---

  app.get('/api/waivers/report', requireActiveRole, (req, res) => {
    const classNameBn = typeof req.query.className === 'string' ? req.query.className : undefined;
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : 'all';
    const status =
      rawStatus === 'pending' || rawStatus === 'approved' || rawStatus === 'rejected'
        ? rawStatus
        : 'all';
    res.json(waiverArrearsBackendStore.getWaiverReport({ classNameBn, status }));
  });

  app.post('/api/waivers/request', requireCollectorRole, async (req, res) => {
    const parsed = createWaiverRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'অবৈধ ফি ছাড়ের আবেদন।',
      });
      return;
    }
    const isAdmin = (req as AuthenticatedRequest).authUser?.role === 'admin';
    if (parsed.data.approveImmediately && !isAdmin) {
      res.status(403).json({
        error: 'অনুমতি নেই: শুধুমাত্র অ্যাডমিন সরাসরি ফি ছাড় অনুমোদন করতে পারবেন।',
      });
      return;
    }
    try {
      const created = waiverArrearsBackendStore.createWaiverRequest(
        {
          studentId: parsed.data.studentId,
          waiverType: parsed.data.waiverType,
          waiverPaisa: parsed.data.waiverPaisa,
          effectiveBillingMonth: parsed.data.effectiveBillingMonth,
          reasonBn: parsed.data.reasonBn,
          approveImmediately: parsed.data.approveImmediately,
        },
        getActorName(req),
        isAdmin
      );
      await commitDurableWrite(res, () => {
        res.status(201).json(created);
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'ফি ছাড়ের আবেদন সংরক্ষণ করা যায়নি।',
      });
    }
  });

  app.post('/api/waivers/:waiverId/decision', requireAdminRole, async (req, res) => {
    const parsed = decideWaiverSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'অবৈধ অনুমোদন সিদ্ধান্ত।',
      });
      return;
    }
    try {
      const updated = waiverArrearsBackendStore.decideWaiver(
        {
          waiverId: req.params.waiverId,
          decision: parsed.data.decision,
          decisionNoteBn: parsed.data.decisionNoteBn ?? null,
        },
        getActorName(req)
      );
      await commitDurableWrite(res, () => {
        res.json(updated);
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'সিদ্ধান্ত সংরক্ষণ করা যায়নি।',
      });
    }
  });

  app.get('/api/arrears', requireActiveRole, (req, res) => {
    const classNameBn = typeof req.query.className === 'string' ? req.query.className : undefined;
    const billingMonth =
      typeof req.query.billingMonth === 'string' && req.query.billingMonth !== 'all'
        ? req.query.billingMonth
        : undefined;
    if (billingMonth && !billingMonthFirstDayRegex.test(billingMonth)) {
      res.status(400).json({ error: 'বিলিং মাস অবশ্যই মাসের প্রথম দিন (YYYY-MM-01) হতে হবে।' });
      return;
    }
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    res.json(waiverArrearsBackendStore.getArrearsReport({ classNameBn, billingMonth, q }));
  });

  // --- Receipt Management API (Immutable Snapshots & Reproducible History) ---
  app.get('/api/receipts/institution', requireActiveRole, (_req, res) => {
    res.json(receiptBackendStore.getInstitutionProfile());
  });

  app.put('/api/receipts/institution', requireAdminRole, async (req, res) => {
    const parsed = madrasaProfileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'মাদ্রাসার তথ্য সঠিক নয়।',
      });
      return;
    }
    const updated = receiptBackendStore.updateInstitutionProfile({
      madrasaNameBn: parsed.data.madrasaNameBn,
      madrasaTaglineBn: parsed.data.madrasaTaglineBn,
      addressBn: parsed.data.addressBn,
      phoneBn: parsed.data.phoneBn,
      email: parsed.data.email ? parsed.data.email : null,
      footerNoteBn: parsed.data.footerNoteBn,
    });
    await commitDurableWrite(res, () => {
      res.json(updated);
    });
  });

  app.get('/api/receipts', requireActiveRole, (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const method = typeof req.query.method === 'string' ? req.query.method : undefined;
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : undefined;
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
    res.json(
      receiptBackendStore.listReceiptHistory({
        q,
        method,
        studentId,
        dateFrom,
        dateTo,
      })
    );
  });

  app.get('/api/receipts/:receiptId', requireActiveRole, (req, res) => {
    const receipt = receiptBackendStore.getReceiptByIdOrNumber(req.params.receiptId);
    if (!receipt) {
      res.status(404).json({
        error: 'সংরক্ষিত রসিদ পাওয়া যায়নি। পেমেন্ট সফলভাবে ডাটাবেসে সংরক্ষিত হলেই রসিদ তৈরি হয়।',
      });
      return;
    }
    res.json(receipt);
  });

  // Never allow client-side ad-hoc receipt minting without a committed payment
  app.post('/api/receipts', requireActiveRole, (_req, res) => {
    res.status(403).json({
      error: 'পেমেন্ট ডাটাবেসে সফলভাবে সংরক্ষিত হওয়ার আগে সরাসরি রসিদ তৈরি করা নিষিদ্ধ।',
    });
  });

  app.put('/api/receipts/:receiptId', requireActiveRole, (_req, res) => {
    res.status(403).json({
      error: 'ইস্যুকৃত রসিদ পরিবর্তন করা নিষিদ্ধ (অপরিবর্তনীয় আর্থিক প্রমাণপত্র)।',
    });
  });

  app.delete('/api/receipts/:receiptId', requireActiveRole, (_req, res) => {
    res.status(403).json({
      error: 'ইস্যুকৃত রসিদ মুছে ফেলা নিষিদ্ধ (অপরিবর্তনীয় আর্থিক প্রমাণপত্র)।',
    });
  });

  // --- Unified Live Institutional Financial Summary API (Dashboard & Reports) ---
  app.get('/api/reports/live-summary', requireActiveRole, (_req, res) => {
    const allStudents = feeBackendStore.getAllStudents().filter((s) => !s.isArchived);
    const activeStudents = allStudents.filter((s) => s.isActive);
    const allInvoices = invoiceBackendStore.listInvoices();

    let totalGrossPaisa = 0;
    let totalWaiverPaisa = 0;
    let totalPayablePaisa = 0;
    let totalCollectedPaisa = 0;
    let totalDuePaisa = 0;
    let totalRefundReversalsPaisa = 0;
    let paidInvoiceCount = 0;
    let partialInvoiceCount = 0;
    let unpaidInvoiceCount = 0;
    let fullyWaivedCount = 0;

    const affectedStudentIds = new Set<string>();
    const activeStudentIds = new Set(allStudents.map((s) => s.id));

    for (const inv of allInvoices) {
      if (!activeStudentIds.has(inv.studentId)) continue;

      const bal = invoiceBackendStore.computeInvoiceBalance(
        inv,
        paymentBackendStore.getAllocatedTotalForInvoice(inv.id)
      );

      totalGrossPaisa += inv.grossFeePaisa;
      totalWaiverPaisa += inv.waiverPaisa;
      totalPayablePaisa += inv.netPayablePaisa;
      totalRefundReversalsPaisa += bal.refundReversalsPaisa;

      if (bal.isFullyWaived) {
        fullyWaivedCount += 1;
        paidInvoiceCount += 1;
        continue;
      }

      totalCollectedPaisa += bal.netAppliedPaidPaisa;
      totalDuePaisa += bal.outstandingBalancePaisa;

      if (bal.outstandingBalancePaisa <= 0) {
        paidInvoiceCount += 1;
      } else {
        affectedStudentIds.add(inv.studentId);
        if (bal.status === 'partial') {
          partialInvoiceCount += 1;
        } else {
          unpaidInvoiceCount += 1;
        }
      }
    }

    const receiptHistory = receiptBackendStore.listReceiptHistory({});
    let cashCollectedPaisa = 0;
    let digitalCollectedPaisa = 0;
    for (const rcpt of receiptHistory.receipts) {
      if (rcpt.paymentMethod === 'cash') {
        cashCollectedPaisa += rcpt.amountReceivedPaisa;
      } else {
        digitalCollectedPaisa += rcpt.amountReceivedPaisa;
      }
    }

    // Include ALL actual money collected from issued receipts (both invoice-allocated
    // and direct 13-head itemized receipts that were cut without generating invoices first).
    const receiptTotalCollectedPaisa = cashCollectedPaisa + digitalCollectedPaisa;
    totalCollectedPaisa = Math.max(totalCollectedPaisa, receiptTotalCollectedPaisa);

    const waiverReport = waiverArrearsBackendStore.getWaiverReport({ status: 'all' });
    const collectionDenominator = totalPayablePaisa > 0 ? totalPayablePaisa : totalCollectedPaisa;
    const collectionPercent =
      collectionDenominator > 0
        ? Math.min(100, Math.round((totalCollectedPaisa / collectionDenominator) * 1000) / 10)
        : 0;

    res.json({
      generatedAtIso: new Date().toISOString(),
      totalStudentsCount: allStudents.length,
      activeStudentsCount: activeStudents.length,
      totalInvoicesCount: paidInvoiceCount + partialInvoiceCount + unpaidInvoiceCount,
      totalGrossPaisa,
      totalWaiverPaisa,
      totalPayablePaisa,
      totalCollectedPaisa,
      totalDuePaisa,
      totalRefundReversalsPaisa,
      collectionPercent,
      cashCollectedPaisa,
      digitalCollectedPaisa,
      paidInvoiceCount,
      partialInvoiceCount,
      unpaidInvoiceCount,
      fullyWaivedCount,
      dueStudentCount: affectedStudentIds.size,
      pendingWaiversCount: waiverReport.totalPendingCount,
      totalReceiptsCount: receiptHistory.summary.totalReceiptsCount,
      recentReceipts: receiptHistory.receipts.slice(0, 15),
    });
  });

  // --- Persistent Students Directory Backend API ---
  app.get('/api/students', requireActiveRole, (_req, res) => {
    try {
      const allReceipts = receiptBackendStore.getAllReceipts();
      const rcptCountByStudent = new Map<string, number>();
      for (const rcpt of allReceipts) {
        rcptCountByStudent.set(rcpt.studentId, (rcptCountByStudent.get(rcpt.studentId) ?? 0) + 1);
      }

      const students = studentsBackendStore.listStudents().map((st) => {
        const invCount = invoiceBackendStore.getInvoicesForStudent(st.id).length;
        const rcptCount = rcptCountByStudent.get(st.id) ?? 0;
        const totalRecords = invCount + rcptCount;
        return {
          ...st,
          hasFinancialHistory: totalRecords > 0,
          financialRecordCount: totalRecords,
        };
      });

      res.json({ students });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? `শিক্ষার্থী তালিকা লোড করা যায়নি: ${err.message}`
            : 'শিক্ষার্থী তালিকা লোড করা যায়নি।',
      });
    }
  });

  app.post('/api/students', requireAdminRole, async (req, res) => {
    const parsed = studentPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'শিক্ষার্থীর তথ্য সঠিক নয়।' });
      return;
    }
    const created = studentsBackendStore.createStudent(parsed.data);
    await commitDurableWrite(res, () => {
      res.status(201).json({ student: created });
    });
  });

  app.put('/api/students/:studentId', requireAdminRole, async (req, res) => {
    const parsed = studentPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'শিক্ষার্থীর তথ্য সঠিক নয়।' });
      return;
    }
    try {
      const updated = studentsBackendStore.updateStudent({
        id: req.params.studentId,
        ...parsed.data,
      });
      await commitDurableWrite(res, () => {
        res.json({ student: updated });
      });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'শিক্ষার্থী পাওয়া যায়নি।',
      });
    }
  });

  app.post('/api/students/:studentId/archive', requireAdminRole, async (req, res) => {
    const archive = Boolean((req.body as { archive?: boolean })?.archive);
    try {
      const updated = studentsBackendStore.archiveStudent(req.params.studentId, archive);
      await commitDurableWrite(res, () => {
        res.json({ student: updated });
      });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'শিক্ষার্থী পাওয়া যায়নি।',
      });
    }
  });

  app.delete('/api/students/:studentId', requireAdminRole, async (req, res) => {
    const invCount = invoiceBackendStore.getInvoicesForStudent(req.params.studentId).length;
    const rcptCount = receiptBackendStore.listReceiptHistory({
      studentId: req.params.studentId,
    }).receipts.length;
    if (invCount + rcptCount > 0) {
      res.status(409).json({
        error: 'আর্থিক লেনদেন বা মাসিক বিল থাকা শিক্ষার্থীকে মুছে ফেলা যাবে না। অনুগ্রহ করে আর্কাইভ করুন।',
      });
      return;
    }
    try {
      studentsBackendStore.deleteStudent(req.params.studentId);
      await commitDurableWrite(res, () => {
        res.json({ ok: true });
      });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'শিক্ষার্থী মুছে ফেলা যায়নি।',
      });
    }
  });

  app.post('/api/students/bulk-import', requireAdminRole, async (req, res) => {
    const bodySchema = z.object({
      students: z.array(studentPayloadSchema).min(1).max(600),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'আমদানির জন্য বৈধ শিক্ষার্থীর তালিকা প্রদান করুন।' });
      return;
    }
    const result = studentsBackendStore.bulkImportWithStats(parsed.data.students);
    await commitDurableWrite(res, () => {
      res.status(201).json(result);
    });
  });

  // --- Madrasa Expense Ledger & Daily/Monthly Cashbook API ---
  app.get('/api/expenses', requireActiveRole, (req, res) => {
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    res.json(expenseBackendStore.listExpenses({ dateFrom, dateTo, category, q }));
  });

  app.post('/api/expenses', requireCollectorRole, async (req, res) => {
    const parsed = createExpenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message ?? 'খরচের ভাউচার তথ্য সঠিক নয়।',
      });
      return;
    }
    try {
      const created = expenseBackendStore.createExpense(
        {
          expenseDate: parsed.data.expenseDate,
          category: parsed.data.category,
          titleBn: parsed.data.titleBn,
          amountPaisa: parsed.data.amountPaisa,
          paymentMethod: parsed.data.paymentMethod,
          paidToBn: parsed.data.paidToBn ?? null,
          noteBn: parsed.data.noteBn ?? null,
        },
        getActorName(req)
      );
      await commitDurableWrite(res, () => {
        res.status(201).json({ expense: created });
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'খরচ সংরক্ষণ করা যায়নি।',
      });
    }
  });

  app.delete('/api/expenses/:expenseId', requireAdminRole, async (req, res) => {
    try {
      expenseBackendStore.deleteExpense(req.params.expenseId);
      await commitDurableWrite(res, () => {
        res.json({ ok: true });
      });
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'খরচের ভাউচার পাওয়া যায়নি।',
      });
    }
  });

  app.get('/api/cashbook', requireActiveRole, (req, res) => {
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
    res.json(expenseBackendStore.getCashbookReport({ dateFrom, dateTo }));
  });

  // --- Cloud Sync Snapshot Export / Import API ---
  app.get('/api/sync/export-all', requireActiveRole, (_req, res) => {
    res.json({
      exportedAtIso: new Date().toISOString(),
      institution: receiptBackendStore.getInstitutionProfile(),
      students: studentsBackendStore.listStudents(),
      classDefaults: feeBackendStore.getAllClassDefaults(),
      schedules: feeBackendStore.getAllSchedules(),
      invoices: invoiceBackendStore.listInvoices(),
      receipts: receiptBackendStore.getAllReceipts(),
      waivers: waiverArrearsBackendStore.getAllWaivers(),
      expenses: expenseBackendStore.getAllExpenses(),
    });
  });

  app.post('/api/sync/import-all', requireCollectorRole, async (req, res) => {
    const body = (req.body ?? {}) as {
      institution?: Parameters<typeof receiptBackendStore.hydrateFromCloud>[0]['institution'];
      students?: Parameters<typeof studentsBackendStore.hydrateFromCloud>[0];
      classDefaults?: Parameters<typeof feeBackendStore.hydrateFromCloud>[0]['classDefaults'];
      schedules?: Parameters<typeof feeBackendStore.hydrateFromCloud>[0]['schedules'];
      invoices?: Parameters<typeof invoiceBackendStore.hydrateFromCloud>[0];
      receipts?: Parameters<typeof receiptBackendStore.hydrateFromCloud>[0]['receipts'];
      waivers?: Parameters<typeof waiverArrearsBackendStore.hydrateFromCloud>[0];
      expenses?: Parameters<typeof expenseBackendStore.replaceAllExpenses>[0];
    };

    try {
      if (Array.isArray(body.students) && body.students.length > 0) {
        studentsBackendStore.hydrateFromCloud(body.students);
      }
      if (body.classDefaults || body.schedules) {
        feeBackendStore.hydrateFromCloud({
          classDefaults: body.classDefaults,
          schedules: body.schedules,
        });
      }
      if (Array.isArray(body.invoices) && body.invoices.length > 0) {
        invoiceBackendStore.hydrateFromCloud(body.invoices);
      }
      if (body.institution || (Array.isArray(body.receipts) && body.receipts.length > 0)) {
        receiptBackendStore.hydrateFromCloud({
          institution: body.institution ?? null,
          receipts: body.receipts ?? [],
        });
      }
      if (Array.isArray(body.waivers) && body.waivers.length > 0) {
        waiverArrearsBackendStore.hydrateFromCloud(body.waivers);
      }
      if (Array.isArray(body.expenses) && body.expenses.length > 0) {
        expenseBackendStore.replaceAllExpenses(body.expenses);
      }

      await commitDurableWrite(res, () => {
        res.json({ ok: true, hydratedAtIso: new Date().toISOString() });
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'ক্লাউড ডেটা সিঙ্ক করা যায়নি।',
      });
    }
  });

  // --- Signed Short-Lived Cross-Instance Print Snapshot API ---
  const PRINT_SNAPSHOT_TTL_MS = 15 * 60 * 1000;
  const PRINT_SNAPSHOT_MAX_ENTRIES = 100;
  const PRINT_TOKEN_MAX_CHARS = 16000;
  const printSnapshots = new Map<
    string,
    { payload: Record<string, unknown>; expiresAtMs: number }
  >();

  const prunePrintSnapshots = () => {
    const now = Date.now();
    for (const [k, entry] of printSnapshots.entries()) {
      if (entry.expiresAtMs <= now) {
        printSnapshots.delete(k);
      }
    }
    while (printSnapshots.size > PRINT_SNAPSHOT_MAX_ENTRIES) {
      const oldestKey = printSnapshots.keys().next().value;
      if (!oldestKey) break;
      printSnapshots.delete(oldestKey);
    }
  };

  const signPrintSnapshotToken = (payload: Record<string, unknown>): string | null => {
    try {
      const envelope = JSON.stringify({
        exp: Date.now() + PRINT_SNAPSHOT_TTL_MS,
        p: payload,
      });
      const compressed = zlib.deflateRawSync(Buffer.from(envelope, 'utf8')).toString('base64url');
      if (compressed.length > PRINT_TOKEN_MAX_CHARS) {
        return null;
      }
      const sig = crypto
        .createHmac('sha256', getSessionSigningSecret())
        .update(compressed)
        .digest('base64url');
      return `ps1.${compressed}.${sig}`;
    } catch {
      return null;
    }
  };

  const verifyPrintSnapshotToken = (token: string): Record<string, unknown> | null => {
    if (!token.startsWith('ps1.')) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [, compressed, providedSig] = parts;
    if (!compressed || !providedSig) return null;
    try {
      const expectedSig = crypto
        .createHmac('sha256', getSessionSigningSecret())
        .update(compressed)
        .digest('base64url');
      const a = Buffer.from(providedSig, 'utf8');
      const b = Buffer.from(expectedSig, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
      const inflated = zlib.inflateRawSync(Buffer.from(compressed, 'base64url')).toString('utf8');
      const parsed = JSON.parse(inflated) as { exp?: number; p?: Record<string, unknown> };
      if (typeof parsed.exp !== 'number' || Date.now() > parsed.exp || !parsed.p) {
        return null;
      }
      return parsed.p;
    } catch {
      return null;
    }
  };

  app.post('/api/print-snapshots', requireActiveRole, (req, res) => {
    try {
      prunePrintSnapshots();
      const body = (req.body ?? {}) as Record<string, unknown>;
      const kind = body.kind === 'report' ? 'report' : body.kind === 'receipt' ? 'receipt' : null;
      if (!kind) {
        res.status(400).json({ error: 'প্রিন্ট ডেটার ধরন সঠিক নয়।' });
        return;
      }
      // Prefer stateless signed token so links work across Vercel serverless instances
      const signedKey = signPrintSnapshotToken(body);
      if (signedKey) {
        res.status(201).json({ key: signedKey, signed: true });
        return;
      }
      // Fallback for oversized HTML reports: store in local cache & require auth when fetching
      const key = crypto.randomBytes(18).toString('base64url');
      printSnapshots.set(key, {
        payload: body,
        expiresAtMs: Date.now() + PRINT_SNAPSHOT_TTL_MS,
      });
      res.status(201).json({ key, signed: false });
    } catch {
      res.status(500).json({ error: 'প্রিন্ট স্ন্যাপশট প্রস্তুত করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।' });
    }
  });

  app.get('/api/print-snapshots/:key', (req: AuthenticatedRequest, res) => {
    try {
      prunePrintSnapshots();
      const key = typeof req.params.key === 'string' ? req.params.key.trim() : '';
      if (!key) {
        res.status(400).json({ error: 'অবৈধ প্রিন্ট লিংক।' });
        return;
      }
      // Signed self-contained token: works across all serverless instances without session lookup
      if (key.startsWith('ps1.')) {
        const verifiedPayload = verifyPrintSnapshotToken(key);
        if (!verifiedPayload) {
          res.status(410).json({ error: 'প্রিন্ট লিংকটির মেয়াদ শেষ হয়েছে অথবা অবৈধ। পুনরায় প্রিন্ট চাপুন।' });
          return;
        }
        res.json(verifiedPayload);
        return;
      }
      // Plain cache key: require verified active session to prevent unauthorized reads
      void resolveRequestUserAsync(req)
        .then(({ user }) => {
          if (!user) {
            res.status(401).json({ error: 'প্রিন্ট তথ্য দেখার জন্য অনুগ্রহ করে লগইন করুন।' });
            return;
          }
          const entry = printSnapshots.get(key);
          if (!entry || entry.expiresAtMs <= Date.now()) {
            res.status(404).json({
              error: 'প্রিন্ট করার তথ্য পাওয়া যায়নি অথবা সার্ভার রিস্টার্টের কারণে মেয়াদ শেষ হয়েছে। মূল পাতা থেকে আবার প্রিন্ট চাপুন।',
            });
            return;
          }
          res.json(entry.payload);
        })
        .catch(() => {
          res.status(500).json({ error: 'প্রিন্ট তথ্য লোড করা যায়নি।' });
        });
    } catch {
      res.status(500).json({ error: 'প্রিন্ট তথ্য লোড করা যায়নি।' });
    }
  });

  // --- 1-Click Class-wise Unpaid Students Report ("কে বেতন দেয়নি?") ---
  app.get('/api/reports/unpaid-students', requireActiveRole, (req, res) => {
    const now = new Date();
    const defaultYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const rawMonth = typeof req.query.month === 'string' ? req.query.month.trim() : defaultYm;
    const monthYm = yearMonthRegex.test(rawMonth) ? rawMonth : defaultYm;
    const filterClass = typeof req.query.className === 'string' ? req.query.className.trim() : '';

    const monthNamesBn = [
      'জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন',
      'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর',
    ];
    const [yrStr, moStr] = monthYm.split('-');
    const moIdx = Math.max(0, Math.min(11, Number(moStr) - 1));
    const bnYear = String(yrStr).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] ?? d);
    const monthLabelBn = `${monthNamesBn[moIdx]} ${bnYear}`;

    const activeStudents = studentsBackendStore
      .listStudents()
      .filter((s) => !s.isArchived && s.status !== 'inactive');

    const monthInvoices = invoiceBackendStore
      .listInvoices()
      .filter((inv) => inv.billingMonth.startsWith(monthYm));
    const invoiceByStudent = new Map<string, (typeof monthInvoices)[number]>();
    for (const inv of monthInvoices) {
      invoiceByStudent.set(inv.studentId, inv);
    }

    const allReceipts = receiptBackendStore.getAllReceipts();
    const paidStudentIdsViaReceipt = new Set<string>();
    for (const rcpt of allReceipts) {
      const coversBillingMonth =
        Array.isArray(rcpt.billingMonths) &&
        rcpt.billingMonths.some((bm) => String(bm).startsWith(monthYm));
      const coversLabel =
        Boolean(rcpt.tuitionMonthLabelBn) &&
        String(rcpt.tuitionMonthLabelBn).includes(monthNamesBn[moIdx] ?? '') &&
        (String(rcpt.tuitionMonthLabelBn).includes(bnYear) ||
          String(rcpt.tuitionMonthLabelBn).includes(yrStr ?? ''));
      const paidThisMonthWithoutInvoice =
        !invoiceByStudent.has(rcpt.studentId) &&
        String(rcpt.paymentDateIso || '').startsWith(monthYm);

      if (coversBillingMonth || coversLabel || paidThisMonthWithoutInvoice) {
        paidStudentIdsViaReceipt.add(rcpt.studentId);
      }
    }

    const classStatsMap = new Map<
      string,
      { classNameBn: string; totalStudents: number; paidCount: number; unpaidCount: number }
    >();

    const unpaidList: Array<{
      id: string;
      studentCode: string;
      fullNameBn: string;
      fatherNameBn: string;
      guardianPhone: string;
      classNameBn: string;
      sectionNameBn: string;
      duePaisa: number;
    }> = [];

    for (const st of activeStudents) {
      const cls = st.classNameBn || 'অনির্ধারিত';
      const entry = classStatsMap.get(cls) ?? {
        classNameBn: cls,
        totalStudents: 0,
        paidCount: 0,
        unpaidCount: 0,
      };
      entry.totalStudents += 1;

      const inv = invoiceByStudent.get(st.id);
      let isPaid = false;
      let duePaisa = 0;

      if (inv) {
        const bal = invoiceBackendStore.computeInvoiceBalance(
          inv,
          paymentBackendStore.getAllocatedTotalForInvoice(inv.id)
        );
        if (bal.isFullyWaived || bal.outstandingBalancePaisa <= 0) {
          isPaid = true;
        } else {
          duePaisa = bal.outstandingBalancePaisa;
        }
      } else if (paidStudentIdsViaReceipt.has(st.id)) {
        isPaid = true;
      } else {
        const resolved = feeBackendStore.resolveStudentFee(
          {
            id: st.id,
            studentCode: st.studentCode,
            fullNameBn: st.fullNameBn,
            fatherNameBn: st.fatherNameBn,
            guardianPhone: st.guardianPhone,
            classNameBn: st.classNameBn,
            isActive: st.isActive,
            isArchived: st.isArchived,
            customMonthlyFeePaisa: st.customMonthlyFeePaisa,
          },
          monthYm
        );
        duePaisa = Math.max(0, resolved.effectiveNetFeePaisa || st.customMonthlyFeePaisa || 0);
        if (resolved.feeMode === 'full_waiver' || duePaisa === 0 && st.waiverPaisa > 0) {
          isPaid = true;
        }
      }

      if (isPaid) {
        entry.paidCount += 1;
      } else {
        entry.unpaidCount += 1;
        if (!filterClass || cls === filterClass) {
          unpaidList.push({
            id: st.id,
            studentCode: st.studentCode,
            fullNameBn: st.fullNameBn,
            fatherNameBn: st.fatherNameBn || '',
            guardianPhone: st.guardianPhone || '',
            classNameBn: cls,
            sectionNameBn: st.sectionNameBn || '',
            duePaisa,
          });
        }
      }

      classStatsMap.set(cls, entry);
    }

    const classes = Array.from(classStatsMap.values());
    unpaidList.sort(
      (a, b) =>
        a.classNameBn.localeCompare(b.classNameBn, 'bn') ||
        a.fullNameBn.localeCompare(b.fullNameBn, 'bn')
    );

    res.json({
      month: monthYm,
      monthLabelBn,
      totalStudents: activeStudents.length,
      totalPaid: activeStudents.length - classes.reduce((s, c) => s + c.unpaidCount, 0),
      totalUnpaid: classes.reduce((s, c) => s + c.unpaidCount, 0),
      classes,
      unpaidStudents: unpaidList,
    });
  });

  // --- Offline Syncthing Folder Sync, First-Run Setup & 1-Click Backup APIs ---
  app.get('/api/sync/status', requireVerifiedSession, (_req, res) => {
    res.json(getSyncStatusSnapshot());
  });

  app.post('/api/sync/refresh', requireVerifiedSession, (_req, res) => {
    if (isSyncFolderStoreEnabled()) {
      reloadAllRegisteredStoresFromSyncFolder();
    }
    res.json(getSyncStatusSnapshot());
  });

  app.get('/api/sync/backup', requireVerifiedAdmin, (_req, res) => {
    if (!isSyncFolderStoreEnabled()) {
      res.status(400).json({ error: 'অফলাইন সিঙ্ক ফোল্ডার মোড সক্রিয় নেই।' });
      return;
    }
    const payload = createSyncBackupPayload();
    const dateTag = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="madrasa-backup-${dateTag}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  });

  app.post('/api/sync/restore', requireVerifiedAdmin, (req, res) => {
    if (!isSyncFolderStoreEnabled()) {
      res.status(400).json({ error: 'অফলাইন সিঙ্ক ফোল্ডার মোড সক্রিয় নেই।' });
      return;
    }
    try {
      const result = restoreSyncBackupPayload(req.body as SyncBackupPayload);
      reloadAllRegisteredStoresFromSyncFolder();
      res.json({ ok: true, ...result, status: getSyncStatusSnapshot() });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'ব্যাকআপ ফাইল রিস্টোর করা যায়নি।',
      });
    }
  });

  app.get('/api/auth/setup-status', (_req, res) => {
    res.json({
      offlineSyncEnabled: isSyncFolderStoreEnabled(),
      needsSetup: isSyncFolderStoreEnabled() && authBackendStore.listUsers().length === 0,
    });
  });

  app.post('/api/auth/setup-first-admin', (req, res) => {
    if (!isSyncFolderStoreEnabled()) {
      res.status(400).json({ error: 'এই সেটআপ শুধুমাত্র অফলাইন ডেস্কটপ অ্যাপের জন্য।' });
      return;
    }
    if (authBackendStore.listUsers().length > 0) {
      res.status(409).json({ error: 'ইতিমধ্যেই অ্যাডমিন অ্যাকাউন্ট তৈরি আছে। লগইন করুন।' });
      return;
    }
    const parsed = authCreateUserSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'সঠিক তথ্য দিন।' });
      return;
    }
    try {
      const created = authBackendStore.createUserByAdmin({
        fullNameBn: parsed.data.fullNameBn || 'প্রধান অ্যাডমিন',
        phone: parsed.data.phone,
        email: parsed.data.email ?? null,
        password: parsed.data.password,
        role: 'admin',
      });
      const loginResult = authBackendStore.loginWithIdentifier(
        parsed.data.phone,
        parsed.data.password
      );
      res.status(201).json({ user: created, ...loginResult });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'প্রথম অ্যাডমিন অ্যাকাউন্ট তৈরি করা যায়নি।',
      });
    }
  });

  // Global Express 404 handler for unknown /api/* routes
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'অনুরোধকৃত API ঠিকানা পাওয়া যায়নি।' });
  });

  // Global Express error handler — always return structured Bangla JSON instead of crashing (502)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const isSyntaxErr =
      err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400;
    if (isSyntaxErr) {
      res.status(400).json({ error: 'প্রেরিত তথ্যের ফরম্যাট সঠিক নয়।' });
      return;
    }
    console.error('[mfm-server error]', err);
    res.status(500).json({
      error: 'সার্ভারে সাময়িক ত্রুটি দেখা দিয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
    });
  });

  return app;
}

export async function startServer(options?: {
  port?: number;
  host?: string;
  distDir?: string;
}): Promise<{ port: number; close: () => Promise<void> }> {
  if (isSyncFolderStoreEnabled()) {
    reloadAllRegisteredStoresFromSyncFolder();
    initSyncFolderWatching();
  } else {
    try {
      await hydrateAllJsonStores(true);
    } catch (err) {
      console.error('[mfm-storage] Initial Supabase hydration failed:', err);
    }
  }

  const app = createExpressApp();

  // --- Frontend Serving (Vite Dev Middleware or Production Static Dist) ---
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = options?.distDir ?? path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  const targetPort = options?.port ?? Number(process.env.PORT || 3000);
  const targetHost = options?.host ?? process.env.SYNC_BIND_HOST ?? '0.0.0.0';

  return new Promise((resolve) => {
    const server = app.listen(targetPort, targetHost, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : targetPort;
      console.log(`Madrasa Fee Manager server running on http://${targetHost}:${actualPort}`);
      resolve({
        port: actualPort,
        close: () =>
          new Promise<void>((resClose) => {
            stopSyncFolderWatcher();
            server.close(() => resClose());
          }),
      });
    });
  });
}

if (!process.env.VERCEL && !process.env.MFM_NO_AUTOSTART) {
  void startServer();
}
