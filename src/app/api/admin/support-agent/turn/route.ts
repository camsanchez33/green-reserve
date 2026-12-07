import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { resolveAdminSession, requireOwner, areaGate, AdminSessionUnavailable } from '@/lib/admin-session';
import { rateLimit } from '@/lib/rate-limit';
import { send, poll, supportAgentConfig, type Deps } from '@/lib/support-agent';

// SUPPORT-AGENT (Cam 2026-12-07): one turn with the owner's support agent. OWNER ONLY, like ../route.ts.
//
// POST { sessionId, text } → NDJSON stream of the turn (answers, tools used, problems), then { t: 'end', state }.
//   The stream is read inside the response (awaited), never left running behind it.
// GET ?sessionId=…         → { events, state }  the page's fallback when a stream ends early (time limit, dropped link).
// Every approval request is denied by lib/support-agent. Logs: tokens, tool names, how it ended; never the words.

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

async function ownerOnly() {
  let session: Awaited<ReturnType<typeof resolveAdminSession>>;
  try { session = await resolveAdminSession(); }
  catch (err) {
    if (err instanceof AdminSessionUnavailable) return { res: NextResponse.json({ error: 'Sign-in check is down. Try again in a moment.' }, { status: 503 }) } as const;
    throw err;
  }
  if (!session || !requireOwner(session) || !session.ownerSessionId) return { res: NextResponse.json({ error: 'Owner only.' }, { status: 403 }) } as const;
  const noArea = areaGate(session, 'company');
  if (noArea) return { res: noArea };
  return { session } as const;
}

function deps(): Deps {
  const config = supportAgentConfig();
  let api: Deps['api'] = null;
  if (config.ok) { try { api = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 1 }); } catch { api = null; } }
  return { api, config, allow: rateLimit };
}

export async function POST(req: NextRequest) {
  const g = await ownerOnly(); if ('res' in g) return g.res;
  const body = await req.json().catch(() => null);
  return send(deps(), g.session, body);
}

export async function GET(req: NextRequest) {
  const g = await ownerOnly(); if ('res' in g) return g.res;
  return poll(deps(), g.session, req.nextUrl.searchParams.get('sessionId'));
}
