// #750 (the players' pay link, /events/[id]/pay FindMe): where a right code sends the player. The server builds each
// player's pay URL from NEXT_PUBLIC_URL, which is not the page's own origin on a preview, on www or in local dev, so
// the origin is never compared: only the path and query are kept, and only when the path is our own pay page. The
// browser then goes to that path on the origin it is already on, so nothing here can send a player off the site.
// Pure, no browser globals, so scripts/event-pay-path-test.ts runs it directly.

/** `/pay/event/<id>?token=…` from a pay URL (absolute on any origin, or relative), or undefined for anything else. */
export function payPathOf(url: unknown, base = 'http://localhost'): string | undefined {
  if (typeof url !== 'string' || !url) return undefined;
  try {
    const u = new URL(url, base);
    return u.pathname.startsWith('/pay/event/') ? `${u.pathname}${u.search}` : undefined;
  } catch { return undefined; }
}
