import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FORM_DEFINITIONS, findForm, noFormReason, formKindForStop, getFormByKey, stopHasFundForm,
} from '../src/lib/forms/registry.ts';
import {
  buildContext, buildInitialValues, missingRequired, isValidIsraeliId, invalidIds, missingPhotos, splitAddress,
} from '../src/lib/forms/prefill.ts';

/**
 * 🔴 טופס קופה שגוי מול לקוח = טופס שהקופה דוחה, וחיוב שלא משולם. לכן
 * הבחירה לפי הקופה נבדקת על הערכים האמיתיים שבמסד (נמדדו 16/10/2026:
 * "כללית הנדסה", "מכבי", "מאוחדת", "לאומית", "משרד הבריאות", "משרד הבטחון",
 * ובכרטיס הלקוח "קופת חולים לאומית" וכו').
 */

const key = (fund, kind) => findForm(fund, kind)?.key ?? null;

test('אספקה: כל קופה לטופס שלה, כללית על המסך מ-04/11/2026', () => {
  assert.equal(key('כללית הנדסה', 'delivery'), 'clalit-delivery');
  assert.equal(key('כללית', 'delivery'), 'clalit-delivery');
  assert.equal(key('מכבי', 'delivery'), 'maccabi-delivery');
  assert.equal(key('לאומית', 'delivery'), 'leumit-delivery');
  assert.equal(key('קופת חולים לאומית', 'delivery'), 'leumit-delivery');
  assert.equal(key('מאוחדת', 'delivery'), 'meuhedet-delivery');
  assert.equal(!!getFormByKey('clalit-delivery').photoOnly, false);
});

test('החזרה: כללית ומאוחדת בטופס משרד הבריאות, מכבי ולאומית בשלהן', () => {
  assert.equal(key('כללית הנדסה', 'return'), 'moh-return');
  assert.equal(key('מאוחדת', 'return'), 'moh-return');
  assert.equal(key('מכבי', 'return'), 'maccabi-return');
  assert.equal(key('לאומית', 'return'), 'leumit-return');
  // ⏸️ הנחה עד אישור עמי: מטופל של משרד הבריאות מחזיר בטופס של המשרד.
  assert.equal(key('משרד הבריאות', 'return'), 'moh-return');
});

test('תיקון: טופס אחד לכל הקופות, גם כשהקופה לא ידועה', () => {
  for (const f of ['כללית הנדסה', 'מכבי', 'משרד הבטחון', '', null]) {
    assert.equal(key(f, 'repair'), 'moh-repair');
  }
});

test('אין טופס: הסבר במקום שקט', () => {
  assert.equal(key('משרד הבטחון', 'delivery'), null);
  assert.match(noFormReason('משרד הבטחון', 'delivery'), /אין טופס אספקה/);
  assert.match(noFormReason('', 'return'), /לא רשומה/);
  assert.equal(noFormReason('מכבי', 'delivery'), null);
});

test('סוג העצירה קובע את סוג הטופס', () => {
  assert.equal(formKindForStop('delivery'), 'delivery');
  assert.equal(formKindForStop('customer'), 'delivery');
  assert.equal(formKindForStop('service'), 'repair');
  assert.equal(formKindForStop('pickup'), 'return');
  assert.equal(formKindForStop('task'), null);
});

