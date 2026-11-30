// SHELL-SPEED (Cam 2026-11-30): which dashboard paths wear the sidebar, and which tab each one lights.
// An ALLOW list on purpose: a new page under /dashboard stays outside the shell (as login, 2fa, forgot-password,
// reset-password, verify, onboarding, sign and the printable starter sheet are) until it is named here, so a
// signed-out page can never show the course's rail. src/middleware.ts is still what gates the session.
import type { OperatorNavKey } from '@/components/OperatorSidebar';

export type ShellPage = 'teesheet' | 'home' | 'money' | 'analytics' | 'members' | 'events' | 'schedules' | 'settings' | 'shop' | 'team' | 'golfer' | 'support';

const PAGES: Record<string, { page: ShellPage; nav: OperatorNavKey }> = {
  '': { page: 'teesheet', nav: 'teesheet' },
  home: { page: 'home', nav: 'home' },
  money: { page: 'money', nav: 'money' },
  analytics: { page: 'analytics', nav: 'analytics' },
  members: { page: 'members', nav: 'members' },
  events: { page: 'events', nav: 'events' },
  schedules: { page: 'schedules', nav: 'schedule' },
  settings: { page: 'settings', nav: 'settings' },
  shop: { page: 'shop', nav: 'shop' },
  team: { page: 'team', nav: 'team' },
  support: { page: 'support', nav: 'messages' },
};

/** The shell page and rail tab for a path, or null when the path has no sidebar. */
export function shellPathKey(pathname: string | null): { page: ShellPage; nav: OperatorNavKey } | null {
  if (!pathname) return null;
  const p = pathname.replace(/\/+$/, '');
  if (p === '/dashboard') return PAGES[''];
  const m = p.match(/^\/dashboard\/([^/]+)(\/[^/]+)?$/);
  if (!m) return null;
  // A golfer's record opens from the tee sheet, so the tee sheet stays lit.
  if (m[1] === 'golfers') return m[2] ? { page: 'golfer', nav: 'teesheet' } : null;
  if (m[2]) return null;
  return PAGES[m[1]] ?? null;
}
