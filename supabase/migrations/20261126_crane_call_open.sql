-- פתיחת קריאת שירות בפריוריטי ממסך המנופים (עידן 26/11/2026).
-- לחיצה → crane_call_request (בודק הרשאה, מנוף שחזר, קריאה פתוחה) → שורה כאן → הפונקציה
-- rashal-call-open יוצרת את הקריאה בפריוריטי וכותבת חזרה את המספר. הקוד 123 ו"לטיפול" אילונה
-- הם הכרעת עידן. הסימון בדשבורד נבנה מ-crane_open_calls (הקריאות שנמשכות מפריוריטי לפי
-- מספר המכשיר), כך שגם קריאה שנפתחה ביד מסומנת.

create table if not exists public.crane_call_requests (
  id bigint generated always as identity primary key,
  crane_id uuid references public.cranes(id),
  device_number text not null,
  custname text not null,
  customer_name text,
  fault_code text not null default '123',
  fault_text text not null,
  technician text not null default 'אילונה',
  state text not null default 'pending' check (state in ('pending', 'sending', 'done', 'failed', 'unknown')),
  docno text,
  reused boolean not null default false,
  steps jsonb,
  error text,
  requested_by uuid default auth.uid(),
  requested_by_name text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
comment on table public.crane_call_requests is
  'בקשות לפתיחת קריאת שירות בפריוריטי ממסך המנופים. unknown = פריוריטי לא ענתה, לבדוק ידנית לפני ניסיון נוסף.';

-- לכל מכשיר לכל היותר בקשה אחת בדרך. unknown נועל עד שמישהו בודק.
create unique index if not exists crane_call_requests_one_active
  on public.crane_call_requests (device_number) where state in ('pending', 'sending', 'unknown');

alter table public.crane_call_requests enable row level security;
drop policy if exists crane_call_requests_office_read on public.crane_call_requests;
create policy crane_call_requests_office_read on public.crane_call_requests
  for select to authenticated using ((select public.is_office_staff()));

-- קריאות פתוחות לפי מספר מכשיר, האחרונה לכל מכשיר. מצבר ב-SQL (תקרת 1,000 שורות).
create or replace function public.crane_open_calls()
returns table (device_serial text, docno text, status text, opened_at timestamptz, opened_by text)
language sql stable security invoker set search_path = public as $$
  select distinct on (s.device_serial) s.device_serial, s.priority_call_id, s.priority_status, s.created_at, s.opened_by
    from public.service_calls s
   where s.device_serial is not null and s.device_serial <> ''
     and s.priority_status in ('לביצוע', 'שובצה', 'להמשך טיפול')
     and s.archived_at is null and s.duplicate_of is null
   order by s.device_serial, s.created_at desc;
$$;
grant execute on function public.crane_open_calls() to authenticated;

create or replace function public.crane_call_request(p_crane_id uuid, p_text text)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  c public.cranes;
  open_doc text;
  new_id bigint;
  who text;
begin
  if (select public.is_office_staff()) is not true then
    raise exception 'אין הרשאה לפתוח קריאה';
  end if;
  select * into c from public.cranes where id = p_crane_id;
  if not found then raise exception 'המנוף לא נמצא'; end if;
  if c.cancelled_at is not null then raise exception 'המנוף מבוטל'; end if;
  -- אותו כלל כמו craneReturned ב-src/lib/crane-call.ts
  if c.returned_at is not null and (c.ship_date is null or c.returned_at > c.ship_date) then
    raise exception 'המנוף הזה חזר מהלקוח ב-% ולא נשלח שוב', to_char(c.returned_at, 'DD/MM/YYYY');
  end if;
  if coalesce(trim(c.customer_id_number), '') = '' then raise exception 'למנוף אין מספר לקוח'; end if;
  if coalesce(trim(p_text), '') = '' then raise exception 'חסר תאור לקריאה'; end if;
  select s.priority_call_id into open_doc from public.service_calls s
   where s.device_serial = c.device_number and s.priority_status in ('לביצוע', 'שובצה', 'להמשך טיפול')
     and s.archived_at is null and s.duplicate_of is null
   order by s.created_at desc limit 1;
  if open_doc is not null then raise exception 'יש כבר קריאה פתוחה על המנוף: %', open_doc; end if;

  select coalesce(p.full_name, p.username) into who from public.profiles p where p.id = auth.uid();
  begin
    insert into public.crane_call_requests (crane_id, device_number, custname, customer_name, fault_text, requested_by_name)
    values (c.id, c.device_number, trim(c.customer_id_number), c.customer_name, trim(p_text), who)
    returning id into new_id;
  exception when unique_violation then
    raise exception 'כבר נשלחה בקשה למנוף הזה, ממתינים לפריוריטי';
  end;

  perform net.http_post(
    url := 'https://kukstfxtznymfkirdmty.supabase.co/functions/v1/rashal-call-open',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt1a3N0Znh0em55bWZraXJkbXR5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzYyNDQ2MjMsImV4cCI6MjA5MTgyMDYyM30.oF-pwjnAki4LiDE8nLa6SIjHHP_tLvsoZwEyxlu2f6E',
      'x-sync-secret', public.sync_secret()),
    body := '{"mode":"live"}'::jsonb, timeout_milliseconds := 150000);
  return new_id;
end $$;
revoke all on function public.crane_call_request(uuid, text) from public, anon;
grant execute on function public.crane_call_request(uuid, text) to authenticated;

-- רשת ביטחון: אם הקריאה המיידית לפונקציה נפלה, הקרון אוסף ממתינים בני יותר מדקה.
select cron.unschedule(jobid) from cron.job where jobname = 'rashal-call-open';
select cron.schedule('rashal-call-open', '* * * * *', $cron$
  select net.http_post(
    url := 'https://kukstfxtznymfkirdmty.supabase.co/functions/v1/rashal-call-open',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt1a3N0Znh0em55bWZraXJkbXR5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzYyNDQ2MjMsImV4cCI6MjA5MTgyMDYyM30.oF-pwjnAki4LiDE8nLa6SIjHHP_tLvsoZwEyxlu2f6E',
      'x-sync-secret', public.sync_secret()),
    body := '{"mode":"live"}'::jsonb, timeout_milliseconds := 150000)
  where exists (select 1 from public.crane_call_requests where state = 'pending' and created_at < now() - interval '1 minute')
$cron$);
