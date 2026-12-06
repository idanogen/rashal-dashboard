-- מוקטנות שמורות לתמונות העבר של הלקוח (עידן 05/12/2026).
-- עד היום כל מוקטנת נוצרה ב-render/image של סופבייס, שהמכסה שלה בארגון 100 תמונות
-- במחזור ותקרת ההוצאה דלוקה: מעבר למכסה ההקטנות נחסמות עד סוף המחזור.
-- עכשיו הפונקציה rashal-media-thumbs מייצרת מוקטנת אחת לכל תמונה, שומרת אותה באותו
-- דלי בנתיב `_thumbs/<המקור>.jpg`, ורושמת כאן. customer_media_history מחזירה אותה
-- (בקובץ המקור שלה, 20261118_customer_media_history.sql).

create table if not exists public.media_thumbs (
  bucket text not null,
  path text not null,
  thumb_path text,
  made_at timestamptz,
  attempts int not null default 0,
  claimed_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  primary key (bucket, path)
);

-- 🔴 בלי מדיניות בכוונה: קוראים רק דרך פונקציות security definer ו-service role.
alter table public.media_thumbs enable row level security;
revoke all on public.media_thumbs from anon, authenticated;

-- תפיסה של התמונות הבאות: חדשות קודם. תמונה שנתפסה ולא נסגרה (הריצה נפלה)
-- חוזרת אחרי 10 דקות, ואחרי 3 ניסיונות נעצרת עם השגיאה האחרונה.
create or replace function public.media_thumb_claim(p_limit int default 15)
returns table (bucket text, path text)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  return query
  with cand as (
    select o.bucket_id as b, o.name as p
      from storage.objects o
      left join public.media_thumbs t on t.bucket = o.bucket_id and t.path = o.name
     where o.bucket_id in ('timeline-files', 'wa-media')
       and o.metadata->>'mimetype' in ('image/jpeg', 'image/png', 'image/webp')
       and o.name not like '\_thumbs/%'
       and (t.path is null
            or (t.made_at is null and t.attempts < 3
                and (t.claimed_at is null or t.claimed_at < now() - interval '10 minutes')))
     order by o.created_at desc
     limit least(greatest(coalesce(p_limit, 15), 1), 40)
  )
  insert into public.media_thumbs as m (bucket, path, attempts, claimed_at)
  select b, p, 1, now() from cand
  on conflict (bucket, path) do update
     set attempts = m.attempts + 1, claimed_at = now()
  returning m.bucket, m.path;
end;
$$;

create or replace function public.media_thumb_done(p_bucket text, p_path text, p_thumb text, p_error text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.media_thumbs
     set thumb_path = p_thumb,
         made_at = case when p_thumb is not null then now() end,
         error = case when p_thumb is null then left(p_error, 500) end
   where bucket = p_bucket and path = p_path;
$$;

-- מה שנתפס ולא הגיע לתורו (תקציב הזמן של הריצה) משוחרר בלי לשרוף ניסיון.
create or replace function public.media_thumb_release(p_items jsonb)
returns int
language sql
security definer
set search_path = public
as $$
  with r as (
    update public.media_thumbs m
       set attempts = greatest(m.attempts - 1, 0), claimed_at = null
      from jsonb_to_recordset(coalesce(p_items, '[]'::jsonb)) as x(bucket text, path text)
     where m.bucket = x.bucket and m.path = x.path and m.made_at is null
    returning 1
  )
  select count(*)::int from r;
$$;

revoke all on function public.media_thumb_release(jsonb) from public, anon, authenticated;
grant execute on function public.media_thumb_release(jsonb) to service_role;
revoke all on function public.media_thumb_claim(int) from public, anon, authenticated;
revoke all on function public.media_thumb_done(text, text, text, text) from public, anon, authenticated;
grant execute on function public.media_thumb_claim(int) to service_role;
grant execute on function public.media_thumb_done(text, text, text, text) to service_role;

-- הקרון: כל דקה, 30 תמונות לריצה (נמדד 05/12: 15 תמונות ב-7.7 שניות בענן). הפקודה עם הסוד חיה במסד (public.sync_secret()), כמו שאר הקרונים.
select cron.unschedule('rashal-media-thumbs') where exists (select 1 from cron.job where jobname = 'rashal-media-thumbs');
select cron.schedule('rashal-media-thumbs', '* * * * *', $cron$
  select net.http_post(
    url := 'https://kukstfxtznymfkirdmty.supabase.co/functions/v1/rashal-media-thumbs',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imt1a3N0Znh0em55bWZraXJkbXR5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzYyNDQ2MjMsImV4cCI6MjA5MTgyMDYyM30.oF-pwjnAki4LiDE8nLa6SIjHHP_tLvsoZwEyxlu2f6E',
      'x-sync-secret', public.sync_secret()),
    body := '{"trigger":"cron","limit":30}'::jsonb, timeout_milliseconds := 60000)
$cron$);

-- פעמון בוואצ'דוג (06/12/2026, #1603): תמונה בלי מוקטנת מעל 30 דקות = הקרון או הפונקציה לא רצים;
-- תמונה שנעצרה אחרי 3 ניסיונות = קובץ שלא נפתח (נשאר במסך כמקור). rashal-watchdog/media-thumbs-check.ts.
create or replace function public.media_thumb_health(p_stale_min int default 30)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with imgs as (
    select o.bucket_id, o.name, o.created_at, t.made_at, t.attempts, t.error
      from storage.objects o
      left join public.media_thumbs t on t.bucket = o.bucket_id and t.path = o.name
     where o.bucket_id in ('timeline-files', 'wa-media')
       and o.metadata->>'mimetype' in ('image/jpeg', 'image/png', 'image/webp')
       and o.name not like '\_thumbs/%'
  )
  select jsonb_build_object(
    'stale', (select count(*) from imgs where made_at is null and coalesce(attempts, 0) < 3
                and created_at < now() - make_interval(mins => p_stale_min)),
    'oldest_stale_at', (select min(created_at) from imgs where made_at is null and coalesce(attempts, 0) < 3
                and created_at < now() - make_interval(mins => p_stale_min)),
    'parked', (select count(*) from imgs where made_at is null and attempts >= 3),
    'parked_sample', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
                select bucket_id as bucket, name as path, left(error, 200) as error
                  from imgs where made_at is null and attempts >= 3 order by created_at desc limit 5) x),
    'last_made_at', (select max(made_at) from public.media_thumbs));
$$;
revoke all on function public.media_thumb_health(int) from public, anon, authenticated;
grant execute on function public.media_thumb_health(int) to service_role;
