// CHECKOUT-1/2 (Cam 2026-11-06, the tee sheet's group card: "clean, more POS like" — after Square's Charge screen;
// "it shouldn't have a pay separately button when they can adjust how many people are paying"): one "Paying now"
// stepper — who isn't paying now stays booked as their own group, paid next (Cam 2026-11-06: no choice for them, "no need
// for this"); a receipt and the total; ONE
// Charge button that opens the payment screen — the amount, a Cash row with one-tap amounts (exact, the next $20 /
// $50 / $100, Custom) and one row per other way to pay. Every way keeps exactly its old permission and condition,
// and charges exactly cardDue / cashDue, the figures the server charges.
// Run: npx tsx scripts/checkout-card-test.ts
import { readFileSync } from 'fs';

let failed = 0;
const ok = (l: string, c: boolean) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failed++; };
const page = readFileSync('src/app/dashboard/page.tsx', 'utf8');
const gticket = readFileSync('src/components/dashboard/GroupTicket.tsx', 'utf8');
const route = readFileSync('src/app/api/operator/bookings/route.ts', 'utf8');
const sales = readFileSync('src/lib/shop-sales.ts', 'utf8');
// CHECKOUT-FS (Cam 2026-12-01): the steps fill the screen; the frame, the tender names and the receipt tiles live here.
const fs = readFileSync('src/components/dashboard/CheckoutScreen.tsx', 'utf8');

ok('CHECKIN-1: check-in goes in order — who\'s here, add to order, payment (Cam 2026-11-08; full screen CHECKOUT-FS 2026-12-01)', fs.includes("export const CHECKOUT_STEPS = ['Who’s here', 'Add-ons', 'Pay'] as const;") && page.includes('<CheckoutStage title="How many are here?"') && page.includes('Anything to add?') && !page.includes('>Pay separately</button>'));
ok('CHECKOUT-FS: the steps are a full-screen layer inside the dashboard look (both looks\' tokens), Exit and Esc wait while a payment is in flight', fs.includes("setHost(document.querySelector('.op-look') ?? document.body)") && fs.includes('className="h-full fixed inset-0 z-[45] flex flex-col bg-page')
  && fs.includes("if (e.key !== 'Escape' || live.current.busy || live.current.blocked) return;") && fs.includes('disabled={busy} className={QUIET_BTN')
  && page.includes("const payBusy = checkingInId === b.id || rowBusy === b.id || readerBusy || accountBusy || (onReader?.bookingId === b.id && onReader.state === 'waiting');")
  && page.includes('step={step} busy={payBusy} blocked={!!cardModalBooking || !!textAsk} onExit={() => setFlow(null)}>')
  && page.includes("if (e.key === 'Escape' && !document.querySelector('[data-checkout-screen]')) setPanelId(null);"));
