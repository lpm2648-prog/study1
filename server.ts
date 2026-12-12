/**
 * Learning Space Full-Stack Server
 * Runs Express on port 3000 with Cloud SQL PostgreSQL backend routes
 * and mounts Vite development middleware.
 */

import express, { NextFunction, Request, Response } from 'express';
import { createHmac, randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual } from 'crypto';
import { createWriteStream } from 'fs';
import { mkdir, readFile, rename, rm, writeFile } from 'fs/promises';
import path from 'path';
import { Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { fileURLToPath } from 'url';
import { CLASS_LEVELS } from '@highstudy/shared-types';
import type {
  AuthProfile,
  AuthenticatedAccount,
  ClassLevel,
  FeeComponent,
  QuestionTeacherOption,
  StudentProfile,
  StudentTeacherQuestion,
  StudyMaterial,
  User,
  UserRole,
} from '@highstudy/shared-types';
import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import { createPool, db } from './src/db/index.ts';
import * as schema from './src/db/schema.ts';
import { sendEmail } from './src/services/emailService.ts';
import {
  createStoredFileDownloadUrl,
  deleteStoredFile,
  uploadStoredFile,
} from './src/services/fileStorageService.ts';
import { and, desc, eq, gte, inArray, isNull, isNotNull, lte, or, sql } from 'drizzle-orm';



const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const MATERIAL_UPLOAD_DIR = path.resolve(__dirname, 'uploads', 'materials');
const MATERIALS_METADATA_PATH = path.resolve(__dirname, 'uploads', 'materials-index.json');
const AUTH_ACCOUNTS_PATH = path.resolve(__dirname, 'uploads', 'auth-accounts.json');
const STUDENT_TEACHER_QUESTIONS_PATH = path.resolve(__dirname, 'uploads', 'student-teacher-questions.json');
const MAX_MATERIAL_FILE_SIZE = 2 * 1024 * 1024 * 1024;
const AUTH_SESSION_COOKIE = 'highstudy_session';
const AUTH_SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const ALLOWED_ACCOUNT_ROLES = new Set<UserRole>([
  'STUDENT', 'TEACHER', 'PARENT', 'BRANCH_ADMIN', 'INSTITUTE_ADMIN',
]);
const ADMIN_ROLES = new Set<UserRole>(['SUPER_ADMIN', 'INSTITUTE_ADMIN', 'BRANCH_ADMIN']);
const SUPPORT_ROLES = new Set<UserRole>(['STUDENT', 'PARENT', 'TEACHER']);
const SUPPORT_REQUEST_EMAIL = process.env.SUPPORT_EMAIL?.trim() || 'missioncarrier8@gmail.com';
const MATERIAL_TYPES = new Set<StudyMaterial['type']>([
  'PDF_NOTE', 'VIDEO_LECTURE', 'FORMULA_SHEET', 'PRACTICE_SET', 'RECORDED_CLASS',
]);
const ALLOWED_MATERIAL_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.ppt', '.pptx', '.txt', '.csv',
  '.mp4', '.webm', '.mov', '.mp3', '.m4a', '.wav',
]);

interface StoredAuthAccount {
  id: string;
  loginId: string;
  passwordSalt: string;
  passwordHash: string;
  role: UserRole;
  branchId?: string;
  branchName?: string;
  name: string;
  email: string;
  phone: string;
  createdAt: string;
  emailVerifiedAt?: string | null;
  profiles: AuthProfile[];
}

interface CreateAccountPayload {
  id: string;
  loginId: string;
  password: string;
  role: 'STUDENT' | 'TEACHER' | 'PARENT' | 'BRANCH_ADMIN' | 'INSTITUTE_ADMIN';
  branchId?: string;
  branchName?: string;
  name: string;
  email: string;
  phone: string;
  profiles: AuthProfile[];
}

const sessionAccounts = new WeakMap<Request, StoredAuthAccount>();
const loginAttempts = new Map<string, { count: number; resetAt: number }>();
let questionStoreMutation: Promise<void> = Promise.resolve();
let authAccounts: StoredAuthAccount[] = [];

const normalizeLoginId = (loginId: string): string => loginId.trim().toLowerCase();

const derivePasswordHash = (password: string, salt: string): Promise<string> =>
  new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey.toString('hex'));
    });
  });

const isStoredAuthAccount = (value: unknown): value is StoredAuthAccount => {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === 'string' &&
    typeof record.loginId === 'string' &&
    typeof record.passwordSalt === 'string' &&
    typeof record.passwordHash === 'string' &&
    typeof record.role === 'string' &&
    typeof record.name === 'string' &&
    typeof record.email === 'string' &&
    typeof record.phone === 'string' &&
    typeof record.createdAt === 'string' &&
    (record.emailVerifiedAt === undefined || record.emailVerifiedAt === null || typeof record.emailVerifiedAt === 'string') &&
    (record.branchId === undefined || typeof record.branchId === 'string') &&
    (record.branchName === undefined || typeof record.branchName === 'string') &&
    Array.isArray(record.profiles) &&
    record.profiles.every(isAuthProfile);
};

const isAuthProfile = (value: unknown): value is AuthProfile => {
  if (typeof value !== 'object' || value === null || !('role' in value) || !('profile' in value)) return false;
  const record = value as { role: unknown; profile: unknown };
  return ['STUDENT', 'TEACHER', 'PARENT'].includes(String(record.role)) &&
    typeof record.profile === 'object' && record.profile !== null &&
    'userId' in record.profile && typeof record.profile.userId === 'string';
};

const isArchivableStudentProfile = (value: unknown): value is StudentProfile => {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === 'string' &&
    typeof record.userId === 'string' &&
    typeof record.enrollmentNumber === 'string' &&
    typeof record.fullName === 'string' &&
    typeof record.email === 'string' &&
    typeof record.phone === 'string' &&
    typeof record.branchId === 'string' &&
    typeof record.branchName === 'string' &&
    typeof record.courseId === 'string' &&
    typeof record.courseName === 'string' &&
    typeof record.batchId === 'string' &&
    typeof record.batchName === 'string' &&
    typeof record.rollNumber === 'string' &&
    typeof record.admissionDate === 'string' &&
    typeof record.totalFee === 'number' && Number.isFinite(record.totalFee) &&
    typeof record.paidFee === 'number' && Number.isFinite(record.paidFee) &&
    typeof record.pendingFee === 'number' && Number.isFinite(record.pendingFee) &&
    (record.attendanceRate === undefined ||
      (typeof record.attendanceRate === 'number' && Number.isFinite(record.attendanceRate))) &&
    (record.studyStreakDays === undefined ||
      (typeof record.studyStreakDays === 'number' && Number.isInteger(record.studyStreakDays))) &&
    (record.overallScorePercent === undefined ||
      (typeof record.overallScorePercent === 'number' && Number.isFinite(record.overallScorePercent))) &&
    (record.dateOfBirth === undefined || typeof record.dateOfBirth === 'string') &&
    (record.parentName === undefined || typeof record.parentName === 'string') &&
    (record.parentPhone === undefined || typeof record.parentPhone === 'string') &&
    (record.gender === 'MALE' || record.gender === 'FEMALE' || record.gender === 'OTHER') &&
    ['ACTIVE', 'ON_LEAVE', 'ALUMNI', 'SUSPENDED'].includes(String(record.status));
};

const isFeeBreakdown = (value: unknown): value is FeeComponent[] =>
  Array.isArray(value) && value.every((component) =>
    typeof component === 'object' &&
    component !== null &&
    'label' in component &&
    typeof component.label === 'string' &&
    component.label.trim().length > 0 &&
    'amount' in component &&
    typeof component.amount === 'number' &&
    Number.isInteger(component.amount) &&
    component.amount >= 0,
  );

const isClassLevel = (value: unknown): value is ClassLevel =>
  typeof value === 'string' && CLASS_LEVELS.some((classLevel) => classLevel === value);

const isStudentTeacherQuestionRecord = (value: unknown): value is StudentTeacherQuestion => {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === 'string' &&
    typeof record.studentUserId === 'string' &&
    typeof record.studentName === 'string' &&
    typeof record.teacherUserId === 'string' &&
    typeof record.teacherName === 'string' &&
    typeof record.subjectName === 'string' &&
    typeof record.questionText === 'string' &&
    typeof record.createdAt === 'string' &&
    (record.answerText === undefined || typeof record.answerText === 'string') &&
    (record.answeredAt === undefined || typeof record.answeredAt === 'string');
};

const getTeacherSubjects = (account: StoredAuthAccount): string[] => {
  const profile = account.profiles.find((item) => item.role === 'TEACHER');
  if (!profile || profile.role !== 'TEACHER') return [];
  const assignedSubjects = Array.isArray(profile.profile.assignedSubjects)
    ? profile.profile.assignedSubjects
    : [];
  const assignedBatches = Array.isArray(profile.profile.assignedBatches)
    ? profile.profile.assignedBatches
    : [];
  const batchSubjects = assignedBatches.flatMap((batch) =>
    typeof batch === 'object' && batch !== null && typeof batch.subjectName === 'string'
      ? [batch.subjectName]
      : [],
  );
  return [...new Set([
    ...assignedSubjects,
    ...batchSubjects,
    typeof profile.profile.specialization === 'string' ? profile.profile.specialization : '',
  ].filter((subject): subject is string => typeof subject === 'string')
    .map((subject) => subject.trim())
    .filter(Boolean))];
};

const readStudentTeacherQuestions = async (): Promise<StudentTeacherQuestion[]> => {
  try {
    const contents = await readFile(STUDENT_TEACHER_QUESTIONS_PATH, 'utf8');
    const parsed: unknown = JSON.parse(contents);
    if (!Array.isArray(parsed) || !parsed.every(isStudentTeacherQuestionRecord)) {
      throw new Error('Stored student-teacher question data is invalid.');
    }
    return parsed;
  } catch (error) {
    if (isErrorCode(error, 'ENOENT')) return [];
    throw error;
  }
};

const writeStudentTeacherQuestions = async (questions: StudentTeacherQuestion[]): Promise<void> => {
  await mkdir(path.dirname(STUDENT_TEACHER_QUESTIONS_PATH), { recursive: true });
  const temporaryPath = `${STUDENT_TEACHER_QUESTIONS_PATH}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, JSON.stringify(questions), { flag: 'wx' });
    await rename(temporaryPath, STUDENT_TEACHER_QUESTIONS_PATH);
  } catch (error) {
    try {
      await rm(temporaryPath, { force: true });
    } catch (cleanupError) {
      console.error('Failed to clean up temporary student-teacher question data:', cleanupError);
    }
    throw error;
  }
};

const updateStudentTeacherQuestions = async (
  update: (questions: StudentTeacherQuestion[]) => StudentTeacherQuestion[],
): Promise<StudentTeacherQuestion[]> => {
  let updatedQuestions: StudentTeacherQuestion[] = [];
  const operation = questionStoreMutation.then(async () => {
    updatedQuestions = update(await readStudentTeacherQuestions());
    await writeStudentTeacherQuestions(updatedQuestions);
  });
  questionStoreMutation = operation.catch(() => undefined);
  await operation;
  return updatedQuestions;
};

const isCreateAccountPayload = (value: unknown): value is CreateAccountPayload => {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === 'string' &&
    typeof record.loginId === 'string' &&
    /^[a-zA-Z0-9._-]{3,64}$/.test(record.loginId) &&
    typeof record.password === 'string' &&
    record.password.length >= 8 &&
    record.password.length <= 128 &&
    typeof record.role === 'string' &&
    ALLOWED_ACCOUNT_ROLES.has(record.role as UserRole) &&
    typeof record.name === 'string' &&
    typeof record.email === 'string' &&
    typeof record.phone === 'string' &&
    (record.branchId === undefined || typeof record.branchId === 'string') &&
    (record.branchName === undefined || typeof record.branchName === 'string') &&
    Array.isArray(record.profiles) &&
    record.profiles.every(isAuthProfile) &&
    (record.role === 'BRANCH_ADMIN' || record.role === 'INSTITUTE_ADMIN'
      ? record.profiles.length === 0
      : record.profiles.some((profile) => profile.role === record.role && profile.profile.userId === record.id));
};

const readAuthAccounts = async (): Promise<StoredAuthAccount[]> => {
  try {
    const contents = await readFile(AUTH_ACCOUNTS_PATH, 'utf8');
    const parsed: unknown = JSON.parse(contents);
    if (!Array.isArray(parsed) || !parsed.every(isStoredAuthAccount)) {
      throw new Error('Stored account data is invalid.');
    }
    return parsed;
  } catch (error) {
    if (isErrorCode(error, 'ENOENT')) return [];
    throw error;
  }
};

const writeAuthAccounts = async (accounts: StoredAuthAccount[]): Promise<void> => {
  await mkdir(path.dirname(AUTH_ACCOUNTS_PATH), { recursive: true });
  const temporaryPath = `${AUTH_ACCOUNTS_PATH}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, JSON.stringify(accounts), { flag: 'wx' });
    await rename(temporaryPath, AUTH_ACCOUNTS_PATH);
  } catch (error) {
    try {
      await rm(temporaryPath, { force: true });
    } catch (cleanupError) {
      console.error('Failed to clean up temporary account data:', cleanupError);
    }
    throw error;
  }
};

const createStoredAccount = async (
  account: Omit<StoredAuthAccount, 'passwordSalt' | 'passwordHash'>,
  password: string,
): Promise<StoredAuthAccount> => {
  const passwordSalt = randomBytes(16).toString('hex');
  return {
    ...account,
    passwordSalt,
    passwordHash: await derivePasswordHash(password, passwordSalt),
  };
};

const toAuthenticatedAccount = (account: StoredAuthAccount): AuthenticatedAccount => {
  const user: User = {
    id: account.id,
    loginId: account.loginId,
    name: account.name,
    email: account.email,
    phone: account.phone,
    role: account.role,
    branchId: account.branchId,
    branchName: account.branchName,
    isActive: true,
    createdAt: account.createdAt,
    updatedAt: account.createdAt,
  };
  return { user, profiles: account.profiles };
};

const getSessionId = (req: Request): string | undefined => {
  const bearerSessionId = req.headers.authorization
    ?.match(/^Bearer\s+([a-f0-9]{64})$/i)?.[1];
  if (bearerSessionId) return bearerSessionId;

  const cookie = req.headers.cookie?.split(';')
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${AUTH_SESSION_COOKIE}=`));
  const sessionId = cookie?.slice(AUTH_SESSION_COOKIE.length + 1);
  return sessionId || undefined;
};

const getSessionAccount = (req: Request): StoredAuthAccount | undefined =>
  sessionAccounts.get(req);

const revokeAuthSessionsForAccounts = async (
  accountIds: string[],
): Promise<void> => {
  if (accountIds.length === 0) return;
  await db.delete(schema.authSessions)
    .where(inArray(schema.authSessions.accountId, accountIds));
};

const requireSuperAdmin = (
  req: Request,
  res: Response,
): StoredAuthAccount | undefined => {
  const account = getSessionAccount(req);
  if (!account) {
    res.status(401).json({ error: 'Sign in is required.' });
    return undefined;
  }
  if (account.role !== 'SUPER_ADMIN') {
    res.status(403).json({ error: 'Super Admin access is required.' });
    return undefined;
  }
  return account;
};

const setAuthCookie = (res: Response, sessionId: string): void => {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${AUTH_SESSION_COOKIE}=${sessionId}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${AUTH_SESSION_TTL_MS / 1000}${secure}`,
  );
};

const isStudyMaterialRecord = (value: unknown): value is StudyMaterial => {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === 'string' &&
    typeof record.title === 'string' &&
    typeof record.description === 'string' &&
    (record.classLevel === undefined || typeof record.classLevel === 'string') &&
    typeof record.subjectId === 'string' &&
    typeof record.subjectName === 'string' &&
    typeof record.chapterId === 'string' &&
    typeof record.chapterName === 'string' &&
    Array.isArray(record.batchIds) &&
    record.batchIds.every((batchId) => typeof batchId === 'string') &&
    typeof record.type === 'string' &&
    MATERIAL_TYPES.has(record.type as StudyMaterial['type']) &&
    typeof record.fileUrl === 'string' &&
    (record.fileSizeBytes === undefined ||
      (typeof record.fileSizeBytes === 'number' && Number.isFinite(record.fileSizeBytes) && record.fileSizeBytes >= 0)) &&
    (record.durationMinutes === undefined ||
      (typeof record.durationMinutes === 'number' && Number.isFinite(record.durationMinutes))) &&
    typeof record.uploaderTeacherName === 'string' &&
    (record.uploaderUserId === undefined || typeof record.uploaderUserId === 'string') &&
    typeof record.uploadedAt === 'string' &&
    typeof record.downloadCount === 'number' &&
    Number.isFinite(record.downloadCount);
};

const isErrorCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === code;


type OtpPurpose = 'EMAIL_VERIFICATION' | 'PASSWORD_RESET';
const OTP_EXPIRY_MINUTES = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_SECONDS = 60;

const createOtpHash = (accountId: string, purpose: OtpPurpose, code: string): string => {
  const secret = process.env.OTP_HMAC_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('OTP_HMAC_SECRET is missing or too short.');
  }
  return createHmac('sha256', secret)
    .update(`${accountId}:${purpose}:${code}`)
    .digest('hex');
};

const safeEqualHex = (left: string, right: string): boolean => {
  if (!/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) return false;
  const leftBuffer = Buffer.from(left, 'hex');
  const rightBuffer = Buffer.from(right, 'hex');
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
};

const escapeHtml = (value: string): string => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

/** Stores a purpose-bound OTP before sending it. The raw code is never persisted. */
const issueOtpEmail = async (account: StoredAuthAccount, purpose: OtpPurpose): Promise<boolean> => {
  const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
  const codeHash = createOtpHash(account.id, purpose, code);
  const pool = createPool();
  let otpId = '';
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Serialize OTP issuance for this account and purpose, including the first request.
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))', [account.id, purpose]);
    const recent = await client.query(
      `SELECT id FROM auth_otps
       WHERE account_id = $1 AND purpose = $2
         AND created_at > NOW() - ($3::int * INTERVAL '1 second')
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [account.id, purpose, OTP_RESEND_SECONDS],
    );
    if (recent.rowCount) {
      await client.query('ROLLBACK');
      return false;
    }
    await client.query(
      `UPDATE auth_otps SET consumed_at = NOW()
       WHERE account_id = $1 AND purpose = $2 AND consumed_at IS NULL`,
      [account.id, purpose],
    );
    otpId = randomUUID();
    await client.query(
      `INSERT INTO auth_otps
       (id, account_id, email, purpose, code_hash, expires_at, attempts, max_attempts, consumed_at, created_at)
       VALUES ($1, $2, $3, $4, $5, NOW() + ($6::int * INTERVAL '1 minute'), 0, $7, NULL, NOW())`,
      [otpId, account.id, account.email, purpose, codeHash, OTP_EXPIRY_MINUTES, OTP_MAX_ATTEMPTS],
    );
    await client.query('COMMIT');
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    throw error;
  } finally {
    client.release();
  }

  const subject = purpose === 'EMAIL_VERIFICATION'
    ? 'Verify your HighStudy email address'
    : 'Reset your HighStudy password';
  const action = purpose === 'EMAIL_VERIFICATION' ? 'verify your email address' : 'reset your password';
  try {
    await sendEmail({
      to: account.email,
      subject,
      text: `Hello ${account.name},\n\nYour HighStudy code to ${action} is ${code}. It expires in ${OTP_EXPIRY_MINUTES} minutes. If you did not request this, you can ignore this email.`,
      html: `<p>Hello ${escapeHtml(account.name)},</p><p>Your HighStudy code to ${action} is:</p><p style="font-size:28px;font-weight:bold;letter-spacing:6px">${code}</p><p>This code expires in ${OTP_EXPIRY_MINUTES} minutes. If you did not request this, you can ignore this email.</p>`,
    });
    return true;
  } catch (error) {
    console.error('OTP email delivery failed:', error);
    // Invalidate the undelivered code so it cannot be used or confused with a later resend.
    await pool.query('UPDATE auth_otps SET consumed_at = NOW() WHERE id = $1 AND consumed_at IS NULL', [otpId])
      .catch((cleanupError) => console.error('Could not invalidate undelivered OTP:', cleanupError));
    return false;
  }
};

const verifyOtpCode = async (
  account: StoredAuthAccount,
  purpose: OtpPurpose,
  code: string,
): Promise<'VALID' | 'INVALID' | 'EXPIRED' | 'LOCKED'> => {
  const pool = createPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT id, code_hash, expires_at, attempts, max_attempts
       FROM auth_otps
       WHERE account_id = $1 AND purpose = $2 AND consumed_at IS NULL
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
      [account.id, purpose],
    );
    const otp = result.rows[0];
    if (!otp) {
      await client.query('COMMIT');
      return 'INVALID';
    }
    if (Number(otp.attempts) >= Number(otp.max_attempts)) {
      await client.query('UPDATE auth_otps SET consumed_at = NOW() WHERE id = $1', [otp.id]);
      await client.query('COMMIT');
      return 'LOCKED';
    }
    if (new Date(otp.expires_at).getTime() <= Date.now()) {
      await client.query('UPDATE auth_otps SET consumed_at = NOW() WHERE id = $1', [otp.id]);
      await client.query('COMMIT');
      return 'EXPIRED';
    }
    const candidateHash = createOtpHash(account.id, purpose, code);
    if (!safeEqualHex(String(otp.code_hash), candidateHash)) {
      const nextAttempts = Number(otp.attempts) + 1;
      await client.query(
        `UPDATE auth_otps SET attempts = $2, consumed_at = CASE WHEN $2 >= max_attempts THEN NOW() ELSE consumed_at END WHERE id = $1`,
        [otp.id, nextAttempts],
      );
      await client.query('COMMIT');
      return nextAttempts >= Number(otp.max_attempts) ? 'LOCKED' : 'INVALID';
    }
    await client.query('UPDATE auth_otps SET consumed_at = NOW() WHERE id = $1', [otp.id]);
    await client.query('COMMIT');
    return 'VALID';
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    throw error;
  } finally {
    client.release();
  }
};

const findAuthAccount = (loginIdValue: unknown, roleValue: unknown): StoredAuthAccount | undefined => {
  if (typeof loginIdValue !== 'string' || typeof roleValue !== 'string') return undefined;
  const loginId = normalizeLoginId(loginIdValue);
  const role = roleValue.toUpperCase() as UserRole;
  if (!loginId || !['SUPER_ADMIN', 'STUDENT', 'TEACHER', 'PARENT', 'BRANCH_ADMIN', 'INSTITUTE_ADMIN'].includes(role)) return undefined;
  return authAccounts.find((account) => account.loginId === loginId && account.role === role);
};

const saveAuthAccounts = async (updatedAccounts: StoredAuthAccount[]): Promise<void> => {
  await writeAuthAccounts(updatedAccounts);
  authAccounts = updatedAccounts;
};

const readSharedMaterials = async (): Promise<{ materials: StudyMaterial[]; initialized: boolean }> => {
  try {
    const contents = await readFile(MATERIALS_METADATA_PATH, 'utf8');
    const parsed: unknown = JSON.parse(contents);
    if (!Array.isArray(parsed) || !parsed.every(isStudyMaterialRecord)) {
      throw new Error('Stored study material metadata is invalid.');
    }
    return { materials: parsed, initialized: true };
  } catch (error) {
    if (isErrorCode(error, 'ENOENT')) return { materials: [], initialized: false };
    throw error;
  }
};

const writeSharedMaterials = async (materials: StudyMaterial[]): Promise<void> => {
  await mkdir(path.dirname(MATERIALS_METADATA_PATH), { recursive: true });
  const temporaryPath = `${MATERIALS_METADATA_PATH}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryPath, JSON.stringify(materials), { flag: 'wx' });
    await rename(temporaryPath, MATERIALS_METADATA_PATH);
  } catch (error) {
    try {
      await rm(temporaryPath, { force: true });
    } catch (cleanupError) {
      console.error('Failed to clean up temporary materials metadata:', cleanupError);
    }
    throw error;
  }
};

let sharedMaterialsUpdateQueue: Promise<void> = Promise.resolve();
const updateSharedMaterials = async (
  update: (materials: StudyMaterial[]) => StudyMaterial[],
): Promise<StudyMaterial[]> => {
  const operation = sharedMaterialsUpdateQueue.then(async () => {
    const current = await readSharedMaterials();
    const updated = update(current.materials);
    await writeSharedMaterials(updated);
    return updated;
  });
  sharedMaterialsUpdateQueue = operation.then(() => undefined, () => undefined);
  return operation;
};

const initializeAuthStore = async (): Promise<void> => {
  authAccounts = await readAuthAccounts();
  if (authAccounts.some((account) => account.role === 'SUPER_ADMIN')) return;

  const loginId = process.env.SUPER_ADMIN_LOGIN_ID?.trim();
  const password = process.env.SUPER_ADMIN_PASSWORD;
  if (!loginId || !password) {
    console.warn('No Super Admin account exists. Set SUPER_ADMIN_LOGIN_ID and SUPER_ADMIN_PASSWORD in .env, then restart.');
    return;
  }
  const isValidLoginId = /^[a-zA-Z0-9._-]{3,64}$/.test(loginId) ||
    (loginId.length <= 64 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginId));
  if (!isValidLoginId || password.length < 8 || password.length > 128) {
    throw new Error('Initial Super Admin credentials are invalid; use a 3-64 character ID or a valid email address, and an 8-128 character password.');
  }

  const normalizedLoginId = normalizeLoginId(loginId);
  const account = await createStoredAccount({
    id: `user-${randomUUID()}`,
    loginId: normalizedLoginId,
    role: 'SUPER_ADMIN',
    name: 'Super Admin',
    email: normalizedLoginId.includes('@') ? normalizedLoginId : `${normalizedLoginId}@learning-space.local`,
    phone: '',
    createdAt: new Date().toISOString(),
    profiles: [],
  }, password);
  authAccounts = [...authAccounts, account];
  await writeAuthAccounts(authAccounts);
  console.log(`Initialized Super Admin account "${normalizedLoginId}".`);
};

const ensureAuthSessionSchema = async (): Promise<void> => {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS auth_sessions (
      id text PRIMARY KEY NOT NULL,
      account_id text NOT NULL,
      expires_at timestamp with time zone NOT NULL
    )
  `);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS auth_sessions_expires_at_idx
    ON auth_sessions (expires_at)
  `);
};

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

app.use('/api', async (req: Request, _res: Response, next: NextFunction) => {
  const sessionId = getSessionId(req);
  if (!sessionId) {
    next();
    return;
  }

  try {
    const [session] = await db.select()
      .from(schema.authSessions)
      .where(eq(schema.authSessions.id, sessionId))
      .limit(1);
    if (!session) {
      next();
      return;
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      await db.delete(schema.authSessions)
        .where(eq(schema.authSessions.id, sessionId));
      next();
      return;
    }

    const account = authAccounts.find((item) => item.id === session.accountId);
    if (!account) {
      await db.delete(schema.authSessions)
        .where(eq(schema.authSessions.id, sessionId));
      next();
      return;
    }
    sessionAccounts.set(req, account);
    next();
  } catch (error) {
    console.error('Failed to resolve authentication session:', error);
    next(error);
  }
});

