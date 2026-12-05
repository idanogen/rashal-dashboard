// rashal-media-thumbs: מוקטנת שמורה לכל תמונה בדליים timeline-files ו-wa-media.
// (עידן 05/12/2026: להפסיק לתלות את "תמונות עבר של לקוח" בהקטנה של סופבייס, render/image,
// שהמכסה שלה בארגון 100 תמונות במחזור ותקרת ההוצאה דלוקה.)
// המוקטנת נשמרת באותו דלי בנתיב `_thumbs/<המקור>.jpg`, ונרשמת ב-media_thumbs.
// customer_media_history מחזירה אותה בשדה thumb, והמסכים לא קוראים יותר ל-render/image.
// קרון rashal-media-thumbs כל 2 דקות: חדשות קודם, ומילוי לאחור של הישנות באותה ריצה.
// 🔴 תפיסה לפני עיבוד (media_thumb_claim מעלה attempts): תמונה שמפילה את הריצה (זיכרון/CPU)
// נעצרת אחרי 3 ניסיונות ולא חוזרת לנצח; מה שלא הגיע לתורו בתקציב הזמן משוחרר (media_thumb_release). 🔴 jpeg:size מפענח JPEG בהקטנה (8MB: 750ms → 120ms).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  ImageMagick, initializeImageMagick, MagickFormat, MagickGeometry, MagickReadSettings, Gravity,
} from "npm:@imagemagick/magick-wasm@0.0.35";
import { requireSecret } from "../_shared/require-secret.ts";

const SIDE = 240;
const QUALITY = 60;
const MAX_PER_RUN = 15;
const BUDGET_MS = 40_000;
const BUCKETS = new Set(["timeline-files", "wa-media"]);

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

let ready: Promise<void> | null = null;
function magick() {
  ready ??= (async () => {
    const url = new URL("magick.wasm", import.meta.resolve("npm:@imagemagick/magick-wasm@0.0.35"));
    await initializeImageMagick(await Deno.readFile(url));
  })();
  return ready;
}

export const thumbPathOf = (path: string) => `_thumbs/${path}.jpg`;

function makeThumb(bytes: Uint8Array): Uint8Array {
  const st = new MagickReadSettings();
  st.setDefine(MagickFormat.Jpeg, "size", `${SIDE * 2}x${SIDE * 2}`);
  return ImageMagick.read(bytes, st, (img) => {
    img.autoOrient();
    const g = new MagickGeometry(SIDE, SIDE);
    g.fillArea = true;
    img.resize(g);
    img.crop(SIDE, SIDE, Gravity.Center);
    img.strip();
    img.quality = QUALITY;
    return img.write(MagickFormat.Jpeg, (d) => d.slice());
  });
}

type Item = { bucket: string; path: string };

async function one(it: Item): Promise<{ ok: boolean; bytes?: number; error?: string }> {
  const { data: blob, error: dErr } = await sb.storage.from(it.bucket).download(it.path);
  if (dErr || !blob) return { ok: false, error: `download: ${dErr?.message ?? "empty"}` };
  let out: Uint8Array;
  try {
    out = makeThumb(new Uint8Array(await blob.arrayBuffer()));
  } catch (e) {
    return { ok: false, error: `decode: ${String(e).slice(0, 200)}` };
  }
  const thumb = thumbPathOf(it.path);
  const { error: uErr } = await sb.storage.from(it.bucket).upload(thumb, out, {
    contentType: "image/jpeg", upsert: true, cacheControl: "31536000",
  });
  if (uErr) return { ok: false, error: `upload: ${uErr.message}` };
  return { ok: true, bytes: out.length };
}

Deno.serve(async (req: Request) => {
  const denied = requireSecret(req);
  if (denied) return denied;
  const t0 = Date.now();
  const body = await req.json().catch(() => ({})) as { limit?: number; items?: Item[] };
  const limit = Math.min(Math.max(Number(body.limit) || MAX_PER_RUN, 1), 40);

  // בדיקה ממוקדת: items = [{bucket, path}] (עד 5), בלי תפיסה ובלי כתיבה ל-media_thumbs.
  if (Array.isArray(body.items)) {
    await magick();
    const res = [];
    for (const it of body.items.slice(0, 5)) {
      if (!BUCKETS.has(it?.bucket) || typeof it?.path !== "string") continue;
      res.push({ ...it, ...(await one(it)) });
    }
    return Response.json({ ok: true, mode: "items", res, ms: Date.now() - t0 });
  }

  const { data: claimed, error: cErr } = await sb.rpc("media_thumb_claim", { p_limit: limit });
  if (cErr) return Response.json({ error: cErr.message }, { status: 500 });
  const list = (claimed ?? []) as Item[];
  if (!list.length) return Response.json({ ok: true, made: 0, ms: Date.now() - t0 });
  await magick();

  let made = 0, failed = 0, bytes = 0;
  const errors: string[] = [];
  let i = 0;
  for (; i < list.length; i++) {
    if (Date.now() - t0 > BUDGET_MS) break;
    const it = list[i];
    const r = await one(it);
    const { error: sErr } = await sb.rpc("media_thumb_done", {
      p_bucket: it.bucket, p_path: it.path,
      p_thumb: r.ok ? thumbPathOf(it.path) : null, p_error: r.ok ? null : r.error,
    });
    if (sErr) errors.push(`done: ${sErr.message}`);
    if (r.ok) { made++; bytes += r.bytes ?? 0; } else { failed++; errors.push(`${it.bucket}/${it.path}: ${r.error}`); }
  }
  // מה שלא הגיע לתורו משוחרר בלי לשרוף ניסיון.
  let released = 0;
  if (i < list.length) {
    const { data: n, error: rErr } = await sb.rpc("media_thumb_release", { p_items: list.slice(i) });
    if (rErr) errors.push(`release: ${rErr.message}`); else released = Number(n) || 0;
  }
  return Response.json({
    ok: true, claimed: list.length, released, made, failed,
    avg_bytes: made ? Math.round(bytes / made) : 0, errors: errors.slice(0, 5), ms: Date.now() - t0,
  });
});
