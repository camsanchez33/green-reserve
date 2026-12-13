// #751 (Cam 2026-12-13, on the event setup's For Cam list: "the groups should be like a player signs up with people
// they want in their group and they can also manually adjust"). How an event's players get into groups:
//
// - Who asked to play together: players signed up together (one sign-up, `groupKey`), and anyone a player names in
//   "Plays with" (`playWith`: names or emails, from the sign-up page, the organizer's page or a pasted list). A name
//   counts when exactly one other player on the list has it (ignoring case and spacing) or that email. Asking is
//   two-way: A naming B keeps A and B together, whoever signs up first.
// - New players are placed as they come in (placeNewPlayers): with the people they asked for when there's room in
//   that group, else together in the first group with room for all of them, else a new group. Players placed this way
//   may be moved again to keep a request together; a player staff placed by hand (`groupManual`) never is.
// - Staff move players between groups by hand (moveInGroups); the move is kept. "Clear groups" counts as taking
//   everyone out by hand, so placement doesn't fill the groups again behind staff.
// - No group ever holds more than the event's `groupSize` (2–5): not by placement, and no move by hand makes a group
//   over the size bigger than it was (a group already over it, from before a smaller size was picked, is left as it is).
// - Placement never stands in the way of what brought the player in (a payment above all): it waits at most 2 seconds
//   for the event's lock, is tried again, and a player it missed is placed by the next placement on the event (or when
//   staff open it). Every path that locks the event and a player takes the event first, so it can't deadlock.
import { prisma } from './prisma';

export const GROUP_SIZES = [2, 3, 4, 5] as const;
export const DEFAULT_GROUP_SIZE = 4;
/** Longest "Plays with" kept (a few names). */
export const MAX_PLAY_WITH = 300;

/** The event's group size, read safely. */
export const groupSizeOf = (n: unknown) => { const v = Math.floor(Number(n)); return v >= 2 && v <= 5 ? v : DEFAULT_GROUP_SIZE; };

/** A name or email as compared: lower case, single spaces, no punctuation but what an email needs. */
export const normName = (s: string) => s.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}@.'\s-]/gu, ' ').replace(/\s+/g, ' ').trim();

/** "Plays with" as typed, cleaned to keep: one line, at most MAX_PLAY_WITH characters. */
export const cleanPlayWith = (v: unknown) => String(v ?? '').replace(/[\r\n\t]+/g, ', ').replace(/\s+/g, ' ').trim().slice(0, MAX_PLAY_WITH);

/** The people named in "Plays with": split on commas, semicolons, "&", "/", "+" and " and "; at most 10. */
export function playWithNames(s: string): string[] {
  return [...new Set(String(s ?? '').split(/[,;&/+\n]|\s+and\s+/i).map(normName).filter(x => x.length >= 2))].slice(0, 10);
}

export type GroupPlayer = { id: string; name: string; email?: string; groupKey?: string; playWith?: string; groupNo: number | null; startHole: number | null; groupManual?: boolean };

/**
 * Pure: who asked to play together. Players in one sign-up, and players who name each other (either way), end up in
 * one request. Returns each player's request as the list of its members, in list order.
 */
export function requestsOf<P extends Pick<GroupPlayer, 'id' | 'name' | 'email' | 'groupKey' | 'playWith'>>(players: P[]): Map<string, P[]> {
  const parent = new Map(players.map(p => [p.id, p.id]));
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
  const join = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); };
  const byKey = new Map<string, string>();
  const byName = new Map<string, string[]>();
  const add = (k: string, id: string) => { if (k) byName.set(k, [...(byName.get(k) ?? []), id]); };
  for (const p of players) {
    if (p.groupKey) { const first = byKey.get(p.groupKey); if (first) join(first, p.id); else byKey.set(p.groupKey, p.id); }
    add(normName(p.name), p.id);
    if (p.email && !p.email.endsWith('@noemail.greenreserve.app')) add(normName(p.email), p.id);
  }
  for (const p of players) {
    for (const n of playWithNames(p.playWith ?? '')) {
      // Only a name that points at exactly one other player: two "John Smith"s are left for staff to sort out.
      const hits = [...new Set((byName.get(n) ?? []).filter(id => id !== p.id))];
      if (hits.length === 1) join(p.id, hits[0]);
    }
  }
  const out = new Map<string, P[]>();
  const members = new Map<string, P[]>();
  for (const p of players) { const r = find(p.id); members.set(r, [...(members.get(r) ?? []), p]); }
  for (const p of players) out.set(p.id, members.get(find(p.id))!);
  return out;
}