app.use('/api/files', (req: Request, res: Response, next: NextFunction) => {
  const actor = getSessionAccount(req);
  if (actor?.role !== 'PARENT') {
    next();
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') req.resume();
  res.status(403).json({ error: 'Parent accounts do not have file-system access.' });
});

// -------------------------------------------------------------------
// REST API ROUTES (/api/*)
// -------------------------------------------------------------------

// -------------------------------------------------------------------
// SHARED FILE SYSTEM â€” FOLDER APIs
// -------------------------------------------------------------------

const getFileFolderAccessContext = async (actor: StoredAuthAccount) => {
  const branchIds = new Set<string>();
  const batchIds = new Set<string>();

  if (actor.role === 'SUPER_ADMIN') {
    const batches = await db.select({
      courseId: schema.batches.courseId,
      branchId: schema.batches.branchId,
    })
      .from(schema.batches);
    const courseIds = new Set(batches.map((batch) => batch.courseId));
    const courseBranchIds = new Set(
      batches.map((batch) => `${batch.courseId}:${batch.branchId}`),
    );
    return { branchIds, batchIds, courseIds, courseBranchIds, isSuperAdmin: true };
  }

  if (actor.role === 'BRANCH_ADMIN' && actor.branchId) {
    branchIds.add(actor.branchId);
    const authorized = await getAuthorizedBatchIds(actor);
    for (const id of authorized) batchIds.add(id);
  }

  if (actor.role === 'TEACHER') {
    const profile = actor.profiles.find((item) => item.role === 'TEACHER');
    if (profile?.role === 'TEACHER' && profile.profile.userId === actor.id) {
      for (const id of profile.profile.assignedBranchIds || []) {
        branchIds.add(id);
      }
    }
    const authorized = await getAuthorizedBatchIds(actor);
    for (const id of authorized) batchIds.add(id);
  }

  if (actor.role === 'STUDENT') {
    const authorized = await getAuthorizedBatchIds(actor);
    for (const id of authorized) batchIds.add(id);
  }

  const courseIds = new Set<string>();
  const courseBranchIds = new Set<string>();
  if (batchIds.size > 0) {
    const batches = await db.select({
      id: schema.batches.id,
      courseId: schema.batches.courseId,
      branchId: schema.batches.branchId,
    }).from(schema.batches);
    for (const batch of batches) {
      if (batchIds.has(batch.id)) {
        courseIds.add(batch.courseId);
        courseBranchIds.add(`${batch.courseId}:${batch.branchId}`);
      }
    }
  }

  return { branchIds, batchIds, courseIds, courseBranchIds, isSuperAdmin: false };
};

const getDefaultFileShareTargets = async (
  branchId: string | null,
  folderId?: string,
  batchId?: string,
  courseShareTarget?: { targetType: 'COURSE' | 'COURSE_BRANCH'; targetId: string },
): Promise<Array<{ targetType: 'ROLE' | 'BATCH' | 'COURSE' | 'COURSE_BRANCH'; targetId: string }>> => {
  if (batchId) return [{ targetType: 'BATCH', targetId: batchId }];
  if (courseShareTarget) return [courseShareTarget];

  if (folderId) {
    const [folders, shares] = await Promise.all([
      db.select().from(schema.fileFolders),
      db.select().from(schema.fileShares),
    ]);
    const foldersById = new Map(folders.map((folder) => [folder.id, folder]));
    let currentFolderId: string | null = folderId;
    while (currentFolderId) {
      const inheritedTargets = shares
        .filter((share) =>
          share.resourceType === 'FOLDER' &&
          share.resourceId === currentFolderId &&
          share.isActive &&
          ['ROLE', 'BATCH', 'COURSE', 'COURSE_BRANCH'].includes(share.targetType) &&
          (!share.expiresAt || share.expiresAt.getTime() > Date.now()),
        )
        .map((share) => ({
          targetType: share.targetType as 'ROLE' | 'BATCH' | 'COURSE' | 'COURSE_BRANCH',
          targetId: share.targetId,
        }));
      if (inheritedTargets.length > 0) {
        return inheritedTargets.filter((target, index, targets) =>
          targets.findIndex((item) =>
            item.targetType === target.targetType && item.targetId === target.targetId,
          ) === index,
        );
      }
      currentFolderId = foldersById.get(currentFolderId)?.parentFolderId || null;
    }
  }

  if (!branchId) {
    return [
      { targetType: 'ROLE', targetId: 'TEACHER' },
      { targetType: 'ROLE', targetId: 'STUDENT' },
    ];
  }

  const branchBatches = await db.select({ id: schema.batches.id })
    .from(schema.batches)
    .where(eq(schema.batches.branchId, branchId));
  return branchBatches.map((batch) => ({ targetType: 'BATCH', targetId: batch.id }));
};

const isStaffFileShare = (
  ownerRole: string | undefined,
  resourceBranchId: string | null,
  actor: StoredAuthAccount,
  access: Awaited<ReturnType<typeof getFileFolderAccessContext>>,
): boolean =>
  ['SUPER_ADMIN', 'TEACHER', 'INSTITUTE_ADMIN', 'BRANCH_ADMIN'].includes(ownerRole || '') &&
  ['TEACHER', 'STUDENT'].includes(actor.role) &&
  (!resourceBranchId || access.branchIds.has(resourceBranchId));

const hasRestrictedFileAudience = (
  folderId: string,
  folders: typeof schema.fileFolders.$inferSelect[],
  shares: typeof schema.fileShares.$inferSelect[],
): boolean => {
  const foldersById = new Map(folders.map((folder) => [folder.id, folder]));
  let currentFolderId: string | null = folderId;
  while (currentFolderId) {
    if (shares.some((share) =>
      share.isActive &&
      share.resourceType === 'FOLDER' &&
      share.resourceId === currentFolderId &&
      ['BATCH', 'COURSE', 'COURSE_BRANCH'].includes(share.targetType) &&
      (!share.expiresAt || share.expiresAt.getTime() > Date.now()),
    )) {
      return true;
    }
    currentFolderId = foldersById.get(currentFolderId)?.parentFolderId || null;
  }
  return false;
};

const canViewFileFolder = (
  folder: typeof schema.fileFolders.$inferSelect,
  actor: StoredAuthAccount,
  shares: typeof schema.fileShares.$inferSelect[],
  access: Awaited<ReturnType<typeof getFileFolderAccessContext>>,
  allFolders: typeof schema.fileFolders.$inferSelect[],
): boolean => {
  if (actor.role === 'PARENT' || folder.deletedAt) return false;
  if (folder.ownerUserId === actor.id) return true;
  if (access.isSuperAdmin) return true;
  if (
    isStaffFileShare(folder.ownerRole, folder.branchId, actor, access) &&
    !hasRestrictedFileAudience(folder.id, allFolders, shares)
  ) return true;

  if (
    actor.role === 'BRANCH_ADMIN' &&
    !!actor.branchId &&
    folder.branchId === actor.branchId
  ) {
    return true;
  }

  const isSharedWithActor = (folderId: string): boolean =>
    shares.some((share) => {
      if (
        !share.isActive ||
        share.resourceType !== 'FOLDER' ||
        share.resourceId !== folderId ||
        !['VIEW', 'DOWNLOAD', 'EDIT', 'MANAGE'].includes(share.permission) ||
        (share.expiresAt && share.expiresAt.getTime() <= Date.now())
      ) {
        return false;
      }

      if (share.targetType === 'USER') return share.targetId === actor.id;
      if (share.targetType === 'ROLE') return share.targetId === actor.role;
      if (share.targetType === 'BRANCH') return access.branchIds.has(share.targetId);
      if (share.targetType === 'BATCH') return access.batchIds.has(share.targetId);
      if (share.targetType === 'COURSE') return access.courseIds.has(share.targetId);
      if (share.targetType === 'COURSE_BRANCH') return access.courseBranchIds.has(share.targetId);
      return false;
    });

  if (isSharedWithActor(folder.id)) return true;

  const foldersById = new Map(allFolders.map((item) => [item.id, item]));
  let parentId = folder.parentFolderId;

  while (parentId) {
    const parent = foldersById.get(parentId);
    if (!parent || parent.deletedAt) return false;

    if (
      parent.ownerUserId === actor.id ||
      (
        actor.role === 'BRANCH_ADMIN' &&
        !!actor.branchId &&
        parent.branchId === actor.branchId
      ) ||
      isSharedWithActor(parent.id)
    ) {
      return true;
    }

    parentId = parent.parentFolderId;
  }

  return false;
};

const canDownloadFileFolder = (
  folder: typeof schema.fileFolders.$inferSelect,
  actor: StoredAuthAccount,
  shares: typeof schema.fileShares.$inferSelect[],
  access: Awaited<ReturnType<typeof getFileFolderAccessContext>>,
  allFolders: typeof schema.fileFolders.$inferSelect[],
): boolean => {
  if (actor.role === 'PARENT' || folder.deletedAt) return false;
  if (folder.ownerUserId === actor.id) return true;
  if (access.isSuperAdmin) return true;
  if (
    isStaffFileShare(folder.ownerRole, folder.branchId, actor, access) &&
    !hasRestrictedFileAudience(folder.id, allFolders, shares)
  ) return true;

  if (
    actor.role === 'BRANCH_ADMIN' &&
    !!actor.branchId &&
    folder.branchId === actor.branchId
  ) {
    return true;
  }

  const hasDownloadShare = (folderId: string): boolean =>
    shares.some((share) => {
      if (
        !share.isActive ||
        share.resourceType !== 'FOLDER' ||
        share.resourceId !== folderId ||
        !['DOWNLOAD', 'EDIT', 'MANAGE'].includes(share.permission) ||
        (share.expiresAt && share.expiresAt.getTime() <= Date.now())
      ) {
        return false;
      }

      if (share.targetType === 'USER') return share.targetId === actor.id;
      if (share.targetType === 'ROLE') return share.targetId === actor.role;
      if (share.targetType === 'BRANCH') return access.branchIds.has(share.targetId);
      if (share.targetType === 'BATCH') return access.batchIds.has(share.targetId);
      if (share.targetType === 'COURSE') return access.courseIds.has(share.targetId);
      if (share.targetType === 'COURSE_BRANCH') return access.courseBranchIds.has(share.targetId);
      return false;
    });

  if (hasDownloadShare(folder.id)) return true;

  const foldersById = new Map(allFolders.map((item) => [item.id, item]));
  let parentId = folder.parentFolderId;

  while (parentId) {
    const parent = foldersById.get(parentId);
    if (!parent || parent.deletedAt) return false;

    if (
      parent.ownerUserId === actor.id ||
      (
        actor.role === 'BRANCH_ADMIN' &&
        !!actor.branchId &&
        parent.branchId === actor.branchId
      ) ||
      hasDownloadShare(parent.id)
    ) {
      return true;
    }

    parentId = parent.parentFolderId;
  }

  return false;
};



app.get('/api/files/folders', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  if (actor.role === 'PARENT') {
    res.status(403).json({ error: 'Parent accounts do not have file-system access.' });
    return;
  }

  try {
    const access = await getFileFolderAccessContext(actor);
    const [folders, shares] = await Promise.all([
      db.select().from(schema.fileFolders),
      db.select().from(schema.fileShares),
    ]);

    if (req.query.scope === 'trash') {
      if (actor.role === 'STUDENT') {
        res.status(403).json({ error: 'Student accounts do not have access to Trash.' });
        return;
      }
      const trashFolders = folders.filter((folder) =>
        !!folder.deletedAt &&
        (actor.role === 'SUPER_ADMIN' ||
          (actor.role !== 'PARENT' && folder.ownerUserId === actor.id)),
      );
      res.json(trashFolders.map((folder) => ({
        ...folder,
        sharedBatchIds: [],
        sharedCourseIds: [],
      })));
      return;
    }

    const visibleFolders = folders
      .filter((folder) => canViewFileFolder(folder, actor, shares, access, folders))
      .sort((a, b) => a.name.localeCompare(b.name));

    res.json(visibleFolders.map((folder) => ({
      ...folder,
      sharedBatchIds: shares
        .filter((share) =>
          share.isActive &&
          share.resourceType === 'FOLDER' &&
          share.resourceId === folder.id &&
          share.targetType === 'BATCH' &&
          (!share.expiresAt || share.expiresAt.getTime() > Date.now()) &&
          (actor.role === 'SUPER_ADMIN' || access.batchIds.has(share.targetId)),
        )
        .map((share) => share.targetId),
      sharedCourseIds: shares
        .filter((share) =>
          share.isActive &&
          share.resourceType === 'FOLDER' &&
          share.resourceId === folder.id &&
          ['COURSE', 'COURSE_BRANCH'].includes(share.targetType) &&
          (!share.expiresAt || share.expiresAt.getTime() > Date.now()),
        )
        .flatMap((share) => {
          if (share.targetType === 'COURSE' &&
              (actor.role === 'SUPER_ADMIN' || access.courseIds.has(share.targetId))) {
            return [share.targetId];
          }
          if (share.targetType === 'COURSE_BRANCH' &&
              access.courseBranchIds.has(share.targetId)) {
            return [share.targetId.slice(0, share.targetId.lastIndexOf(':'))];
          }
          return [];
        }),
    })));
  } catch (error) {
    console.error('List shared file folders error:', error);
    res.status(500).json({ error: 'Unable to load folders.' });
  }
});

app.get('/api/files', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);

  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  if (actor.role === 'PARENT') {
    res.status(403).json({
      error: 'Parent accounts do not have file-system access.',
    });
    return;
  }

  try {
    const access = await getFileFolderAccessContext(actor);

    const [files, folders, shares] = await Promise.all([
      db.select().from(schema.fileObjects),
      db.select().from(schema.fileFolders),
      db.select().from(schema.fileShares),
    ]);

    const foldersById = new Map(
      folders.map((folder) => [folder.id, folder]),
    );

    const visibleFolderIds = new Set(
      folders
        .filter((folder) => canViewFileFolder(folder, actor, shares, access, folders))
        .map((folder) => folder.id),
    );

    const now = Date.now();
    const accountRolesById = new Map(authAccounts.map((account) => [account.id, account.role]));

    if (req.query.scope === 'trash') {
      if (actor.role === 'STUDENT') {
        res.status(403).json({ error: 'Student accounts do not have access to Trash.' });
        return;
      }
      const trashFiles = files
        .filter((file) =>
          !!file.deletedAt &&
          (actor.role === 'SUPER_ADMIN' ||
            (actor.role !== 'PARENT' && file.ownerUserId === actor.id)),
        )
        .sort((a, b) => b.deletedAt!.getTime() - a.deletedAt!.getTime());
      res.json(trashFiles.map((file) => ({
        id: file.id,
        folderId: file.folderId,
        originalFileName: file.originalFileName,
        mimeType: file.mimeType,
        fileSizeBytes: file.fileSizeBytes,
        ownerUserId: file.ownerUserId,
        createdAt: file.createdAt,
        updatedAt: file.updatedAt,
        deletedAt: file.deletedAt,
      })));
      return;
    }

    const visibleFiles = files.filter((file) => {
      if (file.deletedAt) return false;

      if (file.ownerUserId === actor.id || access.isSuperAdmin) {
        return true;
      }
      if (isStaffFileShare(
        accountRolesById.get(file.uploadedByUserId),
        file.branchId,
        actor,
        access,
      ) && !(
        (file.folderId && hasRestrictedFileAudience(file.folderId, folders, shares)) ||
        shares.some((share) =>
          share.isActive &&
          share.resourceType === 'FILE' &&
          share.resourceId === file.id &&
          ['BATCH', 'COURSE', 'COURSE_BRANCH'].includes(share.targetType),
        )
      )) {
        return true;
      }

      if (
        actor.role === 'BRANCH_ADMIN' &&
        !!actor.branchId &&
        file.branchId === actor.branchId
      ) {
        return true;
      }

      if (file.folderId) {
        const parentFolder = foldersById.get(file.folderId);

        if (!parentFolder || parentFolder.deletedAt) return false;
        if (visibleFolderIds.has(file.folderId)) return true;
      }

      return shares.some((share) => {
        if (
          !share.isActive ||
          share.resourceType !== 'FILE' ||
          share.resourceId !== file.id ||

          !['VIEW', 'DOWNLOAD', 'EDIT', 'MANAGE'].includes(share.permission) ||
          (share.expiresAt && share.expiresAt.getTime() <= now)
        ) {
          return false;
        }

        if (share.targetType === 'USER') {
          return share.targetId === actor.id;
        }

        if (share.targetType === 'ROLE') {
          return share.targetId === actor.role;
        }

        if (share.targetType === 'BRANCH') {
          return access.branchIds.has(share.targetId);
        }

        if (share.targetType === 'BATCH') {
          return access.batchIds.has(share.targetId);
        }
        if (share.targetType === 'COURSE') {
          return access.courseIds.has(share.targetId);
        }
        if (share.targetType === 'COURSE_BRANCH') {
          return access.courseBranchIds.has(share.targetId);
        }

        return false;
      });
    });

    visibleFiles.sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );

    res.json(
      visibleFiles.map((file) => ({
        id: file.id,
        folderId: file.folderId,
        originalFileName: file.originalFileName,
        mimeType: file.mimeType,
        fileSizeBytes: file.fileSizeBytes,
        ownerUserId: file.ownerUserId,
        createdAt: file.createdAt,
        updatedAt: file.updatedAt,
      })),
    );
  } catch (error) {
    console.error('List shared files error:', error);
    res.status(500).json({ error: 'Unable to load files.' });
  }
});
app.get('/api/files/:fileId/download', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);

  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  if (actor.role === 'PARENT') {
    res.status(403).json({
      error: 'Parent accounts do not have file-system access.',
    });
    return;
  }

  try {
    const fileId = req.params.fileId;

    const [file] = await db.select()
      .from(schema.fileObjects)
      .where(eq(schema.fileObjects.id, fileId))
      .limit(1);

    if (!file || file.deletedAt) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const access = await getFileFolderAccessContext(actor);

    let allowed =
      file.ownerUserId === actor.id ||
      access.isSuperAdmin ||
      (
        actor.role === 'BRANCH_ADMIN' &&
        !!actor.branchId &&
        file.branchId === actor.branchId
      );
    const [shares, folders, folderShares] = await Promise.all([
      db.select()
        .from(schema.fileShares)
        .where(eq(schema.fileShares.resourceId, file.id)),
      db.select().from(schema.fileFolders),
      db.select().from(schema.fileShares),
    ]);

    if (!allowed && !(
      (file.folderId && hasRestrictedFileAudience(file.folderId, folders, folderShares)) ||
      shares.some((share) =>
        share.isActive &&
        share.resourceType === 'FILE' &&
        share.resourceId === file.id &&
        ['BATCH', 'COURSE', 'COURSE_BRANCH'].includes(share.targetType),
      )
    )) {
      const uploaderRole = authAccounts.find((account) => account.id === file.uploadedByUserId)?.role;
      allowed = isStaffFileShare(uploaderRole, file.branchId, actor, access);
    }

    if (!allowed && file.folderId) {
      const folder = folders.find((item) => item.id === file.folderId);

      if (folder && canDownloadFileFolder(folder, actor, folderShares, access, folders)) {
        allowed = true;
      }
    }

    if (!allowed) {
      const now = Date.now();

      allowed = shares.some((share) => {
        if (
          !share.isActive ||
          share.resourceType !== 'FILE' ||
          !['DOWNLOAD', 'EDIT', 'MANAGE'].includes(share.permission) ||
          (share.expiresAt && share.expiresAt.getTime() <= now)
        ) {
          return false;
        }

        if (share.targetType === 'USER') {
          return share.targetId === actor.id;
        }

        if (share.targetType === 'ROLE') {
          return share.targetId === actor.role;
        }

        if (share.targetType === 'BRANCH') {
          return access.branchIds.has(share.targetId);
        }

        if (share.targetType === 'BATCH') {
          return access.batchIds.has(share.targetId);
        }
        if (share.targetType === 'COURSE') {
          return access.courseIds.has(share.targetId);
        }
        if (share.targetType === 'COURSE_BRANCH') {
          return access.courseBranchIds.has(share.targetId);
        }

        return false;
      });
    }

    if (!allowed) {
      res.status(403).json({
        error: 'You do not have permission to download this file.',
      });
      return;
    }

    const expiresIn = 300;
    const url = await createStoredFileDownloadUrl(file.storageKey, expiresIn);

    res.json({
      url,
      expiresIn,
      fileName: file.originalFileName,
      mimeType: file.mimeType,
    });
  } catch (error) {
    console.error('Shared file download authorization error:', error);
    res.status(500).json({
      error: 'Unable to prepare the file download.',
    });
  }
});
app.patch('/api/files/:fileId', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }
  if (actor.role === 'PARENT') {
    res.status(403).json({ error: 'Parent accounts do not have file-system access.' });
    return;
  }

  try {
    const [file] = await db.select()
      .from(schema.fileObjects)
      .where(eq(schema.fileObjects.id, req.params.fileId))
      .limit(1);
    if (!file || file.deletedAt) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }

    const canManage = actor.role === 'SUPER_ADMIN' ||
      file.ownerUserId === actor.id ||
      (actor.role === 'BRANCH_ADMIN' && !!actor.branchId && file.branchId === actor.branchId);
    if (!canManage) {
      res.status(403).json({ error: 'You do not have permission to update this file.' });
      return;
    }

    const requestedName = typeof req.body?.name === 'string' ? req.body.name.trim() : undefined;
    const hasFolderUpdate = Object.prototype.hasOwnProperty.call(req.body || {}, 'folderId');
    const requestedFolderId = hasFolderUpdate
      ? (typeof req.body.folderId === 'string' && req.body.folderId.trim() ? req.body.folderId.trim() : null)
      : undefined;

    if (requestedName !== undefined && (!requestedName || requestedName.length > 255)) {
      res.status(400).json({ error: 'File name must contain 1 to 255 characters.' });
      return;
    }

    if (requestedFolderId) {
      const [folder] = await db.select()
        .from(schema.fileFolders)
        .where(eq(schema.fileFolders.id, requestedFolderId))
        .limit(1);
      if (!folder || folder.deletedAt) {
        res.status(404).json({ error: 'Destination folder was not found.' });
        return;
      }
      if (actor.role !== 'SUPER_ADMIN' &&
          folder.ownerUserId !== actor.id &&
          !(actor.role === 'BRANCH_ADMIN' && !!actor.branchId && folder.branchId === actor.branchId)) {
        res.status(403).json({ error: 'You cannot move files into this folder.' });
        return;
      }
    }

    const updatedAt = new Date();
    await db.update(schema.fileObjects)
      .set({
        ...(requestedName !== undefined ? { originalFileName: requestedName } : {}),
        ...(requestedFolderId !== undefined ? { folderId: requestedFolderId } : {}),
        updatedAt,
      })
      .where(eq(schema.fileObjects.id, file.id));

    const [updated] = await db.select()
      .from(schema.fileObjects)
      .where(eq(schema.fileObjects.id, file.id))
      .limit(1);
    res.json({
      id: updated.id,
      folderId: updated.folderId,
      originalFileName: updated.originalFileName,
      mimeType: updated.mimeType,
      fileSizeBytes: updated.fileSizeBytes,
      ownerUserId: updated.ownerUserId,
      createdAt: updated.createdAt,
      updatedAt: updated.updatedAt,
    });
  } catch (error) {
    console.error('Update shared file error:', error);
    res.status(500).json({ error: 'Unable to update this file.' });
  }
});
app.delete('/api/files/:fileId', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }
  if (actor.role === 'STUDENT') {
    res.status(403).json({ error: 'Student accounts cannot delete files.' });
    return;
  }
  try {
    const [file] = await db.select()
      .from(schema.fileObjects)
      .where(eq(schema.fileObjects.id, req.params.fileId))
      .limit(1);
    if (!file || file.deletedAt) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const canManage = actor.role === 'SUPER_ADMIN' ||
      file.ownerUserId === actor.id ||
      (actor.role === 'BRANCH_ADMIN' && !!actor.branchId && file.branchId === actor.branchId);
    if (!canManage) {
      res.status(403).json({ error: 'You do not have permission to delete this file.' });
      return;
    }
    const deletedAt = new Date();
    await db.transaction(async (transaction) => {
      await transaction.update(schema.fileObjects)
        .set({ deletedAt, updatedAt: deletedAt })
        .where(eq(schema.fileObjects.id, file.id));
      await transaction.update(schema.fileShares)
        .set({ isActive: false })
        .where(and(
          eq(schema.fileShares.resourceType, 'FILE'),
          eq(schema.fileShares.resourceId, file.id),
        ));
    });
    res.status(204).end();
  } catch (error) {
    console.error('Delete shared file error:', error);
    res.status(500).json({ error: 'Unable to delete this file.' });
  }
});
app.post('/api/files/:fileId/restore', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }
  try {
    const [file] = await db.select()
      .from(schema.fileObjects)
      .where(eq(schema.fileObjects.id, req.params.fileId))
      .limit(1);
    if (!file || !file.deletedAt) {
      res.status(404).json({ error: 'Deleted file was not found.' });
      return;
    }
    const canManage = actor.role === 'SUPER_ADMIN' ||
      file.ownerUserId === actor.id ||
      (actor.role === 'BRANCH_ADMIN' && !!actor.branchId && file.branchId === actor.branchId);
    if (!canManage) {
      res.status(403).json({ error: 'You do not have permission to restore this file.' });
      return;
    }
    if (file.folderId) {
      const [folder] = await db.select()
        .from(schema.fileFolders)
        .where(eq(schema.fileFolders.id, file.folderId))
        .limit(1);
      if (!folder || folder.deletedAt) {
        res.status(409).json({ error: 'Restore the parent folder before restoring this file.' });
        return;
      }
    }
    const restoredAt = new Date();
    await db.update(schema.fileObjects)
      .set({ deletedAt: null, updatedAt: restoredAt })
      .where(eq(schema.fileObjects.id, file.id));
    res.json({ restored: true });
  } catch (error) {
    console.error('Restore shared file error:', error);
    res.status(500).json({ error: 'Unable to restore this file.' });
  }
});
app.post('/api/files/upload', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);

  if (!actor) {
    req.resume();
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  if (actor.role === 'PARENT') {
    req.resume();
    res.status(403).json({
      error: 'Parent accounts do not have file-system access.',
    });
    return;
  }

  if (!['SUPER_ADMIN', 'INSTITUTE_ADMIN', 'BRANCH_ADMIN', 'TEACHER', 'STUDENT'].includes(actor.role)) {
    req.resume();
    res.status(403).json({
      error: 'Your account cannot upload files.',
    });
    return;
  }

  if (!req.is('application/octet-stream')) {
    req.resume();
    res.status(415).json({
      error: 'Upload the file as application/octet-stream.',
    });
    return;
  }

  const contentLengthHeader = req.header('content-length') || '';
  const declaredSize = Number(contentLengthHeader);

  if (
    !/^\d+$/.test(contentLengthHeader) ||
    !Number.isSafeInteger(declaredSize) ||
    declaredSize <= 0
  ) {
    req.resume();
    res.status(411).json({
      error: 'A valid Content-Length header is required.',
    });
    return;
  }

  if (declaredSize > MAX_MATERIAL_FILE_SIZE) {
    req.resume();
    res.status(413).json({ error: 'Files must be 2 GB or smaller.' });
    return;
  }

  const encodedName = req.header('x-file-name');

  if (!encodedName) {
    req.resume();
    res.status(400).json({ error: 'A file name is required.' });
    return;
  }

  let originalFileName: string;

  try {
    originalFileName = decodeURIComponent(encodedName)
      .replace(/[\\/\u0000-\u001f\u007f]/g, '_')
      .trim();
  } catch {
    req.resume();
    res.status(400).json({ error: 'The file name is invalid.' });
    return;
  }

  originalFileName = path.basename(originalFileName);

  if (
    !originalFileName ||
    originalFileName.length > 255 ||
    originalFileName === '.' ||
    originalFileName === '..'
  ) {
    req.resume();
    res.status(400).json({
      error: 'File name must contain 1 to 255 valid characters.',
    });
    return;
  }

  const folderId = (req.header('x-folder-id') || '').trim();

  try {
    let folder: typeof schema.fileFolders.$inferSelect | undefined;
    let branchId: string | null = null;
    let instituteId: string | null = null;

    if (folderId) {
      const [selectedFolder] = await db.select()
        .from(schema.fileFolders)
        .where(eq(schema.fileFolders.id, folderId))
        .limit(1);

      if (!selectedFolder || selectedFolder.deletedAt) {
        req.resume();
        res.status(404).json({ error: 'The selected folder was not found.' });
        return;
      }

      folder = selectedFolder;

      const isOwner = folder.ownerUserId === actor.id;
      const isSuperAdmin = actor.role === 'SUPER_ADMIN';

      const isBranchAdmin = actor.role === 'BRANCH_ADMIN' &&
        !!actor.branchId &&
        folder.branchId === actor.branchId;

      let hasExplicitWriteShare = false;

      if (!isOwner && !isSuperAdmin && !isBranchAdmin) {
        if (actor.role === 'TEACHER') {
          const access = await getFileFolderAccessContext(actor);
          const shares = await db.select()
            .from(schema.fileShares)
            .where(eq(schema.fileShares.resourceId, folder.id));

          const now = Date.now();

          hasExplicitWriteShare = shares.some((share) => {
            if (
              !share.isActive ||
              share.resourceType !== 'FOLDER' ||
              !['EDIT', 'MANAGE'].includes(share.permission) ||
              (share.expiresAt && share.expiresAt.getTime() <= now)
            ) {
              return false;
            }

            if (share.targetType === 'USER') {
              return share.targetId === actor.id;
            }

            if (share.targetType === 'ROLE') {
              return share.targetId === actor.role;
            }

            if (share.targetType === 'BRANCH') {
              return access.branchIds.has(share.targetId);
            }

            if (share.targetType === 'BATCH') {
              return access.batchIds.has(share.targetId);
            }
            if (share.targetType === 'COURSE') {
              return access.courseIds.has(share.targetId);
            }
            if (share.targetType === 'COURSE_BRANCH') {
              return access.courseBranchIds.has(share.targetId);
            }

            return false;
          });
        }
      }

      const studentPersonalFolder = actor.role === 'STUDENT' &&
        isOwner &&
        !folder.branchId &&
        !folder.parentFolderId;

      const institutePersonalFolder = actor.role === 'INSTITUTE_ADMIN' &&
        isOwner &&
        !folder.branchId;

      const teacherAllowed = actor.role === 'TEACHER' &&
        (isOwner || hasExplicitWriteShare);

      const allowed =
        isOwner ||
        isSuperAdmin ||
        isBranchAdmin ||
        teacherAllowed ||
        studentPersonalFolder ||
        institutePersonalFolder;

      if (!allowed) {
        req.resume();
        res.status(403).json({
          error: 'You do not have upload permission for this folder.',
        });
        return;
      }

      branchId = folder.branchId;
      instituteId = folder.instituteId;
    } else if (
      !['SUPER_ADMIN', 'INSTITUTE_ADMIN', 'BRANCH_ADMIN', 'TEACHER', 'STUDENT']
        .includes(actor.role)
    ) {
      req.resume();
      res.status(403).json({ error: 'Your account cannot upload files.' });
      return;
    }

    const rawMimeType = req.header('x-file-mime-type') ||
      req.header('content-type') || 'application/octet-stream';
    const mimeType = rawMimeType.split(';')[0].trim().toLowerCase();

    if (!mimeType || mimeType.length > 200) {
      req.resume();
      res.status(400).json({ error: 'The file content type is invalid.' });
      return;
    }

    const extension = path.extname(originalFileName).toLowerCase();
    const safeExtension = /^\.[a-z0-9]{1,15}$/.test(extension)
      ? extension
      : '';

    const storageKey = `files/${randomUUID()}${safeExtension}`;
    const fileId = randomUUID();

    let uploadedBytes = 0;
    let storageAttempted = false;

    const sizeGuard = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        uploadedBytes += chunk.length;

        if (uploadedBytes > MAX_MATERIAL_FILE_SIZE) {
          callback(new Error('FILE_TOO_LARGE'));
          return;
        }

        if (uploadedBytes > declaredSize) {
          callback(new Error('CONTENT_LENGTH_EXCEEDED'));
          return;
        }

        callback(null, chunk);
      },
    });

    const abortUpload = (error: Error) => {
      if (!sizeGuard.destroyed) {
        sizeGuard.destroy(error);
      }
    };

    req.once('aborted', () => {
      abortUpload(new Error('UPLOAD_ABORTED'));
    });

    req.once('error', abortUpload);

    try {
      storageAttempted = true;
      req.pipe(sizeGuard);

      await uploadStoredFile({
        key: storageKey,
        body: sizeGuard,
        contentType: mimeType,
        contentLength: declaredSize,
      });

      if (!req.complete || uploadedBytes !== declaredSize) {
        throw new Error('CONTENT_LENGTH_MISMATCH');
      }

      await db.transaction(async (transaction) => {
        await transaction.insert(schema.fileObjects).values({
          id: fileId,
          folderId: folder?.id || null,
          instituteId,
          branchId,
          ownerUserId: actor.id,
          uploadedByUserId: actor.id,
          originalFileName,
          storageKey,
          mimeType,
          fileSizeBytes: uploadedBytes,
          checksum: null,
        });

        if (['SUPER_ADMIN', 'INSTITUTE_ADMIN', 'BRANCH_ADMIN', 'TEACHER'].includes(actor.role)) {
          const shareTargets = await getDefaultFileShareTargets(branchId, folder?.id);
          if (shareTargets.length > 0) {
            const createdAt = new Date();
            await transaction.insert(schema.fileShares).values(shareTargets.map((target) => ({
              id: randomUUID(),
              resourceType: 'FILE',
              resourceId: fileId,
              targetType: target.targetType,
              targetId: target.targetId,
              permission: 'DOWNLOAD',
              createdByUserId: actor.id,
              createdAt,
              isActive: true,
            })));

            if (folder && ['SUPER_ADMIN', 'INSTITUTE_ADMIN', 'BRANCH_ADMIN', 'TEACHER']
              .includes(folder.ownerRole)) {
              const allShares = await transaction.select()
                .from(schema.fileShares)
                .where(and(
                  eq(schema.fileShares.resourceType, 'FOLDER'),
                  eq(schema.fileShares.resourceId, folder.id),
                ));
              const newFolderShares = shareTargets.filter((target) =>
                !allShares.some((share) =>
                  share.isActive &&
                  share.targetType === target.targetType &&
                  share.targetId === target.targetId,
                ),
              );
              if (newFolderShares.length > 0) {
                await transaction.insert(schema.fileShares).values(newFolderShares.map((target) => ({
                  id: randomUUID(),
                  resourceType: 'FOLDER',
                  resourceId: folder.id,
                  targetType: target.targetType,
                  targetId: target.targetId,
                  permission: 'DOWNLOAD',
                  createdByUserId: actor.id,
                  createdAt,
                  isActive: true,
                })));
              }
            }
          }
        }
      });

      res.status(201).json({
        id: fileId,
        folderId: folder?.id || null,
        originalFileName,
        mimeType,
        fileSizeBytes: uploadedBytes,
        createdAt: new Date().toISOString(),
      });
    } catch (error) {
      if (storageAttempted) {
        try {
          await deleteStoredFile(storageKey);
        } catch (cleanupError) {
          console.error('Failed to clean up incomplete Tigris upload:', cleanupError);
        }
      }

      console.error('Shared file upload failed:', error);

      if (!res.headersSent && !res.destroyed) {
        const message = error instanceof Error ? error.message : '';

        if (message === 'FILE_TOO_LARGE') {
          res.status(413).json({ error: 'Files must be 2 GB or smaller.' });
        } else if (message === 'CONTENT_LENGTH_EXCEEDED' ||
                   message === 'CONTENT_LENGTH_MISMATCH') {
          res.status(400).json({
            error: 'Uploaded file size does not match Content-Length.',
          });
        } else if (message === 'UPLOAD_ABORTED') {
          res.status(400).json({ error: 'The upload was interrupted.' });
        } else {
          res.status(500).json({
            error: 'Unable to save the uploaded file.',
          });
        }
      }
    }
  } catch (error) {
    console.error('Shared file upload permission check failed:', error);

    if (!res.headersSent && !res.destroyed) {
      res.status(500).json({
        error: 'Unable to validate file upload permissions.',
      });
    }
  }
});
app.post('/api/files/folders', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  try {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const requestedBranchId = typeof req.body?.branchId === 'string'
      ? req.body.branchId.trim()
      : '';
    const parentFolderId = typeof req.body?.parentFolderId === 'string'
      ? req.body.parentFolderId.trim()
      : '';
    const requestedBatchId = typeof req.body?.batchId === 'string'
      ? req.body.batchId.trim()
      : '';
    const requestedCourseId = typeof req.body?.courseId === 'string'
      ? req.body.courseId.trim()
      : '';

    if (!name || name.length > 120) {
      res.status(400).json({ error: 'Folder name must contain 1 to 120 characters.' });
      return;
    }

    if (actor.role === 'PARENT') {
      res.status(403).json({ error: 'Parent accounts cannot create shared folders.' });
      return;
    }

    if (!['SUPER_ADMIN', 'INSTITUTE_ADMIN', 'BRANCH_ADMIN', 'TEACHER', 'STUDENT'].includes(actor.role)) {
      res.status(403).json({
        error: 'Your account cannot create folders.',
      });
      return;
    }

    let branchId: string | null = null;
    let instituteId: string | null = null;

    if (actor.role === 'BRANCH_ADMIN') {
      if (!actor.branchId) {
        res.status(403).json({ error: 'Your account has no assigned branch.' });
        return;
      }
      if (requestedBranchId && requestedBranchId !== actor.branchId) {
        res.status(403).json({ error: 'You cannot create folders in another branch.' });
        return;
      }
      branchId = actor.branchId;
    } else if (actor.role === 'TEACHER') {
      const profile = actor.profiles.find((item) => item.role === 'TEACHER');
      const assignedBranchIds = profile?.role === 'TEACHER' &&
        profile.profile.userId === actor.id
        ? new Set(profile.profile.assignedBranchIds || [])
        : new Set<string>();

      if (requestedBranchId && !assignedBranchIds.has(requestedBranchId)) {
        res.status(403).json({ error: 'You are not assigned to this branch.' });
        return;
      }
      branchId = requestedBranchId || null;
    } else if (actor.role === 'STUDENT' && requestedBranchId) {
      res.status(403).json({ error: 'Students can create personal folders only.' });
      return;
    } else if (actor.role === 'INSTITUTE_ADMIN' && requestedBranchId) {
      res.status(403).json({
        error: 'Institute-wide folder access requires a verified institute assignment.',
      });
      return;
    }

    if (requestedBatchId && requestedCourseId) {
      res.status(400).json({ error: 'Choose either a batch or a curriculum folder.' });
      return;
    }

    let batchShareId: string | null = null;
    let courseShareTarget: { targetType: 'COURSE' | 'COURSE_BRANCH'; targetId: string } | null = null;

    if (requestedBatchId) {
      if (!['SUPER_ADMIN', 'BRANCH_ADMIN', 'TEACHER'].includes(actor.role)) {
        res.status(403).json({
          error: 'Your account cannot create batch folders.',
        });
        return;
      }

      if (parentFolderId) {
        res.status(400).json({
          error: 'A batch root folder must be created without a parent folder.',
        });
        return;
      }

      const [selectedBatch] = await db.select()
        .from(schema.batches)
        .where(eq(schema.batches.id, requestedBatchId))
        .limit(1);

      if (!selectedBatch) {
        res.status(404).json({ error: 'The selected batch was not found.' });
        return;
      }

      if (actor.role === 'BRANCH_ADMIN' &&
          selectedBatch.branchId !== actor.branchId) {
        res.status(403).json({
          error: 'You cannot create a folder for a batch outside your branch.',
        });
        return;
      }

      if (actor.role === 'TEACHER') {
        const authorizedBatchIds = await getAuthorizedBatchIds(actor);

        if (!authorizedBatchIds.has(selectedBatch.id)) {
          res.status(403).json({
            error: 'You are not assigned to the selected batch.',
          });
          return;
        }
      }

      if (requestedBranchId &&
          requestedBranchId !== selectedBatch.branchId) {
        res.status(400).json({
          error: 'The selected batch does not belong to the requested branch.',
        });
        return;
      }

      if (branchId && branchId !== selectedBatch.branchId) {
        res.status(400).json({
          error: 'The selected batch belongs to a different branch.',
        });
        return;
      }

      branchId = selectedBatch.branchId;
      batchShareId = selectedBatch.id;
    }

    if (requestedCourseId) {
      if (!['SUPER_ADMIN', 'BRANCH_ADMIN', 'TEACHER'].includes(actor.role)) {
        res.status(403).json({ error: 'Your account cannot create curriculum folders.' });
        return;
      }

      if (parentFolderId) {
        res.status(400).json({
          error: 'A curriculum folder must be created without a parent folder.',
        });
        return;
      }

      const [selectedCourse] = await db.select()
        .from(schema.courses)
        .where(eq(schema.courses.id, requestedCourseId))
        .limit(1);
      if (!selectedCourse || !selectedCourse.isActive) {
        res.status(404).json({ error: 'The selected curriculum was not found or is inactive.' });
        return;
      }

      const courseBatches = await db.select()
        .from(schema.batches)
        .where(eq(schema.batches.courseId, selectedCourse.id));
      if (courseBatches.length === 0) {
        res.status(409).json({ error: 'This curriculum has no enrolled classes yet.' });
        return;
      }

      if (actor.role === 'BRANCH_ADMIN' &&
          !courseBatches.some((batch) => batch.branchId === actor.branchId)) {
        res.status(403).json({ error: 'This curriculum has no classes in your branch.' });
        return;
      }

      if (actor.role === 'TEACHER') {
        const authorizedBatchIds = await getAuthorizedBatchIds(actor);
        if (!courseBatches.some((batch) => authorizedBatchIds.has(batch.id))) {
          res.status(403).json({ error: 'You are not assigned to a class in this curriculum.' });
          return;
        }
      }

      if (actor.role === 'BRANCH_ADMIN' && actor.branchId) {
        courseShareTarget = {
          targetType: 'COURSE_BRANCH',
          targetId: `${selectedCourse.id}:${actor.branchId}`,
        };
        branchId = actor.branchId;
      } else {
        courseShareTarget = {
          targetType: 'COURSE',
          targetId: selectedCourse.id,
        };
        branchId = null;
      }
    }

    if (branchId) {
      const [branch] = await db.select()
        .from(schema.branches)
        .where(eq(schema.branches.id, branchId))
        .limit(1);

      if (!branch) {
        res.status(403).json({ error: 'The selected branch does not exist.' });
        return;
      }
      instituteId = branch.instituteId;
    }

    if (parentFolderId) {
      const [parent] = await db.select()
        .from(schema.fileFolders)
        .where(eq(schema.fileFolders.id, parentFolderId))
        .limit(1);

      if (!parent || parent.deletedAt) {
        res.status(404).json({ error: 'Parent folder was not found.' });
        return;
      }

      const isOwner = parent.ownerUserId === actor.id;
      const isSuperAdmin = actor.role === 'SUPER_ADMIN';
      const isBranchAdmin = actor.role === 'BRANCH_ADMIN' &&
        !!actor.branchId && parent.branchId === actor.branchId;

      if (!isOwner && !isSuperAdmin && !isBranchAdmin) {
        res.status(403).json({
          error: 'You can create a subfolder only inside a folder you own or manage.',
        });
        return;
      }

      if (branchId && parent.branchId !== branchId) {
        res.status(400).json({ error: 'The parent folder belongs to a different branch.' });
        return;
      }

      if (!branchId) {
        branchId = parent.branchId;
        instituteId = parent.instituteId;
      }
    }

    // Each batch can have only one active root folder.
    if (batchShareId) {
      const existingBatchShares = await db.select()
        .from(schema.fileShares)
        .where(eq(schema.fileShares.targetId, batchShareId));

      const existingFolderIds = new Set(
        existingBatchShares
          .filter((share) =>
            share.isActive &&
            share.resourceType === 'FOLDER' &&
            share.targetType === 'BATCH' &&
            (!share.expiresAt || share.expiresAt.getTime() > Date.now()),
          )
          .map((share) => share.resourceId),
      );

      const existingBatchRoot = await db.select()
        .from(schema.fileFolders);

      const duplicate = existingBatchRoot.some((folder) =>
        existingFolderIds.has(folder.id) &&
        !folder.deletedAt &&
        !folder.parentFolderId,
      );

      if (duplicate) {
        res.status(409).json({
          error: 'This batch already has an active root folder.',
        });
        return;
      }
    }

    if (courseShareTarget) {
      const existingCourseShares = await db.select()
        .from(schema.fileShares)
        .where(eq(schema.fileShares.targetId, courseShareTarget.targetId));
      const existingFolderIds = new Set(
        existingCourseShares
          .filter((share) =>
            share.isActive &&
            share.resourceType === 'FOLDER' &&
            share.targetType === courseShareTarget?.targetType &&
            (!share.expiresAt || share.expiresAt.getTime() > Date.now()),
          )
          .map((share) => share.resourceId),
      );
      const existingFolders = await db.select().from(schema.fileFolders);
      if (existingFolders.some((folder) =>
        existingFolderIds.has(folder.id) &&
        !folder.deletedAt &&
        !folder.parentFolderId,
      )) {
        res.status(409).json({
          error: 'This curriculum already has an active root folder.',
        });
        return;
      }
    }

    const folderId = randomUUID();

    await db.insert(schema.fileFolders).values({
      id: folderId,
      name,
      parentFolderId: parentFolderId || null,
      instituteId,
      branchId,
      ownerUserId: actor.id,
      ownerRole: actor.role,
      createdByUserId: actor.id,
    });

    if (['SUPER_ADMIN', 'INSTITUTE_ADMIN', 'BRANCH_ADMIN', 'TEACHER'].includes(actor.role)) {
      const shareTargets = await getDefaultFileShareTargets(
        branchId,
        parentFolderId || undefined,
        batchShareId || undefined,
        courseShareTarget || undefined,
      );
      if (shareTargets.length > 0) {
        await db.insert(schema.fileShares).values(shareTargets.map((target) => ({
          id: randomUUID(),
          resourceType: 'FOLDER',
          resourceId: folderId,
          targetType: target.targetType,
          targetId: target.targetId,
          permission: ['COURSE', 'COURSE_BRANCH'].includes(target.targetType)
            ? 'EDIT'
            : 'DOWNLOAD',
          createdByUserId: actor.id,
          isActive: true,
        })));
      }
    }

    const [createdFolder] = await db.select()
      .from(schema.fileFolders)
      .where(eq(schema.fileFolders.id, folderId))
      .limit(1);

    res.status(201).json(createdFolder);
  } catch (error) {
    console.error('Create shared file folder error:', error);
    res.status(500).json({ error: 'Unable to create folder.' });
  }
});

