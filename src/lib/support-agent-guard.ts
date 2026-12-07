// SUPPORT-AGENT (Cam 2026-12-07): the read-only rule for the Console agent "GreenReserve support agent", checked by OUR
// server, not trusted to Console settings. Pure: no SDK, no database, no env. lib/support-agent.ts calls it before a
// conversation starts and again on every turn (against the session's own snapshot of the agent).
//
// What an agent must look like to pass (shapes from the Managed Agents docs, shared/managed-agents-tools.md):
//   - every `mcp_toolset` has default_config.enabled === false (an MCP toolset is ALL tools on unless that is set),
//     and every config entry with enabled === true names a read tool (isReadToolName below);
//   - the prebuilt `agent_toolset_20260401`, if present, also defaults to off, and only read / glob / grep may be on
//     (they see only the session's empty sandbox). bash, write, edit, web_fetch and web_search are refused: bash and
//     the web tools can reach the network, and the web tools can carry data out in a URL or a query;
//   - no custom tools (we would have to run them), no other tool type, and no multiagent block (a roster agent or an
//     advisor brings its own tools, which this check would not see).
// Permission policies do not matter here: a call that would ask is always denied by our server (lib/support-agent).

/**
 * Words a read tool's name may start with. A tool name is split into words on `_`, `-`, `.`, spaces and camelCase,
 * and its verb is the first word (or the first after the connector's own name or API version, as in `notion-search`,
 * `slack_read_channel` or `twilio_api_v2010_fetch_message`). The verb must be one of these. A name that also carries a write word anywhere
 * (`get_or_create_customer`, `search_and_replace`) is refused by READ_TOOL_REFUSED_WORDS.
 * Keep this list to verbs that cannot change anything. Adding a word here widens what the agent may do: it needs Cam.
 */
export const READ_TOOL_VERBS = ['get', 'list', 'search', 'retrieve', 'read', 'fetch', 'query', 'find', 'describe'] as const;

/** Write verbs refused anywhere in a read tool's name (a compound like get_or_create). */
export const READ_TOOL_REFUSED_WORDS = [
  'create', 'update', 'delete', 'remove', 'send', 'post', 'put', 'patch', 'write', 'edit', 'insert', 'upsert', 'modify', 'set',
  'add', 'replace', 'rename', 'cancel', 'reschedule', 'refund', 'charge', 'capture', 'pay', 'execute', 'run', 'invoke',
  'trigger', 'merge', 'push', 'publish', 'invite', 'archive', 'restore', 'move', 'duplicate', 'upload', 'reply', 'forward',
  'revoke', 'grant', 'submit', 'approve', 'reject', 'mark', 'assign', 'enable', 'disable', 'void', 'finalize', 'schedule',
  'reverse', 'transfer', 'payout', 'and', 'or', 'then',
] as const;

/** Connector names that may come before the verb (besides the toolset's own mcp_server_name). */
const CONNECTOR_WORDS = new Set(['stripe', 'resend', 'twilio', 'notion', 'github', 'gh', 'slack', 'cal', 'calcom', 'mcp']);
/** The prebuilt tools that may be on: they read the session's own sandbox, which holds nothing of ours. */
export const SANDBOX_READ_TOOLS = ['read', 'glob', 'grep'] as const;

const VERBS = new Set<string>(READ_TOOL_VERBS);
const REFUSED = new Set<string>(READ_TOOL_REFUSED_WORDS);

