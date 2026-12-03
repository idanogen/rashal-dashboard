// rashal-sync — המחליף הישיר של תרחישי המשיכה של Make (MAKE-MIGRATION-PLAN §2-3).
// שומר על הארכיטקטורה הקיימת: ה-upsert/adoption נשאר ב-Vercel inbox (/api/priority-sync);
// הפונקציה מחליפה רק את מה ש-Make עשה: תזמון + משיכת OData + החזרת הגוף ל-inbox.
// עם מה ש-Make לא נתן: retry×3 + backoff לכל קריאה, לוגים מלאים (sync_runs/sync_events),
// ואפס כיבוי-על-כשל — תמיד ממשיכים לריצה הבאה (הלקח מ-26/07: Make כיבה בשקט אחרי 3 כשלים).
// הפעלה: POST {"job":"pull-core"|"pull-pickups"|"pull-pickup-addresses","trigger":"cron"|"manual"}
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { syncDrafts } from "./drafts.ts";

const PRIORITY = "https://p.priority-connect.online/odata/Priority/tabb4ce6.ini/shaal";
/** השדות של קריאת שירות (DOCUMENTS_Q), אותם בכל המשיכות. */
const CALL_SELECT = [
  "DOCNO,CUSTNAME,CDES,STARTDATE,STATUSDATE,PHONENUM,SUSERLOGIN,Y_149_0_ESHB,Y_2578_0_ESHB,Y_2632_5_ESH,TOPP_PAYCUSTDES",
  "MALFDES,SYMDES,CALLTYPECODE,CALLSTATUSCODE,SERVTDES,SERNUM,PARTNAME,PARTDES,WARDATEFINAL,RSHL_INSTDATE,TECHNICIANLOGIN,EDATE",
].join(",");
const INBOX = "https://rashal-dashboard.vercel.app/api/priority-sync";
const UA = "OgenSync/1.0";

const sb = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const syncSecret = () => Deno.env.get("PRIORITY_SYNC_SECRET") ?? "";
const basicAuth = () =>
  "Basic " + btoa(`${Deno.env.get("PRIORITY_USER")}:${Deno.env.get("PRIORITY_PASSWORD")}`);

type Ev = {
  run_id: number; entity: string; attempt: number; http_status?: number;
  ok: boolean; duration_ms: number; rows?: number; url_path?: string; error_snippet?: string;
};
async function logEvent(ev: Ev) {
  const { error } = await sb.from("sync_events").insert(ev);
  if (error) console.error("sync_events insert failed:", error.message);
}

// קריאת HTTP עם עד 3 נסיונות + backoff (2s/5s) — פריוריטי-קונקט מנתק ~50% מהקריאות (לקח #22).
async function fetchRetry(
  runId: number, entity: string, url: string, init: RequestInit, urlPath: string,
): Promise<{ res: Response | null; body: string; attempts: number }> {
  const delays = [0, 2000, 5000];
  let lastErr = "";
  for (let i = 0; i < delays.length; i++) {
    if (delays[i]) await new Promise((r) => setTimeout(r, delays[i]));
    const t0 = Date.now();
    try {
      const res = await fetch(url, init);
      const body = await res.text();
      const ok = res.ok;
      await logEvent({
        run_id: runId, entity, attempt: i + 1, http_status: res.status, ok,
        duration_ms: Date.now() - t0, url_path: urlPath,
        error_snippet: ok ? undefined : body.slice(0, 300),
      });
      if (ok) return { res, body, attempts: i + 1 };
      lastErr = `HTTP ${res.status}: ${body.slice(0, 200)}`;
    } catch (e) {
      lastErr = String(e).slice(0, 300);
      await logEvent({
        run_id: runId, entity, attempt: i + 1, ok: false,
        duration_ms: Date.now() - t0, url_path: urlPath, error_snippet: lastErr,
      });
    }
  }
  return { res: null, body: lastErr, attempts: delays.length };
}

// השאילתות — העתק נאמן 1:1 מה-blueprints של Make (נמשכו 04/08/2026)
const Q = {
  customers: (since: string) =>
    `/CUSTOMERS?$select=CUSTNAME,CUSTDES,ADDRESS,STATE,PHONE,FAX,AGENTNAME,MCUSTDES,OWNERLOGIN,CREATEDDATE,CTYPENAME,CTYPECODE` +
    `&$filter=${encodeURIComponent(`CREATEDDATE ge ${since}`)}&$orderby=CREATEDDATE%20asc&$top=4000`,
  orders: (since: string) =>
    `/ORDERS?$select=ORDNAME,CUSTNAME,CDES,CURDATE,STATUSDATE,ORDSTATUSDES,AGENTNAME,TYPEDES,DOERNAME,Y_151_0_ESHB,MARK_PAYCUSTDES` +
    `&$expand=${encodeURIComponent("ORDERITEMS_SUBFORM($select=PARTNAME,PDES,TQUANT,SERIALNAME)")}` +
    `&$filter=${encodeURIComponent(`STATUSDATE ge ${since}`)}&$orderby=STATUSDATE%20asc&$top=8000`,
  // CALLSTATUSCODE added 05/08/2026 — the call's status in Priority. Without it
  // nothing ever closed on our side and 96% of calls sat in "קריאה חדשה".
  service_calls: (since: string) =>
    `/DOCUMENTS_Q?$select=${CALL_SELECT}` +
    // ⭐ "תאור התקלה" (15/09/2026, כרטיס הקריאה לנהג). אומת ב-probe-filters:
    // אובייקט `{TEXT}` לכל שורה, גם כשהתאור ריק. מכווץ ב-shrinkFaultText לפני ה-inbox.
    `&$expand=${encodeURIComponent("DOCTEXT_Q_2_SUBFORM($select=TEXT)")}` +
    `&$filter=${encodeURIComponent(`STATUSDATE ge ${since}`)}&$orderby=STATUSDATE%20asc&$top=1500`,
  pickups_lines: (since: string) =>
    `/DOCUMENTS_N?$select=DOCNO,DOC,CUSTNAME,CDES,CURDATE,STATDES,ORDNAME,ODOCNO,REFERENCE,TOWARHSDES,AGENTNAME,OWNERLOGIN,TOTQUANT,TOTPRICE,UDATE` +
    `&$expand=${encodeURIComponent("TRANSORDER_N_SUBFORM($select=TRANS,KLINE,PARTNAME,PDES,TQUANT,TUNITNAME,BARCODE,ORDNAME,RETREASONDES)")}` +
    `&$filter=${encodeURIComponent(`UDATE ge ${since}`)}&$orderby=UDATE%20asc&$top=8000`,
  // תעודות משלוח וחשבוניות (20/08/2026). שתיהן אומתו כפתוחות ב-API של ר.שעל.
  // "פתוח" = STATDES 'טיוטא'.
  delivery_notes: (since: string) =>
    `/DOCUMENTS_D?$select=DOCNO,DOC,CUSTNAME,CDES,CURDATE,UDATE,STATDES,IVALL,ORDNAME,WARHSDES,AGENTNAME,USERLOGIN,TOTQUANT,TOTPRICE,DISTRDATE` +
    `&$filter=${encodeURIComponent(`UDATE ge ${since}`)}&$orderby=UDATE%20asc&$top=4000`,
  // 🔴 אין UDATE ב-AINVOICES. הסינון הוא על IVDATE, וה-since מגיע כחלון חוזר
  // מה-inbox (INVOICE_REPULL_DAYS) ולא כווטרמרק שמתקדם.
  invoices: (since: string) =>
    `/AINVOICES?$select=IVNUM,CUSTNAME,CDES,IVDATE,STATDES,ORDNAME,AGENTNAME,BOOKNUM,FNCNUM,IVRECONDATE,DEBIT,IVTYPE,VAT,TOTPRICE` +
    `&$filter=${encodeURIComponent(`IVDATE ge ${since}`)}&$orderby=IVDATE%20asc&$top=4000`,
  // חשבונית מרכזת — מקור החיוב האמיתי אצל ר.שעל. אין UDATE, ולכן ה-since
  // מגיע מה-inbox כחלון חוזר ולא כווטרמרק שמתקדם.
  cinvoices: (since: string) =>
    `/CINVOICES?$select=IVNUM,DOCNO,CUSTNAME,CDES,IVDATE,STATDES,ORDNAME,AGENTNAME,BOOKNUM,FNCNUM,IVRECONDATE,DEBIT,IVTYPE,VAT,TOTPRICE,TOTQUANT,FINAL` +
    `&$filter=${encodeURIComponent(`IVDATE ge ${since}`)}&$orderby=IVDATE%20asc&$top=4000`,
  /**
   * 🔴🔴 **המשיכה שסוגרת חובות ששולמו.**
   *
   * המשיכה הרגילה מסננת `IVDATE ge <since>`, כלומר **תאריך החשבונית**.
   * חשבונית מיוני שנפרעת באוגוסט אינה משנה את `IVDATE`, ולכן היא לעולם
   * לא חוזרת לחלון, ו-`IVRECONDATE` אצלנו נשאר ריק לנצח. נמדד 27/08/2026:
   * **2,996 מתוך 3,031 החשבוניות נמשכו פעם אחת ב-20/08 ולא עודכנו מאז.**
   *
   * ⭐ ול-CINVOICES **אין שדה `UDATE`** (נבדק: רק `IVDATE` ו-`IVRECONDATE`),
   * ולכן אי אפשר למשוך "מה השתנה". אבל אפשר למשוך **"מה נפרע"**, וזה
   * בדיוק מה שחסר: תשלום מציב `IVRECONDATE` עדכני.
   *
   * 🔴 אומת מול השרת עם בקרה שלילית: `IVRECONDATE ge 2027-06-01` החזיר
   * **0 שורות**. בלי הבקרה הזאת פילטר שאינו מסנן נראה בדיוק כמו פילטר
   * שעובד, וזה כבר קרה לנו בתת-הטופס של יומן השינויים.
   */
  cinvoices_recon: (since: string) =>
    `/CINVOICES?$select=IVNUM,DOCNO,CUSTNAME,CDES,IVDATE,STATDES,ORDNAME,AGENTNAME,BOOKNUM,FNCNUM,IVRECONDATE,DEBIT,IVTYPE,VAT,TOTPRICE,TOTQUANT,FINAL` +
    `&$filter=${encodeURIComponent(`IVRECONDATE ge ${since}`)}&$orderby=IVRECONDATE%20asc&$top=4000`,
  // קבלות: אין UDATE בספר הכספי, ולכן חלון מתגלגל ולא ווטרמרק. קבלה נרשמת
  // לרוב ביום קבלתה, ו-45 יום מכסים גם רישום מאוחר.
  receipts: (since: string) =>
    `/GENINVOICES?$select=${RECEIPT_SELECT}` +
    `&$filter=${encodeURIComponent(`IVDATE ge ${since} and (TYPE eq 'T' or TYPE eq 'E')`)}` +
    `&$orderby=IVDATE%20asc&$top=4000`,
  pickups_addresses: (since: string) =>
    `/DOCUMENTS_N?$select=DOCNO,DOC,CUSTNAME,CDES,CURDATE,STATDES,ORDNAME,ODOCNO,REFERENCE,TOWARHSDES,AGENTNAME,OWNERLOGIN,TOTQUANT,TOTPRICE,UDATE` +
    `&$expand=${encodeURIComponent("DOCUMENTS_DCONT_SUBFORM($select=ADRS,STATE,PHONE,FAX)")}` +
    `&$filter=${encodeURIComponent(`UDATE ge ${since}`)}&$orderby=UDATE%20asc&$top=8000`,
  // ⭐ הקריאה היומית המלאה (עידן, 07/09/2026): `STATUSDATE` זז רק על שינוי
  // סטטוס, ולכן תיקון כתובת/טלפון/תאריך התקנה בפריוריטי לא נכנס לדלתא.
  // פעם ביום קוראים את כל מה שנפתח בשבועיים האחרונים לפי תאריך הפתיחה
  // (כ-250 הזמנות וכ-250 קריאות), ותיבת הקליטה מעדכנת את השדות בלי לגעת
  // בסטטוס שלנו. סימן המים מוגן במסד: הוא רק מתקדם.
  orders_recent: (since: string) =>
    `/ORDERS?$select=ORDNAME,CUSTNAME,CDES,CURDATE,STATUSDATE,ORDSTATUSDES,AGENTNAME,TYPEDES,DOERNAME,Y_151_0_ESHB,MARK_PAYCUSTDES` +
    `&$expand=${encodeURIComponent("ORDERITEMS_SUBFORM($select=PARTNAME,PDES,TQUANT,SERIALNAME)")}` +
    `&$filter=${encodeURIComponent(`CURDATE ge ${since}`)}&$orderby=ORDNAME%20asc&$top=2000`,
  // ⭐ 15/09/2026: דלתא לפי "ת. חתימה" (UDATE), שזז בכל עריכה ולא רק בשינוי
  // סטטוס. בלעדיו שינוי "סוג קריאה" (טלפונית ⟵ פרונטלית) הגיע רק בקריאה
  // היומית, והרמזור היה משבץ לקוח שמגיע לבד. חלון מתגלגל, לא סימן מים.
  // נבדק: 8 שעות = 173 קריאות לפי UDATE מול 157 לפי STATUSDATE.
  calls_udate: (since: string) =>
    `/DOCUMENTS_Q?$select=${CALL_SELECT}` +
    `&$expand=${encodeURIComponent("DOCTEXT_Q_2_SUBFORM($select=TEXT)")}` +
    `&$filter=${encodeURIComponent(`UDATE ge ${since}`)}&$orderby=DOCNO%20asc&$top=1000`,
  calls_recent: (since: string) =>
    `/DOCUMENTS_Q?$select=${CALL_SELECT}` +
    `&$expand=${encodeURIComponent("DOCTEXT_Q_2_SUBFORM($select=TEXT)")}` +
    `&$filter=${encodeURIComponent(`STARTDATE ge ${since}`)}&$orderby=DOCNO%20asc&$top=2000`,
};