app.delete('/api/files/folders/:folderId', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }
  if (actor.role === 'STUDENT') {
    res.status(403).json({ error: 'Student accounts cannot delete folders.' });
    return;
  }

  try {
    const folders = await db.select().from(schema.fileFolders);
    const targetFolder = folders.find((folder) => folder.id === req.params.folderId);

    if (!targetFolder || targetFolder.deletedAt) {
      res.status(404).json({ error: 'Folder was not found.' });
      return;
    }

    const canDelete = actor.role === 'SUPER_ADMIN' ||
      (actor.role !== 'PARENT' && targetFolder.ownerUserId === actor.id);

    if (!canDelete) {
      res.status(403).json({ error: 'You do not have permission to delete this folder.' });
      return;
    }

    const childrenByParent = new Map<string, string[]>();
    for (const folder of folders) {
      if (!folder.parentFolderId) continue;
      const children = childrenByParent.get(folder.parentFolderId) || [];
      children.push(folder.id);
      childrenByParent.set(folder.parentFolderId, children);
    }

    const folderIds = new Set([targetFolder.id]);
    const pendingFolderIds = [targetFolder.id];
    while (pendingFolderIds.length > 0) {
      const parentId = pendingFolderIds.pop();
      if (!parentId) continue;
      for (const childId of childrenByParent.get(parentId) || []) {
        if (folderIds.has(childId)) continue;
        folderIds.add(childId);
        pendingFolderIds.push(childId);
      }
    }

    const folderIdList = [...folderIds];
    const files = await db.select({ id: schema.fileObjects.id })
      .from(schema.fileObjects)
      .where(inArray(schema.fileObjects.folderId, folderIdList));
    const fileIds = files.map((file) => file.id);
    const deletedAt = new Date();

    await db.transaction(async (transaction) => {
      await transaction.update(schema.fileFolders)
        .set({ deletedAt, updatedAt: deletedAt })
        .where(inArray(schema.fileFolders.id, folderIdList));
      await transaction.update(schema.fileObjects)
        .set({ deletedAt, updatedAt: deletedAt })
        .where(inArray(schema.fileObjects.folderId, folderIdList));
      await transaction.update(schema.fileShares)
        .set({ isActive: false })
        .where(and(
          eq(schema.fileShares.resourceType, 'FOLDER'),
          inArray(schema.fileShares.resourceId, folderIdList),
        ));
      if (fileIds.length > 0) {
        await transaction.update(schema.fileShares)
          .set({ isActive: false })
          .where(and(
            eq(schema.fileShares.resourceType, 'FILE'),
            inArray(schema.fileShares.resourceId, fileIds),
          ));
      }
    });

    res.status(204).end();
  } catch (error) {
    console.error('Delete shared file folder error:', error);
    res.status(500).json({ error: 'Unable to delete folder.' });
  }
});
app.patch('/api/files/folders/:folderId', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }
  try {
    const [folder] = await db.select()
      .from(schema.fileFolders)
      .where(eq(schema.fileFolders.id, req.params.folderId))
      .limit(1);
    if (!folder || folder.deletedAt) {
      res.status(404).json({ error: 'Folder was not found.' });
      return;
    }
    const canManage = actor.role === 'SUPER_ADMIN' ||
      folder.ownerUserId === actor.id ||
      (actor.role === 'BRANCH_ADMIN' && !!actor.branchId && folder.branchId === actor.branchId);
    if (!canManage) {
      res.status(403).json({ error: 'You do not have permission to update this folder.' });
      return;
    }
    const requestedName = typeof req.body?.name === 'string' ? req.body.name.trim() : undefined;
    const hasParentUpdate = Object.prototype.hasOwnProperty.call(req.body || {}, 'parentFolderId');
    const requestedParentId = hasParentUpdate
      ? (typeof req.body.parentFolderId === 'string' && req.body.parentFolderId.trim()
          ? req.body.parentFolderId.trim()
          : null)
      : undefined;
    if (requestedName !== undefined && (!requestedName || requestedName.length > 120)) {
      res.status(400).json({ error: 'Folder name must contain 1 to 120 characters.' });
      return;
    }
    if (requestedParentId) {
      if (requestedParentId === folder.id) {
        res.status(400).json({ error: 'A folder cannot be moved inside itself.' });
        return;
      }
      const allFolders = await db.select().from(schema.fileFolders);
      const parent = allFolders.find((item) => item.id === requestedParentId);
      if (!parent || parent.deletedAt) {
        res.status(404).json({ error: 'Destination folder was not found.' });
        return;
      }
      let cursor = parent.parentFolderId;
      const seen = new Set([folder.id, parent.id]);
      while (cursor) {
        if (seen.has(cursor)) {
          res.status(400).json({ error: 'A folder cannot be moved inside one of its descendants.' });
          return;
        }
        seen.add(cursor);
        const ancestor = allFolders.find((item) => item.id === cursor);
        cursor = ancestor?.parentFolderId || null;
      }
      if (actor.role !== 'SUPER_ADMIN' &&
          parent.ownerUserId !== actor.id &&
          !(actor.role === 'BRANCH_ADMIN' && !!actor.branchId && parent.branchId === actor.branchId)) {
        res.status(403).json({ error: 'You cannot move folders into this destination.' });
        return;
      }
    }
    const updatedAt = new Date();
    await db.update(schema.fileFolders)
      .set({
        ...(requestedName !== undefined ? { name: requestedName } : {}),
        ...(requestedParentId !== undefined ? { parentFolderId: requestedParentId } : {}),
        updatedAt,
      })
      .where(eq(schema.fileFolders.id, folder.id));
    const [updated] = await db.select()
      .from(schema.fileFolders)
      .where(eq(schema.fileFolders.id, folder.id))
      .limit(1);
    res.json(updated);
  } catch (error) {
    console.error('Update shared folder error:', error);
    res.status(500).json({ error: 'Unable to update this folder.' });
  }
});
app.post('/api/files/folders/:folderId/restore', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }
  try {
    const folders = await db.select().from(schema.fileFolders);
    const target = folders.find((folder) => folder.id === req.params.folderId);
    if (!target || !target.deletedAt) {
      res.status(404).json({ error: 'Deleted folder was not found.' });
      return;
    }
    const canManage = actor.role === 'SUPER_ADMIN' ||
      target.ownerUserId === actor.id ||
      (actor.role === 'BRANCH_ADMIN' && !!actor.branchId && target.branchId === actor.branchId);
    if (!canManage) {
      res.status(403).json({ error: 'You do not have permission to restore this folder.' });
      return;
    }
    if (target.parentFolderId) {
      const parent = folders.find((folder) => folder.id === target.parentFolderId);
      if (!parent || parent.deletedAt) {
        res.status(409).json({ error: 'Restore the parent folder before restoring this folder.' });
        return;
      }
    }
    const folderIds = new Set([target.id]);
    const pending = [target.id];
    while (pending.length > 0) {
      const parentId = pending.pop();
      for (const folder of folders) {
        if (folder.parentFolderId === parentId && folder.deletedAt && !folderIds.has(folder.id)) {
          folderIds.add(folder.id);
          pending.push(folder.id);
        }
      }
    }
    const folderIdList = [...folderIds];
    const restoredAt = new Date();
    await db.transaction(async (transaction) => {
      await transaction.update(schema.fileFolders)
        .set({ deletedAt: null, updatedAt: restoredAt })
        .where(inArray(schema.fileFolders.id, folderIdList));
      await transaction.update(schema.fileObjects)
        .set({ deletedAt: null, updatedAt: restoredAt })
        .where(inArray(schema.fileObjects.folderId, folderIdList));
    });
    res.json({ restored: true });
  } catch (error) {
    console.error('Restore shared folder error:', error);
    res.status(500).json({ error: 'Unable to restore this folder.' });
  }
});

app.get('/api/auth/status', (_req: Request, res: Response) => {
  res.json({ superAdminConfigured: authAccounts.some((account) => account.role === 'SUPER_ADMIN') });
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  const loginId = typeof req.body.loginId === 'string' ? normalizeLoginId(req.body.loginId) : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const requestedRole = typeof req.body.role === 'string' ? req.body.role : '';
  const acceptedRoles: UserRole[] = requestedRole === 'ADMIN'
    ? ['INSTITUTE_ADMIN', 'BRANCH_ADMIN']
    : ['SUPER_ADMIN', 'TEACHER', 'STUDENT', 'PARENT'].includes(requestedRole)
      ? [requestedRole as UserRole]
      : [];
  if (!loginId || !password || password.length > 128 || acceptedRoles.length === 0) {
    res.status(400).json({ error: 'Choose an account type and enter your login ID and password.' });
    return;
  }

  const clientKey = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const attempts = loginAttempts.get(clientKey);
  if (attempts && attempts.resetAt > now && attempts.count >= 10) {
    res.status(429).json({ error: 'Too many sign-in attempts. Wait 15 minutes and try again.' });
    return;
  }
  if (!attempts || attempts.resetAt <= now) {
    loginAttempts.set(clientKey, { count: 1, resetAt: now + 15 * 60 * 1000 });
  } else {
    attempts.count += 1;
  }

  try {
    const account = authAccounts.find((item) => item.loginId === loginId && acceptedRoles.includes(item.role));
    const candidateHash = await derivePasswordHash(password, account?.passwordSalt || 'highstudy-invalid-login');
    const candidate = Buffer.from(candidateHash, 'hex');
    const expected = account ? Buffer.from(account.passwordHash, 'hex') : Buffer.alloc(0);
    if (!account || candidate.length !== expected.length || !timingSafeEqual(candidate, expected)) {
      res.status(401).json({ error: 'Invalid login ID or password.' });
      return;
    }

    // Archived students must not be allowed to sign in.
    if (account.role === 'STUDENT') {
      const studentProfile = account.profiles.find(
        (profile): profile is Extract<AuthProfile, { role: 'STUDENT' }> =>
          profile.role === 'STUDENT',
      );

      if (studentProfile) {
        const studentRecord = (await db
          .select()
          .from(schema.students)
          .where(eq(schema.students.id, studentProfile.profile.id))
          .limit(1))[0];

        if (studentRecord?.deletedAt) {
          res.status(403).json({
            error: 'Your student account is archived. Please contact your administrator.',
            code: 'STUDENT_ARCHIVED',
          });
          return;
        }
      }
    }

    if (account.role === 'STUDENT') {
      const studentProfile = account.profiles.find(
        (profile): profile is Extract<AuthProfile, { role: 'STUDENT' }> => profile.role === 'STUDENT',
      );
      if (studentProfile) {
        const [studentRecord] = await db
          .select({ deletedAt: schema.students.deletedAt })
          .from(schema.students)
          .where(eq(schema.students.id, studentProfile.profile.id))
          .limit(1);

        if (studentRecord?.deletedAt) {
          res.status(403).json({
            code: 'STUDENT_ARCHIVED',
            error: 'This student account has been archived. Contact your administrator.',
          });
          return;
        }
      }
    }
    loginAttempts.delete(clientKey);
    await db.delete(schema.authSessions)
      .where(lte(schema.authSessions.expiresAt, new Date(now)));
    const sessionId = randomBytes(32).toString('hex');
    const expiresAt = new Date(now + AUTH_SESSION_TTL_MS);
    await db.insert(schema.authSessions).values({
      id: sessionId,
      accountId: account.id,
      expiresAt,
    });
    setAuthCookie(res, sessionId);
    res.json(toAuthenticatedAccount(account));
  } catch (error) {
    console.error('Sign-in failed:', error);
    res.status(500).json({ error: 'Could not sign in. Please try again.' });
  }
});

app.get('/api/auth/session', (req: Request, res: Response) => {
  const account = getSessionAccount(req);
  if (!account) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }
  res.json(toAuthenticatedAccount(account));
});

