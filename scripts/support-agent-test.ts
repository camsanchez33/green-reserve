// SUPPORT-AGENT (Cam 2026-12-07: owner only, read-only): the owner's Console support agent, with a fake SDK (no
// network). Every handler refuses anyone but the live owner; the read-only guard refuses write tools, a toolset that
// defaults to on, bash/web/custom tools and multiagent, and accepts a read-only agent; every approval request is
// denied; the session is pinned to the version that passed; logs carry no words; the routes gate first.
// Run: npx tsx scripts/support-agent-test.ts
import { readFileSync } from 'node:fs';
import { checkReadOnly, isReadToolName, unsettled, toClientEvent, READ_TOOL_VERBS, APPROVED_READ_TOOLS, DENIED_TOOLS } from '../src/lib/support-agent-guard';
import { status, start, remove, poll, send, supportAgentConfig, isLiveOwner, SESSION_TAG, OWNER_TAG, CONVERSATIONS_PER_DAY, SESSION_BUDGET_CENTS, BUDGET_WORDS, DENY_MESSAGE, SYSTEM_NOTE, type Deps, type SupportAgentApi } from '../src/lib/support-agent';
import { linkParts, safeHttps } from '../src/app/admin/support-agent/logic';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

// ── Fixtures ──
const mcp = (server: string, configs: { name: string; enabled: boolean }[], defaultOn = false) => ({
  type: 'mcp_toolset', mcp_server_name: server, default_config: { enabled: defaultOn, permission_policy: { type: 'always_allow' } },
  configs: configs.map(c => ({ ...c, permission_policy: { type: 'always_allow' } })),
});
const READ_ONLY = {
  id: 'agent_abc', version: 7, archived_at: null, multiagent: null,
  tools: [
    { type: 'agent_toolset_20260401', default_config: { enabled: false, permission_policy: { type: 'auto' } }, configs: [{ name: 'read', enabled: true }, { name: 'bash', enabled: false }] },
    mcp('stripe', [{ name: 'list_customers', enabled: true }, { name: 'retrieve_balance', enabled: true }, { name: 'create_refund', enabled: false }]),
    mcp('notion', [{ name: 'notion-search', enabled: true }, { name: 'notion-fetch', enabled: true }, { name: 'notion-update-page', enabled: false }]),
    mcp('slack', [{ name: 'slack_read_channel', enabled: true }, { name: 'slack_send_message', enabled: false }]),
    mcp('github', [{ name: 'get_file_contents', enabled: true }, { name: 'search_issues', enabled: true }, { name: 'push_files', enabled: false }]),
    mcp('cal', [{ name: 'getBookings', enabled: true }, { name: 'cancelBooking', enabled: false }]),
    mcp('resend', [{ name: 'list-emails', enabled: true }, { name: 'send-email', enabled: false }]),
    mcp('twilio', [{ name: 'twilio_api_v2010_fetch_message', enabled: true }]),
  ],
};
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const withTool = (t: unknown) => ({ ...clone(READ_ONLY), tools: [...clone(READ_ONLY).tools, t] });

// ── The guard ──
ok('accepts a read-only agent', checkReadOnly(READ_ONLY).ok === true, checkReadOnly(READ_ONLY));
const r1 = checkReadOnly(withTool(mcp('stripe2', [{ name: 'create_refund', enabled: true }])));
ok('refuses a write tool that is on, and names it', !r1.ok && /create_refund/.test(r1.problem) && /stripe2/.test(r1.problem), r1);
const r2 = checkReadOnly(withTool(mcp('slack2', [], true)));
ok('refuses an MCP toolset whose default is on (every tool on), and names it', !r2.ok && /slack2/.test(r2.problem), r2);
const r2b = checkReadOnly(withTool({ type: 'mcp_toolset', mcp_server_name: 'x', configs: [] }));
ok('refuses an MCP toolset with no default (the API default is on)', !r2b.ok, r2b);
for (const [label, tool] of [
  ['get_or_create (a compound write)', mcp('stripe3', [{ name: 'get_or_create_customer', enabled: true }])],
  ['send_email', mcp('resend2', [{ name: 'send_email', enabled: true }])],
  ['a camelCase write (createBooking)', mcp('cal2', [{ name: 'createBooking', enabled: true }])],
  ['a name with no verb (merge_pull_request)', mcp('github2', [{ name: 'merge_pull_request', enabled: true }])],
  ['an unnamed tool', mcp('x2', [{ name: '', enabled: true }])],
  ['bash on', { type: 'agent_toolset_20260401', default_config: { enabled: false }, configs: [{ name: 'bash', enabled: true }] }],
  ['write on', { type: 'agent_toolset_20260401', default_config: { enabled: false }, configs: [{ name: 'write', enabled: true }] }],
  ['web_fetch on', { type: 'agent_toolset_20260401', default_config: { enabled: false }, configs: [{ name: 'web_fetch', enabled: true }] }],
  ['the built-in toolset defaulting on', { type: 'agent_toolset_20260401', default_config: { enabled: true }, configs: [{ name: 'bash', enabled: false }] }],
  ['a custom tool', { type: 'custom', name: 'do_thing', input_schema: { type: 'object' } }],
  ['an unknown tool type', { type: 'computer_20260101' }],
  ['a malformed configs field', { type: 'mcp_toolset', mcp_server_name: 'x', default_config: { enabled: false }, configs: 'all' }],
] as const) {
  const r = checkReadOnly(withTool(tool));
  ok(`refuses ${label}`, !r.ok, r);
}
ok('refuses multiagent (a roster or advisor brings its own tools)', !checkReadOnly({ ...clone(READ_ONLY), multiagent: { type: 'multiagent_20261001' } }).ok);
ok('refuses an agent whose tools can\'t be read', !checkReadOnly({ multiagent: null }).ok && !checkReadOnly(null).ok);
ok('a tool switched OFF may be a write tool', checkReadOnly(withTool(mcp('stripe4', [{ name: 'create_refund', enabled: false }]))).ok);
ok('the verb list is the documented read-only set', READ_TOOL_VERBS.join() === 'get,list,search,retrieve,read,fetch,query,find,describe');
for (const n of ['list_customers', 'retrieve_balance', 'notion-search', 'slack_read_channel', 'getBookings', 'search_stripe_resources', 'twilio_api_v2010_fetch_message', 'describe_table', 'find_user']) ok(`read name: ${n}`, isReadToolName(n, n.startsWith('notion') ? 'notion' : ''));
for (const n of ['create_refund', 'refund_charge', 'send-email', 'slack_post_message', 'notion-update-page', 'push_files', 'cancelBooking', 'get_or_create', 'search_and_replace', 'fetch_then_delete', 'stripe_create_charge', 'run_query', 'x'.repeat(200)]) ok(`not a read name: ${n.slice(0, 30)}`, !isReadToolName(n));

