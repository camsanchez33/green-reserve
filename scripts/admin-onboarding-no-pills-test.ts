// Cam 2026-12-05: no tinted pills on the admin onboarding pages and the one course page (src/app/admin/onboarding,
// src/app/admin/inquiries/[id]). A status there is <StatusDot plain …> (the word in its colour, no fill), and
// nothing else wears a coloured or rounded badge. Also pins the Who's setting it up card's Change email wiring.
// Pure (reads the source and renders StatusDot). Run: npx tsx scripts/admin-onboarding-no-pills-test.ts
import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StatusDot } from '../src/components/ui/StatusDot';

let failed = 0;
const ok = (l: string, c: boolean, d?: unknown) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c || d === undefined ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const read = (p: string) => readFileSync(p, 'utf8');
const tsx = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? tsx(join(dir, e.name)) : e.name.endsWith('.tsx') ? [join(dir, e.name)] : []);
const files = [...tsx('src/app/admin/onboarding'), ...tsx('src/app/admin/inquiries/[id]')];
ok('found the pages', files.length >= 8, files);

// 1. StatusDot plain: the problem word keeps its colour and loses the fill; without plain, nothing else changes.
const plainBad = renderToStaticMarkup(React.createElement(StatusDot, { status: 'bad', label: 'No working link', plain: true }));
const filledBad = renderToStaticMarkup(React.createElement(StatusDot, { status: 'bad', label: 'Unpaid' }));
ok('StatusDot plain: red word, no fill, no rounded box', plainBad.includes('text-bad') && !/bg-|rounded|px-2/.test(plainBad), plainBad);
ok('StatusDot without plain is unchanged elsewhere (the soft red fill)', filledBad.includes('color-mix') && filledBad.includes('rounded-md'), filledBad);

// 2. Every labelled StatusDot on these pages is plain.
for (const f of files) {
  const tags = read(f).match(/<StatusDot\b[^>]*?\/>/g) ?? [];
  const filled = tags.filter(t => /\blabel=/.test(t) && !/\bplain\b/.test(t));
  ok(`${f}: every StatusDot with a word is plain`, filled.length === 0, filled);
}

// 3. No hand-made pill: a span with a status tint, or a fully rounded coloured badge.
for (const f of files) {
  const src = read(f);
  const tinted = src.match(/<span[^>]*className=["'{`][^>]*\b(bg-(ok|bad|warn)\/\d+|rounded-full)[^>]*>[^<]*[A-Za-z][^<]*<\/span>/g) ?? [];
  ok(`${f}: no tinted or rounded status span`, tinted.length === 0, tinted);
}
const inq = read('src/app/admin/inquiries/inquiries.module.css');
ok('the outreach panel’s Decides badge is gone (a plain StatusDot now)', !/^\.dm\s*\{/m.test(inq) && read('src/app/admin/inquiries/[id]/OutreachCourse.tsx').includes('<StatusDot plain status="ok" label="Decides" />'));
ok('fit tags are plain words, not rounded chips', !/^\.tags span\s*\{/m.test(inq));
for (const css of ['src/app/admin/onboarding/setup.module.css', 'src/app/admin/onboarding/onboarding.module.css']) ok(`${css}: no fully rounded badge`, !/border-radius:\s*(99|999)px/.test(read(css)));

// 4. Who's setting it up: Edit next to Email, through the route's change_owner_email (stepUpFetch for a live login).
const card = read('src/app/admin/onboarding/SetupCourse.tsx');
const dialogs = read('src/app/admin/onboarding/SetupDialogs.tsx');
ok('the card has Edit next to Email, disabled with a reason when only the owner may', card.includes('<Row k="Email" end={manager ? <button type="button" className={x.lnk} disabled={!canEditEmail}') && card.includes(">Edit</button>") && card.includes('T.emailNeedsOwner'));
ok('the dialog posts change_owner_email through stepUpFetch and offers the link to the new address', dialogs.includes("action: 'change_owner_email'") && /send\(SETUP_API, 'POST', \{ action: 'change_owner_email'.*\}, true\);/.test(dialogs) && dialogs.includes('D.emailSendLink') && dialogs.includes("action: 'resend'"));
ok('no placeholder words in the dialog', !/placeholder=/.test(dialogs.slice(dialogs.indexOf('export function ChangeEmailDialog'), dialogs.indexOf('const FIELDS'))));

console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
