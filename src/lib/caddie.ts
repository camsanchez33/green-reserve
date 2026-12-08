// CADDIE (Cam 2026-12-07: "Caddie replaces the current assistant before Tuesday"): the course dashboard's assistant is
// Cam's Console Managed Agent "Caddie". Server only. The routes (src/app/api/operator/caddie) resolve the signed-in
// course login (lib/caddie-login) and call these handlers, which check the login's shape again.
//
// Enforced here, not left to Console settings:
//   - before a conversation starts, the agent is fetched and checkCaddieAgent() (lib/caddie-guard) must pass: no MCP,
//     no built-in toolset, no skills, no multiagent, exactly the seven custom tools (or those plus get_help). The
//     session is pinned to the exact version that passed and created with NO vault, no files, a hard spend cap (budget) and metadata naming the
//     course and the login; every later call re-reads the session and checks it again (checkCaddieSession): ours,
//     this course, this login, nothing attached, the same version, its own snapshot of the agent passing the guard;
//   - every custom tool call runs on our server for the signed-in login's course with that login's permissions
//     (lib/caddie-tools); the model's input never picks a course. Any call that asks for approval is denied; a built-in
//     or MCP tool that somehow ran interrupts the turn and is logged;
//   - caps fail closed (every counter key starts with "birdie:"): the course's hourly questions and the operator
//     platform day (as the old assistant), new conversations per course per day and across the platform per day;
//   - no fire-and-forget: every Anthropic call is awaited, the turn is read inside the response.
// Nothing of the conversation is stored by us. Anthropic keeps a session's events until it is deleted: "+" (a new
// conversation) deletes the old one, and every start deletes this course's tagged sessions older than 24 hours.
// Logs carry tokens, tool names and how a turn ended, never message text or tool inputs.
//
// SDK calls used, all documented (claude-api skill: managed-agents-core/events/tools/client-patterns, typescript
// README): beta.agents.retrieve; beta.sessions.create/retrieve/delete/list (list filters agent_id and created_at[lt],
// documented in the SDK's SessionListParams; there is NO documented filter by metadata, so the sweep reads each
// listed session's metadata and keeps only ours); beta.sessions.events.stream /list/send.
import type Anthropic from '@anthropic-ai/sdk';
import { checkCaddieAgent, checkCaddieSession, isOurSession, isCaddieTool, CADDIE_TAG, COURSE_KEY, ACTOR_KEY, VERSION_KEY, type CaddieWho, type CaddieGuard } from './caddie-guard';
import { unsettled } from './support-agent-guard';
import type { CaddieToolContext, CaddieToolOutcome } from './caddie-tools';
import type { ProposalCard } from './birdie/proposal-types';
import type { PermissionKey } from './staff-permissions';
import { NOT_ACCEPTED_WORDS } from './caddie-accept';
import { WENT_WRONG } from './caddie-words';
import { todayIn, isValidTimezone, DEFAULT_TZ } from './course-time';
import {
  CADDIE_SESSION_BUDGET_CENTS, CADDIE_CONVERSATIONS_PER_COURSE_PER_DAY, CADDIE_CONVERSATIONS_PER_DAY, PLATFORM_PER_DAY,
  caddieCourseDayKey, caddiePlatformDayKey, platformDayKey,
} from './assistant/caps';

/** Questions per course per hour: the old assistant's PER_SESSION_PER_HOUR (lib/birdie/guardrails), same counter. */
export const COURSE_PER_HOUR = 20;
export const MAX_MESSAGE_CHARS = 1500;
/** How long one streamed turn may run before the widget switches to polling (route maxDuration is 300). */
export const TURN_BUDGET_MS = 270_000;
export const MAX_TOOL_CALLS_PER_TURN = 12;
export const MAX_CARDS_PER_TURN = 2;
/** Sessions older than this, tagged for this course, are deleted when the course starts a new conversation. */
export const SWEEP_AFTER_MS = 24 * 3600 * 1000;
const SWEEP_SCAN = 100;
const SWEEP_DELETE = 10;
const MAX_HISTORY_EVENTS = 3000;

export const DENY_MESSAGE = 'Denied: Caddie only uses its own GreenReserve tools.';
export const BUDGET_WORDS = 'This conversation reached its limit. Start a new one with +.';
/** What a tool that threw on our side tells the model (runOne). A turn whose last lookup ended this way shows WENT_WRONG. */
export const TOOL_FAILED = 'That lookup failed on our side. Try again in a moment.';

/**
 * CADDIE-CLEAN (Cam 2026-12-08): every question carries the course-local date and time, computed here from the
 * course's own timezone (never the browser), as one line before the question. The person never sees it: the widget
 * draws its own copy of the question and a stored user.message is never sent back (toCaddieEvent).
 * e.g. "[Course time: Tue, Dec 8 2026 (2026-12-08), 7:42 PM America/New_York]".
 */
export function courseTimeLine(tz: string | null | undefined, now: Date): string {
  const zone = tz && isValidTimezone(tz) ? tz : DEFAULT_TZ;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(now);
  const p = (t: Intl.DateTimeFormatPartTypes) => parts.find(x => x.type === t)?.value ?? '';
  return `[Course time: ${p('weekday')}, ${p('month')} ${p('day')} ${p('year')} (${todayIn(zone, now)}), ${p('hour')}:${p('minute')} ${p('dayPeriod')} ${zone}]`;
}
const COURSE_TIME_RE = /^[ \t]*\[Course time:[^\]\n]*\][ \t]*$/gim;
/** The message the agent is sent: our course-time line, then the person's text with any line posing as one removed. */
export function withCourseTime(text: string, tz: string | null | undefined, now: Date): string {
  return `${courseTimeLine(tz, now)}\n\n${text.replace(COURSE_TIME_RE, '').trim()}`;
}

