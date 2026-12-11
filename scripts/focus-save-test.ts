// FOCUS-1 and SAVE-1 (Cam 2026-12-02). Two UI rules, pinned from the source.
//   FOCUS-1 "if everything's loud, then nothing's loud": every surface the user works IN (dialog, drawer, bottom or top
//   sheet, confirm, inline create/edit panel) sits over one shared scrim (src/components/ui/Scrim.tsx) whose colour is
//   a token per look; passive toasts, tooltips and pick-and-close menus are not dimmed.
//   SAVE-1 "a little check mark should pop up in the button that they click": saves confirm in the pressed button
//   (src/components/ui/SaveButton.tsx): saving spinner at the same width, a check that pops with a small bounce, one
//   shake on an error; reduced motion keeps the check and drops the movement. Money actions are not wired.
// Pure. Run: npx tsx scripts/focus-save-test.ts
import { readFileSync } from 'fs';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');
const count = (s: string, needle: string) => s.split(needle).length - 1;

// ── Tokens: one scrim colour per look ──
const css = read('src/app/globals.css');
const kit = read('src/app/ui-kit-v4.css');
const block = (sel: string) => { const i = css.indexOf(sel + ' {'); return i < 0 ? '' : css.slice(i, css.indexOf('\n}', i)); };
const light = block('.op-look:has(.op-rail)');
const dark = block('.op-look[data-theme="dark"]:has(.op-rail)');
ok('site default: a dark wash, a 150ms fade and the 2px blur', css.includes('--scrim: rgb(20 24 22 / .38); --t-scrim: 150ms; --scrim-blur: blur(2px);'));
ok('Light glass: the dark wash (a light page still dims darker)', light.includes('--scrim: rgb(20 24 22 / .38);'));
ok('Charcoal glass: deeper', dark.includes('--scrim: rgb(0 0 0 / .55);'));
ok('admin: its own green-black', css.includes('[data-admin-shell] { --scrim: rgb(4 12 9 / .6); }'));
ok('the old --op-scrim is gone (one token, not two)', !css.includes('--op-scrim') && !kit.includes('--op-scrim'));
ok('the dialog fallback reads the same token and skips a host with its own scrim',
  kit.includes('.fixed.inset-0:has(> [role="dialog"][aria-modal="true"]:not(.h-full)):not(:has(> .gr-scrim)) { background-color: var(--scrim); animation: op-fade var(--t-scrim)'));
ok('the scrim rule: fixed, behind its host\'s panel, the token, the blur',
  css.includes('.gr-scrim { position: fixed; inset: 0; z-index: -1; background-color: var(--scrim); -webkit-backdrop-filter: var(--scrim-blur); backdrop-filter: var(--scrim-blur); }'));
ok('the fade only when motion is welcome; no blur for reduced transparency; never printed',
  css.includes('@media (prefers-reduced-motion: no-preference) { .gr-scrim { animation: gr-scrim-in var(--t-scrim) var(--ease) both; } }')
  && css.includes('@media (prefers-reduced-transparency: reduce) { .gr-scrim { -webkit-backdrop-filter: none; backdrop-filter: none; } }')
  && css.includes('@media print { .gr-scrim { display: none; } }'));
const look = read('src/components/golfer/look.ts');
ok('golfer look: the scrim per course look, both modes', look.includes("vars['--scrim'] = mode === 'dark' ? 'rgb(0 0 0 / .55)' : 'rgb(20 24 22 / .38)';"));

// ── The component ──
const scrim = read('src/components/ui/Scrim.tsx');
ok('Scrim: aria-hidden, data-scrim, the class', scrim.includes('aria-hidden="true" data-scrim="" className={\'gr-scrim \' + className}'));
ok('Scrim: a click closes only when the surface passes onDismiss, never while busy', scrim.includes("onClick={onDismiss ? () => { if (!busyRef.current) cb.current?.(); } : undefined}"));
ok('Scrim: no dead code (no Overlay, no escape prop)', !scrim.includes('export function Overlay') && !/\bescape\b/.test(scrim));
ok('Scrim: locks the page (ref-counted, every scrolling box up to the page)',
  scrim.includes('export function useScrollLock') && scrim.includes("el.style.overflow = 'hidden';") && scrim.includes('if (--h.count > 0) return;'));