/** A shotgun group's starting hole when it is made: 1, 2, … then round again. Tee times: none. */
const holeFor = (g: number, shotgun: boolean, holes: number) => shotgun ? ((g - 1) % Math.max(1, holes)) + 1 : null;

/**
 * Pure: place players into groups. `only`: the players just added (or changed); their requests are the ones looked
 * at. Without it, every player not in a group yet is placed. Returns only the players whose group or hole changes.
 *
 * For each request touched (in list order of its first member):
 * - players staff placed (or took out) by hand stay where they are;
 * - if the whole request can be together, it is: in the group staff put some of them in, else the first group with
 *   room for all of them (its own groups first, then every group in order), else a new group. Players placed
 *   automatically are moved only for this, when it brings the whole request together;
 * - if not, the players placed stay and the new ones go in together where there's room (beside their own first);
 * - a request bigger than a group fills the room next to its own players first, then new groups, in list order.
 */
export function placePlayers(players: GroupPlayer[], opts: { size: number; shotgun: boolean; holes: number; only?: Set<string> }): { id: string; groupNo: number; startHole: number | null }[] {
  const n = groupSizeOf(opts.size);
  const cur = new Map(players.map(p => [p.id, { groupNo: p.groupNo, startHole: p.startHole }]));
  const occ = new Map<number, number>();
  const holeOf = new Map<number, number | null>();
  for (const p of players) if (p.groupNo != null) { occ.set(p.groupNo, (occ.get(p.groupNo) ?? 0) + 1); if (!holeOf.has(p.groupNo)) holeOf.set(p.groupNo, p.startHole); }
  const used = () => [...occ.entries()].filter(([, c]) => c > 0).map(([g]) => g).sort((a, b) => a - b);
  const newGroup = () => { let g = 1; while ((occ.get(g) ?? 0) > 0) g++; holeOf.set(g, holeFor(g, opts.shotgun, opts.holes)); return g; };
  const put = (id: string, g: number) => {
    const was = cur.get(id)!;
    if (was.groupNo != null) occ.set(was.groupNo, (occ.get(was.groupNo) ?? 1) - 1);
    occ.set(g, (occ.get(g) ?? 0) + 1);
    // A group's hole is its first player's (as the sheet shows it); a new group's is set when it is made.
    cur.set(id, { groupNo: g, startHole: holeOf.get(g) ?? null });
  };
  const requests = requestsOf(players);
  const done = new Set<string>();
  for (const p of players) {
    const req = requests.get(p.id)!;
    const key = req[0].id;
    if (done.has(key)) continue;
    const touched = opts.only ? req.some(m => opts.only!.has(m.id)) : req.some(m => !m.groupManual && cur.get(m.id)!.groupNo == null);
    if (!touched) continue;
    done.add(key);
    // Placed (or taken out of the groups) by staff: never moved. Everyone else in the request can be.
    const fixed = req.filter(m => m.groupManual);
    const movable = req.filter(m => !m.groupManual);
    const unplaced = movable.filter(m => cur.get(m.id)!.groupNo == null);
    const groupsOf = (ms: GroupPlayer[]) => [...new Set(ms.map(m => cur.get(m.id)!.groupNo).filter((g): g is number => g != null))];
    // Nobody to place, and the ones that can move are already together (or with staff's choice): nothing to do.
    if (!unplaced.length && groupsOf(req.filter(m => cur.get(m.id)!.groupNo != null)).length <= 1) continue;
    if (!movable.length) continue;
    const fixedGroups = groupsOf(fixed);
    const own = [...new Set([...fixedGroups, ...groupsOf(movable.filter(m => !unplaced.includes(m)))])];
    /** The first group (of these, else a new one when they fit in one) with room for all of `ms`; null = none. */
    const roomFor = (ms: GroupPlayer[], groups: number[]) => {
      for (const g of groups) if ((occ.get(g) ?? 0) + ms.filter(m => cur.get(m.id)!.groupNo !== g).length <= n) return g;
      return null;
    };
    // The whole request together, moving the ones placed automatically if that's what it takes: into the group staff
    // put some of them in (only when that's one group), else the request's own groups, every group, a new one.
    // Players placed automatically are moved only when it brings the whole request together.
    const together = fixedGroups.length > 1 ? null
      : fixedGroups.length === 1 ? roomFor(movable, fixedGroups)
      : roomFor(movable, [...new Set([...own, ...used()])]) ?? (movable.length <= n ? newGroup() : null);
    if (together != null) { for (const m of movable) if (cur.get(m.id)!.groupNo !== together) put(m.id, together); continue; }
    if (!unplaced.length) continue;
    // Can't all be together: the ones placed stay, and the new ones go in together beside them if there's room,
    // else in the first group with room for all of them, else a new group.
    const unit = roomFor(unplaced, [...new Set([...own, ...used()])]) ?? (unplaced.length <= n ? newGroup() : null);
    if (unit != null) { for (const m of unplaced) put(m.id, unit); continue; }
    // More than a group: fill the room beside their own players, then new groups, in list order.
    let i = 0;
    for (const g of own) while (i < unplaced.length && (occ.get(g) ?? 0) < n) put(unplaced[i++].id, g);
    while (i < unplaced.length) { const g = newGroup(); while (i < unplaced.length && (occ.get(g) ?? 0) < n) put(unplaced[i++].id, g); }
  }
  return players.filter(p => { const c = cur.get(p.id)!; return c.groupNo != null && (c.groupNo !== p.groupNo || c.startHole !== p.startHole); })
    .map(p => ({ id: p.id, groupNo: cur.get(p.id)!.groupNo!, startHole: cur.get(p.id)!.startHole }));
}

