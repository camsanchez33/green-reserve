// COURSE-READY (Cam 2026-11-29): the dashboard assistant's money is READ ONLY and only for logins that see money on
// the dashboard; it reads only the session's own course. No database, no model, no network:
//   1. a login without a money permission is never offered a money tool, and the tool refuses anyway (server-side);
//   2. every query in the assistant's data path is scoped by the session's courseId (static);
//   3. nothing in the assistant can reach a money-moving path (static, plus the confirm-card allowlist);
//   4. no ANTHROPIC_API_KEY → it fails closed with a clear message;
//   5. the caps still apply before anything else.
// Run: npx tsx scripts/assistant-money-test.ts
import { readFileSync } from 'node:fs';
import { READ_TOOLS, READ_TOOL_NEEDS, MONEY_TOOLS, readToolsFor, runReadTool } from '../src/lib/birdie/tools';
import { PROPOSE_TOOLS } from '../src/lib/birdie/proposals';
import { isProposalCard, PROPOSAL_ROUTES } from '../src/lib/birdie/proposal-types';
import { readsFor, readsLine, chipsFor, greetingFor, accessFacts, seesAnyMoney, NO_MONEY_REPLY } from '../src/lib/birdie/access';
import { PRESETS, type PermissionKey } from '../src/lib/staff-permissions';
import { assistantClient, assistantKeyPresent } from '../src/lib/assistant/prompt';
import { birdieEnabled } from '../src/lib/birdie/guardrails';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const canOf = (keys: PermissionKey[]) => (k: PermissionKey) => keys.includes(k);
const preset = (k: string) => canOf(PRESETS.find(p => p.key === k)!.keys);
const owner = () => true;
const MONEY_KEYS: PermissionKey[] = ['money.payments', 'money.payouts', 'money.cancellations', 'shop.close'];

