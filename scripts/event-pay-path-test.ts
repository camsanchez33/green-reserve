// #750 (#755 review): where a right code on the players' pay link sends the player (lib/event-pay-path payPathOf).
// The server builds pay URLs from NEXT_PUBLIC_URL, which differs from the page's origin on a preview, on www and in
// local dev; the page must still go to the pay page there (by path, on its own origin), and never to anything that
// isn't our pay page. Pure, no database.
// Run: npx tsx scripts/event-pay-path-test.ts
import { readFileSync } from 'fs';
import { payPathOf } from '../src/lib/event-pay-path';

let failed = 0;
const check = (label: string, ok: boolean, extra?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && extra !== undefined ? `  ${JSON.stringify(extra)}` : ''}`); if (!ok) failed++; };

const PATH = '/pay/event/cm123?token=abc%2Fdef';
const preview = 'https://green-reserve-git-fix-750-cam.vercel.app';

check('same origin: the path and query', payPathOf(`https://greenreserve.app${PATH}`, 'https://greenreserve.app') === PATH);
check('a different origin (preview page, prod-built URL): still the path and query', payPathOf(`https://greenreserve.app${PATH}`, preview) === PATH, payPathOf(`https://greenreserve.app${PATH}`, preview));
check('www page, bare-domain URL: the path and query', payPathOf(`https://greenreserve.app${PATH}`, 'https://www.greenreserve.app') === PATH);
check('local dev page, prod-built URL: the path and query', payPathOf(`https://greenreserve.app${PATH}`, 'http://localhost:3000') === PATH);
check('a relative pay path: kept as it is', payPathOf(PATH, preview) === PATH);
check('a foreign host keeps only our path (the browser stays on the page’s origin)', payPathOf(`https://evil.example${PATH}`, preview) === PATH);
check('not the pay page: nothing', payPathOf('https://greenreserve.app/admin', preview) === undefined && payPathOf('/events/x/pay?token=t', preview) === undefined);
check('a path that climbs out of /pay/event/: nothing', payPathOf('/pay/event/../../admin', preview) === undefined);
check('a protocol-relative URL to another host: only our path, never "//host"', payPathOf(`//evil.example${PATH}`, preview) === PATH);
check('javascript: and data: URLs: nothing', payPathOf('javascript:alert(1)//pay/event/', preview) === undefined && payPathOf('data:text/html,/pay/event/', preview) === undefined);
check('not a string, or empty: nothing', [undefined, null, 42, {}, ''].every(v => payPathOf(v, preview) === undefined));
check('a broken base: nothing, no throw', payPathOf('/pay/event/x', 'not a url') === undefined);

const findMe = readFileSync('src/app/events/[id]/pay/FindMe.tsx', 'utf8');
check('the page uses this helper with its own origin as the base, and compares no origin itself',
  findMe.includes("from '@/lib/event-pay-path'") && findMe.includes('payPathOf(p.payUrl, window.location.origin)') && !/\.origin\s*===/.test(findMe) && !/function payPathOf/.test(findMe));

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
