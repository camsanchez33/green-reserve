// Emails and texts redo (Cam 2026-11-19, mockup inventory): the three dead emails are gone and the
// near-duplicate pairs are one email each — dashboard access, going live, and the after-call recap.
// Pure.   npx tsx scripts/emails-merged-test.ts
import { readFileSync } from 'fs';
import * as S from '../src/lib/email-staff';
import { esc } from '../src/lib/email-layout';

process.env.NEXT_PUBLIC_URL = 'https://greenreserve.app';
let failed = 0;
const check = (name: string, ok: boolean, extra?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) { failed++; if (extra !== undefined) console.log('   ', typeof extra === 'string' ? extra.slice(0, 500) : extra); } };
const has = (e: S.BuiltEmail, ...m: string[]) => m.every(x => (e.html + e.text + e.subject).includes(x));
const head = (e: S.BuiltEmail, line: string) => e.html.includes(`>${esc(line)}</h1>`) && e.text.startsWith(line);
const src = readFileSync('src/lib/email.ts', 'utf8');
const all = (dir: string[]) => dir.map(f => readFileSync(f, 'utf8')).join('\n');

// Removed: no caller left, or golfer accounts are retired.
for (const n of ['sendGolferPasswordResetEmail', 'sendPreviewEmail', 'sendAdminSetPasswordEmail', 'sendPageReadyInDashboardEmail', 'sendGoLiveSimpleEmail', 'sendCallFollowupEmail'])
  check(`${n} is gone, with no caller left`, !src.includes(`function ${n}(`) && !all(['src/app/api/admin/inquiries/route.ts', 'src/app/api/preview/send/route.ts', 'src/app/api/admin/create-course/route.ts', 'src/app/api/admin/course-detail/route.ts']).includes(n));
check('no email is on the old layout any more', !src.includes('baseTemplate'));

// Dashboard access: one email, two cases.
const setup = S.dashboardAccessEmail({ operatorName: 'Dana Ortiz', operatorEmail: 'd@example.test', courseName: 'Maple Run', setupUrl: 'https://greenreserve.app/dashboard/setup?t=x', pageReady: true, linkDays: 7 });
check('dashboard access, never signed in: set your password, then the steps', head(setup, 'Your booking page is ready for a look, Dana.') && has(setup, 'Set your password&nbsp;&rarr;', 'Then your dashboard walks you through', 'expires in 7 days', 'Your Maple Run booking page is ready for a look'));
const already = S.dashboardAccessEmail({ operatorName: 'Dana Ortiz', operatorEmail: 'd@example.test', courseName: 'Maple Run', setupUrl: null, pageReady: true, linkDays: 0 });
check('dashboard access, already signs in: straight to the dashboard, no password link', head(already, 'Your booking page is ready for a look, Dana.') && has(already, 'Review it in your dashboard&nbsp;&rarr;', '/dashboard') && !has(already, 'Set your password') && !has(already, 'expires in'));
check('…both callers that told the two apart now send setupUrl: null', readFileSync('src/app/api/admin/inquiries/route.ts', 'utf8').includes('if (alreadyIn) await sendDashboardSetupEmail({ operatorName: op.name, operatorEmail: op.email, courseName: inquiry.courseName, setupUrl: null,') && readFileSync('src/app/api/preview/send/route.ts', 'utf8').includes('if (hasSetUp(op)) await sendDashboardSetupEmail({ operatorName: op.name, operatorEmail: op.email, courseName, setupUrl: null,'));

