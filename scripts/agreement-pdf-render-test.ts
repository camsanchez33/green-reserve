// AGREEMENT-PDF (2026-12-07): signed-agreement PDFs never rendered in production ("Minified React error #31").
// Root cause: Next's App Router runs route code on its own compiled React (19.x) while @react-pdf/renderer is an
// external package that loads node_modules' React; with React 18 installed its reconciler refused the 19-style
// elements. The real PDF is rendered by agreement-pdf-render-run.ts through the same import the sign route uses.
// (The production-built proof — next build, next start, a route calling renderAgreementPdf — was run by hand at the
// fix; plain Node cannot show the bug, which only exists inside Next's bundle, so the React versions are pinned here.)
// No database. Run: npx tsx scripts/agreement-pdf-render-test.ts
import { readFileSync } from 'fs';
import { join } from 'path';
import { runBundled } from './esm-run';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const ver = (p: string) => JSON.parse(readFileSync(join(__dirname, '..', 'node_modules', p, 'package.json'), 'utf8')).version as string;

// next/dist/compiled/react has no version in its package.json; the build carries it as `exports.version`.
const nextReact = /exports\.version\s*=\s*"([^"]+)"/.exec(readFileSync(join(__dirname, '..', 'node_modules/next/dist/compiled/react/cjs/react.production.js'), 'utf8'))?.[1] ?? '';
const installed = ver('react');
ok('installed React is the same major as the React Next compiles into the server bundle', nextReact.split('.')[0] === installed.split('.')[0], { nextReact, installed });
ok('react-dom matches react', ver('react-dom') === installed, { dom: ver('react-dom'), installed });
const cfg = readFileSync(join(__dirname, '..', 'next.config.ts'), 'utf8');
ok('@react-pdf/renderer stays external (its own font/asset loading)', /serverExternalPackages:\s*\[[^\]]*'@react-pdf\/renderer'/.test(cfg));
ok('a real PDF renders from the route\'s import path', runBundled('scripts/agreement-pdf-render-run.ts') === 0);
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
