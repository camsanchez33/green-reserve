// Refund form look: the markup is shared and labelled, and the requests are byte-identical to before.
import { readFileSync } from 'fs';
let fails = 0;
const ok = (n: string, c: boolean) => { console.log((c ? 'PASS ' : 'FAIL ') + n); if (!c) fails++; };
const d = 'src/components/dashboard/money/revenue/';
const pay = readFileSync(d + 'PaymentsTab.tsx', 'utf8'), can = readFileSync(d + 'CancellationsTab.tsx', 'utf8'), f = readFileSync(d + 'RefundFields.tsx', 'utf8');
ok('refund_round request unchanged', pay.includes("'/api/operator/bookings', { method: 'PATCH', body: JSON.stringify({ id: b.id, action: 'refund_round', reason, ...(amount.trim() ? { amountCents: toCents(amount) } : {}) }) }"));
ok('send_receipt request unchanged', pay.includes("'/api/operator/bookings', { method: 'PATCH', body: JSON.stringify({ id: b.id, action: 'send_receipt', via }) }"));
ok('waive_late_fee request unchanged', can.includes("'/api/operator/bookings', { method: 'PATCH', body: JSON.stringify({ id: b.id, action: 'waive_late_fee', reason }) }"));
ok('both tabs use RefundFields', pay.includes('<RefundFields') && can.includes('<RefundFields'));
ok('fields are labelled', f.includes('Amount to refund') && f.includes('Reason the golfer will see') && f.includes('<textarea') && f.includes('htmlFor'));
ok('no placeholder words', !f.includes('placeholder'));
ok('errors sit under their field', f.includes('amountError') && f.includes('reasonError'));
ok('bottom room for floating buttons', f.includes('pb-24'));
process.exit(fails ? 1 : 0);
