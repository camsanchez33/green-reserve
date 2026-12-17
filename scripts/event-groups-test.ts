// #751 (Cam 2026-12-13: "the groups should be like a player signs up with people they want in their group and they
// can also manually adjust"), the pure part: who asked to play together (requestsOf), placing players as they come
// in (placePlayers), Pair in list order keeping requests together (autoPairings), and the "Plays with" column in a
// pasted list (staff's parsePlayers, the organizer's parsePasted). Run: npx tsx scripts/event-groups-test.ts
import { requestsOf, placePlayers, playWithNames, cleanPlayWith, type GroupPlayer } from '../src/lib/event-groups';
import { autoPairings, parsePlayers } from '../src/lib/course-events';
import { parsePasted } from '../src/app/events/[id]/organizer/OrganizerPanel';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };

type P = GroupPlayer;
const mk = (id: string, x: Partial<P> = {}): P => ({ id, name: x.name ?? id.toUpperCase() + ' Player', groupNo: null, startHole: null, ...x });
/** Apply a plan to the list, as placeNewPlayers writes it. */
const apply = (ps: P[], plan: { id: string; groupNo: number; startHole: number | null }[]) =>
  ps.map(p => { const c = plan.find(x => x.id === p.id); return c ? { ...p, groupNo: c.groupNo, startHole: c.startHole } : p; });
/** Add players one sign-up at a time, placing each as it comes in (only the new ones). */
function arrive(list: P[], add: P[], size = 4, shotgun = false): P[] {
  const all = [...list, ...add];
  return apply(all, placePlayers(all, { size, shotgun, holes: 18, only: new Set(add.map(a => a.id)) }));
}
const g = (ps: P[], id: string) => ps.find(p => p.id === id)!.groupNo;
const sizes = (ps: P[]) => { const m = new Map<number, number>(); for (const p of ps) if (p.groupNo != null) m.set(p.groupNo, (m.get(p.groupNo) ?? 0) + 1); return m; };
const maxSize = (ps: P[]) => Math.max(0, ...sizes(ps).values());

// Names.
ok('"Plays with" is split on commas, semicolons, &, / and "and"', playWithNames('Tom Lee, Ann Oh; Bo & Cy and Di / Ed').join('|') === 'tom lee|ann oh|bo|cy|di|ed', playWithNames('Tom Lee, Ann Oh; Bo & Cy and Di / Ed'));
ok('…kept on one line, up to 300 characters', cleanPlayWith('A\nB\tC').startsWith('A, B, C') && cleanPlayWith('x'.repeat(400)).length === 300);

// Who asked to play together.
{
  const ps = [mk('a', { name: 'Jane Smith' }), mk('b', { name: 'Tom  LEE', playWith: 'jane smith' }), mk('c', { name: 'Ann', email: 'ann@x.org' }), mk('d', { name: 'Di', playWith: 'ANN@x.org' }),
    mk('e', { name: 'John Doe' }), mk('f', { name: 'John Doe' }), mk('h', { name: 'Hal', playWith: 'John Doe' }), mk('k1', { groupKey: 'k' }), mk('k2', { groupKey: 'k' })];
  const r = requestsOf(ps);
  const ids = (id: string) => r.get(id)!.map(p => p.id).join(',');
  ok('naming someone (any case or spacing) puts you in their request, either way round', ids('a') === 'a,b' && ids('b') === 'a,b');
  ok('an email works as a name', ids('c') === 'c,d');
  ok('a name two players share is left for staff (no guess)', ids('h') === 'h' && ids('e') === 'e');
  ok('players signed up together are one request', ids('k1') === 'k1,k2');
}

// As they come in.
{
  let ps: P[] = [];
  for (const id of ['a', 'b', 'c', 'd', 'e']) ps = arrive(ps, [mk(id)]);
  ok('players on their own fill group 1, then start group 2', ps.map(p => p.groupNo).join() === '1,1,1,1,2', ps.map(p => p.groupNo));
  ps = arrive(ps, [mk('f', { playWith: 'E Player' })]);
  ok('a player naming someone joins their group when there is room', g(ps, 'f') === 2);
  ps = arrive(ps, [mk('x', { playWith: 'A Player' })]);
  ok('naming someone in a full group: both go together to a group with room (the earlier one was placed automatically)', g(ps, 'x') === g(ps, 'a') && g(ps, 'a') !== 1 && maxSize(ps) <= 4, ps);
}
{
  let ps: P[] = [];
  ps = arrive(ps, [mk('b', { name: 'Bo Diaz', playWith: 'Al Jones' })]);
  ps = arrive(ps, [mk('z1'), mk('z2'), mk('z3')]);
  ps = arrive(ps, [mk('a', { name: 'Al Jones' })]);
  ok('asking works whoever signs up first: Al, named by Bo earlier, joins Bo', g(ps, 'a') === g(ps, 'b') && maxSize(ps) <= 4, ps);
}

