// Event questions' answer types (Cam 2026-12-02: Short answer / Yes or no / A number / Pick one): lib/event-signup.
import { readFileSync } from 'fs';
import { questionsOf, cleanQuestions, cleanAnswer, signupSettings, type SignupQuestion } from '../src/lib/event-signup';

let failed = 0;
const ok = (name: string, cond: boolean) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failed++; };
const val = (q: SignupQuestion, a: string) => { const c = cleanAnswer(q, a, 'Your'); return 'value' in c ? c.value : `ERR ${c.error}`; };

// Backwards compatible: a stored question without a type reads as before (a short answer, same shape).
const old = questionsOf([{ id: 'abc123', label: 'Shirt size', required: true }]);
ok('an old question keeps its exact shape (no type, no options)', JSON.stringify(old) === JSON.stringify([{ id: 'abc123', label: 'Shirt size', required: true }]));
ok('an unknown type reads as a short answer', questionsOf([{ id: 'abc123', label: 'X', required: false, type: 'essay' }])[0].type === undefined);
ok('a stored Pick one with under two choices reads as a short answer', questionsOf([{ id: 'abc123', label: 'X', required: false, type: 'choice', options: ['only'] }])[0].type === undefined);
ok('options are kept only on Pick one', questionsOf([{ id: 'abc123', label: 'X', required: false, type: 'number', options: ['a', 'b'] }])[0].options === undefined);

// Staff save.
const saved = cleanQuestions([
  { label: 'Cart?', required: true, type: 'yesno' },
  { label: 'Shirt', required: false, type: 'choice', options: [' S ', 'M', 'm', '', 'L'] },
  { id: 'keepme123', label: 'Age', type: 'number' },
  { label: 'Note' },
]);
ok('types are saved; a short answer stays in the old shape', saved[0].type === 'yesno' && saved[2].type === 'number' && saved[3].type === undefined && saved[2].id === 'keepme123');
ok('Pick one choices are trimmed, blanks and repeats dropped', JSON.stringify(saved[1].options) === JSON.stringify(['S', 'M', 'L']));
const tooFew = signupSettings({ signupQuestions: [{ label: 'Flight', type: 'choice', options: ['A'] }] });
ok('Pick one with fewer than two choices is refused', !tooFew.ok && tooFew.error.includes('two choices'));
const fine = signupSettings({ signupQuestions: saved });
ok('a good set saves', fine.ok && fine.value.signupQuestions.length === 4);

// Answers.
const yn: SignupQuestion = { id: 'a', label: 'Cart?', required: true, type: 'yesno' };
ok('Yes or no: yes/no in any case, kept as Yes / No', val(yn, 'yes') === 'Yes' && val(yn, 'N') === 'No' && val(yn, 'TRUE') === 'Yes');
ok('Yes or no: anything else is refused, naming the question', val(yn, 'maybe') === 'ERR Your answer to “Cart?” should be Yes or No.');
const num: SignupQuestion = { id: 'b', label: 'Age', required: false, type: 'number' };
ok('A number: plain, signed, decimal and 1,000 are kept as a number', val(num, '42') === '42' && val(num, '+3') === '3' && val(num, '-1.5') === '-1.5' && val(num, '1,000') === '1000');
ok('A number: words are refused', val(num, 'forty').startsWith('ERR'));
const ch: SignupQuestion = { id: 'c', label: 'Shirt', required: false, type: 'choice', options: ['S', 'M', 'L'] };
ok('Pick one: matched in any case, kept as the course wrote it', val(ch, 'm') === 'M');
ok('Pick one: anything else is refused and lists the choices', val(ch, 'XL') === 'ERR Your answer to “Shirt” should be one of: S, M, L.');
const tx: SignupQuestion = { id: 'd', label: 'Note', required: false };
ok('Short answer (and old questions): kept as typed, one line, 300 characters', val(tx, 'a\nb') === 'a b' && val(tx, 'x'.repeat(400)).length === 300);
ok('an empty answer is empty for every type (required is checked by the caller)', [yn, num, ch, tx].every(q => val(q, '  ') === ''));

// Both public paths check answers with it.
const signup = readFileSync('src/lib/event-signup.ts', 'utf8'), org = readFileSync('src/lib/event-organizer.ts', 'utf8');
ok('the sign-up and the organizer\'s page both check answers by type', signup.includes('cleanAnswer(q, given[q.id], who)') && org.includes('cleanAnswer(q, given[q.id],'));

console.log(failed ? `event-answer-types: ${failed} FAILED` : 'event-answer-types: all passed');
process.exit(failed ? 1 : 0);
