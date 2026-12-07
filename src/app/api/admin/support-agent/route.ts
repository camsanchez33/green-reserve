import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { resolveAdminSession, requireOwner, areaGate, AdminSessionUnavailable } from '@/lib/admin-session';
import { rateLimit } from '@/lib/rate-limit';
import { auditAdmin } from '@/lib/admin-audit';
import { status, start, remove, supportAgentConfig, type Deps } from '@/lib/support-agent';

// SUPPORT-AGENT (Cam 2026-12-07): the owner's support agent (a Console Managed Agent) in the admin. OWNER ONLY (a live
// gr_owner session from /admin/cam; every admin employee, any other cookie or none gets 403) and READ-ONLY, enforced
// in lib/support-agent before any conversation starts. No conversation text is stored by us.
//
// GET              → { ready, setUp, problem?, note }
// POST             → { sessionId }   start a conversation (refused unless the agent passes the read-only check)
// DELETE { sessionId } → { deleted }  delete it at Anthropic
// The turn itself (send a message, read the answer) is ./turn.

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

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

function deps(session?: { adminId: string; name: string }): Deps {
  const config = supportAgentConfig();
  let api: Deps['api'] = null;
  if (config.ok) { try { api = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 1 }); } catch { api = null; } }
  // Starting and deleting a conversation are recorded (the session ID only; never a word of the conversation).
  const audit: Deps['audit'] = session ? (action, sessionId) => auditAdmin(session, { action, targetType: 'support_agent_session', targetId: sessionId }) : undefined;
  return { api, config, allow: rateLimit, audit };
}

export async function GET() {
  const g = await ownerOnly(); if ('res' in g) return g.res;
  return status(deps(), g.session);
}

export async function POST() {
  const g = await ownerOnly(); if ('res' in g) return g.res;
  return start(deps(g.session), g.session);
}

export async function DELETE(req: NextRequest) {
  const g = await ownerOnly(); if ('res' in g) return g.res;
  const body = await req.json().catch(() => ({})) as { sessionId?: unknown };
  return remove(deps(g.session), g.session, body?.sessionId);
}
