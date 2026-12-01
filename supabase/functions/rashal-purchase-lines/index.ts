// rashal-purchase-lines: משיכה חד פעמית של חשבוניות רכש מתיקי יבוא (IMPFILEINV) עם שורות המוצרים,
// לניתוח "מה הוזמן" לצורך סידור המק"טים (עידן 01/12/2026, תקציב 20 קריאות לפריוריטי).
// קריאה בלבד. לא כותבת לפריוריטי ולא למסד, רק לדלי הפרטי exports.
// 🔴 כל הפעלה = בדיוק קריאה אחת לפריוריטי, בלי ניסיון חוזר, כדי שספירת הקריאות תהיה מדויקת.
// מצבים (POST עם x-sync-secret):
//   {"mode":"meta"}  →  השדות ותתי-הטפסים של IMPFILEINV מתוך $metadata
//   {"mode":"count","dateField":"IVDATE","from":"2026-01-01","to":"2027-01-01","key":"IVNUM"}
//   {"mode":"pull","dateField":"IVDATE","from":"2026-01-01","to":"2026-02-01","sub":"X_SUBFORM","select":"A,B"}
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

const PRIORITY = "https://p.priority-connect.online/odata/Priority/tabb4ce6.ini/shaal";
const ENTITY = "IMPFILEINV";
// IMPFILEINV הוא תת-טופס בלבד (404 ישיר, נמדד 01/12). השאילתות על תיק היבוא, עם שתי רמות $expand.
const PARENT = "IMPFILES";
const EXPAND = "IMPFILEINV_SUBFORM($expand=IMPFILEIVS_SUBFORM)";
const UA = "OgenSync/1.0";
const syncSecret = () => Deno.env.get("PRIORITY_SYNC_SECRET") ?? "";
const basicAuth = () =>
  "Basic " + btoa(`${Deno.env.get("PRIORITY_USER")}:${Deno.env.get("PRIORITY_PASSWORD")}`);

type Row = Record<string, unknown>;
const NAME = /^[A-Z][A-Z0-9_]{0,59}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
const auth = { headers: { Authorization: basicAuth(), "User-Agent": UA, Accept: "application/json" } };

/** קטע ה-EntityType של שם נתון מתוך ה-XML של $metadata. */
function entityType(xml: string, name: string): { props: string[]; navs: { name: string; type: string }[] } | null {
  const m = xml.match(new RegExp(`<EntityType Name="${name}"[^>]*>([\\s\\S]*?)</EntityType>`));
  if (!m) return null;
  const props = [...m[1].matchAll(/<Property Name="([^"]+)"\s+Type="([^"]+)"/g)].map((x) => `${x[1]}:${x[2].replace("Edm.", "")}`);
  const navs = [...m[1].matchAll(/<NavigationProperty Name="([^"]+)"\s+Type="([^"]+)"/g)]
    .map((x) => ({ name: x[1], type: x[2].replace(/^Collection\(/, "").replace(/\)$/, "").split(".").pop() ?? "" }));
  return { props, navs };
}

async function upload(path: string, payload: unknown) {
  const up = await sb.storage.from("exports").upload(path, new Blob([JSON.stringify(payload)], { type: "application/json" }), { upsert: true });
  if (up.error) throw new Error(`upload: ${up.error.message}`);
  return (await sb.storage.from("exports").createSignedUrl(path, 3600)).data?.signedUrl ?? null;
}