// ── Cam's Console agent, version 4 (2026-12-07) ──
// No built-in toolset; every MCP toolset off by default with always_ask; the turned-on tools always_allow.
const v4set = (server: string, on: string[], off: string[] = []) => ({
  type: 'mcp_toolset', mcp_server_name: server, default_config: { enabled: false, permission_policy: { type: 'always_ask' } },
  configs: [...on.map(name => ({ name, enabled: true, permission_policy: { type: 'always_allow' } })), ...off.map(name => ({ name, enabled: false, permission_policy: { type: 'always_ask' } }))] as { name: string; enabled: boolean; permission_policy: { type: string } }[],
});
const V4_ON: Record<string, string[]> = {
  github: ['get_me', 'get_file_contents', 'list_commits', 'get_commit', 'list_branches', 'list_pull_requests', 'search_pull_requests', 'list_issues', 'search_issues', 'search_code', 'search_repositories', 'list_releases', 'get_latest_release', 'get_code_scanning_alert', 'list_code_scanning_alerts', 'get_dependabot_alert', 'list_notifications', 'get_team_members',
    'issue_read', 'pull_request_read', 'actions_get', 'actions_list', 'projects_get', 'projects_list', 'github_support_docs_search'],
  stripe: ['search_stripe_documentation', 'get_balance_summary', 'list_available_accounts_or_orgs', 'stripe_api_read', 'stripe_api_search', 'stripe_api_details', 'stripe_analytics'],
  resend: ['list-emails', 'get-email', 'list-domains', 'get-domain', 'list-audiences', 'get-audience', 'list-contacts', 'get-contact', 'list-broadcasts', 'get-broadcast'],
  notion: ['notion-search', 'notion-fetch', 'notion-query-data-sources', 'notion-query-multiple-data-sources', 'notion-query-meeting-notes', 'notion-query-sessions', 'notion-search-agents', 'notion-search-sessions', 'notion-read-session-event', 'notion-list-favorite-pages', 'notion-list-private-pages', 'notion-list-recent-pages', 'notion-list-shared-pages', 'notion-list-page-backlinks', 'notion-list-session-events', 'notion-get-comments', 'notion-get-enabled-skills', 'notion-get-file-download-urls', 'notion-get-suggested-edit', 'notion-get-session-status', 'notion-get-tool-access', 'notion-get-async-task', 'notion-get-users', 'notion-get-teams', 'notion-get-groups', 'notion-get-self'],
  twilio: ['twilio__search', 'twilio__retrieve'],
  cal: [],
};
const V4_OFF: Record<string, string[]> = {
  github: ['get_secret_scanning_alert', 'list_secret_scanning_alerts', 'get_job_logs', 'push_files', 'merge_pull_request'],
  stripe: ['stripe_api_write'], resend: ['list-api-keys', 'list-oauth-grants', 'get-webhook', 'send-email'], notion: ['notion-update-page'], twilio: [], cal: ['cancelBooking'],
};
const V4 = { id: 'agent_v4', version: 4, archived_at: null, multiagent: null, tools: Object.keys(V4_ON).map(k => v4set(k, V4_ON[k], V4_OFF[k])) };
const v4 = checkReadOnly(V4);
ok('v4: Cam\'s configuration is accepted', v4.ok === true, v4);
ok('v4: every turned-on tool is counted', v4.ok && v4.readTools.length === Object.values(V4_ON).flat().length, v4);
const v4with = (server: string, name: string, policy = 'always_allow') => {
  const a = clone(V4) as typeof V4;
  const t = a.tools.find(x => x.mcp_server_name === server)!;
  t.configs = [...t.configs.filter(c => c.name !== name), { name, enabled: true, permission_policy: { type: policy } }];
  return checkReadOnly(a);
};
for (const n of DENIED_TOOLS) { const r = v4with('github', n); ok(`v4: denied tool ${n} turned on = refused, and named`, !r.ok && r.problem.includes(n), r); }
for (const n of ['get_secret_value', 'list_access_tokens', 'getApiKey', 'list_api_key_ids', 'get-oauth-app', 'list_credentials', 'list-webhooks', 'search_tokens']) ok(`v4: a read-looking name with a secret word is refused: ${n}`, !v4with('github', n).ok);
for (const n of ['stripe_api_read_all', 'stripe_api_read_v2', 'actions_list_runs', 'issue_read_write', 'notion-get-suggested-edit-and-apply', 'stripe_analytics_export']) { const r = v4with('stripe', n); ok(`v4: an approved name with a suffix is refused: ${n}`, !r.ok, r); }
ok('v4: stripe_api_write turned on = refused', !v4with('stripe', 'stripe_api_write').ok);
ok('v4: approved names match exactly (case and prefix matter)', !v4with('stripe', 'Stripe_Api_Read').ok && !v4with('stripe', 'x_stripe_api_read').ok && !v4with('github', 'actions_run').ok);
ok('v4: a turned-on read tool set to always_ask is accepted (our server denies the ask)', v4with('stripe', 'get_balance_summary', 'always_ask').ok);
ok('v4: a turned-on tool set to auto is refused', !v4with('stripe', 'get_balance_summary', 'auto').ok);
ok('v4: a turned-on tool with an unknown policy is refused', !v4with('stripe', 'get_balance_summary', 'sometimes').ok);
{
  const a = clone(V4); (a.tools[0].default_config as { permission_policy: unknown }).permission_policy = { type: 'auto' };
  ok('v4: a toolset defaulting to auto is refused', !checkReadOnly(a).ok);
  const b = clone(V4); (b.tools[0].default_config as { permission_policy: unknown }).permission_policy = 'always_ask';
  ok('v4: an unreadable default policy is refused', !checkReadOnly(b).ok);
  const c = clone(V4); delete (c.tools[0].default_config as { permission_policy?: unknown }).permission_policy;
  ok('v4: no default policy (the API\'s MCP default, always_ask) is accepted', checkReadOnly(c).ok);
  const d = clone(V4); (d.tools[0].default_config as { enabled: boolean }).enabled = true;
  ok('v4: a toolset defaulting on is still refused', !checkReadOnly(d).ok);
}
ok('v4: the approved list is exactly the one Cam approved', [...APPROVED_READ_TOOLS].sort().join() === ['issue_read', 'pull_request_read', 'actions_get', 'actions_list', 'projects_get', 'projects_list', 'github_support_docs_search', 'stripe_api_read', 'stripe_api_search', 'stripe_api_details', 'stripe_analytics', 'list_available_accounts_or_orgs', 'notion-get-suggested-edit'].sort().join());
ok('v4: twilio__ (double underscore) prefixes read like any connector', isReadToolName('twilio__search', 'twilio') && isReadToolName('twilio__retrieve', 'twilio') && !isReadToolName('twilio__send_message', 'twilio') && !isReadToolName('twilio__create', 'twilio'));

