// SUPPORT-AGENT (Cam 2026-12-07): the read-only rule for the Console agent "GreenReserve support agent", checked by OUR
// server, not trusted to Console settings. Pure: no SDK, no database, no env. lib/support-agent.ts calls it before a
// conversation starts and again on every turn (against the session's own snapshot of the agent).
//
// What an agent must look like to pass (shapes from the Managed Agents docs, shared/managed-agents-tools.md):
//   - every `mcp_toolset` has default_config.enabled === false (an MCP toolset is ALL tools on unless that is set),
//     and every config entry with enabled === true names a read tool (isReadToolName below: a read verb, or an exact
//     name on APPROVED_READ_TOOLS, and never a name on DENIED_TOOLS or carrying a DENIED_WORDS fragment);
//   - MCP permission policies are always_allow or always_ask only (default and every tool turned on; none set = the
//     API's MCP default, always_ask). `auto` is refused: it hands each call to Anthropic's evaluator, which can run it
//     with nobody asked, and we want the Console to say exactly what runs. Any type we don't know is refused too;
//   - the prebuilt `agent_toolset_20260401`, if present, also defaults to off, and only read / glob / grep may be on
//     (they see only the session's empty sandbox). bash, write, edit, web_fetch and web_search are refused: bash and
//     the web tools can reach the network, and the web tools can carry data out in a URL or a query;
//   - no custom tools (we would have to run them), no other tool type, and no multiagent block (a roster agent or an
//     advisor brings its own tools, which this check would not see).
// A call that would ask is always denied by our server (lib/support-agent), so always_ask on a read tool only means it never runs.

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

/**
 * Read tools whose names the verb rule can't match, by exact name only (a suffix, as in stripe_api_read_all, is not
 * this tool and is refused), and only under their own connector (APPROVED_TOOL_SERVER). Cam approved 2026-12-07: GitHub's consolidated read tools, Stripe's read-only API tools
 * (stripe_api_read only calls GET; writes go through stripe_api_write, which is denied) and its account picker, and
 * Notion's suggested-edit reader. Adding a name here widens what the agent may do: it needs Cam.
 */
export const APPROVED_READ_TOOLS = [
  'issue_read', 'pull_request_read', 'actions_get', 'actions_list', 'projects_get', 'projects_list', 'github_support_docs_search',
  'stripe_api_read', 'stripe_api_search', 'stripe_api_details', 'stripe_analytics',
  // The verb rule refuses these for a write-shaped word that is only a noun here ("or" in the account picker, "edit" in
  // the reader of a suggested edit); both only read.
  'list_available_accounts_or_orgs', 'notion-get-suggested-edit',
] as const;

/**
 * The connector each approved name belongs to: one whole word of the toolset's mcp_server_name (lowercased, split on
 * anything that isn't a letter) must be this. The exact server names in Cam's Console aren't recorded here, so
 * "github", "GitHub" and "github-mcp" pass while "notgithub" does not; the same name under any other connector is refused.
 */
export const APPROVED_TOOL_SERVER: Record<(typeof APPROVED_READ_TOOLS)[number], string> = {
  issue_read: 'github', pull_request_read: 'github', actions_get: 'github', actions_list: 'github', projects_get: 'github',
  projects_list: 'github', github_support_docs_search: 'github',
  stripe_api_read: 'stripe', stripe_api_search: 'stripe', stripe_api_details: 'stripe', stripe_analytics: 'stripe',
  list_available_accounts_or_orgs: 'stripe', 'notion-get-suggested-edit': 'notion',
};

/** MCP's tool-name characters. Anything else (a Cyrillic о, a zero-width space) is refused before any other check. */
const TOOL_NAME_CHARS = /^[A-Za-z0-9_.-]+$/;

/** Refused even though they look like reads: they return secrets, logs that can hold secrets, or write. */
export const DENIED_TOOLS = [
  'get_secret_scanning_alert', 'list_secret_scanning_alerts', 'get_job_logs', 'list-api-keys', 'list-oauth-grants', 'get-webhook', 'stripe_api_write',
] as const;

/**
 * Refused anywhere in a name (matched with separators removed, so api-key, api_key and apiKey all hit `apikey`). `logs`
 * (Build, 2026-12-07): log readers can return secrets a job printed.
 */
export const DENIED_WORDS = ['secret', 'apikey', 'token', 'oauth', 'credential', 'webhook', 'logs'] as const;

/** Connector names that may come before the verb (besides the toolset's own mcp_server_name). */
const CONNECTOR_WORDS = new Set(['stripe', 'resend', 'twilio', 'notion', 'github', 'gh', 'slack', 'cal', 'calcom', 'mcp']);
/** The prebuilt tools that may be on: they read the session's own sandbox, which holds nothing of ours. */
export const SANDBOX_READ_TOOLS = ['read', 'glob', 'grep'] as const;