const PLAYER_FIELDS = { id: true, name: true, email: true, groupKey: true, playWith: true, groupNo: true, startHole: true, groupManual: true, createdAt: true } as const;

/** The migration that started placing players (#751). Players on a list before it are never placed by themselves. */
const GROUPS_MIGRATION = '20261213120000_event_group_requests';
let placingSinceAt: Date | null = null;
/**
 * When placement began on this database. A player on the list since then, not in a group and not taken out by hand,
 * is one a placement missed (it failed, or timed out), so the next placement on the event places them too. Players on
 * a list from before are left as staff had them (no backfill). Unknown (no such migration): nobody is picked up.
 */
async function placingSince(): Promise<Date> {
  if (!placingSinceAt) {
    const r = await prisma.$queryRaw<{ at: Date | null }[]>`SELECT finished_at AS at FROM "_prisma_migrations" WHERE migration_name = ${GROUPS_MIGRATION} AND finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY finished_at LIMIT 1`.catch(() => []);
    if (r[0]?.at) placingSinceAt = r[0].at;
  }
  return placingSinceAt ?? new Date(8.64e15);
}

/** The most placement waits for the event's lock before giving up (and being tried again later). */
export const PLACE_LOCK_TIMEOUT = '2s';

/**
 * Place players into the event's groups as they come in (sign-up, the organizer's page, a pasted list, moved onto
 * the list, a sign-up's payment going through). Under the event's row lock, so two at once can't both take a group's
 * last spot; it waits at most PLACE_LOCK_TIMEOUT for it. Only players on the list ('in') are placed: the ones given,
 * plus any a placement missed earlier (placingSince). Returns how many players were placed or moved.
 */
export async function placeNewPlayers(eventId: string, only: string[] = []): Promise<number> {
  const since = await placingSince();
  const missed = await prisma.courseEventPlayer.count({ where: { eventId, status: 'in', groupNo: null, groupManual: false, createdAt: { gte: since } } });
  if (!only.length && !missed) return 0;
  return prisma.$transaction(async tx => {
    await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${PLACE_LOCK_TIMEOUT}'`);
    await tx.$queryRaw`SELECT id FROM "CourseEvent" WHERE id = ${eventId} FOR UPDATE`;
    const ev = await tx.courseEvent.findUnique({ where: { id: eventId }, select: { status: true, format: true, holes: true, groupSize: true, course: { select: { holes: true } } } });
    if (!ev || ev.status !== 'planned') return 0;
    const players = await tx.courseEventPlayer.findMany({ where: { eventId, status: 'in' }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }], select: PLAYER_FIELDS });
    const want = new Set([...only, ...players.filter(p => p.groupNo == null && !p.groupManual && p.createdAt >= since).map(p => p.id)]);
    const plan = placePlayers(players, { size: ev.groupSize, shotgun: ev.format === 'shotgun', holes: Math.min(ev.holes, ev.course.holes || ev.holes), only: want });
    // One write per group (a 500-player list is a few dozen writes, not 500).
    const byGroup = new Map<string, string[]>();
    for (const p of plan) { const k = `${p.groupNo}|${p.startHole ?? ''}`; byGroup.set(k, [...(byGroup.get(k) ?? []), p.id]); }
    for (const [k, ids] of byGroup) {
      const [g, h] = k.split('|');
      await tx.courseEventPlayer.updateMany({ where: { id: { in: ids }, eventId, status: 'in', groupManual: false }, data: { groupNo: Number(g), startHole: h === '' ? null : Number(h) } });
    }
    return plan.length;
  }, { timeout: 20_000 });
}

