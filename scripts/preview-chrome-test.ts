// The booking-page preview (/preview/<id>) shows only the course's own page: no GreenReserve nav or footer
// (Cam 2026-12-07).   npx tsx scripts/preview-chrome-test.ts
import { readFileSync } from 'fs';
import { isCourseWorld } from '../src/lib/booking-mode';
let failed = 0;
const check = (name: string, ok: boolean) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failed++; };
check('a preview page is a course page (no marketing nav)', isCourseWorld('/preview/abc'));
check('/preview alone is not', !isCourseWorld('/preview'));
check('a live course page still is', isCourseWorld('/courses/maple-run'));
const footer = readFileSync('src/components/Footer.tsx', 'utf8');
check('the footer returns nothing on a preview page', /if \(\/\^\\\/preview\\\/\[\^\/\]\+\/\.test\(pathname\)\) return null;/.test(footer));
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