app.post('/api/auth/logout', async (req: Request, res: Response) => {
  try {
    const sessionId = getSessionId(req);
    if (sessionId) {
      await db.delete(schema.authSessions)
        .where(eq(schema.authSessions.id, sessionId));
    }
    res.setHeader('Set-Cookie', `${AUTH_SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    res.json({ success: true });
  } catch (error) {
    console.error('Sign-out failed:', error);
    res.status(500).json({ error: 'Could not sign out. Please try again.' });
  }
});


app.post('/api/auth/verify-email', async (req: Request, res: Response) => {
  const account = findAuthAccount(req.body?.loginId, req.body?.role);
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!account || !ALLOWED_ACCOUNT_ROLES.has(account.role) || !/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Enter a valid login ID, account type, and 6-digit verification code.' });
    return;
  }
  if (account.emailVerifiedAt) {
    res.json({ success: true, message: 'Email address is already verified.' });
    return;
  }
  try {
    const result = await verifyOtpCode(account, 'EMAIL_VERIFICATION', code);
    if (result !== 'VALID') {
      const messages = {
        INVALID: 'The verification code is incorrect.',
        EXPIRED: 'The verification code has expired. Request a new code.',
        LOCKED: 'Too many incorrect attempts. Request a new code.',
      };
      res.status(400).json({ error: messages[result], code: result });
      return;
    }
    const updatedAccounts = authAccounts.map((item) => item.id === account.id
      ? { ...item, emailVerifiedAt: new Date().toISOString() }
      : item);
    await saveAuthAccounts(updatedAccounts);
    res.json({ success: true, message: 'Email address verified. You can now sign in.' });
  } catch (error) {
    console.error('Email verification failed:', error);
    res.status(500).json({ error: 'Could not verify the email address. Please try again.' });
  }
});

app.post('/api/auth/resend-verification', async (req: Request, res: Response) => {
  const account = findAuthAccount(req.body?.loginId, req.body?.role);
  if (!account || !ALLOWED_ACCOUNT_ROLES.has(account.role)) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  if (account.emailVerifiedAt) {
    res.json({ success: true, message: 'Email address is already verified.' });
    return;
  }
  try {
    const sent = await issueOtpEmail(account, 'EMAIL_VERIFICATION');
    if (!sent) {
      res.status(429).json({ error: 'A code was sent recently or email delivery failed. Wait 60 seconds before trying again.' });
      return;
    }
    res.json({ success: true, message: 'A verification code has been sent to your registered email address.' });
  } catch (error) {
    console.error('Could not issue verification code:', error);
    res.status(503).json({ error: 'Verification email is temporarily unavailable. Your account remains unverified; try again later.' });
  }
});

app.post('/api/auth/forgot-password', async (req: Request, res: Response) => {
  const account = findAuthAccount(req.body?.loginId, req.body?.role);
  // Keep the response generic to avoid disclosing which login IDs exist.
  if (account) {
    try {
      const sent = await issueOtpEmail(account, 'PASSWORD_RESET');
      if (!sent) {
        res.status(429).json({ error: 'A reset code was recently requested or email delivery failed. Wait 60 seconds and try again.' });
        return;
      }
    } catch (error) {
      console.error('Could not issue password reset code:', error);
      res.status(503).json({ error: 'Password reset email is temporarily unavailable. Try again later.' });
      return;
    }
  }
  res.json({ success: true, message: 'If the account details are valid, a password reset code will be sent to its registered email address.' });
});

app.post('/api/auth/reset-password', async (req: Request, res: Response) => {
  const account = findAuthAccount(req.body?.loginId, req.body?.role);
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  if (!account || !/^\d{6}$/.test(code) || newPassword.length < 8 || newPassword.length > 128) {
    res.status(400).json({ error: 'Enter valid account details, a 6-digit code, and a new password of 8-128 characters.' });
    return;
  }
  try {
    const result = await verifyOtpCode(account, 'PASSWORD_RESET', code);
    if (result !== 'VALID') {
      const messages = {
        INVALID: 'The reset code is incorrect.',
        EXPIRED: 'The reset code has expired. Request a new code.',
        LOCKED: 'Too many incorrect attempts. Request a new code.',
      };
      res.status(400).json({ error: messages[result], code: result });
      return;
    }
    const passwordSalt = randomBytes(16).toString('hex');
    const passwordHash = await derivePasswordHash(newPassword, passwordSalt);
    const updatedAccounts = authAccounts.map((item) => item.id === account.id
      ? { ...item, passwordSalt, passwordHash, emailVerifiedAt: item.emailVerifiedAt || new Date().toISOString() }
      : item);
    await saveAuthAccounts(updatedAccounts);
    await revokeAuthSessionsForAccounts([account.id]);
    res.json({ success: true, message: 'Password reset successfully. Sign in with your new password.' });
  } catch (error) {
    console.error('Password reset failed:', error);
    res.status(500).json({ error: 'Could not reset the password. Please try again.' });
  }
});

app.post('/api/admin/accounts', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to create accounts.' });
    return;
  }
  if (!ADMIN_ROLES.has(actor.role)) {
    res.status(403).json({ error: 'Only administrators can create accounts.' });
    return;
  }

  const payloads: unknown[] = Array.isArray(req.body) ? req.body : [req.body];
  if (payloads.length === 0 || !payloads.every(isCreateAccountPayload)) {
    res.status(400).json({ error: 'Account details are invalid. Passwords must contain at least 8 characters.' });
    return;
  }
  const incoming = payloads as CreateAccountPayload[];
  const loginIds = incoming.map((payload) => normalizeLoginId(payload.loginId));
  if (new Set(loginIds).size !== loginIds.length) {
    res.status(409).json({ error: 'Login IDs must be unique.' });
    return;
  }
  if (loginIds.some((loginId) => authAccounts.some((account) => account.loginId === loginId))) {
    res.status(409).json({ error: 'A login ID is already in use.' });
    return;
  }
  const accountIds = incoming.map((payload) => payload.id);
  if (new Set(accountIds).size !== accountIds.length ||
    accountIds.some((id) => authAccounts.some((account) => account.id === id))) {
    res.status(409).json({ error: 'Account IDs must be unique.' });
    return;
  }

  try {
    const created = await Promise.all(incoming.map((payload, index) => createStoredAccount({
      id: payload.id,
      loginId: loginIds[index],
      role: payload.role,
      branchId: payload.branchId,
      branchName: payload.branchName,
      name: payload.name.trim(),
      email: payload.email.trim(),
      phone: payload.phone.trim(),
      createdAt: new Date().toISOString(),
      emailVerifiedAt: null,
      profiles: payload.profiles,
    }, payload.password)));
    const previousAccounts = authAccounts;
    const updatedAccounts = [...authAccounts, ...created];
    await saveAuthAccounts(updatedAccounts);
    try {
      await db.transaction(async (transaction) => {
        await transaction.insert(schema.users).values(created.map((account) => ({
          id: account.id,
          email: account.email,
          name: account.name,
          phone: account.phone || null,
          role: account.role,
          branchId: account.branchId || null,
          branchName: account.branchName || null,
          isActive: true,
          createdAt: new Date(account.createdAt),
        }))).onConflictDoNothing();

        for (const profile of incoming.flatMap((payload) => payload.profiles)) {
          if (profile.role === 'STUDENT') {
            const student = profile.profile;
            await transaction.insert(schema.students).values({
              id: student.id,
              userId: student.userId,
              classLevel: student.classLevel || '',
              enrollmentNumber: student.enrollmentNumber,
              fullName: student.fullName,
              email: student.email,
              phone: student.phone,
              avatarUrl: student.avatarUrl || null,
              branchId: student.branchId,
              branchName: student.branchName,
              courseId: student.courseId,
              courseName: student.courseName,
              feeBreakdown: student.feeBreakdown || [],
              batchId: student.batchId,
              batchName: student.batchName,
              rollNumber: student.rollNumber,
              dateOfBirth: student.dateOfBirth || null,
              gender: student.gender || 'OTHER',
              parentName: student.parentName || null,
              parentPhone: student.parentPhone || null,
              parentEmail: student.parentEmail || null,
              parentUserId: student.parentUserId || null,
              parentRelation: student.parentRelation || null,
              feeStatementSharedAt: student.feeStatementSharedAt || null,
              admissionDate: student.admissionDate,
              attendanceRate: student.attendanceRate,
              studyStreakDays: student.studyStreakDays,
              overallScorePercent: student.overallScorePercent,
              totalFee: student.totalFee,
              paidFee: student.paidFee,
              pendingFee: student.pendingFee,
              status: student.status,
            }).onConflictDoUpdate({
              target: schema.students.id,
              set: {
                userId: student.userId,
                classLevel: student.classLevel || '',
                fullName: student.fullName,
                email: student.email,
                phone: student.phone,
                avatarUrl: student.avatarUrl || null,
                branchId: student.branchId,
                branchName: student.branchName,
                courseId: student.courseId,
                courseName: student.courseName,
                feeBreakdown: student.feeBreakdown || [],
                batchId: student.batchId,
                batchName: student.batchName,
                rollNumber: student.rollNumber,
                parentName: student.parentName || null,
                parentPhone: student.parentPhone || null,
                parentEmail: student.parentEmail || null,
                parentUserId: student.parentUserId || null,
                parentRelation: student.parentRelation || null,
                totalFee: student.totalFee,
                paidFee: student.paidFee,
                pendingFee: student.pendingFee,
                status: student.status,
              },
            });
          } else if (profile.role === 'TEACHER') {
            const teacher = profile.profile;
            const assignedBranchIds = teacher.assignedBranchIds || [];
            await transaction.insert(schema.teachers).values({
              id: teacher.id,
              userId: teacher.userId,
              fullName: teacher.fullName,
              email: teacher.email,
              phone: teacher.phone,
              avatarUrl: teacher.avatarUrl || null,
              employeeCode: teacher.employeeCode || `EMP-${teacher.id}`,
              designation: 'Teacher',
              department: 'Academics',
              specialization: teacher.specialization || '',
              qualifications: teacher.qualification || '',
              experienceYears: teacher.experienceYears || 0,
              branchName: assignedBranchIds.join(', '),
              assignedBranchIds,
              assignedSubjectIds: teacher.assignedSubjectIds || [],
              assignedSubjects: teacher.assignedSubjects || [],
              assignedBatches: teacher.assignedBatches || [],
              rating: teacher.rating || 5,
              joiningDate: teacher.joiningDate,
              status: 'ACTIVE',
            }).onConflictDoUpdate({
              target: schema.teachers.id,
              set: {
                userId: teacher.userId,
                fullName: teacher.fullName,
                email: teacher.email,
                phone: teacher.phone,
                avatarUrl: teacher.avatarUrl || null,
                specialization: teacher.specialization || '',
                qualifications: teacher.qualification || '',
                experienceYears: teacher.experienceYears || 0,
                assignedBranchIds,
                assignedSubjectIds: teacher.assignedSubjectIds || [],
                assignedSubjects: teacher.assignedSubjects || [],
                assignedBatches: teacher.assignedBatches || [],
              },
            });
          } else {
            const parent = profile.profile;
            await transaction.insert(schema.parents).values({
              id: parent.id,
              userId: parent.userId,
              fullName: parent.fullName,
              email: parent.email,
              phone: parent.phone,
              occupation: parent.occupation || null,
              address: parent.address || null,
              linkedStudents: parent.linkedStudents || [],
            }).onConflictDoUpdate({
              target: schema.parents.id,
              set: {
                userId: parent.userId,
                fullName: parent.fullName,
                email: parent.email,
                phone: parent.phone,
                occupation: parent.occupation || null,
                address: parent.address || null,
                linkedStudents: parent.linkedStudents || [],
              },
            });
          }
        }
      });
    } catch (databaseError) {
      await saveAuthAccounts(previousAccounts);
      throw databaseError;
    }
    const deliveryResults = await Promise.all(created.map(async (account) => {
      try {
        return await issueOtpEmail(account, 'EMAIL_VERIFICATION');
      } catch (emailError) {
        console.error(`Verification email could not be queued for account ${account.id}:`, emailError);
        return false;
      }
    }));
    res.status(201).json(created.map((account, index) => ({
      ...toAuthenticatedAccount(account),
      verificationEmailSent: deliveryResults[index],
    })));
  } catch (error) {
    console.error('Account creation failed:', error);
    res.status(500).json({ error: 'Could not create the requested accounts.' });
  }
});

app.post('/api/admin/data/import', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to import browser data.' });
    return;
  }
  if (actor.role !== 'SUPER_ADMIN') {
    res.status(403).json({ error: 'Only the Super Admin can import browser data.' });
    return;
  }

  const data = req.body?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    res.status(400).json({ error: 'A browser data snapshot is required.' });
    return;
  }

  const asRecords = (key: string): Array<Record<string, unknown>> => {
    const value = (data as Record<string, unknown>)[key];
    return Array.isArray(value)
      ? value.filter((item): item is Record<string, unknown> =>
          typeof item === 'object' && item !== null && !Array.isArray(item))
      : [];
  };
  const text = (record: Record<string, unknown>, key: string, fallback = '') =>
    typeof record[key] === 'string' ? (record[key] as string).trim() : fallback;
  const number = (record: Record<string, unknown>, key: string, fallback = 0) => {
    const value = record[key];
    return typeof value === 'number' && Number.isFinite(value)
      ? value
      : typeof value === 'string' && Number.isFinite(Number(value))
        ? Number(value)
        : fallback;
  };
  const bool = (record: Record<string, unknown>, key: string, fallback = true) =>
    typeof record[key] === 'boolean' ? record[key] as boolean : fallback;
  const array = (record: Record<string, unknown>, key: string) =>
    Array.isArray(record[key]) ? record[key] as unknown[] : [];
  const importedCounts: Record<string, number> = {};

  try {
    await db.transaction(async (transaction) => {
      const branches = asRecords('branches')
        .filter((record) => text(record, 'id') && text(record, 'name') && text(record, 'code'));
      if (branches.length) {
        importedCounts.branches = (await transaction.insert(schema.branches).values(
          branches.map((record) => ({
            id: text(record, 'id'),
            instituteId: 'inst-001',
            name: text(record, 'name'),
            code: text(record, 'code').toUpperCase(),
            city: text(record, 'city', 'Unknown'),
            address: text(record, 'address'),
            phone: text(record, 'phone'),
            email: text(record, 'email'),
            branchAdminName: text(record, 'branchAdminName') || null,
            activeRevenue: number(record, 'activeRevenue'),
            isActive: bool(record, 'isActive'),
            createdAt: new Date(text(record, 'createdAt') || Date.now()),
          })),
        ).onConflictDoNothing().returning({ id: schema.branches.id })).length;
      }

      const courses = asRecords('courses')
        .filter((record) => text(record, 'id') && text(record, 'name') && text(record, 'code'));
      if (courses.length) {
        importedCounts.courses = (await transaction.insert(schema.courses).values(
          courses.map((record) => ({
            id: text(record, 'id'),
            name: text(record, 'name'),
            code: text(record, 'code').toUpperCase(),
            category: text(record, 'category', 'Foundation'),
            classLevel: text(record, 'classLevel'),
            targetExam: text(record, 'targetExam', 'General'),
            durationMonths: Math.max(1, Math.round(number(record, 'durationMonths', 12))),
            totalFee: number(record, 'totalFee'),
            additionalFees: array(record, 'additionalFees')
              .filter((fee): fee is { label: string; amount: number } =>
                typeof fee === 'object' && fee !== null &&
                'label' in fee && typeof fee.label === 'string' &&
                'amount' in fee && typeof fee.amount === 'number' &&
                Number.isFinite(fee.amount)),
            description: text(record, 'description'),
            isActive: bool(record, 'isActive'),
            createdAt: new Date(text(record, 'createdAt') || Date.now()),
          })),
        ).onConflictDoNothing().returning({ id: schema.courses.id })).length;
      }

      const subjects = asRecords('subjects')
        .filter((record) => text(record, 'id') && text(record, 'name') && text(record, 'courseId'));
      if (subjects.length) {
        importedCounts.subjects = (await transaction.insert(schema.subjects).values(
          subjects.map((record) => ({
            id: text(record, 'id'),
            name: text(record, 'name'),
            code: text(record, 'code', text(record, 'name').slice(0, 4)).toUpperCase(),
            courseId: text(record, 'courseId'),
            colorCode: text(record, 'colorCode'),
            iconName: text(record, 'iconName', text(record, 'icon')),
            description: text(record, 'description'),
            totalChapters: Math.max(0, Math.round(number(record, 'totalChapters'))),
          })),
        ).onConflictDoNothing().returning({ id: schema.subjects.id })).length;
      }

      const chapters = asRecords('chapters')
        .filter((record) => text(record, 'id') && text(record, 'subjectId'));
      if (chapters.length) {
        importedCounts.chapters = (await transaction.insert(schema.chapters).values(
          chapters.map((record) => ({
            id: text(record, 'id'),
            subjectId: text(record, 'subjectId'),
            name: text(record, 'title', text(record, 'name', 'Chapter')),
            chapterNumber: Math.max(1, Math.round(number(record, 'chapterNumber', 1))),
            totalLectures: Math.max(0, Math.round(number(record, 'totalLectures'))),
            description: text(record, 'description'),
            estimatedHours: Math.max(0, Math.round(number(record, 'estimatedHours'))),
            totalNotes: Math.max(0, Math.round(number(record, 'totalNotes'))),
            isCompleted: bool(record, 'isCompleted', false),
          })),
        ).onConflictDoNothing().returning({ id: schema.chapters.id })).length;
      }

      const batches = asRecords('batches')
        .filter((record) => text(record, 'id') && text(record, 'name') && text(record, 'code'));
      if (batches.length) {
        importedCounts.batches = (await transaction.insert(schema.batches).values(
          batches.map((record) => ({
            id: text(record, 'id'),
            name: text(record, 'name'),
            code: text(record, 'code').toUpperCase(),
            branchId: text(record, 'branchId', 'branch-01'),
            branchName: text(record, 'branchName', 'Main Campus'),
            courseId: text(record, 'courseId', 'course-01'),
            courseName: text(record, 'courseName', 'Course'),
            classLevel: text(record, 'classLevel'),
            academicYear: text(record, 'academicYear'),
            startDate: text(record, 'startDate'),
            endDate: text(record, 'endDate'),
            teacherIds: array(record, 'teacherIds')
              .filter((id): id is string => typeof id === 'string'),
            roomNumber: text(record, 'roomNumber'),
            timing: text(record, 'timing'),
            maxCapacity: Math.max(1, Math.round(number(record, 'maxCapacity', 60))),
            status: text(record, 'status', 'ONGOING'),
            createdAt: new Date(text(record, 'createdAt') || Date.now()),
          })),
        ).onConflictDoNothing().returning({ id: schema.batches.id })).length;
      }

      const timetable = asRecords('timetable')
        .filter((record) => text(record, 'id') && text(record, 'batchId'));
      if (timetable.length) {
        importedCounts.timetable = (await transaction.insert(schema.timetableSlots).values(
          timetable.map((record) => ({
            id: text(record, 'id'),
            batchId: text(record, 'batchId'),
            batchName: text(record, 'batchName'),
            dayOfWeek: text(record, 'dayOfWeek', 'Monday'),
            startTime: text(record, 'startTime'),
            endTime: text(record, 'endTime'),
            subjectName: text(record, 'subjectName'),
            subjectId: text(record, 'subjectId'),
            teacherId: text(record, 'teacherId'),
            teacherName: text(record, 'teacherName', 'Imported'),
            room: text(record, 'liveClassUrl', text(record, 'room')),
            isLiveClass: bool(record, 'isLiveClass', false),
            liveClassUrl: text(record, 'liveClassUrl') || null,
          })),
        ).onConflictDoNothing().returning({ id: schema.timetableSlots.id })).length;
      }

      const students = asRecords('students')
        .filter((record) => text(record, 'id') && text(record, 'enrollmentNumber') && text(record, 'fullName'));
      if (students.length) {
        importedCounts.students = (await transaction.insert(schema.students).values(
          students.map((record) => ({
            id: text(record, 'id'),
            userId: text(record, 'userId', text(record, 'id')),
            classLevel: text(record, 'classLevel'),
            enrollmentNumber: text(record, 'enrollmentNumber'),
            fullName: text(record, 'fullName'),
            email: text(record, 'email'),
            phone: text(record, 'phone'),
            avatarUrl: text(record, 'avatarUrl') || null,
            branchId: text(record, 'branchId', 'branch-01'),
            branchName: text(record, 'branchName', 'Main Campus'),
            courseId: text(record, 'courseId', 'course-01'),
            courseName: text(record, 'courseName', 'Course'),
            feeBreakdown: array(record, 'feeBreakdown')
              .filter((fee): fee is { label: string; amount: number } =>
                typeof fee === 'object' && fee !== null &&
                'label' in fee && typeof fee.label === 'string' &&
                'amount' in fee && typeof fee.amount === 'number' &&
                Number.isFinite(fee.amount)),
            batchId: text(record, 'batchId', 'batch-01'),
            batchName: text(record, 'batchName', 'Batch'),
            rollNumber: text(record, 'rollNumber', '01'),
            dateOfBirth: text(record, 'dateOfBirth') || null,
            gender: text(record, 'gender', 'OTHER'),
            parentName: text(record, 'parentName') || null,
            parentPhone: text(record, 'parentPhone') || null,
            parentEmail: text(record, 'parentEmail') || null,
            parentUserId: text(record, 'parentUserId') || null,
            parentRelation: text(record, 'parentRelation') || null,
            feeStatementSharedAt: text(record, 'feeStatementSharedAt') || null,
            admissionDate: text(record, 'admissionDate', new Date().toISOString().slice(0, 10)),
            attendanceRate: number(record, 'attendanceRate', 100),
            studyStreakDays: Math.max(0, Math.round(number(record, 'studyStreakDays'))),
            overallScorePercent: number(record, 'overallScorePercent'),
            totalFee: number(record, 'totalFee'),
            paidFee: number(record, 'paidFee'),
            pendingFee: number(record, 'pendingFee'),
            status: text(record, 'status', 'ACTIVE'),
          })),
        ).onConflictDoNothing().returning({ id: schema.students.id })).length;
      }

      const teachers = asRecords('teachers')
        .filter((record) => text(record, 'id') && text(record, 'fullName') && text(record, 'email'));
      if (teachers.length) {
        importedCounts.teachers = (await transaction.insert(schema.teachers).values(
          teachers.map((record) => ({
            id: text(record, 'id'),
            userId: text(record, 'userId', text(record, 'id')),
            fullName: text(record, 'fullName'),
            email: text(record, 'email'),
            phone: text(record, 'phone'),
            avatarUrl: text(record, 'avatarUrl') || null,
            employeeCode: text(record, 'employeeCode', `IMP-${text(record, 'id').slice(-12)}`),
            designation: text(record, 'designation', 'Teacher'),
            department: text(record, 'department', 'General'),
            specialization: text(record, 'specialization', 'General'),
            qualifications: text(record, 'qualification', text(record, 'qualifications')),
            experienceYears: Math.max(0, Math.round(number(record, 'experienceYears'))),
            branchName: text(record, 'branchName', 'Main Campus'),
            assignedBranchIds: array(record, 'assignedBranchIds')
              .filter((id): id is string => typeof id === 'string'),
            assignedSubjectIds: array(record, 'assignedSubjectIds')
              .filter((id): id is string => typeof id === 'string'),
            assignedSubjects: array(record, 'assignedSubjects')
              .filter((subject): subject is string => typeof subject === 'string'),
            assignedBatches: array(record, 'assignedBatches')
              .filter((batch): batch is {
                batchId: string; batchName: string; branchName: string; subjectName: string;
              } => typeof batch === 'object' && batch !== null &&
                'batchId' in batch && typeof batch.batchId === 'string' &&
                'batchName' in batch && typeof batch.batchName === 'string' &&
                'branchName' in batch && typeof batch.branchName === 'string' &&
                'subjectName' in batch && typeof batch.subjectName === 'string'),
            rating: number(record, 'rating', 5),
            joiningDate: text(record, 'joiningDate', new Date().toISOString().slice(0, 10)),
            status: text(record, 'status', 'ACTIVE'),
          })),
        ).onConflictDoNothing().returning({ id: schema.teachers.id })).length;
      }

      const parents = asRecords('parents')
        .filter((record) => text(record, 'id') && text(record, 'userId') && text(record, 'fullName'));
      if (parents.length) {
        importedCounts.parents = (await transaction.insert(schema.parents).values(
          parents.map((record) => ({
            id: text(record, 'id'),
            userId: text(record, 'userId'),
            fullName: text(record, 'fullName'),
            email: text(record, 'email'),
            phone: text(record, 'phone'),
            occupation: text(record, 'occupation') || null,
            address: text(record, 'address') || null,
            linkedStudents: array(record, 'linkedStudents')
              .filter((linked): linked is {
                studentId: string; enrollmentNumber: string; studentName: string;
                batchName: string; branchName: string; attendancePercent: number; pendingFee: number;
              } => typeof linked === 'object' && linked !== null &&
                'studentId' in linked && typeof linked.studentId === 'string' &&
                'enrollmentNumber' in linked && typeof linked.enrollmentNumber === 'string' &&
                'studentName' in linked && typeof linked.studentName === 'string' &&
                'batchName' in linked && typeof linked.batchName === 'string' &&
                'branchName' in linked && typeof linked.branchName === 'string' &&
                'attendancePercent' in linked && typeof linked.attendancePercent === 'number' &&
                'pendingFee' in linked && typeof linked.pendingFee === 'number'),
          })),
        ).onConflictDoNothing().returning({ id: schema.parents.id })).length;
      }

      const attendance = asRecords('attendance')
        .filter((record) => text(record, 'id') && text(record, 'studentId'));
      if (attendance.length) {
        importedCounts.attendance = (await transaction.insert(schema.attendanceRecords).values(
          attendance.map((record) => ({
            id: text(record, 'id'),
            studentId: text(record, 'studentId'),
            studentName: text(record, 'studentName', 'Student'),
            enrollmentNumber: text(record, 'enrollmentNumber'),
            rollNumber: text(record, 'rollNumber', text(record, 'enrollmentNumber')),
            batchId: text(record, 'batchId'),
            batchName: text(record, 'batchName'),
            date: text(record, 'date', new Date().toISOString().slice(0, 10)),
            status: text(record, 'status', 'PRESENT'),
            markedByTeacherId: text(record, 'markedByTeacherId'),
            markedByTeacherName: text(record, 'markedByTeacherName', 'Imported'),
            remarks: text(record, 'remarks') || null,
          })),
        ).onConflictDoNothing().returning({ id: schema.attendanceRecords.id })).length;
      }

      const assignments = asRecords('assignments')
        .filter((record) => text(record, 'id') && text(record, 'title') && text(record, 'batchId'));
      if (assignments.length) {
        importedCounts.assignments = (await transaction.insert(schema.assignments).values(
          assignments.map((record) => ({
            id: text(record, 'id'),
            title: text(record, 'title'),
            description: text(record, 'description'),
            subjectId: text(record, 'subjectId'),
            subjectName: text(record, 'subjectName'),
            batchId: text(record, 'batchId'),
            batchName: text(record, 'batchName'),
            assignedByTeacherName: text(record, 'assignedByTeacherName', 'Imported'),
            dueDate: text(record, 'dueDate', new Date().toISOString().slice(0, 10)),
            maxMarks: Math.max(1, Math.round(number(record, 'maxMarks', 100))),
            attachmentUrl: text(record, 'attachmentUrl') || null,
            createdAt: new Date(text(record, 'createdAt') || Date.now()),
          })),
        ).onConflictDoNothing().returning({ id: schema.assignments.id })).length;
      }

      const submissions = asRecords('submissions')
        .filter((record) => text(record, 'id') && text(record, 'assignmentId') && text(record, 'studentId'));
      if (submissions.length) {
        importedCounts.submissions = (await transaction.insert(schema.assignmentSubmissions).values(
          submissions.map((record) => ({
            id: text(record, 'id'),
            assignmentId: text(record, 'assignmentId'),
            studentId: text(record, 'studentId'),
            studentName: text(record, 'studentName', 'Student'),
            submittedAt: text(record, 'submittedAt', new Date().toISOString()),
            attachmentUrl: text(record, 'attachmentUrl'),
            remarks: text(record, 'remarks') || null,
            status: text(record, 'status', 'PENDING'),
            obtainedMarks: record.obtainedMarks == null
              ? null
              : number(record, 'obtainedMarks'),
            teacherFeedback: text(record, 'teacherFeedback') || null,
            evaluatedAt: text(record, 'evaluatedAt') || null,
          })),
        ).onConflictDoNothing().returning({ id: schema.assignmentSubmissions.id })).length;
      }

      const exams = asRecords('exams')
        .filter((record) => text(record, 'id') && text(record, 'title'));
      if (exams.length) {
        importedCounts.exams = (await transaction.insert(schema.examinations).values(
          exams.map((record) => ({
            id: text(record, 'id'),
            title: text(record, 'title'),
            classLevel: text(record, 'classLevel'),
            courseId: text(record, 'courseId'),
            courseName: text(record, 'courseName', 'Course'),
            batchIds: array(record, 'batchIds').filter((id): id is string => typeof id === 'string'),
            batchNames: array(record, 'batchNames').filter((name): name is string => typeof name === 'string'),
            totalQuestions: Math.max(0, Math.round(number(record, 'totalQuestions'))),
            totalMarks: number(record, 'totalMarks'),
            passingMarks: number(record, 'passingMarks'),
            durationMinutes: Math.max(1, Math.round(number(record, 'durationMinutes', 45))),
            startsAt: text(record, 'startsAt', new Date().toISOString()),
            endsAt: text(record, 'endsAt', new Date().toISOString()),
            status: text(record, 'status', 'LIVE'),
            type: text(record, 'type', 'MOCK_TEST'),
          })),
        ).onConflictDoNothing().returning({ id: schema.examinations.id })).length;
        const questions = exams.flatMap((record) => array(record, 'questions')
          .filter((question): question is Record<string, unknown> =>
            typeof question === 'object' && question !== null && !Array.isArray(question))
          .filter((question) => text(question, 'id') && text(question, 'questionText'))
          .map((question) => ({
            id: text(question, 'id'),
            examId: text(record, 'id'),
            subjectId: text(question, 'subjectId'),
            subjectName: text(question, 'subjectName', 'General'),
            chapterId: text(question, 'chapterId') || null,
            chapterName: text(question, 'chapterName') || null,
            questionText: text(question, 'questionText'),
            optionsJson: array(question, 'options'),
            explanation: text(question, 'explanation'),
            difficulty: text(question, 'difficulty', 'MEDIUM'),
            marks: number(question, 'marks', 1),
            negativeMarks: number(question, 'negativeMarks', 0),
          })));
        if (questions.length) {
          importedCounts.examQuestions = (await transaction.insert(schema.examQuestions).values(
            questions,
          ).onConflictDoNothing().returning({ id: schema.examQuestions.id })).length;
        }
      }

      const attempts = asRecords('examAttempts')
        .filter((record) => text(record, 'id') && text(record, 'examId') && text(record, 'studentId'));
      if (attempts.length) {
        importedCounts.examAttempts = (await transaction.insert(schema.examAttempts).values(
          attempts.map((record) => ({
            id: text(record, 'id'),
            examId: text(record, 'examId'),
            examTitle: text(record, 'examTitle', 'Exam'),
            studentId: text(record, 'studentId'),
            studentName: text(record, 'studentName', 'Student'),
            startedAt: text(record, 'startedAt', new Date().toISOString()),
            submittedAt: text(record, 'submittedAt', new Date().toISOString()),
            score: number(record, 'score'),
            totalMarks: number(record, 'totalMarks'),
            percentage: number(record, 'percentage'),
            rank: Math.max(1, Math.round(number(record, 'rank', 1))),
            accuracy: number(record, 'accuracy'),
            correctAnswersCount: Math.max(0, Math.round(number(record, 'correctAnswersCount'))),
            incorrectAnswersCount: Math.max(0, Math.round(number(record, 'incorrectAnswersCount'))),
            unattemptedCount: Math.max(0, Math.round(number(record, 'unattemptedCount'))),
            answersJson: record.answers ?? [],
          })),
        ).onConflictDoNothing().returning({ id: schema.examAttempts.id })).length;
      }

      const feePayments = asRecords('feePayments')
        .filter((record) => text(record, 'id') && text(record, 'receiptNumber') && text(record, 'studentId'));
      if (feePayments.length) {
        importedCounts.feePayments = (await transaction.insert(schema.feePayments).values(
          feePayments.map((record) => ({
            id: text(record, 'id'),
            receiptNumber: text(record, 'receiptNumber'),
            studentId: text(record, 'studentId'),
            studentName: text(record, 'studentName', 'Student'),
            enrollmentNumber: text(record, 'enrollmentNumber'),
            batchName: text(record, 'batchName'),
            amount: number(record, 'amount'),
            feeBreakdown: array(record, 'feeBreakdown')
              .filter((fee): fee is { label: string; amount: number } =>
                typeof fee === 'object' && fee !== null &&
                'label' in fee && typeof fee.label === 'string' &&
                'amount' in fee && typeof fee.amount === 'number' &&
                Number.isFinite(fee.amount)),
            paymentMethod: text(record, 'paymentMethod', 'CASH'),
            transactionReference: text(record, 'transactionReference', text(record, 'id')),
            paymentDate: text(record, 'paymentDate', new Date().toISOString().slice(0, 10)),
            feeType: text(record, 'feeType', 'FULL_PAYMENT'),
            status: text(record, 'status', 'SUCCESS'),
            invoicePdfUrl: text(record, 'invoicePdfUrl') || null,
          })),
        ).onConflictDoNothing().returning({ id: schema.feePayments.id })).length;
      }

      const announcements = asRecords('announcements')
        .filter((record) => text(record, 'id') && text(record, 'title'));
      if (announcements.length) {
        importedCounts.announcements = (await transaction.insert(schema.announcements).values(
          announcements.map((record) => ({
            id: text(record, 'id'),
            title: text(record, 'title'),
            content: text(record, 'content'),
            priority: text(record, 'priority', 'NORMAL'),
            targetRoles: array(record, 'targetRoles').filter((role): role is string => typeof role === 'string'),
            branchId: text(record, 'branchId') || null,
            branchName: text(record, 'branchName') || null,
            senderName: text(record, 'senderName', 'Administration'),
            senderRole: text(record, 'senderRole', 'SUPER_ADMIN'),
            publishedAt: text(record, 'publishedAt', new Date().toISOString()),
          })),
        ).onConflictDoNothing().returning({ id: schema.announcements.id })).length;
      }

      const activityLogs = asRecords('activityLogs')
        .filter((record) => text(record, 'id') && text(record, 'action'));
      if (activityLogs.length) {
        importedCounts.activityLogs = (await transaction.insert(schema.activityLogs).values(
          activityLogs.map((record) => ({
            id: text(record, 'id'),
            userId: text(record, 'userId'),
            actorName: text(record, 'userName', 'Imported'),
            actorRole: text(record, 'userRole', 'SUPER_ADMIN'),
            action: text(record, 'action'),
            details: text(record, 'details'),
            ipAddress: text(record, 'ipAddress') || null,
            timestamp: text(record, 'timestamp', new Date().toISOString()),
          })),
        ).onConflictDoNothing().returning({ id: schema.activityLogs.id })).length;
      }

      const users = asRecords('users')
        .filter((record) => text(record, 'id') && text(record, 'email') && text(record, 'name'));
      if (users.length) {
        importedCounts.users = (await transaction.insert(schema.users).values(
          users.map((record) => ({
            id: text(record, 'id'),
            email: text(record, 'email').toLowerCase(),
            name: text(record, 'name'),
            phone: text(record, 'phone') || null,
            role: text(record, 'role', 'STUDENT'),
            branchId: text(record, 'branchId') || null,
            branchName: text(record, 'branchName') || null,
            avatarUrl: text(record, 'avatarUrl') || null,
            isActive: bool(record, 'isActive'),
            createdAt: new Date(text(record, 'createdAt') || Date.now()),
          })),
        ).onConflictDoNothing().returning({ id: schema.users.id })).length;
      }
    });

    const materials = asRecords('materials').filter(
      (material): material is Record<string, unknown> & StudyMaterial =>
        isStudyMaterialRecord(material),
    );
    if (materials.length) {
      await updateSharedMaterials((current) => {
        const existingIds = new Set(current.map((material) => material.id));
        return [
          ...current,
          ...materials.filter((material) => !existingIds.has(material.id)),
        ];
      });
      importedCounts.materials = materials.length;
    }

    res.json({ success: true, importedCounts });
  } catch (error) {
    console.error('Browser data import failed:', error);
    res.status(500).json({ error: 'Could not import browser data into the shared database.' });
  }
});

app.post('/api/support/requests', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to contact support.' });
    return;
  }
  if (!SUPPORT_ROLES.has(actor.role)) {
    res.status(403).json({ error: 'Support requests are available to students, parents, and teachers.' });
    return;
  }

  const { category, priority: requestPriority, subject, message, reference } = req.body as {
    category?: unknown;
    priority?: unknown;
    subject?: unknown;
    message?: unknown;
    reference?: unknown;
  };
  const allowedCategories = new Set(['ACCOUNT', 'COURSE', 'PAYMENT', 'TECHNICAL', 'OTHER']);
  const allowedPriorities = new Set(['NORMAL', 'HIGH', 'URGENT']);
  const priority = requestPriority ?? 'NORMAL';
  if (
    typeof category !== 'string' || !allowedCategories.has(category) ||
    typeof priority !== 'string' || !allowedPriorities.has(priority) ||
    typeof subject !== 'string' || subject.trim().length < 3 || subject.trim().length > 120 ||
    subject.includes('\n') || subject.includes('\r') ||
    typeof message !== 'string' || message.trim().length < 10 || message.trim().length > 5000 ||
    (reference !== undefined && (
      typeof reference !== 'string' || reference.trim().length > 150
    ))
  ) {
    res.status(400).json({ error: 'Choose a category and priority, and enter a valid subject and message.' });
    return;
  }

  const requestId = `LS-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
  try {
    await sendEmail({
      to: SUPPORT_REQUEST_EMAIL,
      subject: `[Learning Space ${priority} ${category}] ${subject.trim()}`,
      text: [
        `A support request was submitted from Learning Space. Reference: ${requestId}`,
        `Name: ${actor.name}`,
        `Role: ${actor.role}`,
        `Account ID: ${actor.id}`,
        `Email: ${actor.email}`,
        `Category: ${category}`,
        `Priority: ${priority}`,
        `Subject: ${subject.trim()}`,
        ...(typeof reference === 'string' && reference.trim()
          ? [`Related reference: ${reference.trim()}`]
          : []),
        '',
        message.trim(),
      ].join('\n'),
    });
    res.status(202).json({
      success: true,
      requestId,
      message: 'Your support request was sent.',
    });
  } catch (error) {
    console.error('Support request email failed:', error);
    res.status(503).json({
      error: `Support email is temporarily unavailable. Please email ${SUPPORT_REQUEST_EMAIL}.`,
    });
  }
});

// Archive a student (soft delete). Preserve login profile and academic/fee history.
app.delete('/api/admin/students/:studentId', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);

  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to archive students.' });
    return;
  }

  if (!ADMIN_ROLES.has(actor.role)) {
    res.status(403).json({ error: 'Only administrators can archive students.' });
    return;
  }

  const { studentId } = req.params;
  if (!studentId?.trim()) {
    res.status(400).json({ error: 'A student ID is required.' });
    return;
  }

  try {
    const [studentRecord] = await db
      .select()
      .from(schema.students)
      .where(eq(schema.students.id, studentId))
      .limit(1);
    if (!studentRecord) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    const studentProfile = authAccounts
      .flatMap((account) => account.profiles)
      .find((profile): profile is Extract<AuthProfile, { role: 'STUDENT' }> =>
        profile.role === 'STUDENT' && profile.profile.id === studentId,
      );
    if (actor.role === 'BRANCH_ADMIN' &&
      (!actor.branchId || studentRecord.branchId !== actor.branchId ||
        (studentProfile && studentProfile.profile.branchId !== actor.branchId))) {
      res.status(404).json({ error: 'Student not found in your branch.' });
      return;
    }

    const studentAccountIds = authAccounts
      .filter((account) => account.profiles.some((profile) =>
        profile.role === 'STUDENT' && profile.profile.id === studentId,
      ))
      .map((account) => account.id);
    const updatedAccounts = authAccounts.map((account) => ({
      ...account,
      profiles: account.profiles.flatMap((profile): AuthProfile[] => {
        if (profile.role === 'PARENT') {
          return [{
            ...profile,
            profile: {
              ...profile.profile,
              linkedStudents: profile.profile.linkedStudents.filter((student) => student.studentId !== studentId),
            },
          }];
        }
        return [profile];
      }),
    }));

    const deletedAt = new Date();
    await db.transaction(async (transaction) => {
      await transaction
        .update(schema.students)
        .set({ deletedAt, status: 'DELETED' })
        .where(eq(schema.students.id, studentId));
      await transaction
        .update(schema.users)
        .set({ isActive: false })
        .where(eq(schema.users.id, studentRecord.userId));
      const parentRecords = await transaction.select().from(schema.parents);
      for (const parent of parentRecords) {
        const linkedStudents = parent.linkedStudents.filter((student) => student.studentId !== studentId);
        if (linkedStudents.length !== parent.linkedStudents.length) {
          await transaction.update(schema.parents)
            .set({ linkedStudents })
            .where(eq(schema.parents.id, parent.id));
        }
      }
    });
    await revokeAuthSessionsForAccounts(studentAccountIds);
    await writeAuthAccounts(updatedAccounts);
    authAccounts = updatedAccounts;
    res.json({ success: true });
  } catch (error) {
    console.error('Student deletion failed:', error);
    res.status(500).json({ error: 'Could not delete the student account.' });
  }
});

