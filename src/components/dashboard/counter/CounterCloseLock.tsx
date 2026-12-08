'use client';
// COUNTER-MODE part 4a (the counter mockup's Close for the day): once today's register is closed out at a counter
// tablet, "Lock this counter" ends the session and the PIN pad says "Closed for today". A card-only counter has
// nothing to count, so its Close out tab is just this, with the reason.
import { Card } from '@/components/ui/Card';
import { lockCounter } from '@/components/OperatorSidebar';

const BTN = 'w-full min-h-[48px] bg-pine hover:bg-pine-hover text-white font-bold rounded-[10px] text-[15px]';

export function CounterCloseLock({ cardOnly = false }: { cardOnly?: boolean }) {
  if (!cardOnly) return <button type="button" onClick={() => lockCounter('closed')} className={'mt-3 ' + BTN}>Lock this counter</button>;
  return (
    <Card className="mt-5 p-5 max-w-md flex flex-col gap-3">
      <h2 className="text-[15px] font-semibold text-ink">Close out the day</h2>
      <p className="text-[13.5px] text-ink-soft">This counter takes card only, so there is nothing to count.</p>
      <button type="button" onClick={() => lockCounter('closed')} className={BTN}>Close for the day</button>
    </Card>
  );
}
