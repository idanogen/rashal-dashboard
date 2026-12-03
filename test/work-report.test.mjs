import test from 'node:test';
import assert from 'node:assert/strict';
import { itemKind, categoryOf, toWorkItem, summarize, defaultMonth, monthRange } from '../src/lib/work-report.ts';

/** דוח עבודה חודשי לעובד (עמי 02/12/2026). הרצה: node --test test/work-report.test.mjs */

const row = (over) => ({
  id: 'x', driver: 'מוהנד', delivery_date: '2026-11-10', source_type: 'delivery', customer_name: 'לקוח', city: 'חיפה',
  completed_at: null, order_items: null, pickup_lines: null, call_number: null, device_desc: null, doc: null, ...over,
});

test('מנוף לפי המק"ט, לא לפי המילה בתיאור', () => {
  assert.equal(itemKind([{ part: 'G175', desc: 'מנוף חשמלי SUNRISE' }]), 'crane');
  assert.equal(itemKind([{ part: 'SLING12', desc: 'ערסל למנוף' }]), 'accessories');
  assert.equal(itemKind([{ part: 'השתתפות', desc: 'השתתפות עצמית בגין רכישת מנוף' }]), 'accessories');
});

test('כיסא ממונע, כיסא ואביזרים', () => {
  assert.equal(itemKind([{ part: 'P1', desc: 'כיסא ממונע Q300' }]), 'power_chair');
  assert.equal(itemKind([{ part: 'FLIP XP', desc: 'כסא טילט/ריקליין ילדים PLIP' }]), 'chair');
  assert.equal(itemKind([{ part: 'JEV1818F', desc: 'כרית ויסקו 45X45' }]), 'accessories');
  assert.equal(itemKind([{ part: 'G1', desc: 'גרדיאן שלמות רוחב מושב 45 תוצרת SUNRISE MEDICAL' }]), 'chair');
  assert.equal(itemKind([{ part: 'B1', desc: 'חגורת בטיחות כ ידני 16 G-BRE-EC4' }]), 'accessories');
  assert.equal(itemKind([{ part: 'B2', desc: "מצבר ג'ל כמסופק עם הכיסא המקורי" }]), 'accessories');
  assert.equal(itemKind([{ part: '136082', desc: 'סט טבעות עגינה לכיסא XCAPE' }]), 'accessories');
  assert.equal(itemKind([{ part: '4R16', desc: 'גב הטייה 40 ר.פ.מ.גרדיאן תוצרת SUNRISE MEDICAL' }]), 'chair');
  assert.equal(itemKind([{ part: 'Q6', desc: 'כסא גלגלים ממונע Q6EDGE HD' }]), 'power_chair');
  assert.equal(itemKind([{ part: 'X', desc: 'Bathmobile 2-Commode & Shower chair' }]), 'chair');
  assert.equal(itemKind([]), 'none');
});

test('מנוף גובר על כיסא באותה הזמנה', () => {
  assert.equal(itemKind([{ part: 'X', desc: 'כסא רחצה' }, { part: 'G150E', desc: 'מנוף' }]), 'crane');
});

test('קטגוריות: שירות ומשימה בלי פריט, לקוח חדש בלי הזמנה נספר כאספקה', () => {
  assert.equal(categoryOf('service', 'none'), 'ביקור שירות');
  assert.equal(categoryOf('task', 'none'), 'משימה');
  assert.equal(toWorkItem(row({ source_type: 'customer' })).category, 'אספקה · בלי פירוט פריט');
});

test('משימה מציגה את ההערה', () => {
  assert.equal(toWorkItem(row({ source_type: 'task', notes: ' להחליף מצבר ' })).what, 'להחליף מצבר');
});

test('איסוף נקרא משורות האיסוף, אספקה משורות ההזמנה', () => {
  const p = toWorkItem(row({ source_type: 'pickup', pickup_lines: [{ part: 'G175', desc: 'מנוף' }], order_items: [{ part: 'Z', desc: 'כרית' }] }));
  assert.equal(p.category, 'איסוף · מנוף');
  const d = toWorkItem(row({ order_items: [{ part: 'Z', desc: 'כרית', qty: 2 }] }));
  assert.equal(d.category, 'אספקה · אביזרים בלבד');
  assert.equal(d.what, '2 × כרית');
});

test('סיכום לעובד: ספירה לפי קטגוריה וסדר עמודות קבוע', () => {
  const items = [
    toWorkItem(row({ source_type: 'pickup', pickup_lines: [{ part: 'G175' }] })),
    toWorkItem(row({ order_items: [{ part: 'G175' }] })),
    toWorkItem(row({ order_items: [{ part: 'G175' }] })),
    toWorkItem(row({ driver: 'רודי', source_type: 'service' })),
  ];
  const s = summarize(items);
  assert.deepEqual(s.usedCategories, ['אספקה · מנוף', 'איסוף · מנוף', 'ביקור שירות']);
  assert.equal(s.workers[0].driver, 'מוהנד');
  assert.equal(s.workers[0].total, 3);
  assert.equal(s.workers[0].byCategory['אספקה · מנוף'], 2);
});

test('חודש ברירת מחדל = הקודם, וטווח החודש', () => {
  assert.equal(defaultMonth(new Date(2026, 11, 3)), '2026-11');
  assert.equal(defaultMonth(new Date(2026, 0, 5)), '2025-12');
  assert.deepEqual(monthRange('2026-11'), { from: '2026-11-01', to: '2026-11-30' });
  assert.deepEqual(monthRange('2028-02'), { from: '2028-02-01', to: '2028-02-29' });
});

test('כותרת מקובצת: אספקה ואיסוף מעל סוגי הפריט, שירות בלי תת-עמודות', async () => {
  const { headerGroups } = await import('../src/lib/work-report.ts');
  assert.deepEqual(headerGroups(['אספקה · מנוף', 'אספקה · כיסא', 'איסוף · מנוף', 'ביקור שירות']), [
    { group: 'אספקה', subs: ['מנוף', 'כיסא'] },
    { group: 'איסוף', subs: ['מנוף'] },
    { group: 'ביקור שירות', subs: [] },
  ]);
});

test('האקסל: גיליון סיכום ימין-לשמאל עם הספירות, וגיליון פירוט לכל עובד', async () => {
  const XLSX = await import('xlsx');
  const { buildWorkReportBook } = await import('../src/lib/work-report-xlsx.ts');
  const items = [
    toWorkItem(row({ order_items: [{ part: 'G175' }] })),
    toWorkItem(row({ source_type: 'pickup', pickup_lines: [{ part: 'R', desc: 'כסא גלגלים RUBIX' }] })),
    toWorkItem(row({ driver: 'רודי', source_type: 'task', notes: 'מצבר' })),
  ];
  const buf = XLSX.write(buildWorkReportBook('2026-11', items), { type: 'buffer', bookType: 'xlsx' });
  const wb = XLSX.read(buf, { type: 'buffer' });
  assert.deepEqual(wb.SheetNames, ['סיכום', 'מוהנד', 'רודי']);
  assert.equal(wb.Workbook?.Views?.[0]?.RTL, true);
  const sum = XLSX.utils.sheet_to_json(wb.Sheets['סיכום'], { header: 1 });
  assert.deepEqual(sum[2], ['עובד', 'אספקה · מנוף', 'איסוף · כיסא', 'משימה', 'סה"כ']);
  assert.deepEqual(sum[3], ['מוהנד', 1, 1, 0, 2]);
  const det = XLSX.utils.sheet_to_json(wb.Sheets['רודי'], { header: 1 });
  assert.equal(det[2][7], 'מצבר');
});