ok('short of the group: the rest stay booked (a group that can\'t split is told they won\'t be charged)', !page.includes('Pays on their own now') && page.includes("const restNote = restSplit ? `The other ${rest} ${rest === 1 ? 'stays' : 'stay'} booked.` : `The other ${rest} won’t be charged.`;") && (page.match(/\{rest > 0 && (!accountTender && )?<p className=\{'text-\[1[34](\.5)?px\] ' \+ \(restSplit \? 'text-ink-muted' : 'text-warn'\)\}>\{restNote\}<\/p>\}/g) ?? []).length === 2);
ok('one Check in button: who\'s here first for a group (declined too), then payment; paid ahead checks in whole (review 2026-11-08)', page.includes("const start = () => prepaid ? checkInBooking(b, cardDue) : go(b.players > 1 ? 1 : b.checkInFailReason ? 3 : 2);") && page.includes("onClick={() => go(b.checkInFailReason ? 3 : 2)}") && page.includes("const inFlow = flow?.id === b.id && b.status === 'confirmed' && unpaid && !prepaid;"));
ok('On account: the order panel counts the whole group and the split note is hidden', page.includes("const orderPlayers = accountTender ? b.players : herePlayers;") && page.includes("`Order · ${orderPlayers} player${orderPlayers === 1 ? '' : 's'}`") && (page.match(/\{orderLabel\}/g) ?? []).length === 2 && page.includes("{rest > 0 && !accountTender && <p className={'text-[13.5px] '"));
ok('On account: the ticket still lists the whole group\'s round lines (riders, range balls) with no figures; both panels pass noFigures', (page.match(/<GroupTicket booking=\{b\} here=\{orderPlayers\} withFee=\{false\} noFigures=\{accountTender\} \/>/g) ?? []).length === 2 && gticket.includes("noFigures = false") && gticket.includes("{!noFigures && <span") && gticket.includes("l.label !== 'Discount' && l.label !== 'Adjustment'"));
ok('On account: the step-2 Total row is hidden, and the step-3 divider follows the ticket being shown', page.includes("{seesDue && !accountTender && (\n                            <div className=\"flex items-baseline justify-between border-t border-line px-4 py-3\">") && page.includes("<div className={seesDue ? 'border-t border-line' : ''}>"));
ok('Both receipts clear the receipt line first (no "emailed to a and emailed to a and texted to b")', page.includes("receiptBoth.current = k === 'both'; if (k === 'both') setReceiptDone('');"));
ok('the round is shown without the booking fee; card rows say the card total with it', page.includes('<GroupTicket booking={b} here={orderPlayers} withFee={false} noFigures={accountTender} />') && page.includes('{usd(cardDue)} with booking fee</p>'));
ok('one price on the payment step: the round (cash) total, or the card total once a card way is picked', page.includes("const cardTender = tender === 'saved' || tender === 'typed' || tender === 'reader';") && page.includes('const dueNow = cardTender ? cardDue : cashDue;') && page.includes('{usd(dueNow)}</b>}'));
ok('type a card for every unpaid group (Cam 2026-11-06), counter bookings too', page.includes("const cardOk = b.status !== 'completed' && b.status !== 'cancelled' && access.can('sheet.checkin');") && page.includes("{cardOk && <TenderTile k={b.checkInFailReason ? 'typedAgain' : 'typed'}") && fs.includes("typedAgain: ['Type a new card', 'Number by hand'],"));
ok('the ways keep their old permissions', page.includes("const cardOk = b.status !== 'completed' && b.status !== 'cancelled' && access.can('sheet.checkin');")
  && page.includes("const cashOk = access.takesCash && (canCash || (b.status === 'confirmed' && b.paymentStatus === 'manual' && access.can('sheet.counter_payment')));") // CASH-OFF-WORDS: and only when the course takes cash
  && page.includes('{canReader && <TenderTile k="reader"') && page.includes('{canTextLink && <TenderTile k="text"') && page.includes('{canEmailLink && <TenderTile k="email"') && page.includes('{canAccount && <TenderTile k="account"')
  // …and the pay button re-checks the same condition before it calls the old handler.
  && page.includes(") : tender === 'saved' && cardOk && !noCard && !b.checkInFailReason ? (") && page.includes(") : tender === 'typed' && cardOk ? (") && page.includes(") : tender === 'reader' && canReader ? (")
  && page.includes(") : tender === 'text' && canTextLink ? (") && page.includes(") : tender === 'email' && canEmailLink ? (") && page.includes(") : tender === 'cash' && cashOk ? ("));
ok('the payment screen: the amount, then a tile per way to pay, then one pay button', page.includes('How are they paying?') && fs.includes("saved: ['Card on file',") && fs.includes("text: ['Text a pay link',") && fs.includes("email: ['Email a pay link',")
  && page.includes('onClick={() => checkInBooking(b, cardDue)}') && page.includes("onClick={() => openCardModal(b, b.checkInFailReason ?? '')}") && page.includes("onClick={() => sendPayLink(b, 'sms')}") && page.includes('onClick={() => sendPayLink(b)}'));
ok('cash: Exact or the next $20 / $50 / $100 in one tap, or the keypad; one Take cash button (CHECKOUT-FS)', page.includes('[2000, 5000, 10000].map(u => Math.ceil((cashDue + 1) / u) * u)') && page.includes("onClick={() => setCashGiven(g => ({ ...g, [b.id]: '' }))} className={QUIET_BTN + ' flex-1'}>Exact</button>")
  && page.includes('{quick.map(c => <button key={c} type="button" onClick={() => setCashGiven(g => ({ ...g, [b.id]: (c / 100).toFixed(2) }))}') && page.includes('<CashKeypad dollars={cashGiven[b.id] ?? \'\'}') && page.includes('onClick={() => takeCash(givenCents > 0 ? givenCents : undefined)}'));
