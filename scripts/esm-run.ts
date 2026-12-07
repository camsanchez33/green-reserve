// Runs a script that imports @react-pdf/renderer. That package only loads as ESM (Next loads it that way; tsx's
// CommonJS cannot), so the entry is compiled with esbuild (packages external) under node_modules/.cache and run in a
// child Node process, output passed through. Returns the child's exit status.
import { mkdirSync, mkdtempSync, rmSync } from 'fs';
import { join, resolve } from 'path';
import { spawnSync } from 'child_process';
import { buildSync } from 'esbuild';

export function runBundled(entry: string): number {
  mkdirSync(resolve('node_modules/.cache'), { recursive: true });
  const dir = mkdtempSync(resolve('node_modules/.cache/esmrun-'));
  try {
    buildSync({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', packages: 'external', jsx: 'automatic', outfile: join(dir, 'run.mjs'), logLevel: 'silent', absWorkingDir: process.cwd() });
    const r = spawnSync(process.execPath, [join(dir, 'run.mjs')], { stdio: 'inherit', cwd: process.cwd(), env: process.env });
    return r.status ?? 1;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
