// COUNTER-MODE part 4b (Cam 2026-12-08: "One drawer per counter"). Each counter that takes cash has its own register:
// opened with its own starting cash, sold into, counted and closed out on its own, with its own over/short. A drawer is
// named by a string on every row that belongs to one (RegisterOpen, RegisterClose, ShopSale, ShopSaleRefund,
// MoneyMove `drawer`):
//   ''           the course's own register: every email login (owner, staff), and every course without counters.
//                Every row from before 4b is this one.
//   <Counter id> that counter's drawer, used by its counter sessions (a PIN on its tablet) only.
// The drawer always comes from the SESSION (its counter, resolved and checked on every request by lib/session), never
// from a request. A card-only counter (Counter.takesCash off) has no drawer: it never needs one open to take a card on
// the reader or a pay link, and every cash path refuses at it (lib/takes-cash cashRefused with its drawer).
// Course reports (Revenue, the ledger, statements, payouts) never filter by drawer: they sum every drawer.
// Build's choice, not yet seen by Cam: an email login at a course with counters keeps using the course's own register
// (it opens, sells into and closes out '' as before), so nothing changes for a login on a laptop or phone.
import type { ResolvedSession } from './session';

export type RegisterAt = {
  /** '' = the course's own register; else the Counter id. */
  drawer: string;
  /** false = a card-only counter: no drawer to open or count, and no cash. */
  takesCash: boolean;
};

export const COURSE_REGISTER: RegisterAt = { drawer: '', takesCash: true };

/** The register a session works at: its counter's at a counter tablet, else the course's own. */
export function registerAt(session: Pick<ResolvedSession, 'counter'>): RegisterAt {
  const c = session.counter;
  return c ? { drawer: c.counterId, takesCash: c.takesCash } : COURSE_REGISTER;
}
