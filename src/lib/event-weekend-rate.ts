// Event setup, simpler (Cam 2026-12-02, mockup lanes/dashboard/events-setup-mockup.html: "Use your weekend green fee
// with a cart · $79"): a quick price per player for an event, from the course's own price list. Read-only; it only
// fills the setup's Price per player box, which staff can still change.
//
// The price is each round's weekend green fee plus its weekend cart, as the memberships' price list reads them
// (lib/tier-price-list: the round's first price of the day on a Saturday of the usual week). A course that prices
// carts per cart (CART-2) counts a player's share: the cart price over two riders, rounded up to the cent.
import { prisma } from './prisma';
import { cartRuleOf, RIDERS_PER_CART } from './cart-pricing';
import { tierPriceList } from './tier-price-list';
import { NO_ROUND } from './tier-rates';

export type WeekendRate = { productId: string | null; holes: number | null; label: string; cents: number };

/** One line per round the course sells that has a weekend green fee. */
export async function eventWeekendRates(courseId: string): Promise<WeekendRate[]> {
  const [{ lines, perCart }, products] = await Promise.all([
    tierPriceList(courseId),
    prisma.courseProduct.findMany({ where: { courseId, active: true }, select: { id: true, holes: true } }),
  ]);
  const out: WeekendRate[] = [];
  for (const g of lines.filter(l => l.what === 'green' && l.day === 'we')) {
    if (g.publicCents == null) continue;
    let cart = 0;
    if (perCart) {
      // tierPriceList has no cart lines for a per-cart course: read the same Saturday schedule's cart price.
      cart = Math.ceil((await saturdayCartCents(courseId, g.round)) / RIDERS_PER_CART);
    } else {
      cart = lines.find(l => l.what === 'cart' && l.day === 'we' && l.round === g.round)?.publicCents ?? 0;
    }
    const productId = g.round === NO_ROUND ? null : g.round;
    out.push({ productId, holes: productId ? products.find(p => p.id === productId)?.holes ?? null : null, label: g.roundLabel, cents: g.publicCents + cart });
  }
  return out;
}

async function saturdayCartCents(courseId: string, round: string): Promise<number> {
  const s = await prisma.teeTimeSchedule.findFirst({
    where: { courseId, active: true, daysOfWeek: { has: 6 }, ...(round === NO_ROUND ? {} : { productId: round }) },
    orderBy: { startTime: 'asc' }, select: { cartFeeCents: true, cartFeeWeekendCents: true },
  });
  return s ? s.cartFeeWeekendCents ?? s.cartFeeCents : 0;
}
