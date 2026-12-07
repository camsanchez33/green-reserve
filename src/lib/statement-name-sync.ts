// STATEMENT-NAME (Cam 2026-12-07): keeps the name on golfers' card statements on the course's Stripe account, and
// the Course row's copy of it (statementDescriptor, statementPrefix, statementSetBy, statementError).
//
//   new account      api/operator/stripe/connect creates it with the name from the course name (newAccountSettings)
//   existing account syncStatementName: the account.updated webhook and the owner's Get paid page set a name when
//                    the account has NONE. A name already there is the owner's (Stripe's own form, or their Stripe
//                    dashboard) and is only recorded, never replaced.
//   rename           syncStatementName(…, { renamed: true }) from the two settings routes: a name GreenReserve set
//                    ('auto', and still the one on the account) follows the course name; the owner's never does.
//   the owner's edit setStatementNameByOwner (Get paid → Edit), checked by lib/statement-name checkStatementName.
//
// Stripe resets the short name whenever the full name is updated, so both are always sent together.
// A refusal from Stripe is recorded (Course.statementError, or a CourseSettingChange row for the owner's own try)
// and shown on Get paid; the course's name in our database is never held up by it. Nothing here throws.
import type Stripe from 'stripe';
import { stripe } from './stripe';
import { prisma } from './prisma';
import { statementNameFor, checkStatementName, type StatementName } from './statement-name';

const SELECT = { id: true, name: true, stripeAccountId: true, statementDescriptor: true, statementPrefix: true, statementSetBy: true, statementError: true } as const;
type Row = { id: string; name: string; stripeAccountId: string; statementDescriptor: string; statementPrefix: string; statementSetBy: string; statementError: string };
type State = Pick<Row, 'statementDescriptor' | 'statementPrefix' | 'statementSetBy' | 'statementError'>;

export const NO_NAME_ERROR = 'The course name has no letters or numbers a card statement can show.';

/** The settings an account is created or updated with: the full name and the short name, together. */
export const statementSettings = (n: StatementName) => ({
  payments: { statement_descriptor: n.descriptor },
  card_payments: { statement_descriptor_prefix: n.prefix },
});

/** Stripe's own sentence for a refusal (it names the rule broken), short enough to keep and show. */
export function stripeReason(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  return (m || 'Stripe refused the name.').slice(0, 300);
}

const live = (a: Pick<Stripe.Account, 'settings'>) => ({
  descriptor: a.settings?.payments?.statement_descriptor ?? '',
  prefix: a.settings?.card_payments?.statement_descriptor_prefix ?? '',
});

async function save(course: Row, next: Partial<State>): Promise<State> {
  const now: State = { statementDescriptor: course.statementDescriptor, statementPrefix: course.statementPrefix, statementSetBy: course.statementSetBy, statementError: course.statementError };
  const want = { ...now, ...next };
  const changed = (Object.keys(want) as (keyof State)[]).some(k => want[k] !== now[k]);
  if (changed) await prisma.course.update({ where: { id: course.id }, data: want });
  return want;
}

/** What Get paid shows. `line` is what a golfer's statement reads: the full name (no charge sends a suffix). */
export function statementView(s: State) {
  return {
    descriptor: s.statementDescriptor,
    prefix: s.statementPrefix,
    line: s.statementDescriptor,
    setBy: s.statementSetBy,
    error: s.statementError,
  };
}

/**
 * Bring one course's statement name and our copy of it in line. `account` is the Stripe account when the caller
 * already holds it (the webhook's event, a route's retrieve); otherwise it is fetched.
 */
