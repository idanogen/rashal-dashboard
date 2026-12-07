-- ════════════════════════════════════════════════════════════════════════
-- קריאת מנוף חדשה קופצת בחלון חוסם (עידן 07/12/2026)
--
-- "אסור להם לפספס שיש קריאה חדשה למנוף": קריאת שירות חדשה למנוף קופצת על המסך
-- של מי שרשום כנמען, והוא סוגר אותה ידנית (החזקת כפתור שנייה). כל נמען מאשר בעצמו.
--
-- 🔴 "חדשה" = הגיעה אלינו עכשיו, ולא `service_calls.created_at`: השדה הזה הוא שעת
-- הפתיחה בפריוריטי (ובקריאות שנפתחו מה-API הוא שעתיים אחורה), ואין לטבלה עמודת
-- "מתי נכנסה". לכן טריגר רושם את רגע ההגעה ב-`crane_call_alerts`.
--
-- 🔴 המתג הוא טבלת הנמענים: נמען רואה רק קריאות שהגיעו אחרי `added_at` שלו, כך
-- שהוספת אדם לא מציפה אותו בקריאות ישנות, וטבלה ריקה = הפיצ'ר כבוי.
--
-- 🔴 קריאות שהמערכת עצמה פתחה ממסך המנופים ("בדיקה יזומה", `crane_call_requests`)
-- לא קופצות: ב-06/12 נפתחו 41 כאלה ביום אחד. ההתאמה לפי `docno` בלבד ולא לפי
-- `state='done'`, כי `rashal-call-open` כותב את העותק שלנו לפני שהוא מסמן done.
--
-- זיהוי מנוף: אותה תבנית כמו `src/lib/crane-identity.ts` (יש בדיקת התאמה ב-test).
-- ════════════════════════════════════════════════════════════════════════

create table if not exists public.crane_call_alerts (
  call_id    uuid primary key references public.service_calls(id) on delete cascade,
  arrived_at timestamptz not null default now()
);

create table if not exists public.crane_call_alert_recipients (
  user_id  uuid primary key references public.profiles(id) on delete cascade,
  added_at timestamptz not null default now()
);

