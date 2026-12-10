// ניסוח עברי של "כמה ימים עברו" (עמודת הימים בטבלאות וחלונות הפרטים).
// קובץ טהור בלי ייבוא, כדי שייבדק ב-test/days-label.test.mjs.
// המספר מגיע מ-getDaysSinceCreated, שסופר 24 שעות שעברו ולא ימים בלוח השנה,
// ולכן אין כאן "אתמול"/"שלשום": הזמנה מ-08/12 20:00 שנפתחת ב-10/12 10:00
// היא "לפני יום אחד" ולא "אתמול" (הכרעת עידן 10/12).

/** עמודת הימים בטבלה: היום · יום אחד · יומיים · N ימים */
export function daysCountLabel(days: number): string {
  if (days <= 0) return 'היום';
  if (days === 1) return 'יום אחד';
  if (days === 2) return 'יומיים';
  return `${days} ימים`;
}

/** חלון הפרטים: היום · לפני יום אחד · לפני יומיים · לפני N ימים */
export function daysAgoLabel(days: number): string {
  if (days <= 0) return 'היום';
  return `לפני ${daysCountLabel(days)}`;
}