// Final review (2026-12-07): spelling variants of denied names, non-ASCII look-alikes, approved names built on from inside
// the connector prefix, and approved names under the wrong connector.
for (const n of ['get_job_logs', 'get-job-logs', 'getJobLogs', 'GetJobLogs', 'get.job.logs', 'get_job_log', 'GET_JOB_LOGS', 'get_job_logs_v2', 'list_api_key', 'listApiKeys', 'list.oauth.grant', 'get_webhooks', 'stripeApiWrite', 'stripe-api-write', 'Stripe_Api_Write', 'list_secret_scanning_alert', 'getSecretScanningAlert']) { const r = v4with('github', n); ok(`v4: a spelling of a denied name is refused: ${n}`, !r.ok, r); }
for (const n of ['get_job_lоgs', 'list-api-kеys', 'get_ѕecret_value', 'get-webhoоk', 'get_customer_dеlete', 'get_se​cret', 'list customers']) { ok(`v4: a name outside MCP's characters is refused: ${JSON.stringify(n)}`, !isReadToolName(n, 'github') && !v4with('github', n).ok); }
for (const n of ['mcp_stripe_api_read_all', 'stripe_stripe_api_read_all', 'stripe_api_v1_read_all', 'mcp_stripe_api_read', 'stripe_api_v1_read', 'github_issue_read', 'issue-read', 'ISSUE_READ', 'notion_get_suggested_edit']) ok(`v4: built on an approved name from inside the prefix = refused: ${n}`, !isReadToolName(n, n.includes('issue') ? 'github' : n.includes('notion') ? 'notion' : 'stripe'));
ok('v4: an approved GitHub name under Stripe is refused', !v4with('stripe', 'issue_read').ok && !isReadToolName('actions_list', 'stripe'));
ok('v4: an approved Stripe name under GitHub is refused', !v4with('github', 'stripe_api_read').ok && !isReadToolName('list_available_accounts_or_orgs', 'notion'));
ok('v4: an approved name with no connector is refused', !isReadToolName('stripe_api_read') && !isReadToolName('issue_read', ''));
ok('v4: approved names match their connector in any case or wording', isReadToolName('issue_read', 'GitHub') && isReadToolName('stripe_api_read', 'stripe-mcp') && isReadToolName('notion-get-suggested-edit', 'Notion'));

