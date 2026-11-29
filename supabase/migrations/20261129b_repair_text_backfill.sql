-- ════════════════════════════════════════════════════════════════════════
-- השלמה לאחור של "ביצוע בפועל" לתאור התיקון (29/11/2026, עידן: "מאשר הכל")
--
-- לא דרך הורדת הרצפה: זו הייתה מעירה גם 44 קריאות ב"סופית" (נעצרות ומתריעות)
-- ומכפילה טקסט שהמשרד כבר הקליד. במקום זה רשימה סגורה של טפסים, שנבנתה אחרי
-- קריאה של "תאור התיקון" בפריוריטי לכל 113 הקריאות הפתוחות לכתיבה:
--   · 4 שהמשרד כבר הקליד בהן את התיקון ביד: בחוץ
--   · 18 שבהן שורת הצ'אט של הטכנאי כבר אומרת אותו דבר: בחוץ
--   · SC2604327 נכתבה כבר בבדיקה: בחוץ
--   · 90 נכנסות.
-- ════════════════════════════════════════════════════════════════════════

create table if not exists public.priority_repair_text_backfill (
  form_id     uuid primary key references public.signed_forms(id) on delete cascade,
  docno       text not null,
  approved_at timestamptz not null default now(),
  approved_by text not null default 'עידן'
);
alter table public.priority_repair_text_backfill enable row level security;
revoke all on public.priority_repair_text_backfill from public, anon, authenticated;

create or replace view public.priority_call_push_queue
with (security_invoker = true) as
with ev as (
  select 'event:' || te.id::text as key,
         te.type::text as kind,
         sc.priority_call_id as docno,
         sc.priority_status,
         te.user_name,
         te.content,
         te.metadata,
         te.created_at as at,
         null::text as resolution_kind
    from public.timeline_events te
    join public.service_calls sc on sc.id = te.service_call_id
    join public.profiles p on p.id::text = te.user_id and p.role = 'driver'
   where te.type::text in ('comment', 'file_upload')
     and (te.type::text <> 'file_upload'
          or jsonb_array_length(coalesce(te.metadata->'imageUrls', '[]'::jsonb)) > 0)
     and (te.type::text <> 'comment' or nullif(btrim(coalesce(te.content, '')), '') is not null)
),
-- ⭐ 18/10/2026 (עידן: "שזה ייכנס גם לקריאת שירות"): טופס התיקון החתום
-- נכנס גם לנספחים של הקריאה, לא רק לכרטיס הלקוח. ה-PDF בדלי הפרטי (`fileUrls`).
forms as (
  select 'formdoc:' || sf.id::text as key,
         'file_upload'::text as kind,
         sc.priority_call_id as docno,
         sc.priority_status,
         sf.signed_by as user_name,
         null::text as content,
         jsonb_build_object('fileUrls', jsonb_build_array('sb://signed-forms/' || sf.pdf_path),
                            'fileDes', te.metadata->>'fileDes') as metadata,
         sf.signed_at as at,
         null::text as resolution_kind
    from public.signed_forms sf
    join public.service_calls sc on sc.id = sf.service_call_id
    left join public.timeline_events te on te.id = sf.priority_event_id
   where sf.pdf_path is not null
),
-- ⭐ 10/11/2026 (שלומי: "הרשימה הזאת תצורף לכל קריאת שירות"): רשימת בדיקה
-- שנשמרה עם PDF (כיסא ממונע, `crane_forms`) נכנסת לנספחי הקריאה כמו טופס התיקון.
checklists as (
  select 'formdoc:' || cf.id::text as key,
         'file_upload'::text as kind,
         sc.priority_call_id as docno,
         sc.priority_status,
         cf.technician_name as user_name,
         null::text as content,
         jsonb_build_object('fileUrls', jsonb_build_array('sb://signed-forms/' || cf.pdf_path),
                            'fileDes', te.metadata->>'fileDes') as metadata,
         cf.submitted_at as at,
         null::text as resolution_kind
    from public.crane_forms cf
    join public.service_calls sc on sc.id = cf.service_call_id
    left join public.timeline_events te on te.id = cf.priority_event_id
   where cf.pdf_path is not null
),
-- ⭐ 29/11/2026 (שלומי, SC2604225): "ביצוע בפועל" מטופס התיקון החתום נכנס גם
-- כמלל ל"תאור התיקון", לא רק בתוך ה-PDF. עד היום הוא נכנס רק כנספח, והמשרד
-- הקליד אותו ביד. רצפת זמן משלו (`priority_repair_text_floor`) = המתג,
-- כדי שהפעלה לא תדחוף לבד את כל הטפסים מהעבר; השלמה לאחור = הורדת הרצפה.
-- טופס שנחתם פעמיים באותו ביקור (SC2604327) נכתב פעם אחת: האחרון לכל עצירה.
-- המפתח = עצירה + md5 של המלל, כמו `notes`: חתימה חוזרת עם אותו מלל לא נכתבת
-- שוב, מלל ששונה אחרי שנכתב = שורה נוספת.
repairs as (
  select distinct on (coalesce(sf.stop_id, sf.id))
         'repairtext:' || coalesce(sf.stop_id, sf.id)::text || ':' || md5(w.work) as key,
         'comment'::text as kind,
         sc.priority_call_id as docno,
         sc.priority_status,
         sf.signed_by as user_name,
         'טופס תיקון: ' || w.work as content,
         null::jsonb as metadata,
         sf.signed_at as at,
         null::text as resolution_kind
    from public.signed_forms sf
    join public.service_calls sc on sc.id = sf.service_call_id
    cross join lateral (
      select string_agg(btrim(sf.payload->>k), ' / ' order by k) as work
        from unnest(array['work1','work2','work3','work4','work5']) k
       where nullif(btrim(coalesce(sf.payload->>k, '')), '') is not null
    ) w
   where sf.form_kind = 'repair'
     and w.work is not null
     and (sf.signed_at >= public.priority_repair_text_floor()
          or exists (select 1 from public.priority_repair_text_backfill b where b.form_id = sf.id))
   order by coalesce(sf.stop_id, sf.id), sf.signed_at desc
),
notes as (
  select 'note:' || cs.id::text || ':' || md5(cs.resolution_note) as key,
         'note'::text as kind,
         sc.priority_call_id as docno,
         sc.priority_status,
         cs.driver as user_name,
         btrim(cs.resolution_note) as content,
         null::jsonb as metadata,
         coalesce(cs.completed_at, cs.updated_at) as at,
         cs.resolution_kind
    from public.calendar_stops cs
    join public.service_calls sc on sc.id = cs.service_call_id
   where cs.source_type = 'service'
     and cs.status in ('completed', 'not_completed')
     and nullif(btrim(coalesce(cs.resolution_note, '')), '') is not null
)
select c.key, c.kind, c.docno, c.priority_status, c.user_name, c.content, c.metadata,
       c.at, c.resolution_kind,
       l.claimed_at, l.pushed_at, l.failed_at, l.fail_reason, l.last_error,
       case when coalesce(c.priority_status, '') in ('סופית', 'מבוטלת', 'טופל טכנאי')
            then 'call_locked' end as blocked_reason
  from (select * from ev union all select * from forms union all select * from checklists
        union all select * from repairs union all select * from notes) c
  left join public.priority_call_push_log l on l.key = c.key
 where c.docno ~ '^[A-Za-z0-9_-]{1,30}$';

revoke all on public.priority_call_push_queue from public, anon, authenticated;
