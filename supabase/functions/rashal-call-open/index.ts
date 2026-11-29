// rashal-call-open: פתיחת קריאת שירות בפריוריטי ממסך המנופים (עידן 26/11/2026).
//
// הלחיצה בדשבורד קוראת ל-RPC `crane_call_request`, שכותב שורה ל-`crane_call_requests`
// וקורא לפונקציה הזו (mode=live). הפונקציה יוצרת את הקריאה כמו שאילונה פותחת ביד
// (נלמד מ-SC2604314/15, בית הידע של רוני 26/11):
//   כותרת: CUSTNAME · SERNUM · CALLTYPECODE=טלפונית · SERVTCODE=000, ואחריה PATCH TECHNICIANLOGIN=אילונה
//   ERPG_SERVMALFUNCS_SUBFORM: MALFCODE=123 · DOCTEXT_Q_2_SUBFORM: תאור התקלה
// כל השאר (כתובת, קופה, דגם, אחריות) פריוריטי משלים מהלקוח והמכשיר.
//
// 🔴 POST של כותרת לא חוזר לעולם. 4xx = נכשל עם הנוסח. 5xx או ניתוק = `unknown`,
//    ומחפשים קריאה פתוחה על ה-SERNUM לפני כל דבר אחר. כשל בתת-טופס לא פותח קריאה שנייה.
// 🔴 401/403 עוצרים את הריצה (נעילת חשבון הממשק).
// 🔴 הכתיבה מחתימה זמן ב-UTC והדלתא לא תחזיר אותה, לכן מושכים את הקריאה בעצמנו
//    דרך rashal-sync job=refresh-calls.
//
// מצבים: probe (POST עם לקוח שלא קיים, דחייה מנומקת = המסך מקבל יצירה, לא נוצר כלום)
//        live (מעבד את הבקשות הממתינות).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const PRIORITY = "https://p.priority-connect.online/odata/Priority/tabb4ce6.ini/shaal";
const UA = "OgenSync/1.0";
const OPEN = ["לביצוע", "שובצה", "להמשך טיפול"];
const TIME_BUDGET_MS = 110_000;
const CRANE_PRICE_LIST = "644696";
// 🔴 29/11 (עידן אישר): "חובה להגדיר שם לקוח משלם". ב-33 קריאות ידניות משלם אחד לכל קופה,
//    תמיד תואם לפונה (GPSX). בלי קופה מזוהה לא פותחים: לא מנחשים משלם (חיוב).
const PAYER_BY_FUND: Record<string, string> = {
  "כללית": "511941213", "מכבי": "589902279", "לאומית": "589916006", "מאוחדת": "589958495",
};

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const headers = () => ({
  Authorization: "Basic " + btoa(`${Deno.env.get("PRIORITY_USER")}:${Deno.env.get("PRIORITY_PASSWORD")}`),
  "User-Agent": UA, Accept: "application/json", "Content-Type": "application/json",
});
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

class AuthStop extends Error {}
type Resp = { status: number; body: string };

async function call(url: string, init: RequestInit = {}): Promise<Resp> {
  const res = await fetch(url, { ...init, headers: headers(), signal: AbortSignal.timeout(40_000) });
  const body = await res.text();
  if (res.status === 401 || res.status === 403) throw new AuthStop(`HTTP ${res.status}: ${body.slice(0, 200)}`);
  return { status: res.status, body };
}

function priorityMessage(body: string): string {
  try {
    const j = JSON.parse(body);
    const m = j?.error?.message ?? j?.FORM?.InterfaceErrors?.text ?? j?.FORM?.message ?? j?.FORM?.text;
    if (typeof m === "string" && m.trim()) return m.trim().slice(0, 300);
  } catch { /* not json */ }
  return body.replace(/\s+/g, " ").slice(0, 300);
}

