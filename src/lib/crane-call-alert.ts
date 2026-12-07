/**
 * קריאת מנוף חדשה שקופצת בחלון חוסם (עידן 07/12/2026). קובץ טהור, בלי ייבוא, כדי שייבדק.
 * המסד: `crane_call_alerts_pending()` / `crane_call_alert_ack()` (מיגרציה 20261207_crane_call_alerts.sql).
 */

/** כמה זמן מחזיקים את הכפתור כדי לסגור. עידן: 2 שניות, אחר כך שנייה וחצי, ובסוף שנייה (07/12). */
export const HOLD_MS = 1000;

export interface AlertSeen {
  name: string;
  at: string;
}

export interface CraneCallAlert {
  callId: string;
  docno: string;
  customerName: string;
  customerNumber: string | null;
  city: string | null;
  address: string | null;
  phone: string | null;
  deviceName: string;
  deviceSerial: string | null;
  fault: string | null;
  fund: string | null;
  openedBy: string | null;
  openedAt: string | null;
  arrivedAt: string;
  seenBy: AlertSeen[];
}

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** שורה מהפונקציה במסד. שורה בלי מזהה קריאה נזרקת, כי אי אפשר לאשר אותה. */
export function mapAlertRows(rows: unknown): CraneCallAlert[] {
  if (!Array.isArray(rows)) return [];
  const out: CraneCallAlert[] = [];
  for (const r of rows as Row[]) {
    const callId = str(r?.call_id);
    if (!callId) continue;
    const seen = Array.isArray(r.seen_by) ? (r.seen_by as Row[]) : [];
    out.push({
      callId,
      docno: str(r.docno) ?? '',
      customerName: str(r.customer_name) ?? 'לקוח בלי שם',
      customerNumber: str(r.customer_number),
      city: str(r.city),
      address: str(r.address),
      phone: str(r.phone),
      deviceName: str(r.device_name) ?? '',
      deviceSerial: str(r.device_serial),
      fault: str(r.fault),
      fund: str(r.fund),
      openedBy: str(r.opened_by),
      openedAt: str(r.opened_at),
      arrivedAt: str(r.arrived_at) ?? '',
      seenBy: seen.flatMap((s) => (str(s?.name) && str(s?.at) ? [{ name: str(s.name)!, at: str(s.at)! }] : [])),
    });
  }
  return out;
}

/** ההחזקה הושלמה רק אם עבר הזמן המלא. שחרור מוקדם אינו אישור. */
export function holdCompleted(startedAt: number, now: number): boolean {
  return now - startedAt >= HOLD_MS;
}

/** כותרת הלשונית כשיש קריאות שמחכות, כדי שתיראה גם כשעובדים בפריוריטי. */
export function alertTabTitle(count: number, base: string): string {
  return count > 0 ? `(${count}) קריאת מנוף חדשה · ${base}` : base;
}

/** "כתובת, עיר" בלי פסיק יתום ובלי עיר שכבר כתובה בכתובת. */
export function alertPlace(a: Pick<CraneCallAlert, 'address' | 'city'>): string {
  if (a.address && a.city && !a.address.includes(a.city)) return `${a.address}, ${a.city}`;
  return a.address ?? a.city ?? '';
}

/** האחרונה שהגיעה, כדי לדעת אם להקפיץ התראת דפדפן על קריאה שעוד לא הוצגה. */
export function newestId(alerts: CraneCallAlert[]): string | null {
  return alerts.length ? alerts[alerts.length - 1].callId : null;
}
