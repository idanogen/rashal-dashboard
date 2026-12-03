import type { SupabaseClient } from "npm:@supabase/supabase-js@2";

/**
 * 🔴 טיוטות חשבונית מרכזת שנעלמו מפריוריטי (שלומי 03/12/2026: "דשבורד 35, פריוריטי 6").
 * טיוטא נושאת מספר זמני (T59410). בהפקה פריוריטי מוחק את ה-T ופותח רשומה חדשה במספר סופי (SI…),
 * ולכן המשיכה לפי תאריך לעולם לא רואה שה-T נעלם, והוא נשאר אצלנו "ממתין להפקה" לנצח.
 * נמדד: 145 אצלנו מול 74 בפריוריטי, ₪2.0M בכרטיס מול ₪49K אמיתיים.
 * כאן: כל הטיוטות החיות מפריוריטי, ומה שלא חזר מאורכב (לא נמחק).
 * רק שורות שנוצרו לפני הקריאה, כדי שטיוטא שנפתחה באמצע הריצה לא תאורכב בטעות.
 * קריאה בלבד מפריוריטי.
 */
export async function syncDrafts(
  sb: SupabaseClient,
  priorityBase: string,
  headers: Record<string, string>,
): Promise<Record<string, unknown>> {
  const startedAt = new Date().toISOString();
  const CAP = 2000;
  const res = await fetch(
    `${priorityBase}/CINVOICES?$select=IVNUM&$filter=${encodeURIComponent("STATDES eq 'טיוטא'")}&$top=${CAP}`,
    { headers },
  );
  if (!res.ok) return { error: `HTTP ${res.status}`, detail: (await res.text()).slice(0, 200) };
  const value = (await res.json())?.value;
  if (!Array.isArray(value)) return { error: "no value array" };
  if (value.length >= CAP) return { error: `cap ${CAP} reached, not archiving` };
  const live = new Set(value.map((r: Record<string, unknown>) => String(r.IVNUM ?? "")));

  const { data, error } = await sb.from("consolidated_invoices")
    .select("id, priority_iv_id")
    .eq("status", "טיוטא").is("archived_at", null).lt("created_at", startedAt)
    .range(0, 4999);
  if (error) return { error: error.message };
  const ours = data ?? [];
  // פריוריטי בלי אף טיוטא מול הרבה אצלנו = כנראה תקלה בסינון ולא מצב אמיתי. לא מארכבים, מדווחים.
  if (live.size === 0 && ours.length > 20) return { error: "priority returned 0 drafts, not archiving", ours: ours.length };
  const gone = ours.filter((r) => !live.has(String(r.priority_iv_id)));

  let archived = 0;
  for (let i = 0; i < gone.length; i += 200) {
    const ids = gone.slice(i, i + 200).map((r) => r.id);
    const { error: upErr, count } = await sb.from("consolidated_invoices")
      .update(
        { archived_at: new Date().toISOString(), archived_reason: "draft-gone-in-priority (הופקה או נמחקה)" },
        { count: "exact" },
      )
      .in("id", ids).eq("status", "טיוטא").is("archived_at", null);
    if (upErr) return { error: upErr.message, archived };
    archived += count ?? 0;
  }
  return { in_priority: live.size, ours: ours.length, archived };
}