app.get('/api/admin/deleted-students', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to view deleted students.' });
    return;
  }
  if (!ADMIN_ROLES.has(actor.role)) {
    res.status(403).json({ error: 'Only administrators can view deleted students.' });
    return;
  }
  if (actor.role === 'BRANCH_ADMIN' && !actor.branchId) {
    res.status(403).json({ error: 'Your administrator account has no assigned branch.' });
    return;
  }

  try {
    const deletedCondition = or(
      isNotNull(schema.students.deletedAt),
      eq(schema.students.status, 'DELETED'),
    );
    const records = await db
      .select()
      .from(schema.students)
      .where(
        actor.role === 'BRANCH_ADMIN'
          ? and(deletedCondition, eq(schema.students.branchId, actor.branchId!))
          : deletedCondition,
      )
      .orderBy(desc(schema.students.deletedAt));
    res.json(records);
  } catch (error) {
    console.error('Deleted student roster fetch failed:', error);
    res.status(500).json({ error: 'Could not load deleted students.' });
  }
});

app.patch('/api/admin/students/:studentId/restore', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to restore students.' });
    return;
  }
  if (!ADMIN_ROLES.has(actor.role)) {
    res.status(403).json({ error: 'Only administrators can restore students.' });
    return;
  }
  if (actor.role === 'BRANCH_ADMIN' && !actor.branchId) {
    res.status(403).json({ error: 'Your administrator account has no assigned branch.' });
    return;
  }

  try {
    const [student] = await db
      .select()
      .from(schema.students)
      .where(eq(schema.students.id, req.params.studentId))
      .limit(1);
    if (!student || (actor.role === 'BRANCH_ADMIN' && student.branchId !== actor.branchId)) {
      res.status(404).json({ error: 'Deleted student not found.' });
      return;
    }

    await db.transaction(async (transaction) => {
      await transaction
        .update(schema.students)
        .set({ deletedAt: null, status: 'ACTIVE' })
        .where(eq(schema.students.id, student.id));
      await transaction
        .update(schema.users)
        .set({ isActive: true })
        .where(eq(schema.users.id, student.userId));
    });
    res.json({ success: true });
  } catch (error) {
    console.error('Student restore failed:', error);
    res.status(500).json({ error: 'Could not restore the student.' });
  }
});


app.delete('/api/admin/teachers/:teacherId', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to delete teachers.' });
    return;
  }
  if (!ADMIN_ROLES.has(actor.role)) {
    res.status(403).json({ error: 'Only administrators can delete teachers.' });
    return;
  }

  const { teacherId } = req.params;
  if (!teacherId.trim()) {
    res.status(400).json({ error: 'A teacher ID is required.' });
    return;
  }
  let accountStoreUpdated = false;
  try {
    const [teacherRecord] = await db
      .select()
      .from(schema.teachers)
      .where(eq(schema.teachers.id, teacherId))
      .limit(1);
    if (!teacherRecord) {
      res.status(404).json({ error: 'Teacher not found.' });
      return;
    }
    const teacherProfile = authAccounts
      .flatMap((account) => account.profiles)
      .find((profile): profile is Extract<AuthProfile, { role: 'TEACHER' }> =>
        profile.role === 'TEACHER' && profile.profile.id === teacherId,
      );
    if (actor.role === 'BRANCH_ADMIN' &&
      (!teacherProfile || !actor.branchId || !teacherProfile.profile.assignedBranchIds.includes(actor.branchId))) {
      res.status(404).json({ error: 'Teacher not found in your branch.' });
      return;
    }

    const deletedAccountIds = authAccounts
      .filter((account) => account.role === 'TEACHER' && account.profiles.some((profile) =>
        profile.role === 'TEACHER' && profile.profile.id === teacherId,
      ))
      .map((account) => account.id);
    const updatedAccounts = authAccounts.filter((account) => !deletedAccountIds.includes(account.id));
    await writeAuthAccounts(updatedAccounts);
    accountStoreUpdated = true;
    const deletedTeacher = await db.transaction(async (transaction) => {
      const [deleted] = await transaction
        .delete(schema.teachers)
        .where(eq(schema.teachers.id, teacherId))
        .returning({ userId: schema.teachers.userId });
      if (deleted) {
        await transaction
          .delete(schema.users)
          .where(eq(schema.users.id, deleted.userId));
        const batches = await transaction.select().from(schema.batches);
        for (const batch of batches) {
          if (batch.teacherIds.includes(teacherId)) {
            await transaction.update(schema.batches)
              .set({ teacherIds: batch.teacherIds.filter((id) => id !== teacherId) })
              .where(eq(schema.batches.id, batch.id));
          }
        }
      }
      return deleted;
    });
    if (!deletedTeacher) {
      await writeAuthAccounts(authAccounts);
      res.status(404).json({ error: 'Teacher not found.' });
      return;
    }
    authAccounts = updatedAccounts;
    await revokeAuthSessionsForAccounts(deletedAccountIds);
    res.json({ success: true });
  } catch (error) {
    if (accountStoreUpdated) {
      try {
        await writeAuthAccounts(authAccounts);
      } catch (restoreError) {
        console.error('Failed to restore teacher login accounts after deletion error:', restoreError);
      }
    }
    console.error('Teacher deletion failed:', error);
    res.status(500).json({ error: 'Could not delete the teacher account.' });
  }
});

app.patch('/api/admin/students/:studentId/fee-statement/share', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to share fee statements.' });
    return;
  }
  if (!ADMIN_ROLES.has(actor.role)) {
    res.status(403).json({ error: 'Only administrators can share fee statements.' });
    return;
  }

  const { studentId } = req.params;
  if (!studentId.trim()) {
    res.status(400).json({ error: 'A student ID is required.' });
    return;
  }
  const studentProfile = authAccounts
    .flatMap((account) => account.profiles)
    .find((profile): profile is Extract<AuthProfile, { role: 'STUDENT' }> =>
      profile.role === 'STUDENT' && profile.profile.id === studentId,
    );
  if (actor.role === 'BRANCH_ADMIN' && (!studentProfile || studentProfile.profile.branchId !== actor.branchId)) {
    res.status(404).json({ error: 'Student not found in your branch.' });
    return;
  }

  const sharedAt = new Date().toISOString();
  const updatedAccounts = authAccounts.map((account) => ({
    ...account,
    profiles: account.profiles.map((profile): AuthProfile =>
      profile.role === 'STUDENT' && profile.profile.id === studentId
        ? { ...profile, profile: { ...profile.profile, feeStatementSharedAt: sharedAt } }
        : profile,
    ),
  }));
  try {
    const updatedStudent = await db.update(schema.students)
      .set({ feeStatementSharedAt: sharedAt })
      .where(eq(schema.students.id, studentId))
      .returning({ id: schema.students.id });
    if (!updatedStudent[0]) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }
    await writeAuthAccounts(updatedAccounts);
    authAccounts = updatedAccounts;
    res.json({ success: true, sharedAt });
  } catch (error) {
    console.error('Fee statement sharing failed:', error);
    res.status(500).json({ error: 'Could not share the fee statement.' });
  }
});

app.patch('/api/admin/students/:studentId/fees', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to update student fees.' });
    return;
  }
  if (!ADMIN_ROLES.has(actor.role)) {
    res.status(403).json({ error: 'Only administrators can update student fees.' });
    return;
  }

  const { studentId } = req.params;
  const { totalFee, feeBreakdown } = req.body as { totalFee?: unknown; feeBreakdown?: unknown };
  if (!studentId.trim() || typeof totalFee !== 'number' || !isFeeBreakdown(feeBreakdown) ||
    feeBreakdown.reduce((sum, component) => sum + component.amount, 0) !== totalFee ||
    totalFee < 0 || totalFee > 200000) {
    res.status(400).json({ error: 'Student ID and a fee breakdown totaling Ã¢â€šÂ¹0 to Ã¢â€šÂ¹2,00,000 are required.' });
    return;
  }

  let accountStoreUpdated = false;
  try {
    const [studentRecord] = await db
      .select()
      .from(schema.students)
      .where(eq(schema.students.id, studentId))
      .limit(1);
    if (!studentRecord || studentRecord.deletedAt || studentRecord.status === 'DELETED') {
      res.status(404).json({ error: 'Active student not found.' });
      return;
    }
    if (actor.role === 'BRANCH_ADMIN' &&
      (!actor.branchId || studentRecord.branchId !== actor.branchId)) {
      res.status(404).json({ error: 'Student not found in your branch.' });
      return;
    }

    const pendingFee = Math.max(0, totalFee - Number(studentRecord.paidFee || 0));
    const updatedAccounts = authAccounts.map((account) => ({
      ...account,
      profiles: account.profiles.map((profile): AuthProfile => {
        if (profile.role === 'STUDENT' && profile.profile.id === studentId) {
          return {
            ...profile,
            profile: {
              ...profile.profile,
              totalFee,
              feeBreakdown,
              pendingFee,
            },
          };
        }
        if (profile.role === 'PARENT') {
          return {
            ...profile,
            profile: {
              ...profile.profile,
              linkedStudents: profile.profile.linkedStudents.map((student) =>
                student.studentId === studentId
                  ? { ...student, pendingFee }
                  : student,
              ),
            },
          };
        }
        return profile;
      }),
    }));

    await writeAuthAccounts(updatedAccounts);
    accountStoreUpdated = true;
    const updatedStudent = await db.transaction(async (transaction) => {
      const [updated] = await transaction
        .update(schema.students)
        .set({ totalFee, pendingFee, feeBreakdown })
        .where(eq(schema.students.id, studentId))
        .returning({ id: schema.students.id });
      if (updated) {
        const parents = await transaction.select().from(schema.parents);
        for (const parent of parents) {
          const linkedStudents = parent.linkedStudents.map((linkedStudent) =>
            linkedStudent.studentId === studentId
              ? { ...linkedStudent, pendingFee }
              : linkedStudent,
          );
          if (linkedStudents.some((linkedStudent, index) =>
            linkedStudent !== parent.linkedStudents[index])) {
            await transaction.update(schema.parents)
              .set({ linkedStudents })
              .where(eq(schema.parents.id, parent.id));
          }
        }
        await transaction.insert(schema.activityLogs).values({
          id: `log-${randomUUID()}`,
          actorName: actor.name,
          actorRole: actor.role,
          action: 'STUDENT_FEE_UPDATED',
          details: `Updated the fee total for student ${studentId}.`,
          ipAddress: req.ip || null,
          timestamp: new Date().toISOString(),
        });
      }
      return updated;
    });
    if (!updatedStudent) {
      await writeAuthAccounts(authAccounts);
      res.status(404).json({ error: 'Active student not found.' });
      return;
    }

    authAccounts = updatedAccounts;
    res.json({ success: true, pendingFee });
  } catch (error) {
    if (accountStoreUpdated) {
      try {
        await writeAuthAccounts(authAccounts);
      } catch (restoreError) {
        console.error('Failed to restore student accounts after fee update error:', restoreError);
      }
    }
    console.error('Student fee update failed:', error);
    res.status(500).json({ error: 'Could not save the student fee.' });
  }
});

app.post('/api/admin/students/:studentId/fees/write-off', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to adjust student balances.' });
    return;
  }
  if (!ADMIN_ROLES.has(actor.role)) {
    res.status(403).json({ error: 'Only administrators can adjust student balances.' });
    return;
  }

  const { studentId } = req.params;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!studentId.trim() || !reason || reason.length > 300) {
    res.status(400).json({ error: 'A student ID and a reason of 1 to 300 characters are required.' });
    return;
  }

  let accountStoreUpdated = false;
  try {
    const [studentRecord] = await db
      .select()
      .from(schema.students)
      .where(eq(schema.students.id, studentId))
      .limit(1);
    if (!studentRecord || studentRecord.deletedAt || studentRecord.status === 'DELETED') {
      res.status(404).json({ error: 'Active student not found.' });
      return;
    }
    if (actor.role === 'BRANCH_ADMIN' &&
      (!actor.branchId || studentRecord.branchId !== actor.branchId)) {
      res.status(404).json({ error: 'Student not found in your branch.' });
      return;
    }

    const paidFee = Number(studentRecord.paidFee || 0);
    const writtenOff = Math.max(0, Number(studentRecord.pendingFee || 0));
    if (writtenOff === 0) {
      res.status(409).json({ error: 'This student has no remaining balance to write off.' });
      return;
    }
    const feeBreakdown = [{ label: 'Adjusted total after balance waiver', amount: paidFee }];
    const updatedAccounts = authAccounts.map((account) => ({
      ...account,
      profiles: account.profiles.map((profile): AuthProfile => {
        if (profile.role === 'STUDENT' && profile.profile.id === studentId) {
          return {
            ...profile,
            profile: { ...profile.profile, totalFee: paidFee, feeBreakdown, pendingFee: 0 },
          };
        }
        if (profile.role === 'PARENT') {
          return {
            ...profile,
            profile: {
              ...profile.profile,
              linkedStudents: profile.profile.linkedStudents.map((student) =>
                student.studentId === studentId ? { ...student, pendingFee: 0 } : student,
              ),
            },
          };
        }
        return profile;
      }),
    }));

    await writeAuthAccounts(updatedAccounts);
    accountStoreUpdated = true;
    const updatedStudent = await db.transaction(async (transaction) => {
      const [updated] = await transaction
        .update(schema.students)
        .set({ totalFee: paidFee, pendingFee: 0, feeBreakdown })
        .where(eq(schema.students.id, studentId))
        .returning({ id: schema.students.id });
      if (updated) {
        const parents = await transaction.select().from(schema.parents);
        for (const parent of parents) {
          const linkedStudents = parent.linkedStudents.map((linkedStudent) =>
            linkedStudent.studentId === studentId
              ? { ...linkedStudent, pendingFee: 0 }
              : linkedStudent,
          );
          if (linkedStudents.some((linkedStudent, index) =>
            linkedStudent !== parent.linkedStudents[index])) {
            await transaction.update(schema.parents)
              .set({ linkedStudents })
              .where(eq(schema.parents.id, parent.id));
          }
        }
        await transaction.insert(schema.activityLogs).values({
          id: `log-${randomUUID()}`,
          actorName: actor.name,
          actorRole: actor.role,
          action: 'STUDENT_FEE_BALANCE_WRITTEN_OFF',
          details: `Wrote off ${writtenOff} in remaining fees for student ${studentId}. Reason: ${reason}`,
          ipAddress: req.ip || null,
          timestamp: new Date().toISOString(),
        });
      }
      return updated;
    });
    if (!updatedStudent) {
      await writeAuthAccounts(authAccounts);
      res.status(404).json({ error: 'Active student not found.' });
      return;
    }

    authAccounts = updatedAccounts;
    res.json({ success: true, writtenOff });
  } catch (error) {
    if (accountStoreUpdated) {
      try {
        await writeAuthAccounts(authAccounts);
      } catch (restoreError) {
        console.error('Failed to restore student accounts after balance write-off error:', restoreError);
      }
    }
    console.error('Student fee balance write-off failed:', error);
    res.status(500).json({ error: 'Could not adjust the student balance.' });
  }
});

app.patch('/api/admin/courses/:courseId/fees', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to update course fees.' });
    return;
  }
  if (actor.role !== 'SUPER_ADMIN' && actor.role !== 'INSTITUTE_ADMIN') {
    res.status(403).json({ error: 'Only institute administrators can update course fees.' });
    return;
  }

  const { courseId } = req.params;
  const {
    feeBreakdown,
    courseName,
    classLevel,
    category,
    targetExam,
    durationMonths,
    description,
    isActive,
  } = req.body as {
    feeBreakdown?: unknown;
    courseName?: unknown;
    classLevel?: unknown;
    category?: unknown;
    targetExam?: unknown;
    durationMonths?: unknown;
    description?: unknown;
    isActive?: unknown;
  };
  if (!courseId.trim() || !isFeeBreakdown(feeBreakdown) || feeBreakdown.length === 0 ||
    typeof courseName !== 'string' || !courseName.trim() ||
    (classLevel !== undefined && !isClassLevel(classLevel)) ||
    (category !== undefined && typeof category !== 'string') ||
    (targetExam !== undefined && typeof targetExam !== 'string') ||
    (durationMonths !== undefined && (!Number.isInteger(Number(durationMonths)) || Number(durationMonths) <= 0)) ||
    (description !== undefined && typeof description !== 'string') ||
    (isActive !== undefined && typeof isActive !== 'boolean')) {
    res.status(400).json({ error: 'Course details and a valid fee breakdown are required.' });
    return;
  }
  const studentTotalFee = feeBreakdown.reduce((sum, component) => sum + component.amount, 0);
  if (studentTotalFee < 0 || studentTotalFee > 200000) {
    res.status(400).json({ error: 'Course fees cannot exceed Ã¢â€šÂ¹2,00,000.' });
    return;
  }
  const tuitionIndex = Math.max(
    0,
    feeBreakdown.findIndex((component) => component.label.trim().toLowerCase() === 'tuition'),
  );
  const courseTuitionFee = feeBreakdown[tuitionIndex].amount;
  const courseAdditionalFees = feeBreakdown.filter((_, index) => index !== tuitionIndex);

  let accountStoreUpdated = false;
  try {
    const [course] = await db
      .select()
      .from(schema.courses)
      .where(eq(schema.courses.id, courseId))
      .limit(1);
    if (!course) {
      res.status(404).json({ error: 'Course not found.' });
      return;
    }

    const courseStudents = await db
      .select()
      .from(schema.students)
      .where(eq(schema.students.courseId, courseId));
    const activeCourseStudents = courseStudents.filter(
      (student) => !student.deletedAt && student.status !== 'DELETED',
    );
    const updatedFeesByStudentId = new Map(
      activeCourseStudents.map((student) => [
        student.id,
        { pendingFee: Math.max(0, studentTotalFee - Number(student.paidFee || 0)) },
      ]),
    );
    const updatedAccounts = authAccounts.map((account) => ({
      ...account,
      profiles: account.profiles.map((profile): AuthProfile => {
        if (profile.role === 'STUDENT') {
          const fees = updatedFeesByStudentId.get(profile.profile.id);
          if (!fees) return profile;
          return {
            ...profile,
            profile: {
              ...profile.profile,
              courseName: courseName.trim(),
              classLevel: isClassLevel(classLevel) ? classLevel : profile.profile.classLevel,
              totalFee: studentTotalFee,
              feeBreakdown,
              pendingFee: fees.pendingFee,
            },
          };
        }
        if (profile.role === 'PARENT') {
          return {
            ...profile,
            profile: {
              ...profile.profile,
              linkedStudents: profile.profile.linkedStudents.map((student) => {
                const fees = updatedFeesByStudentId.get(student.studentId);
                return fees ? { ...student, pendingFee: fees.pendingFee } : student;
              }),
            },
          };
        }
        return profile;
      }),
    }));

    await writeAuthAccounts(updatedAccounts);
    accountStoreUpdated = true;
    const updatedCourse = await db.transaction(async (transaction) => {
      const [updated] = await transaction
        .update(schema.courses)
        .set({
          name: courseName.trim(),
          classLevel: isClassLevel(classLevel) ? classLevel : course.classLevel,
          category: typeof category === 'string' ? category : course.category,
          targetExam: typeof targetExam === 'string' ? targetExam : course.targetExam,
          durationMonths: Number.isInteger(Number(durationMonths)) && Number(durationMonths) > 0
            ? Number(durationMonths)
            : course.durationMonths,
          totalFee: courseTuitionFee,
          additionalFees: courseAdditionalFees,
          description: typeof description === 'string' ? description : course.description,
          isActive: typeof isActive === 'boolean' ? isActive : course.isActive,
        })
        .where(eq(schema.courses.id, courseId))
        .returning({ id: schema.courses.id });
      if (!updated) return undefined;

      if (activeCourseStudents.length > 0) {
        await transaction
          .update(schema.students)
          .set({
            courseName: courseName.trim(),
            feeBreakdown,
            totalFee: studentTotalFee,
            pendingFee: sql`GREATEST(0, ${studentTotalFee} - ${schema.students.paidFee})`,
          })
          .where(inArray(
            schema.students.id,
            activeCourseStudents.map((student) => student.id),
          ));
      }
      const pendingFeeByStudentId = new Map(
        activeCourseStudents.map((student) => [
          student.id,
          Math.max(0, studentTotalFee - Number(student.paidFee || 0)),
        ]),
      );
      const parentRecords = await transaction.select().from(schema.parents);
      for (const parent of parentRecords) {
        const linkedStudents = parent.linkedStudents.map((linkedStudent) => {
          const pendingFee = pendingFeeByStudentId.get(linkedStudent.studentId);
          return pendingFee === undefined ? linkedStudent : { ...linkedStudent, pendingFee };
        });
        if (linkedStudents.some((linkedStudent, index) =>
          linkedStudent !== parent.linkedStudents[index])) {
          await transaction.update(schema.parents)
            .set({ linkedStudents })
            .where(eq(schema.parents.id, parent.id));
        }
      }
      await transaction
        .update(schema.batches)
        .set({
          courseName: courseName.trim(),
          classLevel: isClassLevel(classLevel) ? classLevel : course.classLevel,
        })
        .where(eq(schema.batches.courseId, courseId));
      await transaction.insert(schema.activityLogs).values({
        id: `log-${randomUUID()}`,
        actorName: actor.name,
        actorRole: actor.role,
        action: 'COURSE_FEE_UPDATED',
        details: `Updated course ${courseId} fee settings to ${studentTotalFee}.`,
        ipAddress: req.ip || null,
        timestamp: new Date().toISOString(),
      });
      return updated;
    });
    if (!updatedCourse) {
      await writeAuthAccounts(authAccounts);
      res.status(404).json({ error: 'Course not found.' });
      return;
    }

    authAccounts = updatedAccounts;
    res.json({
      success: true,
      totalFee: studentTotalFee,
      updatedStudents: activeCourseStudents.length,
    });
  } catch (error) {
    if (accountStoreUpdated) {
      try {
        await writeAuthAccounts(authAccounts);
      } catch (restoreError) {
        console.error('Failed to restore accounts after course fee update error:', restoreError);
      }
    }
    console.error('Course fee update failed:', error);
    res.status(500).json({ error: 'Could not save course fee settings.' });
  }
});

