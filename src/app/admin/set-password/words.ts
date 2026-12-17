// /admin/set-password (#769, Cam 2026-12-17): what the page says for the link it was opened with. A new person
// arriving from their setup email is greeted by name and told what happens next; a link that has expired, was
// already used or belongs to a turned-off login says so plainly and says who to ask (never a form that can't work).
// Pure, pinned by scripts/admin-team-test.ts. The answers come from POST /api/admin/set-password/check.

export type LinkKind = 'setup' | 'owner_reset' | null;
export type DeadWhy = 'expired' | 'used' | 'off' | 'bad';

/** What the check answered. 'unknown' = it couldn't be asked: the page shows the plain form, as it always did. */
export type LinkState =
  | { state: 'checking' | 'unknown' }
  | { state: 'ok'; kind: LinkKind; firstName: string; email: string; signInPath: string }
  | { state: 'dead'; why: DeadWhy; kind: LinkKind };

export function readCheck(data: unknown): LinkState {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const kind: LinkKind = d.kind === 'setup' || d.kind === 'owner_reset' ? d.kind : null;
  if (d.ok === true) return { state: 'ok', kind, firstName: String(d.firstName ?? ''), email: String(d.email ?? ''), signInPath: String(d.signInPath ?? '/admin') };
  if (d.ok === false && (d.why === 'expired' || d.why === 'used' || d.why === 'off' || d.why === 'bad')) return { state: 'dead', why: d.why, kind };
  return { state: 'unknown' };
}

/** The heading and line above the form. */
export function formIntro(link: LinkState, host: string): { title: string; body: string } {
  if (link.state === 'ok' && link.kind === 'setup') {
    return {
      title: link.firstName ? `Welcome, ${link.firstName}` : 'Welcome',
      body: `Choose a password for your GreenReserve admin login. Next you’ll sign in at ${host}${link.signInPath} with ${link.email}.`,
    };
  }
  if (link.state === 'ok' && link.kind === 'owner_reset') return { title: 'Set a new password', body: 'Your old password no longer works. Choose a new one for your GreenReserve admin login.' };
  return { title: 'Set your password', body: 'Choose a password for your GreenReserve admin account.' };
}

export type DeadEnd = { title: string; body: string; signIn: boolean; newLink: boolean };

/** A link that can't be used: what happened, and the way forward. */
export function deadEnd(why: DeadWhy, kind: LinkKind): DeadEnd {
  if (why === 'off') return { title: 'This login is turned off', body: 'Ask the owner to turn it back on. They can send you a new link after that.', signIn: false, newLink: false };
  if (kind === 'setup') {
    if (why === 'used') return { title: 'This setup link was already used', body: 'If you set your password, sign in. If a newer setup email reached you, use that one. Otherwise ask the person who added you to send it again.', signIn: true, newLink: false };
    return { title: 'This setup link has expired', body: 'Setup links work for 48 hours. Ask the person who added you to send it again from Team.', signIn: false, newLink: false };
  }
  if (why === 'used') return { title: 'This link was already used', body: 'Each link works once. If you set your password, sign in. Otherwise request a new link.', signIn: true, newLink: true };
  if (why === 'expired') return { title: 'This link has expired', body: 'Password links only work for a short time. Request a new one.', signIn: false, newLink: true };
  return { title: 'This link doesn’t work', body: 'Open the link in your newest email, or request a new one.', signIn: false, newLink: true };
}

/** A refusal from the set-password door itself (the link died between opening the page and pressing the button). */
export function whyRefused(status: number, error: unknown): DeadWhy | null {
  // Only the door's own "deactivated" answer. Any other 403 (a proxy, a firewall) is not a turned-off login.
  if (status === 403 && typeof error === 'string' && /deactivated/i.test(error)) return 'off';
  if (error === 'Token expired' || error === 'Invalid or expired token') return 'expired';
  if (error === 'Token already used or invalid') return 'used';
  if (status === 404) return 'bad';
  return null;
}
