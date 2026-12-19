'use client';
// #802: while the device setup flow shows a counter's PIN once (components/dashboard/setup/DeviceSetupFlow), nothing
// else may take this browser to the PIN pad: on a browser that was already a paired tablet, the idle lock and its
// 30-second check (TabletIdle) would otherwise yank the PIN off the screen before anyone wrote it down. Only the flow's
// own "Open the PIN pad" leaves then. A module flag: set as the pair request goes (its answer signs the owner out, so a
// check landing in between would already see a dead login), let go only if pairing is refused, else held for the rest
// of this page's life.
let held = false;
export function holdPad(on = true): void { held = on; }
export const padHeld = (): boolean => held;
