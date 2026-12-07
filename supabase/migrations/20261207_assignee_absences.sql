-- ════════════════════════════════════════════════════════════════════════
-- היעדרויות של נהגים וטכנאים: "לא זמין", וחסימת שיבוץ בזמן הזה (עידן 07/12/2026)
--
-- עידן: "שיהיה אפשר לסמן שנהג או טכנאי לא זמין, יום, כמה ימים או שעות, ושאי אפשר
-- לשבץ לו כלום בזמן הזה". התוכנית וההכרעות:
-- ~/Idan-HQ/meetings/rashal/2026-12-07-חופשות-נהגים-וטכנאים.html
--
-- ⭐ הכרעות 07/12: בלי סוגי היעדרות (רק "לא זמין" והערה) · חסימה מוחלטת לכולם,
-- גם למנהלים ולשרת · ביום של היעדרות חלקית מותר לשבץ, ונחסמות רק שעות שנופלות עליה
-- (עידן 07/12, אחרי שהתברר שכל שיבוץ מהמסך נוצר בלי שעות והשעות נקבעות בתיאום) · מסמנים רק
-- עמי, אבירם ועידן (רשימה סגורה, `absence_managers`) · בלי חזרה שבועית · היעדרות
-- שנשמרת אחרי שיבוץ נשמרת, והעבודות שנתפסו מוצגות באדום עד שמעבירים.
--
-- 🔴 למה במסד: כל דרכי השיבוץ (שיבוץ, גרירה ליום, גרירה לעובד באותו יום, העברה,
-- משימה, ביקור, שינוי שעות בתיאום) כותבות ישר ל-`calendar_stops`. שער במסך הוא
-- בקשה; שער כאן הוא חוק ותופס גם דרך שתתווסף מחר. נבדק 07/12 גם מול `pg_proc`:
-- אף פונקציה במסד לא משנה עובד, יום או שעה בעצירה.
--
-- 🔴 החוק נבדק רק כשעובד, יום או שעות *משתנים*. עצירה שכבר נתפסה בהיעדרות (אדומה)
-- עדיין אפשר לסגור, להעיר עליה ולהעביר ממנה.
--
-- 🔴 שינוי שם של עובד במסך הצוות מתגלגל לעצירות (`on update cascade`) ונראה
-- כמו "שינוי עובד". הוא לא נחסם: מזהים אותו לפי זה שהשם הישן כבר לא קיים.
-- ════════════════════════════════════════════════════════════════════════

create table if not exists public.absence_managers (
  user_id  uuid primary key references public.profiles(id) on delete cascade,
  added_at timestamptz not null default now()
);

create table if not exists public.assignee_absences (
  id         uuid primary key default gen_random_uuid(),
  assignee   text not null references public.assignees(name) on update cascade,
  start_date date not null,
  end_date   date not null,
  -- שתיהן ריקות = יום שלם. שתיהן מלאות = אותן שעות בכל אחד מהימים.
  start_time time,
  end_time   time,
  note       text,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint assignee_absences_dates check (end_date >= start_date),
  constraint assignee_absences_times check (
    (start_time is null and end_time is null)
    or (start_time is not null and end_time is not null and end_time > start_time)
  )
);

create index if not exists assignee_absences_lookup
  on public.assignee_absences (assignee, start_date, end_date);

alter table public.absence_managers  enable row level security;
alter table public.assignee_absences enable row level security;

create or replace function public.can_manage_absences()
returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.absence_managers m where m.user_id = auth.uid());
$$;
revoke all on function public.can_manage_absences() from public, anon;
grant execute on function public.can_manage_absences() to authenticated;

drop policy if exists absence_managers_office_read on public.absence_managers;
create policy absence_managers_office_read on public.absence_managers
  for select to authenticated using ((select public.is_office_staff()));

-- קריאה: כל המשרד (הלוח ובחירת העובד). כתיבה: רק הרשימה הסגורה.
drop policy if exists assignee_absences_office_read on public.assignee_absences;
create policy assignee_absences_office_read on public.assignee_absences
  for select to authenticated using ((select public.is_office_staff()));
drop policy if exists assignee_absences_insert on public.assignee_absences;
create policy assignee_absences_insert on public.assignee_absences
  for insert to authenticated with check ((select public.can_manage_absences()));
drop policy if exists assignee_absences_update on public.assignee_absences;
create policy assignee_absences_update on public.assignee_absences
  for update to authenticated using ((select public.can_manage_absences()))
  with check ((select public.can_manage_absences()));
drop policy if exists assignee_absences_delete on public.assignee_absences;
create policy assignee_absences_delete on public.assignee_absences
  for delete to authenticated using ((select public.can_manage_absences()));

grant select on public.absence_managers to authenticated;
grant select, insert, update, delete on public.assignee_absences to authenticated;

create or replace function public.assignee_absences_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists trg_assignee_absences_touch on public.assignee_absences;
create trigger trg_assignee_absences_touch
  before update on public.assignee_absences
  for each row execute function public.assignee_absences_touch();

-- ── הכלל: האם היעדרות תופסת עבודה ביום ובחלון שעות מסוימים ─────────────────
-- המקור היחיד. השער, רשימת ההתנגשויות והלוח נשענים עליו.
-- חלון השעות בעצירה הוא טקסט חופשי ('09:00'); חלון שלא נקרא = אין חלון.
create or replace function public.absence_covers(
  a public.assignee_absences, p_date date, p_start text, p_end text)
