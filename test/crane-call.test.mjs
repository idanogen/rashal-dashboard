import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { craneReturned, craneCallBlock, craneCallMark, serialMatchKey } from '../src/lib/crane-call.ts';

const crane = (o) => ({ id: o.id ?? 'c1', deviceNumber: o.sn ?? '1', customerIdNumber: o.cust ?? '312360563', ...o });

test('מנוף שחזר: החזרה מאוחרת מהמשלוח, או בלי משלוח', () => {
  assert.equal(craneReturned({ shipDate: '2016-03-23', returnedAt: '2026-08-04' }), true);
  assert.equal(craneReturned({ returnedAt: '2026-10-07' }), true);
  assert.equal(craneReturned({ shipDate: '2026-09-01', returnedAt: '2026-08-04' }), false);
  assert.equal(craneReturned({ shipDate: '2015-12-07' }), false);
});

test('טימצ\'נקו 26/11: מנוף שחזר חסום, ומוצע המנוף שבאמת אצל הלקוח', () => {
  const old = crane({ id: 'a', sn: '17515127714', shipDate: '2016-03-23', returnedAt: '2026-08-04' });
  const live = crane({ id: 'b', sn: '208250618007', shipDate: '2025-10-05' });
  const other = crane({ id: 'x', sn: '999', cust: '111' });
  const b = craneCallBlock(old, [old, live, other]);
  assert.equal(b.kind, 'returned');
  assert.deepEqual(b.others.map((o) => o.deviceNumber), ['208250618007']);
  assert.equal(craneCallBlock(live, [old, live]), null);
});

test('מספר לקוח עם אפס מוביל נחשב אותו לקוח', () => {
  const old = crane({ id: 'a', cust: '029065943', returnedAt: '2026-01-01' });
  const live = crane({ id: 'b', cust: '29065943', shipDate: '2026-02-01' });
  assert.deepEqual(craneCallBlock(old, [old, live]).others.map((o) => o.id), ['b']);
});

test('מבוטל ובלי מספר לקוח חסומים', () => {
  assert.equal(craneCallBlock(crane({ cancelledAt: '2020-01-01' }), []).kind, 'cancelled');
  assert.equal(craneCallBlock(crane({ cust: ' ' }), []).kind, 'no_customer');
});

test('סימון: קריאה פתוחה בפריוריטי גוברת על הבקשה, גם כשנפתחה ביד', () => {
  const open = { deviceSerial: '1', docno: 'SC2604314', status: 'שובצה', openedAt: '2026-11-26T12:03:00Z', openedBy: 'אילונה' };
  assert.equal(craneCallMark(open, undefined).docno, 'SC2604314');
  const failed = { id: 1, deviceNumber: '1', state: 'failed', docno: null, error: 'x', createdAt: 't', requestedByName: null };
  assert.equal(craneCallMark(open, failed).kind, 'open');
  assert.equal(craneCallMark(undefined, failed).kind, 'failed');
});

test('סימון: בקשה בדרך, והסתיימה לפני שהקריאה נמשכה', () => {
  const base = { id: 1, deviceNumber: '1', error: null, createdAt: 't', requestedByName: 'עידן' };
  assert.equal(craneCallMark(undefined, { ...base, state: 'sending', docno: null }).kind, 'sending');
  const done = craneCallMark(undefined, { ...base, state: 'done', docno: 'SC2604400' });
  assert.equal(done.kind, 'open');
  assert.equal(done.status, 'לביצוע');
  assert.equal(craneCallMark(undefined, undefined), null);
});

test('מפתח מכשיר בלי רווחים ואפסים מובילים', () => {
  assert.equal(serialMatchKey(' 017515097536 '), '17515097536');
});

test('הכלל של מנוף שחזר זהה במסד', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261126_crane_call_open.sql', import.meta.url), 'utf8');
  assert.match(sql, /c\.returned_at is not null and \(c\.ship_date is null or c\.returned_at > c\.ship_date\)/);
  assert.match(sql, /'לביצוע', 'שובצה', 'להמשך טיפול'/);
});
