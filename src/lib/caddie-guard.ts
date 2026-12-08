// CADDIE (Cam 2026-12-07): the rule for the Console Managed Agent "Caddie", checked by OUR server, never trusted to
// Console settings. Pure: no SDK, no database, no env. lib/caddie.ts calls it before a conversation starts (against
// the agent) and again on every turn (against the session's own snapshot of the agent, which is what runs).
//
// What an agent must look like to pass (shapes from the Managed Agents docs, shared/managed-agents-core.md and
// managed-agents-tools.md):
//   - no MCP servers and no `mcp_toolset` (a connector would reach outside GreenReserve);
//   - no `agent_toolset_20260401` at all, not even with every tool off (bash, files and the web have no job here);
//   - no skills and no multiagent block (a roster agent, an advisor or a workflow brings its own tools);
//   - custom tools named EXACTLY the seven below, or the seven plus exactly `get_help` (the optional eighth: how-to
//     answers from the dashboard guide, no course data; optional so the live agent keeps working before it is added
//     in the Console): none of the seven missing, nothing else, no duplicates. Every custom tool runs on our server
//     (lib/caddie-tools), for the signed-in login's own course only.
// Adding a tool here widens what Caddie can do: Cam only.

/** The seven custom tools, in the order the Console lists them. */
export const CADDIE_TOOLS = [
  'get_tee_sheet', 'get_booking', 'get_revenue_summary', 'get_members', 'get_course_settings', 'get_weather', 'draft_change',
] as const;
/** Tools the agent MAY also have (CADDIE help answers, Cam 2026-12-07). Only these, and only once each. */
export const CADDIE_OPTIONAL_TOOLS = ['get_help'] as const;
export type CaddieToolName = typeof CADDIE_TOOLS[number] | typeof CADDIE_OPTIONAL_TOOLS[number];
export const isCaddieTool = (n: unknown): n is CaddieToolName => typeof n === 'string'
  && ((CADDIE_TOOLS as readonly string[]).includes(n) || (CADDIE_OPTIONAL_TOOLS as readonly string[]).includes(n));

export type CaddieGuard = { ok: true } | { ok: false; problem: string };
const fail = (problem: string): CaddieGuard => ({ ok: false, problem });

// Loose shapes: the agent comes from the API (or a test), so nothing here trusts a field to exist.
type Tool = { type?: unknown; name?: unknown };
export type CaddieAgentLike = { tools?: unknown; mcp_servers?: unknown; skills?: unknown; multiagent?: unknown };

const emptyList = (v: unknown) => v == null || (Array.isArray(v) && v.length === 0);

/** The check. Any shape it doesn't recognise is refused, never waved through. */
export function checkCaddieAgent(agent: CaddieAgentLike | null | undefined): CaddieGuard {
  if (!agent || typeof agent !== 'object') return fail('The agent could not be read.');
  if (agent.multiagent != null) return fail('The agent has other agents, an advisor or workflows attached (multiagent). Turn that off in the Console.');
  if (!emptyList(agent.mcp_servers)) return fail('The agent has MCP servers. Remove them in the Console.');
  if (!emptyList(agent.skills)) return fail('The agent has skills. Remove them in the Console.');
  if (!Array.isArray(agent.tools)) return fail('The agent’s tools could not be read.');
  const seen = new Set<string>();
  for (const raw of agent.tools as Tool[]) {
    const t = raw && typeof raw === 'object' ? raw : ({} as Tool);
    if (t.type === 'mcp_toolset') return fail('The agent has an MCP toolset. Remove it in the Console.');
    if (typeof t.type === 'string' && t.type.startsWith('agent_toolset')) return fail('The agent has the built-in toolset (bash, files, web). Remove it in the Console.');
    if (t.type !== 'custom') return fail(`Tool type “${typeof t.type === 'string' ? t.type.slice(0, 60) : 'unknown'}” isn’t allowed.`);
    const name = typeof t.name === 'string' ? t.name : '';
    if (!isCaddieTool(name)) return fail(`Custom tool “${name.slice(0, 60) || 'unnamed'}” isn’t one of Caddie’s tools. Remove it in the Console.`);
    if (seen.has(name)) return fail(`Custom tool “${name}” is listed twice.`);
    seen.add(name);
  }
  const missing = CADDIE_TOOLS.filter(n => !seen.has(n));
  if (missing.length) return fail(`The agent is missing ${missing.join(', ')}.`);
  return { ok: true };
}

// ── The session ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Tag on every session we create; a session without it is not ours and is refused. */
export const CADDIE_TAG = { key: 'gr_purpose', value: 'course-caddie' } as const;
/** Metadata keys: the course and the login (lib/session actorId, prefixed o: owner / s: staff) that started it, and
 *  the agent version that passed the check. Every later call must match all three. */
export const COURSE_KEY = 'gr_course';
export const ACTOR_KEY = 'gr_actor';
export const VERSION_KEY = 'gr_agent_version';

export type CaddieWho = { courseId: string; actor: string };
export type SessionLike = {
  agent?: (CaddieAgentLike & { id?: unknown; version?: unknown }) | null;
  environment_id?: unknown; metadata?: Record<string, unknown> | null; archived_at?: unknown;
  resources?: unknown; vault_ids?: unknown;
};

/** Ours, this course's and this login's. Checked before anything else, delete included. */
export function isOurSession(s: SessionLike | null | undefined, cfg: { agentId: string; environmentId: string }, who: CaddieWho): boolean {
  const md = s?.metadata ?? {};
  return !!s && s.agent?.id === cfg.agentId && s.environment_id === cfg.environmentId
    && md[CADDIE_TAG.key] === CADDIE_TAG.value && md[COURSE_KEY] === who.courseId && md[ACTOR_KEY] === who.actor
    && typeof who.courseId === 'string' && who.courseId.length > 0 && typeof who.actor === 'string' && who.actor.length > 2;
}

/** A session that may take a turn: ours, open, nothing mounted, no vault, still on the version that passed, and its
 *  own snapshot of the agent passes the check. */
export function checkCaddieSession(s: SessionLike | null | undefined, cfg: { agentId: string; environmentId: string }, who: CaddieWho): CaddieGuard {
  if (!isOurSession(s, cfg, who)) return fail('That conversation isn’t yours.');
  if (s!.archived_at) return fail('That conversation is closed.');
  if (!emptyList(s!.resources)) return fail('Files or repositories are attached to that conversation.');
  if (!emptyList(s!.vault_ids)) return fail('A vault is attached to that conversation.');
  if (String(s!.agent?.version ?? '') !== String(s!.metadata?.[VERSION_KEY] ?? '-')) return fail('The agent changed since this conversation started.');
  return checkCaddieAgent(s!.agent);
}
