import { NextRequest, NextResponse } from 'next/server';
import { rateLimit } from '@/lib/rate-limit';
import { checkerSession, checkerFacts, defaultAsker } from '@/lib/security-checker';

// SECURITY-CHECKER: Ask the checker a question. Owner only. The model sees counts and our own incident titles only
// (never an address, email or name) and the question, as data. 20 questions an hour (each is a paid call; the cap
// fails closed). With no key or a failure it says so; nothing on the page depends on it.
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const { session, deny } = await checkerSession();
  if (deny) return deny;
  const body = (await req.json().catch(() => null)) as { question?: unknown } | null;
  const question = typeof body?.question === 'string' ? body.question.trim().slice(0, 500) : '';
  if (!question) return NextResponse.json({ error: 'Type a question first.' }, { status: 400 });
  const ask = defaultAsker();
  if (!ask) return NextResponse.json({ error: 'The AI isn’t set up yet, so it can’t answer questions. Everything else on this page still works.' }, { status: 503 });
  if (!(await rateLimit(`secask:${session.adminId}`, 20, 3600))) return NextResponse.json({ error: 'That’s a lot of questions this hour. Try again later.' }, { status: 429 });
  try {
    const answer = (await ask(question, await checkerFacts(new Date()))).slice(0, 1500);
    if (!answer) throw new Error('empty');
    return NextResponse.json({ answer });
  } catch (err) {
    console.error(JSON.stringify({ ev: 'security_checker.ask_fail', error: err instanceof Error ? err.message : String(err) }));
    return NextResponse.json({ error: 'The checker couldn’t answer just now. Try again in a minute.' }, { status: 502 });
  }
}
