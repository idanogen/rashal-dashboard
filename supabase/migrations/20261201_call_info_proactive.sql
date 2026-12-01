-- 01/12/2026 (עידן): "קריאה שנפתחה מלחיצת הכפתור במסך המנופים היא קריאת שירות יזומה,
-- ואני רוצה שזה יהיה רשום בכרטיס הקריאה גם אצל הסדרן וגם אצל הנהג בשטח".
-- עד היום התג הופיע רק ברשימת הקריאות שלא שובצו (useProactiveCallIds בדשבורד).
-- הכלל: קריאה שבקשה מ-crane_call_requests *יצרה* (reused = מצאה קריאה פתוחה קיימת,
-- אולי תקלה אמיתית, ולכן לא נחשבת). זהה לתנאי במנוע בקשת התמונה ובמנוע התזכורות.
create or replace function public.call_is_proactive(p_docno text)
returns boolean
language sql stable
set search_path = public
as $$
  select p_docno is not null and exists (
    select 1 from public.crane_call_requests r
     where r.docno = p_docno and r.reused is not true
  );
$$;

revoke all on function public.call_is_proactive(text) from public, anon;
grant execute on function public.call_is_proactive(text) to authenticated, service_role;

-- כרטיס הקריאה (call_info_payload) נערך במקומו ב-20261019_service_call_docs.sql
-- ומחזיר עכשיו call.proactive מהפונקציה הזו. כלל הבית: פונקציה מוגדרת בקובץ אחד.