test('ההגדרות שלמות: מפתחות ייחודיים, ושדה חובה אחד לפחות בכל טופס עם שדות', () => {
  const keys = FORM_DEFINITIONS.map((d) => d.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(keys.length, 8);
  for (const d of FORM_DEFINITIONS) {
    const fieldKeys = d.sections.flatMap((s) => s.fields.map((f) => f.key));
    // 🔴 מפתח כפול בטופס = שני שדות שנכתבים לאותו ערך.
    assert.equal(new Set(fieldKeys).size, fieldKeys.length, `${d.key}: מפתח שדה כפול`);
    if (d.photoOnly) {
      assert.ok(d.photos.some((p) => p.required), `${d.key}: טופס צילום בלי צילום חובה`);
    } else {
      // 🔴 הכרעת עידן 28/10/2026: בשטח חובה רק החתימות, אף שדה (ת"ז, סכום) לא חוסם.
      // חריג אחד (29/11/2026): "ביצוע בפועל" בטופס התיקון, כי הוא נכתב לתאור התיקון בפריוריטי.
      const req = d.sections.flatMap((s) => s.fields.filter((f) => f.required).map((f) => f.key));
      const allowed = d.key === 'moh-repair' ? ['work1'] : [];
      assert.deepEqual(req, allowed, `${d.key}: שדות חובה על הטכנאי: ${req.join(', ')}`);
      assert.ok(d.signatures.some((s) => s.required), `${d.key}: אין חתימת חובה`);
    }
  }
});

test('שטר חוב לא נחתם על המסך: בלאומית ובמאוחדת הוא צילום של נייר', () => {
  for (const k of ['leumit-delivery', 'meuhedet-delivery']) {
    const d = getFormByKey(k);
    assert.ok(d.photos.some((p) => p.key === 'promissoryNote'), k);
    const labels = d.sections.flatMap((s) => s.fields.map((f) => f.label)).join(' ');
    assert.doesNotMatch(labels, /עושה השטר/, `${k}: שדות השטר לא אמורים להיות בטופס הדיגיטלי`);
  }
});

const call = {
  customerName: 'כהן משה', phone: '0501234567', address: 'הרצל 12', city: 'רחובות',
  customerNumber: '123', healthFund: 'מכבי', docNumber: 'SC2603612',
  deviceName: 'RUBIX52*48R', deviceDesc: 'כיסא גלגלים רוביקס', deviceSerial: 'S-1',
  installDate: '2025-03-04T00:00:00', faultDesc: 'גלגל שבור',
  lines: [{ name: 'כיסא גלגלים רוביקס', serial: 'S-1', catalog: 'RUBIX52*48R' }],
};

test('מילוי מוקדם מקריאה: שם, כתובת, מכשיר, תאריך מקומי', () => {
  const now = new Date(2026, 9, 16, 23, 30); // 23:30 מקומי, כבר מחר ב-UTC של חלק מהאזורים
  const ctx = buildContext(call, 'דוד גוזלן', now);
  assert.equal(ctx.lastName, 'כהן');
  assert.equal(ctx.firstName, 'משה');
  assert.equal(ctx.address, 'הרצל');
  assert.equal(ctx.houseNumber, '12');
  assert.equal(ctx.fullAddress, 'הרצל 12, רחובות');
  assert.equal(ctx.callNumber, 'SC2603612');
  assert.equal(ctx.today, '2026-10-16');
  const def = getFormByKey('moh-repair');
  const v = buildInitialValues(def, ctx, call.lines);
  assert.equal(v.deviceSerial, 'S-1');
  assert.equal(v.fault1, 'גלגל שבור');
  assert.equal(v.supplierName, 'ר.שעל');
  // ת"ז לא קיימת אצלנו ונשארת ריקה, ומ-28/10 היא לא חוסמת. החובה היחידה (29/11): ביצוע בפועל
  assert.equal(v.idNumber, '');
  assert.deepEqual(missingRequired(def, v), ['חלפים + ביצוע בפועל']);
});

test('שורות האיסוף ממלאות את טבלת המכשירים בטופס ההחזרה', () => {
  const lines = [
    { name: 'מיטה חשמלית', serial: 'B-7', catalog: 'BED1' },
    { name: 'מזרן', serial: '', catalog: 'MAT' },
  ];
  const v = buildInitialValues(getFormByKey('maccabi-return'), buildContext({ customerName: 'לוי דנה', lines }, 'x'), lines);
  assert.equal(v.dev1Name, 'מיטה חשמלית');
  assert.equal(v.dev1Serial, 'B-7');
  assert.equal(v.dev2Name, 'מזרן');
  assert.equal(v.dev3Name, '');
});

test('ת"ז: ספרת ביקורת, ריק אינו שגוי', () => {
  assert.equal(isValidIsraeliId('000000018'), true);
  assert.equal(isValidIsraeliId('18'), true); // ריפוד אפסים
  assert.equal(isValidIsraeliId('123456789'), false);
  assert.equal(isValidIsraeliId(''), true);
  assert.equal(isValidIsraeliId('1234567890'), false);
  const def = getFormByKey('maccabi-delivery');
  assert.deepEqual(invalidIds(def, { idNumber: '123456789' }), ['מספר תעודת הזהות']);
});

test('צילום חובה חסר נתפס, וצילום רשות לא', () => {
  const d = getFormByKey('clalit-delivery');
  // 04/11/2026: טופס הפורטל של כללית הוא צילום רשות, הטופס נחתם על המסך.
  assert.equal(missingPhotos(d, {}).length, 0);
  const required = { ...d, photos: [{ key: 'p', label: 'x', required: true }] };
  assert.equal(missingPhotos(required, {}).length, 1);
  assert.equal(missingPhotos(required, { p: 'data:image/jpeg;base64,x' }).length, 0);
});

test('04/11: טופס כללית = עמוד 1 של מאוחדת עם לוגו אחר, אותם שדות', async () => {
  const { meuhedetDelivery } = await import('../src/lib/forms/definitions/meuhedet.ts');
  const clalit = getFormByKey('clalit-delivery');
  const keysOf = (d, n) => d.sections.slice(0, n).flatMap((s) => s.fields.map((f) => f.key));
  assert.deepEqual(keysOf(clalit, 4), keysOf(meuhedetDelivery, 4));
  assert.equal(clalit.sections.length, 4, 'עמוד אחד: בלי כתב התחייבות, ערב ושטר חוב');
  assert.deepEqual(clalit.signatures.map((s) => s.key), ['customer', 'driver']);
  assert.ok(clalit.photos.every((p) => !p.required), 'צילום הפורטל רשות');
  // התבנית מייבאת PNG ולכן לא נטענת ב-node: נבדקת כטקסט, כמו בדיקות המיגרציות.
  const { readFileSync } = await import('node:fs');
  const layout = readFileSync(new URL('../src/lib/forms/layouts/clalit.ts', import.meta.url), 'utf8');
  const html = readFileSync(new URL('../src/lib/forms/html.ts', import.meta.url), 'utf8');
  assert.ok(layout.includes("from './meuhedet.ts'"), 'הטבלאות מיובאות ממאוחדת, מקור אחד');
  assert.ok(layout.includes('clalit-logo.png'));
  assert.ok(!layout.includes('background:#000') && !layout.includes('רמה אחרת'), 'בלי הפס השחור ובלי הסיסמה');
  assert.ok(html.includes("'clalit-delivery': clalitDeliveryLayout"), 'רשומה ב-LAYOUTS');
});

test('כתובת בלי מספר נשארת שלמה', () => {
  assert.deepEqual(splitAddress('מושב בית עוזיאל'), { street: 'מושב בית עוזיאל', houseNumber: '' });
  assert.deepEqual(splitAddress('הרב קוק 5א'), { street: 'הרב קוק', houseNumber: '5א' });
});

test('28/10: אחריות מהמערכת, לא מהטכנאי', async () => {
  const { underWarrantyOf } = await import('../src/lib/forms/prefill.ts');
  const now = new Date('2026-10-28T10:00:00');
  assert.equal(underWarrantyOf('2027-03-01', now), 'yes');
  assert.equal(underWarrantyOf('2026-10-28', now), 'yes');
  assert.equal(underWarrantyOf('2026-10-27', now), 'no');
  assert.equal(underWarrantyOf(null, now), '');
  const def = getFormByKey('moh-repair');
  const keys = def.sections.flatMap((s) => s.fields.map((f) => f.key));
  for (const gone of ['catalog1', 'cost1', 'kilometers', 'travelCost', 'totalCost']) assert.ok(!keys.includes(gone), gone);
  assert.equal(def.sections.flatMap((s) => s.fields).find((f) => f.key === 'underWarranty').prefill, 'underWarranty');
});

// 29/11/2026 (אבי): אספקה ל"משרד הבריאות" אין לה טופס, והכפתור שלח אותו למסך ריק.
test('stopHasFundForm: אין כפתור כשאין טופס לקופה', () => {
  assert.equal(stopHasFundForm('delivery', 'משרד הבריאות'), false);
  assert.equal(stopHasFundForm('delivery', 'מכבי'), true);
  assert.equal(stopHasFundForm('delivery', null), false);
  assert.equal(stopHasFundForm('delivery', undefined), true, 'קופה שעוד לא נטענה: כמו קודם');
  assert.equal(stopHasFundForm('service', 'משרד הביטחון'), true, 'טופס התיקון אחיד לכל הקופות');
  assert.equal(stopHasFundForm('task', 'מכבי'), false);
});

// 29/11/2026 (שלומי, SC2604225): תאריך הפנייה מפתיחת הקריאה, ו"ביצוע בפועל" חובה.
test('טופס התיקון: תאריך פנייה מתמלא, ביצוע בפועל חובה', () => {
  const def = getFormByKey('moh-repair');
  const ctx = buildContext({ customerName: 'גושו משה', callOpened: '2026-11-22T13:06:00+00:00', installDate: '2025-08-11' }, 'דוד');
  const values = buildInitialValues(def, ctx);
  assert.equal(values.requestDate, ctx.requestDate);
  assert.ok(String(values.requestDate).length > 0, 'תאריך הפנייה ריק');
  assert.ok(String(values.purchaseDate).length > 0, 'תאריך הרכישה ריק');
  assert.ok(missingRequired(def, values).includes('חלפים + ביצוע בפועל'));
  assert.deepEqual(missingRequired(def, { ...values, work1: 'הוחלפו רצועות' }), []);
});