ok('Scrim: whether it is shown starts unknown and is measured before paint (a hidden scrim never locks, not once)', scrim.includes('useState<boolean | null>(null)') && scrim.includes('useLayoutEffect(() => {') && scrim.includes("shown !== true"));
ok('Scrim: hidden at this width locks nothing, and that is re-read when the width changes (matchMedia, resize)',
  scrim.includes("getComputedStyle(el.current).display !== 'none'") && scrim.includes("mq.addEventListener('change', read)") && scrim.includes("window.addEventListener('resize', read)") && scrim.includes('if (!active || shown !== true'));
ok('Scrim: the page is locked by overflow only; wheel and touch are never cancelled (a tall dialog still scrolls)', !/addEventListener\('(wheel|touchmove)'/.test(scrim) && !scrim.includes('preventDefault'));
const checkoutSrc = read('src/components/dashboard/CheckoutScreen.tsx');
ok('the full-screen checkout uses the shared lock (no body overflow of its own)', checkoutSrc.includes('useScrollLock(box, !!host, false);') && !checkoutSrc.includes('document.body.style.overflow'));

// ── Every surface on the list uses it ──
const SURFACES: [string, number, string][] = [
  ['src/components/ui/Modal.tsx', 2, 'the shared dialog and its drawer'],
  ['src/components/dashboard/settings/ui.tsx', 1, 'Settings / Team pop-up'],
  ['src/components/dashboard/members/shared.tsx', 1, 'Memberships pop-up'],
  ['src/app/dashboard/page.tsx', 8, 'tee sheet: preview changes, sign agreement, time card (phone), add time, weather, walk-in, card check-in, course alert'],
  ['src/components/dashboard/GolferMessageModal.tsx', 1, 'message golfers'],
  ['src/components/dashboard/MoveGroupModal.tsx', 1, 'move a group'],
  ['src/components/dashboard/AgreementNotice.tsx', 1, 'agreement changed'],
  ['src/components/dashboard/SmsConsentAsk.tsx', 1, 'text consent'],
  ['src/components/dashboard/money/revenue/PaymentsTab.tsx', 1, 'receipt'],
  ['src/components/OperatorSidebar.tsx', 1, 'phone More sheet'],
  ['src/app/admin/employees/TeamDialogs.tsx', 2, 'admin team confirm and add'],
  ['src/app/admin/company-documents/Dialogs.tsx', 1, 'company docs dialog'],
  ['src/app/admin/system/page.tsx', 2, 'platform activity dialogs'],
  ['src/app/admin/goals/page.tsx', 1, 'add a goal'],
  ['src/app/admin/security/Dialog.tsx', 1, 'security dialog'],
  ['src/components/admin/ProfileCard.tsx', 1, 'admin confirm'],
  ['src/components/admin/CommandPalette.tsx', 1, 'search palette'],
  ['src/app/courses/[slug]/CourseBookingClient.tsx', 4, 'golfer: three dialogs and the phone filter sheet'],
  ['src/components/golfer/AlertSheet.tsx', 1, 'golfer tee time alert sheet'],
];
for (const [f, n, what] of SURFACES) {
  const s = read(f);
  ok(`${what}: ${n} shared scrim${n === 1 ? '' : 's'} (${f})`, count(s, '<Scrim') === n && s.includes("from '@/components/ui/Scrim'"), count(s, '<Scrim'));
}
// No hand-typed dim left on those surfaces.
const HAND = /fixed inset-0[^"']*\bbg-(ink|black)\/\d+/;
const left = SURFACES.map(([f]) => f).filter(f => HAND.test(read(f)));
ok('no hand-typed dim left on a listed surface', left.length === 0, left);
for (const f of ['src/components/admin/CommandPalette.module.css', 'src/components/admin/owner-profile.module.css', 'src/app/admin/employees/team.module.css', 'src/app/admin/company-documents/company.module.css', 'src/app/admin/system/system.module.css'])
  ok(`admin overlay draws no colour of its own (${f})`, !read(f).includes('rgba(4, 12, 9, .6)'));
const golferCss = read('src/components/golfer/golfer.module.css');
ok('golfer dialogs and sheets draw no colour of their own', !/\.modalBack \{[^}]*background/.test(golferCss) && !golferCss.includes('.sheetScrim') && golferCss.includes('.scrim.open { display: block; }'));

// Z-order: toasts above every scrim; the text-consent dialog above the checkout; the More sheet's tab bar above its scrim.
const toastSrc = read('src/components/dashboard/Toast.tsx');
const sms = read('src/components/dashboard/SmsConsentAsk.tsx');
const checkout = read('src/components/dashboard/CheckoutScreen.tsx');
ok('toasts (z-60) stay above the scrims (z-50 hosts)', toastSrc.includes('fixed z-[60]'));
ok('text consent (z-50) stays above the full-screen checkout (z-45)', sms.includes('fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog"') && checkout.includes('fixed inset-0 z-[45]'));
const side = read('src/components/OperatorSidebar.tsx');
ok('More sheet: scrim under the tab bar (z-29 < z-30), phone only, a tap on the dim closes it', side.includes('{moreOpen && <Scrim z={29} className="md:hidden" onDismiss={() => setMoreOpen(false)} />}'));
const sheet = read('src/app/dashboard/page.tsx');
ok('time card: dimmed on a phone (tap outside still closes), docked beside the live sheet on a computer', sheet.includes('<Scrim className="md:hidden" onDismiss={() => setPanelId(null)} />'));
ok('busy guards kept: weather, message golfers, move a group, text consent', sheet.includes('<Scrim busy={frostBusy || wxBusy} />') && read('src/components/dashboard/GolferMessageModal.tsx').includes('<Scrim busy={sending} />') && read('src/components/dashboard/MoveGroupModal.tsx').includes('<Scrim busy={busy} />') && sms.includes('<Scrim busy={busy} />'));
const modal = read('src/components/ui/Modal.tsx');
ok('Modal: the centred dialog still never closes on the scrim; the drawer closes as it did', modal.includes('      <Scrim />\n') && modal.includes('<Scrim onDismiss={dismissable ? onClose : undefined} />'));
const settingsUi = read('src/components/dashboard/settings/ui.tsx');
ok('Settings pop-up: nothing closes while a save is in flight', settingsUi.includes('<Scrim onDismiss={onClose} busy={busy} />') && settingsUi.includes("if (e.key === 'Escape' && !busyRef.current) onClose();") && settingsUi.includes('<Popup label={title} onClose={closeNow} size={size} busy={busy}>'));

// ── SAVE-1: the button ──
const sb = read('src/components/ui/SaveButton.tsx');
ok('states: idle, saving (busy), saved, error', sb.includes("export type SaveState = 'idle' | 'saved' | 'error';") && sb.includes("const s = busy ? 'saving' : state;") && sb.includes('data-save={s}'));
ok('saving: disabled, a spinner over the same-width label', sb.includes('disabled={disabled || busy}') && sb.includes('<span className="gr-save-label">{children}</span>') && sb.includes("{s === 'saving' && <span className=\"gr-save-mark\"><Spinner /></span>}"));
ok('saved: the check (a plain stroke), held ~1.5s, then idle', sb.includes("{s === 'saved' && <span className=\"gr-save-mark\"><SaveCheck /></span>}") && sb.includes('export const SAVED_HOLD_MS = 1500;') && sb.includes('<path d="m5 12.5 4.5 4.5L19 7.5" />'));
ok('a press while the check shows is swallowed only with holdWhileSaved (opt-in, default off)', sb.includes('holdWhileSaved = false') && sb.includes('if (swallowPress(s, holdWhileSaved)) { e.preventDefault(); return; }') && sb.includes("export const swallowPress = (s: SaveState | 'saving', holdWhileSaved: boolean) => holdWhileSaved && s === 'saved';"));
ok('an accessible name while saving and saved', sb.includes("aria-label={s === 'saving' ? 'Saving…' : s === 'saved' ? savedLabel : rest['aria-label']}"));
ok('no dead code (no track())', !sb.includes('track'));
ok('saved is announced to screen readers', sb.includes('role="status" aria-live="polite">{s === \'saved\' ? savedLabel : \'\'}'));
ok('a pop-up closes after the check shows; the close is cancelled by reset() or unmount', sb.includes('export const SAVED_CLOSE_MS = 700;') && sb.includes('close = then ? t.set(() => { close = null; if (live) then(); }, wait) : null;') && sb.includes('useEffect(() => { const x = m.current!; x.arm(); return () => x.dispose(); }, []);') && sb.includes('arm() { live = true; },') && sb.includes('export const savedPause'));
ok('the hook never sends anything (presentation only)', !/fetch\(|dfetch|stepUpFetch|adminFetch/.test(sb));
ok('CSS: the label keeps its place, the mark sits over it', css.includes('.gr-save:is([data-save="saving"], [data-save="saved"]) > .gr-save-label { visibility: hidden; }') && css.includes('.gr-save-mark { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; }'));
ok('CSS: a ~250ms pop with a small bounce on saved; a ~300ms shake on error', css.includes('.gr-save[data-save="saved"] .gr-save-check { animation: gr-save-pop 250ms ease-out 1 both; }') && css.includes('.gr-save[data-save="saved"] { animation: gr-save-bounce 250ms ease-out 1; }') && css.includes('.gr-save[data-save="error"] { animation: gr-save-shake 300ms ease-in-out 1; }'));
const motionBlock = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference) {\n  .gr-save'), css.indexOf('@media (prefers-reduced-motion: reduce) {\n  .gr-save'));
ok('reduced motion: the movement lives only under no-preference, and reduce turns it off; the check still renders', motionBlock.includes('gr-save-bounce') && motionBlock.includes('gr-save-shake') && css.includes('@media (prefers-reduced-motion: reduce) {\n  .gr-save, .gr-save .gr-save-check { animation: none !important; }') && !/\.gr-save-check[^{]*\{[^}]*display: none/.test(css));
ok('the bounce is not the dialog spring (UI-KIT-4 keeps --spring for dialogs)', !/gr-save[^\n]*var\(--spring\)/.test(css));

// ── SAVE-1: a sample of wired saves ──
const WIRED: [string, string][] = [
  ['src/components/dashboard/settings/ui.tsx', "<SaveButton holdWhileSaved type=\"submit\" className={PRIMARY} busy={busy} state={fb.state} disabled={!canSave}>"],
  ['src/components/dashboard/events/EventSetup.tsx', '<SaveButton holdWhileSaved type="button" onClick={next} className={PRIMARY + \' min-h-[40px]\'} busy={saving} state={fb.state}'],
  ['src/components/dashboard/team/RolePopup.tsx', "<SaveButton holdWhileSaved type=\"submit\" className={PRIMARY} busy={busy === 'save'} state={fb.state}"],
  ['src/components/dashboard/schedule/Promotions.tsx', '<SaveButton holdWhileSaved type="button" onClick={save} busy={busy} state={fb.state} className={PRIMARY}>'],
  ['src/components/dashboard/schedule/ScheduleEditor.tsx', '<SaveButton holdWhileSaved type="button" onClick={save} busy={busy} state={fb.state}'],
  ['src/components/dashboard/members/MembershipSetup.tsx', '<SaveButton holdWhileSaved type="button" className={PRIMARY} busy={saving} state={fb.state} onClick={save}>'],
  ['src/components/dashboard/ItemForm.tsx', '<SaveButton holdWhileSaved type="submit" busy={busy} state={fb.state}'],
  ['src/components/dashboard/CourseLayoutTab.tsx', "<SaveButton holdWhileSaved onClick={save} busy={busy === 'save'} state={fb.state}"],
  ['src/app/admin/revenue/GoalCard.tsx', '<SaveButton holdWhileSaved type="submit" className={s.gpri} busy={busy} state={fb.state}>Save</SaveButton>'],
  ['src/app/admin/courses/[id]/_parts/SetupTab.tsx', 'useSaveOutcome(fb, setupSaving,'],
];
for (const [f, needle] of WIRED) {
  const s = read(f);
  ok(`wired: ${f}`, s.includes(needle) && s.includes('useSaveFeedback()') && !/'Saving…'|'Saving\.\.\.'/.test(s), needle);
}
const edit = read('src/components/dashboard/settings/ui.tsx');
ok('Settings: the plain "Saved." toast is gone (the button says it); a toast that says more stays', edit.includes("if (savedText !== 'Saved.') toast(savedText, 'ok');") && edit.includes('fb.ok(onClose);'));
ok('Settings: Esc, the scrim and Cancel cancel the pending close (reset) before closing', edit.includes('const closeNow = () => { fb.reset(); onClose(); };') && edit.includes('<Popup label={title} onClose={closeNow} size={size} busy={busy}>') && edit.includes('onClick={closeNow}>Cancel</button>'));

// ── Review fixes (final-reviewer 2026-12-02) ──
const hold = (f: string) => [...read(f).matchAll(/<SaveButton\b[^>]*/g)].map(m => m[0]);
const INPLACE = ['src/components/dashboard/LastMinuteDeals.tsx', 'src/components/dashboard/settings/RangeBuckets.tsx', 'src/app/admin/courses/[id]/_parts/SetupTab.tsx', 'src/app/admin/onboarding/page.tsx', 'src/app/dashboard/golfers/[key]/page.tsx', 'src/app/admin/courses/[id]/_parts/ContactTab.tsx'];
ok('forms that stay open never hold (a second real save always goes out)', INPLACE.every(f => hold(f).length > 0 && hold(f).every(b => !b.includes('holdWhileSaved'))), INPLACE.filter(f => hold(f).some(b => b.includes('holdWhileSaved'))));
const CLOSING = ['src/components/dashboard/settings/ui.tsx', 'src/components/dashboard/team/RolePopup.tsx', 'src/components/dashboard/events/EventSetup.tsx', 'src/components/dashboard/members/ResidentsCard.tsx', 'src/components/dashboard/home/HomeBoard.tsx', 'src/app/admin/employees/page.tsx', 'src/components/dashboard/shop/StockBox.tsx'];
ok('surfaces that close on success hold while the check shows', CLOSING.every(f => hold(f).length > 0 && hold(f).every(b => b.includes('holdWhileSaved'))), CLOSING.filter(f => hold(f).some(b => !b.includes('holdWhileSaved'))));
// In-place forms stay live while the check shows, so each handler carries its own "nothing changed" guard.
ok('in-place guard: golfer note sends nothing when empty', read('src/app/dashboard/golfers/[key]/page.tsx').includes('<SaveButton onClick={async () => { if (!note.trim()) return;'));
ok('in-place guard: onboarding launch date sends nothing unchanged', read('src/app/admin/onboarding/page.tsx').includes("if (value !== null && (!draft || draft === (p.launch ?? ''))) return;"));
ok('in-place guard: last-minute deals send nothing unchanged', read('src/components/dashboard/LastMinuteDeals.tsx').includes('    if (!dirty) return; // nothing changed'));
ok('in-place guard: a range bucket sends nothing unchanged', read('src/components/dashboard/settings/RangeBuckets.tsx').includes('onClick={() => { if (!changed) return;'));
// Pop-ups that close after the check close only if they are still the one that was saved.
ok('identity close: team invite, role and person pop-ups', read('src/components/dashboard/team/InvitePopup.tsx').includes('if (await fb.pause()) onClose();') && read('src/components/dashboard/team/RolePopup.tsx').includes('if (await fb.pause()) onClose();') && read('src/components/dashboard/team/PersonPopup.tsx').includes("if (closeAfter) { if (key !== 'save' || await fb.pause()) onClose(); }"));
const det = read('src/components/dashboard/events/EventDetail.tsx'), pl = read('src/components/dashboard/events/EventPlayers.tsx');
ok('identity close: event pop-ups (detail, players) close only if still open, reset when another opens', det.includes('fb.ok(); if (await fb.pause()) close();') && det.includes('useEffect(() => { reset(); }, [editorKey, reset]);') && pl.includes('fb.ok(); if (await fb.pause()) close();') && pl.includes('if (await fb.pause()) setGroup(null);') && pl.includes('useEffect(() => { reset(); }, [editorKey, reset]);'));
ok('identity close: event sign-up and headcount', read('src/components/dashboard/events/EventSignup.tsx').includes('if (await fb.pause()) { setForm(null); setQEdit(null); }') && read('src/components/dashboard/events/EventMoney.tsx').includes('if (still) setGuaranteeInput(null);'));
ok('identity close: admin expenses', read('src/app/admin/expenses/page.tsx').includes("if (await fbExp.pause()) { setMode('view'); if (id) setPick(id); }") && read('src/app/admin/expenses/page.tsx').includes('useEffect(() => { resetExp(); }, [mode, pickedId, resetExp]);'));
const stock = read('src/components/dashboard/shop/StockBox.tsx');
ok('StockBox: only the count and the reminder pause; Add to stock never does', stock.includes("const fb = key === 'count' ? fbCount : key === 'ro' ? fbRo : null;") && stock.includes('if (fb) { fb.ok(); await savedPause(); }') && !stock.includes("key !== 'hide'"));
ok('StockBox: the count and the reminder each have their own check', stock.includes('state={fbCount.state}') && stock.includes('state={fbRo.state}') && count(stock, 'useSaveFeedback()') === 2);
const home = read('src/components/dashboard/home/HomeBoard.tsx');
ok('Home goals: Remove never confirms nor closes another editor; Save closes only its own', home.includes('const from = target === null ? null : editing;') && home.includes('if (from !== null) { fb.ok(); await savedPause(); setEditing(e => e === from ? null : e); }') && home.includes('if (from !== null) fb.fail();') && !home.includes('setEditing(null); onSaved();'));
ok('Home goals: the check resets when another goal opens', home.includes('useEffect(() => { reset(); }, [editing, reset]);'));
const money = read('src/components/dashboard/events/EventMoney.tsx');
ok('Events headcount: Clear it never puts a check on Save', money.includes('if (value) { fb.ok(); still = await fb.pause(); }') && money.includes('if (value) fb.fail();'));
const emp = read('src/app/admin/employees/page.tsx');
ok('Admin team: closes only the saved person\'s areas; resets when another opens', emp.includes('setEditing(e => e?.id === admin.id ? null : e); load();') && emp.includes('useEffect(() => { reset(); }, [editingId, reset]);'));
const res = read('src/components/dashboard/members/ResidentsCard.tsx');
ok('Residents: closes only the saved resident; resets when another opens', res.includes('setEditing(e => e === at ? null : e);') && res.includes('useEffect(() => { reset(); }, [editing, reset]);'));
ok('Schedule: closes only the round, code or day that was saved', read('src/components/dashboard/schedule/BookableRounds.tsx').includes('setDraft(d => d && d.key === draft.key ? null : d);') && read('src/components/dashboard/schedule/Promotions.tsx').includes('setDraft(d => d && d.id === draft.id ? null : d);') && count(read('src/components/dashboard/schedule/ClosedDays.tsx'), 'setPick(p => p && p.date === day ? null : p);') === 2);
ok('errors still show their message and shake (Settings)', edit.includes('if (e) { setErr(e); fb.fail(); return; }') && edit.includes('{err && <p role="alert"'));

// Money actions keep their own flows: no SaveButton on charge, refund or take payment.
const MONEY = ['src/components/dashboard/CheckoutScreen.tsx', 'src/components/dashboard/RegisterClose.tsx', 'src/components/dashboard/OpenRegister.tsx', 'src/components/dashboard/money/RefundForm.tsx', 'src/app/dashboard/shop/page.tsx', 'src/components/dashboard/members/AddMember.tsx'];
ok('money actions are not wired (charge, refund, take payment, open or close the drawer)', MONEY.every(f => !read(f).includes('SaveButton')), MONEY.filter(f => read(f).includes('SaveButton')));
const em = read('src/components/dashboard/events/EventMoney.tsx');
ok('Events money: only the headcount save is wired, not Record it or Mark paid', count(em, '<SaveButton') === 1 && em.includes("busy={busy === 'guarantee'}"));
const mc = read('src/components/dashboard/members/MemberCard.tsx');
ok('Member card: dues "mark paid" keeps its own flow', mc.includes("{busy === 'paid' ? 'Saving…' : 'Save'}") && count(mc, '<SaveButton') === 2);

// ── Behaviour: the state machine with fake timers, the press rule, and the rendered button ──
(async () => {
  const { saveMachine, swallowPress, SaveButton, SAVED_HOLD_MS, SAVED_CLOSE_MS, ERROR_MS } = await import('../src/components/ui/SaveButton');
  let now = 0; const q: { at: number; fn: () => void; id: number }[] = []; let ids = 0;
  const t = { set: (fn: () => void, ms: number) => { const id = ++ids; q.push({ at: now + ms, fn, id }); return id; }, clear: (id: unknown) => { const i = q.findIndex(x => x.id === id); if (i >= 0) q.splice(i, 1); } };
  const tick = (ms: number) => { const end = now + ms; for (;;) { q.sort((a, b) => a.at - b.at); const n = q[0]; if (!n || n.at > end) break; q.shift(); now = n.at; n.fn(); } now = end; };
  const states: string[] = []; let closes = 0;
  const m = saveMachine(s => states.push(s), t);
  m.ok(() => closes++);
  tick(SAVED_CLOSE_MS - 1); ok('machine: saved at once, no close before the check has shown', states.at(-1) === 'saved' && closes === 0, { states, closes });
  tick(1); ok('machine: the close runs once after SAVED_CLOSE_MS', closes === 1, closes);
  tick(SAVED_HOLD_MS); ok('machine: back to idle after SAVED_HOLD_MS', states.at(-1) === 'idle', states);
  m.ok(() => closes++); m.reset(); tick(SAVED_HOLD_MS * 2);
  ok('machine: reset (a close by hand) cancels the pending close and goes idle', closes === 1 && states.at(-1) === 'idle', { closes, states });
  m.ok(() => closes++); m.fail(); tick(SAVED_HOLD_MS * 2);
  ok('machine: a failure cancels a pending close; error then idle after ERROR_MS', closes === 1 && states.slice(-2).join() === 'error,idle', { closes, states });
  m.fail(); tick(ERROR_MS - 1); ok('machine: the shake state holds ERROR_MS', states.at(-1) === 'error'); tick(1); ok('machine: then idle', states.at(-1) === 'idle');
  m.ok(() => closes++); m.dispose(); const before = states.length; tick(SAVED_HOLD_MS * 2);
  ok('machine: unmount cancels the close and the return to idle', closes === 1 && states.length === before, { closes, states: states.slice(before) });
  // Strict Mode's mount, unmount, mount on the bare machine: still works after re-arming.
  const s2: string[] = []; let c2 = 0; const m2 = saveMachine(x => s2.push(x), t);
  m2.arm(); m2.dispose(); m2.arm(); m2.ok(() => c2++); tick(SAVED_CLOSE_MS);
  ok('machine: works after unmount and re-arm (Strict Mode)', s2.at(-1) === 'saved' && c2 === 1, { s2, c2 });
  let p1: boolean | null = null; m2.pause().then(v => { p1 = v; }); tick(SAVED_CLOSE_MS); await Promise.resolve();
  let p2: boolean | null = null; m2.pause().then(v => { p2 = v; }); m2.reset(); await Promise.resolve();
  let p3: boolean | null = null; m2.pause().then(v => { p3 = v; }); m2.dispose(); await Promise.resolve();
  ok('machine: pause() is true after the wait, false at once on reset or unmount', p1 === true && p2 === false && p3 === false, { p1, p2, p3 });
  ok('press rule: swallowed only while saved AND holding', swallowPress('saved', true) && !swallowPress('saved', false) && !swallowPress('idle', true) && !swallowPress('error', true) && !swallowPress('saving', true));
  const React = await import('react'); const { renderToStaticMarkup } = await import('react-dom/server');
  (globalThis as { React?: unknown }).React = React; // tsx compiles JSX to React.createElement
  const html = (p: Record<string, unknown>) => renderToStaticMarkup(React.createElement(SaveButton, p as never, 'Save'));
  const idle = html({}), saving = html({ busy: true }), saved = html({ state: 'saved' }), err = html({ state: 'error' });
  ok('render: idle is the plain label, enabled', idle.includes('data-save="idle"') && !idle.includes('disabled') && !idle.includes('gr-save-check') && idle.includes('>Save</span>'));
  ok('render: saving is disabled, busy, a spinner, named "Saving…"', saving.includes('data-save="saving"') && saving.includes('disabled=""') && saving.includes('aria-busy="true"') && saving.includes('animate-spin') && saving.includes('aria-label="Saving…"'));
  ok('render: saved shows the check, named and announced "Saved"', saved.includes('data-save="saved"') && saved.includes('gr-save-check') && saved.includes('aria-label="Saved"') && saved.includes('aria-live="polite">Saved</span>'));
  ok('render: error keeps the label (the page shows the message)', err.includes('data-save="error"') && err.includes('>Save</span>') && !err.includes('gr-save-check'));
  await strictModeInBrowser();
  console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
  process.exit(failed === 0 ? 0 : 1);
})();

// ── Behaviour in a real browser under <StrictMode> (React's development build double-mounts every component, as Next
// does in dev). Bundled with esbuild, run in Playwright's Chromium. Asserts the check shows, ok(close) closes, a refusal
// shakes, and pause() closes only the pop-up still open.
async function strictModeInBrowser() {
  const { createRequire } = await import('node:module');
  const req = createRequire(process.cwd() + '/package.json');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let chromium: any = null;
  for (const m of [process.env.PLAYWRIGHT_MODULE, 'playwright', '/opt/node-tools/node_modules/playwright']) { if (!m) continue; try { chromium = req(m).chromium; break; } catch { /* next */ } }
  if (!chromium) { console.log('SKIP  StrictMode browser test: Playwright is not installed here (set PLAYWRIGHT_MODULE)'); return; }
  const esbuild = req('esbuild');
  const entry = `
    import React, { StrictMode, useState } from 'react';
    import { createRoot } from 'react-dom/client';
    import { SaveButton, useSaveFeedback } from './src/components/ui/SaveButton';
    function Close({ id }: { id: string }) {
      const fb = useSaveFeedback(); const [open, setOpen] = useState(true);
      return <div id={id} data-open={String(open)}><SaveButton holdWhileSaved state={fb.state} onClick={() => fb.ok(() => setOpen(false))}>Save</SaveButton></div>;
    }
    function Fail() { const fb = useSaveFeedback(); return <div id="fail"><SaveButton state={fb.state} onClick={() => fb.fail()}>Save</SaveButton></div>; }
    function Pause() {
      const fb = useSaveFeedback(); const [open, setOpen] = useState(true); const [n, setN] = useState(0);
      return <div id="pause" data-open={String(open)}>
        <SaveButton holdWhileSaved state={fb.state} onClick={async () => { fb.ok(); if (await fb.pause()) setOpen(false); }}>Save</SaveButton>
        <button id="pause-cancel" onClick={() => { fb.reset(); setN(n + 1); }}>Cancel {n}</button></div>;
    }
    createRoot(document.getElementById('root')!).render(<StrictMode><Close id="close" /><Fail /><Pause /></StrictMode>);`;
  const out = await esbuild.build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'tsx', sourcefile: 'strict-entry.tsx' }, bundle: true, write: false, format: 'iife',
    jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"' }, logLevel: 'silent' });
  const b = await chromium.launch();
  try {
    const p = await b.newPage();
    const errors: string[] = []; p.on('pageerror', (e: Error) => errors.push(e.message));
    await p.setContent('<div id="root"></div>');
    await p.addScriptTag({ content: out.outputFiles[0].text });
    await p.waitForSelector('#close button');
    await p.click('#close button'); await p.waitForTimeout(150);
    const saved = await p.getAttribute('#close button', 'data-save');
    await p.waitForTimeout(800);
    ok('StrictMode: a save shows the check in the button', saved === 'saved', saved);
    ok('StrictMode: ok(close) closes the pop-up after the check', (await p.getAttribute('#close', 'data-open')) === 'false');
    await p.click('#fail button'); await p.waitForTimeout(100);
    ok('StrictMode: a refusal shakes (error state)', (await p.getAttribute('#fail button', 'data-save')) === 'error');
    await p.click('#pause button'); await p.waitForTimeout(100); await p.click('#pause-cancel'); await p.waitForTimeout(900);
    ok('StrictMode: a close by hand during the check cancels the pending close (pause() is false)', (await p.getAttribute('#pause', 'data-open')) === 'true');
    await p.waitForTimeout(1600); await p.click('#pause button'); await p.waitForTimeout(900);
    ok('StrictMode: otherwise pause() lets the pop-up close', (await p.getAttribute('#pause', 'data-open')) === 'false');
    ok('StrictMode: no page errors', errors.length === 0, errors);
  } finally { await b.close(); }
}
