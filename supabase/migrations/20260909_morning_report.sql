-- דוח בוקר טוב למנהלים (החלטות עידן, 09/09/2026): מסך "דוח בוקר" בתפריט
-- ההנהלה עם כרטיס בדשבורד, הודעת וואטסאפ בשבע בבוקר בימי עבודה עם
-- קישור למסך, ו"סופק" = רק עצירות שנסגרו "בוצע". הנמענים עמי, רונן ושלומי.
-- המוקאפ: meetings/rashal/2026-09-09-דוח-בוקר-טוב-מנהלים-מוקאפ.html
--
-- ⭐ הכל נגזר מהעצירות שכבר ביומן, בלי שום נתון חדש. הכלל שנקבע במסך
-- "ביצועי הצוות" חל גם כאן: עצירה שנשארה פתוחה אינה כישלון, היא לא
-- דווחה, ולכן היא עמודה משלה ומחוץ לאחוז האספקה.
--
-- 🔴 15/09/2026 (עידן): "טכנאי שמעביר להמשך טיפול לא צריך להיספר כקריאה
-- שלא בוצעה, הטכנאי בפועל כן היה אצל הלקוח". `not_delivered` סופר רק
-- `resolution_kind` שאינו `follow_up`, ו-`follow_up` הוא מונה ורשימה משלו.
-- אחוז האספקה נשאר סופק מתוך (סופק + לא סופק): המשך טיפול אינו כישלון
-- ואינו אספקה, ולכן הוא לצד האחוז ולא בתוכו.
--
-- 🔴 `security invoker`: ה-RLS של העצירות חל מעצמו (משרד רואה הכל,
-- נהג היה רואה רק את שלו, אבל המסך ממילא סגור לו ב-screen-access).

-- "אתמול" של הדוח: יום העבודה האחרון שהיו בו עצירות לפני היום. ביום ראשון
-- זה שישי (אם עבדו) או חמישי, ואחרי חג היום שלפני החג.
create or replace function public.morning_report_default_date()
returns date
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select max(delivery_date) from public.calendar_stops
      where delivery_date < public.israel_today() and status <> 'cancelled'),
    public.israel_today() - 1);
$$;

-- 🔴 07/12/2026: ההגדרה של `public.morning_report(date)` עברה ל-
-- `20261207_morning_report_office.sql` (שער `is_office_staff()`, משרד בלבד).
-- הגוף שם זהה למה שהיה כאן. הגדרה בקובץ אחד בלבד (test/migrations.test.mjs),
-- אחרת הרצה חוזרת של הקובץ הזה היתה פותחת את הדוח שוב לנהגים בשקט.

revoke all on function public.morning_report_default_date() from public, anon;
grant execute on function public.morning_report_default_date() to authenticated, service_role;

-- ── ההודעה של שבע בבוקר: הגדרות ──────────────────────────────────────
-- המתג במסד, כמו שאר המנועים (כיבוי = UPDATE אחד). הנמענים כאן, לא בקוד.
create table if not exists public.morning_report_settings (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  dry_run boolean not null default false,
  -- שעון ישראל. הקרון רץ בחלון רחב והפונקציה בודקת את השעה.
  send_hour integer not null default 7,
  template_id text,
  -- [{"name": "...", "phone_e164": "+972..."}]
  recipients jsonb not null default '[]'::jsonb,
  last_run_at timestamptz,
  last_sent_date date,
  last_result jsonb
);
insert into public.morning_report_settings (id) values (true) on conflict (id) do nothing;

alter table public.morning_report_settings enable row level security;
drop policy if exists morning_report_settings_read on public.morning_report_settings;
create policy morning_report_settings_read on public.morning_report_settings
  for select to authenticated using ((select public.is_admin_or_dispatcher()));

-- ── הקרון: כל 10 דקות בחלון 04:00-05:59 UTC בימים א-ו ────────────────
-- 04 UTC = 07:00 בקיץ, 05 UTC = 07:00 בחורף. הפונקציה שולחת רק כשהשעה
-- בישראל היא שעת השליחה ומעלה, ופעם אחת ליום (last_sent_date).
do $$
declare
  fn text := 'https://kukstfxtznymfkirdmty.supabase.co/functions/v1/rashal-morning-report';
  anon text := 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt1a3N0Znh0em55bWZraXJkbXR5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzYyNDQ2MjMsImV4cCI6MjA5MTgyMDYyM30.oF-pwjnAki4LiDE8nLa6SIjHHP_tLvsoZwEyxlu2f6E';
  cmd text;
begin
  cmd := format($c$select net.http_post(url:=%L, headers:=%L::jsonb, body:='{"trigger":"cron"}'::jsonb, timeout_milliseconds:=60000)$c$,
                fn, format('{"Content-Type":"application/json","Authorization":"Bearer %s"}', anon));
  perform cron.schedule('rashal-morning-report', '*/10 4-5 * * 0-5', cmd);
end $$;