export const UNAVAILABLE = 'Caddie isn’t available right now. Everything it helps with is a page away in the menu, or write to us on Help.';

export type CaddieConfig = { agentId: string; environmentId: string };

/** The fallback switch: with CADDIE_AGENT_ID unset the dashboard keeps the current assistant (Birdie) unchanged. */
export const caddieSwitchedOn = (env: Record<string, string | undefined> = process.env) => !!(env.CADDIE_AGENT_ID ?? '').trim();

/** CADDIE_AGENT_ID and CADDIE_ENVIRONMENT_ID (IDs, not secrets; Vercel env) plus the key. Never a vault. */
export function caddieConfig(env: Record<string, string | undefined> = process.env): { ok: true; config: CaddieConfig } | { ok: false; problem: string } {
  const agentId = (env.CADDIE_AGENT_ID ?? '').trim();
  const environmentId = (env.CADDIE_ENVIRONMENT_ID ?? '').trim();
  if (!(env.ANTHROPIC_API_KEY ?? '').trim()) return { ok: false, problem: 'No Anthropic key on the server.' };
  if (!agentId || !environmentId) return { ok: false, problem: 'CADDIE_AGENT_ID and CADDIE_ENVIRONMENT_ID are needed.' };
  if (!/^agent_[A-Za-z0-9]{1,100}$/.test(agentId)) return { ok: false, problem: 'CADDIE_AGENT_ID doesn’t look like an agent ID.' };
  if (!/^env_[A-Za-z0-9]{1,100}$/.test(environmentId)) return { ok: false, problem: 'CADDIE_ENVIRONMENT_ID doesn’t look like an environment ID.' };
  return { ok: true, config: { agentId, environmentId } };
}

export const isSessionId = (s: unknown): s is string => typeof s === 'string' && /^sesn_[A-Za-z0-9]{1,100}$/.test(s);

/** The signed-in course login, built by lib/caddie-login from the dashboard session. `actor` is "o:<id>" or "s:<id>". */
/** `accepted`: the course owner has accepted Caddie's notice (CADDIE-ACCEPT); until then start, turn and poll refuse. */
export type CaddieLogin = { courseId: string; actor: string; timezone: string | null; accepted: boolean; can: (key: PermissionKey) => boolean };
export const isCaddieLogin = (l: unknown): l is CaddieLogin => {
  const x = l as CaddieLogin | null;
  return !!x && typeof x.courseId === 'string' && x.courseId.length > 0 && typeof x.actor === 'string' && /^[os]:.+/.test(x.actor) && typeof x.can === 'function' && typeof x.accepted === 'boolean';
};
const whoOf = (l: CaddieLogin): CaddieWho => ({ courseId: l.courseId, actor: l.actor });

/** The part of the SDK client these handlers use (the real client in production; tests pass a fake). */
export type CaddieApi = {
  beta: {
    agents: Pick<Anthropic['beta']['agents'], 'retrieve'>;
    sessions: Pick<Anthropic['beta']['sessions'], 'create' | 'retrieve' | 'delete' | 'list'> & {
      events: Pick<Anthropic['beta']['sessions']['events'], 'stream' | 'list' | 'send'>;
    };
  };
};

export type CaddieDeps = {
  api: CaddieApi | null;
  config: ReturnType<typeof caddieConfig>;
  /** False = over the limit (or the counter is broken: every key starts with "birdie:", so it fails closed). */
  allow: (key: string, limit: number, windowSeconds: number) => Promise<boolean>;
  /** Runs one custom tool (default: lib/caddie-tools runCaddieTool, loaded on the first call). */
  runTool?: (name: unknown, input: unknown, ctx: CaddieToolContext) => Promise<CaddieToolOutcome>;
  log?: (entry: Record<string, unknown>) => void;
  turnBudgetMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
};

/** What the widget is sent: a turn's final answer (CADDIE-CLEAN: no live preview, no text written before a tool call),
 *  a lookup note, cards and problems. Never a tool's input or result. ('delta' is kept for old clients; never sent.) */
export type CaddieEvent =
  | { t: 'delta'; id: string; text: string }
  | { t: 'text'; id: string; text: string }
  | { t: 'status'; id: string; text: string }
  | { t: 'card'; id: string; card: ProposalCard }
  | { t: 'error'; id: string; text: string };

type Ev = { id?: unknown; type?: unknown; [k: string]: unknown };
type Turn = { calls: number; cards: number; tools: string[]; denied: number };
const TOOL_USE = new Set(['agent.custom_tool_use', 'agent.tool_use', 'agent.mcp_tool_use']);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const defaultLog = (entry: Record<string, unknown>) => console.log(JSON.stringify(entry));
const SIGN_IN = () => json({ error: 'Sign in to use Caddie.' }, 401);
/** CADDIE-ACCEPT: the course owner hasn't accepted the notice. Server-enforced on start, turn and poll. */
const NOT_ACCEPTED = () => json({ error: NOT_ACCEPTED_WORDS, code: 'not_accepted' }, 403);

function apiErrorKind(err: unknown): string {
  const status = (err as { status?: unknown })?.status;
  if (typeof status === 'number') return `api ${status}`;
  return (err as { name?: unknown })?.name === 'AbortError' ? 'aborted' : 'error';
}
export function isBudgetRefusal(err: unknown): boolean {
  const e = err as { status?: unknown; message?: unknown };
  return e?.status === 400 && typeof e.message === 'string' && /budget/i.test(e.message);
}

