// rashal-app-alerts — לוגים של תקופת ההרצה, הפעמון (02/11/2026, שלב 3 בתוכנית הלוגים).
// רץ מ-pg_cron כל 5 דקות. שני דברים, שניהם לעידן בלבד:
//   1. דיווח "יש בעיה" מהאפליקציה: כרטיס במרכז השירות בדנה (svc-report.ts, 08/12/2026), טביעה לפי מסך
//      ונושא. המייל הוא גיבוי בלבד: יוצא רק על דיווח שדנה לא קיבלה.
//   2. סיכום בוקר: בימים א-ו מ-7:00, פעם אחת ליום, על יום העבודה הקודם (מייל).
// ⭐ הסיכום קורא את app_day_summary, אותה פונקציה שהמסך "מי נתקע היום" קורא.
// 🔴 הסמן (sync_alerts) מתקדם רק על דיווח שנמסר באחד הערוצים, אחרת דיווח נבלע.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { requireSecret } from "../_shared/require-secret.ts";
import { buildAck, buildProblemReport, cursorAfter, hasIngestToken, planDelivery, postIngest } from "./svc-report.ts";
import { israelParts, morningDue, morningEmail, problemsEmail, summaryDay, type ProblemRow, type Summary } from "./compose.ts";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const RESEND_KEY = Deno.env.get("RESEND_API_KEY") ?? "";
const ALERT_EMAIL = Deno.env.get("ALERT_EMAIL") ?? "idan@ogensolutions.biz";
const ALERT_FROM = Deno.env.get("ALERT_FROM") ?? "Ogen Sync <onboarding@resend.dev>";
// הסמן של הדיווחים. "app-problems" הישן (סמן המייל עד 08/12) נשאר בטבלה ולא נקרא עוד.
const PROBLEMS_JOB = "app-problems-svc";
const MORNING_JOB = "app-morning";
const DAY_NAMES = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];

async function sendEmail(subject: string, inner: string, color: string): Promise<boolean> {
  if (!RESEND_KEY) { console.error("no RESEND_API_KEY"); return false; }
  const html = `<div dir="rtl" style="font-family:Arial,sans-serif;color:#1a2332;font-size:15px;line-height:1.6">` +
    `<div style="border-inline-start:5px solid ${color};background:#fafbfd;border-radius:10px;padding:14px 18px;max-width:600px">` +
    inner + `</div><div style="color:#8a96a8;font-size:12px;margin-top:12px">לוגים של תקופת ההרצה · עוגן סולושנס</div></div>`;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: ALERT_FROM, to: [ALERT_EMAIL], subject, html }),
  });
  if (!r.ok) console.error("resend failed:", r.status, (await r.text()).slice(0, 200));
  return r.ok;
}

/** דיווחי "יש בעיה" שהגיעו אחרי הסמן, מהישן לחדש. ריצה ראשונה: שעה אחורה, לא כל ההיסטוריה. */
async function loadProblems(now: Date, prev: Record<string, unknown> | undefined): Promise<{ rows: ProblemRow[]; error?: string }> {
  const since = (prev?.last_alerted_at as string | undefined) ?? new Date(now.getTime() - 3600_000).toISOString();
  const { data, error } = await sb.from("app_events")
    .select("received_at,occurred_at,user_name,screen,app_version,stop_id,detail")
    .eq("kind", "stuck").eq("name", "problem_report").gt("received_at", since)
    .order("received_at", { ascending: true }).limit(20);
  if (error) return { rows: [], error: `query failed: ${error.message}` };
  if (!data?.length) return { rows: [] };

  const stopIds = [...new Set(data.map((r) => r.stop_id).filter(Boolean))] as string[];
  const names = new Map<string, string>();
  if (stopIds.length) {
    const { data: stops, error: sErr } = await sb.from("calendar_stops").select("id,customer_name").in("id", stopIds);
    if (sErr) console.error("[app-alerts] stop names", sErr.message);
    for (const s of stops ?? []) names.set(s.id as string, s.customer_name as string);
  }
  const rows: ProblemRow[] = data.map((r) => ({
    received_at: r.received_at, occurred_at: r.occurred_at, user_name: r.user_name, screen: r.screen,
    app_version: r.app_version, customer_name: r.stop_id ? names.get(r.stop_id) ?? null : null,
    topic: (r.detail as Record<string, string>)?.topic ?? null, text: (r.detail as Record<string, string>)?.text ?? null,
    photos: ((r.detail as Record<string, unknown>)?.photoUrls as string[] | undefined) ?? [],
    photoErrors: Number((r.detail as Record<string, unknown>)?.photoErrors ?? 0),
  }));
  return { rows };
}

/**
 * כל דיווח נכנס ככרטיס למרכז השירות. המייל הוא גיבוי בלבד (הכרעת עידן 08/12/2026): יוצא רק על דיווחים
 * שדנה לא קיבלה, כדי שאלון לא יפתח מהמייל כרטיס כפול. דיווח נמסר בערוץ אחד בדיוק, והסמן מתקדם על מה שנמסר.
 * שני הערוצים נכשלו: הסמן נשאר, המצב `alerting`, והריצה הבאה (5 דקות) מנסה שוב. הפעמון על מצב כזה הוא
 * הסריקה הלילית של דנה (svc_alert_states): היא סופרת מהמוקדם מבין הסמן ל-updated_at, כלומר מהדיווח האחרון
 * שנמסר, ולכן תצלצל אחרי 48 שעות לכל המאוחר ולפעמים מוקדם יותר. updated_at לא זז כל עוד תקוע.
 */
