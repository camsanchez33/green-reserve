// STATEMENT-NAME (Cam 2026-12-07): the name on golfers' card statements, by Stripe's rules. Pure.
// Run: npx tsx scripts/statement-name-test.ts
import { statementNameFor, checkStatementName, prefixFor, statementLine, STATEMENT_SUFFIX, PREFIX_MAX, DESCRIPTOR_MAX, type ChargeKind } from '../src/lib/statement-name';

let failed = 0;
const ok = (l: string, c: boolean, d: unknown = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${c ? '' : ' — ' + JSON.stringify(d)}`); if (!c) failed++; };
const eq = (l: string, name: string, descriptor: string, prefix: string) => { const r = statementNameFor(name); ok(`${JSON.stringify(name)} → ${descriptor} / ${prefix}* …  ${l}`, r?.descriptor === descriptor && r?.prefix === prefix, r); };

// Stripe's rules, checked on every name the helper makes.
const BANNED = /[<>\\'"*]/;
const legal = (n: { descriptor: string; prefix: string }) =>
  n.descriptor.length >= 5 && n.descriptor.length <= 22 && /[A-Z]/.test(n.descriptor) && !BANNED.test(n.descriptor) && /^[\x20-\x7E]+$/.test(n.descriptor)
  && n.prefix.length >= 2 && n.prefix.length <= 10 && /[A-Z]/.test(n.prefix) && !BANNED.test(n.prefix) && /^[\x20-\x7E]+$/.test(n.prefix)
  && n.descriptor === n.descriptor.trim() && n.prefix === n.prefix.trim();

ok('the short name stops at 9 so the longest suffix (11) fits in 22 with "* "', PREFIX_MAX === 9 && Math.max(...Object.values(STATEMENT_SUFFIX).map(s => s.length)) === 11);
ok('the one map: TEE TIME, PRO SHOP, DUES, NO SHOW, LATE CANCEL (and the cutoff hold reads TEE TIME)',
  STATEMENT_SUFFIX.round === 'TEE TIME' && STATEMENT_SUFFIX.shop === 'PRO SHOP' && STATEMENT_SUFFIX.dues === 'DUES' && STATEMENT_SUFFIX.no_show === 'NO SHOW' && STATEMENT_SUFFIX.late_cancel === 'LATE CANCEL' && STATEMENT_SUFFIX.hold === 'TEE TIME' && STATEMENT_SUFFIX.booking_fee === 'BOOKING FEE');
ok('every suffix has a letter, none of Stripe’s banned characters, and fits whole after any short name', (Object.keys(STATEMENT_SUFFIX) as ChargeKind[]).every(k => /[A-Z]/.test(STATEMENT_SUFFIX[k]) && !BANNED.test(STATEMENT_SUFFIX[k]) && 'X'.repeat(PREFIX_MAX).length + 2 + STATEMENT_SUFFIX[k].length <= DESCRIPTOR_MAX));

eq('a plain name; the short name ends on a whole word', 'Maple Run Golf Club', 'MAPLE RUN GOLF CLUB', 'MAPLE RUN');
ok('…and the statement reads MAPLE RUN* TEE TIME', statementLine('MAPLE RUN') === 'MAPLE RUN* TEE TIME' && statementLine('MAPLE RUN', 'late_cancel') === 'MAPLE RUN* LATE CANCEL' && statementLine('MAPLE RUN', 'late_cancel').length <= 22);
eq('an apostrophe is removed, not turned into a space', "St. Andrew's", 'ST. ANDREWS', 'ST. ANDRE');
eq('a curly apostrophe too', 'O’Brien’s Golf', 'OBRIENS GOLF', 'OBRIENS');
eq('every banned character goes: < > \\ \' " *', 'Pebble <Beach> "Links"* \\ \'North\'', 'PEBBLE BEACH LINKS', 'PEBBLE');
eq('digits only gets GOLF (Stripe needs a letter)', '1757', '1757 GOLF', '1757 GOLF');
eq('a long digits-only name keeps room for GOLF, and the short name has a letter', '123456789012345678901234567', '12345678901234567 GOLF', '1234 GOLF');
eq('a name whose first 9 characters hold no letter', '18 19 20 Golf Links', '18 19 20 GOLF LINKS', '18 GOLF');
eq('shorter than 5 gets GOLF', 'Elm', 'ELM GOLF', 'ELM GOLF');
eq('accents are dropped (unicode)', 'Château Élan Golf Club & Resort International', 'CHATEAU ELAN GOLF CLUB', 'CHATEAU');
eq('ß becomes SS', 'Straße Golf', 'STRASSE GOLF', 'STRASSE');
eq('a long name is cut at 22 on a whole word', 'The Extraordinarily Long Named Country Club', 'THE EXTRAORDINARILY', 'THE EXTRA');
eq('one very long word is cut hard', 'Supercalifragilisticexpialidocious', 'SUPERCALIFRAGILISTICEX', 'SUPERCALI');
eq('an emoji and punctuation become spaces', 'Pine ⛳ Hollow / North #2', 'PINE HOLLOW NORTH 2', 'PINE');
ok('a name with no Latin letters or digits gives null (nothing is invented)', statementNameFor('ゴルフ') === null && statementNameFor('') === null && statementNameFor('---') === null && statementNameFor('   ') === null);
eq('mixed scripts keep the Latin part', 'ゴルフ Fuji Golf', 'FUJI GOLF', 'FUJI GOLF');

const many = ['Maple Run Golf Club', "St. Andrew's", '1757', 'A', '7', 'A&B', 'X 12345678901234567890123', '18 19 20 21 22 23 24 25 26', 'Ünïcödé Çlub', 'The Links at Spanish Bay Golf Resort', 'a.b.c.d.e.f.g.h.i.j.k.l.m.n', '- & - Golf - & -', '12345678 9 A', 'Q*<>"\'\\', 'TPC', "L'Étoile du Nord — Parcours №1"];
const bad = many.map(n => [n, statementNameFor(n)] as const).filter(([, r]) => r && !legal(r));
ok('every name the helper makes passes Stripe’s rules (length, Latin, a letter in both parts, no banned characters)', bad.length === 0, bad);
ok('…and none of those is null', many.every(n => statementNameFor(n)), many.filter(n => !statementNameFor(n)));

// The owner's own name: held to the rules exactly, never quietly rewritten.
const chk = (v: unknown) => checkStatementName(v);
const good = chk('  maple   run golf ');
ok('the owner’s name: capitals and spacing tidied, short name from it', good.ok && good.descriptor === 'MAPLE RUN GOLF' && good.prefix === 'MAPLE RUN', good);
ok('an apostrophe is refused with the reason (not removed for them)', !chk("St. Andrew's").ok && /\*/.test((chk("St. Andrew's") as { error: string }).error));
ok('each banned character is refused', ['A<BCDE', 'A>BCDE', 'A\\BCDE', 'A"BCDE', 'A*BCDE', "A'BCDE", 'A’BCDE'].every(v => !chk(v).ok));
ok('digits only is refused: needs a letter', !chk('12345').ok && /letter/.test((chk('12345') as { error: string }).error));
ok('4 characters and 23 characters are refused; 5 and 22 pass', !chk('ABCD').ok && !chk('A'.repeat(23)).ok && chk('ABCDE').ok && chk('A'.repeat(22)).ok);
ok('non-Latin characters are refused', !chk('GOLF ゴルフ').ok && !chk('CHÂTEAU GOLF').ok);
ok('nothing, or not a string, is refused', !chk('').ok && !chk(undefined).ok && !chk(42).ok && !chk({ name: 'x' }).ok);
ok('other punctuation Stripe allows is kept, and the short name never ends on it', (() => { const r = chk('MRGC#1 / North'); return r.ok && r.descriptor === 'MRGC#1 / NORTH' && r.prefix === 'MRGC#1'; })(), chk('MRGC#1 / North'));
ok('prefixFor always has a letter and 2 to 9 characters', ['MAPLE RUN GOLF', '1757 GOLF', '123456789 GOLF CLUB', 'AB CD EF GH IJ', 'A1234'].every(d => { const p = prefixFor(d); return p.length >= 2 && p.length <= 9 && /[A-Z]/.test(p); }));

if (failed) { console.error(`\n${failed} FAILED`); process.exit(1); }
console.log('\nstatement-name: ALL PASS');
