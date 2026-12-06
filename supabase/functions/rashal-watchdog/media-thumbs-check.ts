// מוקטנות של תמונות העבר (06/12/2026, #1603). המסכים כבר לא קוראים ל-render/image של סופבייס,
// ולכן תמונה בלי מוקטנת שמורה מוצגת כמקור (חצי מגה לאריח בטאבלט). זה לא נשבר בקול: המסך עובד,
// רק כבד. שני מצבים: stale = תמונה מעל 30 דקות שלא קיבלה מוקטנת (קרון rashal-media-thumbs או
// הפונקציה לא רצים), parked = תמונה שנעצרה אחרי 3 ניסיונות (קובץ שלא נפתח). המספרים מ-media_thumb_health.
// קובץ בלי ייבוא, כדי שייבדק ב-node (`test/watchdog-media-thumbs.test.mjs`).

export const THUMBS_JOB = "media-thumbs";

export interface ThumbHealth {
  stale: number;
  oldest_stale_at: string | null;
  parked: number;
  parked_sample: { bucket: string; path: string; error: string | null }[];
  last_made_at: string | null;
}

/** סף רעש: תמונה חונה אחת או שתיים (קובץ פגום מוואטסאפ) לא מצדיקה מייל כל 6 שעות. */
const PARKED_MIN = 3;

export function thumbsProblem(h: ThumbHealth): boolean {
  return h.stale > 0 || h.parked >= PARKED_MIN;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const hhmm = (iso: string) =>
  new Date(iso).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

export function thumbsHtml(h: ThumbHealth): string {
  const parts: string[] = [`<b style="font-size:16px">תמונות בלי מוקטנת שמורה</b><br><br>`];
  if (h.stale > 0) {
    parts.push(`<b>${h.stale}</b> תמונות מעל חצי שעה בלי מוקטנת` +
      (h.oldest_stale_at ? ` (הישנה מ-<bdi>${hhmm(h.oldest_stale_at)}</bdi>)` : "") +
      `. כנראה הקרון <bdi>rashal-media-thumbs</bdi> או הפונקציה לא רצים.` +
      (h.last_made_at ? ` מוקטנת אחרונה נוצרה ב-<bdi>${hhmm(h.last_made_at)}</bdi>.` : "") + `<br><br>`);
  }
  if (h.parked >= PARKED_MIN) {
    const lines = h.parked_sample.map((p) =>
      `<li><bdi>${esc(p.bucket)}/${esc(p.path)}</bdi>` +
      (p.error ? `<br><span dir="ltr" style="color:#555">${esc(p.error)}</span>` : "") + `</li>`).join("");
    parts.push(`<b>${h.parked}</b> תמונות נעצרו אחרי 3 ניסיונות:<ul style="margin:4px 0;padding-inline-start:18px">${lines}</ul><br>`);
  }
  parts.push(`במסך הנהגים ובדשבורד התמונות האלה מוצגות כמקור, כבד אבל עובד. ` +
    `בדיקה: <bdi>select public.media_thumb_health()</bdi> ויומני הפונקציה <bdi>rashal-media-thumbs</bdi>.`);
  return parts.join("");
}

interface Deps {
  sb: {
    rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
    from(table: string): { upsert(row: Record<string, unknown>): PromiseLike<unknown> };
  };
  sendEmail: (subject: string, html: string) => Promise<boolean>;
  wrap: (inner: string, color: string) => string;
  realertHours: number;
}

export async function checkMediaThumbs(
  now: Date,
  prev: Record<string, unknown> | undefined,
  { sb, sendEmail, wrap, realertHours }: Deps,
): Promise<string> {
  const { data, error } = await sb.rpc("media_thumb_health", { p_stale_min: 30 });
  if (error) return `query failed: ${error.message}`;
  const h = data as ThumbHealth;
  if (!thumbsProblem(h)) return "ok";

  const lastAlert = prev?.last_alerted_at ? new Date(prev.last_alerted_at as string).getTime() : 0;
  const detail = `stale ${h.stale}, parked ${h.parked}`;
  if (now.getTime() - lastAlert < realertHours * 3600_000) return `${detail} (throttled)`;
  const ok = await sendEmail(`רשעל: ${h.stale + h.parked} תמונות בלי מוקטנת שמורה`, wrap(thumbsHtml(h), "#c0392b"));
  if (ok) {
    await sb.from("sync_alerts").upsert({ job: THUMBS_JOB, state: "alerting", last_alerted_at: now.toISOString(), detail });
  }
  return ok ? `ALERT sent (${detail})` : "email failed";
}
