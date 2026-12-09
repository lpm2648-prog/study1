/**
 * Learning Space Full-Stack Server
 * Runs Express on port 3000 with Cloud SQL PostgreSQL backend routes
 * and mounts Vite development middleware.
 */

import express, { Request, Response } from 'express';
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'crypto';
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
  StudentTeacherQuestion,
  StudyMaterial,
  User,
  UserRole,
} from '@highstudy/shared-types';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { db } from './src/db/index.ts';
import * as schema from './src/db/schema.ts';
import { eq, desc, gte, sql, isNull, isNotNull, and } from 'drizzle-orm';

dotenv.config();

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
  profiles: AuthProfile[];
}

interface AuthSession {
  accountId: string;
  expiresAt: number;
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

const authSessions = new Map<string, AuthSession>();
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

const getSessionAccount = (req: Request): StoredAuthAccount | undefined => {
  const cookie = req.headers.cookie?.split(';')
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${AUTH_SESSION_COOKIE}=`));
  const sessionId = cookie?.slice(AUTH_SESSION_COOKIE.length + 1);
  if (!sessionId) return undefined;
  const session = authSessions.get(sessionId);
  if (!session) return undefined;
  if (session.expiresAt <= Date.now()) {
    authSessions.delete(sessionId);
    return undefined;
  }
  return authAccounts.find((account) => account.id === session.accountId);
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
    typeof record.uploadedAt === 'string' &&
    typeof record.downloadCount === 'number' &&
    Number.isFinite(record.downloadCount);
};

const isErrorCode = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === code;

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

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// -------------------------------------------------------------------
// REST API ROUTES (/api/*)
// -------------------------------------------------------------------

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
    const sessionId = randomBytes(32).toString('hex');
    authSessions.set(sessionId, { accountId: account.id, expiresAt: now + AUTH_SESSION_TTL_MS });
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

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const cookie = req.headers.cookie?.split(';')
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${AUTH_SESSION_COOKIE}=`));
  const sessionId = cookie?.slice(AUTH_SESSION_COOKIE.length + 1);
  if (sessionId) authSessions.delete(sessionId);
  res.setHeader('Set-Cookie', `${AUTH_SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
  res.json({ success: true });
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
      profiles: payload.profiles,
    }, payload.password)));
    const updatedAccounts = [...authAccounts, ...created];
    await writeAuthAccounts(updatedAccounts);
    authAccounts = updatedAccounts;
    res.status(201).json(created.map(toAuthenticatedAccount));
  } catch (error) {
    console.error('Account creation failed:', error);
    res.status(500).json({ error: 'Could not create the requested accounts.' });
  }
});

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
  if (!studentId.trim()) {
    res.status(400).json({ error: 'A student ID is required.' });
    return;
  }

  try {
    const [student] = await db
      .select()
      .from(schema.students)
      .where(eq(schema.students.id, studentId))
      .limit(1);

    if (!student || (actor.role === 'BRANCH_ADMIN' &&
      (!actor.branchId || student.branchId !== actor.branchId))) {
      res.status(404).json({ error: 'Student not found in your branch.' });
      return;
    }

    if (student.deletedAt) {
      res.json({ success: true, alreadyArchived: true });
      return;
    }

    await db
      .update(schema.students)
      .set({ deletedAt: new Date() })
      .where(eq(schema.students.id, studentId));

    // Revoke active sessions without deleting the stored account or profile.
    for (const [sessionId, session] of authSessions) {
      if (session.accountId === student.userId) {
        authSessions.delete(sessionId);
      }
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Student archive failed:', error);
    res.status(500).json({ error: 'Could not archive the student.' });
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

  try {
    let records;
    if (actor.role === 'BRANCH_ADMIN') {
      const branchId = actor.branchId;
      if (!branchId) {
        res.status(403).json({ error: 'Your account is not assigned to a branch.' });
        return;
      }

      records = await db
        .select()
        .from(schema.students)
        .where(and(
          isNotNull(schema.students.deletedAt),
          eq(schema.students.branchId, branchId),
        ))
        .orderBy(desc(schema.students.deletedAt));
    } else {
      records = await db
        .select()
        .from(schema.students)
        .where(isNotNull(schema.students.deletedAt))
        .orderBy(desc(schema.students.deletedAt));
    }

    res.json(records);
  } catch (error) {
    console.error('Deleted student list failed:', error);
    res.status(500).json({ error: 'Could not fetch deleted students.' });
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

  const { studentId } = req.params;
  if (!studentId.trim()) {
    res.status(400).json({ error: 'A student ID is required.' });
    return;
  }

  try {
    const [student] = await db
      .select()
      .from(schema.students)
      .where(eq(schema.students.id, studentId))
      .limit(1);

    if (!student || (actor.role === 'BRANCH_ADMIN' &&
      (!actor.branchId || student.branchId !== actor.branchId))) {
      res.status(404).json({ error: 'Student not found in your branch.' });
      return;
    }

    if (!student.deletedAt) {
      res.json({ success: true, alreadyActive: true });
      return;
    }

    await db
      .update(schema.students)
      .set({ deletedAt: null })
      .where(eq(schema.students.id, studentId));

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
  try {
    await writeAuthAccounts(updatedAccounts);
    authAccounts = updatedAccounts;
    for (const [sessionId, session] of authSessions) {
      if (deletedAccountIds.includes(session.accountId)) authSessions.delete(sessionId);
    }
    res.json({ success: true });
  } catch (error) {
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
    res.status(400).json({ error: 'Student ID and a fee breakdown totaling ₹0 to ₹2,00,000 are required.' });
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
            pendingFee: Math.max(0, totalFee - profile.profile.paidFee),
          },
        };
      }
      if (profile.role === 'PARENT') {
        return {
          ...profile,
          profile: {
            ...profile.profile,
            linkedStudents: profile.profile.linkedStudents.map((student) => {
              return student.studentId === studentId
                ? {
                    ...student,
                    pendingFee: Math.max(0, totalFee - (studentProfile?.profile.paidFee || 0)),
                  }
                : student;
            }),
          },
        };
      }
      return profile;
    }),
  }));

  try {
    await writeAuthAccounts(updatedAccounts);
    authAccounts = updatedAccounts;
    res.json({ success: true });
  } catch (error) {
    console.error('Student fee update failed:', error);
    res.status(500).json({ error: 'Could not save the student fee.' });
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
  const { feeBreakdown, courseName, classLevel } = req.body as {
    feeBreakdown?: unknown;
    courseName?: unknown;
    classLevel?: unknown;
  };
  if (!courseId.trim() || !isFeeBreakdown(feeBreakdown) ||
    typeof courseName !== 'string' || !courseName.trim() ||
    (classLevel !== undefined && !isClassLevel(classLevel))) {
    res.status(400).json({ error: 'Course details and a valid fee breakdown are required.' });
    return;
  }
  const totalFee = feeBreakdown.reduce((sum, component) => sum + component.amount, 0);
  if (totalFee > 200000) {
    res.status(400).json({ error: 'Course fees cannot exceed ₹2,00,000.' });
    return;
  }

  const updatedFeesByStudentId = new Map<string, { pendingFee: number }>();
  for (const profile of authAccounts.flatMap((account) => account.profiles)) {
    if (profile.role === 'STUDENT' && profile.profile.courseId === courseId) {
      updatedFeesByStudentId.set(profile.profile.id, {
        pendingFee: Math.max(0, totalFee - profile.profile.paidFee),
      });
    }
  }
  const updatedAccounts = authAccounts.map((account) => ({
    ...account,
    profiles: account.profiles.map((profile): AuthProfile => {
      if (profile.role === 'STUDENT' && updatedFeesByStudentId.has(profile.profile.id)) {
        const fees = updatedFeesByStudentId.get(profile.profile.id)!;
        return {
          ...profile,
          profile: {
            ...profile.profile,
            courseName: courseName.trim(),
            classLevel: isClassLevel(classLevel) ? classLevel : profile.profile.classLevel,
            totalFee,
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

  try {
    await writeAuthAccounts(updatedAccounts);
    authAccounts = updatedAccounts;
    res.json({ success: true, updatedStudents: updatedFeesByStudentId.size });
  } catch (error) {
    console.error('Course fee update failed:', error);
    res.status(500).json({ error: 'Could not save course fee settings.' });
  }
});

app.get('/api/materials/shared', async (_req: Request, res: Response) => {
  try {
    res.json(await readSharedMaterials());
  } catch (error) {
    console.error('Failed to read shared study materials:', error);
    res.status(500).json({ error: 'Failed to load shared study materials.' });
  }
});

app.post('/api/materials/shared', async (req: Request, res: Response) => {
  const materials: unknown[] = Array.isArray(req.body) ? req.body : [req.body];
  if (!materials.every(isStudyMaterialRecord)) {
    res.status(400).json({ error: 'Study material details are invalid.' });
    return;
  }

  try {
    const incoming = materials as StudyMaterial[];
    const updated = await updateSharedMaterials((current) => {
      const incomingIds = new Set(incoming.map((material) => material.id));
      return [...incoming, ...current.filter((material) => !incomingIds.has(material.id))]
        .sort((left, right) => Date.parse(right.uploadedAt) - Date.parse(left.uploadedAt));
    });
    const updatedById = new Map(updated.map((material) => [material.id, material]));
    res.status(201).json(incoming.map((material) => updatedById.get(material.id)));
  } catch (error) {
    console.error('Failed to save shared study materials:', error);
    res.status(500).json({ error: 'Failed to save shared study materials.' });
  }
});

app.delete('/api/materials/shared/:id', async (req: Request, res: Response) => {
  try {
    const updated = await updateSharedMaterials((materials) =>
      materials.filter((material) => material.id !== req.params.id),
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
      db.select({ count: sql<number>`count(*)` }).from(schema.students),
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
    if (!req.is('application/octet-stream')) {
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
      res.status(400).json({ error: 'A file name is required for upload.' });
      return;
    }

    let originalName: string;
    try {
      originalName = decodeURIComponent(encodedName);
    } catch {
      res.status(400).json({ error: 'The uploaded file name is invalid.' });
      return;
    }

    const extension = path.extname(path.basename(originalName)).toLowerCase();
    if (!ALLOWED_MATERIAL_EXTENSIONS.has(extension)) {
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
  try {
    const { name, code, city, address, phone, email, branchAdminName } = req.body;
    if (!name || !code || !city) {
      return res.status(400).json({ error: 'Branch name, unique code, and city are required' });
    }

    const created = await db.insert(schema.branches).values({
      id: `branch-${Date.now()}`,
      instituteId: 'inst-001',
      name,
      code: code.toUpperCase(),
      city,
      address: address || `${city} Campus Center`,
      phone: phone || '+91 11 4920 8000',
      email: email || `branch.${code.toLowerCase()}@learning-space.edu`,
      branchAdminName: branchAdminName || 'Branch Administrator',
      activeRevenue: 0,
      isActive: true,
    }).returning();

    res.status(201).json(created[0]);
  } catch (err: any) {
    console.error('Create branch error:', err);
    res.status(500).json({ error: 'Failed to register branch' });
  }
});

app.delete('/api/branches/:id', async (req: Request, res: Response) => {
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
  try {
    const { name, code, targetExam, durationMonths, totalFee, description } = req.body;
    const created = await db.insert(schema.courses).values({
      id: `course-${Date.now()}`,
      name,
      code: (code || name.substring(0, 8)).toUpperCase(),
      targetExam: targetExam || 'Competitive Exam',
      durationMonths: Number(durationMonths) || 12,
      totalFee: Number(totalFee) || 120000,
      description: description || 'Comprehensive academic program',
      isActive: true,
    }).returning();
    res.status(201).json(created[0]);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to create course' });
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
    const { name, code, courseId, colorCode, iconName } = req.body;
    const created = await db.insert(schema.subjects).values({
      id: `subj-${Date.now()}`,
      name,
      code: (code || name.substring(0, 4)).toUpperCase(),
      courseId: courseId || 'course-01',
      colorCode: colorCode || '#2563EB',
      iconName: iconName || 'BookOpen',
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

app.get('/api/timetable', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.timetableSlots);
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch timetable' });
  }
});

// 5. Cohorts / Batches
app.get('/api/batches', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.batches).orderBy(schema.batches.createdAt);
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch cohorts' });
  }
});

app.post('/api/batches', async (req: Request, res: Response) => {
  try {
    const { name, code, branchId, branchName, courseId, courseName, roomNumber, timing, maxCapacity } = req.body;
    const created = await db.insert(schema.batches).values({
      id: `batch-${Date.now()}`,
      name,
      code: (code || `BT-${Date.now().toString().slice(-4)}`).toUpperCase(),
      branchId: branchId || 'branch-01',
      branchName: branchName || 'Main Campus',
      courseId: courseId || 'course-01',
      courseName: courseName || 'NEET Masterclass',
      roomNumber: roomNumber || 'Hall 101',
      timing: timing || '09:00 AM - 02:00 PM',
      maxCapacity: Number(maxCapacity) || 60,
      status: 'ONGOING',
    }).returning();
    res.status(201).json(created[0]);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to schedule batch' });
  }
});

// 6. Student Roster & Admissions
app.get('/api/students', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.students).where(isNull(schema.students.deletedAt)).orderBy(desc(schema.students.admissionDate));
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch student roster' });
  }
});

app.get('/api/students/me', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.students).limit(1);
    res.json(records[0] || null);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch student profile' });
  }
});

app.post('/api/students', async (req: Request, res: Response) => {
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
      branchId: branchId || 'branch-01',
      branchName: branchName || 'Main Campus',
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

// 8. Attendance Logging & Records
app.get('/api/attendance', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.attendanceRecords).orderBy(desc(schema.attendanceRecords.createdAt)).limit(100);
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch attendance logs' });
  }
});

app.post('/api/attendance/batch', async (req: Request, res: Response) => {
  try {
    const { batchId, batchName, records, markedByTeacherName } = req.body;
    if (!Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ error: 'Records array is required' });
    }

    const today = new Date().toISOString().split('T')[0];
    const inserted = [];

    for (const item of records) {
      const rec = await db.insert(schema.attendanceRecords).values({
        id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        studentId: item.studentId,
        studentName: item.studentName,
        rollNumber: item.roll || '01',
        batchId,
        batchName,
        date: today,
        status: item.status || 'PRESENT',
        markedByTeacherName: markedByTeacherName || 'Faculty',
        remarks: 'Biometric verified roll-call',
      }).returning();
      inserted.push(rec[0]);
    }

    res.status(201).json({ success: true, count: inserted.length, records: inserted });
  } catch (err: any) {
    console.error('Mark attendance error:', err);
    res.status(500).json({ error: 'Failed to log attendance' });
  }
});

// 9. Study Materials & VOD
app.get('/api/materials', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.studyMaterials).orderBy(desc(schema.studyMaterials.uploadedAt));
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch study materials' });
  }
});

app.post('/api/materials', async (req: Request, res: Response) => {
  try {
    const { title, description, subjectName, chapterName, type, fileUrl, fileSizeBytes, durationMinutes, uploaderTeacherName } = req.body;
    const parsedFileSizeBytes = Number(fileSizeBytes);
    const created = await db.insert(schema.studyMaterials).values({
      id: `mat-${Date.now()}`,
      title,
      description: description || '',
      subjectName,
      chapterName: chapterName || 'General',
      type: type || 'PDF_NOTE',
      fileUrl: fileUrl || 'https://cdn.learning-space.edu/materials/notes.pdf',
      fileSizeBytes: Number.isFinite(parsedFileSizeBytes) ? parsedFileSizeBytes : 4500000,
      durationMinutes: durationMinutes ? Number(durationMinutes) : null,
      uploaderTeacherName: uploaderTeacherName || 'Faculty',
    }).returning();
    res.status(201).json(created[0]);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to publish material' });
  }
});

app.delete('/api/materials/:id', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await db.delete(schema.studyMaterials).where(eq(schema.studyMaterials.id, id));
    res.json({ success: true, id });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to remove material' });
  }
});

// 10. Homework Assignments & Submissions
app.get('/api/assignments', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.assignments).orderBy(desc(schema.assignments.createdAt));
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch assignments' });
  }
});

app.post('/api/assignments', async (req: Request, res: Response) => {
  try {
    const { title, description, subjectName, batchId, batchName, assignedByTeacherName, dueDate, maxMarks } = req.body;
    const created = await db.insert(schema.assignments).values({
      id: `asn-${Date.now()}`,
      title,
      description: description || 'Complete all numerical exercises',
      subjectName,
      batchId: batchId || 'batch-01',
      batchName: batchName || 'Active Cohort',
      assignedByTeacherName: assignedByTeacherName || 'Faculty',
      dueDate: dueDate || new Date(Date.now() + 7 * 86400000).toISOString(),
      maxMarks: Number(maxMarks) || 50,
    }).returning();
    res.status(201).json(created[0]);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to post assignment' });
  }
});

app.get('/api/submissions', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.assignmentSubmissions).orderBy(desc(schema.assignmentSubmissions.submittedAt));
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch submissions' });
  }
});

app.post('/api/submissions', async (req: Request, res: Response) => {
  try {
    const { assignmentId, studentId, studentName, attachmentUrl, remarks } = req.body;
    const created = await db.insert(schema.assignmentSubmissions).values({
      id: `sub-${Date.now()}`,
      assignmentId,
      studentId,
      studentName,
      submittedAt: new Date().toISOString(),
      attachmentUrl: attachmentUrl || 'https://cdn.learning-space.edu/submissions/file.pdf',
      remarks: remarks || '',
      status: 'PENDING',
    }).returning();
    res.status(201).json(created[0]);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to turn in assignment' });
  }
});

app.patch('/api/submissions/:id/evaluate', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { obtainedMarks, teacherFeedback } = req.body;
    const updated = await db.update(schema.assignmentSubmissions)
      .set({
        obtainedMarks: Number(obtainedMarks),
        teacherFeedback,
        status: 'EVALUATED',
        evaluatedAt: new Date().toISOString(),
      })
      .where(eq(schema.assignmentSubmissions.id, id))
      .returning();
    res.json(updated[0]);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to save evaluation' });
  }
});

// 11. Examinations & Auto-Graded Attempts
app.get('/api/exams', async (_req: Request, res: Response) => {
  try {
    const examsList = await db.select().from(schema.examinations);
    const questionsList = await db.select().from(schema.examQuestions);

    const detailed = examsList.map((ex) => ({
      ...ex,
      batchNames: (ex.batchNames as any) || [],
      questions: questionsList
        .filter((q) => q.examId === ex.id)
        .map((q) => ({
          ...q,
          options: (q.optionsJson as any) || [],
        })),
    }));

    res.json(detailed);
  } catch (err: any) {
    console.error('Fetch exams error:', err);
    res.status(500).json({ error: 'Failed to fetch exams' });
  }
});

app.post('/api/exams', async (req: Request, res: Response) => {
  try {
    const { title, courseName, batchNames, totalQuestions, totalMarks, passingMarks, durationMinutes, questions } = req.body;
    const examId = `exam-${Date.now()}`;

    const created = await db.insert(schema.examinations).values({
      id: examId,
      title,
      courseName: courseName || 'NEET Masterclass',
      batchNames: Array.isArray(batchNames) ? batchNames : ['All Batches'],
      totalQuestions: Number(totalQuestions) || (questions?.length || 5),
      totalMarks: Number(totalMarks) || 20,
      passingMarks: Number(passingMarks) || 8,
      durationMinutes: Number(durationMinutes) || 45,
      startsAt: new Date().toISOString(),
      endsAt: new Date(Date.now() + 30 * 86400000).toISOString(),
      status: 'LIVE',
      type: 'MOCK_TEST',
    }).returning();

    if (Array.isArray(questions)) {
      for (const q of questions) {
        await db.insert(schema.examQuestions).values({
          id: typeof q.id === 'string' && q.id.trim()
            ? q.id
            : `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          examId,
          subjectName: q.subjectName || 'Physics',
          questionText: q.questionText,
          optionsJson: q.options,
          explanation: q.explanation || 'Verified answer explanation.',
          difficulty: q.difficulty || 'MEDIUM',
          marks: Number(q.marks) || 4,
          negativeMarks: q.negativeMarks == null ? 1 : Number(q.negativeMarks),
        });
      }
    }

    res.status(201).json(created[0]);
  } catch (err: any) {
    console.error('Create exam error:', err);
    res.status(500).json({ error: 'Failed to create exam' });
  }
});

