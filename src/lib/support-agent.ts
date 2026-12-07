// SUPPORT-AGENT (Cam 2026-12-07: "owner only, read-only, built now"): Cam's Console Managed Agent ("GreenReserve
// support agent", MCP connectors Stripe, Resend, Twilio, Notion, GitHub, Slack, Cal.com) answering him inside the
// admin. Server only. The routes (src/app/api/admin/support-agent) gate to the owner and then call these handlers,
// which check the owner AGAIN (a handler never runs for anyone else, whatever calls it).
//
// Read-only, enforced here and not left to Console settings:
//   - before a conversation starts, the agent is fetched and checkReadOnly() (lib/support-agent-guard) must pass; the
//     session is then pinned to the exact version that passed, so a later edit in the Console can't slip in;
//   - every turn re-reads the session and checks its own snapshot of the agent the same way, plus that it is ours
//     (our agent, our environment, our metadata tag, no attached repos or files);
//   - any call that asks for approval is denied by this server, always; a custom tool call gets an error result;
//   - a tool call that ran but isn't a read tool (it can't be, if the guard passed) stops the turn and is logged.
// Nothing of the conversation is stored by us: no model, no table. Anthropic keeps the session's events until the
// session is deleted (the page's "Delete this conversation" calls sessions.delete). Logs carry tokens, tool names and
// how the turn ended, never the words (like lib/assistant/prompt logAssistant).
//
// SDK calls used, all documented (claude-api skill, managed-agents-core/events/client-patterns, typescript README):
// beta.agents.retrieve, beta.sessions.create/retrieve/delete, beta.sessions.events.stream/list/send.
import type Anthropic from '@anthropic-ai/sdk';
import { checkReadOnly, unsettled, toClientEvent, isReadToolName, isSandboxReadTool, type ClientEvent, type GuardResult } from './support-agent-guard';

/** Tag on every session we create; a session without it is not ours and is refused. */
export const SESSION_TAG = { key: 'gr_purpose', value: 'admin-support-agent' } as const;
/** Metadata key holding the adminId of the owner who started the session; every later call must be that owner. */
export const OWNER_TAG = 'gr_owner';
/** Platform-wide ceiling on new conversations per UTC day (each can spend up to SESSION_BUDGET_CENTS): 5 = $15 a day at most (Cam 2026-12-07; was 20). */
export const CONVERSATIONS_PER_DAY = 5;
/** Hard spend cap per conversation (docs: Session budgets). Minor units: "300" = $3.00 (Cam 2026-12-07; was $5). The page's budget message (admin/support-agent/logic) says the same. */
export const SESSION_BUDGET_CENTS = '300';
/** How long one streamed turn may run before the page switches to polling (route maxDuration is 300). */
export const TURN_BUDGET_MS = 270_000;
export const MAX_MESSAGE_CHARS = 4000;
const MAX_HISTORY_EVENTS = 3000;

export const DENY_MESSAGE = 'Denied: this agent is read-only in GreenReserve. It cannot charge, refund, send email or texts, post, edit, push, book or cancel.';

/** What the page shows Cam: what it reads and what it can never do. */
export const SYSTEM_NOTE = 'Reads Stripe, Resend, Twilio, Notion, GitHub, Slack and Cal.com. It can never refund, charge, send email or texts, post to Slack, edit Notion, push to GitHub, or book or cancel on Cal.com. Anything that asks permission is refused.';

export type SupportAgentConfig = { agentId: string; environmentId: string; vaultIds: string[] };

/** SUPPORT_AGENT_ID, SUPPORT_ENVIRONMENT_ID and SUPPORT_VAULT_IDS (comma-separated; the vault holds the connectors'
 * credentials, and a session gets them only through vault_ids) plus the key. IDs, not secrets: kept in Vercel env. */