const q = (s: string) => s.replace(/'/g, "''");
const docUrl = (docno: string) => `${PRIORITY}/DOCUMENTS_Q(DOCNO='${docno}',TYPE='Q')`;

/** קריאה פתוחה על המכשיר בפריוריטי, החדשה ראשונה. */
async function openCallFor(sernum: string): Promise<{ docno: string; status: string } | null> {
  const f = `SERNUM eq '${q(sernum)}'`;
  const r = await call(`${PRIORITY}/DOCUMENTS_Q?$filter=${encodeURIComponent(f)}&$select=DOCNO,CALLSTATUSCODE,STARTDATE&$orderby=STARTDATE desc&$top=10`);
  if (r.status !== 200) throw new Error(`חיפוש קריאה פתוחה נכשל (HTTP ${r.status}): ${priorityMessage(r.body)}`);
  const row = ((JSON.parse(r.body).value ?? []) as { DOCNO: string; CALLSTATUSCODE: string }[])
    .find((x) => OPEN.includes(x.CALLSTATUSCODE));
  return row ? { docno: row.DOCNO, status: row.CALLSTATUSCODE } : null;
}

async function probe() {
  const body = { CUSTNAME: "ZZZOGENTEST", SERNUM: "ZZZOGENTEST", CALLTYPECODE: "טלפונית", SERVTCODE: "000" };
  const r = await call(`${PRIORITY}/DOCUMENTS_Q`, { method: "POST", body: JSON.stringify(body) });
  return { http: r.status, message: priorityMessage(r.body), created: r.status === 201, body: r.body.slice(0, 600) };
}

interface Req {
  id: number; device_number: string; custname: string; customer_name: string | null;
  fault_code: string; fault_text: string; technician: string;
}

type Step = { step: string; http?: number; ok: boolean; note?: string };

async function finish(id: number, patch: Record<string, unknown>) {
  await sb.from("crane_call_requests").update({ ...patch, finished_at: new Date().toISOString() }).eq("id", id);
}

async function refreshOurCopy(docno: string) {
  // 🔴 29/11: rpc("sync_secret") חזר ריק ו-rashal-sync ענה 401 (SC2604349, SC2604350 לא נמשכו).
  //    זה אותו סוד שהפונקציה הזו בודקת בכניסה, והוא כבר בסביבה.
  const secret = Deno.env.get("PRIORITY_SYNC_SECRET") ?? "";
  await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/rashal-sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-sync-secret": String(secret ?? ""),
      // 🔴 29/11: עם SUPABASE_ANON_KEY (לא מוגדר בפונקציה) המשיכה לא רצה, ו-SC2604349 לא נכנסה
      //    אלינו; הדלתא לא תראה אותה שלוש שעות (חותמת UTC). מפתח השירות עובר את השער.
      Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""}` },
    body: JSON.stringify({ job: "refresh-calls", docnos: [docno] }),
  }).catch(() => undefined);
}

async function processOne(r: Req): Promise<void> {
  const steps: Step[] = [];
  // 1. כבר יש קריאה פתוחה על המכשיר (נפתחה ביד בינתיים)? לא פותחים שנייה.
  const existing = await openCallFor(r.device_number);
  if (existing) {
    steps.push({ step: "existing", ok: true, note: `${existing.docno} ${existing.status}` });
    await finish(r.id, { state: "done", docno: existing.docno, steps, error: null, reused: true });
    return;
  }
  // 2. הכותרת: מה שהמשרד מקליד. ניסיון אחד בלבד.
  // 🔴 29/11: "יש למלא את שם איש הקשר שפתח את הקריאה" = חוק עסקי 323, "קו רוחב" (GPSX) ריק.
  //    המשרד כותב שם את הפונה (הקופה) וב"קו אורך" (GPSY) את הטלפון. לא NAME (איש קשר מהכרטיס).
  //    "לטיפול" נכתב ב-PATCH אחרי היצירה.
  const { data: who } = await sb.rpc("crane_call_caller", { p_custname: r.custname });
  const w = (who ?? {}) as { caller?: string; phone?: string; source?: string };
  let caller = String(w.caller ?? "ר.שעל").slice(0, 20);
  let phone = String(w.phone ?? "").slice(0, 20);
  // 🔴 29/11: בלי משלם ממסמך אמיתי, הקופה באה מהעותק שלנו של כרטיס הלקוח, שהיה ישן חודשים
  //    (בן בסט: "משרד הבריאות" אצלנו, "כללית הנדסה" בפריוריטי). המשלם הוא שדה חיוב, ולכן קוראים חי.
  if (w.source !== "document") {
    const c = await call(`${PRIORITY}/CUSTOMERS('${encodeURIComponent(r.custname)}')?$select=CTYPENAME,PHONE`);
    if (c.status !== 200) {
      steps.push({ step: "customer_live", http: c.status, ok: false, note: priorityMessage(c.body) });
      await finish(r.id, { state: "failed", steps, error: `קריאת כרטיס הלקוח מפריוריטי נכשלה: ${priorityMessage(c.body)}` });
      return;
    }
    const cj = JSON.parse(c.body) as { CTYPENAME?: string; PHONE?: string };
    const { data: label } = await sb.rpc("fund_label", { raw: cj.CTYPENAME ?? "" });
    caller = String(label ?? cj.CTYPENAME ?? "ר.שעל").slice(0, 20);
    if (cj.PHONE) phone = String(cj.PHONE).slice(0, 20);
    steps.push({ step: "customer_live", http: 200, ok: true, note: cj.CTYPENAME ?? "" });
  }
  const payer = PAYER_BY_FUND[caller];
  if (!payer) {
    steps.push({ step: "payer", ok: false, note: caller });
    await finish(r.id, { state: "failed", steps,
      error: `אין קופה מזוהה ללקוח (${caller}), ולכן לא נקבע לקוח משלם. לפתוח את הקריאה ביד בפריוריטי.` });
    return;
  }
  const header: Record<string, string> = {
    TOPP_PAYCUSTNAME: payer,
    CUSTNAME: r.custname, SERNUM: r.device_number, CALLTYPECODE: "טלפונית", SERVTCODE: "000", GPSX: caller,
    // 🔴 29/11: "יש למלא את קוד המחירון". בכל 16 קריאות המנוף הידניות שנבדקו (G175 ו-G150,
    //    כל הפותחים והקופות) המחירון 644696. בצי רק שני הדגמים האלה. בית הידע של רוני 29/11.
    PLNAME: CRANE_PRICE_LIST,
  };
  if (phone) header.GPSY = phone;
  let h: Resp;
  try {
    h = await call(`${PRIORITY}/DOCUMENTS_Q`, { method: "POST", body: JSON.stringify(header) });
  } catch (e) {
    if (e instanceof AuthStop) throw e;
    const found = await openCallFor(r.device_number).catch(() => null);
    steps.push({ step: "header", ok: false, note: `ניתוק: ${String(e).slice(0, 120)}` });
    await finish(r.id, found
      ? { state: "done", docno: found.docno, steps, error: null }
      : { state: "unknown", steps, error: "פריוריטי לא ענתה. לבדוק בפריוריטי אם הקריאה נפתחה לפני שמנסים שוב." });
    return;
  }
  if (h.status >= 500) {
    const found = await openCallFor(r.device_number).catch(() => null);
    steps.push({ step: "header", http: h.status, ok: false, note: priorityMessage(h.body) });
    await finish(r.id, found
      ? { state: "done", docno: found.docno, steps, error: null }
      : { state: "unknown", steps, error: `פריוריטי החזירה שגיאת שרת: ${priorityMessage(h.body)}` });
    return;
  }
  if (h.status !== 201 && h.status !== 200) {
    steps.push({ step: "header", http: h.status, ok: false });
    await finish(r.id, { state: "failed", steps, error: priorityMessage(h.body) });
    return;
  }
  const docno = String(JSON.parse(h.body)?.DOCNO ?? "");
  steps.push({ step: "header", http: h.status, ok: !!docno, note: docno });
  if (!docno) {
    await finish(r.id, { state: "unknown", steps, error: "הקריאה נוצרה אבל מספר הקריאה לא חזר" });
    return;
  }
  await sb.from("crane_call_requests").update({ docno, steps }).eq("id", r.id);

  // 3. קוד תקלה ותאור התקלה. כשל כאן נרשם, הקריאה כבר קיימת.
  const malf = await call(`${docUrl(docno)}/ERPG_SERVMALFUNCS_SUBFORM`,
    { method: "POST", body: JSON.stringify({ MALFCODE: r.fault_code }) });
  // ✅ 29/11 (SC2604349): פריוריטי מוסיף קוד 123 לבד במנוף, ולכן 409 "already exists" = הקוד כבר שם.
  const malfOk = malf.status < 300 || malf.status === 409;
  steps.push({ step: "fault_code", http: malf.status, ok: malfOk, note: malfOk ? undefined : priorityMessage(malf.body) });
  // ✅ 29/11: עם קוד 123 פריוריטי ממלא גם את "תאור התקלה" מהקוד. כותבים רק אם ריק (404), אחרת כפילות.
  const existingText = await call(`${docUrl(docno)}/DOCTEXT_Q_2_SUBFORM`);
  if (existingText.status === 404) {
    const txt = await call(`${docUrl(docno)}/DOCTEXT_Q_2_SUBFORM`,
      { method: "POST", body: JSON.stringify({ TEXT: r.fault_text, APPEND: true }) });
    steps.push({ step: "fault_text", http: txt.status, ok: txt.status < 300, note: txt.status < 300 ? undefined : priorityMessage(txt.body) });
  } else {
    steps.push({ step: "fault_text", http: existingText.status, ok: existingText.status === 200, note: "מולא בפריוריטי מהקוד" });
  }

  const tech = await call(docUrl(docno), { method: "PATCH", body: JSON.stringify({ TECHNICIANLOGIN: r.technician }) });
  steps.push({ step: "technician", http: tech.status, ok: tech.status < 300, note: tech.status < 300 ? undefined : priorityMessage(tech.body) });

  // 4. הסטטוס: אמור להיות "לביצוע". אם נוצר אחרת (טיוטא), PATCH על אותה קריאה.
  const st = await call(`${docUrl(docno)}?$select=DOCNO,CALLSTATUSCODE`);
  let status = st.status === 200 ? String(JSON.parse(st.body)?.CALLSTATUSCODE ?? "") : "";
  if (status && status !== "לביצוע") {
    const p = await call(docUrl(docno), { method: "PATCH", body: JSON.stringify({ CALLSTATUSCODE: "לביצוע" }) });
    steps.push({ step: "status_fix", http: p.status, ok: p.status < 300, note: `${status} → לביצוע` });
    if (p.status < 300) status = "לביצוע";
  }
  steps.push({ step: "status", ok: status === "לביצוע", note: status || `קריאה חוזרת HTTP ${st.status}` });

  await refreshOurCopy(docno);
  const partial = steps.filter((s) => !s.ok).map((s) => `${s.step}: ${s.note ?? s.http}`);
  await finish(r.id, { state: "done", docno, steps, error: partial.length ? `הקריאה נפתחה, חסר: ${partial.join(" · ")}` : null });
}

async function live() {
  const t0 = Date.now();
  // תפיסה אטומית: רק מה שעבר מ-pending ל-sending בעדכון הזה שייך לריצה הזו.
  const { data, error } = await sb.from("crane_call_requests")
    .update({ state: "sending", started_at: new Date().toISOString() })
    .eq("state", "pending").select("id, device_number, custname, customer_name, fault_code, fault_text, technician");
  if (error) return { ok: false, error: error.message };
  const rows = (data ?? []) as Req[];
  const done: number[] = [];
  for (const r of rows) {
    if (Date.now() - t0 > TIME_BUDGET_MS) {
      await sb.from("crane_call_requests").update({ state: "pending" }).eq("id", r.id);
      continue;
    }
    try {
      await processOne(r);
      done.push(r.id);
    } catch (e) {
      await finish(r.id, { state: e instanceof AuthStop ? "failed" : "unknown", error: String(e).slice(0, 300) });
      if (e instanceof AuthStop) break;
    }
  }
  return { ok: true, claimed: rows.length, done };
}

Deno.serve(async (req: Request) => {
  const secret = Deno.env.get("PRIORITY_SYNC_SECRET") ?? "";
  if (!secret || req.headers.get("x-sync-secret") !== secret) return json({ error: "unauthorized" }, 401);
  let b: { mode?: string } = {};
  try { b = await req.json(); } catch { /* default */ }
  try {
    if (b.mode === "probe") return json(await probe());
    if (b.mode === "live") return json(await live());
    return json({ error: "mode must be probe | live" }, 400);
  } catch (e) {
    return json({ ok: false, error: String(e).slice(0, 300) }, 500);
  }
});