Deno.serve(async (req: Request) => {
  if (!syncSecret() || (req.headers.get("x-sync-secret") ?? "") !== syncSecret()) return json({ error: "bad secret" }, 401);
  let body: Row = {};
  try { body = await req.json(); } catch { /* validated below */ }
  const mode = String(body.mode ?? "");

  try {
    if (mode === "meta") {
      const res = await fetch(`${PRIORITY}/$metadata`, { headers: { ...auth.headers, Accept: "application/xml" } });
      const xml = await res.text();
      if (!res.ok) return json({ calls: 1, error: `HTTP ${res.status}`, detail: xml.slice(0, 300) }, 502);
      const head = entityType(xml, ENTITY);
      if (!head) return json({ calls: 1, error: "IMPFILEINV not in $metadata (לא פתוח ל-API)", bytes: xml.length });
      const subs = Object.fromEntries(head.navs.map((n) => [n.name, entityType(xml, n.type)?.props ?? []]));
      // 404 על /IMPFILEINV: ייתכן שזה רק תת-טופס. מחפשים EntitySet ישיר ואת מסכי האב שמצביעים אליו.
      const sets = [...xml.matchAll(/<EntitySet Name="([^"]+)"\s+EntityType="[^"]*\.IMPFILEINV"/g)].map((x) => x[1]);
      const parents = [...xml.matchAll(/<EntityType Name="([^"]+)"[^>]*>([\s\S]*?)<\/EntityType>/g)]
        .filter((x) => new RegExp(`<NavigationProperty Name="[^"]+"\\s+Type="(Collection\\()?[^"]*\\.${ENTITY}\\)?"`).test(x[2]))
        .map((x) => {
          const nav = x[2].match(new RegExp(`<NavigationProperty Name="([^"]+)"\\s+Type="(?:Collection\\()?[^"]*\\.${ENTITY}`))?.[1];
          const isSet = new RegExp(`<EntitySet Name="${x[1]}"`).test(xml);
          const keys = [...(x[2].match(/<Key>([\s\S]*?)<\/Key>/)?.[1] ?? "").matchAll(/Name="([^"]+)"/g)].map((k) => k[1]);
          const props = [...x[2].matchAll(/<Property Name="([^"]+)"/g)].map((p) => p[1]);
          return { parent: x[1], nav, isSet, keys, props };
        });
      return json({ calls: 1, entity: ENTITY, sets, parents, fields: head.props, subforms: subs });
    }

    const dateField = String(body.dateField ?? "");
    const from = String(body.from ?? "");
    const to = String(body.to ?? "");
    if (!NAME.test(dateField) || !DAY.test(from) || !DAY.test(to)) return json({ error: "dateField/from/to" }, 400);
    const filter = encodeURIComponent(`${dateField} ge ${from}T00:00:00Z and ${dateField} lt ${to}T00:00:00Z`);

    if (mode === "count") {
      const key = String(body.key ?? "");
      if (!NAME.test(key)) return json({ error: "key" }, 400);
      const res = await fetch(`${PRIORITY}/${PARENT}?$select=${key},${dateField}&$filter=${filter}&$top=2000`, auth);
      const text = await res.text();
      if (!res.ok) return json({ calls: 1, error: `HTTP ${res.status}`, detail: text.slice(0, 400) }, 502);
      const rows = (JSON.parse(text)?.value ?? []) as Row[];
      const byMonth: Record<string, number> = {};
      for (const r of rows) { const k = String(r[dateField] ?? "").slice(0, 7); byMonth[k] = (byMonth[k] ?? 0) + 1; }
      return json({ calls: 1, from, to, count: rows.length, capped: rows.length >= 2000, byMonth });
    }

    if (mode === "pull") {
      const select = String(body.select ?? "").split(",").map((x) => x.trim()).filter((x) => NAME.test(x));
      const url = `${PRIORITY}/${PARENT}?` + (select.length ? `$select=${select.join(",")}&` : "") +
        `$filter=${filter}&$expand=${encodeURIComponent(EXPAND)}&$top=2000`;
      const res = await fetch(url, auth);
      const text = await res.text();
      if (!res.ok) return json({ calls: 1, error: `HTTP ${res.status}`, detail: text.slice(0, 400) }, 502);
      const rows = (JSON.parse(text)?.value ?? []) as Row[];
      const arr = (v: unknown) => (Array.isArray(v) ? (v as Row[]) : []);
      const invs = rows.flatMap((r) => arr(r.IMPFILEINV_SUBFORM));
      const lines = invs.reduce((n, i) => n + arr(i.IMPFILEIVS_SUBFORM).length, 0);
      const url2 = await upload(`purchase-lines/${PARENT}-${from}-${to}.json`, { parent: PARENT, from, to, rows });
      return json({ calls: 1, from, to, files: rows.length, invoices: invs.length, lines, capped: rows.length >= 2000, url: url2 });
    }
    return json({ error: "mode" }, 400);
  } catch (e) {
    return json({ calls: 1, error: "threw", detail: String(e).slice(0, 300) }, 500);
  }
});