// Going live: one email; the dashboard map only for an owner who hadn't had access.
// OPENS-LATER (Cam 2026-12-07): the dashboard opens now, the booking page at the time admin chose.
const opensAt = new Date('2026-12-10T14:00:00Z'); // Thursday, Dec 10 at 9:00 AM Eastern
const tour = S.goLiveEmail({ courseName: 'Maple Run', courseSlug: 'maple-run', tour: true, opensAt, timezone: 'America/New_York' });
const short = S.goLiveEmail({ courseName: 'Maple Run', courseSlug: 'maple-run', tour: false, opensAt, timezone: 'America/New_York' });
check('go-live says when the booking page opens and where it will be', [tour, short].every(e => e.text.includes('Your booking page opens Thursday, Dec 10 at 9:00 AM at greenreserve.app/courses/maple-run') && e.subject.includes('Your booking page opens Thursday, Dec 10 at 9:00 AM')));
check('go-live with where things are, LQ-2’s fee words and one dashboard button', head(tour, 'Maple Run is live on GreenReserve.') && has(tour, 'Where things are', 'Tee sheet', 'Schedule', 'Settings', 'Team', S.FEE_SENTENCES, 'Open your dashboard&nbsp;&rarr;') && (tour.html.match(/Open your dashboard/g) ?? []).length === 1);
check('go-live names only labels the dashboard has (Closed days is under Schedule)', has(tour, 'Open Schedule, then Closed days') && !/Payments → |Members|Bookings:/.test(tour.text));
check('go-live, short, for an owner who already had access: no map', head(short, 'Maple Run is live on GreenReserve.') && !has(short, 'Where things are') && has(short, S.FEE_SENTENCES));
const nowEmail = S.goLiveEmail({ courseName: 'Maple Run', courseSlug: 'maple-run', tour: false, opensAt: null, timezone: 'America/New_York' });
check('go-live with no opening time says golfers can book now', nowEmail.text.includes('golfers can book at greenreserve.app/courses/maple-run') && !nowEmail.text.includes('opens'));
check('…Set live (course-detail, the one go-live path) picks the short one exactly when dashboard access was sent', readFileSync('src/lib/setup-answers.ts', 'utf8').includes('tour: !hasDashboardAccess, opensAt') && readFileSync('src/lib/setup-answers.ts', 'utf8').includes("actorName: { startsWith: 'Dashboard access sent' }") && readFileSync('src/app/api/admin/course-detail/route.ts', 'utf8').includes('mail = await goLivePlanNow(courseId, opensAt);') && readFileSync('src/app/api/admin/course-detail/route.ts', 'utf8').includes('await sendCourseLiveOrientationEmail({ ...mail.send });'));
check('no banned fee phrase', !/keep 100%|never touches your Stripe|our only fee/i.test(tour.text));

// After the call: one plain email from Cam.
const recap = S.callRecapEmail({ contactName: 'Sam Lee', courseName: 'Maple Run', scheduledAt: new Date('2026-11-24T19:00:00Z'), items: [['Holes', '18'], ['Green fee', '$52 <weekday>']] });
check('recap after a logged call: what we wrote down, no setup link', has(recap, 'Hi Sam,', 'Here’s what we wrote down:', '- Green fee: $52 &lt;weekday&gt;', 'What we captured on our call – Maple Run') && !has(recap, 'setup sheet, built'));
const follow = S.callRecapEmail({ contactName: 'Sam', courseName: 'Maple Run', recap: ['18 holes, walking allowed'], detailsLink: 'https://greenreserve.app/details/x', liveTarget: 'early december' });
check('recap with the setup sheet: the link (clickable), next steps, LQ-2 fee words', has(follow, 'href="https://greenreserve.app/details/x"', 'aiming for early december', S.FEE_SENTENCES, 'Maple Run: recap of our call and your setup sheet', '- 18 holes, walking allowed'));
check('…plain, no layout', !/<h1|width="203"/.test(follow.html + recap.html));
check('…both kinds stay in the send log', src.includes("kind: data.detailsLink ? 'call_followup_email' : 'call_recap_email'"));

// The count: 78 in the mockup's inventory, less 3 removed and 3 merged (the 4th pair, "added as member", was already one email).
const senders = (src.match(/^export async function send\w+\(/gm) ?? []).length;
  // +1: sendStaffLoginLinkEmail (audit 2026-11-24 L7: Admin's resend staff login, moved into lib/email from its own Resend client).
  // +1: sendOwnerTwoFactorChanged (audit 2026-11-24 M6, the owner's authenticator or recovery codes changed).
  // +1: sendPipelineEmail (one page per course, Cam 2026-12-04: the after-call email admin edits and sends).
  check(`email.ts has 90 senders (80 before: 3 removed, 3 merged away; +1 staff login link, +1 owner authenticator alert, +1 no-show heads-up NS-HEADSUP, +1 no-show charged NS-CHARGED-EMAIL; +3 onboarding v2: setup link, setup reminder, went-live alert; +1 the pipeline's after-call email; +1 sign-in email changed, Cam 2026-12-05; +1 the daily admin digest, Cam 2026-12-07; +1 call logged summary to the admin inbox, Cam 2026-12-07; -1 the morning digest, folded into the daily one, DIGEST-FOLD; +1 the setup link's code, SETUP-LINK-CODE, Cam 2026-12-07; +1 the signed-agreement PDF follow-up, AGREEMENT-PDF; +1 the organizer's link, EVENT-SETUP part 2; +1 the event pay code, #750; +2 the admin Team setup email and the owner's reset link, #769)`, senders === 90, senders);

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
if (failed) process.exit(1);
