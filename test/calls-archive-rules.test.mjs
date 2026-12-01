import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  rowToArchivedCall, archiveReasonLabel, matchesArchiveSearch, ARCHIVE_SCREEN_FILTER,
} from '../src/lib/calls-archive-rules.ts';

/** ארכיון קריאות השירות (עידן, 18/11/2026). */

const row = (over = {}) => ({
  id: 'c1', priority_call_id: 'SC2601398', customer_name: 'שבו יהודה', customer_number: '017516057',
  phone: '052-3116815', city: 'עיילבון', priority_status: 'שובצה', created_at: '2026-05-11T08:00:00Z',
  archived_at: '2026-11-18T05:00:00Z', archived_reason: 'cleanup-20261118:status', ...over,
});

test('סיבת הארכיון במילים של המשרד', () => {
  assert.equal(archiveReasonLabel('cleanup-20261118:status', 'שובצה'), 'סטטוס בפריוריטי: שובצה');
  assert.equal(archiveReasonLabel('rule:טופל טכנאי', null), 'סטטוס בפריוריטי: טופל טכנאי');
  assert.equal(archiveReasonLabel('cleanup-20261118:legacy', 'לביצוע'), 'קריאה ישנה שלא שובצה אצלנו');
  assert.equal(archiveReasonLabel('cleanup-20261118:no-sc', null), 'בלי מספר קריאה (מערכת קודמת)');
});

test('חיפוש: שם בכל סדר, מספר קריאה, טלפון בלי מקפים', () => {
  const c = rowToArchivedCall(row());
  assert.equal(matchesArchiveSearch(c, ''), true);
  assert.equal(matchesArchiveSearch(c, 'יהודה שבו'), true);
  assert.equal(matchesArchiveSearch(c, 'sc2601398'), true);
  assert.equal(matchesArchiveSearch(c, '0523116815'), true);
  assert.equal(matchesArchiveSearch(c, 'כהן'), false);
});

test('המסך והמיגרציה מדברים על אותן סיבות ארכיון', () => {
  // הכלל קדימה חי ב-20261201, הניקוי החד פעמי (סיבות cleanup) נשאר ב-20261118.
  const sql = readFileSync(new URL('../supabase/migrations/20261201_call_reopen_from_priority.sql', import.meta.url), 'utf8');
  const cleanup = readFileSync(new URL('../supabase/migrations/20261118_calls_archive_rule.sql', import.meta.url), 'utf8');
  assert.match(sql, /'rule:' \|\| new\.priority_status/);
  assert.match(cleanup, /'cleanup-20261118:/);
  assert.match(ARCHIVE_SCREEN_FILTER, /rule:\*/);
  assert.match(ARCHIVE_SCREEN_FILTER, /cleanup-20261118\*/);
});

test('העברה ידנית (עידן 01/12/2026): מופיעה במסך הארכיון, והכלל במסד לא מחזיר אותה לבד', async () => {
  const { CALL_ARCHIVE_MANUAL } = await import('../src/lib/calls-archive-rules.ts');
  assert.match(ARCHIVE_SCREEN_FILTER, new RegExp(`archived_reason\\.eq\\.${CALL_ARCHIVE_MANUAL}$`));
  assert.equal(archiveReasonLabel(CALL_ARCHIVE_MANUAL, 'לביצוע'), 'הועברה ידנית (פתוחה בפריוריטי)');
  const sql = readFileSync(new URL('../supabase/migrations/20261201_call_reopen_from_priority.sql', import.meta.url), 'utf8');
  const reopen = sql.slice(sql.indexOf('elsif'), sql.indexOf('end if'));
  assert.doesNotMatch(reopen, new RegExp(CALL_ARCHIVE_MANUAL), 'החזרה אוטומטית רק ל-rule/cleanup');
});

test('קריאה שנפתחה מחדש בפריוריטי חוזרת לפתוחה (עידן 01/12/2026, SC2603063)', async () => {
  const { CALL_ARCHIVE_MANUAL } = await import('../src/lib/calls-archive-rules.ts');
  const sql = readFileSync(new URL('../supabase/migrations/20261201_call_reopen_from_priority.sql', import.meta.url), 'utf8');
  const body = sql.slice(sql.indexOf('create or replace function'));
  // הגרסה החדשה מחליפה את 20261118: הכלל הקיים חייב להישאר בה כמו שהוא.
  assert.match(body, /'rule:' \|\| new\.priority_status/);
  assert.match(body, /new\.archived_reason like 'cleanup-20261118%'/);
  const unarchive = body.slice(body.indexOf('elsif'), body.indexOf('end if'));
  assert.doesNotMatch(unarchive, new RegExp(CALL_ARCHIVE_MANUAL), 'החזרה אוטומטית רק ל-rule/cleanup');
  // הענף החדש: בלוק נפרד אחרי ה-elsif, מבוסס אירוע, ובודק שאין ביקור פתוח.
  const reopen = body.slice(body.indexOf('end if;') + 'end if;'.length);
  assert.match(reopen, /new\.priority_status is distinct from old\.priority_status/);
  assert.match(reopen, /new\.service_call_status::text = 'בוצע'/);
  assert.match(reopen, /not exists \(\s*select 1 from public\.calendar_stops cs[\s\S]*cs\.status not in \('completed', 'not_completed'\)/);
  assert.match(reopen, /new\.service_call_status := 'קריאה חדשה'/);
});