/** A session.error the platform is retrying by itself (retry_status "retrying"): the person sees nothing, the turn
 *  carries on. Only an exhausted or terminal error (or one without a retry status) reads as WENT_WRONG; never the
 *  error's own message (it can carry anything). */
function isRetrying(error: unknown): boolean {
  const r = error && typeof error === 'object' ? (error as { retry_status?: unknown }).retry_status : null;
  return !!r && typeof r === 'object' && (r as { type?: unknown }).type === 'retrying';
}

/** One stored or streamed event as the widget sees it, or null. */
export function toCaddieEvent(e: Ev): CaddieEvent | null {
  const id = typeof e.id === 'string' ? e.id : '';
  if (e.type === 'event_delta') {
    const d = e.delta as { content?: { type?: unknown; text?: unknown } } | undefined;
    const eventId = typeof e.event_id === 'string' ? e.event_id : '';
    return eventId && d?.content?.type === 'text' && typeof d.content.text === 'string' ? { t: 'delta', id: eventId, text: d.content.text } : null;
  }
  if (!id) return null;
  switch (e.type) {
    case 'agent.message': {
      const blocks = Array.isArray(e.content) ? (e.content as { type?: unknown; text?: unknown }[]) : [];
      const text = blocks.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text as string).join('');
      return text ? { t: 'text', id, text } : null;
    }
    case 'agent.custom_tool_use': return { t: 'status', id, text: 'Looking that up…' };
    case 'session.error': return isRetrying(e.error) ? null : { t: 'error', id, text: WENT_WRONG };
    default: return null;
  }
}

const stopOf = (e: Ev) => {
  const s = e.stop_reason && typeof e.stop_reason === 'object' ? (e.stop_reason as { type?: unknown }).type : null;
  return typeof s === 'string' ? s : 'unknown';
};
const stateOf = (stop: string) => stop === 'budget_reached' ? 'budget' : stop === 'retries_exhausted' ? 'failed' : 'idle';

/** The widget's header and suggestions, following this login's access. Pure. */
export function caddieMeta(can: (k: PermissionKey) => boolean, courseName: string) {
  const reads = [
    { key: 'sheet', label: 'Tee sheet and bookings', on: can('sheet.view') },
    { key: 'revenue', label: 'Revenue', on: can('money.payments') },
    { key: 'members', label: 'Members', on: can('members.view') },
    { key: 'settings', label: 'Course settings and policy', on: true },
    { key: 'weather', label: 'Weather', on: can('sheet.view') },
    { key: 'other', label: 'Other courses', on: false },
  ];
  const SHORT: Record<string, string> = { sheet: 'the tee sheet', revenue: 'revenue', members: 'members', settings: 'your settings', weather: 'the weather' };
  const on = reads.filter(r => r.on).map(r => SHORT[r.key]);
  const chips = ([
    [can('sheet.view'), 'Who still has to check in today?'],
    [can('money.payments'), 'How much came in last week?'],
    [can('sheet.view'), 'Will it rain tomorrow afternoon?'],
    [can('members.view'), 'Whose dues are not paid?'],
    [true, 'How do I block a tee time?'],
  ] as [boolean, string][]).filter(([x]) => x).map(([, q]) => q).slice(0, 4);
  return {
    greeting: 'Hi, I’m Caddie. Ask about your course, or how to do anything on your dashboard.',
    chips,
    readsLine: `Reads ${on.slice(0, -1).join(', ')}${on.length > 1 ? ' and ' : ''}${on[on.length - 1] ?? 'nothing'} for ${courseName}.`,
    reads,
  };
}

// ── Shared steps ────────────────────────────────────────────────────────────────────────────────────────────────

function gate(deps: CaddieDeps, login: unknown): { res: Response } | { login: CaddieLogin; cfg: CaddieConfig; api: CaddieApi } {
  if (!isCaddieLogin(login)) return { res: SIGN_IN() };
  if (!deps.config.ok || !deps.api) {
    (deps.log ?? defaultLog)({ ev: 'caddie.not_set_up', problem: deps.config.ok ? 'no client' : deps.config.problem });
    return { res: json({ error: UNAVAILABLE, code: 'not_set_up' }, 503) };
  }
  return { login, cfg: deps.config.config, api: deps.api };
}

/** The operator never sees Console instructions; the problem goes to the log for GreenReserve. */
function refuse(deps: CaddieDeps, where: string, g: Extract<CaddieGuard, { ok: false }>, status = 409) {
  (deps.log ?? defaultLog)({ ev: `caddie.${where}`, outcome: 'refused', problem: g.problem });
  return json({ error: UNAVAILABLE, code: 'refused' }, status);
}

type SessionObj = Awaited<ReturnType<CaddieApi['beta']['sessions']['retrieve']>>;
async function ownSession(deps: CaddieDeps, g: { login: CaddieLogin; cfg: CaddieConfig; api: CaddieApi }, sessionId: string, opts: { forDelete?: boolean } = {}): Promise<{ res: Response } | { session: SessionObj }> {
  let s: SessionObj;
  try { s = await g.api.beta.sessions.retrieve(sessionId); }
  catch (err) {
    return { res: apiErrorKind(err) === 'api 404' ? json({ error: 'That conversation is gone. Start a new one.', code: 'gone' }, 404) : json({ error: 'Couldn’t reach Caddie. Try again.' }, 502) };
  }
  if (!isOurSession(s as never, g.cfg, whoOf(g.login))) return { res: json({ error: 'That conversation isn’t yours.', code: 'gone' }, 404) };
  if (opts.forDelete) return { session: s };
  const check = checkCaddieSession(s as never, g.cfg, whoOf(g.login));
  if (!check.ok) return { res: check.problem === 'That conversation is closed.' ? json({ error: 'That conversation is closed. Start a new one.', code: 'gone' }, 409) : refuse(deps, 'session', check) };
  return { session: s };
}

