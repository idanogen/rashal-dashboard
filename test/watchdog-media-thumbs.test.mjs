import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { thumbsProblem, thumbsHtml } from '../supabase/functions/rashal-watchdog/media-thumbs-check.ts';

// 06/12/2026 (#1603): המסכים לא קוראים יותר ל-render/image; תמונה בלי מוקטנת מוצגת כמקור, בשקט.
const base = { stale: 0, oldest_stale_at: null, parked: 0, parked_sample: [], last_made_at: '2026-12-06T06:21:00Z' };

test('נקי: אין תמונה ישנה בלי מוקטנת ואין חונות', () => {
  assert.equal(thumbsProblem(base), false);
});

test('🔴 תמונה אחת מעל 30 דקות בלי מוקטנת = הקרון לא רץ', () => {
  assert.equal(thumbsProblem({ ...base, stale: 1 }), true);
});

test('חונה אחת או שתיים (קובץ פגום) אינן רעש של מייל; שלוש כן', () => {
  assert.equal(thumbsProblem({ ...base, parked: 2 }), false);
  assert.equal(thumbsProblem({ ...base, parked: 3 }), true);
});

test('המייל מנקה HTML בנתיב ובשגיאה', () => {
  const html = thumbsHtml({ ...base, parked: 3, parked_sample: [{ bucket: 'wa-media', path: 'a<b>.jpg', error: 'decode: <x>' }] });
  assert.ok(html.includes('a&lt;b&gt;.jpg') && html.includes('decode: &lt;x&gt;'));
});

test('הפעמון רשום בוואצ\'דוג וחוזר ל-ok כשנקי', () => {
  const src = readFileSync(new URL('../supabase/functions/rashal-watchdog/index.ts', import.meta.url), 'utf8');
  assert.match(src, /checkMediaThumbs\(/);
  assert.match(src, /\[PARKED_JOB, DRIVER_JOB, STUCK_JOB, THUMBS_JOB\]/);
});

test('הפונקציה במסד מוגדרת בקובץ ההגירה של המוקטנות', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261205_media_thumbs.sql', import.meta.url), 'utf8');
  assert.match(sql, /create or replace function public\.media_thumb_health/);
});