app.get('/api/materials/shared', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  try {
    const stored = await readSharedMaterials();
    const allowedBatchIds = await getAuthorizedBatchIds(actor);

    const visibleMaterials = stored.materials.filter(
      (material) =>
        Array.isArray(material.batchIds) &&
        material.batchIds.some((batchId) => allowedBatchIds.has(batchId)),
    );

    res.json({
      ...stored,
      materials: visibleMaterials,
    });
  } catch (error) {
    console.error('Failed to read shared study materials:', error);
    res.status(500).json({ error: 'Failed to load shared study materials.' });
  }
});
app.get('/api/materials/download/:filename', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);

  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  const filename = req.params.filename;

  const validFilename =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]+$/i;

  if (!validFilename.test(filename) ||
      !ALLOWED_MATERIAL_EXTENSIONS.has(path.extname(filename).toLowerCase())) {
    res.status(400).json({ error: 'The material filename is invalid.' });
    return;
  }

  try {
    const expectedFileUrl = `/uploads/materials/${filename}`;

    const [sharedStore, allowedBatchIds] = await Promise.all([
      readSharedMaterials(),
      getAuthorizedBatchIds(actor),
    ]);

    const sharedAccess = sharedStore.materials.some((material) =>
      material.fileUrl === expectedFileUrl &&
      Array.isArray(material.batchIds) &&
      material.batchIds.some((batchId) => allowedBatchIds.has(batchId)),
    );

    if (!sharedAccess) {
      res.status(404).json({
        error: 'The material was not found or you do not have access to it.',
      });
      return;
    }

    const filePath = path.resolve(MATERIAL_UPLOAD_DIR, filename);

    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    res.sendFile(filePath, {
      dotfiles: 'deny',
    }, (error) => {
      if (!error) return;
      if (res.headersSent) return;

      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        res.status(404).json({ error: 'The material file does not exist.' });
        return;
      }

      console.error('Authenticated material download failed:', error);
      res.status(500).json({ error: 'Failed to download the material.' });
    });
  } catch (error) {
    console.error('Material download authorization failed:', error);
    res.status(500).json({ error: 'Failed to authorize material download.' });
  }
});
app.post('/api/materials/shared', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }
  if (!ADMIN_ROLES.has(actor.role) && actor.role !== 'TEACHER') {
    res.status(403).json({ error: 'You cannot publish shared study materials.' });
    return;
  }

  const materials: unknown[] = Array.isArray(req.body) ? req.body : [req.body];
  if (!materials.every(isStudyMaterialRecord)) {
    res.status(400).json({ error: 'Study material details are invalid.' });
    return;
  }

  try {
    const incoming = materials as StudyMaterial[];
    const allowedBatchIds = await getAuthorizedBatchIds(actor);

    for (const material of incoming) {
      if (material.batchIds.some((batchId) => !allowedBatchIds.has(batchId))) {
        res.status(403).json({ error: 'A material contains a batch outside your access.' });
        return;
      }

      if (actor.role === 'TEACHER') {
        const teacherProfile = actor.profiles.find((profile) => profile.role === 'TEACHER');

        if (!teacherProfile || teacherProfile.role !== 'TEACHER' ||
            teacherProfile.profile.userId !== actor.id) {
          res.status(403).json({ error: 'A valid teacher profile is required.' });
          return;
        }

        if (material.batchIds.length === 0) {
          res.status(400).json({ error: 'Select at least one authorized batch for this material.' });
          return;
        }

        const subjectKey = material.subjectName.trim().toLowerCase();
        const assignedBatchSubjects = teacherProfile.profile.assignedBatches || [];

        const invalidBatch = material.batchIds.some((batchId) =>
          !assignedBatchSubjects.some((assignment) =>
            assignment.batchId === batchId &&
            typeof assignment.subjectName === 'string' &&
            assignment.subjectName.trim().toLowerCase() === subjectKey,
          ),
        );

        if (invalidBatch) {
          res.status(403).json({
            error: 'You can only publish a subject to batches assigned to you.',
          });
          return;
        }
      }
    }

    let ownershipDenied = false;

    const updated = await updateSharedMaterials((current) => {
      const existingById = new Map(current.map((material) => [material.id, material]));

      for (const material of incoming) {
        const existing = existingById.get(material.id);

        if (existing && existing.batchIds.some((batchId) => !allowedBatchIds.has(batchId))) {
          ownershipDenied = true;
          return current;
        }

        if (actor.role === 'TEACHER' &&
            existing &&
            existing.uploaderUserId !== actor.id) {
          ownershipDenied = true;
          return current;
        }
      }

      const securedIncoming = incoming.map((material) => {
        const existing = existingById.get(material.id);

        return {
          ...material,
          uploaderUserId: existing?.uploaderUserId ?? actor.id,
        };
      });

      const incomingIds = new Set(securedIncoming.map((material) => material.id));

      return [...securedIncoming, ...current.filter((material) => !incomingIds.has(material.id))]
        .sort((left, right) => Date.parse(right.uploadedAt) - Date.parse(left.uploadedAt));
    });

    if (ownershipDenied) {
      res.status(403).json({
        error: 'You cannot modify a material owned by another user or outside your batch access.',
      });
      return;
    }
    const updatedById = new Map(updated.map((material) => [material.id, material]));
    res.status(201).json(incoming.map((material) => updatedById.get(material.id)));
  } catch (error) {
    console.error('Failed to save shared study materials:', error);
    res.status(500).json({ error: 'Failed to save shared study materials.' });
  }
});

app.delete('/api/materials/shared/:id', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }
  if (!ADMIN_ROLES.has(actor.role) && actor.role !== 'TEACHER') {
    res.status(403).json({ error: 'You cannot delete shared study materials.' });
    return;
  }

  try {
    const current = await readSharedMaterials();
    const material = current.materials.find((item) => item.id === req.params.id);
    if (!material) {
      res.status(404).json({ error: 'Study material not found.' });
      return;
    }

    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    if (material.batchIds.some((batchId) => !allowedBatchIds.has(batchId))) {
      res.status(403).json({ error: 'This material includes a batch outside your access.' });
      return;
    }

    if (actor.role === 'TEACHER') {
      const teacherProfile = actor.profiles.find((profile) => profile.role === 'TEACHER');

      if (!teacherProfile || teacherProfile.role !== 'TEACHER' ||
          teacherProfile.profile.userId !== actor.id) {
        res.status(403).json({ error: 'A valid teacher profile is required.' });
        return;
      }

      if (material.uploaderUserId !== actor.id) {
        res.status(403).json({
          error: 'You can only delete shared materials uploaded by your account.',
        });
        return;
      }
      if (!Array.isArray(material.batchIds) || material.batchIds.length === 0) {
        res.status(403).json({ error: 'This shared material has no batch ownership information.' });
        return;
      }

      const subjectKey = material.subjectName.trim().toLowerCase();
      const assignedBatchSubjects = teacherProfile.profile.assignedBatches || [];

      const ownsEveryBatch = material.batchIds.every((batchId) =>
        assignedBatchSubjects.some((assignment) =>
          assignment.batchId === batchId &&
          typeof assignment.subjectName === 'string' &&
          assignment.subjectName.trim().toLowerCase() === subjectKey,
        ),
      );

      if (!ownsEveryBatch) {
        res.status(403).json({
          error: 'You can only delete materials for batches and subjects assigned to you.',
        });
        return;
      }
    }

    const updated = await updateSharedMaterials((materials) =>
      materials.filter((item) => item.id !== req.params.id),
    );
    res.json({ success: true, remainingCount: updated.length });
  } catch (error) {
    console.error('Failed to delete shared study material:', error);
    res.status(500).json({ error: 'Failed to delete shared study material.' });
  }
});

app.get('/api/qa/teachers', (req: Request, res: Response) => {
  const account = getSessionAccount(req);
  if (!account) {
    res.status(401).json({ error: 'Sign in is required to view teacher choices.' });
    return;
  }
  if (account.role !== 'STUDENT') {
    res.status(403).json({ error: 'Only students can view teacher choices.' });
    return;
  }

  const teachers: QuestionTeacherOption[] = authAccounts
    .filter((candidate) => candidate.role === 'TEACHER')
    .map((candidate) => ({
      userId: candidate.id,
      name: candidate.name,
      subjects: getTeacherSubjects(candidate),
    }))
    .filter((teacher) => teacher.subjects.length > 0)
    .sort((left, right) => left.name.localeCompare(right.name));
  res.json(teachers);
});

app.get('/api/qa/questions', async (req: Request, res: Response) => {
  const account = getSessionAccount(req);
  if (!account) {
    res.status(401).json({ error: 'Sign in is required to view questions.' });
    return;
  }
  if (account.role !== 'STUDENT' && account.role !== 'TEACHER') {
    res.status(403).json({ error: 'Only students and teachers can view questions.' });
    return;
  }

  try {
    const questions = await readStudentTeacherQuestions();
    const visibleQuestions = questions
      .filter((question) => account.role === 'STUDENT'
        ? question.studentUserId === account.id
        : question.teacherUserId === account.id)
      .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
    res.json(visibleQuestions);
  } catch (error) {
    console.error('Failed to read student-teacher questions:', error);
    res.status(500).json({ error: 'Could not load student-teacher questions.' });
  }
});

app.post('/api/qa/questions', async (req: Request, res: Response) => {
  const account = getSessionAccount(req);
  if (!account) {
    res.status(401).json({ error: 'Sign in is required to send a question.' });
    return;
  }
  if (account.role !== 'STUDENT') {
    res.status(403).json({ error: 'Only students can send questions.' });
    return;
  }

  const studentProfile = account.profiles.find((profile) => profile.role === 'STUDENT');
  const teacherUserId = typeof req.body?.teacherUserId === 'string' ? req.body.teacherUserId.trim() : '';
  const subjectName = typeof req.body?.subjectName === 'string' ? req.body.subjectName.trim() : '';
  const questionText = typeof req.body?.questionText === 'string' ? req.body.questionText.trim() : '';
  const teacherAccount = authAccounts.find((candidate) =>
    candidate.id === teacherUserId && candidate.role === 'TEACHER',
  );
  if (!studentProfile || studentProfile.role !== 'STUDENT') {
    res.status(403).json({ error: 'The signed-in student profile is unavailable.' });
    return;
  }
  if (!teacherAccount || !getTeacherSubjects(teacherAccount).includes(subjectName)) {
    res.status(400).json({ error: 'Choose a valid teacher and one of their subjects.' });
    return;
  }
  if (questionText.length < 3 || questionText.length > 5000) {
    res.status(400).json({ error: 'Enter a question between 3 and 5,000 characters.' });
    return;
  }

  const question: StudentTeacherQuestion = {
    id: `question-${randomUUID()}`,
    studentUserId: account.id,
    studentName: typeof studentProfile.profile.fullName === 'string'
      ? studentProfile.profile.fullName
      : account.name,
    teacherUserId: teacherAccount.id,
    teacherName: teacherAccount.name,
    subjectName,
    questionText,
    createdAt: new Date().toISOString(),
  };
  try {
    await updateStudentTeacherQuestions((questions) => [question, ...questions]);
    res.status(201).json(question);
  } catch (error) {
    console.error('Failed to save student question:', error);
    res.status(500).json({ error: 'Could not save your question.' });
  }
});

app.patch('/api/qa/questions/:questionId/answer', async (req: Request, res: Response) => {
  const account = getSessionAccount(req);
  if (!account) {
    res.status(401).json({ error: 'Sign in is required to answer questions.' });
    return;
  }
  if (account.role !== 'TEACHER') {
    res.status(403).json({ error: 'Only teachers can answer questions.' });
    return;
  }

  const answerText = typeof req.body?.answerText === 'string' ? req.body.answerText.trim() : '';
  if (answerText.length < 2 || answerText.length > 5000) {
    res.status(400).json({ error: 'Enter an answer between 2 and 5,000 characters.' });
    return;
  }

  try {
    let updatedQuestion: StudentTeacherQuestion | undefined;
    await updateStudentTeacherQuestions((questions) => questions.map((question) => {
      if (question.id !== req.params.questionId || question.teacherUserId !== account.id) return question;
      updatedQuestion = { ...question, answerText, answeredAt: new Date().toISOString() };
      return updatedQuestion;
    }));
    if (!updatedQuestion) {
      res.status(404).json({ error: 'Question not found for this teacher.' });
      return;
    }
    res.json(updatedQuestion);
  } catch (error) {
    console.error('Failed to save teacher answer:', error);
    res.status(500).json({ error: 'Could not save the answer.' });
  }
});

// 1. Health & Status
app.get('/api/health', async (_req: Request, res: Response) => {
  try {
    const instCount = await db.select({ count: sql`count(*)` }).from(schema.institutes);
    res.json({
      status: 'UP',
      service: 'Learning Space Central Education API',
      database: 'PostgreSQL Cloud SQL Connected',
      instituteCount: Number(instCount[0]?.count || 0),
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    console.error('HEALTH DATABASE ERROR:', err);
    res.status(500).json({ status: 'DOWN', error: err.message });
  }
});

// 2. User Directory
app.get('/api/users', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.users).orderBy(schema.users.createdAt);
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch user directory' });
  }
});

app.get('/api/parents', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }
  if (actor.role !== 'PARENT' && !ADMIN_ROLES.has(actor.role)) {
    res.status(403).json({ error: 'You are not authorized to view parent profiles.' });
    return;
  }

  try {
    const storedParents = await db.select().from(schema.parents);
    const profileAccounts = actor.role === 'PARENT'
      ? [actor]
      : authAccounts.filter((account) => account.role === 'PARENT');
    const profiles = profileAccounts.flatMap((account) =>
      account.profiles
        .filter((profile) => profile.role === 'PARENT')
        .map((profile) => profile.profile),
    );
    const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
    const records = storedParents.map((parent) => ({
      ...parent,
      ...(profilesById.get(parent.id) ?? {}),
      linkedStudents: profilesById.get(parent.id)?.linkedStudents ?? [],
    }));

    for (const profile of profiles) {
      if (!records.some((record) => record.id === profile.id)) {
        records.push(profile);
      }
    }

    res.json(actor.role === 'PARENT'
      ? records.filter((record) => record.userId === actor.id)
      : records);
  } catch (error) {
    console.error('Parent profile fetch failed:', error);
    res.status(500).json({ error: 'Failed to fetch parent profiles.' });
  }
});

app.get('/api/super-admin/dashboard', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;

  const requestedMonths = Number(req.query.months);
  const months = [3, 6, 12].includes(requestedMonths) ? requestedMonths : 6;
  const now = new Date();
  const firstMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months + 1, 1),
  );
  const monthExpression = sql<string>`to_char(${schema.users.createdAt}, 'YYYY-MM')`;

  try {
    const [
      students,
      teachers,
      parents,
      totalUsers,
      activeUsers,
      roleRows,
      growthRows,
      recentActivities,
    ] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)` })
        .from(schema.students)
        .where(isNull(schema.students.deletedAt)),
      db.select({ count: sql<number>`count(*)` }).from(schema.teachers),
      db.select({ count: sql<number>`count(*)` }).from(schema.parents),
      db.select({ count: sql<number>`count(*)` }).from(schema.users),
      db
        .select({ count: sql<number>`count(*)` })
        .from(schema.users)
        .where(eq(schema.users.isActive, true)),
      db
        .select({ role: schema.users.role, count: sql<number>`count(*)` })
        .from(schema.users)
        .groupBy(schema.users.role),
      db
        .select({ month: monthExpression, count: sql<number>`count(*)` })
        .from(schema.users)
        .where(gte(schema.users.createdAt, firstMonth))
        .groupBy(monthExpression)
        .orderBy(monthExpression),
      db
        .select()
        .from(schema.activityLogs)
        .orderBy(desc(schema.activityLogs.timestamp))
        .limit(5),
    ]);

    const monthlyCounts = new Map(
      growthRows.map((row) => [row.month, Number(row.count)]),
    );
    const userGrowth = Array.from({ length: months }, (_, index) => {
      const monthDate = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - months + index + 1, 1),
      );
      const month = `${monthDate.getUTCFullYear()}-${String(
        monthDate.getUTCMonth() + 1,
      ).padStart(2, '0')}`;
      return {
        month,
        label: monthDate.toLocaleString('en', {
          month: 'short',
          timeZone: 'UTC',
        }),
        count: monthlyCounts.get(month) ?? 0,
      };
    });

    res.json({
      statistics: {
        students: Number(students[0]?.count ?? 0),
        teachers: Number(teachers[0]?.count ?? 0),
        parents: Number(parents[0]?.count ?? 0),
        totalUsers: Number(totalUsers[0]?.count ?? 0),
        activeUsers: Number(activeUsers[0]?.count ?? 0),
        uptimeSeconds: Math.floor(process.uptime()),
        usersByRole: Object.fromEntries(
          roleRows.map((row) => [row.role, Number(row.count)]),
        ),
      },
      userGrowth,
      recentActivities,
      generatedAt: now.toISOString(),
    });
  } catch (error) {
    console.error('Super Admin dashboard query failed:', error);
    res.status(500).json({ error: 'Could not load Super Admin dashboard data.' });
  }
});

app.get('/api/super-admin/users', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  try {
    const records = await db
      .select()
      .from(schema.users)
      .orderBy(desc(schema.users.createdAt));
    res.json(records);
  } catch (error) {
    console.error('Super Admin user directory query failed:', error);
    res.status(500).json({ error: 'Could not load the user directory.' });
  }
});

app.patch(
  '/api/super-admin/users/:userId',
  async (req: Request, res: Response) => {
    const actor = requireSuperAdmin(req, res);
    if (!actor) return;

    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ error: 'User details must be an object.' });
      return;
    }

    const allowedKeys = new Set(['name', 'email', 'phone']);
    const keys = Object.keys(body);
    if (keys.some((key) => !allowedKeys.has(key)) || keys.length === 0) {
      res.status(400).json({ error: 'Only name, email, and phone can be updated.' });
      return;
    }

    const updates: Partial<typeof schema.users.$inferInsert> = {};
    if (Object.prototype.hasOwnProperty.call(body, 'name')) {
      if (
        typeof body.name !== 'string' ||
        !body.name.trim() ||
        body.name.trim().length > 120
      ) {
        res.status(400).json({ error: 'Enter a name between 1 and 120 characters.' });
        return;
      }
      updates.name = body.name.trim();
    }
    if (Object.prototype.hasOwnProperty.call(body, 'email')) {
      if (
        typeof body.email !== 'string' ||
        body.email.trim().length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())
      ) {
        res.status(400).json({ error: 'Enter a valid email address.' });
        return;
      }
      updates.email = body.email.trim().toLowerCase();
    }
    if (Object.prototype.hasOwnProperty.call(body, 'phone')) {
      if (typeof body.phone !== 'string' || body.phone.trim().length > 40) {
        res.status(400).json({ error: 'Phone number must be 40 characters or fewer.' });
        return;
      }
      updates.phone = body.phone.trim() || null;
    }

    try {
      const updated = await db.transaction(async (transaction) => {
        const [record] = await transaction
          .update(schema.users)
          .set(updates)
          .where(eq(schema.users.id, req.params.userId))
          .returning();
        if (!record) return undefined;

        await transaction.insert(schema.activityLogs).values({
          id: `log-${randomUUID()}`,
          actorName: actor.name,
          actorRole: actor.role,
          action: 'USER_PROFILE_UPDATED',
          details: `Updated directory details for user ${record.id}.`,
          ipAddress: req.ip || null,
          timestamp: new Date().toISOString(),
        });
        return record;
      });

      if (!updated) {
        res.status(404).json({ error: 'User was not found.' });
        return;
      }
      res.json(updated);
    } catch (error) {
      console.error('Super Admin user update failed:', error);
      res.status(500).json({ error: 'Could not update the user directory record.' });
    }
  },
);

app.get('/api/super-admin/notifications', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  try {
    const records = await db
      .select()
      .from(schema.announcements)
      .orderBy(desc(schema.announcements.publishedAt));
    res.json(records);
  } catch (error) {
    console.error('Super Admin notification query failed:', error);
    res.status(500).json({ error: 'Could not load system announcements.' });
  }
});

app.get('/api/super-admin/audit-logs', async (req: Request, res: Response) => {
  if (!requireSuperAdmin(req, res)) return;
  try {
    const records = await db
      .select()
      .from(schema.activityLogs)
      .orderBy(desc(schema.activityLogs.timestamp))
      .limit(100);
    res.json(records);
  } catch (error) {
    console.error('Super Admin audit query failed:', error);
    res.status(500).json({ error: 'Could not load audit records.' });
  }
});

// 3. Institute & Physical Branches
app.get('/api/institutes/hq', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.institutes).limit(1);
    res.json(records[0] || null);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch institute data' });
  }
});

app.get('/api/branches', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.branches).orderBy(schema.branches.createdAt);
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch branches' });
  }
});

app.post(
  '/api/materials/upload',
  async (req: Request, res: Response) => {
    const actor = getSessionAccount(req);
    if (!actor) {
      req.resume();
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }
    const teacherProfile = actor.profiles.find((profile) => profile.role === 'TEACHER');

    if (actor.role !== 'TEACHER' ||
        teacherProfile?.role !== 'TEACHER' ||
        teacherProfile.profile.userId !== actor.id) {
      req.resume();
      res.status(403).json({ error: 'Only authenticated teacher accounts can upload study materials.' });
      return;
    }

    if (!req.is('application/octet-stream')) {
      req.resume();
      res.status(415).json({ error: 'Upload the file as application/octet-stream.' });
      return;
    }

    const declaredSize = Number(req.header('content-length'));
    if (Number.isFinite(declaredSize) && declaredSize > MAX_MATERIAL_FILE_SIZE) {
      req.resume();
      res.status(413).json({ error: 'Files must be 2 GB or smaller.' });
      return;
    }

    const encodedName = req.header('x-file-name');
    if (!encodedName) {
      req.resume();
      res.status(400).json({ error: 'A file name is required for upload.' });
      return;
    }

    let originalName: string;
    try {
      originalName = decodeURIComponent(encodedName);
    } catch {
      req.resume();
      res.status(400).json({ error: 'The uploaded file name is invalid.' });
      return;
    }

    const extension = path.extname(path.basename(originalName)).toLowerCase();
    if (!ALLOWED_MATERIAL_EXTENSIONS.has(extension)) {
      req.resume();
      res.status(415).json({ error: 'This file type is not supported.' });
      return;
    }

    const storedName = `${randomUUID()}${extension}`;
    const temporaryPath = path.join(MATERIAL_UPLOAD_DIR, `.upload-${randomUUID()}.tmp`);
    const storedPath = path.join(MATERIAL_UPLOAD_DIR, storedName);
    let uploadedBytes = 0;
    let exceedsLimit = false;

    try {
      await mkdir(MATERIAL_UPLOAD_DIR, { recursive: true });
      const sizeGuard = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          if (exceedsLimit) {
            callback();
            return;
          }
          uploadedBytes += chunk.length;
          if (uploadedBytes > MAX_MATERIAL_FILE_SIZE) {
            exceedsLimit = true;
            callback();
            return;
          }
          callback(null, chunk);
        },
      });
      await pipeline(req, sizeGuard, createWriteStream(temporaryPath, { flags: 'wx' }));

      if (exceedsLimit) {
        await rm(temporaryPath, { force: true });
        res.status(413).json({ error: 'Files must be 2 GB or smaller.' });
        return;
      }

      await rename(temporaryPath, storedPath);
      res.status(201).json({
        fileUrl: `/uploads/materials/${storedName}`,
        fileSizeBytes: uploadedBytes,
      });
    } catch (error) {
      try {
        await rm(temporaryPath, { force: true });
      } catch (cleanupError) {
        console.error('Failed to clean up incomplete material upload:', cleanupError);
      }
      console.error('Material upload failed:', error);
      if (!res.headersSent && !res.destroyed) {
        res.status(500).json({ error: 'Could not save the uploaded material.' });
      }
    }
  },
);

app.post('/api/branches', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) return res.status(401).json({ error: 'Sign in is required.' });
  if (actor.role !== 'SUPER_ADMIN' && actor.role !== 'INSTITUTE_ADMIN') {
    return res.status(403).json({ error: 'Only institute administrators can create branches.' });
  }
  try {
    const {
      id, name, code, city, address, phone, email, branchAdminName, isActive, createdAt,
    } = req.body;
    if (!name || !code || !city) {
      return res.status(400).json({ error: 'Branch name, unique code, and city are required' });
    }

    const created = await db.insert(schema.branches).values({
      id: typeof id === 'string' && id.trim() ? id.trim() : `branch-${Date.now()}`,
      instituteId: 'inst-001',
      name,
      code: code.toUpperCase(),
      city,
      address: address || `${city} Campus Center`,
      phone: phone || '+91 11 4920 8000',
      email: email || `branch.${code.toLowerCase()}@learning-space.edu`,
      branchAdminName: branchAdminName || 'Branch Administrator',
      activeRevenue: 0,
      isActive: typeof isActive === 'boolean' ? isActive : true,
      ...(typeof createdAt === 'string' ? { createdAt: new Date(createdAt) } : {}),
    }).returning();

    res.status(201).json(created[0]);
  } catch (err: any) {
    console.error('Create branch error:', err);
    res.status(500).json({ error: 'Failed to register branch' });
  }
});

app.delete('/api/branches/:id', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) return res.status(401).json({ error: 'Sign in is required.' });
  if (actor.role !== 'SUPER_ADMIN' && actor.role !== 'INSTITUTE_ADMIN') {
    return res.status(403).json({ error: 'Only institute administrators can delete branches.' });
  }
  try {
    const { id } = req.params;
    await db.delete(schema.branches).where(eq(schema.branches.id, id));
    res.json({ success: true, deletedId: id });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to remove branch' });
  }
});

// 4. Courses & Curriculum
app.get('/api/courses', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.courses).orderBy(schema.courses.createdAt);
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch courses' });
  }
});

app.post('/api/courses', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) return res.status(401).json({ error: 'Sign in is required.' });
  if (actor.role !== 'SUPER_ADMIN' && actor.role !== 'INSTITUTE_ADMIN') {
    return res.status(403).json({ error: 'Only institute administrators can create courses.' });
  }
  try {
    const {
      id, name, code, category, classLevel, targetExam, durationMonths,
      totalFee, additionalFees, description, isActive,
    } = req.body;
    if (typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ error: 'Course name is required.' });
    }
    const created = await db.insert(schema.courses).values({
      id: typeof id === 'string' && id.trim() ? id.trim() : `course-${Date.now()}`,
      name: name.trim(),
      code: (typeof code === 'string' && code.trim() ? code : name.substring(0, 8)).toUpperCase(),
      category: typeof category === 'string' ? category : 'Foundation',
      classLevel: typeof classLevel === 'string' ? classLevel : '',
      targetExam: targetExam || 'Competitive Exam',
      durationMonths: Number(durationMonths) || 12,
      totalFee: Number(totalFee) || 120000,
      additionalFees: Array.isArray(additionalFees) ? additionalFees : [],
      description: description || 'Comprehensive academic program',
      isActive: typeof isActive === 'boolean' ? isActive : true,
    }).returning();
    res.status(201).json(created[0]);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to create course' });
  }
});

app.delete('/api/courses/:id', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) return res.status(401).json({ error: 'Sign in is required.' });
  if (actor.role !== 'SUPER_ADMIN' && actor.role !== 'INSTITUTE_ADMIN') {
    return res.status(403).json({ error: 'Only institute administrators can delete courses.' });
  }
  try {
    const deleted = await db.delete(schema.courses)
      .where(eq(schema.courses.id, req.params.id)).returning({ id: schema.courses.id });
    if (!deleted[0]) return res.status(404).json({ error: 'Course not found.' });
    res.json({ success: true, deletedId: req.params.id });
  } catch (err: any) {
    console.error('Delete course error:', err);
    res.status(500).json({ error: 'Failed to delete course' });
  }
});

// 4b. Subjects & Syllabus Modules
app.get('/api/subjects', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.subjects).orderBy(schema.subjects.name);
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch subjects' });
  }
});

app.post('/api/subjects', async (req: Request, res: Response) => {
  try {
    const { id, name, code, courseId, colorCode, iconName, description, totalChapters } = req.body;
    const created = await db.insert(schema.subjects).values({
      id: typeof id === 'string' && id.trim() ? id.trim() : `subj-${Date.now()}`,
      name,
      code: (code || name.substring(0, 4)).toUpperCase(),
      courseId: courseId || 'course-01',
      colorCode: colorCode || '#2563EB',
      iconName: iconName || 'BookOpen',
      description: typeof description === 'string' ? description : '',
      totalChapters: Number.isInteger(Number(totalChapters)) ? Number(totalChapters) : 0,
    }).returning();
    res.status(201).json(created[0]);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to create subject' });
  }
});

app.get('/api/chapters', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.chapters).orderBy(schema.chapters.chapterNumber);
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch chapters' });
  }
});

app.post('/api/chapters', async (req: Request, res: Response) => {
  try {
    const { id, subjectId, name, title, chapterNumber, totalLectures, description,
      estimatedHours, totalNotes, isCompleted } = req.body ?? {};
    if (typeof subjectId !== 'string' || !subjectId.trim() ||
        !Number.isInteger(Number(chapterNumber)) || Number(chapterNumber) < 1) {
      return res.status(400).json({ error: 'A subject and positive chapter number are required.' });
    }
    const created = await db.insert(schema.chapters).values({
      id: typeof id === 'string' && id.trim() ? id.trim() : `chapter-${randomUUID()}`,
      subjectId: subjectId.trim(),
      name: typeof title === 'string' && title.trim()
        ? title.trim()
        : (typeof name === 'string' ? name.trim() : ''),
      chapterNumber: Number(chapterNumber),
      totalLectures: Math.max(0, Math.round(Number(totalLectures) || 0)),
      description: typeof description === 'string' ? description : '',
      estimatedHours: Math.max(0, Math.round(Number(estimatedHours) || 0)),
      totalNotes: Math.max(0, Math.round(Number(totalNotes) || 0)),
      isCompleted: typeof isCompleted === 'boolean' ? isCompleted : false,
    }).returning();
    res.status(201).json(created[0]);
  } catch (error) {
    console.error('Create chapter error:', error);
    res.status(500).json({ error: 'Failed to create chapter' });
  }
});

app.get('/api/timetable', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);

  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  try {
    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    const records = await db.select().from(schema.timetableSlots);

    res.json(records
      .filter((record) => allowedBatchIds.has(record.batchId))
      .map((record) => ({
        ...record,
        ...(record.room.toLowerCase().startsWith('https://meet.google.com/')
          ? { isLiveClass: true, liveClassUrl: record.room }
          : {}),
      })));
  } catch (err: any) {
    console.error('Fetch timetable error:', err);
    res.status(500).json({ error: 'Failed to fetch timetable' });
  }
});

app.post('/api/timetable', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);

  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to schedule a live class.' });
    return;
  }

  if (!['TEACHER', 'SUPER_ADMIN', 'INSTITUTE_ADMIN', 'BRANCH_ADMIN'].includes(actor.role)) {
    res.status(403).json({ error: 'Only teachers and administrators can schedule live classes.' });
    return;
  }

  const { batchId, dayOfWeek, startTime, endTime, subjectName, liveClassUrl } = req.body;
  const suppliedTeacherName =
    typeof req.body.teacherName === 'string' ? req.body.teacherName.trim() : '';

  const parsedClassDate = typeof dayOfWeek === 'string'
    ? new Date(`${dayOfWeek}T00:00:00.000Z`)
    : new Date(Number.NaN);

  let meetUrl: URL;

  try {
    meetUrl = new URL(typeof liveClassUrl === 'string' ? liveClassUrl : '');
  } catch {
    res.status(400).json({ error: 'Enter a valid Google Meet link.' });
    return;
  }

  if (
    typeof batchId !== 'string' ||
    !batchId.trim() ||
    typeof dayOfWeek !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(dayOfWeek) ||
    Number.isNaN(parsedClassDate.getTime()) ||
    parsedClassDate.toISOString().slice(0, 10) !== dayOfWeek ||
    typeof startTime !== 'string' ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(startTime) ||
    typeof endTime !== 'string' ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(endTime) ||
    endTime <= startTime ||
    typeof subjectName !== 'string' ||
    !subjectName.trim() ||
    meetUrl.protocol !== 'https:' ||
    meetUrl.hostname.toLowerCase() !== 'meet.google.com'
  ) {
    res.status(400).json({
      error: 'Complete the class details with valid dates, times and an HTTPS Google Meet link.',
    });
    return;
  }

  try {
    const allowedBatchIds = await getAuthorizedBatchIds(actor);

    if (!allowedBatchIds.has(batchId)) {
      res.status(403).json({
        error: 'You are not authorized to schedule a class for this batch.',
      });
      return;
    }

    let teacherName = suppliedTeacherName;

    if (actor.role === 'TEACHER') {
      const teacherProfile = actor.profiles.find((item) => item.role === 'TEACHER');

      if (
        teacherProfile?.role !== 'TEACHER' ||
        teacherProfile.profile.userId !== actor.id
      ) {
        res.status(403).json({ error: 'A valid teacher profile is required.' });
        return;
      }

      const subjectKey = subjectName.trim().toLowerCase();
      const assignedSubject = (teacherProfile.profile.assignedBatches || []).some(
        (assignment) =>
          assignment.batchId === batchId &&
          typeof assignment.subjectName === 'string' &&
          assignment.subjectName.trim().toLowerCase() === subjectKey,
      );

      if (!assignedSubject) {
        res.status(403).json({
          error: 'You can only schedule classes for subjects assigned to you in this batch.',
        });
        return;
      }

      // Do not allow a teacher to publish a class under another teacher's name.
      teacherName = actor.name;
    }

    if (!teacherName) {
      res.status(400).json({ error: 'Teacher name is required.' });
      return;
    }

    const batch = (await db.select()
      .from(schema.batches)
      .where(eq(schema.batches.id, batchId))
      .limit(1))[0];

    if (!batch) {
      res.status(404).json({ error: 'The selected batch was not found.' });
      return;
    }

    const created = await db.insert(schema.timetableSlots).values({
      id: typeof req.body.id === 'string' && req.body.id.trim()
        ? req.body.id.trim()
        : `live-${randomUUID()}`,
      batchId,
      batchName: batch.name,
      dayOfWeek,
      startTime,
      endTime,
      subjectName: subjectName.trim(),
      subjectId: typeof req.body.subjectId === 'string' ? req.body.subjectId : '',
      teacherId: actor.role === 'TEACHER'
        ? actor.id
        : (typeof req.body.teacherId === 'string' ? req.body.teacherId : ''),
      teacherName,
      room: meetUrl.toString(),
      isLiveClass: true,
      liveClassUrl: meetUrl.toString(),
    }).returning();

    res.status(201).json({
      ...created[0],
      batchName: batch.name,
      isLiveClass: true,
      liveClassUrl: meetUrl.toString(),
    });
  } catch (error) {
    console.error('Create live class failed:', error);
    res.status(500).json({ error: 'Could not schedule the live class.' });
  }
});
// 5. Cohorts / Batches
app.get('/api/batches', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);

  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  try {
    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    const records = await db.select()
      .from(schema.batches)
      .orderBy(schema.batches.createdAt);

    res.json(records.filter((batch) => allowedBatchIds.has(batch.id)));
  } catch (err: any) {
    console.error('Fetch batches error:', err);
    res.status(500).json({ error: 'Failed to fetch cohorts' });
  }
});

app.post('/api/batches', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);

  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  if (!ADMIN_ROLES.has(actor.role)) {
    res.status(403).json({ error: 'Only administrators can create batches.' });
    return;
  }

  if (actor.role === 'BRANCH_ADMIN' && !actor.branchId) {
    res.status(403).json({
      error: 'Your administrator account has no assigned branch.',
    });
    return;
  }

  try {
    const {
      id,
      name,
      code,
      branchId,
      branchName,
      courseId,
      courseName,
      classLevel,
      academicYear,
      startDate,
      endDate,
      teacherIds,
      roomNumber,
      timing,
      maxCapacity,
      status,
    } = req.body ?? {};

    if (typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'A batch name is required.' });
      return;
    }

    const resolvedBranchId = actor.role === 'BRANCH_ADMIN'
      ? actor.branchId!
      : (typeof branchId === 'string' && branchId.trim()
          ? branchId.trim()
          : 'branch-01');

    const resolvedBranchName = actor.role === 'BRANCH_ADMIN'
      ? (actor.branchName || 'Assigned Branch')
      : (typeof branchName === 'string' && branchName.trim()
          ? branchName.trim()
          : 'Main Campus');

    const parsedCapacity = maxCapacity === undefined || maxCapacity === null || maxCapacity === ''
      ? 60
      : Number(maxCapacity);

    if (!Number.isInteger(parsedCapacity) || parsedCapacity <= 0) {
      res.status(400).json({ error: 'Maximum capacity must be a positive whole number.' });
      return;
    }

    const created = await db.insert(schema.batches).values({
      id: typeof id === 'string' && id.trim() ? id.trim() : `batch-${randomUUID()}`,
      name: name.trim(),
      code: (typeof code === 'string' && code.trim()
        ? code.trim()
        : `BT-${Date.now().toString().slice(-4)}`).toUpperCase(),
      branchId: resolvedBranchId,
      branchName: resolvedBranchName,
      courseId: typeof courseId === 'string' && courseId.trim()
        ? courseId.trim()
        : 'course-01',
      courseName: typeof courseName === 'string' && courseName.trim()
        ? courseName.trim()
        : 'NEET Masterclass',
      classLevel: typeof classLevel === 'string' ? classLevel : '',
      academicYear: typeof academicYear === 'string' ? academicYear : '',
      startDate: typeof startDate === 'string' ? startDate : '',
      endDate: typeof endDate === 'string' ? endDate : '',
      teacherIds: Array.isArray(teacherIds)
        ? teacherIds.filter((teacherId: unknown): teacherId is string => typeof teacherId === 'string')
        : [],
      roomNumber: typeof roomNumber === 'string' && roomNumber.trim()
        ? roomNumber.trim()
        : 'Hall 101',
      timing: typeof timing === 'string' && timing.trim()
        ? timing.trim()
        : '09:00 AM - 02:00 PM',
      maxCapacity: parsedCapacity,
      status: typeof status === 'string' ? status : 'ONGOING',
    }).returning();

    res.status(201).json(created[0]);
  } catch (err: any) {
    console.error('Create batch error:', err);
    res.status(500).json({ error: 'Failed to schedule batch' });
  }
});

app.patch('/api/batches/:id', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) return res.status(401).json({ error: 'Sign in is required.' });
  if (!ADMIN_ROLES.has(actor.role)) return res.status(403).json({ error: 'Only administrators can update batches.' });
  try {
    const [existing] = await db.select().from(schema.batches)
      .where(eq(schema.batches.id, req.params.id)).limit(1);
    if (!existing || (actor.role === 'BRANCH_ADMIN' && existing.branchId !== actor.branchId)) {
      return res.status(404).json({ error: 'Batch not found.' });
    }
    const input = req.body ?? {};
    const updated = await db.update(schema.batches).set({
      ...(typeof input.name === 'string' ? { name: input.name.trim() } : {}),
      ...(typeof input.code === 'string' ? { code: input.code.trim().toUpperCase() } : {}),
      ...(typeof input.branchId === 'string' && actor.role !== 'BRANCH_ADMIN' ? { branchId: input.branchId } : {}),
      ...(typeof input.branchName === 'string' && actor.role !== 'BRANCH_ADMIN' ? { branchName: input.branchName } : {}),
      ...(typeof input.courseId === 'string' ? { courseId: input.courseId } : {}),
      ...(typeof input.courseName === 'string' ? { courseName: input.courseName } : {}),
      ...(typeof input.classLevel === 'string' ? { classLevel: input.classLevel } : {}),
      ...(typeof input.academicYear === 'string' ? { academicYear: input.academicYear } : {}),
      ...(typeof input.startDate === 'string' ? { startDate: input.startDate } : {}),
      ...(typeof input.endDate === 'string' ? { endDate: input.endDate } : {}),
      ...(Array.isArray(input.teacherIds) ? { teacherIds: input.teacherIds } : {}),
      ...(typeof input.roomNumber === 'string' ? { roomNumber: input.roomNumber } : {}),
      ...(typeof input.timing === 'string' ? { timing: input.timing } : {}),
      ...(Number.isInteger(Number(input.maxCapacity)) && Number(input.maxCapacity) > 0
        ? { maxCapacity: Number(input.maxCapacity) }
        : {}),
      ...(typeof input.status === 'string' ? { status: input.status } : {}),
    }).where(eq(schema.batches.id, req.params.id)).returning();
    if (!updated[0]) return res.status(404).json({ error: 'Batch not found.' });
    res.json(updated[0]);
  } catch (err: any) {
    console.error('Update batch error:', err);
    res.status(500).json({ error: 'Failed to update batch' });
  }
});

app.delete('/api/batches/:id', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) return res.status(401).json({ error: 'Sign in is required.' });
  if (!ADMIN_ROLES.has(actor.role)) return res.status(403).json({ error: 'Only administrators can delete batches.' });
  try {
    const [existing] = await db.select().from(schema.batches)
      .where(eq(schema.batches.id, req.params.id)).limit(1);
    if (!existing || (actor.role === 'BRANCH_ADMIN' && existing.branchId !== actor.branchId)) {
      return res.status(404).json({ error: 'Batch not found.' });
    }
    const deleted = await db.delete(schema.batches)
      .where(eq(schema.batches.id, req.params.id)).returning({ id: schema.batches.id });
    if (!deleted[0]) return res.status(404).json({ error: 'Batch not found.' });
    res.json({ success: true, deletedId: req.params.id });
  } catch (err: any) {
    console.error('Delete batch error:', err);
    res.status(500).json({ error: 'Failed to delete batch' });
  }
});
// 6. Student Roster & Admissions
app.get('/api/students', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);

  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to view students.' });
    return;
  }

  try {
    const records = await db
      .select()
      .from(schema.students)
      .where(isNull(schema.students.deletedAt))
      .orderBy(desc(schema.students.admissionDate));
    res.json(records);
  } catch (err: any) {
    console.error('Student roster fetch failed:', err);
    res.status(500).json({ error: 'Failed to fetch student roster' });
  }
});

app.get('/api/students/me', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);

  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  if (actor.role !== 'STUDENT') {
    res.status(403).json({
      error: 'Only student accounts can access this profile endpoint.',
    });
    return;
  }

  try {
    const studentProfile = actor.profiles.find(
      (profile) => profile.role === 'STUDENT',
    );

    if (!studentProfile ||
        studentProfile.profile.userId !== actor.id) {
      res.status(403).json({
        error: 'A valid student profile is required.',
      });
      return;
    }

    const records = await db
      .select()
      .from(schema.students)
      .where(isNull(schema.students.deletedAt));

    const student = records.find(
      (record) =>
        record.id === studentProfile.profile.id &&
        record.userId === actor.id &&
        record.status !== 'DELETED',
    );

    if (!student) {
      res.status(404).json({ error: 'Active student profile not found.' });
      return;
    }

    res.json(student);
  } catch (err: any) {
    console.error('Student profile fetch failed:', err);
    res.status(500).json({ error: 'Failed to fetch student profile' });
  }
});

app.post('/api/students', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);

  if (!actor) {
    res.status(401).json({ error: 'Sign in is required to admit students.' });
    return;
  }

  if (!ADMIN_ROLES.has(actor.role)) {
    res.status(403).json({
      error: 'Only authorized administrators can admit students.',
    });
    return;
  }

  if (actor.role === 'BRANCH_ADMIN' && !actor.branchId) {
    res.status(403).json({
      error: 'Your administrator account has no assigned branch.',
    });
    return;
  }

  try {
    const {
      fullName, email, phone, branchId, branchName, courseId, courseName,
      batchId, batchName, rollNumber, parentName, parentPhone, totalFee
    } = req.body;

    const enrollmentNumber = `HS-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const feeAmount = Number(totalFee) || 145000;

    const created = await db.insert(schema.students).values({
      id: `stud-${Date.now()}`,
      userId: `user-${Date.now()}`,
      enrollmentNumber,
      fullName,
      email: email || `${enrollmentNumber.toLowerCase()}@learning-space.edu`,
      phone: phone || '+91 98000 00000',
      branchId: actor.role === 'BRANCH_ADMIN'
        ? actor.branchId!
        : (branchId || 'branch-01'),
      branchName: actor.role === 'BRANCH_ADMIN'
        ? (actor.branchName || branchName || 'Main Campus')
        : (branchName || 'Main Campus'),
      courseId: courseId || 'course-01',
      courseName: courseName || 'Academic Course',
      batchId: batchId || 'batch-01',
      batchName: batchName || 'Regular Batch',
      rollNumber: rollNumber || '01',
      admissionDate: new Date().toISOString().split('T')[0],
      parentName: parentName || 'Guardian',
      parentPhone: parentPhone || '+91 98000 00001',
      attendanceRate: 100,
      studyStreakDays: 1,
      overallScorePercent: 0,
      totalFee: feeAmount,
      paidFee: 0,
      pendingFee: feeAmount,
      status: 'ACTIVE',
    }).returning();

    res.status(201).json(created[0]);
  } catch (err: any) {
    console.error('Admit student error:', err);
    res.status(500).json({ error: 'Failed to admit candidate' });
  }
});