/**
 * 🔴 "תאור התקלה" מגיע כ-HTML של העורך של פריוריטי, ובתאור שהודבק מוורד
 * זה טבלה שלמה עם סגנונות (נמדד 15/09/2026: קילובייטים לשורה). 1,500 קריאות
 * כאלה עוברות את תקרת 4.5MB של גוף בקשה ב-Vercel, וה-inbox נופל כולו.
 * כאן רק מכווצים: בלי style ובלי מאפייני תגיות, ומשאירים את התגיות ששוברות
 * שורה. הניקוי המלא לשורות טקסט נעשה ב-inbox (api/_lib/priority-text.ts).
 */
function shrinkFaultText(body: string): string {
  try {
    const j = JSON.parse(body);
    const rows = Array.isArray(j?.value) ? j.value : [];
    for (const r of rows) {
      const sub = r?.DOCTEXT_Q_2_SUBFORM;
      const items = Array.isArray(sub) ? sub : sub ? [sub] : [];
      for (const it of items) {
        if (typeof it?.TEXT !== "string") continue;
        it.TEXT = it.TEXT
          .replace(/<style[\s\S]*?<\/style>/gi, "")
          .replace(/<(?!\/?(p|div|li|tr|br)\b)[^>]*>/gi, "")
          .replace(/<(\/?)(p|div|li|tr|br)\b[^>]*>/gi, "<$1$2>")
          .slice(0, 8000);
      }
    }
    return JSON.stringify(j);
  } catch {
    return body;
  }
}

// ─── משיכת היסטוריה (backfill) ──────────────────────────────────────────────
// המשיכות הרגילות רודפות אחרי ווטרמרק ולכן לעולם לא מגיעות אחורה. הריצה הזו
// מקבלת חלון תאריכים מפורש ומושכת אותו במלואו, פעם אחת.
//
// שני דברים שקבעו את המבנה:
//   1. פריוריטי חותך ב-2,000 שורות לתשובה **בשקט**, גם כש-$top גדול יותר
//      (הלקח של רוני על DOCUMENTS_p, ואומת ב-20/08 גם על ORDERS ועל
//      DOCUMENTS_Q). לכן קוראים לזה חודש-חודש מבחוץ ולא בבת אחת.
//   2. הסינון הוא לפי **תאריך היצירה** ולא לפי תאריך הסטטוס, כדי שהחלונות
//      יהיו זרים זה לזה ולא יזוזו בין הרצה להרצה.
//
// שמות השדות מועתקים מילה במילה מ-Q למעלה. $select עם שדה לא קיים מחזיר 400
// (לקח #1 של רוני), אז לא מנחשים ולא מקצרים.
// 🔴 Priority Connect עוצרת על 2,000 שורות לקריאה, בלי קשר ל-`$top`.
const PAGE_CAP = 2000;

const RECEIPT_SELECT = "IVNUM,TYPE,CODE,IVDES,IVDATE,TOTPRICE,DEBIT,CUSTNAME,CUSTDES,FNCNUM,BOOKNUM";

const BACKFILL_Q: Record<string, { kind: string; url: (f: string, t: string) => string }> = {
  customers: {
    kind: "customers",
    url: (f, t) =>
      `/CUSTOMERS?$select=CUSTNAME,CUSTDES,ADDRESS,STATE,PHONE,FAX,AGENTNAME,MCUSTDES,OWNERLOGIN,CREATEDDATE,CTYPENAME,CTYPECODE` +
      `&$filter=${encodeURIComponent(`CREATEDDATE ge ${f} and CREATEDDATE lt ${t}`)}` +
      // 🔴🔴 **מיון לפי מפתח ייחודי, ולא לפי התאריך שסיננו לפיו.**
      // `$skip` מניח סדר יציב. כשכל הרשומות בחלון נושאות את אותו
      // `CREATEDDATE` (יום ייבוא המוני), הסדר בין העמודים אינו מובטח,
      // העמודים חופפים, וחלק מהרשומות לא מופיע באף עמוד.
      // נמדד 25/08/2026: החלון החזיר 10,641 רשומות ורק 7,461 היו
      // ייחודיות. **3,180 לקוחות אבדו בשקט, בלי שום שגיאה.**
      `&$orderby=CUSTNAME%20asc&$top=${PAGE_CAP}`,
  },
  orders: {
    kind: "orders",
    url: (f, t) =>
      `/ORDERS?$select=ORDNAME,CUSTNAME,CDES,CURDATE,STATUSDATE,ORDSTATUSDES,AGENTNAME,TYPEDES,DOERNAME,Y_151_0_ESHB,MARK_PAYCUSTDES` +
      `&$expand=${encodeURIComponent("ORDERITEMS_SUBFORM($select=PARTNAME,PDES,TQUANT,SERIALNAME)")}` +
      `&$filter=${encodeURIComponent(`CURDATE ge ${f} and CURDATE lt ${t}`)}` +
      `&$orderby=CURDATE%20asc&$top=4000`,
  },
  service_calls: {
    kind: "service_calls",
    url: (f, t) =>
      `/DOCUMENTS_Q?$select=${CALL_SELECT}` +
      `&$filter=${encodeURIComponent(`STARTDATE ge ${f} and STARTDATE lt ${t}`)}` +
      `&$orderby=STARTDATE%20asc&$top=1500`,
  },
  // איסופים בשני מעברים, בדיוק כמו בחי: השורות יוצרות את הרשומה, הכתובות
  // ממלאות טלפון/כתובת/עיר. מעבר אחד בלבד היה מייצר היסטוריה בלי אנשי קשר.
  pickups_lines: {
    kind: "pickups",
    url: (f, t) =>
      `/DOCUMENTS_N?$select=DOCNO,DOC,CUSTNAME,CDES,CURDATE,STATDES,ORDNAME,ODOCNO,REFERENCE,TOWARHSDES,AGENTNAME,OWNERLOGIN,TOTQUANT,TOTPRICE,UDATE` +
      `&$expand=${encodeURIComponent("TRANSORDER_N_SUBFORM($select=TRANS,KLINE,PARTNAME,PDES,TQUANT,TUNITNAME,BARCODE,ORDNAME,RETREASONDES)")}` +
      `&$filter=${encodeURIComponent(`CURDATE ge ${f} and CURDATE lt ${t}`)}` +
      `&$orderby=CURDATE%20asc&$top=4000`,
  },
  delivery_notes: {
    kind: "delivery_notes",
    url: (f, t) =>
      `/DOCUMENTS_D?$select=DOCNO,DOC,CUSTNAME,CDES,CURDATE,UDATE,STATDES,IVALL,ORDNAME,WARHSDES,AGENTNAME,USERLOGIN,TOTQUANT,TOTPRICE,DISTRDATE` +
      `&$filter=${encodeURIComponent(`CURDATE ge ${f} and CURDATE lt ${t}`)}` +
      `&$orderby=CURDATE%20asc&$top=4000`,
  },
  // קבלות מהספר הכספי (GENINVOICES, נפתח ל-API 03/09/2026). רק כסף מלקוחות:
  // T = קבלות (RC), E = חשבוניות מס קבלה (OV/ON). Q/H שם הם תשלומים לספקים.
  // ⭐ סוגריים בפילטר עוברים במצב encoded (נבדק חי 03/09 דרך probe-filters).
  receipts: {
    kind: "receipts",
    url: (f, t) =>
      `/GENINVOICES?$select=${RECEIPT_SELECT}` +
      `&$filter=${encodeURIComponent(`IVDATE ge ${f} and IVDATE lt ${t} and (TYPE eq 'T' or TYPE eq 'E')`)}` +
      `&$orderby=IVDATE%20asc&$top=4000`,
  },
  invoices: {
    kind: "invoices",
    url: (f, t) =>
      `/AINVOICES?$select=IVNUM,CUSTNAME,CDES,IVDATE,STATDES,ORDNAME,AGENTNAME,BOOKNUM,FNCNUM,IVRECONDATE,DEBIT,IVTYPE,VAT,TOTPRICE` +
      `&$filter=${encodeURIComponent(`IVDATE ge ${f} and IVDATE lt ${t}`)}` +
      `&$orderby=IVDATE%20asc&$top=4000`,
  },
  // חשבונית מרכזת. אצל ר.שעל זה מקור החיוב העיקרי, לא AINVOICES (עידן, 20/08).
  cinvoices: {
    kind: "cinvoices",
    url: (f, t) =>
      `/CINVOICES?$select=IVNUM,DOCNO,CUSTNAME,CDES,IVDATE,STATDES,ORDNAME,AGENTNAME,BOOKNUM,FNCNUM,IVRECONDATE,DEBIT,IVTYPE,VAT,TOTPRICE,TOTQUANT,FINAL` +
      `&$filter=${encodeURIComponent(`IVDATE ge ${f} and IVDATE lt ${t}`)}` +
      `&$orderby=IVDATE%20asc&$top=4000`,
  },
  // 🔴🔴 **לקוחות בלי תאריך יצירה.** סינון `CREATEDDATE ge X` מפיל
  // רשומות שהשדה בהן ריק, בשקט ובלי שגיאה, והן פשוט לא קיימות אצלנו.
  // נתפס 25/08/2026: עידן ראה במסך הלקוחות של פריוריטי שמות שלא הופיעו
  // אצלנו, וארבעה מהם נשארו חסרים גם אחרי משיכה של כל השנים.
  // ⭐ `from`/`to` מתעלמים כאן, והם נשארים בחתימה כדי שהחלון היחיד
  // הזה ייקרא בדיוק כמו כל שאר החלונות.
  // ⭐ **כל הלקוחות, בלי חלון תאריכים.** עידן, 25/08/2026: אין דרך
  // לשאול את פריוריטי מי השתנה (`CREATEDDATE` לא זז בעריכה,
  // `STATUSDATE` נמדד ולא זז על עריכת שדה, ו-`any()` על יומן השינויים
  // נחסם בשער ה-CDN), ולכן הדרך היחידה לתפוס עריכות היא לסרוק הכול
  // פעם בשבועיים. `from`/`to` נקראים ומוזנחים, כדי שהחלון הזה ייקרא
  // בדיוק כמו כל שאר החלונות.
  //
  // 🔴 מיון לפי `CUSTNAME`, שהוא המפתח הייחודי, ולא לפי תאריך: `$skip`
  // מניח סדר יציב, וזה מה שהפיל 3,180 לקוחות בייבוא ההיסטורי.
  customers_all: {
    kind: "customers",
    url: () =>
      `/CUSTOMERS?$select=CUSTNAME,CUSTDES,ADDRESS,STATE,PHONE,FAX,AGENTNAME,MCUSTDES,OWNERLOGIN,CREATEDDATE,CTYPENAME,CTYPECODE` +
      `&$orderby=CUSTNAME%20asc&$top=${PAGE_CAP}`,
  },
  // ⭐ **לקוחות ספציפיים לפי מספר**, ל"תמשוך לי את X עכשיו" ולסגירת
  // פערים ממוקדת. הרשימה מגיעה ב-`from` כמחרוזת מופרדת בפסיקים.
  // 🔴 כל מספר נבדק מול תבנית לפני שהוא נכנס ל-`$filter`, כי הוא נכנס
  // למחרוזת שאילתה שנשלחת לפריוריטי.
  customers_pick: {
    kind: "customers",
    url: (f) => {
      const list = String(f ?? "").split(",").map((x) => x.trim())
        .filter((x) => /^[A-Za-z0-9_-]{1,30}$/.test(x)).slice(0, 60);
      const filter = list.map((c) => `CUSTNAME eq '${c}'`).join(" or ");
      return `/CUSTOMERS?$select=CUSTNAME,CUSTDES,ADDRESS,STATE,PHONE,FAX,AGENTNAME,MCUSTDES,OWNERLOGIN,CREATEDDATE,CTYPENAME,CTYPECODE` +
        `&$filter=${encodeURIComponent(filter)}&$orderby=CUSTNAME%20asc&$top=${PAGE_CAP}`;
    },
  },
  customers_nodate: {
    kind: "customers",
    url: () =>
      `/CUSTOMERS?$select=CUSTNAME,CUSTDES,ADDRESS,STATE,PHONE,FAX,AGENTNAME,MCUSTDES,OWNERLOGIN,CREATEDDATE,CTYPENAME,CTYPECODE` +
      `&$filter=${encodeURIComponent("CREATEDDATE eq null")}` +
      `&$orderby=CUSTNAME%20asc&$top=4000`,
  },
  // ⭐ הלקוחות עם אנשי הקשר שלהם. עידן, 25/08/2026: "הגיע הזמן למשוך
  // את כל אנשי הקשר למערכת." 🔴 השדה `PHONE` בתת-הטופס הוא מזהה שורה
  // פנימי ולא טלפון (לקח מאומת של רוני, 12/07). הטלפון האמיתי יושב
  // ב-CELLPHONE / PHONENUM / OFFICEPHONE.
  customers_contacts: {
    kind: "customers",
    url: (f, t) =>
      `/CUSTOMERS?$select=CUSTNAME,CUSTDES,ADDRESS,STATE,PHONE,FAX,AGENTNAME,MCUSTDES,OWNERLOGIN,CREATEDDATE,CTYPENAME,CTYPECODE` +
      `&$expand=${encodeURIComponent("CUSTPERSONNEL_SUBFORM($select=NAME,POSITIONDES,CELLPHONE,PHONENUM,OFFICEPHONE,EMAIL,STATDES)")}` +
      `&$filter=${encodeURIComponent(`CREATEDDATE ge ${f} and CREATEDDATE lt ${t}`)}` +
      `&$orderby=CREATEDDATE%20asc&$top=4000`,
  },
  pickups_addresses: {
    kind: "pickups",
    url: (f, t) =>
      `/DOCUMENTS_N?$select=DOCNO,DOC,CUSTNAME,CDES,CURDATE,STATDES,ORDNAME,ODOCNO,REFERENCE,TOWARHSDES,AGENTNAME,OWNERLOGIN,TOTQUANT,TOTPRICE,UDATE` +
      `&$expand=${encodeURIComponent("DOCUMENTS_DCONT_SUBFORM($select=ADRS,STATE,PHONE,FAX)")}` +
      `&$filter=${encodeURIComponent(`CURDATE ge ${f} and CURDATE lt ${t}`)}` +
      `&$orderby=CURDATE%20asc&$top=4000`,
  },
};