/**
 * placeNewPlayers for a route, a sign-up or a payment: never throws, never undoes what brought the players in. Tried
 * `attempts` times (a lock it waited too long for, or any other failure); if it still fails it is logged, the players
 * show as not in a group yet, and the next placement on the event (or staff opening it) places them. A payment going
 * through tries once, so the payer never waits on it. True = placed.
 */
export async function placeNewPlayersSafe(eventId: string, only: string[] = [], opts: { attempts?: number } = {}): Promise<boolean> {
  const attempts = Math.max(1, opts.attempts ?? 3);
  for (let i = 1; i <= attempts; i++) {
    try { await placeNewPlayers(eventId, only); return true; }
    catch (err) {
      console.error(JSON.stringify({ ev: 'event_groups.place.fail', eventId, attempt: i, of: attempts, error: err instanceof Error ? err.message : String(err) }));
      if (i < attempts) await new Promise(r => setTimeout(r, 100 * i + Math.floor(Math.random() * 100)));
    }
  }
  return false;
}

type Result<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

/**
 * Staff move players by hand (the Players tab's group pop-up, or an ungrouped player's group): each to a group (or out
 * of groups), with a shotgun group's starting hole. All the moves land together or none do, so two full groups can
 * swap players in one save. Refused only when a group would end up over the event's group size AND bigger than it was
 * (a group already over it, from before a smaller size was picked, can still swap or lose players; nobody is moved to
 * fix it). A player moved is marked placed by hand, so placement never moves (or regroups) them again.
 */
export async function moveInGroups(courseId: string, eventId: string, raw: unknown): Promise<Result<{ moved: number }>> {
  const list = Array.isArray(raw) ? raw.slice(0, 250) : [];
  const moves: { playerId: string; groupNo: number | null; startHole: number | null }[] = [];
  for (const m of list) {
    const r = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
    const groupNo = r.groupNo == null || r.groupNo === '' ? null : Number(r.groupNo);
    const startHole = r.startHole == null || r.startHole === '' ? null : Number(r.startHole);
    if (groupNo !== null && !(Number.isInteger(groupNo) && groupNo >= 1 && groupNo <= 250)) return { ok: false, status: 400, error: 'Group has to be a number from 1.' };
    if (startHole !== null && !(Number.isInteger(startHole) && startHole >= 1 && startHole <= 36)) return { ok: false, status: 400, error: 'Starting hole has to be a hole on the course.' };
    moves.push({ playerId: String(r.playerId ?? ''), groupNo, startHole });
  }
  if (!moves.length) return { ok: false, status: 400, error: 'Pick who to move.' };
  const out = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "CourseEvent" WHERE id = ${eventId} FOR UPDATE`;
    const ev = await tx.courseEvent.findFirst({ where: { id: eventId, courseId }, select: { groupSize: true } });
    if (!ev) return { stop: 404, error: 'Event not found' };
    const players = await tx.courseEventPlayer.findMany({ where: { eventId, status: 'in' }, select: { id: true, name: true, groupNo: true, startHole: true } });
    const byId = new Map(players.map(p => [p.id, p]));
    const before = new Map<number, number>();
    for (const p of players) if (p.groupNo != null) before.set(p.groupNo, (before.get(p.groupNo) ?? 0) + 1);
    const after = new Map(players.map(p => [p.id, p.groupNo]));
    const into = new Set<number>();
    for (const m of moves) {
      const p = byId.get(m.playerId);
      if (!p) return { stop: 404, error: 'That player is gone — refresh the page.' };
      if (m.groupNo != null && m.groupNo !== p.groupNo) into.add(m.groupNo);
      after.set(p.id, m.groupNo);
    }
    const size = groupSizeOf(ev.groupSize);
    for (const g of [...into].sort((a, b) => a - b)) {
      const count = [...after.values()].filter(x => x === g).length;
      if (count > size && count > (before.get(g) ?? 0)) return { stop: 409, error: `Group ${g} would have ${count} players. A group holds ${size}; move someone out of it first.` };
    }
    let moved = 0;
    for (const m of moves) {
      const p = byId.get(m.playerId)!;
      if (m.groupNo === p.groupNo && m.startHole === p.startHole) continue;
      // Moved by hand (into a group or out of the groups): kept, never undone by placement.
      await tx.courseEventPlayer.updateMany({ where: { id: p.id, eventId }, data: { groupNo: m.groupNo, startHole: m.startHole, ...(m.groupNo !== p.groupNo ? { groupManual: true } : {}) } });
      moved++;
    }
    return { moved };
  });
  if ('stop' in out) return { ok: false, status: out.stop as number, error: out.error as string };
  return { ok: true, value: { moved: out.moved } };
}
