import { supabase } from '@/lib/supabase';
// 🔴 **טיפוסי הציוד חיים במודול שנבדק ביחידה, ולא כאן.** שתי הגדרות
// לאותה צורה נפרדות זו מזו בשקט, וזה בדיוק מה שקרה כאן פעם.
import type { MatchKind, OpenItem, MatchCounts, CustomerStock } from '@/lib/customer-answer';
export type { StockItem, CustomerStock } from '@/lib/customer-answer';
import type { CustomerCall } from '@/lib/customer-calls';

/**
 * הכרטיס מגיע מהמסד בקריאה אחת.
 *
 * ⭐ **דרך RPC ולא דרך נקודת קצה בוורסל, וזו לא בחירת נוחות.** הפרויקט
 * על תוכנית Hobby שתקרתה **12 פונקציות לפריסה**, והקובץ ה-13 בנה
 * בהצלחה ואז הפיל את הפריסה בשלב `Deploying outputs`.
 * [[vercel_hobby_twelve_function_cap]]
 *
 * 🔴 **וההרשאה נאכפת בפונקציה עצמה** (`is_office_staff`), לא במסך.
 * מסך שרק מסתיר כפתורים משאיר את הנתונים פתוחים בדיוק כמו קודם.
 */

export interface CustomerHit {
  customer_number: string | null;
  customer_name: string | null;
  phone: string | null;
  phone_local: string | null;
  city: string | null;
  match_kind: MatchKind;
  score: number;
  /** הביקור האחרון שקרה בפועל (בקשת עמי 30/08): מודגש בתוצאה כשהוא טרי. */
  last_visit_date: string | null;
  last_visit_driver: string | null;
  last_visit_outcome: 'completed' | 'not_completed' | null;
}

/** הודעה מהשרשור של העצירה, כפי שהנהג (או המשרד) כתב אותה. */
export interface TimelineMessage {
  by: string | null;
  text: string;
  at: string;
}

export interface TimelineEvent {
  at: string;
  /**
   * 07/09/2026: `photo` ו-`comment` הן הודעות ותמונות מהשטח שאינן שייכות
   * לביקור שכבר בוצע (על הזמנה, קריאה, או עצירה שטרם בוצעה). מה שכן שייך
   * לביקור יושב על שורת ה-`stop` עצמה ב-`messages` ו-`photos`.
   */
  kind: 'order' | 'call' | 'pickup' | 'stop' | 'note' | 'survey' | 'wa' | 'equipment' | 'returned' | 'photo' | 'comment';
  title: string;
  ref: string | null;
  detail: string | null;
  match: MatchKind | null;
  /** מי כתב / צילם / ביקר */
  by?: string | null;
  messages?: TimelineMessage[];
  photos?: string[];
  /** 24/11/2026: העצירה של שורת ביקור, לטפסים החתומים שלה. */
  stopId?: string | null;
  /** 24/11/2026: מספרי המסמכים של השורה (הזמנה/קריאה/איסוף של ביקור, SH של תעודה). */
  refs?: string[] | null;
}

export interface CustomerCardData {
  ok: boolean;
  error?: string;
  customer: {
    customerNumber: string | null;
    name: string | null;
    phone: string | null;
    /**
     * 🔴 **איך הלקוח זוהה.** `survey` פירושו שהטלפון שכותב אינו הטלפון
     * שרשום בפריוריטי, והחיבור נעשה דרך שם שנשמר על סקר ששלחנו לטלפון
     * הזה. זה מספיק חזק כדי להציג, ולא מספיק חזק כדי לשתוק עליו.
     */
    identifiedBy?: 'number' | 'phone' | 'document' | 'survey' | null;
    identifiedHint?: string | null;
    city: string | null;
    address: string | null;
    healthFund: string | null;
    agent: string | null;
  };
  open: {
    orders: OpenItem[];
    calls: OpenItem[];
    pickups: OpenItem[];
    notes: { ref: string | null; date: string | null; status: string | null; total: number | null }[];
  };
  timeline: TimelineEvent[];
  wa: null | {
    phone: string | null;
    lastInboundAt: string | null;
    unansweredSince: string | null;
    readAt: string | null;
    messageCount: number | null;
    messages: { direction: 'in' | 'out'; body: string | null; at: string; status: string | null }[];
  };
  stock: CustomerStock;
  surveys: { at: string; q1: number | null; q2: number | null; comment: string | null; driver: string | null }[];
  documents: {
    notes: { ref: string | null; date: string | null; status: string | null; invoiced: boolean | null; total: number | null }[];
    invoices: { ref: string | null; date: string | null; total: number | null; status: string | null; type: string | null }[];
  };
  match: MatchCounts;
  counts: { orders: number; calls: number; pickups: number; notes: number; stops: number };
}

export async function searchCustomers(query: string): Promise<CustomerHit[]> {
  const q = query.trim();
  if (!q) return [];
  const { data, error } = await supabase.rpc('customer_search', { p_query: q, p_limit: 25 });
  if (error) throw new Error(error.message);
  return (data ?? []) as CustomerHit[];
}

export async function fetchCustomerCard(
  customerNumber: string | null,
  phone: string | null,
): Promise<CustomerCardData> {
  const { data, error } = await supabase.rpc('customer_card', {
    p_customer: customerNumber,
    p_phone: phone,
  });
  if (error) throw new Error(error.message);
  return data as CustomerCardData;
}

/** מפתחות react-query, במקום אחד כדי ששני הצרכנים לא יפצלו את המטמון. */
export const customerCardKey = (num: string | null, phone: string | null) =>
  ['customer-card', num ?? '', phone ?? ''] as const;
export const customerSearchKey = (q: string) => ['customer-search', q] as const;

/**
 * ⭐ כרטיס הלקוח החדש (01/12/2026): כל הקריאות של הלקוח עם הביקורים, ההערות והתמונות.
 * פונקציה נפרדת מ-`customer_card`, כי הציר שם חתוך ל-150 אירועים ובלי מזהה הקריאה.
 * מקבלת את הזהות שהכרטיס כבר הכריע (מספר, טלפון, שם), כדי ששני החלקים לא יתווכחו.
 */
export async function fetchCustomerCalls(
  customerNumber: string | null,
  phone: string | null,
  name: string | null,
): Promise<CustomerCall[]> {
  const { data, error } = await supabase.rpc('customer_calls', {
    p_customer: customerNumber,
    p_phone: phone,
    p_name: name,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as CustomerCall[];
}

export const customerCallsKey = (num: string | null, phone: string | null, name: string | null) =>
  ['customer-calls', num ?? '', phone ?? '', name ?? ''] as const;