// חלון אחד, ישות אחת. קריאה מפריוריטי + כתיבה דרך ה-inbox במצב backfill.
// ה-inbox במצב הזה לא מקדם את הווטרמרק, כך שהסנכרון החי לא מושפע בכלל.
// 🔴🔴 **Priority Connect עוצרת על 2,000 שורות לקריאה, בלי קשר ל-`$top`,
// ובלי להגיד.** נתפס 25/08/2026 מול דוח שעידן הפיק: 8,434 לקוחות חסרו
// אצלנו, **כולם מחלון אחד** שהחזיר בדיוק 2,000 וסומן `truncated`.
// יום ייבוא המוני אחד מחזיק כ-10,400 כרטיסי לקוח, ולכן צמצום החלון
// אינו עוזר: כולם נושאים את אותו תאריך.
//
// ⭐ **הפתרון הוא `$skip`, וזה מה שהופך את המנגנון לנכון ולא רק לגדול
// יותר.** כל השאילתות כאן כבר נושאות `$orderby`, וזה תנאי לעימוד יציב.
/**
 * ⭐ `from`/`maxPages` נועדו לפצל סריקה מלאה לכמה ריצות.
 * 🔴 **נמדד 25/08/2026: סריקת כל 42,752 הלקוחות ארכה 142 שניות**, מול
 * תקרה של כ-150 שניות לפונקציית Edge. זה עבר, אבל בלי מרווח, וריצה
 * מתוזמנת שנחתכת באמצע היא בדיוק סוג הכשל שלא רואים.
 */
async function fetchPaged(
  baseUrl: string, startPage = 0, maxPages = 40,
): Promise<{ rows: unknown[]; pages: number; body: string } | { error: string; detail: string }> {
  const all: unknown[] = [];
  let pages = 0, last = "";
  for (;;) {
    const page = startPage + pages;
    const url = baseUrl + (page ? `&$skip=${page * PAGE_CAP}` : "");
    const res = await fetch(url, {
      headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" },
    });
    last = await res.text();
    if (!res.ok) return { error: `HTTP ${res.status}`, detail: last.slice(0, 300) };
    let rows: unknown[] = [];
    try { rows = JSON.parse(last)?.value ?? []; } catch { return { error: "bad json", detail: last.slice(0, 300) }; }
    all.push(...rows);
    pages++;
    // עמוד שאינו מלא הוא סוף אמיתי.
    if (rows.length < PAGE_CAP) break;
    // 🔴 גבול קשיח, כדי ששגיאה בשרת לא תהפוך ללולאה אינסופית.
    if (pages >= maxPages) break;
  }
  return { rows: all, pages, body: JSON.stringify({ value: all }) };
}

async function runBackfill(
  entity: string, from: string, to: string, dry: boolean,
  startPage = 0, maxPages = 40,
) {
  const cfg = BACKFILL_Q[entity];
  if (!cfg) return { error: `unknown entity '${entity}'`, known: Object.keys(BACKFILL_Q) };

  const paged = await fetchPaged(PRIORITY + cfg.url(from, to), startPage, maxPages);
  if ("error" in paged) return { entity, from, to, error: paged.error, detail: paged.detail };
  const body = paged.body;
  const pages = paged.pages;

  let fetched = 0;
  // ⭐ **גם כמה שורות-בן חזרו, ולא רק כמה מסמכים.** מונה הקריאה של
  // פריוריטי סופר שורות תת-טופס, וגם השאלה "כמה מהלקוחות בכלל יש להם
  // אנשי קשר" נענית רק ככה. בלי זה `fetched` מדווח מסמכים ונראה זול.
  let sub = 0, withSub = 0;
  try {
    const rows = JSON.parse(body)?.value ?? [];
    fetched = rows.length;
    for (const r of rows) {
      for (const k of Object.keys(r)) {
        if (!k.endsWith("_SUBFORM") || !Array.isArray(r[k])) continue;
        if (r[k].length) { sub += r[k].length; withSub++; }
      }
    }
  } catch { /* best effort */ }

  // ⭐ אחרי העימוד, "קטום" פירושו שנעצרנו בגבול הקשיח ולא שהחלון גדול.
  const truncated = pages >= maxPages;

  if (dry) return { entity, from, to, startPage, fetched, pages, subRows: sub, withSub, truncated, dry: true };

  // 🔴🔴 **הכתיבה מפוצלת, כי לוורסל תקרת גוף בקשה של 4.5 מגה.**
  // אחרי שהעימוד נכנס, חלון אחד יכול להחזיק 10,641 רשומות, וזה עובר
  // את התקרה. בקשה שנחתכת שם מחזירה שגיאה שנראית כמו תקלת רשת.
  // [[vercel_upload_size_limit]]
  const CHUNK = 1500;
  const rows = paged.rows;
  const stats: unknown[] = [];
  for (let i = 0; i < rows.length; i += CHUNK) {
    const post = await fetch(`${INBOX}?kind=${cfg.kind}&backfill=1`, {
      method: "POST",
      headers: { "x-sync-secret": syncSecret(), "Content-Type": "application/json" },
      body: JSON.stringify({ value: rows.slice(i, i + CHUNK) }),
    });
    const postBody = await post.text();
    if (!post.ok) {
      return { entity, from, to, fetched, pages, truncated,
               error: `inbox HTTP ${post.status}`, at: i, detail: postBody.slice(0, 300) };
    }
    try { stats.push(JSON.parse(postBody)); } catch { stats.push(postBody.slice(0, 200)); }
  }
  return { entity, from, to, startPage, fetched, pages, truncated, chunks: stats.length, stats };
}

// חלון מתגלגל 3 ימים לכתובות איסוף (כמו addDays(now;-3) ב-Make)
/** ISO של לפני N ימים, בפורמט שפריוריטי מקבל. */
function rollingDays(n: number): string {
  return new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 19) + "Z";
}

/**
 * לפני N שעות, **בשעון ישראל עם סיומת Z**, כי כך פריוריטי שומרת את
 * UDATE/STATUSDATE (לקח ר.שעל: שעון ישראל מסומן Z). `toISOString` היה
 * מחזיר UTC, כלומר חלון שקטן בשלוש שעות בלי שום שגיאה.
 */
