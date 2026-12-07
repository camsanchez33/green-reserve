import { NextRequest, NextResponse } from 'next/server';
import { resolveDashboardSession, requirePermission } from '@/lib/session';
import { rateLimit } from '@/lib/rate-limit';
import { resolveCaddieLogin } from '@/lib/caddie-login';
import { caddieSwitchedOn, caddieConfig, caddieMeta, start, remove, type CaddieDeps } from '@/lib/caddie';
import { CADDIE_NOTICE, NOT_ACCEPTED_WORDS } from '@/lib/caddie-accept';

// CADDIE (Cam 2026-12-07): the course dashboard's assistant, Cam's Console Managed Agent "Caddie". Every handler
// gates on the signed-in course login exactly as the current assistant does (lib/caddie-login: the session,
// requirePermission sheet.view, the key and operator switch, the course's own switch), then lib/caddie checks the
// login again. The course and the person come from the session, never the request.
//
// GET                   → { caddie: false } while CADDIE_AGENT_ID is unset (the widget keeps the current assistant),
//                          else { caddie: true, enabled, greeting, chips, readsLine, reads, accepted, owner, notice }
//                          (CADDIE-ACCEPT: until the owner accepts, the owner sees the notice, staff a plain line)
// POST                  → { sessionId }  start a conversation (refused unless the agent passes lib/caddie-guard)
// DELETE { sessionId }  → { deleted }    delete it at Anthropic ("+", a new conversation)
// The turn itself (send a question, read the answer, poll) is ./turn.

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const OFF = () => NextResponse.json({ error: 'Caddie isn’t on for this dashboard.' }, { status: 404 });

async function deps(): Promise<CaddieDeps> {
  const config = caddieConfig();
  let api: CaddieDeps['api'] = null;
  if (config.ok) {
    // Perf (cold start): the SDK loads here, on a start or a delete, never for the status GET every page makes.
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    try { api = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 1 }); } catch { api = null; }
  }
  return { api, config, allow: rateLimit };
}

export async function GET() {
  const session = await resolveDashboardSession();
  if (!session) return NextResponse.json({ enabled: false }, { status: 401 });
  const denied = requirePermission(session, 'sheet.view');
  if (denied) return denied;
  if (!caddieSwitchedOn()) return NextResponse.json({ caddie: false }, { headers: { 'Cache-Control': 'no-store' } });
  const g = await resolveCaddieLogin(session);
  const config = caddieConfig();
  if (!config.ok) console.log(JSON.stringify({ ev: 'caddie.not_set_up', problem: config.problem }));
  if ('res' in g || !config.ok) return NextResponse.json({ caddie: true, enabled: false }, { headers: { 'Cache-Control': 'no-store' } });
  const owner = !g.session.isStaff;
  return NextResponse.json({
    caddie: true, enabled: true, ...caddieMeta(g.login.can, g.courseName),
    accepted: g.login.accepted, owner, notice: g.login.accepted ? null : owner ? CADDIE_NOTICE : NOT_ACCEPTED_WORDS,
  }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST() {
  const g = await resolveCaddieLogin(); if ('res' in g) return g.res;
  if (!caddieSwitchedOn()) return OFF();
  return start(await deps(), g.login);
}

export async function DELETE(req: NextRequest) {
  const g = await resolveCaddieLogin(); if ('res' in g) return g.res;
  if (!caddieSwitchedOn()) return OFF();
  const body = await req.json().catch(() => ({})) as { sessionId?: unknown };
  return remove(await deps(), g.login, body?.sessionId);
}
