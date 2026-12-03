import { isCraneModel } from './crane-identity.ts';

/**
 * דוח עבודה חודשי לפי עובד (עמי 02/12, עידן 03/12/2026).
 *
 * הרקע: מוהנד עובד כקבלן משנה, והתשלום שונה לכל סוג עבודה. עמי עבר יום יום קריאה קריאה כדי לספור.
 * כאן: כל עצירה שסומנה "בוצע" בחודש, לפי יום העבודה (`delivery_date`), מסווגת לסוג אחד, ונספרת
 * לכל עובד. הסיווג לפי מה שנמסר או נאסף בפועל (שורות ההזמנה או האיסוף), לא לפי שם הלקוח.
 *
 * 🔴 מנוף לפי המק"ט בלבד (`isCraneModel`), כמו בכל המערכת: "מנוף" בתיאור מופיע גם בערסל ובהשתתפות.
 * קובץ טהור, נבדק ב-test/work-report.test.mjs.
 */

export type WorkAction = 'delivery' | 'pickup' | 'service' | 'task' | 'other';
export type ItemKind = 'crane' | 'power_chair' | 'chair' | 'accessories' | 'none';

export interface WorkLine {
  part?: string | null;
  desc?: string | null;
  qty?: number | null;
}

export interface WorkStopRow {
  id: string;
  driver: string | null;
  delivery_date: string;
  source_type: string;
  customer_name: string | null;
  city: string | null;
  completed_at: string | null;
  order_items: WorkLine[] | null;
  pickup_lines: WorkLine[] | null;
  call_number: string | null;
  device_desc: string | null;
  doc: string | null;
}

export interface WorkItem {
  id: string;
  driver: string;
  date: string;
  action: WorkAction;
  kind: ItemKind;
  category: string;
  customer: string;
  city: string;
  doc: string;
  what: string;
}

export const ACTION_LABEL: Record<WorkAction, string> = {
  delivery: 'אספקה', pickup: 'איסוף', service: 'ביקור שירות', task: 'משימה', other: 'אחר',
};

const KIND_LABEL: Record<ItemKind, string> = {
  crane: 'מנוף', power_chair: 'כיסא ממונע', chair: 'כיסא', accessories: 'אביזרים בלבד', none: '',
};

/** סדר העמודות בדוח: אספקות, איסופים, ואז שירות ומשימות. */
export const CATEGORY_ORDER = [
  'אספקה · מנוף', 'אספקה · כיסא ממונע', 'אספקה · כיסא', 'אספקה · אביזרים בלבד',
  'איסוף · מנוף', 'איסוף · כיסא ממונע', 'איסוף · כיסא', 'איסוף · אביזרים בלבד',
  'ביקור שירות', 'משימה', 'אחר',
] as const;

const POWER_RE = /ממונע|חשמלי.*כס|כס.*חשמלי|קלנועית/u;
// גרדיאן ורוביקס הם דגמי כיסא גלגלים (126 שורות "גרדיאן שלמות" באוקטובר-נובמבר). "כ ידני" בשורת אביזר אינו כיסא.
const CHAIR_RE = /כסא|כיסא|כ"ג|עגלה|טילט|ריקליין|גרדיאן|רוביקס|טיולון|chair|commode/iu;

/** הפריט הכבד ביותר בשורות קובע: מנוף, אחר כך כיסא ממונע, אחר כך כיסא, ואם אין, אביזרים. */
export function itemKind(lines: WorkLine[] | null | undefined): ItemKind {
  const rows = (lines ?? []).filter((l) => (l.part ?? '').trim() || (l.desc ?? '').trim());
  if (rows.length === 0) return 'none';
  if (rows.some((l) => isCraneModel(l.part))) return 'crane';
  if (rows.some((l) => POWER_RE.test(l.desc ?? ''))) return 'power_chair';
  if (rows.some((l) => CHAIR_RE.test(l.desc ?? ''))) return 'chair';
  return 'accessories';
}

