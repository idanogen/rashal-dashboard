import test from 'node:test';
import assert from 'node:assert/strict';
import { callTone, deviceRepeats, focusedCallId, isOpenCall, reportedText } from '../src/lib/customer-calls.ts';

/** כרטיס הלקוח החדש (01/12/2026). המקרה האמיתי: בס דימטרי, 15 קריאות על כסא Q400 אחד. */

const NOW = Date.parse('2026-12-01T12:00:00Z');
const call = (o) => ({
  id: o.id ?? Math.random().toString(36), docno: null, openedAt: '2026-11-15T07:00:00Z',
  priorityStatus: 'בוצעה', status: 'בוצע', callType: 'טלפונית', serviceType: null,
  faultText: null, faultDesc: null, deviceName: 'SRQ400M', deviceDesc: 'כסא ממונע Q400 M',
  deviceSerial: '230250150782233', payerFund: null, healthFund: null, openedBy: null,
  closedBy: null, closedOn: null, archivedReason: null, match: 'number', visits: [], thread: [], ...o,
});

test('מכשיר עם 3 קריאות ומעלה בשנה מסומן, גם כשכולן רשומות טלפונית', () => {
  const calls = [
    call({ openedAt: '2026-11-15T07:00:00Z', visits: [{ status: 'completed' }] }),
    call({ openedAt: '2026-10-14T07:00:00Z' }),
    call({ openedAt: '2026-01-12T07:00:00Z' }),
    call({ openedAt: '2026-08-09T07:00:00Z', priorityStatus: 'מבוטלת', status: 'בוטל' }),
  ];
  const r = deviceRepeats(calls, NOW);
  assert.equal(r.length, 1);
  assert.equal(r[0].count, 3, 'מבוטלת לא נספרת');
  assert.equal(r[0].visited, 1);
  assert.equal(r[0].months, 10);
});

test('שתי קריאות, או קריאות ישנות משנה, אינן התראה', () => {
  assert.deepEqual(deviceRepeats([call({}), call({})], NOW), []);
  const old = [1, 2, 3].map(() => call({ openedAt: '2025-10-01T07:00:00Z' }));
  assert.deepEqual(deviceRepeats(old, NOW), []);
  assert.deepEqual(deviceRepeats([1, 2, 3].map(() => call({ deviceSerial: null })), NOW), []);
});

test('מה הלקוח דיווח: שורת טלפון בלבד יורדת, ובלי תאור חוזר קוד התקלה', () => {
  assert.equal(reportedText({ faultText: 'מטען לא תקין\nלא עובד בכלל\n\n0546285600', faultDesc: null }), 'מטען לא תקין · לא עובד בכלל');
  assert.equal(reportedText({ faultText: '0546285600 הכיסא נוסע', faultDesc: null }), '0546285600 הכיסא נוסע');
  assert.equal(reportedText({ faultText: null, faultDesc: 'מצברים' }), 'מצברים');
});

test('סטטוס: פריוריטי מכריע', () => {
  assert.equal(callTone({ priorityStatus: 'סופית', status: 'בוצע' }), 'done');
  assert.equal(callTone({ priorityStatus: 'לביצוע', status: 'קריאה חדשה' }), 'open');
  assert.equal(callTone({ priorityStatus: 'מבוטלת', status: 'בוטל' }), 'cancelled');
  assert.equal(isOpenCall({ priorityStatus: 'להמשך טיפול', status: 'בוצע' }), true);
});

test('חיפוש SC פותח את הקריאה, חיפוש אחר לא', () => {
  const calls = [call({ id: 'a', docno: 'SC2604134' }), call({ id: 'b', docno: 'SC2604128' })];
  assert.equal(focusedCallId(calls, 'sc2604128'), 'b');
  assert.equal(focusedCallId(calls, 'SO2403623'), null);
  assert.equal(focusedCallId(calls, null), null);
});
