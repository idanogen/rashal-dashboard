/**
 * פתיחת קריאת שירות בפריוריטי ממסך המנופים (עידן 26/11/2026). קובץ טהור, בלי ייבוא, כדי שייבדק.
 * הכתיבה עצמה: RPC `crane_call_request` → `crane_call_requests` → פונקציה `rashal-call-open`.
 */

/** קוד התקלה ונוסח התאור, כמו שאילונה פותחת ביד (SC2604314/15). קוד 123 = הכרעת עידן. */
export const CRANE_CALL_FAULT_CODE = '123';
export const CRANE_CALL_DEFAULT_TEXT =
  'יש לוודא תקינות כל מכלולי המנוף, לתת דגשים ללקוח על בקרת הערסל, ולהחתים הלקוח ששניהם בוצעו';

/** הסטטוסים בפריוריטי שבהם הקריאה עוד פתוחה. אותה רשימה ב-crane_open_calls במסד. */
export const OPEN_CALL_STATUSES = ['לביצוע', 'שובצה', 'להמשך טיפול'] as const;

interface CraneLike {
  id: string;
  deviceNumber: string;
  customerIdNumber?: string;
  customerName?: string;
  shipDate?: string;
  returnedAt?: string;
  cancelledAt?: string;
}

/**
 * המנוף חזר מהלקוח ולא נשלח שוב: ההחזרה האחרונה מאוחרת מהמשלוח האחרון (או שאין משלוח).
 * 🔴 אותו כלל בדיוק ב-crane_call_request במסד (מיגרציה 20261126_crane_call_open.sql).
 */
export function craneReturned(c: Pick<CraneLike, 'shipDate' | 'returnedAt'>): boolean {
  if (!c.returnedAt) return false;
  return !c.shipDate || c.returnedAt > c.shipDate;
}

export type CallBlock =
  | { kind: 'cancelled' }
  | { kind: 'no_customer' }
  | { kind: 'returned'; returnedAt: string; others: CraneLike[] };

/**
 * למה אי אפשר לפתוח קריאה על המנוף הזה, או null כשאפשר.
 * מנוף שחזר: מציגים את המנופים האחרים של אותו לקוח שלא חזרו, כי עליהם אילונה פותחת בפועל
 * (טימצ'נקו 26/11: 17515127714 חזר 04/08, המכשיר החי 208250618007).
 */
export function craneCallBlock(c: CraneLike, all: CraneLike[]): CallBlock | null {
  if (c.cancelledAt) return { kind: 'cancelled' };
  if (!c.customerIdNumber?.trim()) return { kind: 'no_customer' };
  if (craneReturned(c)) {
    const others = all.filter(
      (o) => o.id !== c.id && !o.cancelledAt && !craneReturned(o) && sameCustomer(o, c),
    );
    return { kind: 'returned', returnedAt: c.returnedAt!, others };
  }
  return null;
}

function sameCustomer(a: CraneLike, b: CraneLike): boolean {
  const n = (s?: string) => (s ?? '').trim().replace(/^0+/, '');
  return !!n(a.customerIdNumber) && n(a.customerIdNumber) === n(b.customerIdNumber);
}

export type RequestState = 'pending' | 'sending' | 'done' | 'failed' | 'unknown';

export interface CraneCallRequest {
  id: number;
  deviceNumber: string;
  state: RequestState;
  docno: string | null;
  error: string | null;
  createdAt: string;
  requestedByName: string | null;
}

export interface OpenCall {
  deviceSerial: string;
  docno: string;
  status: string;
  openedAt: string;
  openedBy: string | null;
}

export type CallMark =
  | { kind: 'open'; docno: string; status: string; openedAt: string; openedBy: string | null }
  | { kind: 'sending'; since: string }
  | { kind: 'failed'; error: string; at: string }
  | { kind: 'unknown'; error: string; at: string }
  | null;

/**
 * הסימון בשורת המנוף. קריאה פתוחה בפריוריטי גוברת (גם כשנפתחה ביד). בקשה שלנו שבדרך,
 * או שהסתיימה אבל הקריאה עוד לא נמשכה, מוצגת מהבקשה. כשל מוצג עד שנפתחת קריאה.
 */
export function craneCallMark(open: OpenCall | undefined, req: CraneCallRequest | undefined): CallMark {
  if (open) return { kind: 'open', docno: open.docno, status: open.status, openedAt: open.openedAt, openedBy: open.openedBy };
  if (!req) return null;
  if (req.state === 'pending' || req.state === 'sending') return { kind: 'sending', since: req.createdAt };
  if (req.state === 'done' && req.docno) {
    return { kind: 'open', docno: req.docno, status: 'לביצוע', openedAt: req.createdAt, openedBy: req.requestedByName };
  }
  if (req.state === 'unknown') return { kind: 'unknown', error: req.error ?? 'פריוריטי לא ענתה', at: req.createdAt };
  if (req.state === 'failed') return { kind: 'failed', error: req.error ?? 'הפתיחה נכשלה', at: req.createdAt };
  return null;
}

/** מפתח השוואה למספר מכשיר: בלי רווחים ובלי אפסים מובילים. */
export function serialMatchKey(s: string | null | undefined): string {
  return (s ?? '').replace(/\s+/g, '').replace(/^0+/, '');
}