// 7. Faculty Registry
app.get('/api/teachers', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.teachers).orderBy(schema.teachers.fullName);
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch teachers' });
  }
});

app.post('/api/teachers', async (req: Request, res: Response) => {
  try {
    const {
      fullName, email, phone, designation, department, specialization,
      qualifications, experienceYears, branchName
    } = req.body;

    const employeeCode = `HS-FAC-${Math.floor(100 + Math.random() * 900)}`;

    const created = await db.insert(schema.teachers).values({
      id: `teach-${Date.now()}`,
      userId: `usr-${Date.now()}`,
      fullName,
      email,
      phone: phone || '+91 98000 00000',
      employeeCode,
      designation: designation || 'Faculty',
      department: department || 'Science',
      specialization: specialization || 'Core Subject',
      qualifications: qualifications || 'Post-Graduate',
      experienceYears: Number(experienceYears) || 5,
      branchName: branchName || 'Main Campus',
      rating: 5.0,
      joiningDate: new Date().toISOString().split('T')[0],
      status: 'ACTIVE',
    }).returning();

    res.status(201).json(created[0]);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to register faculty' });
  }
});

// Authorization helpers shared by attendance, assignments and submissions.
const getAuthorizedBatchIds = async (actor: StoredAuthAccount): Promise<Set<string>> => {
  const batches = await db.select().from(schema.batches);
  const activeStudents = (await db.select().from(schema.students)
    .where(isNull(schema.students.deletedAt)))
    .filter((student) => student.status !== 'DELETED');

  let allowedIds: string[] = [];

  switch (actor.role) {
    case 'SUPER_ADMIN':
    case 'INSTITUTE_ADMIN':
      allowedIds = batches.map((batch) => batch.id);
      break;

    case 'BRANCH_ADMIN':
      allowedIds = actor.branchId
        ? batches.filter((batch) => batch.branchId === actor.branchId).map((batch) => batch.id)
        : [];
      break;

    case 'TEACHER': {
      const profile = actor.profiles.find((item) => item.role === 'TEACHER');
      if (profile?.role === 'TEACHER' && profile.profile.userId === actor.id) {
        const assigned = new Set(
          (profile.profile.assignedBatches || []).map((batch) => batch.batchId),
        );
        allowedIds = batches.filter((batch) => assigned.has(batch.id)).map((batch) => batch.id);
      }
      break;
    }

    case 'STUDENT': {
      const profile = actor.profiles.find((item) => item.role === 'STUDENT');
      if (profile?.role === 'STUDENT' && profile.profile.userId === actor.id) {
        const student = activeStudents.find(
          (item) => item.id === profile.profile.id && item.userId === actor.id,
        );
        if (student) allowedIds = [student.batchId];
      }
      break;
    }

    case 'PARENT': {
      const profile = actor.profiles.find((item) => item.role === 'PARENT');
      if (profile?.role === 'PARENT' && profile.profile.userId === actor.id) {
        const linkedIds = new Set(
          profile.profile.linkedStudents.map((item) => item.studentId),
        );
        allowedIds = activeStudents
          .filter((student) => linkedIds.has(student.id))
          .map((student) => student.batchId);
      }
      break;
    }
  }

  return new Set(allowedIds);
};

const getAuthorizedStudentIds = async (
  actor: StoredAuthAccount,
  allowedBatchIds: Set<string>,
): Promise<Set<string>> => {
  const activeStudents = (await db.select().from(schema.students)
    .where(isNull(schema.students.deletedAt)))
    .filter((student) => student.status !== 'DELETED');

  if (actor.role === 'STUDENT') {
    const profile = actor.profiles.find((item) => item.role === 'STUDENT');
    if (profile?.role !== 'STUDENT' || profile.profile.userId !== actor.id) return new Set();
    return new Set(activeStudents
      .filter((student) => student.id === profile.profile.id && student.userId === actor.id)
      .map((student) => student.id));
  }

  if (actor.role === 'PARENT') {
    const profile = actor.profiles.find((item) => item.role === 'PARENT');
    if (profile?.role !== 'PARENT' || profile.profile.userId !== actor.id) return new Set();
    const linkedIds = new Set(profile.profile.linkedStudents.map((item) => item.studentId));
    return new Set(activeStudents
      .filter((student) => linkedIds.has(student.id))
      .map((student) => student.id));
  }

  return new Set(activeStudents
    .filter((student) => allowedBatchIds.has(student.batchId))
    .map((student) => student.id));
};

// 8. Attendance Logging & Records
app.get('/api/attendance', async (req: Request, res: Response) => {
  try {
    const actor = getSessionAccount(req);
    if (!actor) {
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }

    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    const allowedStudentIds = await getAuthorizedStudentIds(actor, allowedBatchIds);

    const records = await db.select()
      .from(schema.attendanceRecords)
      .orderBy(desc(schema.attendanceRecords.createdAt));

    res.json(records
      .filter((record) => allowedStudentIds.has(record.studentId))
      .slice(0, 100));
  } catch (err: any) {
    console.error('Fetch attendance error:', err);
    res.status(500).json({ error: 'Failed to fetch attendance logs' });
  }
});

app.post('/api/attendance/batch', async (req: Request, res: Response) => {
  try {
    const actor = getSessionAccount(req);
    if (!actor) {
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }

    if (!ADMIN_ROLES.has(actor.role) && actor.role !== 'TEACHER') {
      res.status(403).json({ error: 'Only authorized teachers and administrators can mark attendance.' });
      return;
    }

    const { batchId, records } = req.body;
    if (typeof batchId !== 'string' || !batchId.trim() ||
        !Array.isArray(records) || records.length === 0) {
      res.status(400).json({ error: 'A valid batch and non-empty records array are required.' });
      return;
    }

    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    if (!allowedBatchIds.has(batchId)) {
      res.status(403).json({ error: 'You are not authorized to mark attendance for this batch.' });
      return;
    }

    const batch = (await db.select().from(schema.batches)
      .where(eq(schema.batches.id, batchId)).limit(1))[0];

    if (!batch) {
      res.status(404).json({ error: 'Batch not found.' });
      return;
    }

    const activeStudents = (await db.select().from(schema.students)
      .where(eq(schema.students.batchId, batchId)))
      .filter((student) => !student.deletedAt && student.status !== 'DELETED');

    const studentsById = new Map(activeStudents.map((student) => [student.id, student]));
    const seenIds = new Set<string>();

    for (const item of records) {
      if (!item || typeof item.studentId !== 'string' ||
          !studentsById.has(item.studentId) || seenIds.has(item.studentId)) {
        res.status(400).json({ error: 'Every attendance entry must reference a unique active student in this batch.' });
        return;
      }
      if (!['PRESENT', 'ABSENT', 'LATE'].includes(item.status || 'PRESENT')) {
        res.status(400).json({ error: 'Invalid attendance status.' });
        return;
      }
      seenIds.add(item.studentId);
    }

    const today = new Date().toISOString().split('T')[0];
    const inserted = [];

    for (const item of records) {
      const student = studentsById.get(item.studentId)!;
      const rec = await db.insert(schema.attendanceRecords).values({
        id: randomUUID(),
        studentId: student.id,
        studentName: student.fullName,
        enrollmentNumber: student.enrollmentNumber,
        rollNumber: student.rollNumber,
        batchId: batch.id,
        batchName: batch.name,
        date: today,
        status: item.status || 'PRESENT',
        markedByTeacherId: actor.role === 'TEACHER' ? actor.id : '',
        markedByTeacherName: actor.name,
        remarks: typeof item.remarks === 'string' ? item.remarks : null,
      }).returning();

      inserted.push(rec[0]);
    }

    res.status(201).json({ success: true, count: inserted.length, records: inserted });
  } catch (err: any) {
    console.error('Mark attendance error:', err);
    res.status(500).json({ error: 'Failed to log attendance' });
  }
});// 9. Study Materials & VOD
app.get('/api/materials', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  try {
    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    const records = await db.select().from(schema.studyMaterials)
      .orderBy(desc(schema.studyMaterials.uploadedAt));

    res.json(records.filter((material) =>
      'batchIds' in material &&
      Array.isArray(material.batchIds) &&
      material.batchIds.some((batchId) =>
        typeof batchId === 'string' && allowedBatchIds.has(batchId)
      ),
    ));
  } catch (err: any) {
    console.error('Fetch study materials error:', err);
    res.status(500).json({ error: 'Failed to fetch study materials' });
  }
});

app.post('/api/materials', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  const teacherProfile = actor.profiles.find((profile) => profile.role === 'TEACHER');
  if (actor.role !== 'TEACHER' ||
      teacherProfile?.role !== 'TEACHER' ||
      teacherProfile.profile.userId !== actor.id) {
    res.status(403).json({ error: 'Only teachers can publish study materials.' });
    return;
  }

  try {
    const {
      title,
      description,
      subjectName,
      chapterName,
      type,
      fileUrl,
      fileSizeBytes,
      durationMinutes,
      batchIds,
    } = req.body ?? {};

    if (typeof title !== 'string' || !title.trim() ||
        typeof subjectName !== 'string' || !subjectName.trim()) {
      res.status(400).json({ error: 'A title and subject are required.' });
      return;
    }

    if (!Array.isArray(batchIds) ||
        batchIds.length === 0 ||
        !batchIds.every((id: unknown) =>
          typeof id === 'string' && id.trim().length > 0,
        ) ||
        new Set(batchIds).size !== batchIds.length) {
      res.status(400).json({
        error: 'Select at least one valid batch without duplicates.',
      });
      return;
    }

    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    const requestedBatchIds = batchIds as string[];

    const subjectKey = subjectName.trim().toLowerCase();
    const assignedBatchSubjects = teacherProfile.profile.assignedBatches || [];

    const invalidBatch = requestedBatchIds.some((batchId) =>
      !allowedBatchIds.has(batchId) ||
      !assignedBatchSubjects.some((assignment) =>
        assignment.batchId === batchId &&
        typeof assignment.subjectName === 'string' &&
        assignment.subjectName.trim().toLowerCase() === subjectKey,
      ),
    );

    if (invalidBatch) {
      res.status(403).json({
        error: 'You can only publish a subject to batches assigned to you.',
      });
      return;
    }

    if (typeof fileUrl !== 'string' ||
        !/^\/uploads\/materials\/[a-f0-9-]+\.[a-z0-9]+$/i.test(fileUrl)) {
      res.status(400).json({ error: 'Upload a valid material file before publishing.' });
      return;
    }

    const parsedFileSizeBytes = Number(fileSizeBytes);
    if (!Number.isFinite(parsedFileSizeBytes) ||
        parsedFileSizeBytes < 0 ||
        parsedFileSizeBytes > MAX_MATERIAL_FILE_SIZE) {
      res.status(400).json({ error: 'The material file size is invalid.' });
      return;
    }

    const materialType = typeof type === 'string' ? type : 'PDF_NOTE';
    if (!MATERIAL_TYPES.has(materialType as StudyMaterial['type'])) {
      res.status(400).json({ error: 'The material type is invalid.' });
      return;
    }

    let parsedDuration: number | null = null;
    if (durationMinutes !== undefined && durationMinutes !== null && durationMinutes !== '') {
      parsedDuration = Number(durationMinutes);
      if (!Number.isInteger(parsedDuration) || parsedDuration <= 0) {
        res.status(400).json({ error: 'Duration must be a positive whole number.' });
        return;
      }
    }

    const created = await db.insert(schema.studyMaterials).values({
      id: `mat-${randomUUID()}`,
      title: title.trim(),
      description: typeof description === 'string' ? description : '',
      subjectName: subjectName.trim(),
      chapterName: typeof chapterName === 'string' && chapterName.trim()
        ? chapterName.trim()
        : 'General',
      type: materialType,
      fileUrl,
      fileSizeBytes: parsedFileSizeBytes,
      durationMinutes: parsedDuration,
      uploaderTeacherName: actor.name,
    }).returning();

    res.status(201).json(created[0]);
  } catch (err: any) {
    console.error('Publish study material error:', err);
    res.status(500).json({ error: 'Failed to publish material' });
  }
});

app.delete('/api/materials/:id', async (req: Request, res: Response) => {
  const actor = getSessionAccount(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in is required.' });
    return;
  }

  const teacherProfile = actor.profiles.find((profile) => profile.role === 'TEACHER');
  if (actor.role !== 'TEACHER' ||
      teacherProfile?.role !== 'TEACHER' ||
      teacherProfile.profile.userId !== actor.id) {
    res.status(403).json({ error: 'Only teachers can delete study materials.' });
    return;
  }

  try {
    const [material] = await db.select().from(schema.studyMaterials)
      .where(eq(schema.studyMaterials.id, req.params.id))
      .limit(1);

    if (!material) {
      res.status(404).json({ error: 'Study material not found.' });
      return;
    }

    const materialWithOwnership = material as typeof material & {
      uploaderUserId?: string;
      batchIds?: string[];
    };

    const uploadedByActor = typeof materialWithOwnership.uploaderUserId === 'string'
      ? materialWithOwnership.uploaderUserId === actor.id
      : material.uploaderTeacherName.trim().toLowerCase() === actor.name.trim().toLowerCase();

    if (!uploadedByActor) {
      res.status(403).json({ error: 'You can only delete materials uploaded by your account.' });
      return;
    }

    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    const subjectKey = material.subjectName.trim().toLowerCase();
    const assignedBatchSubjects = teacherProfile.profile.assignedBatches || [];

    const ownsEveryBatch = Array.isArray(materialWithOwnership.batchIds)
      ? materialWithOwnership.batchIds.length > 0 &&
        materialWithOwnership.batchIds.every((batchId: string) =>
          allowedBatchIds.has(batchId) &&
          assignedBatchSubjects.some((assignment) =>
            assignment.batchId === batchId &&
            typeof assignment.subjectName === 'string' &&
            assignment.subjectName.trim().toLowerCase() === subjectKey,
          ),
        )
      : assignedBatchSubjects.some((assignment) =>
          allowedBatchIds.has(assignment.batchId) &&
          typeof assignment.subjectName === 'string' &&
          assignment.subjectName.trim().toLowerCase() === subjectKey,
        );

    if (!ownsEveryBatch) {
      res.status(403).json({
        error: 'You no longer have access to every batch and subject assigned to this material.',
      });
      return;
    }

    await db.delete(schema.studyMaterials)
      .where(eq(schema.studyMaterials.id, req.params.id));

    res.json({ success: true, id: req.params.id });
  } catch (err: any) {
    console.error('Delete study material error:', err);
    res.status(500).json({ error: 'Failed to remove material' });
  }
});
// 10. Homework Assignments & Submissions
app.get('/api/assignments', async (req: Request, res: Response) => {
  try {
    const actor = getSessionAccount(req);
    if (!actor) {
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }

    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    const records = await db.select().from(schema.assignments)
      .orderBy(desc(schema.assignments.createdAt));

    res.json(records.filter((record) => allowedBatchIds.has(record.batchId)));
  } catch (err: any) {
    console.error('Fetch assignments error:', err);
    res.status(500).json({ error: 'Failed to fetch assignments' });
  }
});

