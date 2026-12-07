import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  absenceOn, absencesOnDay, absenceRange, absenceShortLabel, blocksWholeDay, absenceBlockMessage, validateAbsenceInput,
} from '../src/lib/absence-rules.ts';

const MIG = readFileSync(new URL('../supabase/migrations/20261207_assignee_absences.sql', import.meta.url), 'utf8');
const sqlFn = (name) => {
  const start = MIG.indexOf(`function public.${name}(`);
  assert.ok(start > 0, `הפונקציה ${name} חסרה במיגרציה`);
  return MIG.slice(start, MIG.indexOf('$$;', start));
};

const full = { id: 'a', assignee: 'דוד', startDate: '2026-12-13', endDate: '2026-12-16', startTime: null, endTime: null, note: null };
const part = { id: 'b', assignee: 'אולג', startDate: '2026-12-15', endDate: '2026-12-15', startTime: '08:00', endTime: '12:00', note: null };

test('absenceOn: טווח כולל את שני הקצוות', () => {
  assert.equal(absenceOn([full], 'דוד', '2026-12-12'), null);
  assert.equal(absenceOn([full], 'דוד', '2026-12-13')?.id, 'a');
  assert.equal(absenceOn([full], 'דוד', '2026-12-16')?.id, 'a');
  assert.equal(absenceOn([full], 'דוד', '2026-12-17'), null);
  assert.equal(absenceOn([full], 'אולג', '2026-12-14'), null, 'רק של אותו עובד');
});

test('absenceOn: כשיש גם חלקית וגם יום שלם, יום שלם קודם', () => {
  const both = [{ ...part, assignee: 'דוד', startDate: '2026-12-14', endDate: '2026-12-14' }, full];
  assert.equal(absenceOn(both, 'דוד', '2026-12-14')?.id, 'a');
});

test('absencesOnDay ממוין לפי שם', () => {
  assert.deepEqual(absencesOnDay([full, part], '2026-12-15').map((a) => a.assignee), ['אולג', 'דוד']);
  assert.deepEqual(absencesOnDay([full, part], '2026-12-20'), []);
});

test('תוויות טווח ושעות', () => {
  assert.equal(absenceRange(full), 'מ-13/12 עד 16/12');
  assert.equal(absenceRange(part), 'ב-15/12 בין 08:00 ל-12:00');
  assert.equal(absenceShortLabel(full), 'לא זמין עד 16/12');
  assert.equal(absenceShortLabel(part), 'לא זמין 08:00-12:00');
  assert.equal(absenceShortLabel({ ...full, endDate: full.startDate }), 'לא זמין היום');
});

test('בבורר: רק יום שלם חוסם בחירה, חלקית נשארת לבחירה (המסד מכריע לפי השעות)', () => {
  assert.equal(blocksWholeDay(full), true);
  assert.equal(blocksWholeDay(part), false);
  assert.equal(blocksWholeDay(null), false);
});

test('הודעת החסימה של המסד מזוהה גם עם הקידומת של השכבה שלנו', () => {
  const raw = 'rescheduleStop: לא ניתן לשבץ לדוד חסידים ב-14/12: לא זמין מ-13/12 עד 16/12';
  assert.equal(absenceBlockMessage(new Error(raw)), 'לא ניתן לשבץ לדוד חסידים ב-14/12: לא זמין מ-13/12 עד 16/12');
  assert.equal(absenceBlockMessage(new Error('createStop: duplicate key')), null);
  assert.equal(absenceBlockMessage(undefined), null);
});

test('🔴 התאמה למסד: ההודעה שהשער זורק היא זו שהלקוח מזהה', () => {
  const gate = sqlFn('calendar_stop_absence_gate');
  assert.match(gate, /'לא ניתן לשבץ ל' \|\| new\.driver/);
  assert.match(gate, /': לא זמין '/);
});

test('🔴 השער נבדק על עובד, יום ושעות, ואין בו פטור למשרד (חסימה לכולם, הכרעה 07/12)', () => {
  assert.match(MIG, /before insert or update of driver, delivery_date, time_window_start, time_window_end\s+on public\.calendar_stops/);
  const gate = sqlFn('calendar_stop_absence_gate');
  assert.doesNotMatch(gate, /is_office_staff|auth\.uid\(\) is null/);
  assert.match(gate, /not exists \(select 1 from public\.assignees x where x\.name = old\.driver\)/, 'שינוי שם עובד לא נחסם');
});

test('🔴 ביום של היעדרות חלקית מותר לשבץ בלי שעות; רק שעות חופפות נחסמות (עידן 07/12)', () => {
  const covers = sqlFn('absence_covers');
  assert.match(covers, /היעדרות חלקית ועבודה בלי שעות: מותר/);
  assert.match(covers, /\(:\\d\{2\}\)\?\$/, "גם '09:00:00' נקרא כשעה");
  assert.match(covers, /return s < a\.end_time and a\.start_time < e;/);
});

test('🔴 כל בורר עובד במסך הסדרן מקבל את היום, אחרת עובד בחופש נראה פנוי', () => {
  const page = readFileSync(new URL('../src/pages/DispatchPage.tsx', import.meta.url), 'utf8');
  const selectors = page.split('<DriverSelector').slice(1).map((s) => s.slice(0, s.indexOf('/>')));
  assert.ok(selectors.length >= 3);
  for (const s of selectors) assert.match(s, /\bdate=\{/);
});

test('תקינות הטופס', () => {
  const ok = { assignee: 'דוד', startDate: '2026-12-13', endDate: '2026-12-13', partial: false, startTime: '', endTime: '' };
  assert.equal(validateAbsenceInput(ok), null);
  assert.equal(validateAbsenceInput({ ...ok, assignee: '' }), 'צריך לבחור עובד');
  assert.equal(validateAbsenceInput({ ...ok, endDate: '2026-12-12' }), 'תאריך הסיום לפני תאריך ההתחלה');
  assert.equal(validateAbsenceInput({ ...ok, partial: true, startTime: '12:00', endTime: '08:00' }), 'שעת הסיום לפני שעת ההתחלה');
  assert.equal(validateAbsenceInput({ ...ok, partial: true, startTime: '08:00', endTime: '12:00' }), null);
});
