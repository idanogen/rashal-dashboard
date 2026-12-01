/**
 * כרטיס הלקוח החדש (עידן 01/12/2026): קריאות השירות של הלקוח, כל אחת עם מה
 * שהלקוח דיווח, הביקורים, ההערות והתמונות. הנתונים מ-`customer_calls` במסד.
 *
 * בלי ייבוא, ולכן נבדק ביחידה (test/customer-calls.test.mjs).
 */

const DAY = 86_400_000;

export interface CallVisit {
  id: string;
  date: string | null;
  driver: string | null;
  status: string | null;
  kind: string | null;
  note: string | null;
  reason: string | null;
  officeNote: string | null;
  arrivedAt: string | null;
  completedAt: string | null;
}

export interface CallThreadItem {
  at: string;
  by: string | null;
  role: string | null;
  stopId: string | null;
  text: string | null;
  photos: string[] | null;
}

export interface CustomerCall {
  id: string;
  docno: string | null;
  openedAt: string;
  priorityStatus: string | null;
  status: string | null;
  callType: string | null;
  serviceType: string | null;
  faultText: string | null;
  faultDesc: string | null;
  deviceName: string | null;
  deviceDesc: string | null;
  deviceSerial: string | null;
  payerFund: string | null;
  healthFund: string | null;
  openedBy: string | null;
  closedBy: string | null;
  closedOn: string | null;
  archivedReason: string | null;
  match: 'number' | 'phone' | 'name' | null;
  visits: CallVisit[];
  thread: CallThreadItem[];
}

const CANCELLED = ['מבוטלת'];
const DONE = ['בוצעה', 'סופית', 'טופל טכנאי'];

export const isCancelled = (c: Pick<CustomerCall, 'priorityStatus' | 'status'>) =>
  CANCELLED.includes(c.priorityStatus ?? '') || c.status === 'בוטל';

/** פתוחה = לא בוצעה ולא בוטלה, לפי פריוריטי (ערוץ הסגירה היחיד). */
export const isOpenCall = (c: Pick<CustomerCall, 'priorityStatus' | 'status'>) =>
  !isCancelled(c) && !DONE.includes(c.priorityStatus ?? '');

export type CallTone = 'done' | 'open' | 'cancelled';

export function callTone(c: Pick<CustomerCall, 'priorityStatus' | 'status'>): CallTone {
  if (isCancelled(c)) return 'cancelled';
  return isOpenCall(c) ? 'open' : 'done';
}

/**
 * מה שהלקוח דיווח: "תאור התקלה" מפריוריטי, ואם אין, קוד התקלה.
 * שורה של מספר טלפון בלבד בסוף התאור (נוהג של המשרד) יורדת, הטלפון כבר בכותרת.
 */
export function reportedText(c: Pick<CustomerCall, 'faultText' | 'faultDesc'>): string {
  const lines = (c.faultText ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^[\d\s\-+()]{9,}$/.test(l));
  const text = lines.join(' · ');
  return text || (c.faultDesc ?? '').trim();
}

export interface DeviceRepeat {
  serial: string;
  device: string | null;
  count: number;
  /** כמה מהן עם ביקור בשטח. */
  visited: number;
  firstAt: string;
  lastAt: string;
  months: number;
}

/**
 * מכשיר שחוזר אלינו: 3 קריאות ומעלה על אותו מספר סידורי ב-12 החודשים האחרונים,
 * בלי מבוטלות. החזקה בראש.
 *
 * 🔴 זה לא הכלל של "קריאה חוזרת" במדדי ההנהלה (`repeat-calls.ts`, פרונטליות בלבד).
 * שם זה צבע על כל הרשימה; כאן זו היסטוריה של לקוח אחד שהמשרד צריך לראות. אצל
 * בס דימטרי כל 15 הקריאות רשומות "טלפונית" בפריוריטי, וחלקן עם ביקור טכנאי.
 */
export function deviceRepeats(calls: CustomerCall[], nowMs = Date.now(), min = 3): DeviceRepeat[] {
  const by = new Map<string, CustomerCall[]>();
  for (const c of calls) {
    const serial = c.deviceSerial?.trim();
    if (!serial || isCancelled(c)) continue;
    const t = new Date(c.openedAt).getTime();
    if (Number.isNaN(t) || nowMs - t > 365 * DAY) continue;
    by.set(serial, [...(by.get(serial) ?? []), c]);
  }
  const out: DeviceRepeat[] = [];
  for (const [serial, list] of by) {
    if (list.length < min) continue;
    const times = list.map((c) => c.openedAt).sort();
    const span = new Date(times[times.length - 1]).getTime() - new Date(times[0]).getTime();
    out.push({
      serial,
      device: list[0].deviceDesc || list[0].deviceName,
      count: list.length,
      visited: list.filter((c) => c.visits.some((v) => v.status === 'completed')).length,
      firstAt: times[0],
      lastAt: times[times.length - 1],
      months: Math.max(1, Math.round(span / (30.4 * DAY))),
    });
  }
  return out.sort((a, b) => b.count - a.count);
}

/** קריאה ראשונה שמתאימה לחיפוש (SC…), לפתיחה וגלילה. */
export function focusedCallId(calls: CustomerCall[], focus: string | null | undefined): string | null {
  const q = (focus ?? '').trim().toUpperCase();
  if (!/^SC\d{4,}$/.test(q)) return null;
  return calls.find((c) => (c.docno ?? '').toUpperCase() === q)?.id ?? null;
}

/** "הגיע 20:15, סיים 21:45" בשעון המקומי של הדפדפן. */
export function visitTimes(v: Pick<CallVisit, 'arrivedAt' | 'completedAt'>): string {
  const hm = (iso: string | null) =>
    iso ? new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', hour12: false }) : null;
  const a = hm(v.arrivedAt);
  const d = hm(v.completedAt);
  return [a && `הגיע ${a}`, d && `סיים ${d}`].filter(Boolean).join(', ');
}

/** כל התמונות של הקריאה מהשטח, לפי הסדר. */
export const callPhotos = (c: Pick<CustomerCall, 'thread'>): { url: string; by: string | null; at: string }[] =>
  c.thread.flatMap((t) => (t.photos ?? []).map((url) => ({ url, by: t.by, at: t.at })));

/** הערות בכתב (בלי שורות שהן רק תמונה). */
export const callNotes = (c: Pick<CustomerCall, 'thread'>) => c.thread.filter((t) => (t.text ?? '').trim());