create table if not exists public.crane_call_alert_acks (
  call_id  uuid not null references public.crane_call_alerts(call_id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  acked_at timestamptz not null default now(),
  primary key (call_id, user_id)
);

alter table public.crane_call_alerts           enable row level security;
alter table public.crane_call_alert_recipients enable row level security;
alter table public.crane_call_alert_acks       enable row level security;

-- קריאה למשרד בלבד (מי ראה ומתי). כתיבה רק דרך הפונקציות שלמטה.
drop policy if exists crane_call_alerts_office_read on public.crane_call_alerts;
create policy crane_call_alerts_office_read on public.crane_call_alerts
  for select to authenticated using ((select public.is_office_staff()));
drop policy if exists crane_call_alert_recipients_office_read on public.crane_call_alert_recipients;
create policy crane_call_alert_recipients_office_read on public.crane_call_alert_recipients
  for select to authenticated using ((select public.is_office_staff()));
drop policy if exists crane_call_alert_acks_office_read on public.crane_call_alert_acks;
create policy crane_call_alert_acks_office_read on public.crane_call_alert_acks
  for select to authenticated using ((select public.is_office_staff()));

-- ── רישום רגע ההגעה ─────────────────────────────────────────────────────
-- 🔴 הטריגר יושב על הטבלה שהסנכרון כותב אליה, ולכן הוא בולע כל חריגה: התראה
-- שלא נרשמה עדיפה על סנכרון קריאות שנופל.
create or replace function public.crane_call_alert_record()
returns trigger
language plpgsql security definer
set search_path = public
as $$
begin
  -- 🔴 הסנכרון שולח את `device_name` בכל כתיבה, גם כשלא השתנה. עדכון כזה אינו הגעה:
  -- בלי הבדיקה, קריאה מלפני המיגרציה הייתה קופצת כ"חדשה" בשינוי הסטטוס הבא שלה.
  if tg_op = 'UPDATE' and old.device_name is not distinct from new.device_name then
    return new;
  end if;
  -- קריאה ישנה שנכנסת עכשיו (השלמה לאחור, רענון לפי מספרים) אינה "חדשה".
  if coalesce(new.created_at, now()) < now() - interval '3 days' then
    return new;
  end if;
  insert into public.crane_call_alerts (call_id) values (new.id) on conflict do nothing;
  return new;
exception when others then
  raise warning 'crane_call_alert_record: %', sqlerrm;
  return new;
end;
$$;
revoke all on function public.crane_call_alert_record() from public, anon, authenticated;

drop trigger if exists trg_crane_call_alert on public.service_calls;
create trigger trg_crane_call_alert
  after insert or update of device_name on public.service_calls
  for each row
  when (trim(coalesce(new.device_name, '')) ~* '^G[0-9]{3}E?$')
  execute function public.crane_call_alert_record();

-- ── מה מחכה לאישור של המשתמש המחובר ─────────────────────────────────────
create or replace function public.crane_call_alerts_pending()
returns jsonb
language sql stable security definer
set search_path = public
as $$
  select coalesce(jsonb_agg(q.item order by q.arrived_at), '[]'::jsonb)
  from (
    select a.arrived_at, jsonb_build_object(
      'call_id', sc.id,
      'docno', sc.priority_call_id,
      'customer_name', sc.customer_name,
      'customer_number', sc.customer_number,
      'city', sc.city,
      'address', sc.address,
      'phone', sc.phone,
      'device_name', trim(sc.device_name),
      'device_serial', sc.device_serial,
      'fault', coalesce(nullif(trim(sc.fault_text), ''), nullif(trim(sc.fault_desc), '')),
      'fund', coalesce(nullif(trim(sc.payer_fund), ''), nullif(trim(sc.health_fund), '')),
      'opened_by', sc.opened_by,
      'opened_at', sc.created_at,
      'arrived_at', a.arrived_at,
      'seen_by', coalesce((
        select jsonb_agg(jsonb_build_object('name', p.full_name, 'at', k.acked_at) order by k.acked_at)
          from public.crane_call_alert_acks k
          join public.profiles p on p.id = k.user_id
         where k.call_id = a.call_id and k.user_id <> me.user_id), '[]'::jsonb)
    ) as item
    from public.crane_call_alert_recipients me
    join public.crane_call_alerts a
      on a.arrived_at >= me.added_at and a.arrived_at > now() - interval '7 days'
    join public.service_calls sc on sc.id = a.call_id
    where me.user_id = (select auth.uid())
      and sc.duplicate_of is null
      and coalesce(sc.priority_status, '') <> 'מבוטלת'
      and not exists (select 1 from public.crane_call_requests r
                       where r.docno = sc.priority_call_id and r.reused is not true)
      and not exists (select 1 from public.crane_call_alert_acks k
                       where k.call_id = a.call_id and k.user_id = me.user_id)
  ) q;
$$;
revoke all on function public.crane_call_alerts_pending() from public, anon;
grant execute on function public.crane_call_alerts_pending() to authenticated;

-- ── אישור "ראיתי": נרשם מי ומתי, פעם אחת לכל משתמש ─────────────────────
create or replace function public.crane_call_alert_ack(p_call uuid)
returns timestamptz
language plpgsql security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_at  timestamptz;
begin
  if (select exists (select 1 from public.crane_call_alert_recipients where user_id = v_uid)) is not true then
    raise exception 'not a crane call alert recipient';
  end if;
  insert into public.crane_call_alert_acks (call_id, user_id) values (p_call, v_uid)
    on conflict do nothing;
  select acked_at into v_at from public.crane_call_alert_acks where call_id = p_call and user_id = v_uid;
  return v_at;
end;
$$;
revoke all on function public.crane_call_alert_ack(uuid) from public, anon;
grant execute on function public.crane_call_alert_ack(uuid) to authenticated;

-- הנמענים עצמם נקבעים במסד (עידן קודם, עמי ואבירם אחרי אישור שלו), לא במיגרציה:
--   insert into public.crane_call_alert_recipients (user_id)
--   select id from public.profiles where full_name = '…';