async function history(api: CaddieApi, sessionId: string): Promise<Ev[]> {
  const out: Ev[] = [];
  // Newest first, so a cap only drops the oldest events: the calls that can be waiting are always read.
  for await (const e of api.beta.sessions.events.list(sessionId, { order: 'desc' })) {
    out.push(e as unknown as Ev);
    if (out.length >= MAX_HISTORY_EVENTS) break;
  }
  return out.reverse();
}

const toolCtx = (l: CaddieLogin): CaddieToolContext => ({ courseId: l.courseId, timezone: l.timezone, can: l.can });
// Perf (cold start): the tools and everything they read load on the first tool call, never for the status GET.
const runToolOf = (deps: CaddieDeps) => deps.runTool ?? (async (n: unknown, i: unknown, c: CaddieToolContext) => (await import('./caddie-tools')).runCaddieTool(n, i, c));

/** Runs one custom tool call for the signed-in login and returns the event that answers it (plus a card). */
async function runOne(deps: CaddieDeps, login: CaddieLogin, e: Ev, turn: Turn) {
  const id = String(e.id);
  const name = isCaddieTool(e.name) ? e.name : 'unknown';
  turn.calls++;
  let out: CaddieToolOutcome;
  let failed = false;
  if (turn.calls > MAX_TOOL_CALLS_PER_TURN) out = { content: 'That needed more lookups than Caddie does in one go. Answer with what you have, or ask the person to narrow the question.', isError: true };
  else if (name === 'draft_change' && turn.cards >= MAX_CARDS_PER_TURN) out = { content: `Only ${MAX_CARDS_PER_TURN} changes can be drafted at once. Ask the person to confirm these first.`, isError: true };
  else {
    try { out = await runToolOf(deps)(e.name, e.input, toolCtx(login)); }
    catch (err) {
      (deps.log ?? defaultLog)({ ev: 'caddie.tool_failed', tool: name, kind: err instanceof Error ? err.name : 'error' });
      out = { content: TOOL_FAILED, isError: true };
      failed = true;
    }
  }
  if (out.card) turn.cards++;
  turn.tools.push(`${name}${out.isError ? ':error' : ''}`);
  return {
    event: { type: 'user.custom_tool_result' as const, custom_tool_use_id: id, is_error: out.isError, content: [{ type: 'text' as const, text: out.content }] },
    card: out.card ? ({ t: 'card', id: `card-${id}`, card: out.card } as CaddieEvent) : null,
    failed,
  };
}

/** Answers everything waiting on us in a session's history: each custom tool call is run, each approval denied. */
async function settle(deps: CaddieDeps, g: { login: CaddieLogin; api: CaddieApi }, sessionId: string, events: Ev[], turn: Turn, answered: Set<string>): Promise<CaddieEvent[]> {
  const { asks, custom } = unsettled(events as never);
  const byId = new Map(events.map(e => [e.id, e]));
  const out: { type: string; [k: string]: unknown }[] = [];
  const cards: CaddieEvent[] = [];
  for (const a of asks) { answered.add(a.id); turn.denied++; out.push({ type: 'user.tool_confirmation', tool_use_id: a.id, result: 'deny', deny_message: DENY_MESSAGE }); }
  for (const id of custom) {
    const e = byId.get(id);
    if (!e) continue;
    answered.add(id);
    const r = await runOne(deps, g.login, e, turn);
    out.push(r.event);
    if (r.card) cards.push(r.card);
  }
  if (out.length) await g.api.beta.sessions.events.send(sessionId, { events: out as never });
  return cards;
}

/** Sessions this course started more than a day ago, deleted (ours only: our agent, environment, tag and course). */
/** Per-request limits for the cleanups (the SDK's default is a 10-minute timeout): one try, 10 s at most. */
export const CLEANUP_REQUEST = { timeout: 10_000, maxRetries: 0 } as const;
/** The per-start sweep's whole time budget, so a slow Anthropic never holds up a start for long. */
export const SWEEP_BUDGET_MS = 15_000;
/** The hourly cleanup's time budget (api/cron/hourly runs it as one step of a 300 s job). */
export const CLEANUP_BUDGET_MS = 60_000;

class DeadlineError extends Error { constructor() { super('deadline'); this.name = 'DeadlineError'; } }
/** `p`, or a DeadlineError after `ms`. The request itself is also given an abort signal for the same time, so the
 *  real SDK call is cancelled; this race is the guarantee even if a call ignores its signal. */
async function beforeDeadline<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new DeadlineError()), Math.max(1, ms)); })]);
  } finally { if (timer) clearTimeout(timer); }
}

type ListedSession = { id: string; status?: unknown; created_at?: unknown; environment_id?: unknown; agent?: { id?: unknown } | null; metadata?: Record<string, unknown> | null };