app.get('/api/exams/attempts', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.examAttempts).orderBy(desc(schema.examAttempts.submittedAt));
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch exam attempts' });
  }
});

app.post('/api/exams/submit', async (req: Request, res: Response) => {
  try {
    const { examId, studentId, studentName, answers } = req.body;
    const questions = await db.select().from(schema.examQuestions).where(eq(schema.examQuestions.examId, examId));
    const examRecord = (await db.select().from(schema.examinations).where(eq(schema.examinations.id, examId)))[0];

    let score = 0;
    let correctCount = 0;
    let incorrectCount = 0;
    let unattemptedCount = 0;

    questions.forEach((q) => {
      const selected = answers?.[q.id];
      if (!selected) {
        unattemptedCount++;
        return;
      }
      const opts = (q.optionsJson as any[]) || [];
      const correctOpt = opts.find((opt) => opt.isCorrect);
      if (correctOpt && correctOpt.id === selected) {
        score += q.marks;
        correctCount++;
      } else {
        score -= q.negativeMarks;
        incorrectCount++;
      }
    });

    const attemptedCount = correctCount + incorrectCount;
    const accuracy = attemptedCount > 0 ? (correctCount / attemptedCount) * 100 : 0;
    const totalPossibleMarks = examRecord ? examRecord.totalMarks : 16;
    const percentage = (Math.max(0, score) / totalPossibleMarks) * 100;

    const attempt = await db.insert(schema.examAttempts).values({
      id: `attempt-${Date.now()}`,
      examId,
      examTitle: examRecord?.title || 'Diagnostic Test',
      studentId: studentId || 'stud-01',
      studentName: studentName || 'Aarav Sharma',
      startedAt: new Date(Date.now() - 40 * 60000).toISOString(),
      submittedAt: new Date().toISOString(),
      score: Math.max(0, score),
      totalMarks: totalPossibleMarks,
      percentage: Math.max(0, parseFloat(percentage.toFixed(1))),
      rank: 2,
      accuracy: parseFloat(accuracy.toFixed(1)),
      correctAnswersCount: correctCount,
      incorrectAnswersCount: incorrectCount,
      unattemptedCount,
      answersJson: answers || {},
    }).returning();

    res.status(201).json(attempt[0]);
  } catch (err: any) {
    console.error('Submit exam error:', err);
    res.status(500).json({ error: 'Failed to record test attempt' });
  }
});