ok('the cash handed over goes to the register sale; the server checks it covers the total', page.includes('{ tenderedCents: tendered && tendered > cashDue ? tendered : undefined }') && page.includes('...(cash?.tenderedCents ? { cashTenderedCents: cash.tenderedCents } : {})')
  && route.includes('cashTenderedCents, soldBy: session.actorLabel, actor: staff,') && sales.includes('has to cover the'));
ok('custom cash: short or garbled cannot be taken (nothing typed = exact)', page.includes('disabled={rowBusy === b.id || garbled || cashShort}') && page.includes('const cashShort = givenCents > 0 && givenCents < cashDue;') && page.includes('const garbled = !Number.isFinite(givenRaw);'));
ok('cash shows its own price once — the round total — never a second figure', fs.includes("cash: ['Cash', 'Counts the change'],") && page.includes('{seesDue && cardDue !== cashDue && !cardTender && !accountTender && <p') && !page.includes(', no booking fee</span>'));
ok("the change toast uses the sale's own total and tender", page.includes('r.data.cashTenderedCents - r.data.totalCents'));
ok("no browser pop-up from the card's cash", page.includes('if (!cash && !confirm(`Take $'));
// Cam 2026-11-08 ("the card reader should be able to charge only a select amount"): the reader charges who's here.
const rr = readFileSync('src/lib/reader-rounds.ts', 'utf8');
const rrRoute = readFileSync('src/app/api/operator/reader-rounds/route.ts', 'utf8');
ok('the reader charges only who\'s here: the rest split off first (PARTIAL-1), a group that can\'t split is refused, never charged in full', !page.includes('charges the whole group')
  && page.includes('onClick={() => roundToReader(b, readerChoice, herePlayers)}') && page.includes("const readerChoice = readers.some(x => x.id === readerPick) ? readerPick : (readers.find(x => x.id === lastReader()) ?? (readers.length === 1 ? readers[0] : undefined))?.id ?? '';") && page.includes('disabled={readerBusy || !readerChoice} onClick={() => roundToReader(b, readerChoice, herePlayers)}') && page.includes('...(here && here < b.players ? { here } : {})')
  && rrRoute.includes('const r = await startRoundOnReader(g.session.courseId, bookingId, readerId, g.actor, { here });')
  && rr.includes('const sp = await splitOffLateArrivals(courseId, bookingId, size.players - opts.here, actor);') && rr.includes('The reader can only charge the whole group of'));
ok('Move / number of players / residents / cancel sit under one Edit group menu (Cam 2026-11-08)', page.includes('>Edit group</button>') && page.includes('<span>Move to another time</span>') && page.includes('{canResidents && (') && page.includes("const canCancel = b.status === 'confirmed' && !teedOff && mayDoOnSheet(access, 'booking.cancel');"));
ok('no-show stays in sight; no "Running late" (Cam 2026-11-08: it recorded nothing)', page.includes("{noShowReady && mayDoOnSheet(access, 'booking.no_show') && (") && !page.includes('Running late'));
ok("the time's header names the round once", page.includes('{roundName(panelSlot)} · ${panelSlot.greenFee.toFixed(2)} a player'));
ok('an unpaid group says how it booked and whether a card is saved (Cam 2026-11-08), not a status sentence', page.includes("const bookedHow = `${b.source === 'phone' ? 'Phone booking' : b.source === 'walk_in' ? 'Walk-in' : 'Booked online'} · ${b.hasCard ? 'card saved' : 'no card saved'}`;") && page.includes('                {bookedHow}') && !page.includes('{bStatus.sublabel}'));
ok('no reader: owners get the link, staff are told', page.includes('{readerWhyNot === \'none\' && !access.isStaff && <Link href="/dashboard/settings?section=Pro+shop" className={tileCls(false)}><TenderText k="readerConnect" /></Link>}') && fs.includes("readerNone: ['Card reader', 'No card reader connected'],"));

