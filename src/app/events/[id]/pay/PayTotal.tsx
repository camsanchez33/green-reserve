'use client';
// #755 review (Cam 2026-12-13): the "You pay" line on the players' pay page's summary card is one player's price.
// When a right code lists several players on one email (EVENT-PAY-CODE, "Yes, cover all"), that line would read as
// the whole amount, so it is left out while the list shows; each player's own pay page shows what that player pays.
// The page stays a server page: this provider wraps it, FindMe says when several players are listed.
import { createContext, useContext, useState, type ReactNode } from 'react';

const Several = createContext<{ several: boolean; setSeveral: (v: boolean) => void }>({ several: false, setSeveral: () => {} });

export function PayTotalProvider({ children }: { children: ReactNode }) {
  const [several, setSeveral] = useState(false);
  return <Several.Provider value={{ several, setSeveral }}>{children}</Several.Provider>;
}

/** FindMe's side: true while a right code's list of several players is showing. */
export const useSetSeveralPlayers = () => useContext(Several).setSeveral;

/** The summary card's "You pay" line, for one player; not shown while several players are listed. */
export function YouPayLine({ label }: { label: string }) {
  const { several } = useContext(Several);
  if (several) return null;
  return <li className="flex justify-between gap-3 py-2"><span className="text-ink font-semibold">You pay</span><span className="text-ink font-semibold tabular-nums">{label}</span></li>;
}