async function checkProblems(now: Date, prev: Record<string, unknown> | undefined): Promise<string> {
  const { rows, error } = await loadProblems(now, prev);
  if (error) return error;
  const prevCursor = (prev?.last_alerted_at as string | undefined) ?? null;
  const stuckSince = prev?.state === "alerting" ? prev.updated_at as string : now.toISOString();
  const save = (state: string, cursor: string | null, detail: string) => sb.from("sync_alerts").upsert({
    job: PROBLEMS_JOB, state, last_alerted_at: cursor, detail: detail.slice(0, 300),
    updated_at: state === "alerting" ? stuckSince : now.toISOString(),
  });
  if (!rows.length) {
    // דיווח שנתקע ויצא מחלון השעה של הריצה הראשונה: לא משאירים פעמון דולק לנצח.
    if (prev?.state === "alerting") await save("ok", prevCursor, "אין דיווחים ממתינים");
    return "ok";
  }
  const tickets: string[] = [];
  let failure = hasIngestToken() ? "" : "SVC_INGEST_TOKEN missing";
  for (const row of failure ? [] : rows) {
    const res = await postIngest(buildProblemReport(row));
    // מספר הכרטיס הוא ההוכחה היחידה שדנה קיבלה: 2xx בלי כרטיס נחשב כשל, והדיווח יוצא במייל הגיבוי.
    if (!res.ok || res.ticketNo == null) { failure = `ingest ${res.status ?? ""} ${res.error ?? "no ticket in reply"}`.trim(); break; }
    tickets.push(`#${res.ticketNo ?? "?"}${res.created ? " חדש" : ` ×${res.occurrences ?? "?"}`}`);
  }
  // מחזיר את הבדיקה לירוק: הכרטיס נושא את התקלה, לא צבע המערכת. כשל כאן לא מעכב את הסמן.
  if (tickets.length) {
    const ack = await postIngest(buildAck());
    if (!ack.ok) console.error("[app-alerts] svc ack failed", ack.status, ack.error);
  }
  const plan = planDelivery(rows.length, tickets.length);
  let mailed = false;
  if (plan.mail) {
    console.error("[app-alerts] svc", failure);
    const { subject, html } = problemsEmail(rows.slice(plan.mailFrom), failure);
    mailed = await sendEmail(subject, html, "#c2410c");
  }
  const delivered = mailed ? rows.length : tickets.length;
  const stuck = delivered < rows.length;
  const summary = [tickets.join(", "), mailed ? `${rows.length - tickets.length} במייל גיבוי (${failure})` : "",
    stuck ? `${rows.length - delivered} לא נמסרו: ${failure}, וגם המייל נכשל` : ""].filter(Boolean).join(" · ");
  const { error: upErr } = await save(stuck ? "alerting" : "ok", cursorAfter(rows, delivered, prevCursor), summary);
  if (upErr) return `delivered ${delivered} but cursor failed: ${upErr.message}`;
  return summary;
}

async function checkMorning(now: Date, prev: Record<string, unknown> | undefined): Promise<string> {
  const lastDay = (prev?.detail as string | undefined) ?? null;
  if (!morningDue(now, lastDay)) return "not due";
  const { day: today, dow } = israelParts(now);
  const day = summaryDay(today, dow);
  const { data, error } = await sb.rpc("app_day_summary", { p_day: day });
  if (error) return `summary failed: ${error.message}`;
  const s = data as Summary;
  const d = new Date(day + "T12:00:00Z");
  const label = `יום ${DAY_NAMES[d.getUTCDay()]} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
  const { subject, html } = morningEmail(s, label);
  if (!(await sendEmail(subject, html, "#14223a"))) return "email failed";
  await sb.from("sync_alerts").upsert({ job: MORNING_JOB, state: "ok", detail: today, updated_at: now.toISOString() });
  return `morning sent (${day})`;
}

Deno.serve(async (req: Request) => {
  const denied = requireSecret(req);
  if (denied) return denied;
  const now = new Date();
  const { data: alertRows } = await sb.from("sync_alerts").select("*").in("job", [PROBLEMS_JOB, MORNING_JOB]);
  const alerts = new Map((alertRows ?? []).map((a: Record<string, unknown>) => [a.job as string, a]));
  const report: Record<string, string> = {};
  for (const [job, fn] of [[PROBLEMS_JOB, checkProblems], [MORNING_JOB, checkMorning]] as const) {
    try {
      report[job] = await fn(now, alerts.get(job));
    } catch (e) {
      report[job] = `crashed: ${e instanceof Error ? e.message : String(e)}`;
      console.error(`[app-alerts] ${job} crashed`, e);
    }
  }
  return new Response(JSON.stringify({ at: now.toISOString(), report }), { headers: { "Content-Type": "application/json" } });
});
