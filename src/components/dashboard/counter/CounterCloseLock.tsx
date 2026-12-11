'use client';
// COUNTER-MODE part 4a (the counter mockup's Close for the day): once today's register is closed out at a counter
// tablet, "Lock this counter" ends the session and the PIN pad says "Closed for today". A card-only counter has
// nothing to count, so its Close out tab is just this, with the reason. Part 4b (4a review): the reason says which it
// is: the counter takes card only, or the whole course doesn't take cash (register-open's cashOff).
import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/Card';
import { lockCounter } from '@/components/OperatorSidebar';
import { dfetch } from '@/lib/dashboard-fetch';

const BTN = 'w-full min-h-[48px] bg-pine hover:bg-pine-hover text-white font-bold rounded-[10px] text-[15px]';

export function CounterCloseLock({ cardOnly = false }: { cardOnly?: boolean }) {
  const [cashOff, setCashOff] = useState<boolean | null>(null);
  useEffect(() => {
    if (!cardOnly) return;
    let live = true;
    dfetch<{ cashOff?: boolean }>('/api/operator/register-open').then(r => { if (live && r.ok) setCashOff(r.data.cashOff === true); });
    return () => { live = false; };
  }, [cardOnly]);
  if (!cardOnly) return <button type="button" onClick={() => lockCounter('closed')} className={'mt-3 ' + BTN}>Lock this counter</button>;
  return (
    <Card className="mt-5 p-5 max-w-md flex flex-col gap-3">
      <h2 className="text-[15px] font-semibold text-ink">Close out the day</h2>
      {cashOff !== null && <p className="text-[13.5px] text-ink-soft">{cashOff ? 'This course takes card only, so there is nothing to count.' /* CASH-OFF-WORDS: no cash wording when the course doesn't take it */ : 'This counter takes card only, so there is nothing to count.'}</p>}
      <button type="button" onClick={() => lockCounter('closed')} className={BTN}>Close for the day</button>
    </Card>
  );
}
