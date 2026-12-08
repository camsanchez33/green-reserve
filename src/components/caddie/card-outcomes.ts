// CADDIE confirm-once (Cam 2026-12-08: "i already confirmed and now it is asking again"). A confirm card's outcome
// belongs to the conversation, not to the card component: closing and reopening the panel remounts every ConfirmCard,
// and a card that forgot it was confirmed offered Confirm again (a second add_booking or pay link). The widget keeps
// each card's outcome here, keyed by the card's event id, and mirrors the final ones (done / dismissed) to
// sessionStorage keyed by conversation + card id, so a remount in the same tab still shows "Done — saved.".
// "+" (a new conversation) clears them. Pure, no React, so scripts/caddie-test.ts can drive it.
//
// The agent never sees a click on a card, so the NEXT message the person sends carries a short note it can read
// ('[Confirmed card: "<title>"]' / '[Not applied card: "<title>"]', the title treated as data), built only from the card's own title. Informational only: the
// page's route re-checks permissions on every apply. The person's bubble shows what they typed, never the note.

export type CardOutcome = { kind: 'applying' } | { kind: 'done' } | { kind: 'dismissed' } | { kind: 'error'; message: string };
export type FinalOutcome = 'done' | 'dismissed';

/** Room kept for the notes inside lib/caddie MAX_MESSAGE_CHARS (1500): the person may type MAX_CHARS - NOTE_ROOM. */
export const NOTE_ROOM = 200;
/** A card title inside a note is at most this long. */
export const NOTE_TITLE_MAX = 70;
const STORE_PREFIX = 'caddie:card:';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key'> & { readonly length: number };

/** The note for one final outcome. A card title can hold golfer-typed text (a golfer's name), so it is treated as
 *  data exactly as lib/assistant/brief courseText does: one line, no control characters, no angle brackets or
 *  square brackets or quotes, capped, and quoted, so it can't read as the person's own instruction (review 2026-12-08). */
export function noteFor(outcome: FinalOutcome, title: string): string {
  let t = String(title ?? '').replace(/[\u0000-\u001f\u007f[\]"]/g, ' ').replace(/</g, '‹').replace(/>/g, '›').replace(/\s+/g, ' ').trim();
  if (t.length > NOTE_TITLE_MAX) t = t.slice(0, NOTE_TITLE_MAX - 1).trimEnd() + '…';
  if (!t) t = 'a drafted change';
  return `[${outcome === 'done' ? 'Confirmed' : 'Not applied'} card: "${t}"]`;
}

/** The notes that fit in NOTE_ROOM (oldest first; the rest wait for the message after). */
export function takeNotes(notes: string[]): string[] {
  const out: string[] = [];
  let len = 0;
  for (const n of notes) {
    const add = n.length + (out.length ? 1 : 0);
    if (len + add > NOTE_ROOM - 2) break; // two newlines separate the notes from the question
    out.push(n); len += add;
  }
  return out;
}

/** What goes to the agent: the notes on their own line, a blank line, then the person's words. */
export function withNotes(notes: string[], question: string): string {
  return notes.length ? `${notes.join(' ')}\n\n${question}` : question;
}

const storeKey = (sid: string, cardId: string) => `${STORE_PREFIX}${sid}:${cardId}`;
function safe<T>(f: () => T, fallback: T): T { try { return f(); } catch { return fallback; } }

/** Every card outcome in this conversation, plus the notes not yet sent. One instance per widget. */
export class CardOutcomes {
  private map = new Map<string, CardOutcome>();
  private pending: string[] = [];
  constructor(private store: () => Store | null) {}

  /** The card's outcome: this widget's memory first, then the tab's storage for a final one. */
  get(cardId: string, sid: string | null): CardOutcome | undefined {
    const m = this.map.get(cardId);
    if (m) return m;
    if (!sid) return undefined;
    const v = safe(() => this.store()?.getItem(storeKey(sid, cardId)) ?? null, null);
    return v === 'done' || v === 'dismissed' ? { kind: v } : undefined;
  }

  /** Records an outcome. Returns true when the card has just reached done or dismissed for the first time (a note is queued). */
  set(cardId: string, sid: string | null, title: string, o: CardOutcome): boolean {
    const before = this.get(cardId, sid);
    if (before && (before.kind === 'done' || before.kind === 'dismissed')) return false; // final stays final
    this.map.set(cardId, o);
    if (o.kind !== 'done' && o.kind !== 'dismissed') return false;
    if (sid) safe(() => this.store()?.setItem(storeKey(sid, cardId), o.kind), undefined);
    this.pending.push(noteFor(o.kind, title));
    return true;
  }

  /** The notes to put on the next message (they stay queued until `sent`). */
  notes(): string[] { return takeNotes(this.pending); }
  /** The message carrying these notes was accepted: drop them so each is sent once. */
  sent(notes: string[]): void { this.pending = this.pending.slice(notes.length); }
  /** The conversation ended at Anthropic: its notes mean nothing to the next one. */
  dropNotes(): void { this.pending = []; }

  /** "+": forget every outcome and note, and this conversation's stored outcomes. */
  clear(sid: string | null): void {
    this.map.clear();
    this.pending = [];
    if (!sid) return;
    safe(() => {
      const s = this.store(); if (!s) return;
      const keys: string[] = [];
      for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k && k.startsWith(`${STORE_PREFIX}${sid}:`)) keys.push(k); }
      for (const k of keys) s.removeItem(k);
    }, undefined);
  }
}
