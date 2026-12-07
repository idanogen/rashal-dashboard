/**
 * היעדרויות של נהגים וטכנאים: עזרי תצוגה טהורים (בלי ייבוא, כדי שייבדקו).
 *
 * 🔴 החוק עצמו ("האם אפשר לשבץ") חי במסד בלבד: `absence_covers` והשער
 * `trg_calendar_stop_absence_gate` (מיגרציה 20261207_assignee_absences). כאן רק
 * מה שהמסך מציג: מי לא זמין ביום, איך לכתוב את הטווח, ואיך לזהות את הודעת
 * החסימה שחוזרת מהמסד כדי להציג אותה נקי.
 */

export interface Absence {
  id: string;
  assignee: string;
  /** YYYY-MM-DD */
  startDate: string;
  /** YYYY-MM-DD, כולל */
  endDate: string;
  /** 'HH:MM' או null = יום שלם */
  startTime: string | null;
  endTime: string | null;
  note: string | null;
}

/** ההיעדרות של העובד שחלה על היום, או null. כשיש כמה, יום שלם קודם. */
export function absenceOn(list: readonly Absence[], name: string, date: string): Absence | null {
  const hits = list.filter((a) => a.assignee === name && a.startDate <= date && date <= a.endDate);
  if (hits.length === 0) return null;
  return hits.find((a) => !a.startTime) ?? hits[0];
}

/** כל ההיעדרויות שחלות על יום, ממוינות לפי שם. */
export function absencesOnDay(list: readonly Absence[], date: string): Absence[] {
  return list
    .filter((a) => a.startDate <= date && date <= a.endDate)
    .sort((a, b) => a.assignee.localeCompare(b.assignee, 'he'));
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const hhmm = (t: string) => t.slice(0, 5);

/** "ב-13/12", "מ-13/12 עד 16/12", ועם שעות " בין 08:00 ל-12:00". */
export function absenceRange(a: Pick<Absence, 'startDate' | 'endDate' | 'startTime' | 'endTime'>): string {
  const days = a.startDate === a.endDate ? `ב-${ddmm(a.startDate)}` : `מ-${ddmm(a.startDate)} עד ${ddmm(a.endDate)}`;
  return a.startTime && a.endTime ? `${days} בין ${hhmm(a.startTime)} ל-${hhmm(a.endTime)}` : days;
}

/** תווית קצרה ליד שם בבורר: "לא זמין עד 16/12" או "לא זמין 08:00-12:00". */
export function absenceShortLabel(a: Absence): string {
  if (a.startTime && a.endTime) return `לא זמין ${hhmm(a.startTime)}-${hhmm(a.endTime)}`;
  return a.startDate === a.endDate ? 'לא זמין היום' : `לא זמין עד ${ddmm(a.endDate)}`;
}

/** היעדרות של יום שלם חוסמת בחירה בבורר. חלקית מוצגת עם השעות ונשארת לבחירה. */
export function blocksWholeDay(a: Absence | null): boolean {
  return !!a && !a.startTime;
}

/**
 * הודעת החסימה של המסד ("לא ניתן לשבץ ל... : לא זמין ..."), בלי הקידומת
 * שהשכבה שלנו מוסיפה ("rescheduleStop: "). אחרת null.
 */
export function absenceBlockMessage(err: unknown): string | null {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const i = msg.indexOf('לא ניתן לשבץ ל');
  if (i < 0 || !msg.includes('לא זמין')) return null;
  return msg.slice(i).trim();
}

export const ABSENCE_HINT = 'לשינוי: לקצר או למחוק את ההיעדרות במסך צוות השטח';

/** תקינות הטופס לפני שליחה. מחזיר הודעה, או null כשהכל בסדר. */
export function validateAbsenceInput(v: {
  assignee: string; startDate: string; endDate: string; partial: boolean; startTime: string; endTime: string;
}): string | null {
  if (!v.assignee) return 'צריך לבחור עובד';
  if (!v.startDate || !v.endDate) return 'צריך תאריך התחלה וסיום';
  if (v.endDate < v.startDate) return 'תאריך הסיום לפני תאריך ההתחלה';
  if (v.partial) {
    if (!v.startTime || !v.endTime) return 'צריך שעת התחלה וסיום';
    if (v.endTime <= v.startTime) return 'שעת הסיום לפני שעת ההתחלה';
  }
  return null;
}