export function supportAgentConfig(env: Record<string, string | undefined> = process.env): { ok: true; config: SupportAgentConfig } | { ok: false; problem: string } {
  const agentId = (env.SUPPORT_AGENT_ID ?? '').trim();
  const environmentId = (env.SUPPORT_ENVIRONMENT_ID ?? '').trim();
  const vaultIds = (env.SUPPORT_VAULT_IDS ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!(env.ANTHROPIC_API_KEY ?? '').trim()) return { ok: false, problem: 'No Anthropic key on the server.' };
  if (!agentId || !environmentId || !vaultIds.length) return { ok: false, problem: 'Not set up yet: SUPPORT_AGENT_ID, SUPPORT_ENVIRONMENT_ID and SUPPORT_VAULT_IDS are needed in Vercel.' };
  if (!/^agent_[A-Za-z0-9]{1,100}$/.test(agentId)) return { ok: false, problem: 'SUPPORT_AGENT_ID doesn’t look like an agent ID (agent_…).' };
  if (!/^env_[A-Za-z0-9]{1,100}$/.test(environmentId)) return { ok: false, problem: 'SUPPORT_ENVIRONMENT_ID doesn’t look like an environment ID (env_…).' };
  if (vaultIds.length > 10 || vaultIds.some(v => !/^vlt_[A-Za-z0-9]{1,100}$/.test(v))) return { ok: false, problem: 'SUPPORT_VAULT_IDS must be vault IDs (vlt_…), separated by commas.' };
  return { ok: true, config: { agentId, environmentId, vaultIds } };
}

export const isSessionId = (s: unknown): s is string => typeof s === 'string' && /^sesn_[A-Za-z0-9]{1,100}$/.test(s);

/** The owner, signed in at /admin/cam (role owner, second factor, a live OwnerSession). Nobody else. */
export type OwnerLike = { role?: string; mfa?: boolean; ownerSessionId?: string; adminId?: string } | null | undefined;
export const isLiveOwner = (s: OwnerLike): s is { role: 'owner'; mfa: true; ownerSessionId: string; adminId: string } & object =>
  !!s && s.role === 'owner' && s.mfa === true && typeof s.ownerSessionId === 'string' && s.ownerSessionId.length > 0 && typeof s.adminId === 'string';

/** The part of the SDK client these handlers use (the real client is passed in production; tests pass a fake). */
export type SupportAgentApi = {
  beta: {
    agents: Pick<Anthropic['beta']['agents'], 'retrieve'>;
    sessions: Pick<Anthropic['beta']['sessions'], 'create' | 'retrieve' | 'delete'> & {
      events: Pick<Anthropic['beta']['sessions']['events'], 'stream' | 'list' | 'send'>;
    };
  };
};

export type Deps = {
  api: SupportAgentApi | null;
  config: ReturnType<typeof supportAgentConfig>;
  /** False = over the limit (or the counter is broken: the keys start with "birdie:", so it fails closed). */
  allow: (key: string, limit: number, windowSeconds: number) => Promise<boolean>;
  log?: (entry: Record<string, unknown>) => void;
  turnBudgetMs?: number;
  /** Records a start or delete in the admin audit log (routes pass auditAdmin; no message text ever goes in). */
  audit?: (action: 'support_agent_start' | 'support_agent_delete', sessionId: string) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
};

