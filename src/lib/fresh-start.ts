/**
 * מסך נקי בבוקר (עידן, 07/12/2026).
 *
 * 🔴 הרקע: סינונים וקיפולים נזכרים בדפדפן ושורדים רענון, ולכן עובד במשרד
 * פותח בבוקר מסך שמסונן מאתמול ורואה תמונה חלקית בלי לשים לב. מעכשיו כל
 * יום עבודה חדש, וגם חזרה אחרי 5 שעות בלי מגע, מתחילים מברירת המחדל של
 * כל מסך.
 *
 * ⭐ "יום חדש" = תאריך שונה בשעון ישראל, כשהיום מתחלף ב-04:00 ולא בחצות.
 * כך מי שעובד ב-23:59 ולוחץ שוב ב-00:01 לא מאבד את המסך באמצע עבודה, ומי
 * שפותח ב-07:00 אחרי שעבד אתמול ב-22:00 מקבל מסך נקי (גם בלי 5 שעות).
 *
 * ⭐ מה מתאפס: מפתחות `collapse:*` (כל אזור מתקפל, גם המפתחות שנבנים
 * דינמית) ושלושה סינונים בשם. מה לא: התחברות, לוגים, מטמון ערים, שומר
 * הרענון. כל מפתח חדש ב-localStorage חייב להופיע באחת משתי הרשימות
 * (בדיקה ב-`test/fresh-start.test.mjs` סורקת את הקוד).
 *
 * קובץ טהור, בלי ייבוא, כדי שייבדק ב-node --test.
 */

/** חותמת הפעילות האחרונה, משותפת לכל הלשוניות בדפדפן. */
export const ACTIVITY_KEY = 'rashal:lastActivity';

export const IDLE_LIMIT_MS = 5 * 60 * 60 * 1000;

/** שעה בשעון ישראל שבה מתחלף "יום העבודה". */
export const DAY_START_HOUR = 4;

/** כל אזור מתקפל נשמר תחת הקידומת הזאת (חוזה עם usePersistedCollapse). */
export const COLLAPSE_PREFIX = 'collapse:';

/** סינונים שנזכרים בשם. כפילויות: הסתרה שמסתירה רשומות, ולכן סינון. */
export const FILTER_KEYS: readonly string[] = [
  'rashal:calendarTypeFilter',
  'rashal:fundFilter',
  'rashal:dedup-enabled',
];

/** מפתחות שנשארים: לא סינון ולא קיפול. */
export const KEEP_KEYS: readonly string[] = [
  ACTIVITY_KEY,
  'rashal:telemetry:v1',
  'geo:cityCenters:v2',
  'rashal:autoReload',
  'rashal:freshStartReload',
];

export function shouldClearKey(key: string): boolean {
  return key.startsWith(COLLAPSE_PREFIX) || FILTER_KEYS.includes(key);
}

export function keysToClear(keys: readonly string[]): string[] {
  return keys.filter(shouldClearKey);
}

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jerusalem',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** יום העבודה של רגע נתון: תאריך ישראל, כשהיום מתחיל ב-04:00. */
export function workDay(ms: number): string {
  return dayFormat.format(new Date(ms - DAY_START_HOUR * 60 * 60 * 1000));
}

/** פענוח החותמת. כל דבר שאינו מספר חיובי = אין חותמת. */
export function parseStamp(raw: string | null): number | null {
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export type StaleReason = 'new-day' | 'idle';

/**
 * האם המסך "ישן" ביחס לפעילות האחרונה, ולמה. null = לא.
 * 🔴 אין חותמת = הטעינה הראשונה אחרי הפריסה (או דפדפן חדש): לא מאפסים,
 * רק מתחילים לספור. אחרת הרענון האוטומטי לגרסה החדשה היה מוחק לכולם את
 * הסינונים באמצע יום עבודה, בלי שאף אחד מהכללים מתקיים.
 * 🔴 שעון שחזר אחורה (now < last) אינו סיבה לאיפוס: עדיף מסך מסונן על
 * איפוס באמצע עבודה בגלל סנכרון שעון.
 */
export function staleReason(last: number | null, now: number): StaleReason | null {
  if (last === null) return null;
  if (now < last) return null;
  if (now - last >= IDLE_LIMIT_MS) return 'idle';
  if (workDay(last) !== workDay(now)) return 'new-day';
  return null;
}
