'use client';
// #794 (review of #798): where a dashboard page sends someone whose session ended (a 401). On a paired counter tablet
// that is its PIN pad, never the email sign-in page; anywhere else the sign-in page, as before. The page can't read the
// httpOnly device cookie, so it asks the pad (public, light, and it clears a dead device's cookies itself). If the pad
// can't be reached, the sign-in page, which middleware never redirects away from.
export async function signInPath(): Promise<string> {
  try {
    const r = await fetch('/api/counter/pad', { cache: 'no-store' });
    const d = r.ok ? await r.json() : null;
    if (d?.paired === true) return '/dashboard/counter';
  } catch { /* the sign-in page below */ }
  return '/dashboard/login';
}