ok('no split happens in the browser before a charge (nothing to half-finish)', !page.includes('async function splitOff('));
ok('review: the steps only for a group that still has something to do, and close with the card', page.includes("const inFlow = flow?.id === b.id && b.status === 'confirmed' && unpaid && !prepaid;") && page.includes('useEffect(() => { setFlow(null); setMoreFor(null); }, [panelId]);'));
// The time card's group row, up to where the full-screen checkout starts: no ruled box in there (FLOW-2).
const cardRow = page.slice(page.indexOf('const groupRow = (b: Booking, tt: TeeTime) => {'), page.indexOf('{inFlow && !finished && ('));
ok('review: no ruled box inside the card — the steps are their own screen now (CHECKOUT-FS), not a box in the time card', cardRow.length > 1000 && !/rounded-\[10px\][^'"]*\bborder border-line\b|\bborder border-line\b[^'"]*rounded-\[10px\]/.test(cardRow)
  && page.includes('{inFlow && !finished && (\n                <CheckoutScreen') && fs.includes('return createPortal('));
ok('CHECKOUT-FS finish: the receipt choices are RECEIPT-1\'s plus Both (the email send, then the text send), each through sendReceipt', fs.includes("const choices = [['text', 'Text'], ['email', 'Email'], ['both', 'Both'], ['print', 'Print'], ['none', 'No receipt']] as const;")
  && page.includes("if (k === 'text') { if (g?.hasPhone) sendReceipt(id, 'sms'); else setReceiptFor({ via: 'sms', to: '' }); }") && page.includes("else if (k === 'both') { setBothBusy(true); try { await sendReceipt(id, 'email'); await sendReceipt(id, 'sms'); } finally { setBothBusy(false); } }") && page.includes('<ReceiptChoices busy={receiptBusy || bothBusy}')
  && page.includes("else if (k === 'print') sendReceipt(id, 'print');") && page.includes("{flow && justDone && justDone.bookingId === flow.id && (() => {"));


ok('RECEIPT-1: after paying, Print · Text · Email · No receipt on the confirmation (Cam 2026-11-08)', page.includes("onClick={() => sendReceipt(justDone.bookingId, 'print')}") && page.includes('>No receipt</button>') && page.includes("action: 'send_receipt'"));
ok('RECEIPT-1: only a paid round gets a receipt; a text only to a number that agreed (SMS-1)', route.includes("if (action === 'send_receipt') {") && route.includes("send_receipt: 'sheet.checkin'") && route.includes('A receipt is for a round that’s been paid.') && route.includes('if (err instanceof SmsNoConsentError) return NextResponse.json({ error: SMS_NO_CONSENT_STAFF, needsConsent: true }, { status: 409 });'));
ok('RECEIPT-1: Print opens the receipt page, which prints itself', readFileSync('src/app/receipt/[bookingId]/page.tsx', 'utf8').includes("const autoPrint = search.get('print') === '1';"));
ok('the day\'s actions sit in the sheet\'s bar, not floating above it (Cam 2026-11-08)', page.includes('aria-label={WX_LABEL}') && page.includes('>+ Time</button>') && !page.includes("SHEET-3 (Cam 2026-11-06, \"a little cleaner\"): the day's other actions"));
ok('the time card\'s foot: Add players, and the Open seats stepper (SEATS-1)', page.includes('>Add players</button>') && page.includes('aria-label="Open seats on this time"'));

// Review 2026-12-01: On account's charge in flight holds Exit and Esc like every other way to pay.
const acct = readFileSync('src/components/dashboard/ChargeToAccount.tsx', 'utf8');
ok('CHECKOUT-FS: On account lifts its charge_account in flight to the page (payBusy)', acct.includes("setBusy(m.id); setError(''); onBusy?.(true);") && acct.includes(".finally(() => onBusy?.(false));")
  && page.includes('<ChargeToAccount booking={b} startOpen onBusy={setAccountBusy}'));
ok('CHECKOUT-FS: while paying, Enter the card and the Split stepper wait too; one Esc closes one thing', page.includes("disabled={payBusy} onClick={() => openCardModal(b, b.checkInFailReason ?? '')}") && page.includes('label={hereLabel} disabled={payBusy}')
  && page.includes('if (e.defaultPrevented) return;') && fs.includes('e.preventDefault(); live.current.onExit();'));
ok('CHECKOUT-FS: only Both names two sends on one line; a later single send replaces it', page.includes("receiptBoth.current && d.startsWith('Receipt ')") && page.includes("receiptBoth.current = k === 'both';"));
ok('CHECKOUT-FS: On account shows no figure that could differ from the charge — the whole group and where it goes — and finishes "on account"',
  page.includes('{accountTender\n                              ? <span className="text-[15px] text-ink">{accountLine(b.players)}</span>') && page.includes('{seesDue && !accountTender && <b')
  && fs.includes("export const accountLine = (players: number) => `All ${players} player${players === 1 ? '' : 's'} · goes on the member’s account you pick`;") && page.includes("title={FINISH_TITLE[justDone.account ? 'account' : 'paid']}") && fs.includes("account: 'Checked in · on account'"));
console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
