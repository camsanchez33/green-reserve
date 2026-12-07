'use client';
// SETUP-COUNTERS-FORMS (Cam 2026-12-07): what the pages of setup steps 4-6 share: the card with its Garamond heading,
// a row, and the two state words. See ./CounterPages.
import { type MutableRefObject, type ReactNode } from 'react';
import { Card } from '@/components/ui/Card';
import { StateWord } from './OtherPages';

/** Sends one setup action; the frame takes the new view. Returns the refusal to show, or null. */
export type SetupAct = (body: Record<string, unknown>) => Promise<string | null>;

/** What the frame's Continue runs first on this page, when something typed is not saved yet (else null). */
export type SaveRef = MutableRefObject<(() => Promise<string | null>) | null>;

export const ROW = 'grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-1.5 sm:gap-4 items-center px-4 py-3 border-t border-line text-[13.5px]';
export const NOTE = 'text-[13px] leading-snug text-ink-soft';
export const LABEL = 'block text-[13.5px] font-medium text-ink';
export const GHOST = 'inline-flex items-center justify-center min-h-[44px] px-3.5 rounded-[10px] border border-line-strong text-[13px] font-semibold text-ink hover:bg-[var(--op-field)] disabled:opacity-50';

/** A card: a Garamond heading, its state on the right, then rows. */
export function Sheet({ title, status, note, children }: { title: string; status?: ReactNode; note?: ReactNode; children: ReactNode }) {
  return (
    <Card className="max-w-[720px] pb-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 pt-4 pb-3">
        <h2 className="font-serif text-[21px] font-semibold leading-tight text-ink">{title}</h2>{status}
      </div>
      {note && <p className={NOTE + ' px-4 pb-3 -mt-1'}>{note}</p>}
      {children}
    </Card>
  );
}
export const Answered = () => <StateWord tone="ok">Answered</StateWord>;
export const NotAnswered = () => <StateWord tone="neutral">Not answered</StateWord>;