// Re-review (2026-12-07): a connector prefix doesn't hide a denied name; any log reader is refused; the connector tie is
// on whole words of the server name.
for (const n of ['github_get_job_logs', 'mcp_get_job_logs', 'gh_get_job_logs', 'github-getJobLogs', 'github_mcp_get_job_logs', 'stripe_stripe_api_write', 'resend-list-api-keys', 'get_workflow_job_logs', 'get_workflow_run_logs', 'list_logs', 'getLogs']) { const r = v4with('github', n); ok(`v4: refused (prefixed denied name or a log reader): ${n}`, !r.ok, r); }
ok('v4: none of Cam\'s turned-on names carries a denied fragment (logs included)', Object.values(V4_ON).flat().every(n => !/logs/.test(n.toLowerCase().replace(/[^a-z0-9]+/g, ''))));
ok('v4: the connector tie is on whole words (notgithub, githubx, stripey fail)', !isReadToolName('issue_read', 'notgithub') && !isReadToolName('issue_read', 'githubx') && !isReadToolName('stripe_api_read', 'stripey') && v4with('github', 'issue_read').ok);
{
  const a = clone(V4) as typeof V4; a.tools.find(x => x.mcp_server_name === 'github')!.mcp_server_name = 'notgithub';
  ok('v4: Cam\'s GitHub tools under a toolset named notgithub = refused', !checkReadOnly(a).ok);
  const b = clone(V4) as typeof V4; b.tools.find(x => x.mcp_server_name === 'github')!.mcp_server_name = 'GitHub-MCP';
  ok('v4: the same tools under GitHub-MCP pass', checkReadOnly(b).ok, checkReadOnly(b));
}

// ── Config ──
const KEYED = { ANTHROPIC_API_KEY: 'k' };
ok('config: missing IDs = not set up, no crash', !supportAgentConfig({ ...KEYED }).ok);
ok('config: no key = not set up', !supportAgentConfig({ SUPPORT_AGENT_ID: 'agent_abc', SUPPORT_ENVIRONMENT_ID: 'env_abc', SUPPORT_VAULT_IDS: 'vlt_1' }).ok);
ok('config: no vault = not set up (the connectors sign in only through it)', !supportAgentConfig({ ...KEYED, SUPPORT_AGENT_ID: 'agent_abc', SUPPORT_ENVIRONMENT_ID: 'env_abc' }).ok);
ok('config: Console-shaped IDs pass (fake values)', supportAgentConfig({ ...KEYED, SUPPORT_AGENT_ID: 'agent_01FakeFakeFakeFakeFake0001', SUPPORT_ENVIRONMENT_ID: 'env_01FakeFakeFakeFakeFake0002', SUPPORT_VAULT_IDS: 'vlt_01FakeFakeFakeFakeFake0003' }).ok);
ok('config: wrong-looking IDs refused', !supportAgentConfig({ ...KEYED, SUPPORT_AGENT_ID: 'abc', SUPPORT_ENVIRONMENT_ID: 'env_abc' }).ok && !supportAgentConfig({ ...KEYED, SUPPORT_AGENT_ID: 'agent_abc', SUPPORT_ENVIRONMENT_ID: 'env_abc', SUPPORT_VAULT_IDS: 'vlt_a,https://x' }).ok);
const good = supportAgentConfig({ ...KEYED, SUPPORT_AGENT_ID: 'agent_abc', SUPPORT_ENVIRONMENT_ID: 'env_abc', SUPPORT_VAULT_IDS: 'vlt_1, vlt_2' });
ok('config: IDs and vaults read', good.ok && good.config.vaultIds.join() === 'vlt_1,vlt_2', good);

// ── A fake SDK ──
type Call = { fn: string; args: unknown[] };
function fake(opts: { agent?: unknown; session?: Record<string, unknown>; history?: unknown[]; stream?: unknown[]; sendData?: unknown[]; sendError?: unknown } = {}) {
  const calls: Call[] = [];
  const session = { id: 'sesn_1', status: 'idle', archived_at: null, resources: [], environment_id: 'env_abc', metadata: { [SESSION_TAG.key]: SESSION_TAG.value, [OWNER_TAG]: 'a1' }, agent: clone(READ_ONLY), ...opts.session };
  const api = {
    beta: {
      agents: { retrieve: async (...a: unknown[]) => { calls.push({ fn: 'agents.retrieve', args: a }); return opts.agent ?? clone(READ_ONLY); } },
      sessions: {
        create: async (...a: unknown[]) => { calls.push({ fn: 'sessions.create', args: a }); return { ...session, id: 'sesn_new' }; },
        retrieve: async (...a: unknown[]) => { calls.push({ fn: 'sessions.retrieve', args: a }); return session; },
        delete: async (...a: unknown[]) => { calls.push({ fn: 'sessions.delete', args: a }); return { id: 'sesn_1', type: 'session_deleted' }; },
        events: {
          stream: async (...a: unknown[]) => { calls.push({ fn: 'events.stream', args: a }); return (async function* () { for (const e of opts.stream ?? []) yield e; })(); },
          list: (...a: unknown[]) => { calls.push({ fn: 'events.list', args: a }); const desc = (a[1] as { order?: string } | undefined)?.order === 'desc'; const h = [...(opts.history ?? [])]; if (desc) h.reverse(); return (async function* () { for (const e of h) yield e; })(); },
          send: async (...a: unknown[]) => { calls.push({ fn: 'events.send', args: a }); if (opts.sendError && JSON.stringify(a).includes('user.message')) throw opts.sendError; return { data: opts.sendData ?? [{ type: 'user.message', id: 'sevt_mine' }] }; },
        },
      },
    },
  } as unknown as SupportAgentApi;
  return { api, calls };
}
const logs: Record<string, unknown>[] = [];
const audits: string[] = [];
const depsFor = (api: SupportAgentApi): Deps => ({ api, config: good, allow: async () => true, log: e => { logs.push(e); }, sleep: async () => {}, audit: async (a, id) => { audits.push(`${a}:${id}`); } });
const OWNER = { role: 'owner', mfa: true, ownerSessionId: 'os_1', adminId: 'a1' };
const sends = (calls: Call[]) => calls.filter(c => c.fn === 'events.send').flatMap(c => ((c.args[1] as { events: Record<string, unknown>[] }).events));
const read = async (res: Response) => { const t = await res.text(); return t.trim().split('\n').filter(Boolean).map(l => JSON.parse(l)); };

