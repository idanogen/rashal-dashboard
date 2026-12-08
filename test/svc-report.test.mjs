import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SVC_CHECK, buildAck, buildProblemReport, cursorAfter, planDelivery, problemFingerprint, screenKey, topicKey,
} from '../supabase/functions/rashal-app-alerts/svc-report.ts';

/** דיווח "יש בעיה" למרכז השירות (08/12/2026): הטביעה לפי מסך ונושא, לא לפי הדיווח. */

const row = (over = {}) => ({
  received_at: '2026-12-08T07:05:10Z', occurred_at: '2026-12-08T07:05:00Z', user_name: 'אבי', screen: '/stop/[id]/chat',
  app_version: 'ab12', customer_name: 'ברקמן מאיר', topic: 'צ׳אט', text: 'רואים רק שתי מילים', ...over,
});

test('דיווח חוזר על אותה תקלה: אותה טביעה גם ממדווח אחר, בגרסה אחרת, עם טקסט אחר ובשעה אחרת', () => {
  const a = buildProblemReport(row());
  const b = buildProblemReport(row({
    user_name: 'דוד גוזלן', app_version: 'ff00', text: 'הצ׳אט נחתך', customer_name: null,
    received_at: '2026-12-09T10:00:00Z', occurred_at: '2026-12-09T10:00:00Z',
  }));
  assert.equal(a.fingerprint, b.fingerprint);
  assert.equal(a.title, b.title);
  assert.equal(a.fingerprint, 'rashal-dashboard:field:problem-report:/stop/[id]/chat:צ\'אט');
});

test('תקלה אחרת: נושא אחר או מסך אחר נותנים טביעה אחרת', () => {
  const base = problemFingerprint(row());
  assert.notEqual(problemFingerprint(row({ topic: 'טופס' })), base);
  assert.notEqual(problemFingerprint(row({ screen: '/' })), base);
});

test('המסך מנוטרל ממזהים, ממספרים ומפרמטרים; הנושא מגרשים ומרווחים', () => {
  assert.equal(screenKey('/stop/3f2b8c1e-1111-2222-3333-444455556666/form?tab=2'), '/stop/[id]/form');
  assert.equal(screenKey('/Day/12/'), '/day/#');
  assert.equal(screenKey('/'), '/');
  assert.equal(screenKey(null), 'no-screen');
  assert.equal(screenKey('  '), 'no-screen');
  assert.equal(topicKey("צ'אט"), topicKey('צ׳אט'));
  assert.equal(topicKey(' הגעתי /  בוצע '), 'הגעתי / בוצע');
  assert.equal(topicKey(null), 'no-topic');
  assert.ok(problemFingerprint({ screen: 'x'.repeat(500), topic: 'y'.repeat(500) }).length <= 200);
});

test('הגוף לקליטה: S3 ומקור manual מפורשים, בלי קצב צפוי, ומפתח שלא מתחיל ב-sync', () => {
  const r = buildProblemReport(row());
  assert.equal(r.severity, 'S3');
  assert.equal(r.source, 'manual');
  assert.equal(r.verdict, 'fail');
  assert.equal(r.system, 'rashal-dashboard');
  assert.equal(r.check, SVC_CHECK);
  assert.doesNotMatch(r.check, /^sync/);
  assert.equal('expected_every_minutes' in r, false);
});

test('השורה הראשונה של הפירוט נושאת מדווח, לקוח וטקסט; תמונות בהמשך', () => {
  const url = 'https://x.supabase.co/storage/v1/object/public/timeline-files/problem-reports/e1/1.jpg';
  const r = buildProblemReport(row({ text: 'רואים רק\nשתי מילים', photos: [url], photoErrors: 2 }));
  const [first, ...rest] = r.detail.split('\n');
  assert.equal(first, 'אבי אצל ברקמן מאיר: רואים רק שתי מילים');
  assert.ok(rest.join('\n').includes(url));
  assert.match(r.detail, /2 תמונות לא עלו/);
  assert.equal(buildProblemReport(row({ user_name: null, customer_name: null, text: '' })).detail.split('\n')[0], 'לא מזוהה: בלי פירוט');
  assert.doesNotMatch(r.title + r.detail, /[—–]/);
});

test('האישור שמחזיר את הבדיקה לירוק: אותה בדיקה, מקור manual (לא סוגר את הכרטיס), בלי טביעה', () => {
  const a = buildAck();
  assert.equal(a.verdict, 'ok');
  assert.equal(a.check, SVC_CHECK);
  assert.equal(a.source, 'manual');
  assert.equal(a.fingerprint, undefined);
});

test('הסמן: מתקדם רק על מה שנשלח, ולא חוצה צרור שחציו נכשל', () => {
  const rows = [{ received_at: 't1' }, { received_at: 't2' }, { received_at: 't2' }, { received_at: 't3' }];
  assert.equal(cursorAfter(rows, 0, 'p'), 'p');
  assert.equal(cursorAfter(rows, 4, 'p'), 't3');
  assert.equal(cursorAfter(rows, 1, 'p'), 't1');
  assert.equal(cursorAfter(rows, 3, 'p'), 't2');
  // השני הצליח והשלישי (אותו רגע) נכשל: הסמן נשאר לפני שניהם
  assert.equal(cursorAfter(rows, 2, 'p'), 't1');
  assert.equal(cursorAfter([{ received_at: 't2' }, { received_at: 't2' }], 1, null), null);
});

test('המייל גיבוי בלבד: יוצא רק על מה שדנה לא קיבלה, מהראשון שנכשל', () => {
  assert.deepEqual(planDelivery(3, 3), { mail: false, mailFrom: 3 });
  assert.deepEqual(planDelivery(3, 1), { mail: true, mailFrom: 1 });
  assert.deepEqual(planDelivery(3, 0), { mail: true, mailFrom: 0 });
  assert.deepEqual(planDelivery(0, 0), { mail: false, mailFrom: 0 });
});