// Staff's moves are kept.
{
  let ps: P[] = [mk('a', { name: 'Al', groupNo: 1, groupManual: true }), mk('w1', { groupNo: 1 }), mk('w2', { groupNo: 1 }), mk('w3', { groupNo: 1 })];
  ps = arrive(ps, [mk('b', { playWith: 'Al' })]);
  ok('a player staff placed by hand is never moved, even to keep a request together', g(ps, 'a') === 1 && g(ps, 'b') !== 1 && g(ps, 'b') != null && maxSize(ps) <= 4, ps);
  ps = arrive(ps, [mk('c', { playWith: 'w1 Player' })]);
  ok('…and later sign-ups never undo a move by hand', g(ps, 'a') === 1);
  const out: P[] = [mk('o', { name: 'Out', groupNo: null, groupManual: true }), mk('p', { playWith: 'Out' })];
  const placed = apply(out, placePlayers(out, { size: 4, shotgun: false, holes: 18 }));
  ok('a player staff took out of the groups stays out (placement leaves them)', g(placed, 'o') === null && g(placed, 'p') === 1, placed);
}

// The size cap, whatever comes in.
{
  let seed = 7;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  let worst = 0, manualMoved = 0, ungrouped = 0;
  for (const size of [2, 3, 4, 5]) {
    let ps: P[] = [];
    for (let i = 0; i < 120; i++) {
      const add: P[] = [];
      const k = 1 + rnd(4), key = rnd(2) ? `k${i}` : '';
      for (let j = 0; j < k; j++) {
        const names = ps.length ? [ps[rnd(ps.length)].name, ps[rnd(ps.length)].name].slice(0, 1 + rnd(2)).join(', ') : '';
        add.push(mk(`p${i}_${j}`, { name: `Name ${i} ${j}`, groupKey: key, playWith: rnd(3) === 0 ? names : '' }));
      }
      // Now and then staff move someone by hand.
      if (ps.length > 8 && rnd(5) === 0) { const t = ps[rnd(ps.length)]; ps = ps.map(p => p.id === t.id ? { ...p, groupManual: true } : p); }
      const before = new Map(ps.filter(p => p.groupManual).map(p => [p.id, p.groupNo]));
      ps = arrive(ps, add, size, true);
      worst = Math.max(worst, maxSize(ps) - size);
      manualMoved += ps.filter(p => before.has(p.id) && before.get(p.id) !== p.groupNo).length;
    }
    ungrouped += ps.filter(p => p.groupNo == null && !p.groupManual).length;
  }
  ok('480 sign-ups at sizes 2 to 5, with requests and moves by hand: no group ever over the size', worst <= 0, worst);
  ok('…no move by hand ever undone', manualMoved === 0, manualMoved);
  ok('…and everyone placed', ungrouped === 0, ungrouped);
}

// A request bigger than a group.
{
  const big = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => mk(id, { groupKey: 'team' }));
  const ps = apply(big, placePlayers(big, { size: 4, shotgun: false, holes: 18 }));
  ok('a request bigger than a group is split in list order, never over the size', ps.map(p => p.groupNo).join() === '1,1,1,1,2,2', ps.map(p => p.groupNo));
}

// Shotgun holes.
{
  let ps: P[] = [mk('a', { groupNo: 1, startHole: 7 }), mk('b', { groupNo: 1, startHole: 7 })];
  ps = arrive(ps, [mk('c')], 2, true);
  ps = arrive(ps, [mk('d', { playWith: 'C Player' })], 2, true);
  ok('a shotgun group joined keeps its hole; a new group starts on its own', g(ps, 'c') === 2 && ps.find(p => p.id === 'c')!.startHole === 2 && ps.find(p => p.id === 'd')!.startHole === 2, ps);
  ps = arrive(ps, [mk('e', { playWith: 'A Player' })], 3, true);
  ok('…a player joining group 1 starts on hole 7 with it', g(ps, 'e') === 1 && ps.find(p => p.id === 'e')!.startHole === 7, ps);
}