function israelHoursAgo(h: number): string {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(Date.now() - h * 3_600_000))) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`;
}

function rolling3Days(): string {
  const d = new Date(Date.now() - 3 * 24 * 3600 * 1000);
  return `${d.toISOString().slice(0, 10)}T00:00:00Z`;
}

/**
 * משיכת איסופים בפיצול, כשהשאילתה המשולבת נקטעת (31/08/2026).
 *
 * שלב א: אותה שאילתה בלי ה-$expand (עובדת). שלב ב: תת-הטופס לכל מסמך
 * בנתיב ניווט `DOCUMENTS_N(DOCNO='X',TYPE='N')/<SUBFORM>`. הגוף המורכב
 * זהה בצורתו לתשובת ה-expand המקורית, כך שה-inbox לא יודע על הפיצול.
 *
 * 🔴 אם שליפת שורות של מסמך אחד נכשלת, כל הצעד נכשל: מסמך בלי השורות
 * שלו היה נקלט חסר וסימן-המים היה מדלג עליו לנצח.
 */
async function fetchPickupsSplit(
  runId: number,
  entity: string,
  originalPath: string,
): Promise<string | null> {
  const auth = { headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" } };
  const m = decodeURIComponent(originalPath).match(/\$expand=([A-Z_0-9]+)\((\$select=[^)]*)\)/);
  if (!m) return null;
  const subName = m[1];
  const subSelect = m[2];
  const headerPath = originalPath.replace(/&\$expand=[^&]*/, "");

  const hr = await fetchRetry(runId, `${entity}:split-headers`, PRIORITY + headerPath, auth, headerPath.split("?")[0]);
  if (!hr.res) return null;

  let docs: Record<string, unknown>[] = [];
  try { docs = (JSON.parse(hr.body)?.value ?? []) as Record<string, unknown>[]; } catch { return null; }

  for (const d of docs) {
    const docno = String(d.DOCNO ?? "").trim();
    if (!/^[A-Za-z0-9_-]{1,30}$/.test(docno)) { d[subName] = []; continue; }
    const navPath = `/DOCUMENTS_N(DOCNO='${docno}',TYPE='N')/${subName}?${subSelect}&$top=500`;
    const sr = await fetchRetry(runId, `${entity}:split-lines`, PRIORITY + navPath, auth, `/DOCUMENTS_N(...)/${subName}`);
    if (!sr.res) return null;
    try { d[subName] = JSON.parse(sr.body)?.value ?? []; } catch { return null; }
  }
  return JSON.stringify({ value: docs });
}

interface Step { entity: string; kind: string; buildUrl: (wm: Record<string, string>) => string | null }
const JOBS: Record<string, Step[]> = {
  "pull-core": [
    { entity: "customers", kind: "customers", buildUrl: (w) => w.customers_since ? Q.customers(w.customers_since) : null },
    { entity: "orders", kind: "orders", buildUrl: (w) => w.orders_since ? Q.orders(w.orders_since) : null },
    { entity: "service_calls", kind: "service_calls", buildUrl: (w) => w.calls_since ? Q.service_calls(w.calls_since) : null },
    // עריכות בלי שינוי סטטוס (סוג קריאה, כתובת, תאור). שלוש שעות מתגלגלות:
    // הריצה כל 5 דקות, והחפיפה מכסה ריצה שנכשלה. ה-inbox משווה ערכים, כך
    // שקריאה שלא השתנתה לא נכתבת שוב.
    { entity: "calls_udate", kind: "service_calls", buildUrl: () => Q.calls_udate(israelHoursAgo(3)) },
  ],
  "pull-pickups": [
    { entity: "pickups_lines", kind: "pickups", buildUrl: (w) => w.pickups_since ? Q.pickups_lines(w.pickups_since) : null },
  ],
  // מסמכים כספיים. עבודה נפרדת כדי שתקלה בהם לא תפיל את משיכת הליבה.
  "pull-docs": [
    { entity: "delivery_notes", kind: "delivery_notes", buildUrl: (w) => w.delivery_notes_since ? Q.delivery_notes(w.delivery_notes_since) : null },
    { entity: "invoices", kind: "invoices", buildUrl: (w) => w.invoices_since ? Q.invoices(w.invoices_since) : null },
    { entity: "cinvoices", kind: "cinvoices", buildUrl: (w) => w.cinvoices_since ? Q.cinvoices(w.cinvoices_since) : null },
    // 🔴 **המשיכה השנייה, וזו שסוגרת חובות.** הראשונה מביאה חוב חדש,
    // וזו מביאה חוב שנפרע. בלעדיה `IVRECONDATE` אצלנו קופא ברגע
    // שהחשבונית נוצרה, והמסך מציג כחייב את מי שכבר שילם.
    // ⭐ חלון מתגלגל של 30 יום ולא ווטרמרק: התאמה יכולה להירשם רטרואקטיבית,
    // וווטרמרק שרץ קדימה היה מדלג עליה. 3,000 שורות בסך הכל, זה זול.
    { entity: "cinvoices_recon", kind: "cinvoices", buildUrl: () => Q.cinvoices_recon(rollingDays(30)) },
    // קבלות מהספר הכספי: "כמה נכנס", ולא רק "כמה פתוח". שלומי, 03/09/2026.
    { entity: "receipts", kind: "receipts", buildUrl: () => Q.receipts(rollingDays(45)) },
  ],
  "pull-pickup-addresses": [
    { entity: "pickups_addresses", kind: "pickups", buildUrl: () => Q.pickups_addresses(rolling3Days()) },
  ],
  // הקריאה המלאה של שבועיים אחורה, פעם ביום לפני תחילת העבודה.
  "refresh-recent": [
    { entity: "orders_recent", kind: "orders", buildUrl: () => Q.orders_recent(rollingDays(14).slice(0, 10) + "T00:00:00Z") },
    { entity: "calls_recent", kind: "service_calls", buildUrl: () => Q.calls_recent(rollingDays(14).slice(0, 10) + "T00:00:00Z") },
  ],
};

// ── Cleanup mapping (agreed with Idan 05/08/2026) ──────────────────────────
// Priority is authoritative for TERMINAL states only. Anything still open there
// (מאושרת לבצוע / לביצוע / שובצה / להמשך טיפול) leaves our status untouched, so
// the dispatcher's own flow is never overwritten. "שובצה" is deliberately NOT
// mapped — its meaning at Rashal is still unconfirmed.
// 09/08/2026 — "בוצעה" and "שולמה" removed, see api/priority-sync.ts for the
// full reasoning. Priority sets "בוצעה" at billing time, before the drive.
const ORDER_TERMINAL: Record<string, string> = {
  "מבוטלת": "בוטל",
};
const CALL_TERMINAL: Record<string, string> = {
  "בוצעה": "בוצע",
  "סופית": "בוצע",
  "מבוטלת": "בוטל",
};

// Our oldest row is 19/03/2026, so one bounded window covers everything we hold.
// (Paging with $skip blew the function's 150s idle timeout.)
const CLEANUP_SINCE = "2026-03-01T00:00:00Z";

// Statuses for one entity, in a single bounded request. Read-only.
async function fetchPriorityStatuses(
  entity: string, select: string, dateField: string,
): Promise<Row[]> {
  const auth = { headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" } };
  const url = `${PRIORITY}/${entity}?$select=${select}` +
    `&$filter=${encodeURIComponent(`${dateField} ge ${CLEANUP_SINCE}`)}` +
    `&$orderby=${dateField}%20asc&$top=30000`;
  const res = await fetch(url, auth);
  if (!res.ok) throw new Error(`${entity} HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return (JSON.parse(await res.text())?.value ?? []) as Row[];
}

type Row = Record<string, unknown>;

// Dry-run: what WOULD the cleanup do? Writes nothing. One entity per call, to
// stay inside the function's 150s idle timeout.
async function reportCleanup(which: string): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};

  const plan = async (
    label: string, entity: string, keyField: string, statusField: string, dateField: string,
    table: string, keyCol: string, statusCol: string, openDefault: string,
    terminal: Record<string, string>,
  ) => {
    const pri = await fetchPriorityStatuses(entity, `${keyField},${statusField},${dateField}`, dateField);
    const byKey = new Map<string, string>();
    for (const r of pri) {
      const k = String(r[keyField] ?? "").trim();
      if (k) byKey.set(k, String(r[statusField] ?? "(null)"));
    }

    // our linked rows
    const ours: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(table)
        .select(`id,${keyCol},${statusCol}`).not(keyCol, "is", null).range(from, from + 999);
      if (error) throw new Error(`${table} read: ${error.message}`);
      ours.push(...((data ?? []) as Row[]));
      if (!data || data.length < 1000) break;
    }

    const wouldChange: Record<string, number> = {};
    const openBreakdown: Record<string, number> = {};
    const closingIds: string[] = [];
    let notFoundInPriority = 0, staysOpen = 0, alreadyCorrect = 0;
    for (const o of ours) {
      const p = byKey.get(String(o[keyCol]));
      if (p === undefined) { notFoundInPriority++; continue; }
      const target = terminal[p];
      if (!target) {
        staysOpen++;
        openBreakdown[p] = (openBreakdown[p] ?? 0) + 1;
        continue;
      }
      const cur = String(o[statusCol] ?? openDefault);
      if (cur === target) { alreadyCorrect++; continue; }
      wouldChange[`${cur} → ${target}`] = (wouldChange[`${cur} → ${target}`] ?? 0) + 1;
      closingIds.push(o.id as string);
    }

    // Side effect worth knowing before we run: a record Priority already closed
    // may still be sitting on the dispatcher's calendar as a planned stop.
    const stopCol = table === 'orders' ? 'order_id' : 'service_call_id';
    let openStopsOnClosing = 0;
    for (let i = 0; i < closingIds.length; i += 200) {
      const { data, error } = await sb.from('calendar_stops')
        .select('id').in(stopCol, closingIds.slice(i, i + 200))
        .in('status', ['planned', 'in_progress']);
      if (error) throw new Error(`calendar_stops check: ${error.message}`);
      openStopsOnClosing += (data ?? []).length;
    }

    out[label] = {
      priority_rows: pri.length,
      our_linked_rows: ours.length,
      would_change: wouldChange,
      would_change_total: Object.values(wouldChange).reduce((a, b) => a + b, 0),
      stays_open: staysOpen,
      stays_open_by_priority_status: openBreakdown,
      already_correct: alreadyCorrect,
      not_found_in_priority: notFoundInPriority,
      active_calendar_stops_on_closing_rows: openStopsOnClosing,
    };
  };

  if (which === "orders" || which === "both") {
    try {
      await plan("orders", "ORDERS", "ORDNAME", "ORDSTATUSDES", "STATUSDATE",
        "orders", "priority_order_id", "order_status", "ממתין לתאום", ORDER_TERMINAL);
    } catch (e) { out.orders = String(e).slice(0, 300); }
  }

  if (which === "service_calls" || which === "both") {
    try {
      await plan("service_calls", "DOCUMENTS_Q", "DOCNO", "CALLSTATUSCODE", "STATUSDATE",
        "service_calls", "priority_call_id", "service_call_status", "קריאה חדשה", CALL_TERMINAL);
    } catch (e) { out.service_calls = String(e).slice(0, 300); }
  }

  return out;
}

// Backfill: apply Priority's terminal statuses to rows we already hold.
// Deliberately does NOT touch calendar_stops — Idan's call 05/08: a stop that is
// still planned stays on the dispatcher's calendar even when Priority already
// closed the record, because "בוצעה" is sometimes set for billing before the
// drive actually happens. Those rows are reported instead (job report-stuck-stops).
async function applyCleanup(which: string): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};

  const run = async (
    label: string, entity: string, keyField: string, statusField: string, dateField: string,
    table: string, keyCol: string, statusCol: string,
    terminal: Record<string, string>,
  ) => {
    const pri = await fetchPriorityStatuses(entity, `${keyField},${statusField},${dateField}`, dateField);
    const byKey = new Map<string, string>();
    for (const r of pri) {
      const k = String(r[keyField] ?? "").trim();
      if (k) byKey.set(k, String(r[statusField] ?? ""));
    }

    const ours: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(table)
        .select(`id,${keyCol},${statusCol},priority_status`).not(keyCol, "is", null).range(from, from + 999);
      if (error) throw new Error(`${table} read: ${error.message}`);
      ours.push(...((data ?? []) as Row[]));
      if (!data || data.length < 1000) break;
    }

    // group by (target status, priority_status) so each UPDATE hits many ids
    const buckets = new Map<string, string[]>();
    let statusOnly = 0;
    for (const o of ours) {
      const p = byKey.get(String(o[keyCol]));
      if (p === undefined) continue;
      const target = terminal[p];
      const curApp = String(o[statusCol] ?? "");
      const curPri = o.priority_status === null ? "" : String(o.priority_status);
      const needsApp = target && curApp !== target;
      const needsPri = curPri !== p;
      if (!needsApp && !needsPri) continue;
      if (!needsApp) statusOnly++;
      const bk = `${needsApp ? target : ""}|${p}`;
      (buckets.get(bk) ?? buckets.set(bk, []).get(bk)!).push(o.id as string);
    }

    let appChanged = 0, priChanged = 0;
    for (const [bk, ids] of buckets) {
      const [target, pri_] = bk.split("|");
      const patch: Row = { priority_status: pri_ };
      if (target) patch[statusCol] = target;
      for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200);
        const { error } = await sb.from(table).update(patch).in("id", chunk);
        if (error) throw new Error(`${table} update: ${error.message}`);
        priChanged += chunk.length;
        if (target) appChanged += chunk.length;
      }
    }
    out[label] = {
      priority_rows: pri.length, our_linked_rows: ours.length, status_closed: appChanged,
      priority_status_written: priChanged, priority_status_only: statusOnly,
    };
  };

  if (which === "orders" || which === "both") {
    await run("orders", "ORDERS", "ORDNAME", "ORDSTATUSDES", "STATUSDATE",
      "orders", "priority_order_id", "order_status", ORDER_TERMINAL);
  }
  if (which === "service_calls" || which === "both") {
    await run("service_calls", "DOCUMENTS_Q", "DOCNO", "CALLSTATUSCODE", "STATUSDATE",
      "service_calls", "priority_call_id", "service_call_status", CALL_TERMINAL);
  }
  return out;
}

// Records Priority has already closed that still carry an open stop on the
// dispatcher's calendar. Read-only — the sweep deliberately leaves these alone,
// so this is how they surface for a human to clear.
async function reportStuckStops(): Promise<Record<string, unknown>> {
  const rows: Row[] = [];

  const { data: stops, error } = await sb.from("calendar_stops")
    .select("id,order_id,service_call_id,delivery_date,driver,status")
    .in("status", ["planned", "in_progress"]);
  if (error) throw new Error(`calendar_stops: ${error.message}`);

  const orderIds = (stops ?? []).map((s) => (s as Row).order_id).filter(Boolean) as string[];
  const callIds = (stops ?? []).map((s) => (s as Row).service_call_id).filter(Boolean) as string[];

  const load = async (table: string, ids: string[], statusCol: string, keyCol: string, closed: string[]) => {
    const m = new Map<string, Row>();
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error: e } = await sb.from(table)
        .select(`id,${keyCol},customer_name,city,${statusCol},priority_status`)
        .in("id", ids.slice(i, i + 200)).in(statusCol, closed);
      if (e) throw new Error(`${table}: ${e.message}`);
      for (const r of (data ?? []) as unknown as Row[]) m.set(r.id as string, r);
    }
    return m;
  };

  const closedOrders = await load("orders", orderIds, "order_status", "priority_order_id", ["סופק", "בוטל"]);
  const closedCalls = await load("service_calls", callIds, "service_call_status", "priority_call_id", ["בוצע", "בוטל"]);

  for (const s of (stops ?? []) as unknown as Row[]) {
    const o = s.order_id ? closedOrders.get(s.order_id as string) : undefined;
    const c = s.service_call_id ? closedCalls.get(s.service_call_id as string) : undefined;
    const src = o ?? c;
    if (!src) continue;
    rows.push({
      kind: o ? "משלוח" : "שירות",
      ref: o ? o.priority_order_id : c!.priority_call_id,
      customer_name: src.customer_name,
      city: src.city,
      new_status: o ? o.order_status : c!.service_call_status,
      priority_status: src.priority_status,
      delivery_date: s.delivery_date,
      driver: s.driver,
      stop_status: s.status,
    });
  }
  rows.sort((a, b) => String(a.delivery_date).localeCompare(String(b.delivery_date)));
  return { count: rows.length, rows };
}

