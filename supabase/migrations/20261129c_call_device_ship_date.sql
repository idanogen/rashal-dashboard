-- ════════════════════════════════════════════════════════════════════════
-- טופס התיקון: "תאריך רכישת המכשיר" ו"תאריך פניית הזכאי לתיקון" (29/11/2026)
--
-- שלומי (29/11, SC2604225): "חסרים נתונים בכרטיס התיקון (תאריך רכישת המכשיר
-- וכיוב')". תאריך הרכישה התמלא רק מ"ת. התקנה" של הקריאה, שקיים ב-84 מ-250
-- טפסים. המשרד ממלא ביד את המשלוח ללקוח של המכשיר (11/08/25 אצל מדמוני),
-- ואותו מקור כבר משמש למנופים: לוג התנועות של כרטיס המכשיר בפריוריטי
-- (SERNUMBERS → SERNTRANSENV_SUBFORM, "משלוחים ללקוח"), קריאה בלבד.
-- הפנייה = פתיחת הקריאה (`service_calls.created_at`, שהוא STARTDATE של
-- פריוריטי, נבדק על 4 קריאות 29/11).
-- ════════════════════════════════════════════════════════════════════════

-- 🔴 גרסה ראשונה (אותו יום) כתבה ל-service_calls.device_ship_date, ושני דברים יצאו לא נכונים:
-- כל ריצה עדכנה מאות קריאות (updated_at, realtime לכל מסך פתוח), ו-24 קריאות קיבלו משלוח
-- שאחרי פתיחת הקריאה (המכשיר חזר ללקוח אחרי תיקון), שאינו תאריך רכישה. לכן טבלה נפרדת
-- לכל מספר סידורי עם כל תאריכי המשלוח, והטופס לוקח את האחרון שלפני פתיחת הקריאה.
drop function if exists public.call_apply_ship_dates(jsonb);
alter table public.service_calls drop column if exists device_ship_date;
alter table public.service_calls drop column if exists device_ship_synced_at;

create table if not exists public.device_ship_moves (
  serial    text primary key,
  ships     date[] not null default '{}',
  synced_at timestamptz not null default now()
);
comment on table public.device_ship_moves is
  'תאריכי "משלוחים ללקוח" לכל מספר סידורי, מלוג התנועות בפריוריטי (rashal-crane-dates mode=calls).';
alter table public.device_ship_moves enable row level security;
revoke all on public.device_ship_moves from public, anon, authenticated;

-- p: [{"sn":"…","ships":["YYYY-MM-DD",…]}, …]
-- 🔴 אותו מספר סידורי חוזר בפריוריטי על כמה פריטים (203 שורות ל-200 מספרים): מאחדים לפני upsert.
create or replace function public.device_ship_apply(p jsonb)
returns integer language sql security definer set search_path = public as $$
  with src as (
    select e->>'sn' sn, d::date d
      from jsonb_array_elements(p) e
      left join lateral jsonb_array_elements_text(coalesce(e->'ships', '[]'::jsonb)) d on true
     where nullif(e->>'sn', '') is not null
  ), agg as (
    select sn, coalesce(array_agg(distinct d order by d) filter (where d is not null), '{}') ships
      from src group by sn
  ), x as (
    insert into public.device_ship_moves (serial, ships, synced_at)
    select sn, ships, now() from agg
    on conflict (serial) do update set ships = excluded.ships, synced_at = now()
    returning 1
  )
  select count(*)::int from x;
$$;
revoke all on function public.device_ship_apply(jsonb) from public, anon, authenticated;

-- מה למשוך: מכשירים בקריאות פתוחות בלי ת. התקנה, שלא נמשכו או שנמשכו לפני שבוע.
create or replace function public.call_ship_date_candidates(p_limit integer default 200)
returns table (serial text) language sql stable security definer set search_path = public as $$
  select distinct btrim(c.device_serial)
    from public.service_calls c
    left join public.device_ship_moves m on m.serial = btrim(c.device_serial)
   where nullif(btrim(c.device_serial), '') is not null
     and c.install_date is null
     and c.archived_at is null
     and c.created_at > now() - interval '120 days'
     and (m.serial is null or m.synced_at < now() - interval '7 days')
   limit greatest(1, least(coalesce(p_limit, 200), 500));
$$;
revoke all on function public.call_ship_date_candidates(integer) from public, anon, authenticated;

-- כל שעה ברבע בשעות העבודה: קריאה שנפתחה בבוקר מקבלת תאריך לפני הביקור.
-- הפקודה נגזרת מקרון המנופים (אותה כתובת וכותרות), רק עם mode=calls.
select cron.unschedule(jobid) from cron.job where jobname = 'rashal-call-ship-dates';
select cron.schedule('rashal-call-ship-dates', '15 4-18 * * 0-5',
  replace(command, '{"trigger":"cron"}', '{"trigger":"cron","mode":"calls"}'))
  from cron.job where jobname = 'rashal-crane-dates';

-- ─── ההקשר של הטופס ──────────────────────────────────────────────────────
-- `stop_form_context` נערכה במקומה, ב-20261016_signed_forms.sql (פונקציה בקובץ אחד):
-- install_date נופל למשלוח האחרון שלפני פתיחת הקריאה, ו-call_opened חדש.