/**
 * Walks the agent's sessions created before the cutoff (documented filters agent_id and created_at[lt]; the SDK
 * iterator follows next_page) and deletes each one `mine` accepts, until the list ends, `max` are deleted or the time
 * budget is spent. Every list page and every delete carries CLEANUP_REQUEST and an abort signal for the time left, and
 * is raced against that same deadline, so a stalled request can't run past the budget.
 */
async function deleteOld(api: CaddieApi, cfg: CaddieConfig, opts: { now: Date; budgetMs: number; clock: () => number; order: 'asc' | 'desc'; scan?: number; max?: number; mine: (s: ListedSession) => boolean }) {
  const began = opts.clock();
  const left = () => opts.budgetMs - (opts.clock() - began);
  const out = { seen: 0, deleted: 0, failed: 0, stopped: 'done' as 'done' | 'budget' | 'error' };
  const signalFor = () => AbortSignal.timeout(Math.max(1, left()));
  const list = api.beta.sessions.list(
    { agent_id: cfg.agentId, 'created_at[lt]': new Date(opts.now.getTime() - SWEEP_AFTER_MS).toISOString(), order: opts.order, limit: 100 },
    { ...CLEANUP_REQUEST, signal: signalFor() },
  ) as unknown as AsyncIterable<ListedSession>;
  const it = list[Symbol.asyncIterator]();
  try {
    for (;;) {
      if (left() <= 0) { out.stopped = 'budget'; break; }
      const step = await beforeDeadline(it.next(), left());
      if (step.done) break;
      const s = step.value;
      out.seen++;
      if (opts.scan && out.seen > opts.scan) break;
      if (!opts.mine(s)) continue;
      if (Date.parse(String(s.created_at)) >= opts.now.getTime() - SWEEP_AFTER_MS) continue;
      if (s.status === 'running' || s.status === 'rescheduling') continue;
      if (left() <= 0) { out.stopped = 'budget'; break; }
      try { await beforeDeadline(api.beta.sessions.delete(s.id, {}, { ...CLEANUP_REQUEST, signal: signalFor() }), left()); out.deleted++; }
      catch (err) { out.failed++; if (err instanceof DeadlineError) { out.stopped = 'budget'; break; } }
      if (opts.max && out.deleted >= opts.max) break;
    }
  } catch (err) {
    out.stopped = err instanceof DeadlineError ? 'budget' : 'error';
  }
  return out;
}

/** Sessions this course started more than a day ago, deleted (ours only: our agent, environment, tag and course). */
async function sweep(deps: CaddieDeps, g: { login: CaddieLogin; cfg: CaddieConfig; api: CaddieApi }) {
  const r = await deleteOld(g.api, g.cfg, {
    now: (deps.now ?? (() => new Date()))(), budgetMs: SWEEP_BUDGET_MS, clock: Date.now, order: 'desc', scan: SWEEP_SCAN, max: SWEEP_DELETE,
    mine: s => { const md = s.metadata ?? {}; return s.agent?.id === g.cfg.agentId && s.environment_id === g.cfg.environmentId && md[CADDIE_TAG.key] === CADDIE_TAG.value && md[COURSE_KEY] === g.login.courseId; },
  });
  if (r.deleted || r.failed || r.stopped !== 'done') (deps.log ?? defaultLog)({ ev: 'caddie.sweep', ...r });
}

/**
 * The hourly cleanup (api/cron/hourly, cronRoute): deletes EVERY Caddie session older than SWEEP_AFTER_MS, any
 * course, whose agent, environment and purpose tag all match ours, until the list ends or the time budget is spent
 * (deleteOld above: each request has a 10 s timeout, no retry and an abort signal for the time left); the next hour
 * carries on. A running session is left (it can't be deleted while running). Awaited throughout; logs counts only.
 */
export async function cleanupOldSessions(deps: { api: CaddieApi | null; config: ReturnType<typeof caddieConfig>; log?: (e: Record<string, unknown>) => void; now?: () => Date; clock?: () => number; budgetMs?: number }): Promise<{ seen: number; deleted: number; failed: number; stopped: 'done' | 'budget' | 'off' | 'error' }> {
  const log = deps.log ?? defaultLog;
  if (!deps.config.ok || !deps.api) return { seen: 0, deleted: 0, failed: 0, stopped: 'off' };
  const cfg = deps.config.config;
  const out = await deleteOld(deps.api, cfg, {
    now: (deps.now ?? (() => new Date()))(), budgetMs: deps.budgetMs ?? CLEANUP_BUDGET_MS, clock: deps.clock ?? Date.now, order: 'asc',
    mine: s => { const md = s.metadata ?? {}; return s.agent?.id === cfg.agentId && s.environment_id === cfg.environmentId && md[CADDIE_TAG.key] === CADDIE_TAG.value; },
  });
  if (out.stopped === 'error') log({ ev: 'caddie.cleanup', outcome: 'error' });
  log({ ev: 'caddie.cleanup', ...out });
  return out;
}

// ── Handlers ────────────────────────────────────────────────────────────────────────────────────────────────────

