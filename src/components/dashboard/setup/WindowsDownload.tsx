'use client';
// Cam 2026-12-07: the Windows desktop app is the first way to install on a Windows computer. The installer's link
// lives here, in ONE place, so the next version is a one-line change.
import { LINK, PRIMARY } from '@/components/dashboard/settings/ui';

export const WINDOWS_DOWNLOAD_URL = 'https://github.com/camsanchez33/green-reserve/releases/latest/download/GreenReserve_0.1.0_x64-setup.exe';

export const WINDOWS_SAY = {
  button: 'Download for Windows',
  warning: 'Windows may say it protected your PC: press More info, then Run anyway.',
  steps: ['Open the file you downloaded.', 'Install the app.', 'Sign in.'],
  browserLink: 'Or install from your browser',
} as const;

export type InstallKind = 'windows' | 'computer' | 'tablet' | 'phone';
export const INSTALL_KIND_LABEL: Record<InstallKind, string> = { windows: 'Windows', computer: 'Mac or other computer', tablet: 'Tablet', phone: 'Phone' };
export const INSTALL_KINDS = Object.keys(INSTALL_KIND_LABEL) as InstallKind[];

/** The kind of device this browser is on; the first render (server) says computer so both sides agree. */
export function detectInstallKind(ua: string, maxTouchPoints: number): InstallKind {
  if (/iPhone|iPod/.test(ua) || (/Android/.test(ua) && /Mobile/.test(ua))) return 'phone';
  if (/iPad|Android/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1)) return 'tablet';
  if (/Windows/.test(ua)) return 'windows';
  return 'computer';
}

export function WindowsInstall({ browserOpen, onBrowser, children }: { browserOpen: boolean; onBrowser: () => void; children: React.ReactNode }) {
  return (
    <>
      <a href={WINDOWS_DOWNLOAD_URL} className={PRIMARY + ' inline-flex items-center'}>{WINDOWS_SAY.button}</a>
      <p className="mt-2 text-[13px] leading-snug text-ink-soft">{WINDOWS_SAY.warning}</p>
      <ol className="mt-2 pl-5 list-decimal flex flex-col gap-1 text-[13px] leading-snug text-ink-soft">{WINDOWS_SAY.steps.map(s => <li key={s}>{s}</li>)}</ol>
      <button type="button" className={LINK + ' mt-2 text-[12.5px] min-h-[44px]'} aria-expanded={browserOpen} onClick={onBrowser}>{WINDOWS_SAY.browserLink}</button>
      {browserOpen && children}
    </>
  );
}
