-- כרטיס הלקוח החדש (עידן 01/12/2026: "הכיוון טוב, שיחליף את הכרטיס הקיים").
--
-- ⭐ כל קריאות השירות של הלקוח, כל אחת עם הביקורים שלה, ההערות והתמונות מהשטח.
-- `customer_card` מחזיר ציר של 150 אירועים בלי מזהה הקריאה, ולכן לקוח עם 15 קריאות
-- איבד את הישנות, ולא היה אפשר לפתוח קריאה לפרטים. הפונקציה הזו קוראת בלבד,
-- ולא נוגעת ב-`customer_card` (37KB, שלוש נקודות כניסה).
--
-- 🔴 ההתאמה ללקוח זהה ל-`customer_card`: מספר לקוח קודם; רשומה עם מספר לקוח אחר
-- שייכת למישהו אחר; בלי מספר, טלפון מנורמל ואז שם מדויק. `match` חוזר כדי שהמסך
-- יסמן התאמה שאינה ודאית.
-- 🔴 ההרשאה בפונקציה (`is_office_staff`), כמו בכרטיס.

create or replace function public.customer_calls(
  p_customer text default null,
  p_phone text default null,
  p_name text default null
)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
  v_num text := nullif(btrim(coalesce(p_customer, '')), '');
  v_ph  text := public.wa_normalize_phone(p_phone);
  v_nm  text := nullif(btrim(coalesce(p_name, '')), '');
  result jsonb;
begin
  if public.is_office_staff() is not true then
    raise exception 'not authorized';
  end if;
  if v_num is null and v_ph is null and v_nm is null then
    return '[]'::jsonb;
  end if;

  with c as (
    select c.*,
           case
             when v_num is not null and nullif(c.customer_number, '') = v_num then 'number'
             when nullif(c.customer_number, '') is not null then null
             when v_ph is not null and public.wa_normalize_phone(c.phone) = v_ph then 'phone'
             when v_nm is not null and lower(btrim(c.customer_name)) = lower(v_nm) then 'name'
           end as match_kind
      from public.service_calls c
     where c.duplicate_of is null
       and coalesce(c.archived_reason, '') <> 'webhook-legacy-20260805'
       and ((v_num is not null and c.customer_number = v_num)
         or (nullif(c.customer_number, '') is null
             and ((v_ph is not null and public.wa_normalize_phone(c.phone) = v_ph)
               or (v_nm is not null and lower(btrim(c.customer_name)) = lower(v_nm)))))
  ),
  v as (
    select cs.* from public.calendar_stops cs where cs.service_call_id in (select id from c)
  ),
  t as (
    select te.*, p.role::text as user_role
      from public.timeline_events te
      left join public.profiles p on p.id::text = te.user_id
     where te.type in ('comment', 'file_upload')
       and (te.service_call_id in (select id from c) or te.calendar_stop_id in (select id from v))
       and (te.type <> 'file_upload'
            or jsonb_array_length(coalesce(te.metadata->'imageUrls', '[]'::jsonb)) > 0)
       and (te.type <> 'comment' or nullif(btrim(te.content), '') is not null)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id,
           'docno', c.priority_call_id,
           'openedAt', c.created_at,
           'priorityStatus', c.priority_status,
           'status', c.service_call_status,
           'callType', c.call_type,
           'serviceType', c.service_type,
           'faultText', c.fault_text,
           'faultDesc', c.fault_desc,
           'deviceName', c.device_name,
           'deviceDesc', c.device_desc,
           'deviceSerial', c.device_serial,
           'payerFund', c.payer_fund,
           'healthFund', c.health_fund,
           'openedBy', c.opened_by,
           'closedBy', c.closed_by,
           'closedOn', c.closed_on,
           'archivedReason', c.archived_reason,
           'match', c.match_kind,
           'visits', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', s.id, 'date', s.delivery_date, 'driver', s.driver, 'status', s.status,
                      'kind', s.resolution_kind, 'note', s.resolution_note, 'reason', s.resolution_reason,
                      'officeNote', s.notes, 'arrivedAt', s.arrived_at, 'completedAt', s.completed_at
                    ) order by s.delivery_date, s.created_at)
               from v s where s.service_call_id = c.id), '[]'::jsonb),
           'thread', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'at', x.created_at, 'by', x.user_name, 'role', x.user_role,
                      'stopId', x.calendar_stop_id,
                      'text', case when x.type = 'comment' then left(x.content, 600) end,
                      'photos', case when x.type = 'file_upload'
                                     then x.metadata->'imageUrls' else '[]'::jsonb end
                    ) order by x.created_at)
               from (select * from t
                      where t.service_call_id = c.id
                         or t.calendar_stop_id in (select s.id from v s where s.service_call_id = c.id)
                      order by t.created_at desc limit 80) x), '[]'::jsonb)
         ) order by c.created_at desc), '[]'::jsonb)
    into result
    from c
   where c.match_kind is not null;

  return result;
end;
$function$;

revoke all on function public.customer_calls(text, text, text) from public, anon;
grant execute on function public.customer_calls(text, text, text) to authenticated, service_role;