export function toolWords(name: string): string[] {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

/** True when an MCP tool's name says it only reads. `server` is the toolset's mcp_server_name. */
export function isReadToolName(name: string, server = ''): boolean {
  if (typeof name !== 'string' || !name || name.length > 128) return false;
  const words = toolWords(name);
  if (!words.length) return false;
  const serverWords = new Set(toolWords(server));
  let i = 0;
  // Up to three leading words that only name the connector or its API (`twilio_api_v2010_fetch_account`).
  while (i < words.length - 1 && i < 3 && (serverWords.has(words[i]) || CONNECTOR_WORDS.has(words[i]) || words[i] === 'api' || /^v\d+$/.test(words[i]))) i++;
  if (!VERBS.has(words[i])) return false;
  return !words.some(w => REFUSED.has(w));
}

// Loose shapes: the agent comes from the API (or a test), so nothing here trusts a field to exist.
type Cfg = { name?: unknown; enabled?: unknown };
type Tool = { type?: unknown; mcp_server_name?: unknown; name?: unknown; default_config?: { enabled?: unknown } | null; configs?: unknown };
export type AgentLike = { tools?: unknown; multiagent?: unknown };

export type GuardResult = { ok: true; readTools: string[] } | { ok: false; problem: string };

const fail = (problem: string): GuardResult => ({ ok: false, problem });

/** The read-only check. Any shape it doesn't recognise is refused, never waved through. */
export function checkReadOnly(agent: AgentLike | null | undefined): GuardResult {
  if (!agent || typeof agent !== 'object') return fail('The agent could not be read.');
  if (agent.multiagent != null) return fail('The agent has other agents or an advisor attached (multiagent). Turn that off in the Console.');
  if (!Array.isArray(agent.tools)) return fail('The agent’s tools could not be read.');
  const readTools: string[] = [];
  for (const raw of agent.tools as Tool[]) {
    const t = raw && typeof raw === 'object' ? raw : ({} as Tool);
    const configs: Cfg[] = Array.isArray(t.configs) ? (t.configs as Cfg[]) : [];
    if (t.configs != null && !Array.isArray(t.configs)) return fail('A toolset’s settings could not be read.');
    if (t.type === 'mcp_toolset') {
      const server = typeof t.mcp_server_name === 'string' ? t.mcp_server_name : '';
      const label = server || 'an MCP connector';
      if (t.default_config?.enabled !== false) return fail(`The ${label} toolset turns every tool on. Set its default to off and turn on only read tools.`);
      for (const c of configs) {
        if (c?.enabled !== true) continue;
        const name = typeof c.name === 'string' ? c.name : '';
        if (!isReadToolName(name, server)) return fail(`${label}: “${name || 'a tool'}” can change things. Turn it off in the Console.`);
        readTools.push(`${server}:${name}`);
      }
      continue;
    }
    if (t.type === 'agent_toolset_20260401') {
      if (t.default_config?.enabled !== false) return fail('The built-in tools (bash, write, web) are on. Set their default to off.');
      for (const c of configs) {
        if (c?.enabled !== true) continue;
        const name = typeof c.name === 'string' ? c.name : '';
        if (!(SANDBOX_READ_TOOLS as readonly string[]).includes(name)) return fail(`Built-in tool “${name || 'a tool'}” must be off (only read, glob and grep may be on).`);
      }
      continue;
    }
    if (t.type === 'custom') return fail(`Custom tool “${typeof t.name === 'string' ? t.name : 'a tool'}” must be removed.`);
    return fail(`Tool type “${typeof t.type === 'string' ? t.type : 'unknown'}” isn’t allowed here.`);
  }
  return { ok: true, readTools };
}

/** A built-in tool call that is allowed to run (the guard only lets these be on). */
export const isSandboxReadTool = (name: unknown) => typeof name === 'string' && (SANDBOX_READ_TOOLS as readonly string[]).includes(name);

// ── Events ────────────────────────────────────────────────────────────────────────────────────────────────────────

type Ev = { id?: unknown; type?: unknown; [k: string]: unknown };

/**
 * Calls still waiting on us, from a session's event history: every tool call that asked for approval
 * (evaluated_permission 'ask') with no confirmation after it, and every custom tool call with no result. lib/support-agent
 * denies all of them; an unanswered one would leave the session stuck (docs: client-patterns, reconnect).
 */
export function unsettled(events: Ev[]): { asks: { id: string; name: string }[]; custom: string[] } {
  const answered = new Set<string>();
  for (const e of events) {
    if (e.type === 'user.tool_confirmation' && typeof e.tool_use_id === 'string') answered.add(e.tool_use_id);
    if (e.type === 'user.custom_tool_result' && typeof e.custom_tool_use_id === 'string') answered.add(e.custom_tool_use_id);
  }
  const asks: { id: string; name: string }[] = [];
  const custom: string[] = [];
  for (const e of events) {
    if (typeof e.id !== 'string' || !e.id || answered.has(e.id)) continue;
    if ((e.type === 'agent.tool_use' || e.type === 'agent.mcp_tool_use') && e.evaluated_permission === 'ask') asks.push({ id: e.id, name: typeof e.name === 'string' ? e.name : '' });
    if (e.type === 'agent.custom_tool_use') custom.push(e.id);
  }
  return { asks, custom };
}

/** What the page is sent: answers, which tools ran, problems and how the turn ended. Never the tools' inputs or results. */
export type ClientEvent =
  | { t: 'text'; id: string; text: string }
  | { t: 'tool'; id: string; server: string; name: string; refused: boolean }
  | { t: 'error'; id: string; text: string }
  | { t: 'idle'; id: string; stop: string }
  | { t: 'ended'; id: string };

const CONNECTOR_LABEL: Record<string, string> = { stripe: 'Stripe', resend: 'Resend', twilio: 'Twilio', notion: 'Notion', github: 'GitHub', slack: 'Slack', cal: 'Cal.com', calcom: 'Cal.com' };
export const connectorLabel = (server: string) => CONNECTOR_LABEL[toolWords(server)[0] ?? ''] ?? (server.slice(0, 40) || 'A connector');

/** Plain words for a session.error. Never the error's own message (it can carry anything). */
export function errorWords(error: unknown): string {
  const e = (error && typeof error === 'object' ? error : {}) as { type?: unknown; mcp_server_name?: unknown };
  const server = typeof e.mcp_server_name === 'string' ? connectorLabel(e.mcp_server_name) : 'A connector';
  switch (e.type) {
    case 'mcp_authentication_failed_error': return `${server} couldn’t sign in. Check its credential in the Console vault.`;
    case 'mcp_connection_failed_error': return `Couldn’t reach ${server}.`;
    case 'billing_error': return 'Anthropic billing stopped this. Check the Console.';
    case 'model_overloaded_error':
    case 'model_rate_limited_error': return 'Claude is busy. It will retry.';
    default: return 'Something went wrong on Anthropic’s side.';
  }
}

export function toClientEvent(e: Ev): ClientEvent | null {
  const id = typeof e.id === 'string' ? e.id : '';
  if (!id) return null;
  switch (e.type) {
    case 'agent.message': {
      const blocks = Array.isArray(e.content) ? (e.content as { type?: unknown; text?: unknown }[]) : [];
      const text = blocks.filter(b => b?.type === 'text' && typeof b.text === 'string').map(b => b.text as string).join('');
      return text ? { t: 'text', id, text } : null;
    }
    case 'agent.mcp_tool_use':
    case 'agent.tool_use':
      return { t: 'tool', id, server: e.type === 'agent.tool_use' ? 'sandbox' : String(e.mcp_server_name ?? ''), name: String(e.name ?? ''), refused: e.evaluated_permission !== 'allow' };
    case 'session.error': return { t: 'error', id, text: errorWords(e.error) };
    case 'session.status_idle': {
      const stop = (e.stop_reason && typeof e.stop_reason === 'object' ? (e.stop_reason as { type?: unknown }).type : null);
      return { t: 'idle', id, stop: typeof stop === 'string' ? stop : 'unknown' };
    }
    case 'session.status_terminated': return { t: 'ended', id };
    default: return null;
  }
}