/** POST: start a conversation from the stored agent, pinned to the version that passed the check. */
export async function start(deps: CaddieDeps, login: unknown): Promise<Response> {
  const g = gate(deps, login); if ('res' in g) return g.res;
  if (!g.login.accepted) return NOT_ACCEPTED();
  const log = deps.log ?? defaultLog;
  const now = (deps.now ?? (() => new Date()))();
  if (!(await deps.allow(`birdie:caddie:start:${g.login.actor}`, 30, 3600))) return json({ error: 'That’s a lot of new conversations. Try again later.' }, 429);
  if (!(await deps.allow(caddieCourseDayKey(g.login.courseId, g.login.timezone, now), CADDIE_CONVERSATIONS_PER_COURSE_PER_DAY, 86_400))) return json({ error: 'Your course has had today’s conversations with Caddie. Try again tomorrow, or write to us on Help.' }, 429);
  if (!(await deps.allow(caddiePlatformDayKey(now), CADDIE_CONVERSATIONS_PER_DAY, 86_400))) return json({ error: 'Caddie is resting for today. Everything it helps with is a page away in the menu.' }, 429);
  let agent: Awaited<ReturnType<CaddieApi['beta']['agents']['retrieve']>>;
  try { agent = await g.api.beta.agents.retrieve(g.cfg.agentId); }
  catch (err) { log({ ev: 'caddie.start', outcome: 'error', kind: apiErrorKind(err) }); return json({ error: 'Couldn’t reach Caddie. Try again.' }, 502); }
  if (agent.archived_at) return refuse(deps, 'start', { ok: false, problem: 'The agent is archived.' });
  const guard = checkCaddieAgent(agent as never);
  if (!guard.ok) return refuse(deps, 'start', guard);
  await sweep(deps, g);
  let s: Awaited<ReturnType<CaddieApi['beta']['sessions']['create']>>;
  try {
    s = await g.api.beta.sessions.create({
      agent: { type: 'agent', id: agent.id, version: agent.version },
      environment_id: g.cfg.environmentId,
      title: 'Caddie',
      metadata: { [CADDIE_TAG.key]: CADDIE_TAG.value, [COURSE_KEY]: g.login.courseId, [ACTOR_KEY]: g.login.actor, [VERSION_KEY]: String(agent.version) },
      budget: { type: 'limit', max_list_cost: { amount: CADDIE_SESSION_BUDGET_CENTS, currency: 'USD' } },
    });
  } catch (err) {
    log({ ev: 'caddie.start', outcome: 'error', kind: apiErrorKind(err) });
    return json({ error: 'Couldn’t start Caddie. Try again.' }, 502);
  }
  // Belt and braces: the session's own snapshot is what runs, so it must pass too. One that doesn't is deleted.
  const again = checkCaddieSession(s as never, g.cfg, whoOf(g.login));
  if (!again.ok) {
    try { await g.api.beta.sessions.delete(s.id); } catch (err) { log({ ev: 'caddie.start', outcome: 'delete_failed', kind: apiErrorKind(err) }); }
    return refuse(deps, 'start', again);
  }
  log({ ev: 'caddie.start', outcome: 'ok', courseId: g.login.courseId, agentVersion: agent.version });
  return json({ sessionId: s.id });
}

/** DELETE: delete the conversation at Anthropic (its events, container and checkpoints). Only this login's own. */
export async function remove(deps: CaddieDeps, login: unknown, sessionId: unknown): Promise<Response> {
  const g = gate(deps, login); if ('res' in g) return g.res;
  if (!isSessionId(sessionId)) return json({ error: 'No conversation to delete.' }, 400);
  const own = await ownSession(deps, g, sessionId, { forDelete: true });
  if ('res' in own) return own.res;
  const sleep = deps.sleep ?? ((ms: number) => new Promise(r => setTimeout(r, ms)));
  try {
    // Docs (client-patterns 6): a session still running refuses deletion; stop it, then wait for idle.
    let st = own.session.status;
    if (st === 'running' || st === 'rescheduling') {
      await g.api.beta.sessions.events.send(sessionId, { events: [{ type: 'user.interrupt' }] });
      for (let i = 0; i < 10 && (st === 'running' || st === 'rescheduling'); i++) { await sleep(300); st = (await g.api.beta.sessions.retrieve(sessionId)).status; }
    }
    if (st === 'running' || st === 'rescheduling') return json({ error: 'It’s still stopping. Try again in a moment.' }, 409);
    await g.api.beta.sessions.delete(sessionId);
    (deps.log ?? defaultLog)({ ev: 'caddie.delete', outcome: 'ok' });
    return json({ deleted: true });
  } catch (err) {
    (deps.log ?? defaultLog)({ ev: 'caddie.delete', outcome: 'error', kind: apiErrorKind(err) });
    return json({ error: 'Couldn’t delete it. Try again.' }, 502);
  }
}

/**
 * CADDIE-CLEAN: what the widget may show of the current turn (the events after the last user.message). Only the
 * turn's FINAL text: agent messages after its last tool call, and only once the turn ended normally (`finished`).
 * Text written before a tool call (the model thinking aloud) is never sent. If the last lookup failed on our side the
 * answer is WENT_WRONG instead of the model's words. Problems (session.error) are always included. Earlier turns are
 * left out: the widget already drew them. Pure.
 */
export function turnAnswer(events: Ev[], finished: boolean): CaddieEvent[] {
  const turn = events.slice(events.map(e => e.type).lastIndexOf('user.message') + 1);
  let lastTool = -1;
  turn.forEach((e, i) => { if (TOOL_USE.has(String(e.type))) lastTool = i; });
  const toolId = lastTool >= 0 ? String(turn[lastTool].id) : '';
  const failed = !!toolId && turn.some(e => e.type === 'user.custom_tool_result' && String(e.custom_tool_use_id) === toolId && e.is_error === true
    && Array.isArray(e.content) && (e.content as { text?: unknown }[]).some(b => b?.text === TOOL_FAILED));
  const out: CaddieEvent[] = [];
  turn.forEach((e, i) => {
    const ce = toCaddieEvent(e);
    if (!ce || ce.t === 'status' || ce.t === 'delta') return;
    if (ce.t === 'text' && (!finished || failed || i < lastTool)) return;
    out.push(ce);
  });
  if (finished && failed) out.push({ t: 'error', id: `fail-${toolId}`, text: WENT_WRONG });
  return out;
}

