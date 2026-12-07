import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HOLD_MS, mapAlertRows, holdCompleted, alertTabTitle, alertPlace } from '../src/lib/crane-call-alert.ts';
import { CRANE_MODEL_RE } from '../src/lib/crane-identity.ts';

const sql = readFileSync(new URL('../supabase/migrations/20261207_crane_call_alerts.sql', import.meta.url), 'utf8');

test('החזקה: שנייה מלאה סוגרת, פחות מזה לא', () => {
  assert.equal(HOLD_MS, 1000);
  assert.equal(holdCompleted(0, 999), false);
  assert.equal(holdCompleted(0, 1000), true);
  assert.equal(holdCompleted(5000, 5400), false);
});

test('שורות מהמסד: שדות ריקים הופכים ל-null, שורה בלי מזהה נזרקת', () => {
  const rows = mapAlertRows([
    { call_id: 'a', docno: 'SC1', customer_name: ' לוי שרה ', city: '', device_name: 'G175', arrived_at: '2026-12-07T09:00:00Z',
      seen_by: [{ name: 'עמי גז', at: '2026-12-07T09:05:00Z' }, { name: '', at: 'x' }] },
    { docno: 'SC2' },
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].customerName, 'לוי שרה');
  assert.equal(rows[0].city, null);
  assert.deepEqual(rows[0].seenBy, [{ name: 'עמי גז', at: '2026-12-07T09:05:00Z' }]);
  assert.deepEqual(mapAlertRows(null), []);
  assert.deepEqual(mapAlertRows({ error: 'x' }), []);
});

test('כותרת הלשונית, כתובת והאחרונה שהגיעה', () => {
  assert.equal(alertTabTitle(0, 'דשבורד'), 'דשבורד');
  assert.equal(alertTabTitle(2, 'דשבורד'), '(2) קריאת מנוף חדשה · דשבורד');
  assert.equal(alertPlace({ address: 'הנשיא 14', city: 'חיפה' }), 'הנשיא 14, חיפה');
  assert.equal(alertPlace({ address: 'הנשיא 14, חיפה', city: 'חיפה' }), 'הנשיא 14, חיפה');
  assert.equal(alertPlace({ address: null, city: 'חיפה' }), 'חיפה');
  assert.equal(alertPlace({ address: null, city: null }), '');
});

test('זיהוי מנוף במסד זהה לזיהוי בקוד (crane-identity.ts)', () => {
  // התבנית בטריגר, כפי שהיא כתובה במיגרציה. \\d בקוד = [0-9] ב-SQL.
  const m = sql.match(/when \(trim\(coalesce\(new\.device_name, ''\)\) ~\* '([^']+)'\)/);
  assert.ok(m, 'הטריגר חייב לסנן לפי תבנית המנוף');
  assert.equal(m[1].replace('[0-9]', '\\d'), CRANE_MODEL_RE.source);
  assert.ok(CRANE_MODEL_RE.flags.includes('i'), 'הקוד לא תלוי רישיות, כמו ~* במסד');
});

test('המיגרציה: קריאות שהמערכת פתחה לא קופצות, וההתאמה לפי docno בלי תלות ב-state', () => {
  const pending = sql.slice(sql.indexOf('function public.crane_call_alerts_pending'), sql.indexOf('function public.crane_call_alert_ack'));
  assert.match(pending, /r\.docno = sc\.priority_call_id and r\.reused is not true/);
  assert.doesNotMatch(pending, /state\s*=/);
  assert.match(pending, /a\.arrived_at >= me\.added_at/, 'נמען רואה רק מה שהגיע אחרי שנוסף');
  assert.match(pending, /sc\.duplicate_of is null/);
});

test('המיגרציה: הטריגר על טבלת הסנכרון בולע חריגות ולא רושם קריאות ישנות', () => {
  const fn = sql.slice(sql.indexOf('function public.crane_call_alert_record'), sql.indexOf('create trigger trg_crane_call_alert'));
  assert.match(fn, /exception when others then/);
  assert.match(fn, /interval '3 days'/);
  assert.match(fn, /tg_op = 'UPDATE' and old\.device_name is not distinct from new\.device_name/, 'עדכון בלי שינוי שם מכשיר אינו הגעה');
});
