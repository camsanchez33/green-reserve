// Settings → Team (Cam approved the mockup 2026-11-16, lanes/admin.md "Approved, to build: Settings → Team").
// Pins the page's helpers and the behaviour the re-skin must keep. Run: npx tsx scripts/admin-team-test.ts
import { readFileSync } from 'fs';
import { ROLES, roleLabel, initials, areasText, toggleArea, whenSignedIn, statusOf, linkLive, whenUntil, passwordLine, noPassword, setupAction, addProblem, TEAM_WORDS } from '../src/app/admin/employees/logic';
import { ALL_AREAS } from '../src/lib/admin-areas';
import { ADMIN_TEAM_ROLES, adminSetupParts, areasSentence, adminSignInPath, SETUP_LINK_HOURS, SETUP_LINK_TTL, RESET_LINK_HOURS, RESET_LINK_TTL } from '../src/lib/admin-team-words';
import { readCheck, formIntro, deadEnd, whyRefused } from '../src/app/admin/set-password/words';
import { readNewPerson, emailTaken, NO_INBOX, LINKS_PER_PERSON_PER_HOUR, ADDS_PER_OWNER_PER_HOUR, isGivenRole, PICK_A_ROLE } from '../src/lib/admin-team';
import { removedAdminEmail, isRemovedAdmin, NOT_REMOVED } from '../src/lib/admin-removed';
import { REASON_ACTIONS, ACTION_LABELS } from '../src/lib/admin-audit';