/** GET (poll): the conversation so far, after answering anything waiting on us. The widget's fallback when a stream ends early. */
export async function poll(deps: CaddieDeps, login: unknown, sessionId: unknown): Promise<Response> {
  const g = gate(deps, login); if ('res' in g) return g.res;
  if (!g.login.accepted) return NOT_ACCEPTED();
  if (!isSessionId(sessionId)) return json({ error: 'No conversation.' }, 400);
  if (!(await deps.allow(`birdie:caddie:poll:${g.login.actor}`, 1200, 3600))) return json({ error: 'Too many checks. Wait a minute.' }, 429);
  const own = await ownSession(deps, g, sessionId);
  if ('res' in own) return own.res;
  const turn: Turn = { calls: 0, cards: 0, tools: [], denied: 0 };
  try {
    const events = await history(g.api, sessionId);
    const answered = new Set<string>();
    const cards = await settle(deps, g, sessionId, events, turn, answered);
    // A card drafted while the stream was down is drawn again (a draft only reads), for this turn's drafts only.
    const lastAsk = events.map(e => e.type).lastIndexOf('user.message');
    const ok = new Set(events.filter(e => e.type === 'user.custom_tool_result' && e.is_error !== true).map(e => String(e.custom_tool_use_id)));
    for (const e of events.slice(lastAsk + 1)) {
      if (cards.length >= MAX_CARDS_PER_TURN) break;
      if (e.type !== 'agent.custom_tool_use' || e.name !== 'draft_change' || !ok.has(String(e.id)) || answered.has(String(e.id))) continue;
      try {
        const out = await runToolOf(deps)(e.name, e.input, toolCtx(g.login));
        if (out.card) cards.push({ t: 'card', id: `card-${String(e.id)}`, card: out.card });
      } catch { /* a card that can't be drawn again is left out; the answer says what it was */ }
    }
    if (turn.calls) (deps.log ?? defaultLog)({ ev: 'caddie.poll', courseId: g.login.courseId, tools: turn.tools, denied: turn.denied });
    const lastIdle = [...events].reverse().find(e => e.type === 'session.status_idle');
    const st = own.session.status;
    const pending = turn.calls > 0 || turn.denied > 0;
    const state = st === 'terminated' ? 'ended' : st === 'idle' && !pending && lastIdle && stopOf(lastIdle) !== 'requires_action' ? stateOf(stopOf(lastIdle)) : 'working';
    const out = [...turnAnswer(events, state === 'idle'), ...cards];
    return json({ events: out, state });
  } catch (err) {
    (deps.log ?? defaultLog)({ ev: 'caddie.poll', outcome: 'error', kind: apiErrorKind(err) });
    return json({ error: 'Couldn’t reach Caddie. Try again.' }, 502);
  }
}

/**
 * POST: send the person's question and stream the turn back as NDJSON lines of CaddieEvent, then one {t:'end', state}
 * line. Docs order: open the stream first, settle anything waiting (a user.message is refused while a call waits on
 * us), send, then read until the session is idle for a reason other than requires_action, or terminated. Each custom
 * tool call on the way is run for this login and answered; each approval request is denied. If the time budget runs
 * out first the last line is {t:'end', state:'working'} and the widget polls.
 */
