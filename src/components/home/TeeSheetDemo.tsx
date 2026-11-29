'use client';
// HOME-2 (HOMEPAGE_SPEC.md, Cam 2026-10-07: "it needs to actually be accurate"):
// the homepage's working demo — the operator tee sheet on a laptop and the
// golfer's booking page on a phone, both reading ONE module-level store, so a
// time booked on the phone lands on the sheet. Every label, status word and
// button copies the real product, and (Cam 2026-11-29, "how the course actually looks") so does the look: the laptop is
// the dashboard's default Charcoal tee sheet, the phone is the booking page in its Light look; the CSS module carries
// their tokens. The sheet is seat rows (DENSE-4,
// components/dashboard/TeeSheetRows.tsx: one row per time, price, a cell per
// seat, the fills, the now line, the legend) inside the dashboard's rail and
// number strip (DASH-D), and the time's card (TT-CARD; groupRow() in
// src/app/dashboard/page.tsx: the same status words, Check in, Edit group, Add
// players and Open seats),
// the phone from courses/[slug]/CourseBookingClient.tsx and book/BookClient.tsx.
// CLAUDE.md: change one, check the other.
// Bundle note (perf rules): the page's only client island, plain React, no
// libraries; the sample data is ~1 KB.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import s from '@/app/home.module.css';
import m from './TeeSheetDemo.module.css';

// Cam 2026-11-27: "really interactive: move players around the tee sheet, a fake booking and a cancel".
// Everything here is local fake state for the fictional Wrenfield Golf Club: no fetch, no API, no import from
// src/lib (scripts/homepage-demo-test.ts pins it). GreenReserve's per-player fee is the same $1.50 as
// src/lib/booking-fees.ts; the test compares the two.
const ACCESS_FEE_PER_PLAYER = 1.5;

type Src = 'online' | 'phone' | 'walk_in';
type Group = { name: string; n: number; src: Src; done?: boolean; isNew?: boolean };
type Row = { t: string; groups: Group[]; blocked?: boolean; closed?: number };
type Day = { wd: string; num: string; short: string; long: string; today?: boolean; rate: number; rows: Row[] };
type Step = 'pick' | 'confirm' | 'done';
type State = {
  days: Day[]; day: number; n: number; sel: string | null; step: Step;
  acc: string; find: string; toast: string;
  /** The tee time whose card is open. */
  open: string | null;
  /** The group whose Edit group menu is open. */
  edit: string | null;
  /** The group whose Move list is open (same key as `edit`). */
  moveFor: string | null;
  /** The group waiting on the Cancel booking confirm dialog. */
  confirm: { t: string; gi: number } | null;
  /** The days as they were before the last move or cancel, for the toast's Undo. */
  undo: Day[] | null;
  /** The group that just landed on a time (name at time), so the sheet can mark it. */
  landed: string | null;
};

const CAP = 4;
// The sheet's "now" on the demo's today: 7:00 has teed off, 7:15 is next up.
const NOW = '07:05';
const GOLFER = { name: 'Alex Rivera', email: 'alex.rivera@example.com' };

const INITIAL_DAYS: Day[] = [
  { wd: 'Sat', num: '28', short: 'Sat, Nov 28', long: 'Saturday, November 28', today: true, rate: 62, rows: [
    { t: '07:00', groups: [{ name: 'Marisa Conti', n: 4, src: 'online', done: true }] },
    { t: '07:15', groups: [{ name: 'Grace Okafor', n: 2, src: 'online' }] },
    { t: '07:30', groups: [], blocked: true },
    { t: '07:45', groups: [{ name: 'Luis Delgado', n: 3, src: 'phone' }] },
    { t: '08:00', groups: [] },
    { t: '08:15', groups: [{ name: 'Ken Ito', n: 2, src: 'online', done: true }, { name: 'Sam Lee', n: 2, src: 'online' }] },
    { t: '08:30', groups: [] },
    { t: '08:45', groups: [{ name: 'Nina Shah', n: 1, src: 'walk_in' }] } ] },
  { wd: 'Sun', num: '29', short: 'Sun, Nov 29', long: 'Sunday, November 29', rate: 62, rows: [
    { t: '07:00', groups: [{ name: 'Pete Kowalski', n: 4, src: 'online' }] },
    { t: '07:15', groups: [] },
    { t: '07:30', groups: [{ name: 'Rob Brennan', n: 2, src: 'phone' }] },
    { t: '07:45', groups: [] },
    { t: '08:00', groups: [{ name: 'Aya Mori', n: 3, src: 'online' }] },
    { t: '08:15', groups: [] },
    { t: '08:30', groups: [] },
    { t: '08:45', groups: [] } ] },
  { wd: 'Mon', num: '30', short: 'Mon, Nov 30', long: 'Monday, November 30', rate: 52, rows: [
    { t: '07:00', groups: [] },
    { t: '07:15', groups: [{ name: 'Jim Pratt', n: 1, src: 'walk_in' }] },
    { t: '07:30', groups: [] },
    { t: '07:45', groups: [] },
    { t: '08:00', groups: [{ name: 'Ana Reyes', n: 2, src: 'phone' }] },
    { t: '08:15', groups: [] },
    { t: '08:30', groups: [] },
    { t: '08:45', groups: [] } ] },
];