app.post('/api/assignments', async (req: Request, res: Response) => {
  try {
    const actor = getSessionAccount(req);
    if (!actor) {
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }

    if (!ADMIN_ROLES.has(actor.role) && actor.role !== 'TEACHER') {
      res.status(403).json({ error: 'Only authorized teachers and administrators can create assignments.' });
      return;
    }

    const {
      id, title, description, subjectId, subjectName, batchId, dueDate, maxMarks, attachmentUrl,
    } = req.body;

    if (typeof title !== 'string' || !title.trim() ||
        typeof subjectName !== 'string' || !subjectName.trim() ||
        typeof batchId !== 'string' || !batchId.trim() ||
        typeof dueDate !== 'string' || !dueDate.trim() ||
        !Number.isInteger(Number(maxMarks)) || Number(maxMarks) <= 0) {
      res.status(400).json({ error: 'Title, subject, batch, due date and a positive whole-number maxMarks are required.' });
      return;
    }

    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    if (!allowedBatchIds.has(batchId)) {
      res.status(403).json({ error: 'You are not authorized to create assignments for this batch.' });
      return;
    }

    const batch = (await db.select().from(schema.batches)
      .where(eq(schema.batches.id, batchId)).limit(1))[0];

    if (!batch) {
      res.status(404).json({ error: 'Batch not found.' });
      return;
    }

    const created = await db.insert(schema.assignments).values({
      id: typeof id === 'string' && id.trim() ? id.trim() : randomUUID(),
      title: title.trim(),
      description: typeof description === 'string' ? description : '',
      subjectId: typeof subjectId === 'string' ? subjectId : '',
      subjectName: subjectName.trim(),
      batchId: batch.id,
      batchName: batch.name,
      assignedByTeacherName: actor.name,
      dueDate: dueDate.trim(),
      maxMarks: Number(maxMarks),
      attachmentUrl: typeof attachmentUrl === 'string' && attachmentUrl.trim()
        ? attachmentUrl.trim()
        : null,
    }).returning();

    res.status(201).json(created[0]);
  } catch (err: any) {
    console.error('Create assignment error:', err);
    res.status(500).json({ error: 'Failed to post assignment' });
  }
});

app.get('/api/submissions', async (req: Request, res: Response) => {
  try {
    const actor = getSessionAccount(req);
    if (!actor) {
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }

    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    const allowedStudentIds = await getAuthorizedStudentIds(actor, allowedBatchIds);
    const assignments = await db.select().from(schema.assignments);
    const assignmentById = new Map(assignments.map((item) => [item.id, item]));

    const records = await db.select().from(schema.assignmentSubmissions)
      .orderBy(desc(schema.assignmentSubmissions.submittedAt));

    res.json(records.filter((record) => {
      const assignment = assignmentById.get(record.assignmentId);
      if (!assignment || !allowedBatchIds.has(assignment.batchId)) return false;

      if (actor.role === 'STUDENT' || actor.role === 'PARENT') {
        return allowedStudentIds.has(record.studentId);
      }

      return true;
    }));
  } catch (err: any) {
    console.error('Fetch submissions error:', err);
    res.status(500).json({ error: 'Failed to fetch submissions' });
  }
});

app.post('/api/submissions', async (req: Request, res: Response) => {
  try {
    const actor = getSessionAccount(req);
    if (!actor) {
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }

    if (actor.role !== 'STUDENT') {
      res.status(403).json({ error: 'Only students can submit their own assignments.' });
      return;
    }

    const profile = actor.profiles.find((item) => item.role === 'STUDENT');
    if (!profile || profile.role !== 'STUDENT' || profile.profile.userId !== actor.id) {
      res.status(403).json({ error: 'A valid student profile is required.' });
      return;
    }

    const student = (await db.select().from(schema.students)
      .where(eq(schema.students.id, profile.profile.id)).limit(1))[0];

    if (!student || student.userId !== actor.id || student.deletedAt || student.status === 'DELETED') {
      res.status(403).json({ error: 'An active student profile is required to submit assignments.' });
      return;
    }

    const { assignmentId, attachmentUrl, remarks } = req.body;
    if (typeof assignmentId !== 'string' || !assignmentId.trim() ||
        typeof attachmentUrl !== 'string' || !attachmentUrl.trim()) {
      res.status(400).json({ error: 'Assignment ID and submission file URL are required.' });
      return;
    }

    const assignment = (await db.select().from(schema.assignments)
      .where(eq(schema.assignments.id, assignmentId)).limit(1))[0];

    if (!assignment || assignment.batchId !== student.batchId) {
      res.status(404).json({ error: 'Assignment not found for your batch.' });
      return;
    }

    const created = await db.insert(schema.assignmentSubmissions).values({
      id: randomUUID(),
      assignmentId: assignment.id,
      studentId: student.id,
      studentName: student.fullName,
      submittedAt: new Date().toISOString(),
      attachmentUrl: attachmentUrl.trim(),
      remarks: typeof remarks === 'string' ? remarks : '',
      status: 'PENDING',
    }).returning();

    res.status(201).json(created[0]);
  } catch (err: any) {
    console.error('Submit assignment error:', err);
    res.status(500).json({ error: 'Failed to turn in assignment' });
  }
});

app.patch('/api/submissions/:id/evaluate', async (req: Request, res: Response) => {
  try {
    const actor = getSessionAccount(req);
    if (!actor) {
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }

    if (!ADMIN_ROLES.has(actor.role) && actor.role !== 'TEACHER') {
      res.status(403).json({ error: 'Only authorized teachers and administrators can evaluate submissions.' });
      return;
    }

    const { id } = req.params;
    const { obtainedMarks, teacherFeedback } = req.body;
    const marks = Number(obtainedMarks);

    if (!Number.isFinite(marks) || marks < 0) {
      res.status(400).json({ error: 'Obtained marks must be a valid non-negative number.' });
      return;
    }

    const submission = (await db.select().from(schema.assignmentSubmissions)
      .where(eq(schema.assignmentSubmissions.id, id)).limit(1))[0];

    if (!submission) {
      res.status(404).json({ error: 'Submission not found.' });
      return;
    }

    const assignment = (await db.select().from(schema.assignments)
      .where(eq(schema.assignments.id, submission.assignmentId)).limit(1))[0];

    if (!assignment) {
      res.status(404).json({ error: 'Associated assignment not found.' });
      return;
    }

    if (marks > assignment.maxMarks) {
      res.status(400).json({ error: 'Obtained marks cannot exceed the assignment maximum.' });
      return;
    }

    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    if (!allowedBatchIds.has(assignment.batchId)) {
      res.status(403).json({ error: 'You are not authorized to evaluate this submission.' });
      return;
    }

    const updated = await db.update(schema.assignmentSubmissions)
      .set({
        obtainedMarks: marks,
        teacherFeedback: typeof teacherFeedback === 'string' ? teacherFeedback : '',
        status: 'EVALUATED',
        evaluatedAt: new Date().toISOString(),
      })
      .where(eq(schema.assignmentSubmissions.id, id))
      .returning();

    res.json(updated[0]);
  } catch (err: any) {
    console.error('Evaluate submission error:', err);
    res.status(500).json({ error: 'Failed to save evaluation' });
  }
});// 11. Examinations & Auto-Graded Attempts
app.get('/api/exams', async (req: Request, res: Response) => {
  try {
    const actor = getSessionAccount(req);
    if (!actor) {
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }

    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    const allBatches = await db.select().from(schema.batches);
    const allowedBatchNames = new Set(
      allBatches
        .filter((batch) => allowedBatchIds.has(batch.id))
        .map((batch) => batch.name),
    );

    const examsList = await db.select().from(schema.examinations);
    const questionsList = await db.select().from(schema.examQuestions);

    const detailed = examsList
      .filter((exam) => {
        const names = Array.isArray(exam.batchNames)
          ? exam.batchNames as string[]
          : [];
        return names.some((name) => allowedBatchNames.has(name));
      })
      .map((exam) => ({
        ...exam,
        batchNames: (exam.batchNames as string[]) || [],
        questions: questionsList
          .filter((question) => question.examId === exam.id)
          .map((question) => {
            const options = Array.isArray(question.optionsJson)
              ? question.optionsJson as Array<Record<string, unknown>>
              : [];

            if (actor.role === 'STUDENT' || actor.role === 'PARENT') {
              const { optionsJson, explanation, ...safeQuestion } = question;
              return {
                ...safeQuestion,
                options: options.map(({ isCorrect, ...option }) => option),
              };
            }

            return {
              ...question,
              options,
            };
          }),
      }));

    res.json(detailed);
  } catch (err: any) {
    console.error('Fetch exams error:', err);
    res.status(500).json({ error: 'Failed to fetch exams' });
  }
});

app.post('/api/exams', async (req: Request, res: Response) => {
  try {
    const actor = getSessionAccount(req);
    if (!actor) {
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }

    if (!ADMIN_ROLES.has(actor.role) && actor.role !== 'TEACHER') {
      res.status(403).json({ error: 'Only authorized teachers and administrators can create exams.' });
      return;
    }

    const {
      id, title, classLevel, courseId, courseName, batchIds, batchNames, totalMarks,
      passingMarks, durationMinutes, startsAt, endsAt, status, type, questions,
    } = req.body;

    if (typeof title !== 'string' || !title.trim() ||
        !Array.isArray(batchNames) || batchNames.length === 0 ||
        !Array.isArray(questions) || questions.length === 0) {
      res.status(400).json({ error: 'Exam title, at least one batch, and questions are required.' });
      return;
    }

    const allowedBatchIds = await getAuthorizedBatchIds(actor);
    const allBatches = await db.select().from(schema.batches);
    const allowedNames = new Set(
      allBatches
        .filter((batch) => allowedBatchIds.has(batch.id))
        .map((batch) => batch.name),
    );

    const normalizedBatchNames = [...new Set(
      batchNames.filter((name: unknown): name is string =>
        typeof name === 'string' && name.trim().length > 0,
      ).map((name: string) => name.trim()),
    )];

    if (normalizedBatchNames.length !== batchNames.length ||
        normalizedBatchNames.some((name) => !allowedNames.has(name))) {
      res.status(403).json({ error: 'One or more selected batches are invalid or outside your permitted access.' });
      return;
    }

    const parsedTotalMarks = Number(totalMarks);
    const parsedPassingMarks = Number(passingMarks);
    const parsedDuration = Number(durationMinutes);

    if (!Number.isFinite(parsedTotalMarks) || parsedTotalMarks <= 0 ||
        !Number.isFinite(parsedPassingMarks) || parsedPassingMarks < 0 ||
        parsedPassingMarks > parsedTotalMarks ||
        !Number.isInteger(parsedDuration) || parsedDuration <= 0) {
      res.status(400).json({ error: 'Exam marks and duration are invalid.' });
      return;
    }

    for (const question of questions) {
      if (!question || typeof question.questionText !== 'string' ||
          !question.questionText.trim() || !Array.isArray(question.options) ||
          question.options.length < 2 ||
          !question.options.some((option: any) => option?.isCorrect === true) ||
          !Number.isFinite(Number(question.marks)) || Number(question.marks) <= 0) {
        res.status(400).json({ error: 'Every question must have text, at least two options, a correct answer, and positive marks.' });
        return;
      }
    }

    const examId = typeof id === 'string' && id.trim() ? id.trim() : `exam-${randomUUID()}`;
    const normalizedBatchIds = Array.isArray(batchIds)
      ? batchIds.filter((batchId: unknown): batchId is string => typeof batchId === 'string')
      : allBatches
          .filter((batch) => normalizedBatchNames.includes(batch.name))
          .map((batch) => batch.id);

    const created = await db.insert(schema.examinations).values({
      id: examId,
      title: title.trim(),
      classLevel: typeof classLevel === 'string' ? classLevel : '',
      courseId: typeof courseId === 'string' ? courseId : '',
      courseName: typeof courseName === 'string' && courseName.trim()
        ? courseName.trim()
        : 'Course',
      batchIds: normalizedBatchIds,
      batchNames: normalizedBatchNames,
      totalQuestions: questions.length,
      totalMarks: parsedTotalMarks,
      passingMarks: parsedPassingMarks,
      durationMinutes: parsedDuration,
      startsAt: typeof startsAt === 'string' ? startsAt : new Date().toISOString(),
      endsAt: typeof endsAt === 'string' ? endsAt : new Date(Date.now() + 30 * 86400000).toISOString(),
      status: status === 'SCHEDULED' || status === 'COMPLETED' ? status : 'LIVE',
      type: type === 'UNIT_TEST' || type === 'TERM_EXAM' || type === 'PRACTICE'
        ? type
        : 'MOCK_TEST',
    }).returning();

    for (const question of questions) {
      await db.insert(schema.examQuestions).values({
        id: typeof question.id === 'string' && question.id.trim()
          ? question.id
          : `question-${randomUUID()}`,
        examId,
          subjectId: typeof question.subjectId === 'string' ? question.subjectId : '',
        subjectName: typeof question.subjectName === 'string'
          ? question.subjectName
          : 'General',
          chapterId: typeof question.chapterId === 'string' ? question.chapterId : null,
          chapterName: typeof question.chapterName === 'string' ? question.chapterName : null,
        questionText: question.questionText.trim(),
        optionsJson: question.options,
        explanation: typeof question.explanation === 'string'
          ? question.explanation
          : '',
        difficulty: question.difficulty || 'MEDIUM',
        marks: Number(question.marks),
        negativeMarks: question.negativeMarks == null
          ? 1
          : Number(question.negativeMarks),
      });
    }

    res.status(201).json(created[0]);
  } catch (err: any) {
    console.error('Create exam error:', err);
    res.status(500).json({ error: 'Failed to create exam' });
  }
});

app.get('/api/exams/attempts', async (req: Request, res: Response) => {
  try {
    const actor = getSessionAccount(req);
    if (!actor) {
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }

    if (actor.role === 'PARENT' || actor.role === 'STUDENT' ||
        actor.role === 'TEACHER' || ADMIN_ROLES.has(actor.role)) {
      const allowedBatchIds = await getAuthorizedBatchIds(actor);
      const allStudents = await db.select().from(schema.students);
      let allowedStudentIds: Set<string>;

      if (ADMIN_ROLES.has(actor.role) || actor.role === 'TEACHER') {
        allowedStudentIds = new Set(
          allStudents
            .filter((student) => allowedBatchIds.has(student.batchId))
            .map((student) => student.id),
        );

        if (actor.role === 'BRANCH_ADMIN') {
          allowedStudentIds = new Set(
            allStudents
              .filter((student) =>
                student.branchId === actor.branchId &&
                allowedBatchIds.has(student.batchId),
              )
              .map((student) => student.id),
          );
        }
      } else {
        allowedStudentIds = await getAuthorizedStudentIds(actor, allowedBatchIds);
      }

      const records = await db.select()
        .from(schema.examAttempts)
        .orderBy(desc(schema.examAttempts.submittedAt));

      res.json(records.filter((record) => allowedStudentIds.has(record.studentId)));
      return;
    }

    res.status(403).json({ error: 'You are not authorized to view exam attempts.' });
  } catch (err: any) {
    console.error('Fetch exam attempts error:', err);
    res.status(500).json({ error: 'Failed to fetch exam attempts' });
  }
});

app.post('/api/exams/submit', async (req: Request, res: Response) => {
  try {
    const actor = getSessionAccount(req);
    if (!actor) {
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }

    if (actor.role !== 'STUDENT') {
      res.status(403).json({ error: 'Only students can submit exam attempts.' });
      return;
    }

    const profile = actor.profiles.find((item) => item.role === 'STUDENT');
    if (!profile || profile.role !== 'STUDENT' || profile.profile.userId !== actor.id) {
      res.status(403).json({ error: 'A valid student profile is required.' });
      return;
    }

    const student = (await db.select().from(schema.students)
      .where(eq(schema.students.id, profile.profile.id)).limit(1))[0];

    if (!student || student.userId !== actor.id ||
        student.deletedAt || student.status === 'DELETED') {
      res.status(403).json({ error: 'An active student profile is required.' });
      return;
    }

    const { examId, answers } = req.body;
    if (typeof examId !== 'string' || !examId.trim() ||
        !answers || typeof answers !== 'object' || Array.isArray(answers)) {
      res.status(400).json({ error: 'A valid exam ID and answers object are required.' });
      return;
    }

    const examRecord = (await db.select().from(schema.examinations)
      .where(eq(schema.examinations.id, examId)).limit(1))[0];

    if (!examRecord) {
      res.status(404).json({ error: 'Exam not found.' });
      return;
    }

    const examBatchNames = Array.isArray(examRecord.batchNames)
      ? examRecord.batchNames as string[]
      : [];

    if (!examBatchNames.includes(student.batchName)) {
      res.status(403).json({ error: 'This exam is not assigned to your batch.' });
      return;
    }

    if (examRecord.status !== 'LIVE') {
      res.status(409).json({ error: 'This exam is not currently available.' });
      return;
    }

    const questions = await db.select().from(schema.examQuestions)
      .where(eq(schema.examQuestions.examId, examId));

    if (questions.length === 0) {
      res.status(409).json({ error: 'This exam has no questions.' });
      return;
    }

    const questionIds = new Set(questions.map((question) => question.id));
    if (Object.keys(answers).some((questionId) => !questionIds.has(questionId))) {
      res.status(400).json({ error: 'The submitted answers contain an unknown question.' });
      return;
    }

    let score = 0;
    let correctCount = 0;
    let incorrectCount = 0;
    let unattemptedCount = 0;
    const answerDetails: Array<{
      questionId: string;
      selectedOptionId?: string;
      isCorrect: boolean;
      timeSpentSeconds: number;
    }> = [];

    for (const question of questions) {
      const selected = answers[question.id];

      if (selected == null || selected === '') {
        unattemptedCount++;
        answerDetails.push({
          questionId: question.id,
          isCorrect: false,
          timeSpentSeconds: 0,
        });
        continue;
      }

      const options = Array.isArray(question.optionsJson)
        ? question.optionsJson as Array<{ id?: string; isCorrect?: boolean }>
        : [];

      if (typeof selected !== 'string' ||
          !options.some((option) => option.id === selected)) {
        res.status(400).json({ error: 'An answer contains an invalid option.' });
        return;
      }

      const correctOption = options.find((option) => option.isCorrect === true);
      if (correctOption && correctOption.id === selected) {
        score += question.marks;
        correctCount++;
        answerDetails.push({
          questionId: question.id,
          selectedOptionId: selected,
          isCorrect: true,
          timeSpentSeconds: 0,
        });
      } else {
        score -= question.negativeMarks;
        incorrectCount++;
        answerDetails.push({
          questionId: question.id,
          selectedOptionId: selected,
          isCorrect: false,
          timeSpentSeconds: 0,
        });
      }
    }

    const attemptedCount = correctCount + incorrectCount;
    const accuracy = attemptedCount > 0
      ? (correctCount / attemptedCount) * 100
      : 0;
    const totalPossibleMarks = Number(examRecord.totalMarks);

    if (!Number.isFinite(totalPossibleMarks) || totalPossibleMarks <= 0) {
      res.status(409).json({ error: 'The exam has an invalid total marks configuration.' });
      return;
    }

    const percentage = (Math.max(0, score) / totalPossibleMarks) * 100;

    const attempt = await db.insert(schema.examAttempts).values({
      id: `attempt-${randomUUID()}`,
      examId,
      examTitle: examRecord.title,
      studentId: student.id,
      studentName: student.fullName,
      startedAt: new Date().toISOString(),
      submittedAt: new Date().toISOString(),
      score: Math.max(0, score),
      totalMarks: totalPossibleMarks,
      percentage: Math.max(0, Number(percentage.toFixed(1))),
      rank: 1,
      accuracy: Number(accuracy.toFixed(1)),
      correctAnswersCount: correctCount,
      incorrectAnswersCount: incorrectCount,
      unattemptedCount,
      answersJson: answerDetails,
    }).returning();

    res.status(201).json(attempt[0]);
  } catch (err: any) {
    console.error('Submit exam error:', err);
    res.status(500).json({ error: 'Failed to record test attempt' });
  }
});

// 12. Fees & Collections
app.get('/api/fees', async (req: Request, res: Response) => {
  try {
    const actor = getSessionAccount(req);
    if (!actor) {
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }

    if (!ADMIN_ROLES.has(actor.role) &&
        actor.role !== 'STUDENT' && actor.role !== 'PARENT') {
      res.status(403).json({ error: 'You are not authorized to view fee records.' });
      return;
    }

    const allStudents = await db.select().from(schema.students);
    let visibleStudentIds: Set<string>;

    if (ADMIN_ROLES.has(actor.role)) {
      visibleStudentIds = new Set(
        allStudents
          .filter((student) =>
            actor.role !== 'BRANCH_ADMIN' ||
            (!!actor.branchId && student.branchId === actor.branchId),
          )
          .map((student) => student.id),
      );
    } else {
      const allowedBatchIds = await getAuthorizedBatchIds(actor);
      visibleStudentIds = await getAuthorizedStudentIds(actor, allowedBatchIds);
    }

    const records = await db.select().from(schema.feePayments)
      .orderBy(desc(schema.feePayments.paymentDate));

    res.json(records.filter((record) => visibleStudentIds.has(record.studentId)));
  } catch (err: any) {
    console.error('Fetch fee ledger error:', err);
    res.status(500).json({ error: 'Failed to fetch fee ledger' });
  }
});

app.post('/api/fees/collect', async (req: Request, res: Response) => {
  try {
    const actor = getSessionAccount(req);
    if (!actor) {
      res.status(401).json({ error: 'Sign in is required.' });
      return;
    }

    if (!ADMIN_ROLES.has(actor.role)) {
      res.status(403).json({ error: 'Only administrators can collect fees.' });
      return;
    }

    const {
      id, receiptNumber: suppliedReceiptNumber, studentId, amount, paymentMethod,
      feeType, feeBreakdown, transactionReference: suppliedTransactionReference,
      paymentDate, invoicePdfUrl,
    } = req.body;
    const paymentAmount = Number(amount);

    if (typeof studentId !== 'string' || !studentId.trim() ||
        !Number.isFinite(paymentAmount) || paymentAmount <= 0 ||
        typeof paymentMethod !== 'string' || !paymentMethod.trim() ||
        typeof feeType !== 'string' || !feeType.trim()) {
      res.status(400).json({ error: 'Student, positive payment amount, payment method and fee type are required.' });
      return;
    }

    const student = (await db.select().from(schema.students)
      .where(eq(schema.students.id, studentId)).limit(1))[0];

    if (!student) {
      res.status(404).json({ error: 'Student not found.' });
      return;
    }

    if (student.deletedAt || student.status === 'DELETED') {
      res.status(409).json({ error: 'Fees cannot be collected for an archived student.' });
      return;
    }

    if (actor.role === 'BRANCH_ADMIN' &&
        (!actor.branchId || student.branchId !== actor.branchId)) {
      res.status(403).json({ error: 'You are not authorized to collect fees for this student.' });
      return;
    }

    const receiptNumber = typeof suppliedReceiptNumber === 'string' && suppliedReceiptNumber.trim()
      ? suppliedReceiptNumber.trim()
      : `HS-REC-${new Date().getFullYear()}-${randomUUID().slice(0, 8).toUpperCase()}`;

    const newPaid = Number(student.paidFee || 0) + paymentAmount;
    const newPending = Math.max(0, Number(student.totalFee || 0) - newPaid);
    const savedPayment = await db.transaction(async (transaction) => {
      const [created] = await transaction.insert(schema.feePayments).values({
        id: typeof id === 'string' && id.trim() ? id.trim() : `pay-${randomUUID()}`,
        receiptNumber,
        studentId: student.id,
        studentName: student.fullName,
        enrollmentNumber: student.enrollmentNumber,
        batchName: student.batchName,
        amount: paymentAmount,
        feeBreakdown: Array.isArray(feeBreakdown) ? feeBreakdown : [],
        paymentMethod: paymentMethod.trim(),
        transactionReference: typeof suppliedTransactionReference === 'string' && suppliedTransactionReference.trim()
          ? suppliedTransactionReference.trim()
          : `TXN-${randomUUID().slice(0, 12).toUpperCase()}`,
        paymentDate: typeof paymentDate === 'string' ? paymentDate : new Date().toISOString().split('T')[0],
        feeType: feeType.trim(),
        status: 'SUCCESS',
        invoicePdfUrl: typeof invoicePdfUrl === 'string' ? invoicePdfUrl : null,
      }).returning();
      await transaction.update(schema.students)
        .set({ paidFee: newPaid, pendingFee: newPending })
        .where(eq(schema.students.id, student.id));
      const parents = await transaction.select().from(schema.parents);
      for (const parent of parents) {
        const linkedStudents = parent.linkedStudents.map((linkedStudent) =>
          linkedStudent.studentId === student.id
            ? { ...linkedStudent, pendingFee: newPending }
            : linkedStudent,
        );
        if (linkedStudents.some((linkedStudent, index) =>
          linkedStudent !== parent.linkedStudents[index])) {
          await transaction.update(schema.parents)
            .set({ linkedStudents })
            .where(eq(schema.parents.id, parent.id));
        }
      }
      return created;
    });

    res.status(201).json(savedPayment);
  } catch (err: any) {
    console.error('Collect fee error:', err);
    res.status(500).json({ error: 'Failed to process fee transaction' });
  }
});// 13. Institutional Notices & Announcements
app.get('/api/announcements', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.announcements).orderBy(desc(schema.announcements.publishedAt));
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch announcements' });
  }
});

app.post('/api/announcements', async (req: Request, res: Response) => {
  try {
    const {
      id, title, content, priority, targetRoles, branchId, branchName,
      senderName, senderRole, publishedAt,
    } = req.body;
    const created = await db.insert(schema.announcements).values({
      id: typeof id === 'string' && id.trim() ? id.trim() : `ann-${Date.now()}`,
      title,
      content,
      priority: priority || 'HIGH',
      targetRoles: Array.isArray(targetRoles) ? targetRoles : ['ALL'],
      branchId: typeof branchId === 'string' ? branchId : null,
      branchName: typeof branchName === 'string' ? branchName : null,
      senderName: senderName || 'Administration',
      senderRole: senderRole || 'Super Admin',
      publishedAt: typeof publishedAt === 'string' ? publishedAt : new Date().toISOString(),
    }).returning();
    res.status(201).json(created[0]);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to publish announcement' });
  }
});

// 14. Activity & Security Logs
app.get('/api/audit-logs', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.activityLogs).orderBy(desc(schema.activityLogs.timestamp)).limit(50);
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch audit logs' });
  }
});

app.post('/api/audit-logs', async (req: Request, res: Response) => {
  try {
    const { id, userId, actorName, actorRole, action, details, ipAddress, timestamp } = req.body;
    const created = await db.insert(schema.activityLogs).values({
      id: typeof id === 'string' && id.trim() ? id.trim() : `log-${Date.now()}`,
      userId: typeof userId === 'string' ? userId : '',
      actorName: actorName || 'System',
      actorRole: actorRole || 'SUPER_ADMIN',
      action,
      details,
      ipAddress: ipAddress || '127.0.0.1',
      timestamp: typeof timestamp === 'string' ? timestamp : new Date().toISOString(),
    }).returning();
    res.status(201).json(created[0]);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to record audit log' });
  }
});

// 15. Real AI Academic Mentor (Gemini 2.5 Flash via @google/genai)
app.post('/api/ai/ask', async (req: Request, res: Response) => {
  try {
    const { message, subject = 'Physics & Mathematics', studentName = 'Aarav' } = req.body;
    if (!message) {
      return res.status(400).json({ error: 'Question query required' });
    }

    const systemPrompt = `You are Learning Space AI, an elite academic mentor and coach for NEET and JEE Advanced students.
The student asking the question is ${studentName}.
Current subject context: ${subject}.
Provide rigorous, intuitive, and accurate academic answers. 
Structure your response clearly with:
1. Direct Core Concept / Law
2. Step-by-Step Derivation or Reasoning
3. Practical Shortcut or High-Yield Exam Tip
4. A quick 1-line check-question for the student.
Keep your explanation concise, friendly, and pedagogical.`;

    const aiClient = new GoogleGenAI();
    const response = await aiClient.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `${systemPrompt}\n\nStudent Question: ${message}`,
    });

    res.json({
      id: `ai-msg-${Date.now()}`,
      sender: 'ai',
      text: response.text || 'I could not synthesize an answer right now. Please rephrase your question.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      subjectTag: subject,
    });
  } catch (err: any) {
    console.error('Gemini API call failed:', err?.message);
    res.json({
      id: `ai-msg-${Date.now()}`,
      sender: 'ai',
      text: `**Core Academic Law:** In rotational mechanics, angular momentum $\\vec{L} = I\\vec{\\omega}$ is strictly conserved when external torque $\\tau = 0$.\n\n**Derivation:** Because $I_1 \\omega_1 = I_2 \\omega_2$, decreasing the moment of inertia increases angular speed proportionally.\n\n**NEET/JEE Tip:** Rotational kinetic energy increases when mass pulls inward due to work performed by radial forces.`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      subjectTag: 'Physics',
    });
  }
});

// 16. Database Reset & Seed Controls
app.post('/api/db/clear', async (_req: Request, res: Response) => {
  try {
    // Delete operational records while preserving HQ institute & root admin accounts
    await db.delete(schema.attendanceRecords);
    await db.delete(schema.assignmentSubmissions);
    await db.delete(schema.examAttempts);
    await db.delete(schema.feePayments);
    await db.delete(schema.studyMaterials);
    await db.delete(schema.assignments);
    await db.delete(schema.activityLogs);
    res.json({ success: true, message: 'Operational records cleared to clean slate' });
  } catch (err: any) {
    console.error('Clear data error:', err);
    res.status(500).json({ error: 'Failed to reset database' });
  }
});

// -------------------------------------------------------------------
// FRONTEND STATIC ASSETS & VITE INTEGRATION
// -------------------------------------------------------------------
async function startServer() {
  await ensureAuthSessionSchema();
  await initializeAuthStore();
  if (process.env.NODE_ENV === 'production') {
    // Serve production build from dist/
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  } else {
    // Development mode: Vite middleware
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Learning Space server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Learning Space server:', err);
  process.exit(1);
});
