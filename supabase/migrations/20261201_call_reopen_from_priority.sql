-- ─── קריאה שנפתחה מחדש בפריוריטי חוזרת לרשימת הסדרן (עידן, 01/12/2026) ─────
--
-- המקרה: SC2603063 (כהן אורלי). הביקור הסתיים ב-02/09, הקריאה נסגרה, ואצלנו
-- `service_call_status` = בוצע. ב-01/12 המשרד החזיר אותה בפריוריטי ל"לביצוע",
-- אבל רשימת הקריאות הפתוחות של הסדרן נשענת על הסטטוס הפנימי שלנו
-- ('קריאה חדשה', src/hooks/useZonedServiceCalls.ts) ולא על `priority_status`.
-- שום דבר לא איפס את הסטטוס הפנימי, ולכן הקריאה נשארה מוסתרת. ב-01/12 נמצאו
-- תשע כאלה, והן אופסו ידנית (עידן: "תתחיל בזו ותקן את כולם").
--
-- הכלל: כשהסטטוס בפריוריטי *משתנה* ל"לביצוע" או ל"להמשך טיפול", הקריאה אצלנו
-- "בוצע", היא לא בארכיון, ואין לה ביקור פתוח בלוח, הסטטוס הפנימי חוזר ל"קריאה חדשה".
--
-- ⭐ מבוסס אירוע בלבד (`is distinct from old.priority_status`), לא סריקה. קריאה
-- שהטכנאי סגר זה עתה והכתיבה שלנו לפריוריטי עוד לא יצאה נשארת "לביצוע" בלי שינוי,
-- ולכן לא תיפתח מחדש בטעות.
-- ⭐ בלוק נפרד אחרי ה-if/elsif הקיים ולא elsif שלישי: קריאה שהכלל העביר לארכיון
-- ונפתחה מחדש עוברת קודם את החזרה מהארכיון, ואז גם את האיפוס.
-- 🔴 אין כאן כתיבה לפריוריטי. הכתיבות לפריוריטי יוצאות מטריגרים על `calendar_stops`
-- בלבד, ושום קרון לא קורא את `service_call_status`.
--
-- שאר הפונקציה זהה לגרסה החיה של 20261118_calls_archive_rule.sql, וההגדרה עברה
-- לכאן כולה (פונקציה מוגדרת בקובץ מיגרציה אחד, test/migrations.test.mjs). הטריגר
-- הועתק כמו שהוא כדי שהרצה מאפס תעבוד; במסד החי הוא לא נוצר מחדש.

create or replace function public.service_call_archive_by_status()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- סטטוס שאינו עבודה פתוחה ואינו סגירה (שובצה, טופל טכנאי, השלמת פרטים...) → ארכיון.
  if new.priority_status is not null
     and new.priority_status not in ('לביצוע', 'להמשך טיפול', 'בוצעה', 'סופית', 'מבוטלת', 'טיוטא')
     and (tg_op = 'INSERT' or new.priority_status is distinct from old.priority_status)
     and new.archived_at is null then
    new.archived_at := now();
    new.archived_reason := 'rule:' || new.priority_status;
  -- המשרד פתח מחדש בפריוריטי → חוזרת לרשימה. רק מה שהכלל או הניקוי העבירו;
  -- ארכיון ישן מאוגוסט (webhook-legacy, backfill) לא נפתח מכאן.
  elsif tg_op = 'UPDATE'
     and new.priority_status in ('לביצוע', 'להמשך טיפול')
     and new.priority_status is distinct from old.priority_status
     and (new.archived_reason like 'rule:%' or new.archived_reason like 'cleanup-20261118%') then
    new.archived_at := null;
    new.archived_reason := null;
  end if;

  -- נפתחה מחדש בפריוריטי אחרי שאצלנו נסגרה → הסטטוס הפנימי חוזר לפתוח (01/12/2026).
  if tg_op = 'UPDATE' then
    if new.priority_status in ('לביצוע', 'להמשך טיפול')
       and new.priority_status is distinct from old.priority_status
       and new.service_call_status::text = 'בוצע'
       and new.archived_at is null then
      if not exists (
        select 1 from public.calendar_stops cs
         where cs.service_call_id = new.id
           and cs.status not in ('completed', 'not_completed')) then
        new.service_call_status := 'קריאה חדשה'::public.service_call_status;
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_service_call_archive_by_status on public.service_calls;
create trigger trg_service_call_archive_by_status
  before insert or update of priority_status on public.service_calls
  for each row execute function public.service_call_archive_by_status();