function actionOf(sourceType: string): WorkAction {
  if (sourceType === 'delivery' || sourceType === 'customer') return 'delivery';
  if (sourceType === 'pickup' || sourceType === 'service' || sourceType === 'task') return sourceType;
  return 'other';
}

export function categoryOf(action: WorkAction, kind: ItemKind): string {
  if (action !== 'delivery' && action !== 'pickup') return ACTION_LABEL[action];
  // לקוח חדש בלי הזמנה מקושרת: אין שורות, נספר כאספקה בלי פירוט פריט.
  const k = kind === 'none' ? 'accessories' : kind;
  return `${ACTION_LABEL[action]} · ${KIND_LABEL[k]}`;
}

function describe(lines: WorkLine[] | null | undefined): string {
  return (lines ?? [])
    // השתתפות עצמית היא שורת חיוב, לא פריט שנמסר.
    .filter((l) => (l.desc ?? '').trim() && !/^השתתפות/u.test((l.part ?? '').trim()))
    .map((l) => ((l.qty ?? 1) > 1 ? `${l.qty} × ${l.desc!.trim()}` : l.desc!.trim()))
    .join(' · ');
}

export function toWorkItem(r: WorkStopRow): WorkItem {
  const action = actionOf(r.source_type);
  const lines = action === 'pickup' ? r.pickup_lines : r.order_items;
  const kind = action === 'delivery' || action === 'pickup' ? itemKind(lines) : 'none';
  return {
    id: r.id,
    driver: (r.driver ?? '').trim() || 'לא משויך',
    date: r.delivery_date,
    action,
    kind,
    category: categoryOf(action, kind),
    customer: r.customer_name ?? '',
    city: r.city ?? '',
    doc: r.call_number ?? r.doc ?? '',
    what: action === 'service' ? (r.device_desc ?? '') : describe(lines),
  };
}

export interface WorkerSummary {
  driver: string;
  total: number;
  byCategory: Record<string, number>;
}

/** סיכום לכל עובד, הגדול למעלה. רק קטגוריות שיש בהן משהו מופיעות בעמודות (`usedCategories`). */
export function summarize(items: readonly WorkItem[]): { workers: WorkerSummary[]; usedCategories: string[] } {
  const map = new Map<string, WorkerSummary>();
  for (const it of items) {
    const w = map.get(it.driver) ?? { driver: it.driver, total: 0, byCategory: {} };
    w.total += 1;
    w.byCategory[it.category] = (w.byCategory[it.category] ?? 0) + 1;
    map.set(it.driver, w);
  }
  const used = new Set(items.map((i) => i.category));
  const usedCategories = [
    ...CATEGORY_ORDER.filter((c) => used.has(c)),
    ...[...used].filter((c) => !(CATEGORY_ORDER as readonly string[]).includes(c)).sort(),
  ];
  const workers = [...map.values()].sort((a, b) => b.total - a.total || a.driver.localeCompare(b.driver, 'he'));
  return { workers, usedCategories };
}

/** החודש הקודם כברירת מחדל, כי הדוח מוגש בתחילת החודש על החודש שעבר. `YYYY-MM`. */
export function defaultMonth(now: Date): string {
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** הימים הראשון והאחרון של חודש `YYYY-MM`, כתאריכים מקומיים. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

/** כותרת בשתי שורות: "אספקה" מעל מנוף/כיסא/..., ו"ביקור שירות" כעמודה אחת בגובה שתי השורות. */
export function headerGroups(categories: readonly string[]): { group: string; subs: string[] }[] {
  const out: { group: string; subs: string[] }[] = [];
  for (const c of categories) {
    const [group, sub] = c.split(' · ');
    const last = out[out.length - 1];
    if (sub && last?.group === group) last.subs.push(sub);
    else out.push({ group, subs: sub ? [sub] : [] });
  }
  return out;
}
