// @brain shop-service-fee
// SHOP-FEE-1 (Cam 2026-11-16): whether GreenReserve's 1% service fee on card
// pro-shop items applies to a course. Server only.
//
// "It must not charge any course until that course has accepted an Operator
// Agreement version that names it. Gate it per course on the accepted version,
// not one global switch." So a course is ON only when it holds an acceptance of
// a version at or after SHOP_FEE_FIRST_VERSION, of exactly the text that was
// published (the acceptance's hash equals the AgreementVersion row's), and that
// row has taken effect. Until Cam publishes the version, no course is ON, even
// one that signed it; a course that never re-accepts stays OFF for good.
//
// The fee itself (1% of the items before tax, half up) is shopServiceFeeCents
// in ./booking-fees, which is client-safe.
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { SHOP_FEE_FIRST_VERSION, shopServiceFeeCents } from './booking-fees';

type Db = Pick<Prisma.TransactionClient, 'agreementAcceptance' | 'agreementVersion'>;

// RANGE-TAX (Cam 2026-12-11, "Tax and fee at both") + #749 (Cam 2026-12-13, "Amend draft, then turn on"): the 1% on
// range buckets bought with a tee time has no switch of its own. It follows shopFeeOn() below, course by course: a
// course pays it only once it has accepted a published, in-effect Operator Agreement version that names the fee, and
// every such version also covers buckets bought with a round (the draft legal/documents/operator-agreement/2026-12.md
// says so; scripts/agreement-versions-test.ts fails if a version namesShopFee accepts leaves them out). Until Cam
// publishes that version, no course pays it. Buckets rung up at the register carry the fee as shop items, as before.

/** A version names the fee when it is a YYYY-MM version at or after SHOP_FEE_FIRST_VERSION (anything else never does). */
export const namesShopFee = (version: string) => /^\d{4}-\d{2}$/.test(version) && version >= SHOP_FEE_FIRST_VERSION;

/** True when GreenReserve's shop fee applies to this course's card sales now. */
export async function shopFeeOn(courseId: string, db: Db = prisma, now: Date = new Date()): Promise<boolean> {
  const signed = (await db.agreementAcceptance.findMany({
    where: { courseId, document: 'operator_agreement', legacy: false },
    select: { version: true, textHash: true },
  })).filter(a => namesShopFee(a.version) && !!a.textHash);
  if (!signed.length) return false;
  const live = await db.agreementVersion.findMany({
    where: { document: 'operator_agreement', version: { in: signed.map(a => a.version) }, effectiveAt: { lte: now } },
    select: { version: true, textHash: true },
  });
  return live.some(v => signed.some(a => a.version === v.version && a.textHash === v.textHash));
}

type FeeVersionLoader = () => Promise<{ version: string; effectiveAt: Date }[]>;
const loadOperatorVersions: FeeVersionLoader = () =>
  prisma.agreementVersion.findMany({ where: { document: 'operator_agreement' }, select: { version: true, effectiveAt: true } });

// The earliest effectiveAt of a published Operator Agreement version that names the fee (null: none yet), cached a
// minute per process. The cache holds that instant, not a yes/no, and every call compares it with the clock, so
// every instance flips at the same moment once the row is known (a row published to take effect at once can still
// take up to a minute to be seen). A database hiccup is not cached.
let liveCache: { at: number; since: Date | null } | null = null;

/** Tests only: forget the cached instant. */
export function resetShopFeeLiveCache() { liveCache = null; }

/**
 * When the public wording (/terms, the golfer terms version) starts naming the fee: the earliest effectiveAt of a
 * published Operator Agreement version that names it, or null when none is published. Throws if the database fails.
 */
export async function shopFeeLiveSince(load: FeeVersionLoader = loadOperatorVersions): Promise<Date | null> {
  if (liveCache && Date.now() - liveCache.at < 60_000) return liveCache.since;
  const times = (await load()).filter(r => namesShopFee(r.version)).map(r => r.effectiveAt.getTime());
  const since = times.length ? new Date(Math.min(...times)) : null;
  liveCache = { at: Date.now(), since };
  return since;
}

/**
 * True once an Operator Agreement version that names the fee is published and in effect. Never throws: a database
 * hiccup reads as "not yet", which only leaves the older, still-true wording up.
 */
export async function shopFeeVersionLive(now: Date = new Date(), load: FeeVersionLoader = loadOperatorVersions): Promise<boolean> {
  try {
    const since = await shopFeeLiveSince(load);
    return since !== null && since.getTime() <= now.getTime();
  } catch { return false; }
}

/** The fee a card payment of `itemsCents` (shop items before tax) carries at this course: 0 when the course is not ON. */
export async function shopFeeForCourse(courseId: string, itemsCents: number, db: Db = prisma): Promise<number> {
  if (shopServiceFeeCents(itemsCents) <= 0) return 0;
  return (await shopFeeOn(courseId, db)) ? shopServiceFeeCents(itemsCents) : 0;
}