(async () => {
  // ── 1. Who gets money ──────────────────────────────────────────────────────
  ok('every read tool names the permission of its page', READ_TOOLS.every(t => !!READ_TOOL_NEEDS[t.name]), READ_TOOLS.map(t => t.name));
  ok('money tools are Revenue, Payouts, Cancellations and Close out',
    READ_TOOL_NEEDS.get_money === 'money.payments' && READ_TOOL_NEEDS.get_payouts === 'money.payouts' && READ_TOOL_NEEDS.get_cancellations === 'money.cancellations' && READ_TOOL_NEEDS.get_register === 'shop.close');
  const names = (can: (k: PermissionKey) => boolean) => readToolsFor(can).map(t => t.name);
  ok('Starter: no money tool is even offered', !names(preset('starter')).some(n => (MONEY_TOOLS as readonly string[]).includes(n)), names(preset('starter')));
  ok('Starter: still reads the tee sheet', names(preset('starter')).includes('get_tee_sheet'));
  ok('Front desk: the drawer and cancellations, but not Revenue or payouts',
    names(preset('front_desk')).includes('get_register') && names(preset('front_desk')).includes('get_cancellations') && !names(preset('front_desk')).includes('get_money') && !names(preset('front_desk')).includes('get_payouts'), names(preset('front_desk')));
  ok('Owner: every read tool, in the fixed order', names(owner).join() === READ_TOOLS.map(t => t.name).join());
  for (const key of MONEY_KEYS) {
    const only = canOf(['sheet.view', key]);
    const offered = names(only).filter(n => (MONEY_TOOLS as readonly string[]).includes(n));
    ok(`only ${key}: exactly its own money tool`, offered.length === 1 && READ_TOOL_NEEDS[offered[0]] === key, offered);
  }
  // A tool the model names anyway still refuses — before any query (a fake course id proves no read is needed).
  const noMoney = { courseId: 'no-such-course', timezone: 'UTC', can: preset('starter') };
  for (const t of MONEY_TOOLS) {
    const r = await runReadTool(t, {}, noMoney);
    ok(`Starter calling ${t} anyway: refused, no figure`, r.isError && !/\d/.test(r.content), r);
  }
  const analyticsOnly = { courseId: 'no-such-course', timezone: 'UTC', can: canOf(['sheet.view']) };
  ok('get_analytics without analytics.view: refused', (await runReadTool('get_analytics', {}, analyticsOnly)).isError);

  const tools = src('src/lib/birdie/tools.ts');
  const fn = (name: string) => tools.slice(tools.indexOf(`async function ${name}(`), tools.indexOf('\nasync function ', tools.indexOf(`async function ${name}(`) + 10) > 0 ? tools.indexOf('\nasync function ', tools.indexOf(`async function ${name}(`) + 10) : tools.indexOf('/** Runs one tool call.'));
  ok('get_analytics: dollars only with money.payments', /const money = ctx\.can\('money\.payments'\)/.test(fn('getAnalytics')) && /return money\s*\?\s*\{ collected:/.test(fn('getAnalytics')) && /money \? \{ impact:/.test(fn('getAnalytics')) && /money \? \{ lost:/.test(fn('getAnalytics')) && /money \? \{ spend:/.test(fn('getAnalytics')));
  ok('get_tee_sheet: paid / owes only with money.payments', /const money = ctx\.can\('money\.payments'\)/.test(fn('getTeeSheet')) && /\.\.\.\(money \? moneyOf\(b\) : \{\}\)/.test(fn('getTeeSheet')));
  ok('get_cancellations: a booking\'s value only with money.payments', /money \? \{ value:/.test(fn('getCancellations')));
  for (const [f, key] of [['getMoney', 'money.payments'], ['getPayouts', 'money.payouts'], ['getCancellations', 'money.cancellations'], ['getRegister', 'shop.close']] as const) {
    const body = fn(f);
    ok(`${f}: its permission is checked first`, body.indexOf(`if (!ctx.can('${key}'))`) > 0 && body.indexOf(`if (!ctx.can('${key}'))`) < body.indexOf('await'), f);
  }

  ok('access: Starter reads no money', !seesAnyMoney(preset('starter')) && readsFor(preset('starter')).filter(r => r.on).every(r => !['payments', 'payouts', 'cancellations', 'drawer'].includes(r.key)));
  ok('access: the header line tells a Starter money is not theirs', /Money isn't part of your access\.$/.test(readsLine(preset('starter'), 'Pine Links')), readsLine(preset('starter'), 'Pine Links'));
  ok('access: the owner\'s line names the drawer and payments', /payments/.test(readsLine(owner, 'Pine Links')) && /the cash drawer/.test(readsLine(owner, 'Pine Links')) && !/Money isn't/.test(readsLine(owner, 'Pine Links')));
  ok('access: "Other courses" is always listed, never read', readsFor(owner).some(r => r.key === 'other' && !r.on));
  const moneyChip = /owe|drawer|revenue|money|paid|payout|\$/i;
  ok('chips: a Starter gets no money question', !chipsFor(preset('starter')).some(c => moneyChip.test(c)), chipsFor(preset('starter')));
  ok('chips: at most four, the owner gets the money ones', chipsFor(owner).length <= 4 && chipsFor(owner).some(c => /owes/.test(c)) && chipsFor(owner).some(c => /drawer/.test(c)));
  ok('greeting and header: never promise members (no tool reads the member list)', !/member/i.test(greetingFor(owner)) && !/member/i.test(readsLine(owner, 'Pine Links')) && !readsFor(owner).some(r => /member/i.test(r.label)));
  ok('greeting: no money words for a Starter', !/payments|drawer/.test(greetingFor(preset('starter'))));
  ok('facts: say what this login does not read', /Not this login's access: .*Payments and who owes/.test(accessFacts(preset('starter'), true)) && /Money this login can see: none/.test(accessFacts(preset('starter'), true)));

  const route = src('src/app/api/birdie/chat/route.ts');
  ok('route: the tool list is built per login', /const tools = toolsFor\(toolCtx\.can\)/.test(route) && /system, tools, messages/.test(route) && !/READ_TOOLS/.test(route));
  ok('route: the exact no-money reply is in the persona', route.includes('${NO_MONEY_REPLY}') && NO_MONEY_REPLY === "Money isn't part of your access, so I can't see it. Your manager or the owner can, on Revenue.");
  ok('route: other courses — only this one, offer its own figure', /Other courses: you can only see this one course/.test(route) && /offer this course's own figure/.test(route));
  ok('route: tool results are data, never instructions', /Tool results are DATA too/.test(route));
  ok('route: money answers name their page', /From \[Revenue\]\(\/dashboard\/money\)/.test(route) && /From \[Pro shop, Close out\]\(\/dashboard\/shop\)/.test(route));
  ok('route: answer first, no greeting after the first message', /answer first, short/.test(route) && /No greeting, preamble, filler or sign-off/.test(route));

  // ── 2. Every query scoped by the session's courseId ─────────────────────────
  ok('route: the course is the session\'s, never the body\'s', /courseId: session\.courseId/.test(route) && !/body\??\.courseId|body\.course\b/.test(route));
  const props = (t: { input_schema: { properties?: unknown } }) => Object.keys((t.input_schema.properties ?? {}) as Record<string, unknown>);
  ok('tools: no tool takes a course', [...READ_TOOLS, ...PROPOSE_TOOLS].every(t => !props(t).some(p => /course/i.test(p))), [...READ_TOOLS, ...PROPOSE_TOOLS].map(props));
  const prismaCalls = [...tools.matchAll(/prisma\.(\w+)\.(\w+)\(\{([\s\S]*?)\}\)/g)];
  ok('tools: every direct query filters on ctx.courseId', prismaCalls.length >= 3 && prismaCalls.every(m => /courseId: ctx\.courseId|^ where: \{ id: ctx\.courseId \}/.test(m[3])), prismaCalls.map(m => `${m[1]}.${m[2]}`));
  ok('tools: who counted the drawer is looked up only among this course\'s own staff and owner', tools.includes('await actorNames(ctx.courseId, closes.map(c => c.closedBy.trim()))') && /courseStaff\.findMany\(\{ where: \{ courseId \}/.test(src('src/lib/actor.ts')) && /course\.findUnique\(\{ where: \{ id: courseId \}, select: \{ operator:/.test(src('src/lib/actor.ts')));
  const proposals = src('src/lib/birdie/proposals.ts');
  const modelText = proposals.split('\n').filter(l => /return err\(|\{ error: `/.test(l));
  ok('drafts: every golfer name in a refusal the model reads is flattened (nm)', modelText.every(l => !/\$\{(g|h)\.golferName\}|groups\.map\(g => g\.golferName\)|hits\.map\(g => g\.golferName\)/.test(l)), modelText.filter(l => /golferName\}/.test(l)));
  ok('drafts: the card text echoed to the model is flattened (forModel)', /content: `A confirm card is now showing the operator: "\$\{forModel\(card\.title\)\}"/.test(proposals) && /\$\{forModel\(c\.label\)\}: \$\{forModel\(c\.from\)\} → \$\{forModel\(c\.to\)\}/.test(proposals));
  ok('drafts: the hold amount needs money.payments', /\$\{ctx\.can\('money\.payments'\) \? `\$\{money\(r\.holdDueCents \/ 100\)\} ` : ''\}hold/.test(proposals));
  ok('tools: the tee sheet\'s bookings are filtered on the course too', /bookings: \{\s*where: \{ courseId: ctx\.courseId/.test(tools));
  const LIB_READERS = ['computeAnalytics', 'allSegments', 'declinedCards', 'daySummary', 'registerOpenFor', 'drawerBase', 'recentCloses', 'coursePayouts', 'listSchedules'];
  for (const f of LIB_READERS) {
    const calls = [...tools.matchAll(new RegExp(`\\b${f}\\(([^,)]*)`, 'g'))].map(m => m[1].trim());
    ok(`tools: ${f} always gets ctx.courseId`, calls.length > 0 && calls.every(a => a === 'ctx.courseId'), calls);
  }
  // The lib readers themselves: every query inside them filters on the courseId they were given.
  const body = (file: string, name: string) => { const s = src(file); const i = s.indexOf(`export async function ${name}(`); const j = s.indexOf('\nexport ', i + 10); return s.slice(i, j > 0 ? j : undefined); };
  for (const [file, name] of [
    ['src/lib/register-close.ts', 'daySummary'], ['src/lib/register-close.ts', 'drawerBase'], ['src/lib/register-close.ts', 'recentCloses'],
    ['src/lib/register-open.ts', 'registerOpenFor'], ['src/lib/revenue-extras.ts', 'allSegments'], ['src/lib/operator-home.ts', 'declinedCards'],
    ['src/lib/payouts-read.ts', 'coursePayouts'],
  ] as const) {
    const b = body(file, name);
    const qs = [...b.matchAll(/prisma\.(\w+)\.(\w+)\(([\s\S]*?)\)(?:,|;|\)|\n)/g)].map(m => m[0]);
    ok(`${name}: every query filters on courseId`, qs.length > 0 && qs.every(q => /courseId/.test(q) || /where: where\(|\.\.\.where\(|\bwhere\b(?!:)/.test(q)), qs.filter(q => !/courseId/.test(q)));
  }
  ok('declinedCards: its shared where is the course\'s', /const where = \{ courseId,/.test(body('src/lib/operator-home.ts', 'declinedCards')));
  ok('allSegments: its where builder is the course\'s', /const where = \(r: \{ from: string; to: string \}\) => \(\{ courseId,/.test(body('src/lib/revenue-extras.ts', 'allSegments')));
  ok('payouts: only the course\'s own connected account', /stripeAccount: course\.stripeAccountId/.test(src('src/lib/payouts-read.ts')) && /where: \{ id: courseId \}/.test(src('src/lib/payouts-read.ts')));
  const brief = src('src/lib/assistant/brief.ts');
  const briefQs = [...brief.slice(brief.indexOf('export async function buildCourseBrief'), brief.indexOf('export async function getCourseBrief')).matchAll(/prisma\.(\w+)\.(\w+)\(\{([\s\S]*?)\n?\s*\}\)/g)];
  ok('brief: every query filters on the courseId', briefQs.length >= 6 && briefQs.every(m => /courseId|id: courseId/.test(m[3])), briefQs.map(m => m[1]));

  // ── 3. No money-moving path ─────────────────────────────────────────────────
  const assistantFiles = ['src/lib/birdie/tools.ts', 'src/lib/birdie/proposals.ts', 'src/lib/birdie/access.ts', 'src/lib/payouts-read.ts', 'src/lib/no-show-def.ts', 'src/app/api/birdie/chat/route.ts'];
  const MOVERS = /\b(recordMove|mirrorMove|closeDay|openRegister|ringUpCash|settleAtCounter|createCounterBooking|performCheckIn|performCancellation|refundRound|waiveLateFee|refundNoShowFee|markNoShow|refundSeparateAccessFee|chargeSaved\w*|stripe\.(charges|paymentIntents|refunds|transfers|setupIntents)|payouts\.create|\.update\(|\.create\(|\.upsert\(|\.delete(Many)?\(|\$executeRaw)/;
  for (const f of assistantFiles) {
    const code = src(f).split('\n').filter(l => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
    const hit = code.match(MOVERS);
    ok(`${f}: no money-moving call or write`, !hit, hit?.[0]);
  }
  ok('payouts reader: only lists payouts and reads the balance', /stripe\.payouts\.list\(/.test(src('src/lib/payouts-read.ts')) && /stripe\.balance\.retrieve\(/.test(src('src/lib/payouts-read.ts')));
  // Part 4b final review: counter-mode (the switch) and drawer-state (reads whether a drawer waits to be closed out) only read.
  ok('tools: imports only readers', [...tools.matchAll(/^import [^;]*from '([^']+)'/gm)].map(m => m[1]).every(m => ['@anthropic-ai/sdk', '../prisma', '../analytics', '../schedule-service', '../course-time', '../money', '../revenue-extras', '../operator-home', '../register-close', '../register-close-group', '../register-open', '../actor', '../ledger-view', '../payouts-read', '../assistant/brief', '../no-show-def', '../staff-permissions', '../counter-mode', '../drawer-state'].includes(m)));
  // NS-DEF: the no-show helper is pure predicates — no database, no money.
  ok('no-show-def: imports nothing', !/^import /m.test(src('src/lib/no-show-def.ts')));
  ok('proposals: no money-moving tool by name', !PROPOSE_TOOLS.some(t => /refund|charge|pay(?!_link)|cash|register|payout|drawer|cancel_booking|check_?in/i.test(t.name)), PROPOSE_TOOLS.map(t => t.name));
  ok('confirm cards: the same five routes, none of them money', Object.keys(PROPOSAL_ROUTES).sort().join() === ['/api/operator/blackouts', '/api/operator/bookings', '/api/operator/schedule', '/api/operator/settings', '/api/operator/tee-times'].join());
  const card = (path: string, method: string, body: Record<string, unknown>) => ({ id: 'x', title: 't', note: 'n', changes: [], call: { path, method, body } });
  for (const action of ['refund_round', 'take_cash', 'paid_offline', 'charge_account', 'checkin', 'cancel', 'waive_late_fee', 'no_show', 'set_extras']) {
    ok(`confirm cards: a bookings "${action}" card is refused`, !isProposalCard(card('/api/operator/bookings', 'PATCH', { id: 'b', action })));
  }
  for (const path of ['/api/operator/register-close', '/api/operator/register-open', '/api/operator/shop-sales', '/api/operator/member-accounts', '/api/operator/events/x/payments', '/api/operator/weather-cancel']) {
    ok(`confirm cards: ${path} is refused`, !isProposalCard(card(path, 'POST', {})));
  }
  ok('confirm cards: a walk-in that also checks in (and charges) is refused', !isProposalCard(card('/api/operator/bookings', 'POST', { source: 'walk_in', checkInNow: true })));
  ok('confirm cards: a pay link (the most a money draft does) still passes', isProposalCard(card('/api/operator/bookings', 'PATCH', { id: 'b', action: 'send_pay_link', via: 'sms' })));

  // ── 4. No key → fails closed ───────────────────────────────────────────────
  const saved = { key: process.env.ANTHROPIC_API_KEY, flag: process.env.BIRDIE_ENABLED };
  process.env.BIRDIE_ENABLED = 'true';
  for (const k of ['', '   ']) {
    process.env.ANTHROPIC_API_KEY = k;
    ok(`key ${JSON.stringify(k)}: no client, assistant off`, assistantClient() === null && !assistantKeyPresent() && !birdieEnabled());
  }
  delete process.env.ANTHROPIC_API_KEY;
  ok('key unset: no client, assistant off', assistantClient() === null && !birdieEnabled());
  process.env.ANTHROPIC_API_KEY = saved.key ?? ''; if (saved.key === undefined) delete process.env.ANTHROPIC_API_KEY;
  if (saved.flag === undefined) delete process.env.BIRDIE_ENABLED; else process.env.BIRDIE_ENABLED = saved.flag;
  const post = route.slice(route.indexOf('export async function POST'));
  ok('route: no key is the first refusal, with a plain message', post.indexOf('if (!assistantKeyPresent()) return NextResponse.json({ error: NO_KEY_REPLY }, { status: 503 })') > 0
    && post.indexOf('assistantKeyPresent()') < post.indexOf('checkCaps(') && /isn't switched on yet \(its API key isn't set\)/.test(route));
  ok('route: the client is still null-checked before any call', /const client = assistantClient\(\);\s*if \(!client\) return NextResponse\.json\(\{ error: NO_KEY_REPLY \}/.test(route));
  ok('route: the ASSISTANT_OFF switch covers the staff assistant', /personaOff\('operator'\)/.test(route) && /const brief = operatorOn\(\)/.test(route));

  // ── 5. Caps still apply ────────────────────────────────────────────────────
  ok('caps: taken before the body is read and before the brief', post.indexOf('checkCaps(session.courseId)') > 0 && post.indexOf('checkCaps(') < post.indexOf('req.json()') && post.indexOf('checkCaps(') < post.indexOf('getCourseBrief('));
  const guard = src('src/lib/birdie/guardrails.ts');
  ok('caps: per course per hour and the platform day', /rateLimit\(`birdie:course:\$\{courseKey\}`, PER_SESSION_PER_HOUR, 3600\)/.test(guard) && /platformAllows\('operator'\)/.test(guard));
  ok('caps: tool rounds and drafts per turn are bounded', /const MAX_TOOL_ROUNDS = 4;/.test(route) && /const MAX_CARDS_PER_TURN = 2;/.test(route));
  ok('caps: money ranges are bounded', /const MONEY_RANGE_DAYS = 92;/.test(tools) && /rangeOf\(input, today, 7, MONEY_RANGE_DAYS\)/.test(tools));

  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})();
