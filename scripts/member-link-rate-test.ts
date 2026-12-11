// Security lane 2026-11-10 (High): the member sign-in link sender is rate-limited and answers the same for members and
// non-members (the lookup and the send happen after the response). Run: npx tsx scripts/member-link-rate-test.ts
import { readFileSync } from 'fs';

let failed = 0;
const ok = (l: string, c: boolean) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failed++; };
const src = readFileSync('src/app/api/member/[courseSlug]/send-code/route.ts', 'utf8');
const post = src.slice(src.indexOf('export async function POST'));

ok('capped per connection, with a security event', /rateLimit\(`member-code:ip:\$\{evidentiaryIp\(req\)\}`, 10, 600\)/.test(post) && post.includes("kind: 'rate_limited', surface: 'member'"));
ok('capped per address on the course, answering as if sent', /rateLimit\(`member-code:\$\{course\.id\}:\$\{email\}`, 5, 3600\)\)\) \{[\s\S]*?return SUCCESS\(\);/.test(post));
ok('the membership lookup and the send happen after the response', post.includes('after(sendCode(') && !post.includes('await sendMemberLoginCode') && !post.includes('await issueLoginCode') && !post.includes('courseMembership'));
// Two: over the per-address cap, and the code (GOLFER-LOGIN-1 log in with a code).
ok('member or not, the same answer', (post.match(/return SUCCESS\(\);/g) ?? []).length === 2 && !post.includes("status: 500"));
// LEGAL-1211 (2026-12-11): the emailed sign-in link is retired. send-code never makes or sends one, whatever the mode,
// and GET /verify signs no one in (no session cookie, no member token read) and records a failed sign-in.
ok('send-code sends no sign-in link and ignores mode', !src.includes('sendMemberMagicLink') && !src.includes('signMemberMagicToken') && !src.includes('sendLink') && !src.includes('byCode') && !/rawMode|\bmode\b\s*[:=]/.test(post));
const verify = readFileSync('src/app/api/member/[courseSlug]/verify/route.ts', 'utf8');
ok('the old link signs no one in', !verify.includes('cookies.set') && !verify.includes('signMemberSessionToken') && !verify.includes('verifyMemberMagicToken') && !verify.includes("'signin_ok'") && !verify.includes('gr_member'));
ok('…and writes a signin_failed security event, then sends the golfer to the log-in page', verify.includes("kind: 'signin_failed', surface: 'member'") && verify.includes('/member?error=link'));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