const fresh = (): State => ({ days: INITIAL_DAYS, day: 0, n: 2, sel: null, step: 'pick', acc: '#1E6B45', find: '', toast: '', open: null, edit: null, moveFor: null, confirm: null, undo: null, landed: null });
let state: State = fresh();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
const getState = () => state;
function update(fn: (st: State) => State) { state = fn(state); listeners.forEach(l => l()); }
/** Reset demo: every group back where it started (INITIAL_DAYS is never mutated; each change copies). */
const resetDemo = () => { state = { ...fresh(), toast: 'Demo reset.' }; listeners.forEach(l => l()); };
const useDemo = () => useSyncExternalStore(subscribe, getState, getState);

const money = (v: number) => '$' + v.toFixed(2);
/** formatTeeTime in lib/format: "7:32 AM". */
const fmt = (t: string) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
const booked = (r: Row) => r.groups.reduce((a, g) => a + g.n, 0);
const roundTotal = (d: Day, n: number) => n * d.rate + n * ACCESS_FEE_PER_PLAYER;
/** The booking page's four colour presets (lib/booking-look BOOKING_ACCENT_COLOURS, Light): Green, Black, Blue, Yellow. */
const ACCENTS = [
  { c: '#1E6B45', soft: '#E3F0E8', label: 'Green' },
  { c: '#1F2328', soft: '#EBECEE', label: 'Black' },
  { c: '#1D4ED8', soft: '#E7EDFC', label: 'Blue' },
  { c: '#8A6200', soft: '#F7EDCF', label: 'Yellow' },
];
/** The dashboard rail (OperatorSidebar.tsx, DASH-D): Today · Business · Course, one line icon each. */
const RAIL: { group: string; tabs: [string, string][] }[] = [
  { group: 'Today', tabs: [['Home', 'M3 11l9-8 9 8M5 10v10h14V10'], ['Tee sheet', 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4'], ['Pro shop', 'M5 7h14l-1 13H6zM9 7a3 3 0 016 0']] },
  { group: 'Business', tabs: [['Revenue', 'M12 3v18M16 7h-5a3 3 0 000 6h2a3 3 0 010 6H8'], ['Memberships', 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2 20c0-4 3-6 7-6s7 2 7 6M16 4.5a3.5 3.5 0 010 6.5M18 14c2.5.6 4 2.4 4 6'], ['Events', 'M5 21V4h12l-2.5 4L17 12H5'], ['Schedule', 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2'], ['Analytics', 'M5 20v-8M12 20V5M19 20v-11'], ['Team', 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2 20c0-4 3-6 7-6s7 2 7 6M16 16l2 2 4-4']] },
  { group: 'Course', tabs: [['Settings', 'M12 15a3 3 0 100-6 3 3 0 000 6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2'], ['Support', 'M4 5h16v11H9l-5 4z']] },
];
const Ico = ({ d }: { d: string }) => <svg className={m.ico} viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
/** $1,234 — the strip's money, as dollars. */
const dollars = (v: number) => '$' + Math.round(v).toLocaleString('en-US');

/* ── the operator tee sheet: seat rows (TeeSheetRows.tsx) and its card ───── */
type Tone = 'ok' | 'warn';
/** groupTone() in TeeSheetRows: paid = checked in. */
const toneOf = (g: Group): Tone => g.done ? 'ok' : 'warn';
/** The card's status line once paid (getBookingStatus()). */
const statusOf = (g: Group) => g.src === 'online' ? 'Checked In & Paid' : 'Checked In · Paid at the register';
/** How they booked, for a group that hasn't paid: "Booked online · no card saved". The demo course takes no card. */
const bookedHow = (g: Group) => `${g.src === 'phone' ? 'Phone booking' : g.src === 'walk_in' ? 'Walk-in' : 'Booked online'} · no card saved`;
/** What the card shows for a group: unpaid or paid at the counter, the green fee (the counter collects no
 *  booking fee, PAY-2); paid online, the whole payment with GreenReserve's $1.50 a player. */
const cardAmount = (d: Day, g: Group) => g.done && g.src === 'online' ? roundTotal(d, g.n) : g.n * d.rate;
/** The strip's money is the course's own: green fees only (sheet-money; the booking fee is never the course's). */
const courseShare = (d: Day, gs: Group[]) => gs.reduce((v, g) => v + g.n * d.rate, 0);
const hourOf = (t: string) => Number(t.slice(0, 2));
const hourLabel = (h: number) => `${h % 12 || 12} ${h >= 12 ? 'PM' : 'AM'}`;
/** Seats still open on a time (closed seats don't count). */
const openSeats = (r: Row) => CAP - booked(r) - (r.closed ?? 0);
/** A time a group of `n` can move to: not blocked, not already teed off, room for all of them. */
const canTake = (d: Day, r: Row, from: string, n: number) => r.t !== from && !r.blocked && !(d.today && r.t <= NOW) && openSeats(r) >= n;
/** Move group `gi` of the `from` time to the `to` time. Pure: returns the new days. */
function moveIn(days: Day[], di: number, from: string, gi: number, to: string): Day[] {
  const g = days[di].rows.find(r => r.t === from)?.groups[gi];
  if (!g) return days;
  return days.map((dd, i) => i !== di ? dd : { ...dd, rows: dd.rows.map(r => r.t === from ? { ...r, groups: r.groups.filter((_, k) => k !== gi) } : r.t === to ? { ...r, groups: [...r.groups, g] } : r) });
}

/** The centred confirm dialog (UI kit v4): glass card on a scrim, Escape keeps the booking, Tab stays inside. */
function CancelDialog({ d, c, onKeep, onCancel }: { d: Day; c: { t: string; gi: number }; onKeep: () => void; onCancel: () => void }) {
  const keep = useRef<HTMLButtonElement>(null);
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => { keep.current?.focus(); }, []);
  const g = d.rows.find(r => r.t === c.t)?.groups[c.gi];
  if (!g) return null;
  return (
    <div className={m.ov} onKeyDown={e => {
      if (e.key === 'Escape') { e.stopPropagation(); onKeep(); }
      if (e.key === 'Tab') { const to = e.shiftKey ? (document.activeElement === keep.current ? ok.current : keep.current) : (document.activeElement === ok.current ? keep.current : ok.current); e.preventDefault(); to?.focus(); }
    }}>
      <div className={m.scrim} onClick={onKeep} />
      <div className={m.dlg} role="alertdialog" aria-modal="true" aria-labelledby="demo-cancel-t" aria-describedby="demo-cancel-d">
        <h3 id="demo-cancel-t">Cancel {g.name}&apos;s booking?</h3>
        <p id="demo-cancel-d">{fmt(c.t)} · {g.n} player{g.n === 1 ? '' : 's'} on {d.short}. The time opens up again. Nothing was charged.</p>
        <div className={m.foot}>
          <button ref={keep} type="button" className={m.quiet} onClick={onKeep}>Keep booking</button>
          <button ref={ok} type="button" className={m.danger} onClick={onCancel}>Cancel booking</button>
        </div>
      </div>
    </div>
  );
}

function TeeSheet() {
  const st = useDemo();
  const d = st.days[st.day];
  const groups = d.rows.flatMap(r => r.groups);
  const q = st.find.trim().toLowerCase();
  const rows = q ? d.rows.filter(r => r.groups.some(g => g.name.toLowerCase().includes(q))) : d.rows;
  const nextUp = d.today ? d.rows.find(r => !r.blocked && r.t > NOW)?.t : undefined;
  const step = (by: number) => update(x => ({ ...x, day: Math.max(0, Math.min(x.days.length - 1, x.day + by)), sel: null, step: 'pick', toast: '', open: null, edit: null, moveFor: null, confirm: null, undo: null, landed: null }));
  const toast = (msg: string, undo: Day[] | null = null) => { update(x => ({ ...x, toast: msg, undo })); };
  // Drag a group to another time (desktop). Phones and keyboards use Edit group → Move.
  const [drag, setDrag] = useState<{ t: string; gi: number } | null>(null);
  const dragging = drag ? d.rows.find(r => r.t === drag.t)?.groups[drag.gi] ?? null : null;
  const moveTo = (from: string, gi: number, to: string) => {
    const g = d.rows.find(r => r.t === from)?.groups[gi];
    const target = d.rows.find(r => r.t === to);
    if (!g || !target || g.done || !canTake(d, target, from, g.n)) return;
    const before = st.days;
    update(x => ({ ...x, days: moveIn(x.days, x.day, from, gi, to), open: x.open ? to : null, edit: null, moveFor: null, landed: `${g.name} at ${to}`, toast: `Moved to ${fmt(to)}`, undo: before }));
  };
  const cancelGroup = () => {
    const c = st.confirm;
    if (!c) return;
    const before = st.days;
    update(x => ({ ...x, days: x.days.map((dd, di) => di !== x.day ? dd : { ...dd, rows: dd.rows.map(r => r.t !== c.t ? r : { ...r, groups: r.groups.filter((_, i) => i !== c.gi) }) }), confirm: null, open: null, edit: null, moveFor: null, landed: null, toast: `Cancelled. ${fmt(c.t)} is open again.`, undo: before }));
  };
  // A toast clears itself; one with Undo stays a little longer.
  useEffect(() => {
    if (!st.toast) return;
    const id = setTimeout(() => update(x => x.toast === st.toast ? { ...x, toast: '', undo: null } : x), st.undo ? 8000 : 4500);
    return () => clearTimeout(id);
  }, [st.toast, st.undo]);
  // isPast on the real sheet is time <= now.
  const nowAt = d.today ? rows.findIndex(r => r.t > NOW) : -1;
  const panel = st.open ? d.rows.find(r => r.t === st.open) ?? null : null;
  const setRow = (t: string, fn: (r: Row) => Row) => update(x => ({ ...x, days: x.days.map((dd, di) => di !== x.day ? dd : { ...dd, rows: dd.rows.map(r => r.t !== t ? r : fn(r)) }) }));
  // The strip above the sheet (SHEET-3): Players · On the course / Groups booked · Checked in · Paid · Not paid yet.
  const players = groups.reduce((n, g) => n + g.n, 0);
  const inPlayers = groups.filter(g => g.done).reduce((n, g) => n + g.n, 0);
  const paid = groups.filter(g => g.done);
  const owes = groups.filter(g => !g.done);
  const spots = d.rows.filter(r => !r.blocked).reduce((n, r) => n + CAP - (r.closed ?? 0), 0);
  // ONCOURSE-1: today, the groups checked in that have teed off; another day, the groups booked.
  const onCourse = groups.filter(g => g.done && (d.rows.find(r => r.groups.includes(g))?.t ?? '') <= NOW);
  const timesBooked = d.rows.filter(r => r.groups.length).length;
  // SHEET-3: a group that hasn't paid and whose time has gone is "past" (red); the bar says "All on time" when none is.
  const latePast = d.today ? d.rows.filter(r => r.t <= NOW).flatMap(r => r.groups).filter(g => !g.done).length : 0;

  return (
    <div className={m.app}>
      <div className={m.rail} aria-hidden="true">
        <div className={m.course}><i style={{ background: st.acc }}>W</i><span><b>Wrenfield Golf Club</b><small>Public course</small></span></div>
        {RAIL.map(g => (
          <div key={g.group} className={m.grp}>
            <small>{g.group}</small>
            {g.tabs.map(([t, ic]) => <span key={t} className={t === 'Tee sheet' ? m.on : ''}><Ico d={ic} />{t}</span>)}
          </div>
        ))}
      </div>
      <div className={m.main}>
        <div className={m.mName} aria-hidden="true"><i style={{ background: st.acc }}>W</i>Wrenfield Golf Club</div>
        <div className={m.search} aria-hidden="true"><Ico d="M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5" /><kbd>/</kbd></div>
        <h2 className={m.title}>{d.long}</h2>
        <div className={m.strip}>
          <div><small>Players</small><span><b>{players}</b> of {spots}</span><small>spots booked</small></div>
          {d.today
            ? <div><small>On the course</small><span><b>{onCourse.length}</b> {onCourse.length === 1 ? 'group' : 'groups'}</span><small>{(n => `${n} player${n === 1 ? '' : 's'}`)(onCourse.reduce((n, g) => n + g.n, 0))}</small></div>
            : <div><small>Groups booked</small><span><b>{groups.length}</b></span><small>on {timesBooked} of {d.rows.filter(r => !r.blocked).length} tee times</small></div>}
          <div><small>Checked in</small><span><b>{inPlayers}</b> of {players}</span><small>players</small></div>
          <div><small>Paid</small><span><b>{dollars(courseShare(d, paid))}</b></span><small>{paid.length} group{paid.length === 1 ? '' : 's'}</small></div>
          <div className={latePast ? m.late : ''}><small>Not paid yet</small><span><b>{dollars(courseShare(d, owes))}</b></span><small>{owes.length} group{owes.length === 1 ? '' : 's'}{latePast > 0 && <> · <em>{latePast} past</em></>}</small></div>
        </div>
        <div className={m.card}>
          <div className={m.bar}>
            <div className={m.day}>
              <button type="button" aria-label="Previous day" disabled={st.day === 0} onClick={() => step(-1)}><Ico d="M15 5l-7 7 7 7" /></button>
              <span><Ico d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" />{d.short}</span>
              <button type="button" aria-label="Next day" disabled={st.day === st.days.length - 1} onClick={() => step(1)}><Ico d="M9 5l7 7-7 7" /></button>
              {!d.today && <button type="button" className={m.todayLink} onClick={() => step(-st.day)}>Today</button>}
            </div>
            <span className={m.views} aria-hidden="true"><b>Grid</b><span>List</span><span>Calendar</span></span>
            <label className={m.find}><Ico d="M11 18a7 7 0 100-14 7 7 0 000 14zM21 21l-5-5" />
              <input value={st.find} placeholder="Find golfer" aria-label="Find golfer"
                onChange={e => { const v = e.target.value; update(x => ({ ...x, find: v })); }} /></label>
            <span className={m.addTime} aria-hidden="true">+ Time</span>
          </div>
          {/* The key sits above the sheet, as on the real one. */}
          <div className={m.keyRow}>
            {d.today && !latePast ? <span>All on time</span> : <span />}
            <div className={m.lg}><span><i className={m.kOk} />Paid</span><span><i className={m.kWarn} />Owes</span><span><i className={m.kBad} />Declined or no-show</span><i className={m.lgRule} aria-hidden="true" /><span><b>In</b>checked in</span><span><b>M</b>member</span><span><b>R</b>resident</span></div>
          </div>
          <div className={m.bd}>
            {rows.map((r, i) => {
              const past = d.today && r.t <= NOW;
              const newHour = i === 0 || hourOf(rows[i - 1].t) !== hourOf(r.t);
              const closed = r.closed ?? 0;
              return (
                <div key={r.t}>
                  {newHour && <div className={m.rwHr}>{hourLabel(hourOf(r.t))}</div>}
                  {i === nowAt && nowAt > 0 && <div className={m.rwNow} aria-hidden="true">Now</div>}
                  {/* A div, not a button: a draggable group inside a button won't drag in every browser. */}
                  <div role="button" tabIndex={0} aria-label={`${fmt(r.t)}${r.t === nextUp ? ', next up' : ''}${r.blocked ? ', blocked' : `, ${booked(r)} of ${CAP} booked${r.closed ? `, ${r.closed} closed` : ''}`}. Open`}
                    onClick={() => update(x => ({ ...x, open: r.t, edit: null, moveFor: null, landed: null, toast: '', undo: null }))}
                    onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); update(x => ({ ...x, open: r.t, edit: null, moveFor: null, landed: null, toast: '', undo: null })); } }}
                    onDragOver={e => { if (dragging && drag && canTake(d, r, drag.t, dragging.n)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } }}
                    onDrop={e => { e.preventDefault(); if (drag) moveTo(drag.t, drag.gi, r.t); setDrag(null); }}
                    className={[m.rw, past ? m.rwPast : '', r.t === nextUp ? m.rwNext : '', st.open === r.t ? m.rwSel : '', dragging && drag ? (canTake(d, r, drag.t, dragging.n) ? m.dropOk : r.t === drag.t ? '' : m.dropNo) : ''].join(' ')}>
                    <span className={m.rwT}>{fmt(r.t).replace(/ (AM|PM)$/, '')}</span>
                    <span className={m.rwP}>{r.blocked ? '' : `$${d.rate}`}</span>
                    {r.blocked ? <span className={m.seatBlocked}>Blocked</span> : <>
                      {r.groups.map((g, gi) => (
                        <span key={`${g.name}-${gi}`} style={{ gridColumn: `span ${Math.min(g.n, CAP)}`, ...(g.isNew ? { borderLeftColor: st.acc } : null) }}
                          draggable={!g.done && !past} title={!g.done && !past ? 'Drag to another time' : undefined}
                          onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', g.name); setDrag({ t: r.t, gi }); }}
                          onDragEnd={() => setDrag(null)}
                          className={[m.seat, toneOf(g) === 'ok' ? m.seatPaid : '', g.isNew ? m.seatNew : '', !g.done && !past ? m.grab : '', st.landed === `${g.name} at ${r.t}` ? m.landed : ''].join(' ')}>
                          <span>{g.name}</span>{g.n > 1 && <small>+{g.n - 1}</small>}{g.done && <b>In</b>}
                        </span>
                      ))}
                      {Array.from({ length: Math.max(0, CAP - booked(r) - closed) }, (_, k) => <span key={k} className={m.seatOpen} />)}
                      {Array.from({ length: closed }, (_, k) => <span key={`c${k}`} className={m.seatClosed}>Closed</span>)}
                    </>}
                  </div>
                </div>
              );
            })}
            {!rows.length && <p className={m.none}>No golfer matches “{st.find}”.</p>}
          </div>
        </div>
      </div>

      {panel && (() => {
        const free = CAP - booked(panel);
        const closed = panel.closed ?? 0;
        const open = free - closed;
        return (
        <div className={m.pnl} role="dialog" aria-label={`${fmt(panel.t)} tee time`}>
          <div className={m.pnlHd}>
            <div>
              <b>{fmt(panel.t)}{panel.t === nextUp && <em>Next up</em>}</b>
              <span>{d.short}</span>
              <span className={m.pnlFacts}>{panel.blocked ? <i>Blocked</i> : <span>{booked(panel)} of {CAP} players · {open > 0 ? `${open} open` : closed > 0 ? `${closed} closed` : <span className={m.full}>Full</span>}</span>}<span className={m.dim}>18 holes · {money(d.rate)} a player</span></span>
            </div>
            <button type="button" aria-label="Close" onClick={() => update(x => ({ ...x, open: null, edit: null, toast: '' }))}>×</button>
          </div>
          {!panel.groups.length && <p className={`${m.dim} ${m.none}`}>{panel.blocked ? 'This time is blocked — golfers can’t book it.' : 'Nobody is booked yet.'}</p>}
          {panel.groups.map((g, gi) => {
            const key = `${panel.t}-${gi}`;
            return (
            <div key={`${g.name}-${gi}`} className={m.pnlG}>
              <div className={m.pnlWho}><span><b>{g.name}</b><span className={m.dim}> · {g.n} player{g.n === 1 ? '' : 's'}{g.done && g.src !== 'online' ? ` · ${g.src === 'phone' ? 'Phone' : 'Walk-in'}` : ''}</span></span><b>{money(cardAmount(d, g))}</b></div>
              {g.done
                ? <span className={m.pnlSt}><i className={m.dOk} />{statusOf(g)}</span>
                : <span className={m.pnlHow}>{bookedHow(g)}</span>}
              {!g.done && <button type="button" className={m.ciWide} onClick={() => {
                setRow(panel.t, r => ({ ...r, groups: r.groups.map((x, i) => i === gi ? { ...x, done: true, isNew: false } : x) }));
                toast(`${g.name} is checked in · ${money(cardAmount(d, { ...g, done: true }))} paid.`);
              }}>Check in</button>}
              {/* The real menu also resizes and no-shows a group; the demo moves and cancels. */}
              {!g.done && <button type="button" className={m.editLink} aria-expanded={st.edit === key} onClick={() => update(x => ({ ...x, edit: x.edit === key ? null : key, moveFor: null }))}>Edit group</button>}
              {!g.done && st.edit === key && (
                <div className={m.editMenu}>
                  <button type="button" className={m.menuItem} aria-expanded={st.moveFor === key} onClick={() => update(x => ({ ...x, moveFor: x.moveFor === key ? null : key }))}><span>Move</span><span aria-hidden="true">›</span></button>
                  {st.moveFor === key && (() => {
                    const targets = d.rows.filter(r => canTake(d, r, panel.t, g.n));
                    return (
                      <div className={m.moveList} role="group" aria-label={`Move ${g.name} to`}>
                        {targets.map(r => (
                          <button key={r.t} type="button" onClick={() => moveTo(panel.t, gi, r.t)}>
                            <span>{fmt(r.t)}</span><small>{r.groups.length ? `${openSeats(r)} open` : 'Open'}</small>
                          </button>
                        ))}
                        {!targets.length && <p className={m.dim}>No time has room for {g.n} player{g.n === 1 ? '' : 's'} on {d.short}.</p>}
                      </div>
                    );
                  })()}
                  <button type="button" className={`${m.menuItem} ${m.bad}`} onClick={() => update(x => ({ ...x, confirm: { t: panel.t, gi } }))}><span>Cancel booking</span><span aria-hidden="true">›</span></button>
                </div>
              )}
            </div>
            );
          })}
          <div className={m.pnlSlot}>
            {!panel.blocked && open > 0 && <button type="button" className={m.ci} onClick={() => {
              setRow(panel.t, r => ({ ...r, groups: [...r.groups, { name: 'Dana Price', n: 1, src: 'walk_in' as Src }] }));
              toast('Dana Price added.');
            }}>Add players</button>}
            {!panel.blocked && (open > 0 || closed > 0) && (
              <div className={m.seats}>
                <span>Open seats{closed > 0 && <span className={m.dim}> · {closed} closed</span>}</span>
                <span role="group" aria-label="Open seats on this time">
                  <button type="button" aria-label="Close a seat" disabled={open <= 0} onClick={() => setRow(panel.t, r => ({ ...r, closed: closed + 1 }))}>−</button>
                  <span aria-live="polite"><b>{open}</b> of {free}</span>
                  <button type="button" aria-label="Reopen a seat" disabled={closed <= 0} onClick={() => setRow(panel.t, r => ({ ...r, closed: closed - 1 }))}>+</button>
                </span>
              </div>
            )}
            {panel.blocked && <button type="button" className={m.reopen} onClick={() => setRow(panel.t, r => ({ ...r, blocked: false }))}>Closed · reopen this time</button>}
          </div>
        </div>
        );
      })()}

      {st.confirm && <CancelDialog d={d} c={st.confirm} onKeep={() => update(x => ({ ...x, confirm: null }))} onCancel={cancelGroup} />}

      {/* A live region stays mounted; its glass box shows only while there is a toast (UI kit v4: glass toast, Undo). */}
      <div className={m.toasts}>
        <div className={m.toast} data-empty={st.toast ? undefined : ''} role="status">
          {st.toast && <><span>{st.toast}</span>{st.undo && <button type="button" onClick={() => { const back = st.undo; update(x => ({ ...x, days: back ?? x.days, toast: 'Undone.', undo: null, landed: null, open: null, edit: null, moveFor: null })); }}>Undo</button>}</>}
        </div>
      </div>
    </div>
  );
}

/* ── the golfer's booking page (CourseBookingClient → /book), Light look ──── */
/** November 2026 starts on a Sunday; the booking window opens the demo's three days. */
const NOV_DAYS = Array.from({ length: 30 }, (_, i) => i + 1);
function GolferPhone() {
  const st = useDemo();
  const d = st.days[st.day];
  const [filters, setFilters] = useState(false);
  const free = (r: Row) => CAP - booked(r) - (r.closed ?? 0);
  const open = d.rows.filter(r => !r.blocked && free(r) >= st.n && !(d.today && r.t < NOW));
  const sel = open.find(r => r.t === st.sel) ?? null;
  // A time that was just booked is no longer open, so the done step keeps its own time.
  const view = st.step === 'confirm' && !sel ? 'pick' : st.step;
  const total = roundTotal(d, st.n);
  const acc = ACCENTS.find(a => a.c === st.acc) ?? ACCENTS[0];
  const pickDay = (i: number) => update(y => ({ ...y, day: i, sel: null, step: 'pick', toast: '', open: null, edit: null }));
  const confirm = () => update(x => {
    if (!x.sel) return x;
    return {
      ...x, step: 'done', find: '',
      days: x.days.map((dd, di) => di !== x.day ? dd : { ...dd, rows: dd.rows.map(r => r.t !== x.sel ? r : { ...r, groups: [...r.groups, { name: GOLFER.name, n: x.n, src: 'online' as Src, isNew: true }] }) }),
      toast: `${GOLFER.name} booked ${fmt(x.sel)}.`, undo: null, landed: null,
    };
  });
  const groupOf = (t: string) => hourOf(t) < 11 ? 'Morning' : hourOf(t) < 14 ? 'Mid day' : 'Afternoon';
  const groups = open.reduce<{ label: string; items: Row[] }[]>((a, r) => {
    const l = groupOf(r.t);
    const g = a.find(x => x.label === l) ?? a[a.push({ label: l, items: [] }) - 1];
    g.items.push(r);
    return a;
  }, []);

  return (
    <div className={s.phone}>
    <div className={m.ph} style={{ '--g-acc': acc.c, '--g-soft-acc': acc.soft } as React.CSSProperties}>
      <div className={m.phTop}><h3>Wrenfield Golf Club</h3></div>

      {view === 'pick' && (
        <div className={m.phBody}>
          <div className={m.tabs} aria-hidden="true"><span className={m.on}>Tee times</span><span>Course information</span></div>
          <span className={m.lab}>Date</span>
          <div className={m.cal} role="group" aria-label="November 2026">
            <div className={m.calh}><i aria-hidden="true">‹</i><span>November 2026</span><i aria-hidden="true">›</i></div>
            <div className={m.calg}>
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((w, i) => <span key={i} aria-hidden="true">{w}</span>)}
              {NOV_DAYS.map(n => {
                const di = st.days.findIndex(x => x.num === String(n));
                return di < 0
                  ? <button key={n} type="button" aria-disabled="true" tabIndex={-1}>{n}</button>
                  : <button key={n} type="button" aria-pressed={di === st.day} aria-label={st.days[di].long} onClick={() => pickDay(di)}>{n}</button>;
              })}
            </div>
            <p className={m.calnote}><b>How far ahead you can book</b><span>Everyone: 7 days</span></p>
          </div>
          <div className={m.mbar}>
            <span><b>{d.wd} {d.num}</b> · {st.n} {st.n === 1 ? 'player' : 'players'}</span>
            <button type="button" className={m.chipFill} aria-expanded={filters} onClick={() => setFilters(true)}>Filters</button>
          </div>
          <p className={m.count} aria-live="polite">{open.length} {open.length === 1 ? 'time' : 'times'} on {d.long} · prices are per player</p>
          {!open.length && <div className={m.noSlots}>Nothing fits {st.n} on {d.short}.</div>}
          {groups.map(gr => (
            <section key={gr.label} aria-label={gr.label}>
              <h4 className={m.gh}>{gr.label}<small>{gr.items.length} {gr.items.length === 1 ? 'time' : 'times'}</small></h4>
              <div className={m.cards}>
                {gr.items.map(r => (
                  <button key={r.t} type="button" className={m.tc} aria-label={`${fmt(r.t)}, 18 holes, ${free(r)} spots open, $${d.rate} per player`}
                    onClick={() => update(x => ({ ...x, step: 'confirm', sel: r.t }))}>
                    <span className={m.t}>{fmt(r.t)}</span>
                    <span className={m.c}>18 holes · {free(r)} open</span>
                    <span className={m.b}><span>18 holes</span><b>${d.rate}</b></span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {view === 'confirm' && sel && (
        <div className={m.phBody}>
          <button type="button" className={m.back} onClick={() => update(x => ({ ...x, step: 'pick', sel: null }))}>‹ Back to tee times</button>
          <h3 className={m.h1}>Book your tee time</h3>
          <div className={m.sum}><b>{fmt(sel.t)} · {d.long}</b><p>18 holes · {st.n} {st.n > 1 ? 'players' : 'player'}</p></div>
          <h4 className={m.h2}>Your details</h4>
          <div className={m.fld}><small>Name</small><span>{GOLFER.name}</span></div>
          <div className={m.fld}><small>Email</small><span>{GOLFER.email}</span></div>
          <div className={m.items} aria-label="Price">
            <div><span>Green fees · {st.n} {st.n > 1 ? 'players' : 'player'}</span><span>{money(st.n * d.rate)}</span></div>
            <div><span>Fees</span><span>{money(st.n * ACCESS_FEE_PER_PLAYER)}</span></div>
            <div className={m.tot}><span>Total</span><span>{money(total)}</span></div>
            <div><span>Pay at the course</span><span>{money(total)}</span></div>
            <small>Your green fee goes to the course; the {money(ACCESS_FEE_PER_PLAYER)} per player is GreenReserve&apos;s.</small>
          </div>
          <button type="button" className={m.btn} onClick={confirm}>Book</button>
        </div>
      )}

      {view === 'done' && (
        <div className={m.phBody}>
          <h3 className={m.okH}>You&apos;re all set</h3>
          <p>Your spot is reserved — no card required. Pay at the course or use the check-in link in your confirmation email.</p>
          {st.sel && <div className={m.sum}><b>{fmt(st.sel)} · {d.long}</b><p>18 holes · {st.n} {st.n > 1 ? 'players' : 'player'} · pay {money(total)} at check-in</p></div>}
          <button type="button" className={m.again} onClick={() => update(x => ({ ...x, step: 'pick', sel: null }))}>Back to Wrenfield Golf Club</button>
        </div>
      )}

      {filters && (
        <div className={m.sheetBack} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setFilters(false); } }}>
          <div className={m.sheet} role="dialog" aria-modal="true" aria-label="Filters">
            <h3>Filters</h3>
            <span className={m.lab} id="demo-pl">Players</span>
            <div className={m.stepper} role="group" aria-labelledby="demo-pl">
              <button type="button" aria-label="One fewer player" disabled={st.n <= 1} onClick={() => update(x => ({ ...x, n: x.n - 1, sel: null }))}>−</button>
              <output>{st.n} {st.n === 1 ? 'player' : 'players'}</output>
              <button type="button" aria-label="One more player" disabled={st.n >= CAP} onClick={() => update(x => ({ ...x, n: x.n + 1, sel: null }))}>+</button>
            </div>
            <button type="button" className={m.btn} autoFocus onClick={() => setFilters(false)}>Show {open.length} {open.length === 1 ? 'time' : 'times'}</button>
          </div>
        </div>
      )}
    </div>
    </div>
  );
}

/* ── the homepage's "See how it works": laptop + phone, one store ─────────── */
export function LaptopDemo() {
  const st = useDemo();
  return (
    <>
      <div className={m.demoBar}>
        <span className={m.tag}>Demo: nothing here is real</span>
        <span className={m.hint}>Drag a group to another time, or open a time and choose Edit group, then Move. Book on the phone. Cancel from Edit group.</span>
        <button type="button" className={m.reset} onClick={resetDemo}>Reset demo</button>
      </div>
      <div className={s.lbls} aria-hidden="true"><span>What your staff see</span><span>What golfers see</span></div>
      <div className={s.stage}>
        <div className={s.laptop} role="region" aria-label="What your staff see">
          <div className={s.laptopScreen}><TeeSheet /></div>
          <div className={s.laptopBase} aria-hidden="true" />
        </div>
        <div className={s.phoneSide} role="region" aria-label="What golfers see">
          <GolferPhone />
          <div className={s.sws}>
            <span>Booking page color</span>
            {ACCENTS.map(a => (
              <button key={a.c} type="button" aria-label={a.label} aria-pressed={st.acc === a.c} className={st.acc === a.c ? s.on : ''}
                style={{ background: a.c }} onClick={() => update(x => ({ ...x, acc: a.c }))} />
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