returns boolean language plpgsql immutable as $$
declare
  s time;
  e time;
begin
  if p_date is null or p_date < a.start_date or p_date > a.end_date then
    return false;
  end if;
  if a.start_time is null then
    return true;                       -- יום שלם
  end if;
  -- '09:00' וגם '09:00:00' (יש כאלה במסד). ערך שלא נקרא = אין חלון.
  -- 🔴 היעדרות חלקית ועבודה בלי שעות: מותר (עידן 07/12). כל שיבוץ מהמסך נוצר בלי
  -- שעות, ולכן חסימה כאן הייתה הופכת כל היעדרות חלקית ליום שלם. החסימה קורית
  -- כשקובעים שעות בתיאום.
  if coalesce(p_start, '') !~ '^\d{1,2}:\d{2}(:\d{2})?$' or coalesce(p_end, '') !~ '^\d{1,2}:\d{2}(:\d{2})?$' then
    return false;
  end if;
  begin
    s := p_start::time;
    e := p_end::time;
  exception when others then
    return false;                      -- '25:00' וכדומה: כמו בלי שעות
  end;
  return s < a.end_time and a.start_time < e;
end;
$$;

create or replace function public.absence_label(a public.assignee_absences)
returns text language sql immutable as $$
  select case when a.start_date = a.end_date then 'ב-' || to_char(a.start_date, 'DD/MM')
              else 'מ-' || to_char(a.start_date, 'DD/MM') || ' עד ' || to_char(a.end_date, 'DD/MM') end
      || case when a.start_time is null then ''
              else ' בין ' || to_char(a.start_time, 'HH24:MI') || ' ל-' || to_char(a.end_time, 'HH24:MI') end;
$$;

-- ── השער על העצירות ─────────────────────────────────────────────────────
create or replace function public.calendar_stop_absence_gate()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare
  a public.assignee_absences;
begin
  if tg_op = 'UPDATE'
     and new.driver is not distinct from old.driver
     and new.delivery_date is not distinct from old.delivery_date
     and new.time_window_start is not distinct from old.time_window_start
     and new.time_window_end is not distinct from old.time_window_end then
    return new;
  end if;
  -- שינוי שם של עובד: השם הישן כבר לא קיים בצוות.
  if tg_op = 'UPDATE'
     and new.driver is distinct from old.driver
     and new.delivery_date is not distinct from old.delivery_date
     and not exists (select 1 from public.assignees x where x.name = old.driver) then
    return new;
  end if;
  select * into a from public.assignee_absences ab
   where ab.assignee = new.driver
     and public.absence_covers(ab, new.delivery_date, new.time_window_start, new.time_window_end)
   order by ab.start_date
   limit 1;
  if a.id is null then
    return new;
  end if;
  raise exception using
    message = 'לא ניתן לשבץ ל' || new.driver || ' ב-' || to_char(new.delivery_date, 'DD/MM')
              || ': לא זמין ' || public.absence_label(a),
    hint = 'לשינוי: לקצר או למחוק את ההיעדרות במסך צוות',
    errcode = 'P0001';
end;
$$;
revoke all on function public.calendar_stop_absence_gate() from public, anon, authenticated;

drop trigger if exists trg_calendar_stop_absence_gate on public.calendar_stops;
create trigger trg_calendar_stop_absence_gate
  before insert or update of driver, delivery_date, time_window_start, time_window_end
  on public.calendar_stops
  for each row execute function public.calendar_stop_absence_gate();

comment on trigger trg_calendar_stop_absence_gate on public.calendar_stops is
  'אין שיבוץ, העברה או שינוי שעות לעובד בזמן היעדרות (assignee_absences). חל על כולם. 07/12/2026';

-- ── עבודות שנתפסו בהיעדרות (שנשמרה אחרי השיבוץ) ───────────────────────────
-- רק מה שעוד לא בוצע. `security invoker`: נהג לא רואה היעדרויות, ולכן לא מקבל כלום.
create or replace function public.absence_conflicts(p_from date, p_to date)
returns table (stop_id uuid, absence_id uuid, driver text, delivery_date date,
               customer_name text, source_type text, time_window_start text, time_window_end text)
language sql stable security invoker set search_path to 'public' as $$
  select s.id, ab.id, s.driver, s.delivery_date, s.customer_name, s.source_type::text,
         s.time_window_start, s.time_window_end
    from public.calendar_stops s
    join public.assignee_absences ab on ab.assignee = s.driver
     and s.delivery_date between ab.start_date and ab.end_date
   where s.delivery_date between p_from and p_to
     and s.status in ('planned', 'in_progress')
     and public.absence_covers(ab, s.delivery_date, s.time_window_start, s.time_window_end)
   order by s.delivery_date, s.driver;
$$;
revoke all on function public.absence_conflicts(date, date) from public, anon;
grant execute on function public.absence_conflicts(date, date) to authenticated;

-- הלוח מתעדכן חי כשמסמנים או מוחקים היעדרות.
do $$
begin
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and tablename = 'assignee_absences') then
    alter publication supabase_realtime add table public.assignee_absences;
  end if;
end $$;

-- הרשימה הסגורה: עמי גז, אבירם קרמר, עידן עוגן.
insert into public.absence_managers (user_id)
select p.id from public.profiles p
 where p.id in ('823e185c-ad0a-4410-903a-f5846da68f5c',
                '0be9a629-aebb-4d1d-b0b0-c008ca72c773',
                '73bb3a83-ba8d-492a-bc39-da9805f3524e')
on conflict do nothing;