const VERBS = new Set<string>(READ_TOOL_VERBS);
const REFUSED = new Set<string>(READ_TOOL_REFUSED_WORDS);

export function toolWords(name: string): string[] {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
}

const APPROVED = new Set<string>(APPROVED_READ_TOOLS);
const APPROVED_WORDS = APPROVED_READ_TOOLS.map(n => toolWords(n));
const squash = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '');
/** Each denied name squashed, less a trailing "s": refused anywhere in a squashed name, so get_job_log, getJobLogs,
 * get-job-logs-v2 and github_mcp_get_job_logs (a connector prefix) all hit it. */
const DENIED_STEMS = DENIED_TOOLS.map(n => squash(n).replace(/s$/, ''));

/** True when a name is denied outright, whatever its verb or spelling. */
export function isDeniedToolName(name: string): boolean {
  if (typeof name !== 'string' || !TOOL_NAME_CHARS.test(name)) return true;
  const squashed = squash(name);
  return DENIED_STEMS.some(d => squashed.includes(d)) || DENIED_WORDS.some(w => squashed.includes(w));
}

/** A leading word that only names a connector, its API or a version (skipped before the verb). */
const isPrefixWord = (w: string, serverWords: Set<string>) => serverWords.has(w) || CONNECTOR_WORDS.has(w) || w === 'api' || /^v\d+$/.test(w);
const isNoiseWord = (w: string) => w === 'mcp' || /^v\d+$/.test(w);

/**
 * True when an MCP tool's name says it only reads. `server` is the toolset's mcp_server_name. Order: denied (always
 * refused) → an exact approved name → never a longer name built on an approved one → the verb rule.
 */
export function isReadToolName(name: string, server = ''): boolean {
  if (typeof name !== 'string' || !TOOL_NAME_CHARS.test(name) || name.length > 128) return false;
  if (isDeniedToolName(name)) return false;
  if (APPROVED.has(name)) {
    const home = APPROVED_TOOL_SERVER[name as keyof typeof APPROVED_TOOL_SERVER];
    if (typeof server === 'string' && server.toLowerCase().split(/[^a-z]+/).includes(home)) return true;
    // Under another connector it is not the tool Cam approved; the check below refuses it.
  }
  const words = toolWords(name);
  if (!words.length) return false;
  const serverWords = new Set(toolWords(server));
  let i = 0;
  // Up to three leading words that only name the connector or its API (`twilio_api_v2010_fetch_account`).
  while (i < words.length - 1 && i < 3 && isPrefixWord(words[i], serverWords)) i++;
  // Exact name only: anything built on an approved name that wasn't accepted above is refused, from any start inside
  // the connector prefix and with mcp / version words in it ignored: stripe_api_read_all, Stripe-API-Read,
  // mcp_stripe_api_read_all, stripe_stripe_api_read_all, stripe_api_v1_read_all, github_issue_read, an approved name
  // under the wrong connector.
  for (let k = 0; k <= i; k++) {
    const cand = [...words.slice(k, i).filter(w => !isNoiseWord(w)), ...words.slice(i)];
    if (APPROVED_WORDS.some(a => cand.length >= a.length && a.every((w, j) => cand[j] === w))) return false;
  }
  if (!VERBS.has(words[i])) return false;
  return !words.some(w => REFUSED.has(w));
}

// Loose shapes: the agent comes from the API (or a test), so nothing here trusts a field to exist.
type Cfg = { name?: unknown; enabled?: unknown };
type Cfg2 = Cfg & { permission_policy?: unknown };
type Tool = { type?: unknown; mcp_server_name?: unknown; name?: unknown; default_config?: { enabled?: unknown; permission_policy?: unknown } | null; configs?: unknown };

/** The MCP permission policies we accept. Absent = the API's MCP default (always_ask). */
const MCP_POLICIES = new Set(['always_allow', 'always_ask']);
/** The policy type set, '' when none is set, or null when it is there but unreadable. */
function policyType(p: unknown): string | null {
  if (p == null) return '';
  if (typeof p !== 'object') return null;
  const t = (p as { type?: unknown }).type;
  return typeof t === 'string' ? t : null;
}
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
      const def = policyType(t.default_config.permission_policy);
      if (def === null || (def !== '' && !MCP_POLICIES.has(def))) return fail(`The ${label} toolset’s default permission must be “always ask” or “always allow”, not ${def || 'unreadable'}.`);
      for (const c of configs as Cfg2[]) {
        if (c?.enabled !== true) continue;
        const name = typeof c.name === 'string' ? c.name : '';
        if (!isReadToolName(name, server)) return fail(`${label}: “${name || 'a tool'}” can change things or show secrets. Turn it off in the Console.`);
        const own = policyType(c.permission_policy);
        if (own === null || (own !== '' && !MCP_POLICIES.has(own))) return fail(`${label}: “${name}” must be set to “always allow” (or “always ask”), not ${own || 'unreadable'}.`);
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
