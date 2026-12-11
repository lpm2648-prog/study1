/**
 * Top bar with brand, role switcher, and profile actions.
 */

import type { FC } from 'react';
import { User } from '@highstudy/shared-types';
import { Sun, Moon, Bell, BookOpen, LogOut, HelpCircle } from 'lucide-react';

interface TopHeaderProps {
  currentUser: User;
  isDark: boolean;
  onToggleTheme: () => void;
  onSignOut: () => void;
  unreadAnnouncementsCount: number;
  onOpenAnnouncements: () => void;
  onOpenAiTutor: () => void;
  onOpenSupport: () => void;
  onOpenDataControls?: () => void;
}

export const TopHeader: FC<TopHeaderProps> = ({
  currentUser,
  isDark,
  onToggleTheme,
  onSignOut,
  unreadAnnouncementsCount,
  onOpenAnnouncements,
  onOpenAiTutor,
  onOpenSupport,
  onOpenDataControls,
}) => {
  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-6 px-6 py-3.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 transition-colors">
      {/* Brand */}
      <div className="flex items-center gap-4">
        <a href="#home" className="shrink-0" aria-label="BIOLOGY by Amit Kumar home">
          <img
            src="/biology-by-amit-kumar.png"
            alt="BIOLOGY by Amit Kumar"
            className="h-10 w-auto max-w-[200px] rounded-md object-contain"
          />
        </a>
      </div>

      {/* Zone 2: Role Switcher & Context Bar */}
      <div className="flex items-center gap-3">
        <span className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg whitespace-nowrap">
          {currentUser.role.replace('_', ' ')}
        </span>

        {currentUser.role === 'STUDENT' && (
          <button
            onClick={onOpenAiTutor}
            className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 rounded-lg transition-colors whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>AI Study Tutor</span>
          </button>
        )}
      </div>

      {/* Zone 3: Actions & Profile */}
      <div className="flex items-center gap-3 shrink-0">
        {['STUDENT', 'PARENT', 'TEACHER'].includes(currentUser.role) && (
          <button
            onClick={onOpenSupport}
            className="p-2 text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            title="Help & Support"
            aria-label="Help and support"
          >
            <HelpCircle className="h-4 w-4" />
          </button>
        )}
        <button
          onClick={onOpenAnnouncements}
          className="relative p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
          title="Announcements & Broadcasts"
        >
          <Bell className="w-4 h-4" />
          {unreadAnnouncementsCount > 0 && (
            <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-red-500" />
          )}
        </button>

        {onOpenDataControls && (
          <button
            onClick={onOpenDataControls}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            title="Database State: Clear all mock data or load sample institute data"
          >
            <span>Data Options</span>
          </button>
        )}

        <button
          onClick={onToggleTheme}
          className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
          title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label="Toggle theme"
        >
          {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
        </button>

        <button
          onClick={onSignOut}
          className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
          title="Sign out"
          aria-label="Sign out"
        >
          <LogOut className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2.5 pl-2 border-l border-slate-200 dark:border-slate-800">
          {currentUser.avatarUrl ? (
            <img
              src={currentUser.avatarUrl}
              alt={currentUser.name}
              className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700"
            />
          ) : (
            <div
              aria-hidden="true"
              className="w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center font-semibold"
            >
              {currentUser.name.trim().charAt(0).toUpperCase()}
            </div>
          )}
          <div className="hidden md:block text-left">
            <div className="text-xs font-semibold text-slate-900 dark:text-white leading-tight">
              {currentUser.name}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
              {currentUser.email}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};
