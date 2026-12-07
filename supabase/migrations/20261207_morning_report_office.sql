-- דוח הבוקר נפתח לכל צוות המשרד (עידן, 07/12/2026): רק המסך, הוואטסאפ של
-- 07:00 נשאר לשלושת המנהלים (`morning_report_settings.recipients`, לא נגענו).
--
-- 🔴 המשרד (dispatcher, viewer) כבר קורא את כל `calendar_stops` במדיניות
-- הקיימות, ולכן אין כאן שום הרחבה. מה שכן חסר: הפונקציה היתה פתוחה לכל
-- `authenticated`, וכ-`security invoker` נהג שקורא לה ישירות היה מקבל את
-- הדוח המורכב של החברה מתוך מדיניות ההיסטוריה (`drivers_select_company_history`,
-- הכרעה מכוונת מ-19/11 שלא נוגעים בה). מעכשיו: `is_office_staff()` בלבד,
-- אותה קבוצה בדיוק כמו `STAFF` ב-`src/lib/screen-access.ts`.
-- ⭐ השולח של 07:00 (`rashal-morning-report`) קורא עם service role, ו-
-- `is_office_staff()` מחזירה לו true. הקרון קורא לפונקציית הקצה ב-HTTP, לא ל-SQL.
--
-- הגוף זהה מילה במילה ל-20260909_morning_report.sql, רק עטוף ב-plpgsql עם השער.

create or replace function public.morning_report(p_date date default null)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
begin
  if (select public.is_office_staff()) is not true then
    raise exception 'morning_report: office staff only' using errcode = '42501';
  end if;
  return (
    with d as (
      select coalesce(p_date, public.morning_report_default_date()) as day
    ),
    day_stops as (
      select cs.*
        from public.calendar_stops cs, d
       where cs.delivery_date = d.day and cs.status <> 'cancelled'
    ),
    by_driver as (
      select coalesce(nullif(s.driver, ''), 'לא משובץ') as name,
             max(a.kind) as kind,
             count(*) as planned,
             count(*) filter (where s.status = 'completed') as delivered,
             count(*) filter (where s.status = 'not_completed' and s.resolution_kind is distinct from 'follow_up') as not_delivered,
             count(*) filter (where s.status = 'not_completed' and s.resolution_kind = 'follow_up') as follow_up,
             count(*) filter (where s.status in ('planned', 'in_progress')) as open_count
        from day_stops s
        left join public.assignees a on a.name = s.driver
       group by 1
    ),
    not_done as (
      select s.id, s.customer_name, s.city, s.driver, s.source_type,
             s.resolution_kind, s.resolution_reason, s.resolution_note, s.sequence
        from day_stops s
       where s.status = 'not_completed' and s.resolution_kind is distinct from 'follow_up'
    ),
    follow_list as (
      select s.id, s.customer_name, s.city, s.driver, s.source_type,
             s.resolution_kind, s.resolution_reason, s.resolution_note, s.sequence
        from day_stops s
       where s.status = 'not_completed' and s.resolution_kind = 'follow_up'
    ),
    open_list as (
      select s.id, s.customer_name, s.city, s.driver, s.source_type, s.status,
             (s.arrived_at is not null) as arrived, s.sequence
        from day_stops s
       where s.status in ('planned', 'in_progress')
    ),
    trend_days as (
      select g::date as day
        from d, generate_series(d.day - 27, d.day, interval '1 day') g
       where extract(dow from g) between 0 and 5
       order by g desc
       limit 14
    ),
    trend as (
      select t.day,
             count(cs.id) filter (where cs.status <> 'cancelled') as planned,
             count(cs.id) filter (where cs.status = 'completed') as delivered,
             count(cs.id) filter (where cs.status = 'not_completed' and cs.resolution_kind is distinct from 'follow_up') as not_delivered,
             count(cs.id) filter (where cs.status = 'not_completed' and cs.resolution_kind = 'follow_up') as follow_up,
             count(cs.id) filter (where cs.status in ('planned', 'in_progress')) as open_count
        from trend_days t
        left join public.calendar_stops cs on cs.delivery_date = t.day
       group by t.day
    ),
    months as (
      select date_trunc('month', cs.delivery_date)::date as month,
             count(distinct cs.delivery_date) as workdays,
             count(*) filter (where cs.status <> 'cancelled') as planned,
             count(*) filter (where cs.status = 'completed') as delivered,
             count(*) filter (where cs.status = 'not_completed' and cs.resolution_kind is distinct from 'follow_up') as not_delivered,
             count(*) filter (where cs.status = 'not_completed' and cs.resolution_kind = 'follow_up') as follow_up,
             count(*) filter (where cs.status in ('planned', 'in_progress')) as open_count
        from public.calendar_stops cs, d
       where cs.delivery_date >= (date_trunc('month', d.day) - interval '2 months')::date
         and cs.delivery_date <= d.day
       group by 1
    )
    select jsonb_build_object(
      'date', (select day from d),
      'dow', (select extract(dow from day)::int from d),
      'totals', (select jsonb_build_object(
          'planned', coalesce(sum(planned), 0),
          'delivered', coalesce(sum(delivered), 0),
          'not_delivered', coalesce(sum(not_delivered), 0),
          'follow_up', coalesce(sum(follow_up), 0),
          'open', coalesce(sum(open_count), 0),
          'drivers', count(*) filter (where name <> 'לא משובץ'))
        from by_driver),
      'by_driver', (select coalesce(jsonb_agg(jsonb_build_object(
          'name', name, 'kind', kind, 'planned', planned, 'delivered', delivered,
          'not_delivered', not_delivered, 'follow_up', follow_up, 'open', open_count)
          order by planned desc, name), '[]'::jsonb) from by_driver),
      'not_delivered', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', id, 'customer', customer_name, 'city', city, 'driver', driver, 'source', source_type,
          'kind', resolution_kind, 'reason', resolution_reason, 'note', resolution_note)
          order by driver, sequence), '[]'::jsonb) from not_done),
      'follow_up', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', id, 'customer', customer_name, 'city', city, 'driver', driver, 'source', source_type,
          'kind', resolution_kind, 'reason', resolution_reason, 'note', resolution_note)
          order by driver, sequence), '[]'::jsonb) from follow_list),
      'open', (select coalesce(jsonb_agg(jsonb_build_object(
          'id', id, 'customer', customer_name, 'city', city, 'driver', driver, 'source', source_type,
          'status', status, 'arrived', arrived)
          order by driver, sequence), '[]'::jsonb) from open_list),
      'trend', (select coalesce(jsonb_agg(jsonb_build_object(
          'date', day, 'planned', planned, 'delivered', delivered,
          'not_delivered', not_delivered, 'follow_up', follow_up, 'open', open_count)
          order by day), '[]'::jsonb) from trend),
      'months', (select coalesce(jsonb_agg(jsonb_build_object(
          'month', month, 'workdays', workdays, 'planned', planned, 'delivered', delivered,
          'not_delivered', not_delivered, 'follow_up', follow_up, 'open', open_count)
          order by month desc), '[]'::jsonb) from months)
    )
  );
end;
$$;

revoke all on function public.morning_report(date) from public, anon;
grant execute on function public.morning_report(date) to authenticated, service_role;
