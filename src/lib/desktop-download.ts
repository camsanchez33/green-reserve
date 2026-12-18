// #802, Beast 2026-12-18 (decision card): computers get the Windows desktop app (docs/DESKTOP.md) as a real download,
// offered on setup's install screen on a Windows computer. Its installer is not signed yet (SmartScreen warns until
// Azure Artifact Signing is set up), so the option stays HIDDEN until both are true:
//   1. DESKTOP_DOWNLOAD_ON=1 is set in Vercel. Turn it on only once releases are signed (the Desktop apps run's summary
//      says whether each build was signed); it is the one switch, off by default.
//   2. The repo's latest PUBLISHED release (GitHub's /releases/latest never returns a draft or a pre-release) is a
//      desktop release (tag desktop-v*) carrying the dashboard installer GreenReserve_<version>_x64-setup.exe. The
//      link is that asset's own github.com download address, nothing else.
// The answer is kept for an hour per server instance (a failed look is kept for 5 minutes), so a page load never waits
// on GitHub more than once an hour; any failure means no download offered, and the browser's own install stays.
// The desktop app keeps its own cookies (docs/DESKTOP.md), so a computer that installs it finishes pairing inside it.

const REPO = 'camsanchez33/green-reserve';
const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const ASSET = /^GreenReserve_\d+\.\d+\.\d+_x64-setup\.exe$/;
const OK_FOR_MS = 60 * 60 * 1000;
const FAILED_FOR_MS = 5 * 60 * 1000;

export const desktopDownloadOn = () => process.env.DESKTOP_DOWNLOAD_ON === '1';

type Release = { draft?: unknown; prerelease?: unknown; tag_name?: unknown; assets?: unknown };

/** The Windows dashboard installer's download address in a GitHub release, or null. Pure, for the test. */
export function windowsInstallerFrom(r: Release | null | undefined): string | null {
  if (!r || typeof r !== 'object' || r.draft !== false || r.prerelease !== false) return null;
  if (typeof r.tag_name !== 'string' || !/^desktop-v\d+\.\d+\.\d+(-all)?$/.test(r.tag_name)) return null;
  if (!Array.isArray(r.assets)) return null;
  const prefix = `https://github.com/${REPO}/releases/download/${r.tag_name}/`;
  for (const a of r.assets as { name?: unknown; browser_download_url?: unknown }[]) {
    if (typeof a?.name !== 'string' || !ASSET.test(a.name)) continue;
    if (typeof a.browser_download_url === 'string' && a.browser_download_url === prefix + a.name) return a.browser_download_url;
  }
  return null;
}

let kept: { url: string | null; until: number } | null = null;

/** The Windows installer to offer, or null (switched off, no published release with it, or GitHub not reachable). */
export async function windowsInstallerUrl(now = Date.now()): Promise<string | null> {
  if (!desktopDownloadOn()) return null;
  if (kept && kept.until > now) return kept.url;
  let url: string | null = null;
  try {
    const r = await fetch(LATEST, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store', signal: AbortSignal.timeout(3000) });
    url = r.ok ? windowsInstallerFrom(await r.json()) : null;
  } catch (e) {
    console.error(JSON.stringify({ ev: 'desktop_download.lookup_fail', error: e instanceof Error ? e.message : String(e) }));
  }
  kept = { url, until: now + (url ? OK_FOR_MS : FAILED_FOR_MS) };
  return url;
}

/** Tests only. */
export function forgetDesktopDownload(): void { kept = null; }