export const BUDGET_WORDS = 'This conversation reached its $3 limit. Start a new conversation.';
export function isBudgetRefusal(err: unknown): boolean {
  const e = err as { status?: unknown; message?: unknown };
  return e?.status === 400 && typeof e.message === 'string' && /budget/i.test(e.message);
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const OWNER_ONLY = () => json({ error: 'Owner only.' }, 403);
const defaultLog = (entry: Record<string, unknown>) => console.log(JSON.stringify(entry));

function apiErrorKind(err: unknown): string {
  const status = (err as { status?: unknown })?.status;
  if (typeof status === 'number') return `api ${status}`;
  const name = (err as { name?: unknown })?.name;
  return name === 'AbortError' ? 'aborted' : 'error';
}

/** Refuse an agent the guard rejects, in words Cam can act on. */
const refuse = (g: Extract<GuardResult, { ok: false }>) => json({ error: `Refused: the agent isn’t read-only. ${g.problem}`, code: 'not_read_only' }, 409);

/**
 * A session is ours and still read-only: our agent and environment, our tag, nothing mounted, and its own snapshot of
 * the agent passes the guard. Returns the session, or the Response that refuses.
 */
type LiveOwner = { role: 'owner'; mfa: true; ownerSessionId: string; adminId: string };
type SessionObj = Awaited<ReturnType<SupportAgentApi['beta']['sessions']['retrieve']>>;
async function ownSession(deps: Deps, cfg: SupportAgentConfig, owner: LiveOwner, sessionId: string, opts: { forDelete?: boolean } = {}): Promise<{ res: Response } | { session: SessionObj }> {
  let s: Awaited<ReturnType<SupportAgentApi['beta']['sessions']['retrieve']>>;
  try { s = await deps.api!.beta.sessions.retrieve(sessionId); }
  catch (err) {
    const kind = apiErrorKind(err);
    return { res: kind === 'api 404' ? json({ error: 'That conversation is gone. Start a new one.', code: 'gone' }, 404) : json({ error: 'Couldn’t reach Anthropic. Try again.' }, 502) } as const;
  }
  const mine = s.agent?.id === cfg.agentId && s.environment_id === cfg.environmentId && s.metadata?.[SESSION_TAG.key] === SESSION_TAG.value && s.metadata?.[OWNER_TAG] === owner.adminId;
  if (!mine) return { res: json({ error: 'That conversation isn’t one of this page’s.' }, 404) } as const;
  if (opts.forDelete) return { session: s } as const;
  if (s.archived_at) return { res: json({ error: 'That conversation is closed. Start a new one.', code: 'gone' }, 409) } as const;
  if (Array.isArray(s.resources) && s.resources.length) return { res: json({ error: 'Refused: files or repositories are attached to that conversation.', code: 'not_read_only' }, 409) } as const;
  const g = checkReadOnly(s.agent);
  if (!g.ok) return { res: refuse(g) } as const;
  return { session: s } as const;
}

/** Deny every pending approval and answer every custom tool call with an error, so nothing waits on us. */
async function settle(deps: Deps, sessionId: string, events: { id?: unknown; type?: unknown; [k: string]: unknown }[]) {
  const { asks, custom } = unsettled(events);
  const ids = [...asks.map(a => a.id), ...custom];
  if (!ids.length) return { denied: 0, ids };
  await deps.api!.beta.sessions.events.send(sessionId, {
    events: [
      ...asks.map(a => ({ type: 'user.tool_confirmation' as const, tool_use_id: a.id, result: 'deny' as const, deny_message: DENY_MESSAGE })),
      ...custom.map(id => ({ type: 'user.custom_tool_result' as const, custom_tool_use_id: id, is_error: true, content: [{ type: 'text' as const, text: DENY_MESSAGE }] })),
    ],
  });
  return { denied: ids.length, ids };
}

async function history(deps: Deps, sessionId: string) {
  const out: { id?: unknown; type?: unknown; [k: string]: unknown }[] = [];
  // Newest first, so a cap only ever drops the oldest events: the latest approval requests (the ones that can be
  // waiting) and their confirmations are always read. Returned oldest first.
  for await (const e of deps.api!.beta.sessions.events.list(sessionId, { order: 'desc' })) {
    out.push(e as unknown as { id?: unknown; type?: unknown });
    if (out.length >= MAX_HISTORY_EVENTS) break;
  }
  return out.reverse();
}

/** A tool call that ran must be a read tool. The guard makes anything else impossible; this is the alarm if it isn't. */
function ranUnexpected(e: { type?: unknown; name?: unknown; mcp_server_name?: unknown; evaluated_permission?: unknown }) {
  if (e.evaluated_permission !== 'allow') return false;
  if (e.type === 'agent.mcp_tool_use') return !isReadToolName(String(e.name ?? ''), String(e.mcp_server_name ?? ''));
  if (e.type === 'agent.tool_use') return !isSandboxReadTool(e.name);
  return false;
}

function gateCommon(deps: Deps, owner: OwnerLike): { res: Response } | { owner: LiveOwner; cfg: SupportAgentConfig } {
  if (!isLiveOwner(owner)) return { res: OWNER_ONLY() } as const;
  if (!deps.config.ok) return { res: json({ error: deps.config.problem, code: 'not_set_up' }, 503) } as const;
  if (!deps.api) return { res: json({ error: 'No Anthropic key on the server.', code: 'not_set_up' }, 503) } as const;
  return { owner, cfg: deps.config.config } as const;
}

// ── Handlers ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** GET: is it set up, and does the agent pass the read-only check right now? */
export async function status(deps: Deps, owner: OwnerLike): Promise<Response> {
  if (!isLiveOwner(owner)) return OWNER_ONLY();
  const note = SYSTEM_NOTE;
  if (!deps.config.ok || !deps.api) return json({ ready: false, setUp: false, problem: deps.config.ok ? 'No Anthropic key on the server.' : deps.config.problem, note });
  try {
    const agent = await deps.api.beta.agents.retrieve(deps.config.config.agentId);
    if (agent.archived_at) return json({ ready: false, setUp: true, problem: 'That agent is archived in the Console.', note });
    const g = checkReadOnly(agent);
    return json(g.ok ? { ready: true, setUp: true, note } : { ready: false, setUp: true, problem: `Refused: the agent isn’t read-only. ${g.problem}`, note });
  } catch (err) {
    (deps.log ?? defaultLog)({ ev: 'support_agent.status', outcome: 'error', kind: apiErrorKind(err) });
    return json({ ready: false, setUp: true, problem: apiErrorKind(err) === 'api 404' ? 'Anthropic has no agent with SUPPORT_AGENT_ID.' : 'Couldn’t reach Anthropic. Try again.', note }, 502);
  }
}

/** POST: start a conversation from the stored agent, pinned to the version that passed the check. */
export async function start(deps: Deps, owner: OwnerLike): Promise<Response> {
  const g = gateCommon(deps, owner); if ('res' in g) return g.res;
  const log = deps.log ?? defaultLog;
  if (!(await deps.allow(`birdie:support-agent:start:${g.owner.adminId}`, 30, 3600))) return json({ error: 'That’s a lot of new conversations for now. Try again later.' }, 429);
  // The spend ceiling across all conversations: fails closed (birdie: key), so a broken counter never uncaps spend.
  if (!(await deps.allow(`birdie:support-agent:day:${new Date().toISOString().slice(0, 10)}`, CONVERSATIONS_PER_DAY, 86_400))) return json({ error: `That’s today’s ${CONVERSATIONS_PER_DAY} conversations. Try again tomorrow.` }, 429);
  let agent: Awaited<ReturnType<SupportAgentApi['beta']['agents']['retrieve']>>;
  try { agent = await deps.api!.beta.agents.retrieve(g.cfg.agentId); }
  catch (err) { log({ ev: 'support_agent.start', outcome: 'error', kind: apiErrorKind(err) }); return json({ error: 'Couldn’t reach Anthropic. Try again.' }, 502); }
  if (agent.archived_at) return json({ error: 'That agent is archived in the Console.' }, 409);
  const guard = checkReadOnly(agent);
  if (!guard.ok) { log({ ev: 'support_agent.start', outcome: 'refused_not_read_only' }); return refuse(guard); }
  try {
    const s = await deps.api!.beta.sessions.create({
      agent: { type: 'agent', id: agent.id, version: agent.version },
      environment_id: g.cfg.environmentId,
      vault_ids: g.cfg.vaultIds,
      title: 'GreenReserve admin',
      metadata: { [SESSION_TAG.key]: SESSION_TAG.value, [OWNER_TAG]: g.owner.adminId },
      budget: { type: 'limit', max_list_cost: { amount: SESSION_BUDGET_CENTS, currency: 'USD' } },
    });
    // Belt and braces: the session's own snapshot must pass too (it is what runs).
    const again = checkReadOnly(s.agent);
    if (!again.ok) { log({ ev: 'support_agent.start', outcome: 'refused_snapshot' }); return refuse(again); }
    log({ ev: 'support_agent.start', outcome: 'ok', agentVersion: agent.version, readTools: guard.readTools.length });
    if (deps.audit) await deps.audit('support_agent_start', s.id);
    return json({ sessionId: s.id });
  } catch (err) {
    log({ ev: 'support_agent.start', outcome: 'error', kind: apiErrorKind(err) });
    return json({ error: 'Couldn’t start a conversation. Try again.' }, 502);
  }
}

/** DELETE: delete the conversation at Anthropic (its events, container and checkpoints). Only one of ours. */
export async function remove(deps: Deps, owner: OwnerLike, sessionId: unknown): Promise<Response> {
  const g = gateCommon(deps, owner); if ('res' in g) return g.res;
  if (!isSessionId(sessionId)) return json({ error: 'No conversation to delete.' }, 400);
  const own = await ownSession(deps, g.cfg, g.owner, sessionId, { forDelete: true });
  if ('res' in own) return own.res;
  const sleep = deps.sleep ?? ((ms: number) => new Promise(r => setTimeout(r, ms)));
  const api = deps.api!;
  try {
    // Docs (client-patterns 6): a session still running refuses deletion; stop it, then wait for idle.
    let st = own.session.status;
    if (st === 'running' || st === 'rescheduling') {
      await api.beta.sessions.events.send(sessionId, { events: [{ type: 'user.interrupt' }] });
      for (let i = 0; i < 10 && (st === 'running' || st === 'rescheduling'); i++) { await sleep(300); st = (await api.beta.sessions.retrieve(sessionId)).status; }
    }
    if (st === 'running' || st === 'rescheduling') return json({ error: 'It’s still stopping. Try again in a moment.' }, 409);
    await api.beta.sessions.delete(sessionId);
    (deps.log ?? defaultLog)({ ev: 'support_agent.delete', outcome: 'ok' });
    if (deps.audit) await deps.audit('support_agent_delete', sessionId);
    return json({ deleted: true });
  } catch (err) {
    (deps.log ?? defaultLog)({ ev: 'support_agent.delete', outcome: 'error', kind: apiErrorKind(err) });
    return json({ error: 'Couldn’t delete it. Try again.' }, 502);
  }
}

/** GET (poll): the conversation so far, after denying anything waiting on us. The page's fallback when a stream ends early. */
export async function poll(deps: Deps, owner: OwnerLike, sessionId: unknown): Promise<Response> {
  const g = gateCommon(deps, owner); if ('res' in g) return g.res;
  if (!isSessionId(sessionId)) return json({ error: 'No conversation.' }, 400);
  if (!(await deps.allow(`birdie:support-agent:poll:${g.owner.adminId}`, 1200, 3600))) return json({ error: 'Too many checks. Wait a minute.' }, 429);
  const own = await ownSession(deps, g.cfg, g.owner, sessionId);
  if ('res' in own) return own.res;
  try {
    const events = await history(deps, sessionId);
    const { denied } = await settle(deps, sessionId, events);
    if (denied) (deps.log ?? defaultLog)({ ev: 'support_agent.denied', count: denied, via: 'poll' });
    const out = events.map(toClientEvent).filter((e): e is ClientEvent => !!e);
    const lastIdle = [...out].reverse().find(e => e.t === 'idle') as Extract<ClientEvent, { t: 'idle' }> | undefined;
    const st = own.session.status;
    const state = st === 'terminated' ? 'ended'
      : st === 'idle' && !denied && lastIdle?.stop !== 'requires_action' ? (lastIdle?.stop === 'budget_reached' ? 'budget' : lastIdle?.stop === 'retries_exhausted' ? 'failed' : 'idle')
      : 'working';
    return json({ events: out, state });
  } catch (err) {
    (deps.log ?? defaultLog)({ ev: 'support_agent.poll', outcome: 'error', kind: apiErrorKind(err) });
    return json({ error: 'Couldn’t reach Anthropic. Try again.' }, 502);
  }
}

/**
 * POST: send Cam's message and stream the turn back as NDJSON lines of ClientEvent, then one {t:'end', state} line.
 * Docs order: open the stream first, settle anything waiting (a user.message is refused while a call waits on us),
 * send, then read until the session is idle for a reason other than requires_action, or terminated. Each approval
 * request on the way is denied at once. If the time budget runs out first the last line is {t:'end', state:'working'}
 * and the page polls.
 */
export async function send(deps: Deps, owner: OwnerLike, body: unknown): Promise<Response> {
  const g = gateCommon(deps, owner); if ('res' in g) return g.res;
  const b = (body && typeof body === 'object' ? body : {}) as { sessionId?: unknown; text?: unknown };
  if (!isSessionId(b.sessionId)) return json({ error: 'Start a conversation first.' }, 400);
  const sessionId = b.sessionId;
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  if (!text) return json({ error: 'Type a question first.' }, 400);
  if (text.length > MAX_MESSAGE_CHARS) return json({ error: `Keep it under ${MAX_MESSAGE_CHARS} characters.` }, 400);
  const log = deps.log ?? defaultLog;
  if (!(await deps.allow(`birdie:support-agent:msg:${g.owner.adminId}`, 60, 3600))) return json({ error: 'That’s a lot of questions for now. Try again later.' }, 429);
  const own = await ownSession(deps, g.cfg, g.owner, sessionId);
  if ('res' in own) return own.res;
  if (own.session.status === 'terminated') return json({ error: 'That conversation has ended. Start a new one.', code: 'gone' }, 409);

  const api = deps.api!;
  const abort = new AbortController();
  const started = Date.now();
  let stream: AsyncIterable<unknown> & { controller?: AbortController };
  let sentId: string | null = null;
  // Calls already answered, so one seen both in the history and on the stream is answered once (a second answer is a 400).
  const answered = new Set<string>();
  try {
    stream = await api.beta.sessions.events.stream(sessionId, {}, { signal: abort.signal }) as unknown as AsyncIterable<unknown>;
    for (const id of (await settle(deps, sessionId, await history(deps, sessionId))).ids) answered.add(id);
    const sent = await api.beta.sessions.events.send(sessionId, { events: [{ type: 'user.message', content: [{ type: 'text', text }] }] });
    sentId = sent.data?.find(e => e.type === 'user.message')?.id ?? null;
  } catch (err) {
    abort.abort();
    log({ ev: 'support_agent.turn', outcome: 'error', kind: apiErrorKind(err), ms: Date.now() - started });
    // A session paused at its budget refuses a new user.message with a 400 naming the budget (docs: Session budgets).
    if (isBudgetRefusal(err)) return json({ error: BUDGET_WORDS, code: 'gone' }, 409);
    return json({ error: 'Couldn’t send that. Try again.' }, 502);
  }

  const budgetMs = deps.turnBudgetMs ?? TURN_BUDGET_MS;
  const enc = new TextEncoder();
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const tools: string[] = [];
  let denied = answered.size;
  const body$ = new ReadableStream<Uint8Array>({
    async start(controller) {
      const line = (o: unknown) => { try { controller.enqueue(enc.encode(JSON.stringify(o) + '\n')); } catch { /* the page left; keep settling */ } };
      const timer = setTimeout(() => abort.abort(), budgetMs);
      let stop = 'timeout';
      let state: string = 'working';
      let ours = false; // our message has been processed: only an idle after that ends this turn
      try {
        for await (const raw of stream) {
          const e = raw as { id?: unknown; type?: unknown; [k: string]: unknown };
          if (e.type === 'user.message' && e.processed_at && (sentId === null || e.id === sentId)) ours = true;
          if ((e.type === 'agent.tool_use' || e.type === 'agent.mcp_tool_use') && typeof e.id === 'string') {
            tools.push(`${String(e.mcp_server_name ?? 'sandbox')}:${String(e.name ?? '')}${e.evaluated_permission === 'allow' ? '' : ':' + String(e.evaluated_permission ?? '')}`);
            if (e.evaluated_permission === 'ask' && !answered.has(e.id)) {
              answered.add(e.id);
              await api.beta.sessions.events.send(sessionId, { events: [{ type: 'user.tool_confirmation', tool_use_id: e.id, result: 'deny', deny_message: DENY_MESSAGE }] });
              denied++;
            } else if (ranUnexpected(e)) {
              await api.beta.sessions.events.send(sessionId, { events: [{ type: 'user.interrupt' }] });
              log({ ev: 'support_agent.unexpected_tool', tool: String(e.name ?? ''), server: String(e.mcp_server_name ?? 'sandbox') });
              line({ t: 'error', id: `x-${e.id}`, text: 'Stopped: a tool that isn’t read-only ran. Check the agent in the Console.' });
            }
          }
          if (e.type === 'agent.custom_tool_use' && typeof e.id === 'string' && !answered.has(e.id)) {
            answered.add(e.id);
            await api.beta.sessions.events.send(sessionId, { events: [{ type: 'user.custom_tool_result', custom_tool_use_id: e.id, is_error: true, content: [{ type: 'text', text: DENY_MESSAGE }] }] });
            denied++;
          }
          if (e.type === 'span.model_request_end') {
            const u = (e.model_usage ?? {}) as Record<string, unknown>;
            usage.input += Number(u.input_tokens) || 0; usage.output += Number(u.output_tokens) || 0;
            usage.cacheRead += Number(u.cache_read_input_tokens) || 0; usage.cacheWrite += Number(u.cache_creation_input_tokens) || 0;
          }
          const ce = toClientEvent(e);
          if (ce) line(ce);
          if (e.type === 'session.status_terminated') { stop = 'terminated'; state = 'ended'; break; }
          if (e.type === 'session.status_idle' && ce?.t === 'idle' && ce.stop !== 'requires_action' && ours) {
            stop = ce.stop;
            state = ce.stop === 'budget_reached' ? 'budget' : ce.stop === 'retries_exhausted' ? 'failed' : 'idle';
            break;
          }
        }
      } catch (err) {
        if (!abort.signal.aborted) { stop = 'stream_error'; log({ ev: 'support_agent.stream', outcome: 'error', kind: apiErrorKind(err) }); }
      } finally {
        clearTimeout(timer);
        abort.abort();
        log({ ev: 'support_agent.turn', stop, ms: Date.now() - started, inputTokens: usage.input, outputTokens: usage.output, cacheRead: usage.cacheRead, cacheWrite: usage.cacheWrite, tools, denied });
        line({ t: 'end', state });
        try { controller.close(); } catch { /* already closed */ }
      }
    },
    cancel() { abort.abort(); },
  });
  return new Response(body$, { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' } });
}
