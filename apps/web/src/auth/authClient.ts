import type { AuthenticatedAccount, UserRole } from '@highstudy/shared-types';

export type LoginRole = 'SUPER_ADMIN' | 'ADMIN' | 'TEACHER' | 'STUDENT' | 'PARENT';

const USER_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'INSTITUTE_ADMIN',
  'BRANCH_ADMIN',
  'TEACHER',
  'STUDENT',
  'PARENT',
];

const isAuthenticatedAccount = (value: unknown): value is AuthenticatedAccount => {
  if (typeof value !== 'object' || value === null || !('user' in value) || !('profiles' in value)) {
    return false;
  }
  const account = value as { user: unknown; profiles: unknown };
  if (typeof account.user !== 'object' || account.user === null || !Array.isArray(account.profiles)) {
    return false;
  }
  const user = account.user as Record<string, unknown>;
  return typeof user.id === 'string' &&
    typeof user.loginId === 'string' &&
    typeof user.name === 'string' &&
    typeof user.email === 'string' &&
    typeof user.phone === 'string' &&
    typeof user.role === 'string' &&
    USER_ROLES.includes(user.role as UserRole) &&
    typeof user.isActive === 'boolean' &&
    typeof user.createdAt === 'string' &&
    typeof user.updatedAt === 'string' &&
    account.profiles.every((profile) =>
      typeof profile === 'object' &&
      profile !== null &&
      'role' in profile &&
      'profile' in profile &&
      typeof profile.profile === 'object' &&
      profile.profile !== null,
    );
};

const responseError = (payload: unknown, fallback: string): string =>
  typeof payload === 'object' &&
  payload !== null &&
  'error' in payload &&
  typeof payload.error === 'string'
    ? payload.error
    : fallback;

export const getAuthSession = async (): Promise<AuthenticatedAccount | null> => {
  const response = await fetch('/api/auth/session');
  const payload: unknown = await response.json().catch(() => null);
  if (response.status === 401) return null;
  if (!response.ok) {
    throw new Error(responseError(payload, `Could not restore sign-in (HTTP ${response.status}).`));
  }
  if (!isAuthenticatedAccount(payload)) throw new Error('The server returned an invalid sign-in session.');
  return payload;
};

export const signIn = async (role: LoginRole, loginId: string, password: string): Promise<AuthenticatedAccount> => {
  const response = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, loginId, password }),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(responseError(payload, `Sign-in failed (HTTP ${response.status}).`));
  }
  if (!isAuthenticatedAccount(payload)) throw new Error('The server returned invalid account data.');
  return payload;
};

export const signOut = async (): Promise<void> => {
  const response = await fetch('/api/auth/logout', { method: 'POST' });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(responseError(payload, `Sign-out failed (HTTP ${response.status}).`));
  }
};

export const requestPasswordReset = async (role: LoginRole, loginId: string): Promise<void> => {
  const response = await fetch('/api/auth/forgot-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, loginId }),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(responseError(payload, 'Could not request a password reset.'));
};

export const resetPassword = async (
  role: LoginRole,
  loginId: string,
  code: string,
  newPassword: string,
): Promise<void> => {
  const response = await fetch('/api/auth/reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, loginId, code, newPassword }),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(responseError(payload, 'Could not reset the password.'));
};
