// Code autofill (Cam 2026-12-05: "whenever a page asks for verification for something, can we have it be an
// autofill"). Every box where someone types a one-time code is the shared <CodeInput> (one input marked
// one-time-code, numeric, sends a whole code once); every text that carries a code ends "@<our host> #<code>";
// every code email puts the code on its own line. Pure: source guards plus the rules in lib/code-input.
// Run: npx tsx scripts/code-autofill-test.ts
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
import { cleanCode, autoSubmitGate, domainBoundLine } from '../src/lib/code-input';
import { staffCodeText } from '../src/lib/sms-copy';
import { twoFactorCodeEmail, adminTwoFactorEmail, inquirySigninCodeEmail, setupLinkCodeEmail } from '../src/lib/email-staff';
import { memberLoginCodeEmail, eventPayCodeEmail } from '../src/lib/email-golfer';

let failed = 0;
const check = (label: string, ok: boolean, extra?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && extra !== undefined ? `  ${JSON.stringify(extra)}` : ''}`); if (!ok) failed++; };
const read = (f: string) => readFileSync(f, 'utf8');

// ---------- The box ----------
const box = read('src/components/ui/CodeInput.tsx');
check('the box is one input marked one-time-code', box.includes('autoComplete="one-time-code"') && (box.match(/<input\b/g) || []).length === 1);
check('numeric keypad and pattern for a 6-digit code', box.includes(`inputMode={app ? 'text' : 'numeric'}`) && box.includes(`pattern={app ? '[0-9A-Za-z\\\\-]*' : '[0-9]*'}`));
check('Enter key reads Done, no autocorrect or capitals', box.includes('enterKeyHint="done"') && box.includes('autoCorrect="off"') && box.includes('autoCapitalize="off"'));
check('a stable name (the id unless the page names it)', box.includes('name={name ?? id}'));
check('no maxLength: a fill like "123 456" is cleaned, not cut by the browser', !/maxLength=/.test(box));
check('sends once through the gate, after the page has the value', box.includes('gate.current.offer(value, complete, busy)'));
check('requestSubmit only where the browser has it (Safari < 16 does not; the button remains)', box.includes("if (f && typeof f.requestSubmit === 'function') f.requestSubmit();") && !/form\?\.requestSubmit\(/.test(box));
// The app pattern must be valid under the v flag browsers use for pattern= (a bare "-" in a class is not).
check('the app pattern compiles under the v flag', (() => { const m = box.match(/pattern=\{app \? '([^']+)'/); if (!m) return false; const src = m[1].replace(/\\\\/g, '\\'); try { new RegExp(`^(?:${src})$`, 'v'); return new RegExp(`^(?:${src})$`, 'v').test('abcd-2345'); } catch { return false; } })());
check('WebOTP is feature-detected and aborted when the box goes away', box.includes("'OTPCredential' in window") && box.includes("transport: ['sms']") && box.includes('return () => ac.abort()'));

// ---------- Every code box uses it ----------
const boxes: { file: string; id: string; kind?: string; webOtp?: boolean }[] = [
  { file: 'src/app/dashboard/2fa/page.tsx', id: 'tfa-code', webOtp: true },          // course dashboard sign-in code (email or text)
  { file: 'src/app/admin/cam/CamSignIn.tsx', id: 'cam-code' },                      // owner: emailed code or authenticator / recovery code
  { file: 'src/components/admin/StepUpDialog.tsx', id: 'step-up-code', kind: 'app' }, // owner "Confirm it's you"
  { file: 'src/components/admin/OwnerTwoFactorCard.tsx', id: 'tf-code' },           // owner authenticator set-up
  { file: 'src/app/courses/[slug]/login/LoginClient.tsx', id: 'li-code' },          // member log-in code on a course page
  { file: 'src/app/for-courses/ForCoursesContent.tsx', id: 'signin-code' },         // "is this your course?" code on the sign-up form
  { file: 'src/components/dashboard/setup/SetupPassword.tsx', id: 'setup-code' },   // the setup link's emailed code (SETUP-LINK-CODE)
  { file: 'src/app/events/[id]/pay/FindMe.tsx', id: 'ep-code' },                    // the players' pay link's emailed code (#750)
];
for (const b of boxes) {
  const src = read(b.file);
  check(`${b.file}: #${b.id} is the shared CodeInput`, src.includes(`<CodeInput id="${b.id}"`) || new RegExp(`<CodeInput\\s+id="${b.id}"`).test(src));
  check(`${b.file}: no bare one-time-code input left`, !/<input[^>]*one-time-code/.test(src));
  if (b.kind) check(`${b.file}: #${b.id} takes a recovery code too`, src.includes(`kind="${b.kind}"`));
  if (b.webOtp) check(`${b.file}: #${b.id} reads a texted code (WebOTP)`, new RegExp(`<CodeInput id="${b.id}"[^>]*webOtp`).test(src));
  check(`${b.file}: the page's own button stays`, /type="submit"|onClick=\{(confirmCode|verifySigninCode)\}/.test(src));
}
// Each page's own guard: a second send while one is on its way is refused before anything is sent.
const guards: [string, string, RegExp][] = [
  ['src/app/dashboard/2fa/page.tsx', 'inFlight', /if \(inFlight\.current\) return;[\s\S]{0,200}inFlight\.current = true;[\s\S]*?fetch\('\/api\/auth\/2fa\/verify'/],
  ['src/app/admin/cam/CamSignIn.tsx', 'verifying', /if \(verifying\.current\) return;\s*verifying\.current = true;[\s\S]*?post\(\{ step: 'verify'/],
  ['src/components/admin/StepUpDialog.tsx', 'checking', /if \(checking\.current[^\n]*\) return;\s*checking\.current = true;[\s\S]*?post\(\{ code \}\)/],
  ['src/components/admin/OwnerTwoFactorCard.tsx', 'confirming', /if \(!setup \|\| confirming\.current\) return;\s*confirming\.current = true;[\s\S]*?action: 'confirm'/],
  ['src/app/courses/[slug]/login/LoginClient.tsx', 'verifying', /if \(verifying\.current\) return;[\s\S]*?verifying\.current = true;[\s\S]*?verify-code/],
  ['src/app/for-courses/ForCoursesContent.tsx', 'signinChecking', /if \(signinChecking\.current\) return;\s*signinChecking\.current = true;[\s\S]*?signin-verify/],
  ['src/app/events/[id]/pay/FindMe.tsx', 'verifying', /if \(verifying\.current\) return;[\s\S]*?verifying\.current = true;[\s\S]*?event-players-pay/],
];
for (const [file, ref, re] of guards) {
  const src = read(file);
  check(`${file}: the ${ref} guard ref exists`, new RegExp(`const ${ref} = useRef\\(false\\)`).test(src));
  check(`${file}: ${ref} is checked and set before the code is sent`, re.test(src));
}
check('the owner sign-in takes an authenticator or recovery code once it asks for the app', read('src/app/admin/cam/CamSignIn.tsx').includes(`kind={method === 'totp' ? 'app' : 'digits'}`));
// Nothing else in the app asks for a one-time code by hand.
const stray = execSync(`grep -rlE 'autoComplete="one-time-code"' src --include=*.tsx || true`).toString().trim().split('\n').filter(Boolean);
check('one-time-code appears only in the shared box', stray.length === 1 && stray[0] === 'src/components/ui/CodeInput.tsx', stray);

// ---------- What counts as whole ----------
check('six digits typed: whole', JSON.stringify(cleanCode('482915')) === JSON.stringify({ value: '482915', complete: true }));
check('filled with a space ("482 915"): whole', JSON.stringify(cleanCode('482 915')) === JSON.stringify({ value: '482915', complete: true }));
check('part of a code: shown, not whole', JSON.stringify(cleanCode('4829')) === JSON.stringify({ value: '4829', complete: false }));
check('a paste with too many digits: cut to six but never whole', JSON.stringify(cleanCode('4829151')) === JSON.stringify({ value: '482915', complete: false }));
check('letters are dropped from a digits box', cleanCode('48a29b15').value === '482915');
check('app box: six digits are whole', cleanCode('123456', 'app').complete);
check('app box: a recovery code is kept, never sent by itself', JSON.stringify(cleanCode('abcd-2345', 'app')) === JSON.stringify({ value: 'abcd-2345', complete: false }));
check('app box: a long paste is cut and not whole', cleanCode('1234567890', 'app').complete === false && cleanCode('1234567890', 'app').value === '123456789');

// ---------- Sending once ----------
{
  const g = autoSubmitGate();
  check('a whole code is sent', g.offer('482915', true, false) === true);
  check('the same code is not sent again (re-render, error shown)', g.offer('482915', true, false) === false);
  check('nor when a check is on its way', g.offer('482915', true, true) === false);
  check('a part code is never sent', g.offer('48291', false, false) === false);
  check('after an edit the same code can be sent again', g.offer('482915', true, false) === true);
  const h = autoSubmitGate();
  check('busy first: not sent, and sent once busy ends', h.offer('111111', true, true) === false && h.offer('111111', true, false) === true && h.offer('111111', true, false) === false);
  const k = autoSubmitGate();
  check('a different whole code (a fresh fill) is sent', k.offer('111111', true, false) && k.offer('222222', true, false));
}

// ---------- Texts ----------
check('domain-bound line: "@greenreserve.app #<code>" in production', domainBoundLine('482915', 'https://greenreserve.app') === '@greenreserve.app #482915');
check('domain-bound line: the host only (no scheme, port or path)', domainBoundLine('1', 'http://localhost:3000/x') === '@localhost #1');
check('domain-bound line: a bad setting keeps the live host', domainBoundLine('1', 'not a url') === '@greenreserve.app #1');
const sms = staffCodeText('482915');
const lines = sms.split('\n');
check('the staff code text ends with the domain-bound line', lines.length === 2 && lines[1] === domainBoundLine('482915'), sms);
check('the domain-bound line uses the configured public URL', read('src/lib/code-input.ts').includes('process.env.NEXT_PUBLIC_URL'));
// The only code that goes out by text is the staff sign-in code (lib/twilio sendSmsOtp); every other sendSms() carries no code.
const twilio = read('src/lib/twilio.ts');
check('sendSmsOtp builds its body with staffCodeText', twilio.includes('body: staffCodeText(code),'));
const smsCallers = execSync(`grep -rlE 'sendSms(Otp)?\\(' src --include=*.ts --include=*.tsx || true`).toString().trim().split('\n').filter(Boolean);
check('sendSmsOtp is called only by the dashboard two-factor code', execSync(`grep -rlE 'sendSmsOtp\\(' src || true`).toString().trim().split('\n').filter(f => f && f !== 'src/lib/twilio.ts').join() === 'src/lib/two-factor.ts');
check('no sendSms() body mentions a code', smsCallers.filter(f => f !== 'src/lib/twilio.ts').every(f => !/sendSms\([^;]*\b(code|Code)\b[^;]*\)/.test(read(f).replace(/kind: '[^']*'/g, ''))), smsCallers);

// ---------- Emails ----------
const emails = [
  ['dashboard sign-in code', twoFactorCodeEmail({ code: '482915' })],
  ['admin and owner code', adminTwoFactorEmail({ code: '482915' })],
  ['sign-up form code', inquirySigninCodeEmail({ courseName: 'Maple Run', code: '482915' })],
  ['setup link code', setupLinkCodeEmail({ code: '482915' })],
  ['member log-in code', memberLoginCodeEmail({ courseName: 'Maple Run', code: '482915' }, { name: 'Maple Run' } as Parameters<typeof memberLoginCodeEmail>[1])],
  ['event pay code', eventPayCodeEmail({ courseName: 'Maple Run', eventName: 'Turkey Shoot', code: '482915' }, { name: 'Maple Run' } as Parameters<typeof eventPayCodeEmail>[1])],
] as const;
for (const [name, e] of emails) {
  check(`${name} email: the code on its own line in the text part`, e.text.split('\n').includes('482915'));
  check(`${name} email: the code alone in its own block in the HTML`, />482915<\/div>/.test(e.html));
}
// SETUP-LINK-CODE (Cam 2026-12-07): the subject mail apps read the code from.
check('setup link code email: the subject is "Your GreenReserve code: 482915"', setupLinkCodeEmail({ code: '482915' }).subject === 'Your GreenReserve code: 482915');

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