let failed = 0;
const check = (name: string, ok: boolean, got?: unknown) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || got === undefined ? '' : `  got: ${JSON.stringify(got)}`}`); if (!ok) failed++; };

const now = new Date(2026, 10, 16, 12, 0);
const at = (y: number, m: number, d: number, h = 8, mi = 2) => new Date(y, m, d, h, mi).toISOString();

check('three role tiles: Manager, Support, Viewer', ROLES.map(r => r.value).join() === 'manager,support,viewer');
check('role labels, owner included', roleLabel('owner') === 'Owner' && roleLabel('viewer') === 'Viewer' && roleLabel('odd') === 'odd');
check('initials', initials('Cam Sanchez') === 'CS' && initials('  jordan  ') === 'J' && initials('') === '?', initials('  jordan  '));
check('areas: owner, never set, none, every, some', areasText({ role: 'owner', areas: null }) === 'Everything'
  && areasText({ role: 'support', areas: null }) === 'Everything their role reaches'
  && areasText({ role: 'support', areas: [] }) === 'Only Home and My profile'
  && areasText({ role: 'manager', areas: [...ALL_AREAS] }) === 'Every area'
  && areasText({ role: 'support', areas: ['courses', 'messages'] }) === 'Courses, Messages');
check('toggling keeps catalog order', toggleArea(['messages'], 'pipeline', true).join() === 'pipeline,messages' && toggleArea(['pipeline', 'messages'], 'pipeline', false).join() === 'messages');
check('signed in: today, yesterday, this year, another year', whenSignedIn(at(2026, 10, 16), now) === 'today, 8:02 AM'
  && whenSignedIn(at(2026, 10, 15, 16, 12), now) === 'yesterday, 4:12 PM' && whenSignedIn(at(2026, 9, 2), now) === 'Oct 2'
  && whenSignedIn(at(2025, 11, 31), now) === 'Dec 31, 2025' && whenSignedIn('junk', now) === '', whenSignedIn(at(2026, 10, 15, 16, 12), now));
check('status: green signed in, amber never, grey off', statusOf({ active: true, lastLoginAt: at(2026, 10, 16) }, now).tone === 'ok'
  && statusOf({ active: true, lastLoginAt: null }, now).row === 'Never signed in' && statusOf({ active: true, lastLoginAt: null }, now).tone === 'warn'
  && statusOf({ active: false, lastLoginAt: at(2026, 10, 16) }, now).tone === 'none' && statusOf({ active: false, lastLoginAt: null }, now).row === 'Turned off'
  && statusOf({ active: true, lastLoginAt: at(2026, 10, 16) }, now).detail === 'Active · signed in today, 8:02 AM');

// ── #769 (Cam 2026-12-17): Invited is a real status; a setup email, never an on-screen password ──
const sentAt = at(2026, 10, 16, 9, 30);
const inTwoDays = new Date(2026, 10, 18, 9, 30).toISOString();
const anHourAgo = new Date(2026, 10, 16, 11, 0).toISOString();
const invited = { active: true, lastLoginAt: null, mustChangePassword: true, setupEmail: { state: 'sent' as const, at: sentAt }, linkExpiresAt: inTwoDays };
check('Invited: amber, with when the email went', statusOf(invited, now).row === 'Invited' && statusOf(invited, now).tone === 'warn'
  && statusOf(invited, now).detail === 'Invited · setup email sent today, 9:30 AM', statusOf(invited, now));
check('Invite expired once the link has run out (red), still saying when it went', statusOf({ ...invited, linkExpiresAt: anHourAgo }, now).row === 'Invite expired'
  && statusOf({ ...invited, linkExpiresAt: anHourAgo }, now).tone === 'bad' && statusOf({ ...invited, linkExpiresAt: anHourAgo }, now).detail === 'Invite expired · setup email sent today, 9:30 AM');
// A link that was ended (a turn-off, or a reset that sent no email) is not "expired": no link is out.
const ended = statusOf({ ...invited, linkExpiresAt: null }, now);
check('a link that was ended, not run out, never reads "expired": no link is out (red), with when the last email went', ended.row === 'No link out' && ended.tone === 'bad'
  && ended.detail === 'No setup link is out · last email sent today, 9:30 AM' && !/expired/i.test(JSON.stringify(ended))
  && passwordLine({ ...invited, linkExpiresAt: null }, now) === 'Not set yet · no link is out. Send the setup email again.', ended);
check('a setup email that did not send says so (red), never Invited', statusOf({ ...invited, setupEmail: { state: 'failed', at: sentAt } }, now).row === 'Setup email did not send'
  && statusOf({ ...invited, setupEmail: { state: 'failed', at: sentAt } }, now).tone === 'bad');
check('once they set their password they are no longer Invited', statusOf({ ...invited, mustChangePassword: false }, now).row === 'Never signed in'
  && statusOf({ ...invited, mustChangePassword: false, lastLoginAt: at(2026, 10, 16) }, now).tone === 'ok');
check('an older login with a temporary password (no setup email on record) reads as before', statusOf({ active: true, lastLoginAt: null, mustChangePassword: true, setupEmail: null, linkExpiresAt: null }, now).row === 'Never signed in');
check('turned off wins over Invited', statusOf({ ...invited, active: false }, now).row === 'Turned off');
check('link live: only a time still ahead', linkLive({ linkExpiresAt: inTwoDays }, now) && !linkLive({ linkExpiresAt: anHourAgo }, now) && !linkLive({ linkExpiresAt: null }, now) && !linkLive({ linkExpiresAt: 'junk' }, now));
check('until: today, tomorrow, a date', whenUntil(new Date(2026, 10, 16, 15, 2).toISOString(), now) === 'today, 3:02 PM'
  && whenUntil(new Date(2026, 10, 17, 15, 2).toISOString(), now) === 'tomorrow, 3:02 PM' && whenUntil(inTwoDays, now) === 'Nov 18, 9:30 AM' && whenUntil('junk', now) === '', whenUntil(inTwoDays, now));
check('the Password line says where their link stands', passwordLine(invited, now) === 'Not set yet · their link works until Nov 18, 9:30 AM'
  && passwordLine({ ...invited, linkExpiresAt: anHourAgo }, now) === 'Not set yet · their link has expired'
  && passwordLine({ setupEmail: null, linkExpiresAt: null }, now) === 'Hasn’t set their own yet', passwordLine(invited, now));
// A reset with no password set since (the owner's list only): where the link stands and what sends one.
const wasReset = (email: 'sent' | 'failed' | 'off' | 'capped', linkUntil: string | null, active = true) => ({ active, mustChangePassword: false, setupEmail: null, linkExpiresAt: null, passwordReset: { email, at: sentAt, linkUntil } });
check('the Password line after a reset: the link, or that none reached them and what sends one', passwordLine(wasReset('sent', new Date(2026, 10, 16, 12, 40).toISOString()), now) === 'Reset · their link works until today, 12:40 PM'
  && passwordLine(wasReset('sent', anHourAgo), now) === 'Reset · their link no longer works. Reset password sends a new one.'
  && passwordLine(wasReset('sent', null), now) === 'Reset · their link no longer works. Reset password sends a new one.'
  && ['failed', 'off', 'capped'].every(e => passwordLine(wasReset(e as 'off', null), now) === 'Reset · no link has reached them. Reset password sends one.'), passwordLine(wasReset('sent', anHourAgo), now));
check('…turned off: no link is out, and it says what to do once they are back on', passwordLine(wasReset('off', null, false), now) === 'Reset · no link is out. After you turn them back on, Reset password sends one.'
  && passwordLine({ ...invited, active: false }, now) === 'Not set yet · no link is out. After you turn them back on, send the setup email.');
check('…and nothing for someone with a password of their own', passwordLine({ active: true, mustChangePassword: false, setupEmail: null, linkExpiresAt: null, passwordReset: null }, now) === ''
  && !noPassword({ mustChangePassword: false, passwordReset: null }) && !noPassword({ mustChangePassword: false }) && noPassword({ mustChangePassword: true }) && noPassword(wasReset('off', null)));
check('turning someone back on says truthfully whether they can sign in', TEAM_WORDS.turnOnAsk({ mustChangePassword: false }) === 'They can sign in again with their own password.'
  && /can’t sign in until they get a link\. Use Reset password/.test(TEAM_WORDS.turnOnAsk(wasReset('off', null))) && /Send them the setup email/.test(TEAM_WORDS.turnOnAsk({ mustChangePassword: true }))
  && TEAM_WORDS.turnedOn({ mustChangePassword: false }) === 'Turned back on.' && /Use Reset password to send them a link/.test(TEAM_WORDS.turnedOn(wasReset('off', null))) && /Send them the setup email/.test(TEAM_WORDS.turnedOn({ mustChangePassword: true })));
check('a reset of someone turned off says no email goes, before and after', /stops working now/.test(TEAM_WORDS.resetOffAsk('Jo').body) && /No email goes out while they’re turned off/.test(TEAM_WORDS.resetOffAsk('Jo').body)
  && TEAM_WORDS.resetOff('Jo') === 'Jo’s password no longer works. No email was sent: they’re turned off.');
check('the setup action says "again" only when one is on record', setupAction({ setupEmail: null }) === 'Send setup email' && setupAction(invited) === 'Send setup email again');
check('the outcome is said truthfully', TEAM_WORDS.added('Jo Park') === 'Jo Park was added' && TEAM_WORDS.addedSent('jo@x.test').startsWith('Setup email sent to jo@x.test.')
  && TEAM_WORDS.addedNotSent('jo@x.test').startsWith('The setup email to jo@x.test did not send.') && TEAM_WORDS.setupSent('jo@x.test') === 'Setup email sent to jo@x.test.');
check('reset says a link is emailed and the old password stops (no temporary password)', /link/.test(TEAM_WORDS.resetAsk('Jo').body) && /1 hour/.test(TEAM_WORDS.resetAsk('Jo').body) && !/one-time|temporary/i.test(JSON.stringify([TEAM_WORDS.resetAsk('Jo'), TEAM_WORDS.resetSent('a@b.c')])));
check('sending the setup email says any older link or temporary password stops working', /Any older link or temporary password stops working now\./.test(TEAM_WORDS.setupAsk('Jo').body) && /48 hours/.test(TEAM_WORDS.setupAsk('Jo').body));

// Input is checked, the same on the dialog and on the server.
check('add: name and email required', addProblem({ name: ' ', email: 'a@b.co', areas: ['money'] }) === 'Add their name and email.' && addProblem({ name: 'Jo', email: '', areas: ['money'] }) === 'Add their name and email.');
check('add: a well-formed email', ['jo', 'jo@', 'jo@x', 'jo x@y.co', 'jo@@y.co'].every(e => addProblem({ name: 'Jo', email: e, areas: ['money'] }) === 'That email doesn’t look right.') && addProblem({ name: 'Jo', email: '  Jo@Y.co ', areas: ['money'] }) === '');
check('add: at least one area', addProblem({ name: 'Jo', email: 'jo@y.co', areas: [] }) === 'Tick at least one area they can open.');
const np = readNewPerson({ name: '  Jo   Park ', email: '  Jo.Park@Example.TEST ', role: 'viewer', areas: ['messages', 'pipeline', 'casino', 'messages'] });
check('server: name tidied, email trimmed and lowercased, areas known-only in catalog order', np.ok && np.person.name === 'Jo Park' && np.person.email === 'jo.park@example.test' && np.person.role === 'viewer' && np.person.areas?.join() === 'pipeline,messages', np);
check('server: the same refusals as the dialog', [{ email: 'a@b.co', role: 'support' }, { name: 'Jo', role: 'support' }, { name: 'Jo', email: 'nope', role: 'support' }, { name: 'Jo', email: 'a@b.co', role: 'support', areas: [] }, null, 'x', { name: 5, email: {} }].every(b => !readNewPerson(b).ok)
  && (readNewPerson({ name: 'Jo', email: 'nope', role: 'support' }) as { error: string }).error === 'That email doesn’t look right.' && (readNewPerson({ name: 'Jo', email: 'a@b.co', role: 'support', areas: [] }) as { error: string }).error === 'Tick at least one area they can open.');
check('server: no area list sent = every area, as before', (() => { const r = readNewPerson({ name: 'Jo', email: 'a@b.co', role: 'support' }); return r.ok && r.person.areas === null && r.person.role === 'support'; })());
check('server: only the three roles can be given: never owner, never a default', ['manager', 'support', 'viewer'].every(role => readNewPerson({ name: 'Jo', email: 'a@b.co', role }).ok)
  && ['owner', 'Owner', 'admin', '', undefined, null, 5, ['manager']].every(role => (readNewPerson({ name: 'Jo', email: 'a@b.co', role }) as { error?: string }).error === 'Pick a role: Manager, Support or Viewer.'));
check('server: an address with no inbox is refused, so nothing reads "sent" that never went', (readNewPerson({ name: 'Jo', email: 'Walkin-1@NoEmail.GreenReserve.app', role: 'support' }) as { error?: string }).error === NO_INBOX && /no inbox/.test(NO_INBOX));
check('an address that already has a login gets a clear message', emailTaken('jo@x.test') === 'jo@x.test already has an admin login. Find them on Team, or use another address.');

// The setup email's words: one source for the tiles, the preview and the email.
check('the tiles and the email read one role list', ROLES === ADMIN_TEAM_ROLES);
const parts = adminSetupParts({ personName: 'Jo Park', personEmail: 'jo@x.test', ownerName: 'Cam Sanchez', role: 'manager', areas: ['courses', 'money', 'pipeline'] }, 'https://greenreserve.app');
const rowOf = (l: string) => parts.rows.find(r => r.label === l)?.value;
check('setup email: who added them, the role in the tile’s words, the areas, where to sign in, how long the link works',
  parts.subject === 'Cam added you to the GreenReserve admin' && rowOf('Added by') === 'Cam Sanchez' && rowOf('Your role') === 'Manager'
  && rowOf('A Manager login') === ROLES[0].desc && rowOf('You can open') === 'Pipeline, Courses and Money' && rowOf('Sign in at') === 'greenreserve.app/admin'
  && rowOf('Link works for') === '48 hours, once' && parts.intro.includes('sign in at greenreserve.app/admin with this email address (jo@x.test)') && parts.button === 'Set your password', parts);
check('setup email: areas in words', areasSentence('support', null) === 'Every area your role reaches' && areasSentence('support', [...ALL_AREAS]) === 'Every area'
  && areasSentence('support', ['money']) === 'Money' && areasSentence('support', []) === 'Home and your own profile only' && areasSentence('owner', []) === 'Everything');
// A Viewer's role stops at Pipeline and the Courses list: the areas line never names anything else ticked for them.
check('setup email: a Viewer is told only what a Viewer can open', areasSentence('viewer', null) === 'Pipeline and the Courses list' && areasSentence('viewer', [...ALL_AREAS]) === 'Pipeline and the Courses list'
  && areasSentence('viewer', ['pipeline', 'money', 'messages']) === 'Pipeline' && areasSentence('viewer', ['courses', 'golfers']) === 'The Courses list' && areasSentence('viewer', ['money']) === 'Home and your own profile only');
const viewerParts = adminSetupParts({ personName: 'Sam Lee', personEmail: 'sam@x.test', ownerName: 'Cam Sanchez', role: 'viewer', areas: ['pipeline', 'money', 'messages'] }, 'https://greenreserve.app');
check('…so the role line and the areas line agree', viewerParts.rows.find(r => r.label === 'A Viewer login')?.value === 'Read-only, and only Pipeline and the Courses list.' && viewerParts.rows.find(r => r.label === 'You can open')?.value === 'Pipeline'
  && !/Money|Messages/.test(JSON.stringify(viewerParts)), viewerParts.rows);
check('setup email: no owner name still reads', adminSetupParts({ personName: '', personEmail: 'a@b.co', ownerName: ' ', role: 'viewer', areas: null }, 'https://greenreserve.app').subject === 'The owner added you to the GreenReserve admin');
check('an owner is pointed at the owner’s door, everyone else at /admin', adminSignInPath('owner') === '/admin/cam' && adminSignInPath('support') === '/admin');
check('setup link 48 hours, reset link 1 hour, 5 of each per person per hour, 20 adds per owner per hour', SETUP_LINK_HOURS === 48 && SETUP_LINK_TTL === '48h' && RESET_LINK_HOURS === 1 && RESET_LINK_TTL === '1h' && LINKS_PER_PERSON_PER_HOUR === 5 && ADDS_PER_OWNER_PER_HOUR === 20);
check('sending the setup email again is audited by name; create and reset still need a reason', !!ACTION_LABELS.employee_setup_email && !REASON_ACTIONS.has('employee_setup_email') && REASON_ACTIONS.has('employee_create') && REASON_ACTIONS.has('employee_reset_password'));

// The set-password page: a welcome for a new person; an expired or used link says so and who to ask.
const okSetup = readCheck({ ok: true, kind: 'setup', firstName: 'Jo', email: 'jo@x.test', signInPath: '/admin' });
check('set-password: a setup link greets by name and says what happens next', formIntro(okSetup, 'greenreserve.app').title === 'Welcome, Jo'
  && formIntro(okSetup, 'greenreserve.app').body.includes('Next you’ll sign in at greenreserve.app/admin with jo@x.test.'));
check('set-password: any other link reads as before', formIntro(readCheck({ ok: true, kind: null, firstName: 'Jo', email: 'j@x.t', signInPath: '/admin' }), 'x').title === 'Set your password'
  && formIntro({ state: 'unknown' }, 'x').title === 'Set your password' && formIntro(readCheck({ ok: true, kind: 'owner_reset' }), 'x').title === 'Set a new password');
check('set-password: an expired setup link says so and to ask for it again', deadEnd('expired', 'setup').title === 'This setup link has expired' && /Ask the person who added you to send it again/.test(deadEnd('expired', 'setup').body));
check('set-password: a used setup link says so, offers sign-in, and to ask again', deadEnd('used', 'setup').title === 'This setup link was already used' && deadEnd('used', 'setup').signIn && /ask the person who added you to send it again/.test(deadEnd('used', 'setup').body));
check('set-password: other dead links offer a new link (no dead end)', deadEnd('expired', null).newLink && deadEnd('used', 'owner_reset').newLink && deadEnd('bad', null).newLink && deadEnd('off', 'setup').title === 'This login is turned off');
check('set-password: an answer it can’t read falls back to the plain form', readCheck(null).state === 'unknown' && readCheck({ ok: false, why: 'odd' }).state === 'unknown' && readCheck({ ok: false, why: 'used', kind: 'setup' }).state === 'dead');
check('set-password: a refusal at the door is named', whyRefused(400, 'Token expired') === 'expired' && whyRefused(400, 'Token already used or invalid') === 'used' && whyRefused(403, 'This account has been deactivated — contact an owner to have it re-enabled.') === 'off' && whyRefused(400, 'Password must be longer') === null);
check('set-password: a 403 from anything but the door’s own "deactivated" is not called turned off', whyRefused(403, 'x') === null && whyRefused(403, 'Forbidden') === null && whyRefused(403, undefined) === null);

const page = readFileSync('src/app/admin/employees/page.tsx', 'utf8');
const dlg = readFileSync('src/app/admin/employees/TeamDialogs.tsx', 'utf8');
const route = readFileSync('src/app/api/admin/employees/route.ts', 'utf8');
const preview = readFileSync('src/app/api/admin/employees/preview/route.ts', 'utf8');
const lib = readFileSync('src/lib/admin-team.ts', 'utf8');
const setPage = readFileSync('src/app/admin/set-password/page.tsx', 'utf8');
check('list: same GET through adminFetch', /adminFetch<Admin\[\]>\('\/api\/admin\/employees'/.test(page));
check('changes: PATCH through stepUpFetch (step-up and reason as before)', /stepUpFetch\('\/api\/admin\/employees', \{ method: 'PATCH'/.test(page));
check('add: POST through stepUpFetch with the name, email, role and areas the email was drawn for', /stepUpFetch\('\/api\/admin\/employees', \{ method: 'POST', headers: JSON_POST, body: JSON\.stringify\(review\.draft\) \}\)/.test(dlg)
  && /const draft: Draft = \{ name: name\.trim\(\), email: email\.trim\(\)\.toLowerCase\(\), role, areas \};/.test(dlg));
check('add: the fields are checked before the email is drawn (name, email, at least one area)', /const problem = addProblem\(\{ name, email, areas \}\);\s*if \(problem\) \{ setError\(problem\); return; \}/.test(dlg));
check('add: the owner sees the email (to, from, subject, body) before the final button, drawn by the server', /fetch\('\/api\/admin\/employees\/preview'/.test(dlg) && /<dt>To<\/dt>/.test(dlg) && /<dt>From<\/dt>/.test(dlg) && /<dt>Subject<\/dt>/.test(dlg)
  && /<iframe title="The setup email" sandbox="" srcDoc=\{m\.html\}/.test(dlg) && dlg.indexOf('<iframe') < dlg.indexOf("'Add and send'}"));
check('add: the final button reads "Add and send"', />\{busy \? 'Adding…' : 'Add and send'\}<\/button>/.test(dlg));
check('add: the preview is the send’s own builder', /setupEmailPreview\(session, read\.person\)/.test(preview) && /adminSetupEmailPreview\(setupInput\(session, p\)\)/.test(lib) && /sendAdminSetupEmail\(\{ \.\.\.setupInput\(session, p\), setupLink: link\.url \}\)/.test(lib));
check('add: the outcome is said either way, with Send again when the email did not go', /TEAM_WORDS\.addedSent\(done\.email\)/.test(dlg) && /TEAM_WORDS\.addedNotSent\(done\.email\)/.test(dlg) && /\{!done\.sent && <button[^>]*onClick=\{sendAgain\}/.test(dlg)
  && /JSON\.stringify\(\{ id: done\.id, action: 'setup_email' \}\)/.test(dlg));
check('no password is shown, returned or copied anywhere', !/tempPassword|TempPassword|CopyLink|one-time password/i.test(page + dlg) && !/tempPassword|genTempPassword/.test(route + preview + lib));
check('same PATCH bodies: role, areas, active, reset; plus the setup email', /\{ role \}/.test(page) && /\{ action: 'areas', areas: editing\.areas \}/.test(page) && /\{ active: !admin\.active \}/.test(page) && /\{ action: 'reset_password' \}/.test(page) && /\{ action: 'setup_email' \}/.test(page));
check('reset, the setup email and turn off/on confirm first; no areas asks too', /resetPassword[\s\S]*?await ask\(/.test(page) && /sendSetup[\s\S]*?await ask\(/.test(page) && /toggleActive[\s\S]*?await ask\(/.test(page) && /editing\.areas\.length === 0 && !\(await ask\(/.test(page));
check('the owner edits anyone but themselves; areas never for an owner', /const canEdit = isOwner && !me;/.test(page) && /const canAreas = canEdit && a\.role !== 'owner';/.test(page));
check('setup email only for someone on who has not set a password; reset for anyone else, turned off included; never an owner', /const canSetup = canAreas && a\.active && a\.mustChangePassword;/.test(page) && /const canReset = canAreas && !canSetup;/.test(page));
check('a reset of someone turned off asks in its own words and says no email went', /admin\.active \? TEAM_WORDS\.resetAsk\(admin\.name\) : TEAM_WORDS\.resetOffAsk\(admin\.name\)/.test(page) && /data\.sent === 'off' \? TEAM_WORDS\.resetOff\(admin\.name\)/.test(page));
check('turning back on asks and answers by whether they have a password', /TEAM_WORDS\.turnOnAsk\(admin\)/.test(page) && /TEAM_WORDS\.turnedOn\(admin\)/.test(page));
check('plus and actions only for the owner (a manager reads)', /\{isOwner && <button type="button" className=\{s\.plus\}/.test(page) && /\{isOwner && \(\s*<div className=\{s\.acts\}>/.test(page));
check('audit link per person', /href=\{`\/admin\/audit\?admin=\$\{a\.id\}`\}/.test(page));
check('a Password line while they have no password of their own (never set, or reset)', /noPassword\(a\) && <div className=\{s\.kv\}><span>Password<\/span><b>\{passwordLine\(a\)\}<\/b><\/div>/.test(page));
check('add: a click outside on the email step goes back to the fields, never losing them', /<Scrim onDismiss=\{\(\) => \{ if \(done\) return; if \(review\) \{ setReview\(null\); setError\(''\); \} else onClose\(\); \}\} busy=\{busy\} \/>/.test(dlg));
check('no browser confirm boxes', !/[^.\w]confirm\(/.test(page) && !/[^.\w]confirm\(/.test(dlg));
check('status dots, not pills: a red dot for a problem', /t === 'bad' \? s\.bad/.test(page));

// The route's rules (the behaviour itself is in scripts/admin-team-db-test.ts).
const fnOf = (name: string) => route.slice(route.indexOf(`export async function ${name}(`), route.indexOf('\nexport async function ', route.indexOf(`export async function ${name}(`) + 1) > 0 ? route.indexOf('\nexport async function ', route.indexOf(`export async function ${name}(`) + 1) : route.indexOf('\ntype SetupTarget'));
for (const m of ['POST', 'PATCH']) check(`${m}: owner only, then step-up, before anything is read`, /requireRole\(session, OWNER_ONLY\)[\s\S]*?stepUpRequired\(session\)[\s\S]*?await req\.json\(\)/.test(fnOf(m)));
check('POST: reason required; the account gets a password nobody knows, and passwordChangedAt with it', /needReason\('employee_create', body\)/.test(fnOf('POST')) && /const passwordHash = await unusablePasswordHash\(\);/.test(fnOf('POST')) && /passwordHash,\s*passwordChangedAt: new Date\(\),/.test(fnOf('POST')));
check('POST: the email is awaited and its outcome audited and answered', /const \{ mail \} = await sendSetupEmail\(/.test(fnOf('POST')) && /setupEmail: mail === 'sent' \? 'sent' : 'failed'/.test(fnOf('POST')) && /emailSent: mail === 'sent'/.test(fnOf('POST')));
check('PATCH: turning someone off clears any link they were sent and ends every session they have', /if \(active !== undefined && !Boolean\(active\)\) \{ data\.setPasswordToken = null; data\.setPasswordTokenExpiry = null; data\.sessionVersion = \{ increment: 1 \}; \}/.test(fnOf('PATCH')));
check('PATCH: the owner still can’t be reset or set up from here', (fnOf('PATCH').match(/if \(target\.role === 'owner'\)/g) ?? []).length >= 3);
// The owner can always end a password; the caps hold back the email only.
const kill = lib.slice(lib.indexOf('export async function killPassword('), lib.indexOf('const setupInput'));
check('one write ends a password: the hash, its date, the lockout, the sessions and the stored link, only if the person is as read; then it is recorded',
  /where: \{ id: p\.id, \.\.\.when \}/.test(kill) && /data: \{ passwordHash, passwordChangedAt, failedLoginAttempts: 0, lockoutUntil: null, sessionVersion: \{ increment: 1 \}, setPasswordToken: link\?\.tokenHash \?\? null, setPasswordTokenExpiry: link\?\.expiry \?\? null, \.\.\.also \}/.test(kill)
  && /if \(count === 0\) return null;\s*await passwordChanged\(req, p, how\);/.test(kill));
const resetPart = route.slice(route.indexOf("if (action === 'reset_password')"), route.indexOf("if (action === 'areas')"));
const againPart = route.slice(route.indexOf('async function setupEmailAgain('));
check('PATCH reset: turned off → the kill with no link and no email; else the kill carries the link, cap or no cap', /if \(!target\.active\) \{\s*const passwordAt = await killPassword\(req, target, \{ active: false \}, null,/.test(resetPart)
  && !/sendResetLink|sendSetupEmail|setupEmailAgain/.test(resetPart.slice(resetPart.indexOf('if (!target.active)'), resetPart.indexOf('// Never set a password')))
  && /const allowed = await mayEmail\('reset', target\.id\);\s*const link = allowed \? await mintSetPasswordLink\(target, 'owner_reset'\) : null;\s*const passwordAt = await killPassword\(req, target, \{ active: true, mustChangePassword: false \}, link,/.test(resetPart)
  && resetPart.indexOf('await killPassword(req, target, { active: true') < resetPart.indexOf('await sendResetLink('));
check('PATCH: the setup email again ends the password in the write that stores its link; over the cap it still ends it, reset or not', /sendSetupEmail\(req, session, \{[^}]*\}, \{ kill: true \}\)/.test(againPart)
  && /if \(!\(await mayEmail\('setup', target\.id\)\)\) \{\s*const passwordAt = await killPassword\(req, target, \{ active: true, mustChangePassword: true \}, null,/.test(againPart) && !/if \(!asReset\) return/.test(againPart)
  && /passwordAt = await killPassword\(req, p, still, link, /.test(lib) && /\{ kill: false \}/.test(fnOf('POST')));
check('the caps use keys that fail closed, and adds are capped per owner', /rateLimit\(`send:admin-\$\{kind\}:\$\{personId\}`, LINKS_PER_PERSON_PER_HOUR, 3600\)/.test(lib) && /rateLimit\(`send:admin-add:\$\{ownerId\}`, ADDS_PER_OWNER_PER_HOUR, 3600\)/.test(lib)
  && /key\.startsWith\('send:'\)/.test(readFileSync('src/lib/rate-limit.ts', 'utf8')) && /if \(!\(await mayAdd\(session\.adminId\)\)\)/.test(fnOf('POST')) && fnOf('POST').indexOf('needReason(') < fnOf('POST').indexOf('mayAdd(') && fnOf('POST').indexOf('mayAdd(') < fnOf('POST').indexOf('.create('));
check('GET: a link time only for someone who has not set a password; the reset state only for the owner', /linkExpiresAt: a\.mustChangePassword && linkUntil \? linkUntil\.toISOString\(\) : null,/.test(fnOf('GET'))
  && /const reset = session\.role === 'owner' \? await resetStates\(/.test(fnOf('GET')) && !/passwordChangedAt: a\.|\.\.\.a,\s*passwordChangedAt/.test(fnOf('GET')));
check('an address with no inbox is never reported as sent', (lib.match(/if \(isPlaceholderEmail\(p\.email\)\) throw/g) ?? []).length === 2 && /if \(isPlaceholderEmail\(email\)\) return \{ ok: false, error: NO_INBOX \};/.test(lib));
check('the preview is owner only and saves or sends nothing', /requireRole\(session, OWNER_ONLY\)/.test(preview) && !/\.(create|update|updateMany|delete)\(|sendAdmin|sendSetupEmail/.test(preview));
check('every link sent or not sent is a security event, and so is a removal (#779)', (lib.match(/await securityEvent\(req, \{ kind: 'access_changed'/g) ?? []).length === 5);
// The sign-in doors' own writes land only while the row is as it was read, so the owner's reset always wins.
const loginRoute = readFileSync('src/app/api/admin/login/route.ts', 'utf8');
const changeRoute = readFileSync('src/app/api/admin/change-password/route.ts', 'utf8');
check('sign-in: the set-password link is stored only while the row is as read, before any sign-in is recorded; else the wrong-password answer',
  /updateMany\(\{\s*where: \{ id: admin\.id, active: true, mustChangePassword: true, passwordHash: admin\.passwordHash, sessionVersion: admin\.sessionVersion \},/.test(loginRoute)
  && /if \(count === 0\) return wrongPassword\(\);/.test(loginRoute) && /if \(!valid\) return wrongPassword\(\);/.test(loginRoute)
  && loginRoute.indexOf('if (count === 0) return wrongPassword();') < loginRoute.indexOf("kind: 'signin_ok'") && loginRoute.indexOf('if (count === 0) return wrongPassword();') < loginRoute.indexOf('lastLoginAt: new Date()')
  && !/adminUser\.update\(\{\s*where: \{ id: admin\.id \},\s*data: \{\s*setPasswordToken/.test(loginRoute));
check('change password: written only while the row holds the password just checked; else the wrong-current-password answer',
  /updateMany\(\{\s*where: \{ id: admin\.id, passwordHash: admin\.passwordHash, sessionVersion: admin\.sessionVersion \},\s*data: \{ passwordHash, passwordChangedAt: new Date\(\), sessionVersion: \{ increment: 1 \} \},/.test(changeRoute)
  && /if \(count === 0\) return wrongCurrent\(\);/.test(changeRoute) && /if \(!valid\) return wrongCurrent\(\);/.test(changeRoute) && changeRoute.indexOf('if (count === 0) return wrongCurrent();') < changeRoute.indexOf('await passwordChanged('));
check('the set-password page asks what the link is before showing a form', /fetch\('\/api\/admin\/set-password\/check'/.test(setPage) && /if \(link\.state === 'dead'\)/.test(setPage) && /formIntro\(link,/.test(setPage));

// ── #779 (Cam 2026-12-17: "need to be able to delete the employees on admin"): Remove, and roles are the three tiles ──
// (The behaviour itself is in scripts/admin-team-remove-db-test.ts.)
check('Remove asks by name, in plain words, and says what happened', JSON.stringify(TEAM_WORDS.removeAsk('Jo Park')) === JSON.stringify({ title: 'Remove Jo Park?', body: 'They can’t sign in and leave the list. What they did stays in the audit log.', ok: 'Remove' })
  && TEAM_WORDS.removed('Jo Park') === 'Jo Park was removed.');
check('Remove is a reason action with words for the Audit page', REASON_ACTIONS.has('employee_remove') && ACTION_LABELS.employee_remove === 'Remove an employee');
check('a removed address: <email>#removed:<id>, told apart from a real one, and left out of every list', removedAdminEmail('jo@t.local', 'cabc') === 'jo@t.local#removed:cabc' && isRemovedAdmin({ email: 'jo@t.local#removed:cabc' }) && !isRemovedAdmin({ email: 'jo@t.local' })
  && JSON.stringify(NOT_REMOVED) === '{"email":{"not":{"contains":"#removed:"}}}');
check('Add someone never takes an address carrying the removed mark', JSON.stringify(readNewPerson({ name: 'Jo', email: 'jo@t.local#removed:cabc', role: 'support', areas: ['messages'] })) === JSON.stringify({ ok: false, error: 'That email doesn’t look right.' }));
check('the roles Team gives are the three tiles: never owner, never a default', isGivenRole('manager') && isGivenRole('support') && isGivenRole('viewer') && !isGivenRole('owner') && !isGivenRole('admin') && !isGivenRole('') && !isGivenRole(undefined)
  && PICK_A_ROLE === 'Pick a role: Manager, Support or Viewer.' && !/safeRole|VALID_ROLES/.test(route + lib));
check('PATCH: a role that isn’t one of the three is refused with Add someone’s words, before the reason and before anything is read or written',
  /if \(role !== undefined && !isGivenRole\(role\)\) return NextResponse\.json\(\{ error: PICK_A_ROLE \}, \{ status: 400 \}\);/.test(fnOf('PATCH')) && fnOf('PATCH').indexOf('!isGivenRole(role)') < fnOf('PATCH').indexOf('needReason(')
  && fnOf('PATCH').indexOf('!isGivenRole(role)') < fnOf('PATCH').indexOf('prisma.') && /if \(role !== undefined\) data\.role = role;/.test(fnOf('PATCH')) && /if \(!isGivenRole\(b\.role\)\) return \{ ok: false, error: PICK_A_ROLE \};/.test(lib));
const del = fnOf('DELETE');
check('DELETE: owner only, then step-up, before anything is read', /requireRole\(session, OWNER_ONLY\)[\s\S]*?stepUpRequired\(session\)[\s\S]*?await bodyWithReason\(req\)/.test(del));
check('DELETE: yourself, someone gone and the owner role are refused before the reason; then the reason; then the one write',
  del.indexOf('id === session.adminId') > 0 && del.indexOf('id === session.adminId') < del.indexOf('isRemovedAdmin(target)') && del.indexOf('isRemovedAdmin(target)') < del.indexOf("target.role === 'owner'")
  && del.indexOf("target.role === 'owner'") < del.indexOf("needReason('employee_remove', body)") && del.indexOf("needReason('employee_remove', body)") < del.indexOf('await removeLogin(req, target)'));
check('DELETE: audited as employee_remove, naming the person as they were; nothing is deleted', /action: 'employee_remove', targetType: 'admin', targetId: id,/.test(del) && /before: \{ name: target\.name, email: target\.email, role: target\.role,/.test(del)
  && !/\.delete\(|\.deleteMany\(/.test(route + lib));
const rm = lib.slice(lib.indexOf('export async function removeLogin('), lib.indexOf('const setupInput'));
check('Remove is ONE write: off, address freed, password, link, lockout and sessions ended; only if the row is as read and not an owner; then recorded',
  /if \(p\.role === 'owner' \|\| isRemovedAdmin\(p\)\) return null;/.test(rm) && /await killPassword\(req, p, \{ active: p\.active, email: p\.email, role: p\.role \}, null, '[^']+', \{ email: removedAdminEmail\(p\.email, p\.id\), active: false \}\);/.test(rm)
  && /if \(!at\) return null;\s*await securityEvent\(req, \{ kind: 'access_changed', surface: 'admin', email: p\.email, accountId: p\.id, detail: 'admin login removed by the owner' \}\);/.test(rm)
  && (lib.match(/killPassword\(/g) ?? []).length === 3 && (route.match(/removedAdminEmail|active: false \}\)/g) ?? []).length === 0);
check('Team’s list leaves removed logins out; every PATCH action answers for one as for someone who never existed', /where: NOT_REMOVED,/.test(fnOf('GET')) && (fnOf('PATCH').match(/\|\| isRemovedAdmin\((target|prior)\)\) return gone\(\);/g) ?? []).length === 4
  && !/That employee no longer exists/.test(fnOf('PATCH') + del) && /where: \{ id, email: prior\.email \}, data \}/.test(fnOf('PATCH')));
check('PATCH: no write here can land on a removed row: role, on/off and areas are each conditional on the address just read, and nothing is written by id alone',
  /const \{ count \} = await prisma\.adminUser\.updateMany\(\{ where: \{ id, email: target\.email \}, data: \{ areas, areasSetAt: new Date\(\) \} \}\);\s*if \(count === 0\) return gone\(\);/.test(fnOf('PATCH'))
  && /const \{ count \} = await prisma\.adminUser\.updateMany\(\{ where: \{ id, email: prior\.email \}, data \}\);\s*if \(count === 0\) return gone\(\);/.test(fnOf('PATCH'))
  && !/adminUser\.update\(/.test(fnOf('PATCH') + del));
const door = (f: string) => readFileSync(f, 'utf8');
check('sign-in and forgot password read a removed login as no login at all', /const admin = found && !isRemovedAdmin\(found\) \? found : null;/.test(door('src/app/api/admin/login/route.ts')) && /const admin = found && !isRemovedAdmin\(found\) \? found : null;/.test(door('src/app/api/admin/forgot-password/route.ts')));
check('a set-password link for a removed login answers as for an unknown one, before "deactivated" is ever said', /if \(!admin \|\| isRemovedAdmin\(admin\)\) \{/.test(door('src/app/api/admin/set-password/route.ts'))
  && door('src/app/api/admin/set-password/route.ts').indexOf('isRemovedAdmin(admin)') < door('src/app/api/admin/set-password/route.ts').indexOf('if (!admin.active)')
  && /if \(!admin \|\| isRemovedAdmin\(admin\)\) return dead\('bad',/.test(door('src/app/api/admin/set-password/check/route.ts'))
  && door('src/app/api/admin/set-password/check/route.ts').indexOf('isRemovedAdmin(admin)') < door('src/app/api/admin/set-password/check/route.ts').indexOf('if (!admin.active)'));
check('removed logins are left out wherever admins are listed or counted', /role: \{ not: 'owner' \}, \.\.\.NOT_REMOVED \}/.test(door('src/lib/security-checklist.ts')) && /where: \{ \.\.\.where, \.\.\.NOT_REMOVED \}/.test(door('src/lib/security-events.ts'))
  && /active: true,\s*\.\.\.NOT_REMOVED,/.test(door('src/app/api/admin/search/route.ts')));
check('the Audit page’s person filter keeps a removed person, marked, and never returns an address', /admins: admins\.map\(\(\{ email, \.\.\.a \}\) => \(\{ \.\.\.a, removed: isRemovedAdmin\(\{ email \}\) \}\)\),/.test(door('src/app/api/admin/audit/route.ts'))
  && /a\.removed \? ' \(removed\)' : a\.active \? '' : ' \(off\)'/.test(door('src/app/admin/audit/page.tsx')));
check('page: Remove is a DELETE through stepUpFetch (step-up and reason as every change), confirmed first', /stepUpFetch\('\/api\/admin\/employees', \{ method: 'DELETE', headers: \{ 'Content-Type': 'application\/json' \}, body: JSON\.stringify\(\{ id: admin\.id \}\) \}\)/.test(page)
  && /async function removePerson\(admin: Admin\) \{\s*const q = TEAM_WORDS\.removeAsk\(admin\.name\);\s*if \(!\(await ask\(q\.title, q\.body, q\.ok\)\)\) return;/.test(page));
check('page: Remove is never offered for the owner role or for yourself, and only to the owner', /const canRemove = canAreas;/.test(page) && /\{canRemove && <button type="button" className=\{`\$\{s\.lnk\} \$\{s\.lnkBad\}`\} onClick=\{\(\) => removePerson\(a\)\}/.test(page)
  && page.indexOf('{canRemove && <button') > page.indexOf('{isOwner && (\n          <div className={s.acts}>'));
check('page: a refused or failed Remove is said on the person, and the list is read again either way', /if \(!res\.ok\) \{ setRowError\(r => \(\{ \.\.\.r, \[admin\.id\]: data\.error \|\| 'That didn’t work\. Nobody was removed\. Try again\.' \}\)\); return; \}/.test(page)
  && /\} finally \{ setBusy\(null\); load\(\); \}/.test(page) && /say\(TEAM_WORDS\.removed\(admin\.name\)\);/.test(page));

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
