import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * 🔴 דוח הבוקר: כל צוות המשרד, לא נהגים (עידן, 07/12/2026).
 *
 * המסך פתוח ל-`STAFF`, והאכיפה האמיתית במסד: `morning_report()` היא
 * `security invoker`, ובלי השער נהג היה מקבל את הדוח של כל החברה דרך
 * מדיניות ההיסטוריה של `calendar_stops`. נמדד 07/12: 45 מתוך 46 עצירות.
 */

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('🔴 morning_report במסד נעולה לצוות המשרד', () => {
  const sql = read('../supabase/migrations/20261207_morning_report_office.sql');
  assert.match(sql, /create or replace function public\.morning_report\(/);
  assert.match(sql, /\(select public\.is_office_staff\(\)\) is not true/);
  assert.match(sql, /errcode = '42501'/);
  assert.match(sql, /security invoker/);
});

test('⭐ המסך /morning פתוח ל-STAFF, אותה קבוצה כמו is_office_staff', () => {
  const ts = read('../src/lib/screen-access.ts');
  assert.match(ts, /path: '\/morning',[^\n]*allow: STAFF \}/);
  const staff = ts.match(/const STAFF: UserRole\[\] = \[([^\]]*)\]/)[1];
  const roles = [...staff.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual(roles, ['admin', 'dispatcher', 'management', 'team_manager', 'viewer']);
  assert.ok(!roles.includes('driver'));
});
