// rashal-crane-dates: המשלוח ללקוח האחרון של כל מנוף, מלוג התנועות של כרטיס המכשיר בפריוריטי
// (עידן 25/11/2026: "התאריך שממנו סופרים 3 שנים, משלוחים ללקוח האחרון, זה במסך הבן").
// SERNUMBERS → SERNTRANSENV_SUBFORM, שורות DOCDES = "משלוחים ללקוח" / "החזרה מלקוח".
// 🔴 SHIPDATE שעל הכרטיס ריק אצל רבים, לכן הלוג. 🔴 פריוריטי מחזיר עד 2,000 שורות לבקשה: עימוד.
// קריאה בלבד מפריוריטי. כותב ל-cranes דרך crane_apply_ship_dates. קרון לילי rashal-crane-dates.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { requireSecret } from "../_shared/require-secret.ts";
import { allShips, lastMoves, type MoveRow } from "./moves.ts";

const P = "https://p.priority-connect.online/odata/Priority/tabb4ce6.ini/shaal";
const PAGE = 400;
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const auth = () => "Basic " + btoa(`${Deno.env.get("PRIORITY_USER")}:${Deno.env.get("PRIORITY_PASSWORD")}`);

async function getJson(path: string) {
  let last = "";
  for (const wait of [0, 2000, 5000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      const r = await fetch(P + path, { headers: { Authorization: auth(), Accept: "application/json", "User-Agent": "OgenSync/1.0" } });
      const body = await r.text();
      if (r.ok) return JSON.parse(body) as { value: MoveRow[] };
      last = `HTTP ${r.status}: ${body.slice(0, 200)}`;
    } catch (e) { last = String(e).slice(0, 200); }
  }
  throw new Error(last);
}

// ⭐ 29/11/2026 (שלומי): mode=calls. אותו לוג תנועות, לכל מכשיר בקריאת שירות פתוחה בלי ת. התקנה,
// כדי ש"תאריך רכישת המכשיר" בטופס התיקון יתמלא. קריאה בלבד; כותב לטבלה device_ship_moves
// (לא ל-service_calls, כדי לא לדחוף realtime על כל קריאה בכל ריצה). `serials` בגוף = בדיקה ממוקדת.
async function calls(t0: number, only?: string[]) {
  let list: string[];
  if (only?.length) list = only.slice(0, 30);
  else {
    const { data, error } = await sb.rpc("call_ship_date_candidates", { p_limit: 200 });
    if (error) return Response.json({ error: error.message }, { status: 500 });
    list = ((data ?? []) as { serial: string }[]).map((r) => r.serial);
  }
  const serials = list.filter((s) => /^[A-Za-z0-9._/ -]{1,40}$/.test(s));
  const expand = encodeURIComponent("SERNTRANSENV_SUBFORM($select=CURDATE,DOCDES,LOGDOCNO)");
  let rows: MoveRow[] = [];
  for (let i = 0; i < serials.length; i += 15) {
    const f = serials.slice(i, i + 15).map((s) => `SERNUM eq '${s.replace(/'/g, "''")}'`).join(" or ");
    const j = await getJson(`/SERNUMBERS?$filter=${encodeURIComponent(f)}&$select=SERNUM&$expand=${expand}`);
    rows = rows.concat(j.value ?? []);
  }
  const found = new Set(rows.map((r) => (r.SERNUM ?? "").trim()));
  // מספר שלא נמצא בפריוריטי נרשם עם רשימה ריקה, כדי שלא יימשך שוב כל שעה.
  const payload = [...allShips(rows),
    ...serials.filter((s) => !found.has(s)).map((s) => ({ sn: s, ships: [] as string[] }))];
  const { data: n, error: aErr } = await sb.rpc("device_ship_apply", { p: payload });
  if (aErr) return Response.json({ error: aErr.message, pulled: rows.length }, { status: 500 });
  return Response.json({ ok: true, mode: "calls", serials: serials.length, found: found.size, saved: n,
    sample: only?.length ? payload : undefined, ms: Date.now() - t0 });
}

Deno.serve(async (req: Request) => {
  const denied = requireSecret(req);
  if (denied) return denied;
  const t0 = Date.now();
  const body = await req.json().catch(() => ({})) as { mode?: string; serials?: unknown };
  if (body?.mode === "calls") {
    return await calls(t0, Array.isArray(body.serials) ? body.serials.map(String) : undefined);
  }
  const { data: models, error: mErr } = await sb.from("cranes").select("model").limit(5000);
  if (mErr) return Response.json({ error: mErr.message }, { status: 500 });
  const parts = [...new Set((models ?? []).map((m) => String(m.model)).filter((m) => /^G\d{3}E?$/.test(m)))];
  if (!parts.length) return Response.json({ error: "no crane models" }, { status: 500 });
  const filter = encodeURIComponent(parts.map((p) => `PARTNAME eq '${p}'`).join(" or "));
  const expand = encodeURIComponent("SERNTRANSENV_SUBFORM($select=CURDATE,DOCDES,LOGDOCNO)");
  let rows: MoveRow[] = [];
  for (let skip = 0; skip < 20000; skip += PAGE) {
    const j = await getJson(`/SERNUMBERS?$filter=${filter}&$select=SERNUM&$expand=${expand}&$orderby=SERNUM&$top=${PAGE}&$skip=${skip}`);
    rows = rows.concat(j.value ?? []);
    if ((j.value ?? []).length < PAGE) break;
  }
  const payload = lastMoves(rows);
  let updated = 0;
  for (let i = 0; i < payload.length; i += 500) {
    const { data, error } = await sb.rpc("crane_apply_ship_dates", { p: payload.slice(i, i + 500) });
    if (error) return Response.json({ error: error.message, pulled: rows.length }, { status: 500 });
    updated += Number(data ?? 0);
  }
  return Response.json({ ok: true, models: parts, pulled: rows.length, updated, ms: Date.now() - t0 });
});
