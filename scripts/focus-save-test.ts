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
ok('Scrim: Escape only on request, never while busy', scrim.includes("if (e.key === 'Escape' && !busyRef.current && cb.current) cb.current();") && scrim.includes('if (!escape) return;'));
ok('Scrim: locks the page (ref-counted, every scrolling box up to the page), nothing when hidden at this width',
  scrim.includes('export function useScrollLock') && scrim.includes("el.style.overflow = 'hidden';") && scrim.includes('if (--h.count > 0) return;') && scrim.includes("getComputedStyle(from.current).display === 'none'"));
ok('Scrim: a wheel or drag on the dimmed page scrolls nothing', scrim.includes("addEventListener('wheel', stop, { passive: false })") && scrim.includes("addEventListener('touchmove', stop, { passive: false })"));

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
ok('Settings pop-up: nothing closes while a save is in flight', settingsUi.includes('<Scrim onDismiss={onClose} busy={busy} />') && settingsUi.includes("if (e.key === 'Escape' && !busyRef.current) onClose();") && settingsUi.includes('<Popup label={title} onClose={onClose} size={size} busy={busy}>'));

// ── SAVE-1: the button ──
const sb = read('src/components/ui/SaveButton.tsx');
ok('states: idle, saving (busy), saved, error', sb.includes("export type SaveState = 'idle' | 'saved' | 'error';") && sb.includes("const s = busy ? 'saving' : state;") && sb.includes('data-save={s}'));
ok('saving: disabled, a spinner over the same-width label', sb.includes('disabled={disabled || busy}') && sb.includes('<span className="gr-save-label">{children}</span>') && sb.includes("{s === 'saving' && <span className=\"gr-save-mark\"><Spinner /></span>}"));
ok('saved: the check (a plain stroke), held ~1.5s, then idle; a second press does nothing meanwhile', sb.includes("{s === 'saved' && <span className=\"gr-save-mark\"><SaveCheck /></span>}") && sb.includes('export const SAVED_HOLD_MS = 1500;') && sb.includes("if (s === 'saved') { e.preventDefault(); return; }") && sb.includes('<path d="m5 12.5 4.5 4.5L19 7.5" />'));
ok('saved is announced to screen readers', sb.includes('role="status" aria-live="polite">{s === \'saved\' ? savedLabel : \'\'}'));
ok('a pop-up closes after the check shows (the page\'s own follow-up always runs)', sb.includes('export const SAVED_CLOSE_MS = 700;') && sb.includes('if (then) window.setTimeout(then, wait);') && sb.includes('export const savedPause'));
ok('the hook never sends anything (presentation only)', !/fetch\(|dfetch|stepUpFetch|adminFetch/.test(sb));
ok('CSS: the label keeps its place, the mark sits over it', css.includes('.gr-save:is([data-save="saving"], [data-save="saved"]) > .gr-save-label { visibility: hidden; }') && css.includes('.gr-save-mark { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; }'));
ok('CSS: a ~250ms pop with a small bounce on saved; a ~300ms shake on error', css.includes('.gr-save[data-save="saved"] .gr-save-check { animation: gr-save-pop 250ms ease-out 1 both; }') && css.includes('.gr-save[data-save="saved"] { animation: gr-save-bounce 250ms ease-out 1; }') && css.includes('.gr-save[data-save="error"] { animation: gr-save-shake 300ms ease-in-out 1; }'));
const motionBlock = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference) {\n  .gr-save'), css.indexOf('@media (prefers-reduced-motion: reduce) {\n  .gr-save'));
ok('reduced motion: the movement lives only under no-preference, and reduce turns it off; the check still renders', motionBlock.includes('gr-save-bounce') && motionBlock.includes('gr-save-shake') && css.includes('@media (prefers-reduced-motion: reduce) {\n  .gr-save, .gr-save .gr-save-check { animation: none !important; }') && !/\.gr-save-check[^{]*\{[^}]*display: none/.test(css));
ok('the bounce is not the dialog spring (UI-KIT-4 keeps --spring for dialogs)', !/gr-save[^\n]*var\(--spring\)/.test(css));

// ── SAVE-1: a sample of wired saves ──
const WIRED: [string, string][] = [
  ['src/components/dashboard/settings/ui.tsx', "<SaveButton type=\"submit\" className={PRIMARY} busy={busy} state={fb.state} disabled={!canSave}>"],
  ['src/components/dashboard/events/EventSetup.tsx', '<SaveButton type="button" onClick={save} className={PRIMARY} busy={saving} state={fb.state}'],
  ['src/components/dashboard/team/RolePopup.tsx', "<SaveButton type=\"submit\" className={PRIMARY} busy={busy === 'save'} state={fb.state}"],
  ['src/components/dashboard/schedule/Promotions.tsx', '<SaveButton type="button" onClick={save} busy={busy} state={fb.state} className={PRIMARY}>'],
  ['src/app/dashboard/schedules/page.tsx', '<SaveButton type="button" onClick={save} busy={busy} state={fb.state}'],
  ['src/components/dashboard/members/MembershipSetup.tsx', '<SaveButton type="button" className={PRIMARY} busy={saving} state={fb.state} onClick={save}>'],
  ['src/components/dashboard/ItemForm.tsx', '<SaveButton type="submit" busy={busy} state={fb.state}'],
  ['src/components/dashboard/CourseLayoutTab.tsx', "<SaveButton onClick={save} busy={busy === 'save'} state={fb.state}"],
  ['src/app/admin/revenue/GoalCard.tsx', '<SaveButton type="submit" className={s.gpri} busy={busy} state={fb.state}>Save</SaveButton>'],
  ['src/app/admin/courses/[id]/_parts/SetupTab.tsx', 'useSaveOutcome(fb, setupSaving,'],
];
for (const [f, needle] of WIRED) {
  const s = read(f);
  ok(`wired: ${f}`, s.includes(needle) && s.includes('useSaveFeedback()') && !/'Saving…'|'Saving\.\.\.'/.test(s), needle);
}
const edit = read('src/components/dashboard/settings/ui.tsx');
ok('Settings: the plain "Saved." toast is gone (the button says it); a toast that says more stays', edit.includes("if (savedText !== 'Saved.') toast(savedText, 'ok');") && edit.includes('fb.ok(onClose);'));
ok('errors still show their message and shake (Settings)', edit.includes('if (e) { setErr(e); fb.fail(); return; }') && edit.includes('{err && <p role="alert"'));

// Money actions keep their own flows: no SaveButton on charge, refund or take payment.
const MONEY = ['src/components/dashboard/CheckoutScreen.tsx', 'src/components/dashboard/RegisterClose.tsx', 'src/components/dashboard/OpenRegister.tsx', 'src/components/dashboard/money/RefundForm.tsx', 'src/app/dashboard/shop/page.tsx', 'src/components/dashboard/members/AddMember.tsx'];
ok('money actions are not wired (charge, refund, take payment, open or close the drawer)', MONEY.every(f => !read(f).includes('SaveButton')), MONEY.filter(f => read(f).includes('SaveButton')));
const em = read('src/components/dashboard/events/EventMoney.tsx');
ok('Events money: only the headcount save is wired, not Record it or Mark paid', count(em, '<SaveButton') === 1 && em.includes("busy={busy === 'guarantee'}"));
const mc = read('src/components/dashboard/members/MemberCard.tsx');
ok('Member card: dues "mark paid" keeps its own flow', mc.includes("{busy === 'paid' ? 'Saving…' : 'Save'}") && count(mc, '<SaveButton') === 2);

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