// Pair in list order keeps requests together.
{
  const ps = [mk('a', { name: 'Al' }), mk('b'), mk('c'), mk('d'), mk('e', { playWith: 'Al' })];
  const plan = autoPairings(ps, 4, false, 18);
  const gOf = (id: string) => plan.find(p => p.id === id)!.groupNo;
  ok('Pair in list order keeps players who named each other together', gOf('a') === gOf('e') && Math.max(...[1, 2].map(n => plan.filter(p => p.groupNo === n).length)) <= 4, plan);
}

// Lists.
{
  const staff = parsePlayers('Name\tEmail\tPhone\tPlays with\nJane Smith\tjane@x.com\t\tTom Lee, Ann Oh\nTom Lee, 201 555 0199\nAnn Oh\tann@x.org\t\tJane Smith');
  ok('a staff list with a Plays with column reads it', staff.length === 3 && staff[0].playWith === 'Tom Lee, Ann Oh' && staff[0].email === 'jane@x.com' && staff[2].playWith === 'Jane Smith', staff);
  ok('…a line without that column still reads as before', staff[1].name === 'Tom Lee' && staff[1].phone === '201 555 0199' && staff[1].playWith === '', staff[1]);
  const csv = parsePlayers('Name,Email,Plays with\n"Smith, Jane",jane@x.com,"Tom Lee, Ann Oh"');
  ok('…commas inside quotes stay in their column', csv[0]?.playWith === 'Tom Lee, Ann Oh' && csv[0].email === 'jane@x.com', csv);
  const old = parsePlayers('Name\tEmail\tPhone\nJane Smith\tJANE@Example.com\t555-201-3344');
  ok('a list without the column is read exactly as before', old.length === 1 && old[0].name === 'Jane Smith' && old[0].playWith === '', old);
  const org = parsePasted('Al Green\tal@x.com\t\t9\tBo Diaz, Cy Ng', [{ id: 'handicap', label: 'Handicap', required: false }]);
  ok('the organizer’s list: Plays with is the last column, after the questions', org[0]?.answers.handicap === '9' && org[0].playWith === 'Bo Diaz, Cy Ng', org);
}