// Read-only schema probe. Priority field names differ per environment (Roni's
// learning #1: `$select` with an unknown field returns 400 naming it), and the
// credentials only exist as Edge Function secrets — so discovery has to happen
// here. Fixed queries only; no caller-supplied path, so this cannot be used as
// an open proxy to Priority.
async function probe(): Promise<Record<string, unknown>> {
  const auth = { headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" } };
  const out: Record<string, unknown> = {};

  // 1. which ORDSTATUSDES values actually occur, and how often
  try {
    const res = await fetch(`${PRIORITY}/ORDERS?$select=ORDNAME,ORDSTATUSDES,STATUSDATE&$orderby=STATUSDATE%20desc&$top=500`, auth);
    const body = await res.text();
    if (res.ok) {
      const counts: Record<string, number> = {};
      for (const r of JSON.parse(body)?.value ?? []) {
        const k = String(r.ORDSTATUSDES ?? "(null)");
        counts[k] = (counts[k] ?? 0) + 1;
      }
      out.order_status_values = counts;
    } else out.order_status_values = `HTTP ${res.status}: ${body.slice(0, 200)}`;
  } catch (e) { out.order_status_values = String(e).slice(0, 200); }

  // 2. which CALLSTATUSCODE values occur on service calls (the status field we
  //    never mapped — discovered from a full-row dump on 05/08)
  try {
    const res = await fetch(`${PRIORITY}/DOCUMENTS_Q?$select=DOCNO,CALLSTATUSCODE,STATUSDATE&$orderby=STATUSDATE%20desc&$top=500`, auth);
    const body = await res.text();
    if (res.ok) {
      const counts: Record<string, number> = {};
      for (const r of JSON.parse(body)?.value ?? []) {
        const k = String(r.CALLSTATUSCODE ?? "(null)");
        counts[k] = (counts[k] ?? 0) + 1;
      }
      out.call_status_values = counts;
    } else out.call_status_values = `HTTP ${res.status}: ${body.slice(0, 200)}`;
  } catch (e) { out.call_status_values = String(e).slice(0, 200); }

  // 3. תעודות משלוח וחשבוניות — אילו סטטוסים בכלל קיימים, ובאיזה נפח.
  //    "פתוחה" חייב להיגזר מערך אמיתי, לא מהנחה על שם השדה.
  for (const [entity, statusField, dateField] of [
    ["DOCUMENTS_D", "STATDES", "CURDATE"],
    ["AINVOICES", "STATDES", "IVDATE"],
    ["CINVOICES", "STATDES", "IVDATE"],
  ] as const) {
    try {
      const res = await fetch(
        `${PRIORITY}/${entity}?$select=${statusField},${dateField}&$orderby=${dateField}%20desc&$top=1000`,
        auth,
      );
      const body = await res.text();
      if (res.ok) {
        const counts: Record<string, number> = {};
        for (const r of JSON.parse(body)?.value ?? []) {
          const k = String((r as Row)[statusField] ?? "(null)");
          counts[k] = (counts[k] ?? 0) + 1;
        }
        out[`${entity}_status_values`] = counts;
      } else out[`${entity}_status_values`] = `HTTP ${res.status}: ${body.slice(0, 200)}`;
    } catch (e) { out[`${entity}_status_values`] = String(e).slice(0, 200); }
  }

  // 4. כיסוי השדות המועמדים ל"פתוח". שדה שקיים אבל תמיד ריק מייצר כלל מת,
  //    ולכן סופרים כיסוי לפני שבונים עליו מדד.
  try {
    const res = await fetch(
      `${PRIORITY}/DOCUMENTS_D?$select=DOCNO,STATDES,IVALL,POSTPONEIV,TOTPRICE,CURDATE&$orderby=CURDATE%20desc&$top=1000`, auth);
    const body = await res.text();
    if (res.ok) {
      const rows = (JSON.parse(body)?.value ?? []) as Row[];
      const c: Record<string, number> = {};
      for (const r of rows) {
        const st = String(r.STATDES ?? "(null)");
        const iv = r.IVALL === null || r.IVALL === undefined || r.IVALL === "" ? "ריק" : String(r.IVALL);
        c[`${st} · IVALL=${iv}`] = (c[`${st} · IVALL=${iv}`] ?? 0) + 1;
      }
      out.documents_d_invoiced_coverage = c;
    } else out.documents_d_invoiced_coverage = `HTTP ${res.status}: ${body.slice(0, 200)}`;
  } catch (e) { out.documents_d_invoiced_coverage = String(e).slice(0, 200); }

  try {
    const res = await fetch(
      `${PRIORITY}/AINVOICES?$select=IVNUM,STATDES,IVRECONDATE,FNCNUM,TOTPRICE,IVDATE&$orderby=IVDATE%20desc&$top=1000`, auth);
    const body = await res.text();
    if (res.ok) {
      const rows = (JSON.parse(body)?.value ?? []) as Row[];
      const c: Record<string, number> = {};
      for (const r of rows) {
        const st = String(r.STATDES ?? "(null)");
        const rec = r.IVRECONDATE ? "מותאמת" : "לא מותאמת";
        c[`${st} · ${rec}`] = (c[`${st} · ${rec}`] ?? 0) + 1;
      }
      out.ainvoices_recon_coverage = c;
    } else out.ainvoices_recon_coverage = `HTTP ${res.status}: ${body.slice(0, 200)}`;
  } catch (e) { out.ainvoices_recon_coverage = String(e).slice(0, 200); }

  return out;
}

// Field discovery. Priority field names differ per environment and `$select`
// with an unknown one returns 400 (Roni's learning #1), so we never guess: pull
// one full row per entity and list the keys. Used to pick the right date field
// for the reconcile window — notably whether CUSTOMERS carries an update date
// at all, or only CREATEDDATE (which never moves after creation).
async function probeFields(): Promise<Record<string, unknown>> {
  const auth = { headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" } };
  const out: Record<string, unknown> = {};

  // 20/08: נוספו תעודות משלוח, חשבוניות וספר המסמכים הכספיים. הפעלת API היא
  // פר-מסך אצל כל לקוח (במטלפרס DOCUMENTS_D החזיר 400 בזמן שמסכים אחרים
  // עבדו), ולכן זו בדיקה ולא הנחה. רשימה קבועה, לא נתיב מהקורא.
  for (const entity of ["CUSTOMERS", "ORDERS", "DOCUMENTS_Q", "DOCUMENTS_N", "DOCUMENTS_D", "AINVOICES", "GENINVOICES", "CINVOICES", "TINVOICES"]) {
    try {
      const res = await fetch(`${PRIORITY}/${entity}?$top=1`, auth);
      const body = await res.text();
      if (!res.ok) { out[entity] = `HTTP ${res.status}: ${body.slice(0, 200)}`; continue; }
      const row = JSON.parse(body)?.value?.[0] ?? {};
      const keys = Object.keys(row);
      out[entity] = {
        total_fields: keys.length,
        // the fields that could bound a reconcile window
        date_like: keys.filter((k) => /DATE|UDATE|TIME/i.test(k)).sort(),
        all: keys.sort(),
      };
    } catch (e) { out[entity] = String(e).slice(0, 200); }
  }

  return out;
}

/**
 * איזה שדה תאריך באמת זז כשעורכים רשומה קיימת.
 *
 * 🔴🔴 **השאלה הזאת עלתה בדם.** עידן עדכן טלפון ללקוח קיים ב-25/08/2026,
 * והעדכון לא הגיע אלינו ולא היה מגיע לעולם: המשיכה השוטפת של הלקוחות
 * מסננת `CREATEDDATE ge <watermark>`, ו-`CREATEDDATE` הוא תאריך **פתיחת**
 * הלקוח ואינו זז בעריכה. כלומר כל עריכה של כרטיס לקוח קיים, טלפון,
 * כתובת או עיר, נופלת בשקט.
 *
 * ⭐ **וזו בדיקה ולא הנחה.** מחזירה, לכל שדה תאריך, כמה רשומות השתנו
 * מאז `since` והאם רשומה מסוימת שאנחנו יודעים שנערכה נמצאת ביניהן.
 * `expect` הוא הבקרה החיובית: ספירה גבוהה בלי הרשומה שנערכה פירושה
 * שהשדה זז מסיבה אחרת ואינו מה שחיפשנו. [[silence_needs_a_positive_control]]
 */
/**
 * גילוי תת-טופס: האם השם קיים כ-`$expand` על ישות האב, והאם הוא קיים
 * גם כישות עצמאית.
 *
 * ⭐ **שתי השאלות נשאלות יחד כי התשובה משנה את כל התכנון.** תת-טופס
 * שהוא גם ישות עצמאית אפשר לשאול ישירות ("מה השתנה מאז X"), ותת-טופס
 * שאינו עצמאי מחייב למשוך את האב ולהרחיב, וזה מחיר אחר לגמרי במונה
 * הקריאות. `PORDERTRANS_SUBFORM` הוא דוגמה לשני.
 *
 * 🔴 שמות הישויות נבנים בשרת מרשימת מועמדים, ולא מתקבלים כנתיב חופשי
 * מהקורא: הפונקציה הזאת עונה בלי טוקן.
 */
/**
 * לוג השינויים של כרטיס הלקוח, `CHANGES_LOG_SUBFORM`.
 *
 * ⭐ **עידן, 25/08/2026: "יש לנו את המידע הזה במסך בן CHANGES_LOG".**
 * זה השדה שחיפשנו: `CREATEDDATE` לא זז בעריכה ו-`STATUSDATE` נמדד ולא
 * זז על עריכת טלפון, אבל לוג השינויים נושא `UDATE` פר שינוי.
 *
 * 🔴 **התת-טופס אינו ישות עצמאית** (404 בגישה ישירה), ולכן השאלה
 * המכריעה היא אם אפשר לסנן את ישות האב לפיו. אם `any()` נתמך, "אילו
 * לקוחות השתנו מאז X" היא קריאה אחת קטנה במקום משיכה מלאה.
 */
/**
 * ניסוי ניסוחי `$filter` על CUSTOMERS, קריאה בלבד.
 *
 * 🔴 **403 מפריוריטי אינו תמיד "אין הרשאה".** הגוף שחזר על
 * `any()` היה דף HTML של שער ה-CDN ולא שגיאת OData, כלומר הבקשה נחסמה
 * לפני שהגיעה לפריוריטי. לכן בודקים כמה ניסוחים ולא מסיקים מהראשון.
 * [[priority_403_is_user_agent]]
 */
/**
 * 🔴🔴 **`entity` ו-`select` נוספו 27/08/2026, אחרי שהכלי שיקר.**
 * הוא היה נעול על `CUSTOMERS`, ולכן בדיקה של פילטר על CINVOICES החזירה
 * 200 שורות של **לקוחות** ונראתה כמו הצלחה.
 * ⭐ מה שחשף את זה היה בקרת התאריך העתידי: `IVRECONDATE ge 2027` החזירה
 * בדיוק אותן 200 שורות. בלי הבקרה הזאת הייתי מסיק שהפילטר עובד ובונה
 * עליו סנכרון של ארבעה מיליון שקל.
 */
async function probeFilters(
  filters: string[],
  mode = "encoded",
  expand = "",
  entity = "CUSTOMERS",
  select = "CUSTNAME,PHONE",
): Promise<Record<string, unknown>> {
  const auth = { headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" } };
  const out: Record<string, unknown> = { entity, mode, expand };
  // 🔴 `encodeURIComponent` משאיר סוגריים כמו שהם אבל מקודד נקודתיים
  // ל-%3A. שער ה-CDN שלפני פריוריטי עלול לחסום דווקא על זה, ולכן
  // המצב "spaces" מקודד רווחים בלבד.
  // 🔴 `encodeURIComponent` **אינו מקודד סוגריים**, ולכן `any(` עבר
  // גולמי אל שער ה-CDN. מצב "strict" מקודד גם אותם, וגם `/` ו-`:`.
  const strict = (f: string) =>
    encodeURIComponent(f).replace(/[()!'*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  const enc = (f: string) =>
    mode === "spaces" ? f.replace(/ /g, "%20")
      : mode === "strict" ? strict(f)
      : encodeURIComponent(f);
  for (const f of filters.slice(0, 8)) {
    try {
      const res = await fetch(
        `${PRIORITY}/${entity}?$select=${select}&$filter=${enc(f)}${expand ? `&$expand=${encodeURIComponent(expand)}` : ""}&$top=200`, auth);
      const body = await res.text();
      out[f] = res.ok
        ? { ok: true, rows: (JSON.parse(body)?.value ?? []).length,
            sample: (JSON.parse(body)?.value ?? []).slice(0, 3) }
        : { ok: false, status: res.status, is_html: body.trimStart().startsWith("<"), body: body.slice(0, 220) };
    } catch (e) { out[f] = String(e).slice(0, 200); }
  }
  return out;
}


/**
 * כיסוי שדות: כמה מתוך N השורות האחרונות נושאות ערך בכל שדה.
 * ⭐ נבנה 07/09/2026 לפני שבונים "מה היה שם" על SOLUTIONDES/TECHNICIANLOGIN:
 * שדה שקיים אבל ריק מייצר ציר היסטוריה ריק, ולכן סופרים לפני שמבטיחים.
 * קריאה בלבד, ישות מרשימה סגורה, עד 500 שורות.
 */
async function probeCoverage(entity: string, fields: string[], filter: string, orderBy: string, top: number): Promise<Record<string, unknown>> {
  const ALLOWED = ["CUSTOMERS", "ORDERS", "DOCUMENTS_D", "DOCUMENTS_N", "DOCUMENTS_Q", "AINVOICES", "CINVOICES", "GENINVOICES"];
  if (!ALLOWED.includes(entity)) return { error: "entity not allowed" };
  const safe = fields.filter((f) => /^[A-Z0-9_]{1,40}$/.test(f)).slice(0, 30);
  const auth = { headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" } };
  const url = `${PRIORITY}/${entity}?$select=${safe.join(",")}` +
    (filter ? `&$filter=${encodeURIComponent(filter)}` : "") +
    `&$orderby=${orderBy}%20desc&$top=${Math.min(500, Math.max(1, top))}`;
  const res = await fetch(url, auth);
  const body = await res.text();
  if (!res.ok) return { error: `HTTP ${res.status}`, detail: body.slice(0, 300) };
  const rows = (JSON.parse(body)?.value ?? []) as Row[];
  const filled: Record<string, number> = {};
  const samples: Record<string, unknown[]> = {};
  // התפלגות ערכים (עד 12 הנפוצים) לכל שדה: "מי" ו"מה" נענים רק ככה,
  // כי שלוש דוגמאות לא אומרות אם השדה מחזיק טכנאים או משתמשי משרד.
  const dist: Record<string, Record<string, number>> = {};
  for (const f of safe) { filled[f] = 0; samples[f] = []; dist[f] = {}; }
  for (const r of rows) {
    for (const f of safe) {
      const v = r[f];
      if (v !== null && v !== undefined && String(v).trim() !== "") {
        filled[f]++;
        if (samples[f].length < 3) samples[f].push(v);
        const k = String(v).slice(0, 40);
        dist[f][k] = (dist[f][k] ?? 0) + 1;
      }
    }
  }
  const topValues: Record<string, [string, number][]> = {};
  for (const f of safe) {
    topValues[f] = Object.entries(dist[f]).sort((a, b) => b[1] - a[1]).slice(0, 12);
  }
  return { entity, rows: rows.length, filled, samples, top: topValues };
}

async function probeChanges(since: string, custname: string | null): Promise<Record<string, unknown>> {
  const auth = { headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" } };
  const out: Record<string, unknown> = { since, custname };
  const SUB = "CHANGES_LOG_SUBFORM";

  // 1. האם אפשר לסנן את האב לפי התת-טופס.
  try {
    const filter = `${SUB}/any(c: c/UDATE ge ${since})`;
    const res = await fetch(
      `${PRIORITY}/CUSTOMERS?$select=CUSTNAME,CUSTDES,PHONE,CREATEDDATE&$filter=${encodeURIComponent(filter)}&$top=1000`,
      auth,
    );
    const body = await res.text();
    if (!res.ok) {
      out.any_filter = `HTTP ${res.status}: ${body.slice(0, 300)}`;
    } else {
      const rows = JSON.parse(body)?.value ?? [];
      out.any_filter = {
        supported: true,
        rows: rows.length,
        expect_found: custname
          ? rows.some((r: Record<string, unknown>) => String(r.CUSTNAME ?? "") === custname)
          : null,
        sample: rows.slice(0, 5),
      };
    }
  } catch (e) { out.any_filter = String(e).slice(0, 200); }

  // 2. בקרה חיובית: לוג השינויים של הלקוח שאנחנו יודעים שנערך.
  if (custname && /^[A-Za-z0-9_-]{1,30}$/.test(custname)) {
    try {
      const res = await fetch(
        `${PRIORITY}/CUSTOMERS?$select=CUSTNAME,PHONE&$filter=${encodeURIComponent(`CUSTNAME eq '${custname}'`)}` +
        `&$expand=${SUB}`,
        auth,
      );
      const body = await res.text();
      if (!res.ok) out.customer_log = `HTTP ${res.status}: ${body.slice(0, 300)}`;
      else {
        const row = JSON.parse(body)?.value?.[0] ?? {};
        const log = Array.isArray(row[SUB]) ? row[SUB] : [];
        out.customer_log = { phone_now: row.PHONE ?? null, entries: log.length, last: log.slice(-5) };
      }
    } catch (e) { out.customer_log = String(e).slice(0, 200); }
  }

  return out;
}

async function probeSubform(parent: string, names: string[]): Promise<Record<string, unknown>> {
  const auth = { headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" } };
  const out: Record<string, unknown> = { parent };
  const safe = names.filter((n) => /^[A-Z0-9_]{2,60}$/.test(n)).slice(0, 12);

  for (const n of safe) {
    const one: Record<string, unknown> = {};
    try {
      const res = await fetch(`${PRIORITY}/${parent}?$top=1&$expand=${encodeURIComponent(n)}`, auth);
      const body = await res.text();
      one.as_expand = res.ok ? "ok" : `HTTP ${res.status}: ${body.slice(0, 160)}`;
      if (res.ok) {
        const row = JSON.parse(body)?.value?.[0] ?? {};
        const sub = row[n];
        const first = Array.isArray(sub) ? sub[0] : sub;
        one.expand_fields = first ? Object.keys(first).sort() : "(ריק ברשומה הראשונה)";
      }
    } catch (e) { one.as_expand = String(e).slice(0, 160); }

    try {
      const res = await fetch(`${PRIORITY}/${n}?$top=1`, auth);
      const body = await res.text();
      one.as_entity = res.ok ? "ok" : `HTTP ${res.status}: ${body.slice(0, 160)}`;
      if (res.ok) {
        const row = JSON.parse(body)?.value?.[0] ?? {};
        one.entity_fields = Object.keys(row).sort();
      }
    } catch (e) { one.as_entity = String(e).slice(0, 160); }

    out[n] = one;
  }
  return out;
}

async function probeDateField(
  entity: string,
  key: string,
  fields: string[],
  since: string,
  expect: string | null,
): Promise<Record<string, unknown>> {
  const auth = { headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" } };
  const out: Record<string, unknown> = { entity, key, since, expect };

  for (const f of fields) {
    try {
      const url = `${PRIORITY}/${entity}?$select=${key},${fields.join(",")}` +
        `&$filter=${encodeURIComponent(`${f} ge ${since}`)}` +
        `&$orderby=${f}%20desc&$top=1000`;
      const res = await fetch(url, auth);
      const body = await res.text();
      if (!res.ok) { out[f] = `HTTP ${res.status}: ${body.slice(0, 300)}`; continue; }
      const rows = JSON.parse(body)?.value ?? [];
      out[f] = {
        rows: rows.length,
        expect_found: expect
          ? rows.some((r: Record<string, unknown>) => String(r[key] ?? "") === expect)
          : null,
        sample: rows.slice(0, 3),
      };
    } catch (e) { out[f] = String(e).slice(0, 200); }
  }
  return out;
}

// ─── ריצת השוואה (reconcile) ────────────────────────────────────────────────
// המשיכות הרגילות הן הפרשיות בלבד: כל אחת שואלת רק על מה שזז מאז הווטרמרק.
// רשומה שנוצרה לפני שהסנכרון התחיל, או שהווטרמרק דילג עליה, לא תיכנס לעולם,
// ואף אחד לא ידע. זה מה שקרה ב-09/08: 3 אספקות מהגיליון של עמי לא היו קיימות
// אצלנו בשום טבלה, בזמן שכל ארבע העבודות דיווחו success.
//
// הריצה הזו לא משתמשת בווטרמרק. היא מושכת את המצב המלא של חלון זמן ומשווה
// מול מה שיש לנו. **קריאה בלבד, לא מתקנת כלום** — מדווחת, ועידן מחליט.
const RECONCILE: Record<string, {
  entity: string; key: string; dateField: string; extra: string[];
  table: string; keyCol: string; nameCol: string;
}> = {
  customers: {
    entity: "CUSTOMERS", key: "CUSTNAME", dateField: "CREATEDDATE",
    extra: ["CUSTDES", "PHONE", "STATE", "ADDRESS", "STATUSDATE"],
    table: "priority_customers", keyCol: "custname", nameCol: "cdes",
  },
  orders: {
    entity: "ORDERS", key: "ORDNAME", dateField: "CURDATE",
    extra: ["CDES", "ORDSTATUSDES", "STATUSDATE"],
    table: "orders", keyCol: "priority_order_id", nameCol: "customer_name",
  },
  service_calls: {
    entity: "DOCUMENTS_Q", key: "DOCNO", dateField: "STARTDATE",
    extra: ["CDES", "CALLSTATUSCODE", "STATUSDATE"],
    table: "service_calls", keyCol: "priority_call_id", nameCol: "customer_name",
  },
  pickups: {
    entity: "DOCUMENTS_N", key: "DOCNO", dateField: "CURDATE",
    extra: ["CDES", "STATDES", "UDATE"],
    table: "pickups", keyCol: "priority_pickup_id", nameCol: "customer_name",
  },
};

/** כל המפתחות שיש לנו בטבלה, בדפדוף. PostgREST חותך ב-1000 בשקט. */
async function ourKeys(table: string, keyCol: string): Promise<Set<string>> {
  const out = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select(keyCol)
      .not(keyCol, "is", null).range(from, from + 999);
    if (error) throw new Error(`${table}.${keyCol}: ${error.message}`);
    for (const r of data ?? []) {
      const v = (r as Record<string, unknown>)[keyCol];
      if (v) out.add(String(v).trim());
    }
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function reconcile(which: string, days: number): Promise<Record<string, unknown>> {
  const cfg = RECONCILE[which];
  if (!cfg) return { error: `unknown entity '${which}'`, known: Object.keys(RECONCILE) };

  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 19) + "Z";
  const select = [cfg.key, cfg.dateField, ...cfg.extra].join(",");
  const url = `${PRIORITY}/${cfg.entity}?$select=${select}` +
    `&$filter=${encodeURIComponent(`${cfg.dateField} ge ${since}`)}` +
    `&$orderby=${cfg.dateField}%20asc&$top=8000`;

  const auth = { headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" } };
  const res = await fetch(url, auth);
  const body = await res.text();
  if (!res.ok) return { entity: cfg.entity, error: `HTTP ${res.status}`, detail: body.slice(0, 300) };

  const rows: Row[] = JSON.parse(body)?.value ?? [];
  const have = await ourKeys(cfg.table, cfg.keyCol);

  const missing: Row[] = [];
  for (const r of rows) {
    const k = String(r[cfg.key] ?? "").trim();
    if (k && !have.has(k)) missing.push(r);
  }

  // כמה מהרשומות בחלון נגעו בהן אחרי היצירה. אם המספר גבוה, משיכה שמסננת
  // לפי תאריך יצירה בלבד מפספסת עדכונים באופן שיטתי (המקרה של CUSTOMERS).
  let touchedAfterCreate = 0;
  if (cfg.extra.includes("STATUSDATE")) {
    for (const r of rows) {
      const c = String(r[cfg.dateField] ?? "").slice(0, 10);
      const s = String(r.STATUSDATE ?? "").slice(0, 10);
      if (c && s && s > c) touchedAfterCreate++;
    }
  }

  return {
    entity: cfg.entity,
    window_days: days,
    since,
    in_priority: rows.length,
    we_hold_total: have.size,
    missing_in_us: missing.length,
    touched_after_create: touchedAfterCreate,
    // דגימה לפעולה ידנית — שם, טלפון ועיר, לא רק מזהים
    sample: missing.slice(0, 50).map((r) => ({
      key: r[cfg.key],
      name: r.CDES ?? r.CUSTDES,
      phone: r.PHONE ?? null,
      city: r.STATE ?? null,
      date: r[cfg.dateField],
    })),
  };
}

// ─── ריצת ההשוואה היומית ────────────────────────────────────────────────────
// אותה השוואה, אבל אוטומטית ושותקת. מתריעה רק על חוסר אמיתי: רשומה שנוצרה
// בפריוריטי לפני היום ועדיין לא אצלנו. רשומה מהיום היא פיגור רגיל בין ריצות
// ולא חריגה, אחרת ההתראה תצפצף כל בוקר ותיהפך לרעש שמתעלמים ממנו.
//
// הרציונל: הוואצ'דוג סופר ריצות מוצלחות ולכן היה ירוק לאורך כל התקופה שבה
// המערכת החביאה 73% מהעבודה. ניטור שלא בודק תוכן לא תופס כשל סמנטי.
const RESEND_KEY = () => Deno.env.get("RESEND_API_KEY") ?? "";
const ALERT_EMAIL = () => Deno.env.get("ALERT_EMAIL") ?? "idan@ogensolutions.biz";
const ALERT_FROM = () => Deno.env.get("ALERT_FROM") ?? "Ogen Sync <onboarding@resend.dev>";

async function sendAlertEmail(subject: string, html: string): Promise<boolean> {
  const key = RESEND_KEY();
  if (!key) { console.error("reconcile-daily: no RESEND_API_KEY"); return false; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: ALERT_FROM(), to: [ALERT_EMAIL()], subject, html }),
  });
  if (!r.ok) console.error("resend failed:", r.status, (await r.text()).slice(0, 200));
  return r.ok;
}

const LABELS: Record<string, string> = {
  customers: "לקוחות", orders: "הזמנות",
  service_calls: "קריאות שירות", pickups: "איסופים",
};

async function reconcileDaily(days: number): Promise<Record<string, unknown>> {
  const todayUtc = new Date().toISOString().slice(0, 10);
  const summary: Record<string, unknown> = {};
  const anomalies: { entity: string; rows: Row[] }[] = [];
  let checked = 0;

  for (const which of Object.keys(RECONCILE)) {
    let r: Record<string, unknown>;
    try { r = await reconcile(which, days); }
    catch (e) { summary[which] = { error: String(e).slice(0, 200) }; continue; }

    if (r.error) { summary[which] = r; continue; }

    // חוסר אמיתי = נוצר לפני היום ועדיין לא אצלנו
    const sample = (r.sample ?? []) as Row[];
    const real = sample.filter((s) => String(s.date ?? "").slice(0, 10) < todayUtc);
    checked += Number(r.in_priority ?? 0);

    summary[which] = {
      in_priority: r.in_priority,
      missing_total: r.missing_in_us,
      missing_real: real.length,
      missing_today_only: Number(r.missing_in_us ?? 0) - real.length,
    };
    if (real.length) anomalies.push({ entity: which, rows: real });
  }

  const totalReal = anomalies.reduce((a, b) => a + b.rows.length, 0);

  // גלאי התצוגה (30/08/2026): ההשוואה מול פריוריטי עונה על "האם הרשומה
  // קיימת אצלנו", ואף בדיקה לא שאלה "האם הרשומה שקיימת גם מוצגת". הפונקציה
  // במסד משחזרת את מסנני הטעינה של המסך ומחזירה כל רשומה פתוחה שלא תגיע
  // לאף רשימה — מכל סיבה, כולל סיבות שעוד לא הכרנו. הרקע: הקריאות של עמי
  // ישבו במסד עם סטטוס NULL והיו בלתי נראות, והתגלו מגיליון ולא מבדיקה.
  // 🔴 כשל של הבדיקה עצמה מדוּוח כמו ממצא: גלאי שנשבר בשקט נראה ירוק.
  let invisible: Row[] = [];
  let visibilityError: string | null = null;
  {
    const { data, error } = await sb.rpc("visibility_audit");
    if (error) visibilityError = error.message.slice(0, 200);
    else invisible = (data ?? []) as Row[];
  }
  summary.visibility = visibilityError
    ? { error: visibilityError }
    : { invisible: invisible.length };

  // טיוטות שהופקו בפריוריטי (drafts.ts). כשל נכנס למייל כמו כשל של הגלאי.
  const drafts = await syncDrafts(sb, PRIORITY, { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" });
  summary.drafts = drafts;
  const draftsError = drafts.error ? `drafts:${String(drafts.error).slice(0, 120)}` : null;

  await sb.from("reconcile_runs").insert({
    window_days: days,
    rows_checked: checked,
    missing_real: totalReal,
    summary,
    details: (anomalies.length || invisible.length)
      ? { missing: anomalies.length ? anomalies : undefined, invisible: invisible.length ? invisible : undefined }
      : null,
  });

  // 05/09, מפת ההודעות כלל 4: פריט ידוע לא מתריע כל יום. אותן "2 קיימות ולא מוצגות" יצאו
  // במייל שבעה ימים ברצף. טביעת האצבע של הממצאים נשמרת ב-sync_alerts (job reconcile-email),
  // ומייל יוצא רק כשהתמונה השתנתה: רשומה חדשה, רשומה שנעלמה, או שגיאה בגלאי.
  const fingerprint = [
    ...anomalies.flatMap((a) => a.rows.map((r) => `${a.entity}:${r.key}`)),
    ...invisible.map((s) => `inv:${s.pkey ?? ""}:${s.reason ?? ""}`),
    visibilityError ? `err:${visibilityError}` : "",
    draftsError ?? "",
  ].filter(Boolean).sort().join("|");
  const { data: prevAlert } = await sb.from("sync_alerts").select("detail").eq("job", "reconcile-email").maybeSingle();
  const alreadyReported = !!fingerprint && (prevAlert?.detail as string | null) === fingerprint;
  if (!fingerprint && prevAlert?.detail) {
    await sb.from("sync_alerts").upsert({ job: "reconcile-email", state: "ok", detail: null, updated_at: new Date().toISOString() });
  }
  if (alreadyReported) summary.email = "skipped, same findings as last email";

  if ((totalReal > 0 || invisible.length > 0 || visibilityError || draftsError) && !alreadyReported) {
    const nowIso = new Date().toISOString();
    await sb.from("sync_alerts").upsert({
      job: "reconcile-email", state: "alerting", detail: fingerprint, last_alerted_at: nowIso, updated_at: nowIso,
    });
    const blocks = anomalies.map((a) => {
      const rows = a.rows.slice(0, 25).map((s) =>
        `<tr><td style="padding:4px 10px;font-family:monospace">${s.key}</td>` +
        `<td style="padding:4px 10px">${s.name ?? ""}</td>` +
        `<td style="padding:4px 10px">${s.city ?? ""}</td>` +
        `<td style="padding:4px 10px" dir="ltr">${s.phone ?? ""}</td>` +
        `<td style="padding:4px 10px">${String(s.date ?? "").slice(0, 10)}</td></tr>`).join("");
      return `<h3 style="margin:18px 0 6px">${LABELS[a.entity] ?? a.entity} · ${a.rows.length}</h3>` +
        `<table style="border-collapse:collapse;font-size:13px">${rows}</table>`;
    }).join("");

    const INVISIBLE_REASON: Record<string, string> = {
      not_loaded: "פתוחה ולא נטענת למסך",
      null_status: "בלי סטטוס — תקלת ההכנסה הקבוצתית חזרה",
      hidden_dup: "כפיל מוסתר מאחורי רשומה סגורה, ופתוח בפריוריטי",
    };
    const invisibleBlock = invisible.length
      ? `<h3 style="margin:18px 0 6px">קיימות אצלנו ולא מוצגות באף מסך · ${invisible.length}</h3>` +
        `<table style="border-collapse:collapse;font-size:13px">` +
        invisible.slice(0, 25).map((s) =>
          `<tr><td style="padding:4px 10px;font-family:monospace">${s.pkey ?? ""}</td>` +
          `<td style="padding:4px 10px">${s.customer_name ?? ""}</td>` +
          `<td style="padding:4px 10px">${s.city ?? ""}</td>` +
          `<td style="padding:4px 10px">${LABELS[String(s.entity)] ?? s.entity}</td>` +
          `<td style="padding:4px 10px">${INVISIBLE_REASON[String(s.reason)] ?? s.reason}</td></tr>`).join("") +
        `</table>`
      : "";
    const visibilityErrorBlock = visibilityError
      ? `<p style="color:#b00">🔴 גלאי התצוגה עצמו נכשל: <span dir="ltr">${visibilityError}</span></p>`
      : "";

    const parts: string[] = [];
    if (totalReal > 0) parts.push(`${totalReal} חסרות מול פריוריטי`);
    if (invisible.length > 0) parts.push(`${invisible.length} קיימות ולא מוצגות`);
    if (visibilityError) parts.push("גלאי התצוגה נכשל");

    await sendAlertEmail(
      `רשעל · ${parts.join(" · ")}`,
      `<div dir="rtl" style="font-family:system-ui,sans-serif;color:#14223a">
         <p>ריצת הבוקר בודקת שני דברים: מה קיים בפריוריטי ולא אצלנו, ומה קיים אצלנו ולא יוצג באף מסך.</p>
         <p style="color:#666;font-size:13px">רשומות שנוצרו היום לא נספרות בחוסר, הן פיגור רגיל בין ריצות.
         המייל הזה יוצא רק כשהתמונה משתנה, לא כל בוקר מחדש.</p>
         ${blocks}
         ${invisibleBlock}
         ${visibilityErrorBlock}
       </div>`,
    );
  }

  return { ran_at: new Date().toISOString(), window_days: days, missing_real: totalReal, summary };
}

/**
 * הסוד של הפונקציה יושב ב-Vault של המסד, כדי ש-pg_cron יוכל לצרף אותו
 * לכותרת בלי שהוא ייכתב בפקודת התזמון. הפונקציה עצמה היא היחידה שמחזיקה
 * את הערך (כסוד סביבה), ולכן היא זו שזורעת אותו. ⭐ הפעולה חסרת מידע
 * ואידמפוטנטית, ולכן היא הפעולה היחידה שנענית בלי הסוד.
 */
async function seedVault(): Promise<Record<string, unknown>> {
  const { data, error } = await sb.rpc("sync_secret_seed", { p_value: syncSecret() });
  return error ? { ok: false, error: error.message } : { ok: true, result: data };
}

Deno.serve(async (req: Request) => {
  let job = "pull-core", trigger = "manual";
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
    if (body?.job) job = String(body.job);
    if (body?.trigger) trigger = String(body.trigger);
  } catch { /* defaults */ }

  if (job === "seed-vault") {
    return new Response(JSON.stringify(await seedVault()), { headers: { "Content-Type": "application/json" } });
  }
  // 🔴🔴 07/09/2026: עד היום הפונקציה נענתה למפתח הציבורי של האפליקציה, כולל
  // פעולות שכותבות (backfill, apply-cleanup). מהיום כל פעולה דורשת את הסוד.
  if ((req.headers.get("x-sync-secret") ?? "") !== syncSecret() || !syncSecret()) {
    return new Response(JSON.stringify({ error: "bad secret" }), { status: 401, headers: { "Content-Type": "application/json" } });
  }

  if (job === "probe") {
    return new Response(JSON.stringify(await probe(), null, 2), { headers: { "Content-Type": "application/json" } });
  }
  if (job === "probe-fields") {
    return new Response(JSON.stringify(await probeFields(), null, 2), { headers: { "Content-Type": "application/json" } });
  }
  if (job === "probe-filters") {
    const filters = Array.isArray(body?.filters) ? (body.filters as unknown[]).map(String) : [];
    const mode = String(body?.mode ?? "encoded");
    const expand = String(body?.expand ?? "");
    // 🔴 רשימה סגורה ולא נתיב מהקורא: הפונקציה עונה בלי טוקן, וישות
    // חופשית הייתה הופכת אותה לפרוקסי לכל מסך בפריוריטי.
    // GENINVOICES נוסף 03/09/2026 אחרי שעידן פתח את המסך ל-API (ספר כספי: כאן הקבלות).
    // DOCUMENTS_Q נוסף 15/09/2026 לבדיקת "תאור התקלה" ב-$expand על רשימה.
    const ALLOWED = ["CUSTOMERS", "ORDERS", "DOCUMENTS_D", "DOCUMENTS_N", "DOCUMENTS_Q", "AINVOICES", "CINVOICES", "GENINVOICES", "SERVCALL"];
    const ent = ALLOWED.includes(String(body?.entity ?? "")) ? String(body.entity) : "CUSTOMERS";
    const sel = String(body?.select ?? (ent === "CUSTOMERS" ? "CUSTNAME,PHONE" : "IVNUM,CUSTNAME,IVDATE,IVRECONDATE,TOTPRICE"));
    return new Response(JSON.stringify(await probeFilters(filters, mode, expand, ent, sel), null, 2),
      { headers: { "Content-Type": "application/json" } });
  }
  if (job === "probe-coverage") {
    const fields = Array.isArray(body?.fields) ? (body.fields as unknown[]).map(String) : [];
    return new Response(JSON.stringify(await probeCoverage(
      String(body?.entity ?? ""), fields, String(body?.filter ?? ""), String(body?.orderBy ?? "STATUSDATE"), Number(body?.top ?? 300)), null, 2),
      { headers: { "Content-Type": "application/json" } });
  }
  if (job === "probe-changes") {
    const since = String(body?.since ?? new Date(Date.now() - 86_400_000).toISOString().slice(0, 19) + "Z");
    const custname = body?.custname ? String(body.custname) : null;
    return new Response(JSON.stringify(await probeChanges(since, custname), null, 2),
      { headers: { "Content-Type": "application/json" } });
  }
  if (job === "probe-pickup-nav") {
    // בדיקת נתיב הניווט של הנפילה החכמה, נעול לישות ולתת-הטופס של האיסופים.
    const docno = String(body?.docno ?? "");
    if (!/^[A-Za-z0-9_-]{1,30}$/.test(docno)) {
      return new Response(JSON.stringify({ error: "bad docno" }), { headers: { "Content-Type": "application/json" } });
    }
    const auth = { headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" } };
    const nav = `/DOCUMENTS_N(DOCNO='${docno}',TYPE='N')/TRANSORDER_N_SUBFORM` +
      `?$select=TRANS,KLINE,PARTNAME,PDES,TQUANT,TUNITNAME,BARCODE,ORDNAME,RETREASONDES&$top=500`;
    try {
      const r = await fetch(PRIORITY + nav, auth);
      const t = await r.text();
      return new Response(JSON.stringify({ status: r.status, ok: r.ok, body: t.slice(0, 600) }), { headers: { "Content-Type": "application/json" } });
    } catch (e) {
      return new Response(JSON.stringify({ threw: String(e).slice(0, 200) }), { headers: { "Content-Type": "application/json" } });
    }
  }
  if (job === "probe-subform") {
    const parent = String(body?.parent ?? "CUSTOMERS");
    const names = Array.isArray(body?.names) ? (body.names as unknown[]).map(String) : [];
    return new Response(JSON.stringify(await probeSubform(parent, names), null, 2),
      { headers: { "Content-Type": "application/json" } });
  }
  if (job === "probe-datefield") {
    const entity = String(body?.entity ?? "CUSTOMERS");
    const key = String(body?.key ?? "CUSTNAME");
    const fields = Array.isArray(body?.fields) ? (body.fields as unknown[]).map(String) : ["CREATEDDATE", "STATUSDATE"];
    const since = String(body?.since ?? new Date(Date.now() - 86_400_000).toISOString().slice(0, 19) + "Z");
    const expect = body?.expect ? String(body.expect) : null;
    return new Response(JSON.stringify(await probeDateField(entity, key, fields, since, expect), null, 2),
      { headers: { "Content-Type": "application/json" } });
  }
  if (job === "refresh-calls") {
    // ⭐ 15/09/2026: קריאה מחדש של קריאות לפי מספר, עם "תאור התקלה". נועד
    // להשלמה של קריאות שנפתחו לפני יותר מ-14 יום ועדיין בסידור, שהקריאה
    // היומית (refresh-recent) לא מגיעה אליהן. אותה שאילתה, אותו inbox.
    const docnos = (Array.isArray(body?.docnos) ? (body.docnos as unknown[]) : [])
      .map(String)
      .filter((d) => /^[A-Za-z0-9_-]{1,30}$/.test(d))
      .slice(0, 400);
    const auth = { headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" } };
    const out: Record<string, unknown>[] = [];
    for (let i = 0; i < docnos.length; i += 25) {
      const filter = docnos.slice(i, i + 25).map((d) => `DOCNO eq '${d}'`).join(" or ");
      const path = Q.calls_recent("2000-01-01T00:00:00Z")
        .replace(/&\$filter=[^&]*/, `&$filter=${encodeURIComponent(filter)}`);
      try {
        const pr = await fetch(PRIORITY + path, auth);
        const text = await pr.text();
        if (!pr.ok) { out.push({ at: i, error: `HTTP ${pr.status}`, detail: text.slice(0, 200) }); continue; }
        const post = await fetch(`${INBOX}?kind=service_calls`, {
          method: "POST",
          headers: { "x-sync-secret": syncSecret(), "Content-Type": "application/json" },
          body: shrinkFaultText(text),
        });
        out.push({ at: i, rows: (JSON.parse(text)?.value ?? []).length, inbox: post.status, body: (await post.text()).slice(0, 160) });
      } catch (e) {
        out.push({ at: i, threw: String(e).slice(0, 200) });
      }
    }
    return new Response(JSON.stringify({ requested: docnos.length, chunks: out }, null, 2),
      { headers: { "Content-Type": "application/json" } });
  }
  if (job === "drafts-sync") {
    // טיוטות שהופקו בפריוריטי ונשארו אצלנו "ממתין להפקה". ההסבר ב-drafts.ts.
    const auth = { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" };
    const r = await syncDrafts(sb, PRIORITY, auth);
    // כשל מחזיר 500, כדי שקרון שנכשל לא ייראה ירוק ב-net._http_response.
    return new Response(JSON.stringify(r, null, 2), { status: r.error ? 500 : 200, headers: { "Content-Type": "application/json" } });
  }
  if (job === "reconcile-daily") {
    const days = Number(body?.days ?? 30);
    return new Response(JSON.stringify(await reconcileDaily(days), null, 2), { headers: { "Content-Type": "application/json" } });
  }
  if (job === "reconcile") {
    const days = Number(body?.days ?? 30);
    const which = body?.entity ? [String(body.entity)] : Object.keys(RECONCILE);
    const out: Record<string, unknown> = { ran_at: new Date().toISOString() };
    for (const w of which) {
      try { out[w] = await reconcile(w, days); }
      catch (e) { out[w] = { error: String(e).slice(0, 300) }; }
    }
    return new Response(JSON.stringify(out, null, 2), { headers: { "Content-Type": "application/json" } });
  }
  if (job === "report-cleanup") {
    const which = body?.entity ? String(body.entity) : "orders";
    return new Response(JSON.stringify(await reportCleanup(which), null, 2), { headers: { "Content-Type": "application/json" } });
  }
  if (job === "backfill") {
    const entity = String(body?.entity ?? "");
    const from = String(body?.from ?? "");
    const to = String(body?.to ?? "");
    const dry = body?.dry === true || String(body?.dry ?? "") === "1";
    if (!entity || !from || !to) {
      return new Response(JSON.stringify({
        error: "backfill requires entity, from, to (ISO)",
        known: Object.keys(BACKFILL_Q),
      }), { status: 400, headers: { "Content-Type": "application/json" } });
    }
    try {
      const startPage = Math.max(0, Number(body?.startPage ?? 0) || 0);
      const maxPages = Math.min(40, Math.max(1, Number(body?.maxPages ?? 40) || 40));
      return new Response(
        JSON.stringify(await runBackfill(entity, from, to, dry, startPage, maxPages), null, 2),
        { headers: { "Content-Type": "application/json" } });
    } catch (e) {
      return new Response(JSON.stringify({ error: String(e).slice(0, 500) }), { status: 500, headers: { "Content-Type": "application/json" } });
    }
  }
  if (job === "report-stuck-stops") {
    return new Response(JSON.stringify(await reportStuckStops(), null, 2), { headers: { "Content-Type": "application/json" } });
  }
  if (job === "apply-cleanup") {
    const which = body?.entity ? String(body.entity) : "orders";
    try {
      return new Response(JSON.stringify(await applyCleanup(which), null, 2), { headers: { "Content-Type": "application/json" } });
    } catch (e) {
      return new Response(JSON.stringify({ error: String(e).slice(0, 500) }), { status: 500, headers: { "Content-Type": "application/json" } });
    }
  }

  const steps = JOBS[job];
  if (!steps) {
    return new Response(JSON.stringify({ error: `unknown job: ${job}` }), { status: 400, headers: { "Content-Type": "application/json" } });
  }

  const t0 = Date.now();
  const { data: runRow, error: runErr } = await sb
    .from("sync_runs").insert({ job, trigger_source: trigger }).select("id").single();
  if (runErr || !runRow) {
    return new Response(JSON.stringify({ error: `sync_runs insert: ${runErr?.message}` }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
  const runId = runRow.id as number;

  let watermarks: Record<string, string> = {};
  let fetched = 0, upserted = 0, retries = 0;
  const errors: string[] = [];

  if (job !== "pull-pickup-addresses") {
    // חלון החשבוניות: 30 יום בריצה השעתית, 120 בלילית. ראה handleGet ב-inbox.
    const invoiceDays = Number(body?.invoiceDays ?? 30) || 30;
    const wm = await fetchRetry(runId, "watermarks", `${INBOX}?invoiceDays=${invoiceDays}`, {
      headers: { "x-sync-secret": syncSecret() },
    }, "/api/priority-sync GET");
    retries += wm.attempts - 1;
    if (!wm.res) {
      await sb.from("sync_runs").update({
        status: "error", finished_at: new Date().toISOString(),
        duration_ms: Date.now() - t0, retries, error_summary: `watermarks: ${wm.body.slice(0, 300)}`,
      }).eq("id", runId);
      return new Response(JSON.stringify({ run_id: runId, ok: false, stage: "watermarks" }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    watermarks = JSON.parse(wm.body);
  }

  const results: Record<string, unknown> = {};
  for (const step of steps) {
    const path = step.buildUrl(watermarks);
    if (!path) { results[step.entity] = "skipped (no watermark)"; continue; }
    const pr = await fetchRetry(runId, step.entity, PRIORITY + path, {
      headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" },
    }, path.split("?")[0]);
    retries += pr.attempts - 1;
    let body = pr.res ? pr.body : null;
    if (!body && step.kind === "pickups") {
      // 🔴 31/08/2026: פריוריטי החלה לקטוע את החיבור באמצע התשובה על כל
      // שאילתת DOCUMENTS_N שמשלבת $filter עם $expand (אומת בבידוד: בלי
      // expand עובר, expand בלי filter עובר, הצירוף נופל בכל קידוד).
      // הנפילה החכמה: כותרות בלי expand, ואז תת-הטופס מסמך-מסמך בנתיב
      // ניווט, והרכבת גוף זהה למקור. כשפריוריטי תבריא, המסלול המקורי
      // פשוט יחזור לעבוד והנפילה תפסיק להיקרא.
      body = await fetchPickupsSplit(runId, step.entity, path);
      if (body != null) results[step.entity + ":via"] = "split-fallback";
    }
    if (body == null) { errors.push(`${step.entity}: ${pr.body.slice(0, 200)}`); results[step.entity] = "fetch failed"; continue; }
    pr.body = body.includes("DOCTEXT_Q_2_SUBFORM") ? shrinkFaultText(body) : body;

    let rows = 0;
    try { rows = (JSON.parse(pr.body)?.value ?? []).length; } catch { /* count best-effort */ }
    fetched += rows;

    const post = await fetchRetry(runId, `inbox:${step.kind}`, `${INBOX}?kind=${step.kind}`, {
      method: "POST",
      headers: { "x-sync-secret": syncSecret(), "Content-Type": "application/json" },
      body: pr.body,
    }, `/api/priority-sync?kind=${step.kind}`);
    retries += post.attempts - 1;
    if (!post.res) { errors.push(`inbox:${step.kind}: ${post.body.slice(0, 200)}`); results[step.entity] = `fetched ${rows}, inbox failed`; continue; }
    let up = 0;
    try {
      const j = JSON.parse(post.body);
      // ה-inbox מחזיר upserted (לקוחות) או updated/inserted/adopted (שאר הישויות)
      up = j?.upserted ?? ((j?.updated ?? 0) + (j?.inserted ?? 0) + (j?.adopted ?? 0));
    } catch { /* shape best-effort */ }
    upserted += up;
    results[step.entity] = { rows, inbox: post.body.slice(0, 200) };
  }

  const status = errors.length === 0 ? "success" : (errors.length < steps.length ? "partial" : "error");
  await sb.from("sync_runs").update({
    status, finished_at: new Date().toISOString(), duration_ms: Date.now() - t0,
    rows_fetched: fetched, rows_upserted: upserted, retries,
    watermark_before: watermarks, error_summary: errors.length ? errors.join(" | ").slice(0, 900) : null,
  }).eq("id", runId);

  return new Response(JSON.stringify({ run_id: runId, job, status, fetched, upserted, retries, results }), {
    headers: { "Content-Type": "application/json" },
  });
});
