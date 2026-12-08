// דיווח "יש בעיה" מהשטח ישר למרכז השירות בדנה (08/12/2026).
// הרקע: כל דיווח יצא רק כמייל, ואלון (השגרה שסורקת את הג'ימייל) פתח מכל מייל טיוטת כרטיס עם טביעה
// `email:<thread>`, ולכן דיווח חוזר על אותה תקלה נפתח ככרטיס חדש (#656, #666, #717).
// כאן הטביעה היא מסך + נושא, בלי מזהה הדיווח, בלי שם המדווח ובלי הטקסט החופשי: דיווח חוזר מגדיל מונה.
// החוזה של הקליטה: ~/Idan-HQ/company/service-center/README.md. החלק הטהור נבדק ב-test/svc-report.test.mjs.
// 🔴 שלושה שדות שאסור להשמיט: severity S3 (ברירת המחדל של guard היא S2, שמצלצלת בוואטסאפ),
//    source manual (אחרת הדיווח "תקין" שבא אחריו סוגר את הכרטיס), ו-fingerprint מפורש.

export const SVC_SYSTEM = "rashal-dashboard";
export const SVC_CHECK = "field:problem-report";
const LOGS_URL = "https://rashal-dashboard.vercel.app/admin/app-logs";

export interface FieldProblem {
  received_at: string;
  occurred_at: string;
  user_name: string | null;
  screen: string | null;
  app_version: string | null;
  customer_name: string | null;
  topic: string | null;
  text: string | null;
  photos?: string[];
  photoErrors?: number;
}

export type IngestBody = {
  system: string;
  check: string;
  verdict: "ok" | "fail";
  kind: "report";
  source: "manual";
  title?: string;
  detail?: string;
  severity?: "S3";
  fingerprint?: string;
  url?: string;
};

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** מסך לצורך הטביעה: בלי פרמטרים, בלי מזהים ובלי מספרים, כדי ששתי עצירות שונות יהיו אותו מסך. */
export function screenKey(screen: string | null | undefined): string {
  const s = (screen ?? "").trim().toLowerCase().split(/[?#]/)[0]
    .replace(UUID_RE, "[id]").replace(/\d+/g, "#").replace(/\/+$/, "");
  return (s || (screen?.trim() ? "/" : "no-screen")).slice(0, 80);
}

/** נושא לצורך הטביעה: גרש עברי ולועזי זהים, רווחים מכווצים. */
export function topicKey(topic: string | null | undefined): string {
  const t = (topic ?? "").replace(/[׳'’`]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
  return (t || "no-topic").slice(0, 60);
}

export function problemFingerprint(p: Pick<FieldProblem, "screen" | "topic">): string {
  return `${SVC_SYSTEM}:${SVC_CHECK}:${screenKey(p.screen)}:${topicKey(p.topic)}`;
}

const hhmm = (iso: string) =>
  new Date(iso).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * הכותרת קבועה למסך ולנושא. השורה הראשונה של detail נושאת את המדווח, הלקוח והטקסט, כי אירוע
 * "חזר שוב" במרכז השירות שומר רק אותה (עד 120 תווים).
 */
export function buildProblemReport(p: FieldProblem): IngestBody {
  const who = p.user_name?.trim() || "לא מזוהה";
  const first = `${who}${p.customer_name ? ` אצל ${p.customer_name}` : ""}: ${p.text?.trim().replace(/\s+/g, " ") || "בלי פירוט"}`;
  const lines = [
    first,
    `נושא: ${p.topic ?? "בלי נושא"} · מסך: ${p.screen ?? "?"} · גרסה: ${p.app_version ?? "?"} · ${hhmm(p.occurred_at)}`,
  ];
  if (p.photos?.length) lines.push(`תמונות: ${p.photos.join(" ")}`);
  if (p.photoErrors) lines.push(`${p.photoErrors} תמונות לא עלו מהטלפון`);
  lines.push(`מה קרה לפני הלחיצה באותו טלפון: ${LOGS_URL}`);
  return {
    system: SVC_SYSTEM, check: SVC_CHECK, verdict: "fail", kind: "report", source: "manual", severity: "S3",
    title: `דיווח מהשטח: ${p.topic?.trim() || "בלי נושא"} (מסך ${screenKey(p.screen)})`,
    detail: lines.join("\n").slice(0, 3900),
    fingerprint: problemFingerprint(p),
    url: LOGS_URL,
  };
}

/**
 * "תקין" מיד אחרי הדיווח: בלי זה הבדיקה נשארת כושלת והמערכת כתומה במרכז השירות לנצח, למרות שהכרטיס
 * הוא שנושא את התקלה. לא סוגר את הכרטיס, כי "תקין" סוגר רק כרטיסי guard / heartbeat / availability.
 */
export function buildAck(): IngestBody {
  const detail = "הדיווח התקבל, הכרטיס נושא את התקלה";
  return { system: SVC_SYSTEM, check: SVC_CHECK, verdict: "ok", kind: "report", source: "manual", detail };
}

/**
 * הסמן אחרי ששלחנו `sent` דיווחים מתוך `rows` (ממוינים לפי received_at). אם הדיווח הבא שנכשל חולק
 * את אותו received_at עם האחרון שהצליח (אותו צרור מהטלפון), הסמן נשאר לפניהם: עדיף מונה כפול מדיווח שנבלע.
 */
export function cursorAfter(rows: { received_at: string }[], sent: number, prev: string | null): string | null {
  if (sent <= 0) return prev;
  if (sent >= rows.length) return rows[rows.length - 1].received_at;
  const blocked = rows[sent].received_at;
  for (let i = sent - 1; i >= 0; i--) if (rows[i].received_at !== blocked) return rows[i].received_at;
  return prev;
}

/**
 * מה יוצא במייל הגיבוי: רק הדיווחים שדנה לא קיבלה (מהראשון שנכשל ועד הסוף). הכל התקבל = בלי מייל.
 */
export function planDelivery(total: number, ingested: number): { mail: boolean; mailFrom: number } {
  const from = Math.max(0, Math.min(ingested, total));
  return { mail: from < total, mailFrom: from };
}

export type IngestResult = { ok: boolean; status?: number; ticketNo?: number; created?: boolean; occurrences?: number; error?: string };

export function hasIngestToken(): boolean {
  return Boolean(Deno.env.get("SVC_INGEST_TOKEN"));
}

/** שליחה אחת לקליטה. לא זורק: כשל חוזר כ-ok:false והקורא משאיר את הסמן במקום. */
export async function postIngest(body: IngestBody): Promise<IngestResult> {
  const token = Deno.env.get("SVC_INGEST_TOKEN") || "";
  const url = Deno.env.get("SVC_INGEST_URL") || "https://dana-v3.vercel.app/api/svc/ingest";
  if (!token) return { ok: false, error: "SVC_INGEST_TOKEN missing" };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return { ok: false, status: res.status, error: (await res.text()).slice(0, 200) };
    const j = await res.json() as { ticket?: { no: number; created: boolean; occurrences: number } };
    return { ok: true, status: res.status, ticketNo: j.ticket?.no, created: j.ticket?.created, occurrences: j.ticket?.occurrences };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
