import { NextRequest, NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { rateLimit } from '@/lib/rate-limit';
import { resolveCaddieLogin } from '@/lib/caddie-login';
import { runCaddieTool } from '@/lib/caddie-tools';
import { caddieSwitchedOn, caddieConfig, send, poll, type CaddieDeps } from '@/lib/caddie';

// CADDIE (Cam 2026-12-07): one turn with Caddie. Gated like ../route.ts (lib/caddie-login).
//
// POST { sessionId, text } → NDJSON stream of the turn (a live preview, answers, cards, problems), then { t: 'end', state }.
//   The stream is read inside the response (awaited), never left running behind it. Every custom tool call runs on
//   our server for this login's course with this login's permissions (lib/caddie-tools).
// GET ?sessionId=…         → { events, state }  the widget's fallback when a stream ends early (time limit, dropped link).
// Logs: tokens, tool names, how it ended; never the words.

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

function deps(): CaddieDeps {
  const config = caddieConfig();
  let api: CaddieDeps['api'] = null;
  if (config.ok) { try { api = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 1 }); } catch { api = null; } }
  return { api, config, allow: rateLimit, runTool: runCaddieTool };
}

const OFF = () => NextResponse.json({ error: 'Caddie isn’t on for this dashboard.' }, { status: 404 });

export async function POST(req: NextRequest) {
  const g = await resolveCaddieLogin(); if ('res' in g) return g.res;
  if (!caddieSwitchedOn()) return OFF();
  const body = await req.json().catch(() => null);
  return send(deps(), g.login, body);
}

export async function GET(req: NextRequest) {
  const g = await resolveCaddieLogin(); if ('res' in g) return g.res;
  if (!caddieSwitchedOn()) return OFF();
  return poll(deps(), g.login, req.nextUrl.searchParams.get('sessionId'));
}