// 12. Fees & Collections
app.get('/api/fees', async (_req: Request, res: Response) => {
  try {
    const records = await db.select().from(schema.feePayments).orderBy(desc(schema.feePayments.paymentDate));
    res.json(records);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch fee ledger' });
  }
});

app.post('/api/fees/collect', async (req: Request, res: Response) => {
  try {
    const { studentId, amount, paymentMethod, feeType } = req.body;
    const student = (await db.select().from(schema.students).where(eq(schema.students.id, studentId)))[0];

    const receiptNumber = `HS-REC-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const paymentAmount = Number(amount) || 25000;

    const record = await db.insert(schema.feePayments).values({
      id: `pay-${Date.now()}`,
      receiptNumber,
      studentId,
      studentName: student ? student.fullName : 'Student Candidate',
      enrollmentNumber: student ? student.enrollmentNumber : 'HS-2026-REG',
      batchName: student ? student.batchName : 'Main Cohort',
      amount: paymentAmount,
      paymentMethod: paymentMethod || 'UPI',
      transactionReference: `TXN-${Math.random().toString(36).substring(2, 10).toUpperCase()}`,
      paymentDate: new Date().toISOString().split('T')[0],
      feeType: feeType || 'INSTALLMENT',
      status: 'SUCCESS',
    }).returning();

    // Update student paid and pending balance in PostgreSQL
    if (student) {
      const newPaid = student.paidFee + paymentAmount;
      const newPending = Math.max(0, student.totalFee - newPaid);
      await db.update(schema.students)
        .set({ paidFee: newPaid, pendingFee: newPending })
        .where(eq(schema.students.id, studentId));
    }

    res.status(201).json(record[0]);
  } catch (err: any) {
    console.error('Collect fee error:', err);
    res.status(500).json({ error: 'Failed to process fee transaction' });
  }
});

// 13. Institutional Notices & Announcements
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
    const { title, content, priority, targetRoles, senderName, senderRole } = req.body;
    const created = await db.insert(schema.announcements).values({
      id: `ann-${Date.now()}`,
      title,
      content,
      priority: priority || 'HIGH',
      targetRoles: Array.isArray(targetRoles) ? targetRoles : ['ALL'],
      senderName: senderName || 'Administration',
      senderRole: senderRole || 'Super Admin',
      publishedAt: new Date().toISOString(),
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
    const { actorName, actorRole, action, details, ipAddress } = req.body;
    const created = await db.insert(schema.activityLogs).values({
      id: `log-${Date.now()}`,
      actorName: actorName || 'System',
      actorRole: actorRole || 'SUPER_ADMIN',
      action,
      details,
      ipAddress: ipAddress || '127.0.0.1',
      timestamp: new Date().toISOString(),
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
  await initializeAuthStore();
  app.use('/uploads/materials', express.static(MATERIAL_UPLOAD_DIR, {
    dotfiles: 'deny',
    fallthrough: false,
    index: false,
    maxAge: '1h',
  }));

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
