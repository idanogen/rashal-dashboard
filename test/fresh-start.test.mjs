import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as freshStart from '../src/lib/fresh-start.ts';
import {
  IDLE_LIMIT_MS, FILTER_KEYS, KEEP_KEYS, shouldClearKey, keysToClear, workDay, parseStamp, staleReason,
} from '../src/lib/fresh-start.ts';

const H = 60 * 60 * 1000;
// 07/12/2026 בשעון ישראל = UTC+2 (חורף)
const il = (hhmm, day = 7) => Date.parse(`2026-12-${String(day).padStart(2, '0')}T${hhmm}:00+02:00`);

test('5 שעות: 4:59 לא, 5:01 כן', () => {
  assert.equal(IDLE_LIMIT_MS, 5 * H);
  const last = il('09:00');
  assert.equal(staleReason(last, last + 4 * H + 59 * 60 * 1000), null);
  assert.equal(staleReason(last, last + 5 * H + 60 * 1000), 'idle');
});

test('יום חדש: מתחלף ב-04:00 שעון ישראל, לא בחצות', () => {
  assert.equal(staleReason(il('23:59'), il('00:01', 8)), null, 'עבודה רצופה בחצות לא מתאפסת');
  assert.equal(staleReason(il('03:30', 8), il('04:10', 8)), 'new-day');
  assert.equal(staleReason(il('22:00'), il('07:00', 8)), 'idle');
  assert.equal(staleReason(il('02:00', 8), il('06:30', 8)), 'new-day', 'פחות מ-5 שעות אבל עבר 04:00');
});

test('יום העבודה לפי שעון ישראל ולא UTC (גבול 21:00-22:00 UTC)', () => {
  // 22:30 UTC = 00:30 ישראל: עדיין "יום" 07/12 כי היום מתחלף ב-04:00
  assert.equal(workDay(Date.parse('2026-12-07T22:30:00Z')), '2026-12-07');
  // 02:30 UTC = 04:30 ישראל: כבר 08/12
  assert.equal(workDay(Date.parse('2026-12-08T02:30:00Z')), '2026-12-08');
  // קיץ (UTC+3): 01:30 UTC = 04:30 ישראל
  assert.equal(workDay(Date.parse('2026-07-01T01:30:00Z')), '2026-07-01');
  assert.equal(workDay(Date.parse('2026-07-01T00:30:00Z')), '2026-06-30');
});

test('חותמת חסרה או משובשת (טעינה ראשונה אחרי הפריסה) ושעון שחזר אחורה: לא מאפסים', () => {
  assert.equal(parseStamp(null), null);
  assert.equal(parseStamp('abc'), null);
  assert.equal(parseStamp('-5'), null);
  assert.equal(parseStamp('1765090000000'), 1765090000000);
  assert.equal(staleReason(null, il('09:00')), null);
  assert.equal(staleReason(il('10:00'), il('09:00')), null);
});

test('מה מתאפס: קיפולים וסינונים בלבד', () => {
  assert.ok(shouldClearKey('collapse:dispatch-stats:v2'));
  assert.ok(shouldClearKey('collapse:unscheduled-orders-list'));
  for (const k of FILTER_KEYS) assert.ok(shouldClearKey(k), k);
  for (const k of KEEP_KEYS) assert.equal(shouldClearKey(k), false, k);
  assert.equal(shouldClearKey('sb-kukstfxtznymfkirdmty-auth-token'), false, 'התחברות לא נוגעים');
  assert.deepEqual(keysToClear(['collapse:a', 'rashal:telemetry:v1', 'rashal:fundFilter']), ['collapse:a', 'rashal:fundFilter']);
});

// כל מפתח שהקוד כותב לאחסון חייב להיות מסווג: מתאפס או נשאר.
function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}

test('כל מפתח אחסון בקוד מסווג (מתאפס או נשאר)', () => {
  const src = new URL('../src', import.meta.url).pathname;
  const unknown = [];
  let seen = 0;
  for (const file of walk(src)) {
    const text = readFileSync(file, 'utf8');
    const consts = new Map([...text.matchAll(/const\s+(\w+)\s*=\s*['"`]([^'"`]+)['"`]/g)].map((m) => [m[1], m[2]]));
    for (const m of text.matchAll(/(?:local|session)Storage\.(?:getItem|setItem|removeItem)\(\s*([^,)]+)/g)) {
      const arg = m[1].trim();
      if (arg === 'key') continue; // usePersistedCollapse ו-useCollapsed: המפתחות מהקוראים, נבדקים למטה
      if (file.endsWith('useFreshStart.ts') && arg === 'k') continue; // המחיקה עצמה, רק מה ש-keysToClear החזיר
      const lit = /^['"`]([^'"`$]+)['"`]$/.exec(arg)?.[1];
      const key = lit ?? consts.get(arg) ?? (typeof freshStart[arg] === 'string' ? freshStart[arg] : undefined);
      seen++;
      if (!key) { unknown.push(`${file}: ${arg}`); continue; }
      if (!shouldClearKey(key) && !KEEP_KEYS.includes(key)) unknown.push(`${file}: ${key}`);
    }
    // מפתחות קיפול: כל קריאה ל-usePersistedCollapse/useCollapsed מקבלת collapse:*
    for (const m of text.matchAll(/use(?:Persisted)?Collapse[d]?\(\s*([^,)]+)/g)) {
      const arg = m[1].trim();
      if (arg === 'key' || /^\w+$/.test(arg) && !consts.has(arg)) continue;
      const key = /^['"`](.*)['"`]$/.exec(arg)?.[1] ?? consts.get(arg);
      if (key !== undefined && !key.startsWith('collapse:')) unknown.push(`${file}: ${key}`);
    }
  }
  assert.ok(seen > 5, 'הסריקה לא מצאה כלום: הביטוי נשבר');
  assert.deepEqual(unknown, []);
});