export async function syncStatementName(where: { id: string } | { stripeAccountId: string }, opts: { account?: Stripe.Account; renamed?: boolean } = {}): Promise<State | null> {
  try {
    if ('stripeAccountId' in where && !where.stripeAccountId) return null;
    const course = await prisma.course.findFirst({ where, select: SELECT });
    if (!course) return null;
    if (!course.stripeAccountId) return course;
    const account = opts.account ?? await stripe.accounts.retrieve(course.stripeAccountId);
    const on = live(account);
    const auto = statementNameFor(course.name);
    // Ours, still on the account, and the course was renamed: it follows the name.
    const follows = !!opts.renamed && course.statementSetBy === 'auto' && on.descriptor === course.statementDescriptor;

    if (on.descriptor && !follows) {
      if (on.descriptor === course.statementDescriptor && course.statementSetBy) {
        return save(course, { statementPrefix: on.prefix || course.statementPrefix, statementError: '' });
      }
      // A name we have no record of. Ours only if it is exactly what we would set (the webhook for our own update
      // can arrive before our write); anything else was set by the owner at Stripe.
      const ours = !!auto && on.descriptor === auto.descriptor && on.prefix === auto.prefix;
      return save(course, { statementDescriptor: on.descriptor, statementPrefix: on.prefix || on.descriptor.slice(0, 10).trim(), statementSetBy: ours ? 'auto' : 'owner', statementError: '' });
    }

    if (!auto) return save(course, { statementError: NO_NAME_ERROR });
    if (follows && auto.descriptor === on.descriptor && auto.prefix === on.prefix) return save(course, { statementError: '' });
    try {
      await stripe.accounts.update(course.stripeAccountId, { settings: statementSettings(auto) });
    } catch (err) {
      const reason = stripeReason(err);
      console.error(JSON.stringify({ ev: 'statement_name.refused', courseId: course.id, tried: auto.descriptor, error: reason }));
      return save(course, { statementError: reason });
    }
    console.log(JSON.stringify({ ev: 'statement_name.set', courseId: course.id, descriptor: auto.descriptor, prefix: auto.prefix, renamed: follows }));
    return save(course, { statementDescriptor: auto.descriptor, statementPrefix: auto.prefix, statementSetBy: 'auto', statementError: '' });
  } catch (err) {
    console.error(JSON.stringify({ ev: 'statement_name.sync_failed', error: err instanceof Error ? err.message : String(err) }));
    return null;
  }
}

/**
 * A new Express account, created with the statement name from the course name. If Stripe refuses the name, the
 * account is still created (without one) and the reason is kept: connecting Stripe never waits on wording.
 */
export async function createAccountWithStatementName(course: { id: string; name: string }, params: Stripe.AccountCreateParams): Promise<Stripe.Account> {
  const auto = statementNameFor(course.name);
  if (!auto) {
    const account = await stripe.accounts.create(params);
    await prisma.course.update({ where: { id: course.id }, data: { statementError: NO_NAME_ERROR } }).catch(() => {});
    return account;
  }
  try {
    const account = await stripe.accounts.create({ ...params, settings: { ...params.settings, ...statementSettings(auto) } });
    await prisma.course.update({ where: { id: course.id }, data: { statementDescriptor: auto.descriptor, statementPrefix: auto.prefix, statementSetBy: 'auto', statementError: '' } }).catch(() => {});
    return account;
  } catch (err) {
    // Only a refusal of the request itself is retried without the name; an outage or a bad key is the caller's error.
    if ((err as { type?: string })?.type !== 'StripeInvalidRequestError') throw err;
    const reason = stripeReason(err);
    console.error(JSON.stringify({ ev: 'statement_name.refused_at_create', courseId: course.id, tried: auto.descriptor, error: reason }));
    const account = await stripe.accounts.create(params);
    await prisma.course.update({ where: { id: course.id }, data: { statementError: reason } }).catch(() => {});
    return account;
  }
}

/**
 * The owner's own edit (Get paid → Edit). The caller has already refused staff. Checked by the same rules as ours,
 * sent to Stripe, and written with its audit row (CourseSettingChange) in one transaction. A refusal by Stripe is
 * returned in Stripe's words and kept as its own audit row; nothing else changes.
 */
export async function setStatementNameByOwner(courseId: string, input: unknown, actor: { id: string; name: string }): Promise<{ ok: true; state: State } | { ok: false; status: number; error: string }> {
  const checked = checkStatementName(input);
  if (!checked.ok) return { ok: false, status: 400, error: checked.error };
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: SELECT });
  if (!course) return { ok: false, status: 404, error: 'No course' };
  if (!course.stripeAccountId) return { ok: false, status: 400, error: 'Connect Stripe first.' };
  const audit = { courseId, actorType: 'operator', actorId: actor.id, actorName: actor.name.slice(0, 120) };
  try {
    await stripe.accounts.update(course.stripeAccountId, { settings: statementSettings(checked) });
  } catch (err) {
    const reason = stripeReason(err);
    console.error(JSON.stringify({ ev: 'statement_name.owner_refused', courseId, tried: checked.descriptor, error: reason }));
    await prisma.courseSettingChange.create({ data: { ...audit, field: 'statementDescriptor.refused', before: checked.descriptor, after: reason } }).catch(() => {});
    return { ok: false, status: 400, error: `Stripe didn’t accept that name: ${reason}` };
  }
  const state: State = { statementDescriptor: checked.descriptor, statementPrefix: checked.prefix, statementSetBy: 'owner', statementError: '' };
  await prisma.$transaction([
    prisma.course.update({ where: { id: courseId }, data: state }),
    prisma.courseSettingChange.create({ data: { ...audit, field: 'statementDescriptor', before: course.statementDescriptor, after: checked.descriptor } }),
  ]);
  return { ok: true, state };
}
