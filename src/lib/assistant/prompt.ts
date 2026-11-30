// ASSIST-1 (Cam 2026-11-24): the pieces every assistant persona shares — the model, the key check, the prompt layout
// with its cache breakpoints, the data-not-instructions rule and the log line. Server only.
//
// Prompt layout (a prefix match, so stable things first):
//   tools (if any) → persona (frozen text, one per persona) → course block (tone, hand-off line, brief) ← cache
//   breakpoint → volatile facts (today's date, this login) → the conversation.
// A course's block only changes when its brief changes (lib/assistant/brief), so repeat questions read it from
// Anthropic's prompt cache.
import Anthropic from '@anthropic-ai/sdk';

/** Cam 2026-11-24: "move the assistant to the current Claude model with prompt caching". */
export const ASSISTANT_MODEL = 'claude-opus-5-5';
/** Chat turns are short answers from a brief: depth is not the bottleneck, cost is. */
export const ASSISTANT_EFFORT = 'low' as const;
/** Thinking counts toward max_tokens on Opus 5.5 (thinking cannot be turned off there). */
export const ASSISTANT_MAX_TOKENS = 4000;
/** Server-side refusal fallback: a declined turn is re-run on the model the API picks. */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

// Perf (cold start): the key check, the per-persona switch and DATA_RULE need no SDK, so they live in
// lib/assistant/switches and are re-exported here; a route that only checks them (Birdie's GET) never loads the SDK.
export { assistantKeyPresent, personaOff, DATA_RULE, type AssistantPersona } from './switches';
import { assistantKeyPresent, type AssistantPersona } from './switches';

/** The client, or null when the key is missing or the SDK refuses it. Never throws. */
export function assistantClient(): Anthropic | null {
  if (!assistantKeyPresent()) return null;
  try { return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 1 }); } catch { return null; }
}

export type SystemBlock = Anthropic.Beta.BetaTextBlockParam;

/**
 * persona → course block (cached) → volatile. `courseBlock` may be empty (the homepage bot has no course); then the
 * breakpoint sits on the persona. Volatile text never goes before a breakpoint.
 */
export function systemBlocks(persona: string, courseBlock: string, volatile: string): SystemBlock[] {
  const blocks: SystemBlock[] = [];
  if (courseBlock) {
    // Two breakpoints: the persona (shared by every course) and the course block after it.
    blocks.push({ type: 'text', text: persona, cache_control: { type: 'ephemeral' } });
    blocks.push({ type: 'text', text: courseBlock, cache_control: { type: 'ephemeral' } });
  } else {
    blocks.push({ type: 'text', text: persona, cache_control: { type: 'ephemeral' } });
  }
  if (volatile) blocks.push({ type: 'text', text: volatile });
  return blocks;
}

/**
 * One structured line per reply. NO message text (a golfer's question can carry a name or a phone), no key, no
 * header: persona, course, sizes, cache use and how the turn ended.
 */
export function logAssistant(entry: {
  persona: AssistantPersona; courseId: string | null; inputTokens: number; outputTokens: number; cacheRead: number;
  cacheWrite: number; stopReason: string | null; ms: number; tools?: string[]; capped?: string;
}) {
  console.log(JSON.stringify({ ev: 'assistant.reply', ...entry, refusal: entry.stopReason === 'refusal' }));
}

/** The plain line a persona shows when the turn did not end normally. Null = the reply stands. */
export function stopFallback(stopReason: string | null, replySoFar: string, fallback: string): string | null {
  if (stopReason === 'refusal') return replySoFar ? null : fallback;
  if (stopReason === 'max_tokens') return replySoFar ? '\n\n(That ran long — ask me the next part.)' : fallback;
  return null;
}