(async () => {
  // Every handler refuses anyone but the live owner, before any call to Anthropic.
  const NOT_OWNER: [string, unknown][] = [
    ['no session', null],
    ['an admin manager', { role: 'manager', mfa: true, adminId: 'a2' }],
    ['an admin support employee', { role: 'support', adminId: 'a3' }],
    ['an owner role without an owner session (not from /admin/cam)', { role: 'owner', mfa: true, adminId: 'a1' }],
    ['an owner session without the second factor', { role: 'owner', mfa: false, ownerSessionId: 'os_1', adminId: 'a1' }],
  ];
  for (const [who, sess] of NOT_OWNER) {
    const { api, calls } = fake();
    const d = depsFor(api);
    const s = sess as Parameters<typeof status>[1];
    const codes = [
      (await status(d, s)).status, (await start(d, s)).status, (await remove(d, s, 'sesn_1')).status,
      (await poll(d, s, 'sesn_1')).status, (await send(d, s, { sessionId: 'sesn_1', text: 'hi' })).status,
    ];
    ok(`${who}: refused on all five handlers (403), Anthropic never called`, codes.every(c => c === 403) && calls.length === 0, { codes, calls: calls.map(c => c.fn) });
  }
  ok('isLiveOwner: owner + mfa + owner session only', isLiveOwner(OWNER as never) && !isLiveOwner({ role: 'owner', mfa: true, adminId: 'a1' }));

  // Not set up: a plain state, no crash, no call.
  {
    const { api, calls } = fake();
    const res = await status({ api: null, config: supportAgentConfig({}), allow: async () => true }, OWNER as never);
    const j = await res.json();
    ok('not set up: status says so plainly, with the note', res.status === 200 && j.ready === false && j.setUp === false && j.note === SYSTEM_NOTE && calls.length === 0, j);
    const st = await start({ api, config: supportAgentConfig({}), allow: async () => true }, OWNER as never);
    ok('not set up: starting is a 503, nothing called', st.status === 503 && calls.length === 0);
  }

  // Start: refuses a write agent before creating anything; pins the version that passed.
  {
    const { api, calls } = fake({ agent: withTool(mcp('stripe', [{ name: 'create_refund', enabled: true }])) });
    const res = await start(depsFor(api), OWNER as never);
    const j = await res.json();
    ok('start: a write tool on = refused with its name, no session created', res.status === 409 && /create_refund/.test(j.error) && !calls.some(c => c.fn === 'sessions.create'), j);
  }
  {
    const { api, calls } = fake({ agent: { ...withTool(mcp('slack', [], true)) } });
    const res = await start(depsFor(api), OWNER as never);
    ok('start: a toolset defaulting on = refused, no session', res.status === 409 && !calls.some(c => c.fn === 'sessions.create'));
  }
  {
    const { api, calls } = fake();
    const res = await start(depsFor(api), OWNER as never);
    const j = await res.json();
    const p = calls.find(c => c.fn === 'sessions.create')?.args[0] as Record<string, unknown> | undefined;
    ok('start: a read-only agent starts', res.status === 200 && j.sessionId === 'sesn_new', j);
    ok('…pinned to the exact version that passed', JSON.stringify(p?.agent) === JSON.stringify({ type: 'agent', id: 'agent_abc', version: 7 }), p?.agent);
    ok('…in our environment, with the vaults, our tag and a $3 budget', p?.environment_id === 'env_abc' && JSON.stringify(p?.vault_ids) === '["vlt_1","vlt_2"]' && (p?.metadata as Record<string, string>)?.[SESSION_TAG.key] === SESSION_TAG.value && JSON.stringify(p?.budget) === JSON.stringify({ type: 'limit', max_list_cost: { amount: '300', currency: 'USD' } }), p);
    ok('…tagged with the starting owner', (p?.metadata as Record<string, string>)?.[OWNER_TAG] === 'a1');
    ok('…and the start is audited with the session ID only', audits.includes('support_agent_start:sesn_new'));
    ok('…no tools, system or model sent on the session', !!p && !('tools' in p) && !('system' in p) && !('model' in p) && !('resources' in p));
  }
  {
    const { api } = fake({ agent: { ...clone(READ_ONLY), archived_at: '2026-12-01T00:00:00Z' } });
    ok('start: an archived agent is refused', (await start(depsFor(api), OWNER as never)).status === 409);
  }
  {
    const d = { ...depsFor(fake().api), allow: async () => false };
    ok('start and send: over the cap = 429', (await start(d, OWNER as never)).status === 429 && (await send(d, OWNER as never, { sessionId: 'sesn_1', text: 'hi' })).status === 429);
  }

  // Send: denies every approval request (from history and on the stream), ends after our message, logs no words.
  {
    logs.length = 0;
    const SECRET_Q = 'What did Pine Hollow pay in November?';
    const { api, calls } = fake({
      history: [
        { id: 'sevt_old_ask', type: 'agent.mcp_tool_use', name: 'list_charges', mcp_server_name: 'stripe', evaluated_permission: 'ask' },
        { id: 'sevt_old_ok', type: 'agent.mcp_tool_use', name: 'list_customers', mcp_server_name: 'stripe', evaluated_permission: 'ask' },
        { id: 'sevt_conf', type: 'user.tool_confirmation', tool_use_id: 'sevt_old_ok', result: 'deny' },
      ],
      stream: [
        { id: 'sevt_idle_old', type: 'session.status_idle', stop_reason: { type: 'end_turn' } }, // before our message: not the end
        { id: 'sevt_mine', type: 'user.message', processed_at: null },
        { id: 'sevt_mine', type: 'user.message', processed_at: '2026-12-07T10:00:00Z' },
        { id: 'sevt_t1', type: 'agent.mcp_tool_use', name: 'list_invoices', mcp_server_name: 'stripe', evaluated_permission: 'allow' },
        { id: 'sevt_ask', type: 'agent.mcp_tool_use', name: 'create_refund', mcp_server_name: 'stripe', evaluated_permission: 'ask' },
        { id: 'sevt_old_ask', type: 'agent.mcp_tool_use', name: 'list_charges', mcp_server_name: 'stripe', evaluated_permission: 'ask' }, // seen twice: answered once
        { id: 'sevt_ra', type: 'session.status_idle', stop_reason: { type: 'requires_action', event_ids: ['sevt_ask'] } },
        { id: 'sevt_use', type: 'span.model_request_end', model_usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 5, cache_creation_input_tokens: 1 } },
        { id: 'sevt_msg', type: 'agent.message', content: [{ type: 'text', text: 'Pine Hollow paid $412.' }] },
        { id: 'sevt_idle', type: 'session.status_idle', stop_reason: { type: 'end_turn' } },
        { id: 'sevt_after', type: 'agent.message', content: [{ type: 'text', text: 'never read' }] },
      ],
    });
    const res = await send(depsFor(api), OWNER as never, { sessionId: 'sesn_1', text: SECRET_Q });
    const lines = await read(res);
    const sent = sends(calls);
    const denies = sent.filter(e => e.type === 'user.tool_confirmation');
    ok('send: streams NDJSON', res.headers.get('content-type')?.startsWith('application/x-ndjson') === true);
    ok('send: stream opened before the message was sent (stream-first)', calls.findIndex(c => c.fn === 'events.stream') < calls.findIndex(c => c.fn === 'events.send' && JSON.stringify(c.args).includes('user.message')));
    ok('send: every approval request is denied, each exactly once (history and stream)', denies.length === 2 && denies.every(e => e.result === 'deny' && e.deny_message === DENY_MESSAGE) && denies.map(e => e.tool_use_id).sort().join() === 'sevt_ask,sevt_old_ask', denies);
    ok('send: never allows anything', !sent.some(e => e.result === 'allow'));
    ok('send: the old answered request is not answered again', !denies.some(e => e.tool_use_id === 'sevt_old_ok'));
    ok('send: the answer reaches the page', lines.some(l => l.t === 'text' && l.text === 'Pine Hollow paid $412.'));
    ok('send: an idle from before our message does not end the turn; requires_action does not either', lines.filter(l => l.t === 'idle').length === 3 && lines.some(l => l.t === 'text'));
    ok('send: stops at end_turn after our message (nothing after it)', !lines.some(l => l.text === 'never read') && lines[lines.length - 1].t === 'end' && lines[lines.length - 1].state === 'idle', lines.slice(-2));
    ok('send: the tool line carries names only, never inputs or results', lines.filter(l => l.t === 'tool').every(l => Object.keys(l).sort().join() === 'id,name,refused,server,t'));
    const turn = logs.find(l => l.ev === 'support_agent.turn');
    ok('send: usage logged (tokens, how it ended, tools, denials)', turn?.inputTokens === 100 && turn?.outputTokens === 20 && turn?.stop === 'end_turn' && turn?.denied === 2 && Array.isArray(turn?.tools), turn);
    ok('send: no log carries the question or the answer', !JSON.stringify(logs).includes('Pine Hollow'));
  }
  // A tool that ran but isn't a read tool (only possible if the guard were bypassed) stops the turn.
  {
    const { api, calls } = fake({ stream: [
      { id: 'sevt_mine', type: 'user.message', processed_at: 'x' },
      { id: 'sevt_bad', type: 'agent.mcp_tool_use', name: 'create_refund', mcp_server_name: 'stripe', evaluated_permission: 'allow' },
      { id: 'sevt_idle', type: 'session.status_idle', stop_reason: { type: 'end_turn' } },
    ] });
    const lines = await read(await send(depsFor(api), OWNER as never, { sessionId: 'sesn_1', text: 'q' }));
    ok('send: an unexpected write that ran interrupts the session and says so', sends(calls).some(e => e.type === 'user.interrupt') && lines.some(l => l.t === 'error'));
  }
  // A custom tool call (refused by the guard, but never left hanging) gets an error result.
  {
    const { api, calls } = fake({ stream: [
      { id: 'sevt_mine', type: 'user.message', processed_at: 'x' },
      { id: 'sevt_c', type: 'agent.custom_tool_use', name: 'x' },
      { id: 'sevt_idle', type: 'session.status_idle', stop_reason: { type: 'end_turn' } },
    ] });
    await read(await send(depsFor(api), OWNER as never, { sessionId: 'sesn_1', text: 'q' }));
    ok('send: a custom tool call gets an error result', sends(calls).some(e => e.type === 'user.custom_tool_result' && e.is_error === true && e.custom_tool_use_id === 'sevt_c'));
  }
  // The session must be ours and still read-only, every turn.
  {
    const { api, calls } = fake({ session: { agent: { ...clone(READ_ONLY), id: 'agent_other' } } });
    const res = await send(depsFor(api), OWNER as never, { sessionId: 'sesn_1', text: 'q' });
    ok('send: another agent\'s session is refused, nothing sent', res.status === 404 && !calls.some(c => c.fn === 'events.send'));
  }
  {
    const { api, calls } = fake({ session: { metadata: {} } });
    ok('send: a session without our tag is refused', (await send(depsFor(api), OWNER as never, { sessionId: 'sesn_1', text: 'q' })).status === 404 && !calls.some(c => c.fn === 'events.send'));
  }
  {
    const { api, calls } = fake({ session: { agent: withTool(mcp('slack', [{ name: 'slack_send_message', enabled: true }])) } });
    const res = await send(depsFor(api), OWNER as never, { sessionId: 'sesn_1', text: 'q' });
    ok('send: a session whose own agent snapshot has a write tool is refused', res.status === 409 && !calls.some(c => c.fn === 'events.send'));
  }
  {
    const { api, calls } = fake({ session: { resources: [{ type: 'github_repository' }] } });
    ok('send: a session with a repository attached is refused', (await send(depsFor(api), OWNER as never, { sessionId: 'sesn_1', text: 'q' })).status === 409 && !calls.some(c => c.fn === 'events.send'));
  }
  {
    const { api, calls } = fake();
    const bad = await Promise.all([
      send(depsFor(api), OWNER as never, { sessionId: '../agents/agent_abc', text: 'q' }),
      send(depsFor(api), OWNER as never, { sessionId: 'sesn_1', text: '' }),
      send(depsFor(api), OWNER as never, { sessionId: 'sesn_1', text: 'x'.repeat(4001) }),
    ]);
    ok('send: a bad session ID, an empty or an over-long message = 400, nothing called', bad.every(r => r.status === 400) && calls.length === 0);
  }

  // Poll: denies anything waiting, reports state.
  {
    const { api, calls } = fake({ session: { status: 'idle' }, history: [
      { id: 'sevt_a', type: 'agent.mcp_tool_use', name: 'create_refund', mcp_server_name: 'stripe', evaluated_permission: 'ask' },
      { id: 'sevt_i', type: 'session.status_idle', stop_reason: { type: 'requires_action' } },
    ] });
    const res = await poll(depsFor(api), OWNER as never, 'sesn_1');
    const j = await res.json();
    ok('poll: a waiting approval request is denied', sends(calls).some(e => e.type === 'user.tool_confirmation' && e.tool_use_id === 'sevt_a' && e.result === 'deny'));
    ok('poll: still working after denying', j.state === 'working', j);
  }
  {
    const { api } = fake({ session: { status: 'idle' }, history: [
      { id: 'sevt_m', type: 'agent.message', content: [{ type: 'text', text: 'Done.' }] },
      { id: 'sevt_i', type: 'session.status_idle', stop_reason: { type: 'end_turn' } },
    ] });
    const j = await (await poll(depsFor(api), OWNER as never, 'sesn_1')).json();
    ok('poll: finished turn = idle, with the answer', j.state === 'idle' && j.events.some((e: { t: string }) => e.t === 'text'), j);
  }

  // Delete: only ours, through sessions.delete, after the session stops.
  {
    const { api, calls } = fake({ session: { status: 'running' } });
    const res = await remove(depsFor(api), OWNER as never, 'sesn_1');
    ok('delete: a running session is interrupted first, and refused while it still runs', sends(calls).some(e => e.type === 'user.interrupt') && res.status === 409 && !calls.some(c => c.fn === 'sessions.delete'));
  }
  {
    const { api, calls } = fake();
    const res = await remove(depsFor(api), OWNER as never, 'sesn_1');
    ok('delete: an idle session of ours is deleted', res.status === 200 && calls.some(c => c.fn === 'sessions.delete' && c.args[0] === 'sesn_1'));
  }
  {
    const { api, calls } = fake({ session: { environment_id: 'env_other' } });
    ok('delete: someone else\'s session is never deleted', (await remove(depsFor(api), OWNER as never, 'sesn_1')).status === 404 && !calls.some(c => c.fn === 'sessions.delete'));
  }

  // (a) Another owner's session (or one with no owner tag) is refused.
  {
    const { api, calls } = fake({ session: { metadata: { [SESSION_TAG.key]: SESSION_TAG.value, [OWNER_TAG]: 'someone_else' } } });
    ok('send: a session started by another admin is refused', (await send(depsFor(api), OWNER as never, { sessionId: 'sesn_1', text: 'q' })).status === 404 && !calls.some(c => c.fn === 'events.send'));
  }
  {
    const { api } = fake({ session: { metadata: { [SESSION_TAG.key]: SESSION_TAG.value } } });
    ok('poll: a session with no owner tag is refused', (await poll(depsFor(api), OWNER as never, 'sesn_1')).status === 404);
  }
  // (d) A daily ceiling across all conversations, on a birdie: (fail-closed) key.
  {
    const keys: string[] = [];
    const d = { ...depsFor(fake().api), allow: async (k: string, limit: number) => { keys.push(`${k}|${limit}`); return !k.includes(':day:'); } };
    const res = await start(d, OWNER as never);
    ok(`start: a daily ceiling of ${CONVERSATIONS_PER_DAY} on a birdie: key`, res.status === 429 && keys.some(k => /^birdie:support-agent:day:\d{4}-\d{2}-\d{2}\|5$/.test(k)), keys);
    ok('the limits are Cam\'s (2026-12-07): 5 conversations a day, $3 each', CONVERSATIONS_PER_DAY === 5 && SESSION_BUDGET_CENTS === '300');
  }
  // (e) Anthropic's budget refusal reads as the $3 limit.
  {
    const { api } = fake({ sendError: Object.assign(new Error('budget: session paused at its budget; only settle events are accepted'), { status: 400 }) });
    const res = await send(depsFor(api), OWNER as never, { sessionId: 'sesn_1', text: 'q' });
    const j = await res.json();
    ok('send: a budget 400 = "reached its $3 limit, start a new conversation"', res.status === 409 && j.error === BUDGET_WORDS && BUDGET_WORDS.includes('$3 limit') && j.code === 'gone', j);
    ok('the page\'s budget message names the same $3 limit', readFileSync('src/app/admin/support-agent/logic.tsx', 'utf8').includes('reached its $3 limit') && !readFileSync('src/app/admin/support-agent/logic.tsx', 'utf8').includes('$5'));
  }
  // (c) History is read newest first, so a recent approval request is never cut off by the cap.
  {
    const many = Array.from({ length: 3500 }, (_, i) => ({ id: `sevt_m${i}`, type: 'agent.thinking' }));
    const { api, calls } = fake({ session: { status: 'idle' }, history: [...many, { id: 'sevt_late', type: 'agent.mcp_tool_use', name: 'create_refund', mcp_server_name: 'stripe', evaluated_permission: 'ask' }] });
    await poll(depsFor(api), OWNER as never, 'sesn_1');
    ok('poll: past the 3000-event cap, the newest approval request is still denied', calls.some(c => c.fn === 'events.list' && (c.args[1] as { order?: string })?.order === 'desc') && sends(calls).some(e => e.tool_use_id === 'sevt_late' && e.result === 'deny'));
  }
  // Delete is audited.
  ok('delete: audited with the session ID only', audits.includes('support_agent_delete:sesn_1'), audits);
  // (g) The extra money and scheduling words.
  for (const n of ['get_void_invoice', 'list_finalize', 'search_schedule_message', 'retrieve_reverse_transfer', 'get_transfer', 'list_payout', 'fetch_capture']) ok(`not a read name: ${n}`, !isReadToolName(n));

  // Pure helpers.
  ok('unsettled: answered requests are not listed', unsettled([{ id: 'a', type: 'agent.tool_use', evaluated_permission: 'ask' }, { id: 'b', type: 'user.tool_confirmation', tool_use_id: 'a' }]).asks.length === 0);
  ok('client events: a session.error never carries the error\'s own message', JSON.stringify(toClientEvent({ id: 'e', type: 'session.error', error: { type: 'unknown_error', message: 'sk-ant-secret leaked' } })).indexOf('secret') === -1);
  ok('links: https only', safeHttps('https://dashboard.stripe.com/x') !== null && safeHttps('javascript:alert(1)') === null && safeHttps('http://x.com') === null && safeHttps('https://u:p@x.com') === null);
  const lp = linkParts('See [Stripe](https://dashboard.stripe.com/c/1) or https://notion.so/p. Not [bad](javascript:alert(1)) nor http://x.com');
  ok('links: markdown and bare https become links; javascript: and http: stay text', lp.filter(p => 'href' in p).map(p => (p as { href: string }).href).join() === 'https://dashboard.stripe.com/c/1,https://notion.so/p' && lp.map(p => p.text).join('').includes('javascript:alert(1)'), lp);
  const phish = linkParts('[Stripe dashboard](https://stripe.evil.example/login)').find(p => 'href' in p) as { host: string | null } | undefined;
  ok('links: a labelled link carries its real host to show beside the label', phish?.host === 'stripe.evil.example', phish);
  ok('links: the page renders that host', readFileSync('src/app/admin/support-agent/logic.tsx', 'utf8').includes('{p.host ? ` (${p.host})` : \'\'}'));

  // The routes: every handler gates to the owner first; the gate is the owner session, plus the area check.
  for (const f of ['src/app/api/admin/support-agent/route.ts', 'src/app/api/admin/support-agent/turn/route.ts']) {
    const src = readFileSync(f, 'utf8');
    const exportsN = (src.match(/^export async function (GET|POST|DELETE|PUT|PATCH)\b/gm) || []).length;
    const gated = (src.match(/^export async function (GET|POST|DELETE)\([^)]*\) \{\n  const g = await ownerOnly\(\); if \('res' in g\) return g\.res;/gm) || []).length;
    ok(`${f}: every handler starts with the owner gate (${exportsN})`, exportsN >= 2 && gated === exportsN, { exportsN, gated });
    ok(`${f}: the gate is requireOwner + a live owner session + the area check`, src.includes('if (!session || !requireOwner(session) || !session.ownerSessionId) return { res: NextResponse.json({ error: \'Owner only.\' }, { status: 403 }) } as const;') && /const noArea = areaGate\(session, 'company'\);\n  if \(noArea\) return \{ res: noArea \};/.test(src));
    ok(`${f}: no console logging of the body in the route`, !/console\.(log|error)\([^)]*(text|body)/.test(src));
  }
  const lib = readFileSync('src/lib/support-agent.ts', 'utf8');
  ok('lib: no database writes (no conversation stored)', !/prisma/.test(lib));
  ok('lib: only documented SDK calls', [...lib.matchAll(/beta\.(\w+(?:\.\w+)*)\(/g)].map(m => m[1]).every(c => ['agents.retrieve', 'sessions.create', 'sessions.retrieve', 'sessions.delete', 'sessions.events.stream', 'sessions.events.list', 'sessions.events.send'].includes(c)));
  ok('lib: never sends an allow', !/result: 'allow'/.test(lib));

  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  process.exit(failed ? 1 : 0);
})();