// #751 review (security), Cam 2026-12-17 "one mention is enough": a name typed on the public sign-up page puts the one
// who typed it in the named player's group when there's room, never moves the named player, and never joins two people
// through a third. Staff's and the organizer's lists still group on one mention; the organizer's only reach their own.
{
  const pub = (id: string, x: Partial<P> = {}) => mk(id, { source: 'signup', ...x });
  // Case 1: T is in a full group of people they never asked for; a stranger names T's email.
  let ps: P[] = [mk('t', { name: 'Tee', email: 't@x.com', groupNo: 1, source: 'signup' }), mk('u1', { groupNo: 1 }), mk('u2', { groupNo: 1 }), mk('u3', { groupNo: 1 })];
  ps = arrive(ps, [pub('a', { playWith: 't@x.com' })]);
  ok('a public sign-up naming someone in a full group never moves them: T stays, the stranger goes elsewhere', g(ps, 't') === 1 && g(ps, 'a') !== 1 && g(ps, 'a') != null, ps);
  // Case 2: naming two strangers never puts them together.
  ps = [mk('c', { name: 'Cee', groupNo: 1 }), mk('d', { name: 'Dee', groupNo: 2 })];
  ps = arrive(ps, [pub('a', { playWith: 'Cee, Dee' })]);
  ok('naming two people never puts those two together', g(ps, 'c') === 1 && g(ps, 'd') === 2 && [1, 2].includes(g(ps, 'a')!), ps);
  // One mention is enough when there's room.
  ps = [mk('e', { name: 'Eve', groupNo: 1 })];
  ps = arrive(ps, [pub('f', { playWith: 'Eve' })]);
  ok('one mention puts you in their group when there is room', g(ps, 'f') === 1, ps);
  // The named player signs up later: the one who named them follows; the named player is placed as normal.
  ps = [];
  ps = arrive(ps, [pub('b', { name: 'Bo Diaz', playWith: 'Al Jones' })]);
  ps = arrive(ps, [mk('z1'), mk('z2'), mk('z3')]);
  ps = arrive(ps, [pub('al', { name: 'Al Jones' })]);
  ok('whoever signs up first: Bo, who named Al, joins Al when Al arrives', g(ps, 'al') === g(ps, 'b') && maxSize(ps) <= 4, ps);
  // Both name each other: one request (either may move to bring them together).
  const r = requestsOf([pub('m1', { name: 'Mo', playWith: 'Ny' }), pub('m2', { name: 'Ny', playWith: 'Mo' }), pub('o1', { name: 'Oz', playWith: 'Mo' })]);
  ok('two public sign-ups naming each other are one request; a one-way mention is not', r.get('m1')!.map(p => p.id).join() === 'm1,m2' && r.get('o1')!.map(p => p.id).join() === 'o1', [...r.entries()].map(([k, v]) => [k, v.map(p => p.id)]));
  // Pair in list order keeps a follow: Wes, who named Tee on the sign-up page, goes into Tee's group when it fits.
  const lst = [pub('tee', { name: 'Tee' }), pub('x1'), mk('k1', { groupKey: 'k' }), mk('k2', { groupKey: 'k' }), mk('k3', { groupKey: 'k' }), pub('wes', { name: 'Wes', playWith: 'Tee' })];
  const ap = new Map(autoPairings(lst, 4, false, 18).map(x => [x.id, x.groupNo]));
  ok('Pair in list order puts a follower in the named player’s group when it fits; the named player stays', ap.get('wes') === ap.get('tee') && ap.get('tee') === 1, [...ap.entries()]);
  const full = [pub('tee', { name: 'Tee' }), pub('y1'), pub('y2'), pub('y3'), pub('wes', { name: 'Wes', playWith: 'Tee' })];
  const af = new Map(autoPairings(full, 4, false, 18).map(x => [x.id, x.groupNo]));
  ok('…and when the list would have filled the named player’s group, the follower is still laid down beside them', af.get('wes') === af.get('tee') && Math.max(...[1, 2].map(k => [...af.values()].filter(v => v === k).length)) <= 4, [...af.entries()]);
  const plain = [pub('al', { name: 'Al' }), pub('bo'), pub('cy'), pub('di'), pub('ed', { playWith: 'Al' })];
  const pl = new Map(autoPairings(plain, 4, false, 18).map(x => [x.id, x.groupNo]));
  ok('…the plain case: four singles then one naming the first: paired with them, groups numbered without a gap', pl.get('ed') === pl.get('al') && new Set(pl.values()).size === 2 && [...pl.values()].every(v => v === 1 || v === 2), [...pl.entries()]);
  const two = [pub('c', { name: 'Cee' }), pub('x'), pub('y'), pub('z'), pub('d', { name: 'Dee' }), pub('a', { playWith: 'Cee, Dee' })];
  const tw = new Map(autoPairings(two, 4, false, 18).map(x => [x.id, x.groupNo]));
  ok('…naming two people never puts those two together', tw.get('c') !== tw.get('d') && tw.get('a') === tw.get('c'), [...tw.entries()]);
  // Two who signed up together each name someone: only their own sign-up moves; the two they named are never joined.
  const pair = [pub('t1', { name: 'Tee One' }), pub('pa'), pub('pb'), pub('t2', { name: 'Tee Two' }), pub('w', { groupKey: 'wy', playWith: 'Tee One' }), pub('y', { groupKey: 'wy', playWith: 'Tee Two' })];
  const pp = new Map(autoPairings(pair, 4, false, 18).map(x => [x.id, x.groupNo]));
  // A chain: Cy names Al, Al names Bo. All three fit in one group, so they're together.
  const chain = [pub('bo', { name: 'Bo' }), pub('c1'), pub('c2'), pub('c3'), pub('cy', { name: 'Cy', playWith: 'Al' }), pub('al', { name: 'Al', playWith: 'Bo' })];
  const ch = new Map(autoPairings(chain, 4, false, 18).map(x => [x.id, x.groupNo]));
  ok('…a chain (Cy names Al, Al names Bo) ends together when it fits', ch.get('al') === ch.get('bo') && ch.get('cy') === ch.get('al'), [...ch.entries()]);
  ok('…two signed up together naming two different players: those two are never put together through them', pp.get('t1') !== pp.get('t2') && pp.get('w') === pp.get('y'), [...pp.entries()]);
  // The organizer's players match only the organizer's own.
  const o = requestsOf([mk('s', { name: 'Sam', source: 'signup' }), mk('og', { name: 'Ola', playWith: 'Sam', source: 'organizer' }), mk('og2', { name: 'Pia', playWith: 'Ola', source: 'organizer' })]);
  ok('an organizer’s player naming a public sign-up matches nobody; naming their own works', o.get('og')!.map(p => p.id).join() === 'og,og2' && o.get('s')!.map(p => p.id).join() === 's', [...o.entries()].map(([k, v]) => [k, v.map(p => p.id)]));
}

if (failed) { console.error(`${failed} failed`); process.exit(1); }
console.log('event-groups: all passed');
