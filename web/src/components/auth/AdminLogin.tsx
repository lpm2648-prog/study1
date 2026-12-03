import React, { useEffect, useState } from 'react';
import type { LoginRole } from '../../auth/authClient';

interface AdminLoginProps {
  onSignIn: (role: LoginRole, loginId: string, password: string) => Promise<void>;
}

const LOGIN_ROLES: Array<{ value: LoginRole; label: string }> = [
  { value: 'SUPER_ADMIN', label: 'Super Admin' },
  { value: 'ADMIN', label: 'Admin' },
  { value: 'TEACHER', label: 'Teacher' },
  { value: 'STUDENT', label: 'Student' },
  { value: 'PARENT', label: 'Parent' },
];

export const AdminLogin: React.FC<AdminLoginProps> = ({ onSignIn }) => {
  const [role, setRole] = useState<LoginRole | ''>('');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [hasSuperAdmin, setHasSuperAdmin] = useState<boolean | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status')
      .then(async (response) => {
        const result: unknown = await response.json().catch(() => null);
        if (!response.ok) throw new Error('Could not check the account setup.');
        if (
          typeof result !== 'object' ||
          result === null ||
          !('superAdminConfigured' in result) ||
          typeof result.superAdminConfigured !== 'boolean'
        ) {
          throw new Error('The server returned an invalid account setup response.');
        }
        if (active) setHasSuperAdmin(result.superAdminConfigured);
      })
      .catch((error: unknown) => {
        if (active) setErrorMessage(error instanceof Error ? error.message : 'Could not reach the sign-in server.');
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage('');
    setIsSubmitting(true);
    try {
      if (!role) throw new Error('Choose your account type first.');
      await onSignIn(role, loginId.trim(), password);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Could not sign in.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-950 p-4">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 shadow-xl">
        <img
          src="/biology-by-amit-kumar.png"
          alt="BIOLOGY by Amit Kumar"
          className="mx-auto mb-8 h-12 w-auto max-w-[240px] object-contain"
        />
        <h1 className="text-xl font-bold text-center text-slate-900 dark:text-white">Sign in to Learning Space</h1>
        <p className="mt-2 text-sm text-center text-slate-500 dark:text-slate-400">
          Use the login ID and password provided by your institute.
        </p>

        <form onSubmit={handleSubmit} className="mt-7 space-y-4">
          <div>
            <label htmlFor="account-role" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
              Login as
            </label>
            <select
              id="account-role"
              required
              value={role}
              onChange={(event) => {
                setRole(event.target.value as LoginRole | '');
                setErrorMessage('');
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">Select role</option>
              {LOGIN_ROLES.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </div>

          {role && (
            <>
              <div>
            <label htmlFor="account-login-id" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
              Login ID
            </label>
            <input
              id="account-login-id"
              type="text"
              required
              autoComplete="username"
              value={loginId}
              onChange={(event) => setLoginId(event.target.value)}
              placeholder="Your institute login ID"
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
            />
              </div>

              <div>
            <label htmlFor="account-password" className="block text-sm font-medium text-slate-700 dark:text-slate-300">
              Password
            </label>
            <input
              id="account-password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500"
            />
              </div>
            </>
          )}

          {errorMessage && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">{errorMessage}</p>
          )}
          {hasSuperAdmin === false && (
            <p role="status" className="text-sm text-amber-700 dark:text-amber-300">
              Sign-in is not initialized. Set SUPER_ADMIN_LOGIN_ID and SUPER_ADMIN_PASSWORD in the server .env file, then restart.
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting || !role || hasSuperAdmin === false}
            className="w-full rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? 'Signing in...' : role ? `Sign in as ${LOGIN_ROLES.find((option) => option.value === role)?.label}` : 'Select a role'}
          </button>
        </form>
      </section>
    </main>
  );
};