export async function send(deps: CaddieDeps, login: unknown, body: unknown): Promise<Response> {
  const g = gate(deps, login); if ('res' in g) return g.res;
  if (!g.login.accepted) return NOT_ACCEPTED();
  const log = deps.log ?? defaultLog;
  const now = (deps.now ?? (() => new Date()))();
  // The old assistant's caps, on the same counters and, as there, before the question is looked at: the course's
  // questions per hour, then the operator platform day.
  if (!(await deps.allow(`birdie:course:${g.login.courseId}`, COURSE_PER_HOUR, 3600))) return json({ error: 'Caddie has answered a lot in the last hour. Give it a little while, or write to us on Help.' }, 429);
  if (!(await deps.allow(platformDayKey('operator', now), PLATFORM_PER_DAY.operator, 86_400))) return json({ error: 'Caddie is resting for today. Everything it helps with is a page away in the menu.' }, 429);
  const b = (body && typeof body === 'object' ? body : {}) as { sessionId?: unknown; text?: unknown };
  if (!isSessionId(b.sessionId)) return json({ error: 'Start a conversation first.' }, 400);
  const sessionId = b.sessionId;
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  if (!text) return json({ error: 'Type a question first.' }, 400);
  if (text.length > MAX_MESSAGE_CHARS) return json({ error: `Keep it under ${MAX_MESSAGE_CHARS} characters.` }, 400);
  const own = await ownSession(deps, g, sessionId);
  if ('res' in own) return own.res;
  if (own.session.status === 'terminated') return json({ error: 'That conversation has ended. Start a new one.', code: 'gone' }, 409);

  const api = g.api;
  const abort = new AbortController();
  const started = Date.now();
  const turn: Turn = { calls: 0, cards: 0, tools: [], denied: 0 };
  // Calls already answered, so one seen both in the history and on the stream is answered once (a second answer is a 400).
  const answered = new Set<string>();
  let stream: AsyncIterable<unknown>;
  let sentId: string | null = null;
  let early: CaddieEvent[] = [];
  try {
    stream = await api.beta.sessions.events.stream(sessionId, {}, { signal: abort.signal }) as unknown as AsyncIterable<unknown>;
    early = await settle(deps, g, sessionId, await history(api, sessionId), turn, answered);
    // The person's text was checked against MAX_MESSAGE_CHARS above; the course-time line (~70 characters) is ours.
    const sent = await api.beta.sessions.events.send(sessionId, { events: [{ type: 'user.message', content: [{ type: 'text', text: withCourseTime(text, g.login.timezone, now) }] }] });
    sentId = sent.data?.find(e => e.type === 'user.message')?.id ?? null;
  } catch (err) {
    abort.abort();
    log({ ev: 'caddie.turn', outcome: 'error', kind: apiErrorKind(err), ms: Date.now() - started });
    // A session paused at its budget refuses a new user.message with a 400 naming the budget (docs: Session budgets).
    if (isBudgetRefusal(err)) return json({ error: BUDGET_WORDS, code: 'gone' }, 409);
    return json({ error: 'Couldn’t send that. Try again.' }, 502);
  }

  const budgetMs = deps.turnBudgetMs ?? TURN_BUDGET_MS;
  const enc = new TextEncoder();
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const body$ = new ReadableStream<Uint8Array>({
    async start(controller) {
      const line = (o: unknown) => { try { controller.enqueue(enc.encode(JSON.stringify(o) + '\n')); } catch { /* the widget left; keep answering */ } };
      const timer = setTimeout(() => abort.abort(), budgetMs);
      let stop = 'timeout';
      let state = 'working';
      let ours = false; // our message has been processed: only an idle after that ends this turn
      // CADDIE-CLEAN: the turn's text is held until the turn ends normally; a tool call after it means it was the
      // model thinking aloud, so it is dropped (never sent). No live preview: the widget shows its typing dots.
      let held: CaddieEvent[] = [];
      let lastFail: string | null = null; // the last lookup threw on our side: the answer is WENT_WRONG
      try {
        for (const c of early) line(c);
        for await (const raw of stream) {
          const e = raw as Ev;
          if (e.type === 'user.message' && e.processed_at && (sentId === null || e.id === sentId)) { ours = true; held = []; lastFail = null; }
          if (TOOL_USE.has(String(e.type))) { held = []; lastFail = null; }
          if (e.type === 'agent.custom_tool_use' && typeof e.id === 'string' && !answered.has(e.id)) {
            answered.add(e.id);
            line({ t: 'status', id: e.id, text: 'Looking that up…' });
            const r = await runOne(deps, g.login, e, turn);
            if (r.failed) lastFail = e.id;
            await api.beta.sessions.events.send(sessionId, { events: [r.event] });
            if (r.card) line(r.card);
            continue;
          }
          if ((e.type === 'agent.tool_use' || e.type === 'agent.mcp_tool_use') && typeof e.id === 'string') {
            line({ t: 'status', id: e.id, text: 'Looking that up…' });
            if (e.evaluated_permission === 'ask' && !answered.has(e.id)) {
              answered.add(e.id); turn.denied++;
              await api.beta.sessions.events.send(sessionId, { events: [{ type: 'user.tool_confirmation', tool_use_id: e.id, result: 'deny', deny_message: DENY_MESSAGE }] });
            } else if (e.evaluated_permission === 'allow') {
              // The guard makes this impossible (no toolsets, no MCP); this is the alarm if it happens anyway.
              await api.beta.sessions.events.send(sessionId, { events: [{ type: 'user.interrupt' }] });
              log({ ev: 'caddie.unexpected_tool', courseId: g.login.courseId, type: String(e.type) });
              line({ t: 'error', id: `x-${e.id}`, text: 'Stopped: Caddie tried something it isn’t allowed to.' });
            }
            continue;
          }
          if (e.type === 'span.model_request_end') {
            const u = (e.model_usage ?? {}) as Record<string, unknown>;
            usage.input += Number(u.input_tokens) || 0; usage.output += Number(u.output_tokens) || 0;
            usage.cacheRead += Number(u.cache_read_input_tokens) || 0; usage.cacheWrite += Number(u.cache_creation_input_tokens) || 0;
          }
          const ce = toCaddieEvent(e);
          if (ce?.t === 'text') held.push(ce);
          else if (ce && ce.t !== 'delta') line(ce);
          if (e.type === 'session.status_terminated') { stop = 'terminated'; state = 'ended'; break; }
          if (e.type === 'session.status_idle' && ours && stopOf(e) !== 'requires_action') {
            stop = stopOf(e); state = stateOf(stop);
            if (state === 'idle') {
              if (lastFail) line({ t: 'error', id: `fail-${lastFail}`, text: WENT_WRONG });
              else for (const h of held) line(h);
            }
            break;
          }
        }
      } catch (err) {
        if (!abort.signal.aborted) { stop = 'stream_error'; log({ ev: 'caddie.stream', outcome: 'error', kind: apiErrorKind(err) }); }
      } finally {
        clearTimeout(timer);
        abort.abort();
        // Never the words: tokens, tool names, how it ended.
        log({ ev: 'caddie.turn', courseId: g.login.courseId, stop, ms: Date.now() - started, inputTokens: usage.input, outputTokens: usage.output, cacheRead: usage.cacheRead, cacheWrite: usage.cacheWrite, tools: turn.tools, cards: turn.cards, denied: turn.denied });
        line({ t: 'end', state });
        try { controller.close(); } catch { /* already closed */ }
      }
    },
    cancel() { abort.abort(); },
  });
  return new Response(body$, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
}
