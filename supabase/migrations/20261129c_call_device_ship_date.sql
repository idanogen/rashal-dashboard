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

alter table public.service_calls add column if not exists device_ship_date date;
alter table public.service_calls add column if not exists device_ship_synced_at timestamptz;
comment on column public.service_calls.device_ship_date is
  'המשלוח ללקוח האחרון של המכשיר (לוג התנועות בפריוריטי). תאריך הרכישה בטופס התיקון כשאין ת. התקנה.';

-- p: [{"sn":"…","ship":"YYYY-MM-DD"|null}, …]. כל הקריאות הפתוחות עם המספר הסידורי.
create or replace function public.call_apply_ship_dates(p jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  with src as (
    select x->>'sn' sn, (x->>'ship')::date ship from jsonb_array_elements(p) x
  ), upd as (
    update public.service_calls c
       set device_ship_date = s.ship, device_ship_synced_at = now()
      from src s
     where btrim(c.device_serial) = s.sn and c.device_ship_date is distinct from s.ship
    returning 1
  )
  select count(*) into n from upd;
  -- כל מה שנבדק מסומן, גם בלי שינוי, אחרת ייבדק שוב כל שעה.
  update public.service_calls c set device_ship_synced_at = now()
    from (select x->>'sn' sn from jsonb_array_elements(p) x) s
   where btrim(c.device_serial) = s.sn
     and (c.device_ship_synced_at is null or c.device_ship_synced_at < now() - interval '1 hour');
  return n;
end $$;
revoke all on function public.call_apply_ship_dates(jsonb) from public, anon, authenticated;

-- מה למשוך: קריאות פתוחות בלי ת. התקנה, שלא נמשכו או שנמשכו לפני שבוע.
create or replace function public.call_ship_date_candidates(p_limit integer default 200)
returns table (serial text) language sql stable security definer set search_path = public as $$
  select distinct btrim(c.device_serial)
    from public.service_calls c
   where nullif(btrim(c.device_serial), '') is not null
     and c.install_date is null
     and c.archived_at is null
     and c.created_at > now() - interval '120 days'
     and (c.device_ship_synced_at is null or c.device_ship_synced_at < now() - interval '7 days')
   limit greatest(1, least(coalesce(p_limit, 200), 500));
$$;
revoke all on function public.call_ship_date_candidates(integer) from public, anon, authenticated;

-- כל שעה ברבע בשעות העבודה: קריאה שנפתחה בבוקר מקבלת תאריך לפני הביקור.
-- הפקודה נגזרת מקרון המנופים (אותה כתובת וכותרות), רק עם mode=calls.
select cron.unschedule(jobid) from cron.job where jobname = 'rashal-call-ship-dates';
select cron.schedule('rashal-call-ship-dates', '15 4-18 * * 0-5',
  replace(command, '{"trigger":"cron"}', '{"trigger":"cron","mode":"calls"}'))
  from cron.job where jobname = 'rashal-crane-dates';

-- ─── ההקשר של הטופס: תאריך רכישה עם נפילה למשלוח, ותאריך פנייה ──────────
-- ⭐ זהה להגדרה החיה מ-29/11, בשינוי שתי שורות: install_date ו-call_opened.
create or replace function public.stop_form_context(p_stop_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_stop  public.calendar_stops;
  v_cust  text;
  v_fund  text;
  v_doc   text;
  v_lines jsonb := '[]'::jsonb;
  v_call  public.service_calls;
  v_order public.orders;
  v_pick  public.pickups;
  v_crane jsonb;
begin
  select * into v_stop from public.calendar_stops where id = p_stop_id;
  if not found then return null; end if;
  if public.stop_read_access(v_stop) is not true then
    raise exception 'not authorized';
  end if;

  v_cust := nullif(trim(v_stop.customer_number), '');

  if v_stop.service_call_id is not null then
    select * into v_call from public.service_calls where id = v_stop.service_call_id;
    v_fund := nullif(trim(v_call.health_fund), '');
    v_doc  := v_call.priority_call_id;
    v_cust := coalesce(v_cust, nullif(trim(v_call.customer_number), ''));
    if coalesce(v_call.device_name, v_call.device_serial) is not null then
      v_lines := jsonb_build_array(jsonb_build_object(
        'name', coalesce(v_call.device_desc, v_call.device_name, ''),
        'serial', coalesce(v_call.device_serial, ''), 'catalog', coalesce(v_call.device_name, '')));
    end if;
  elsif v_stop.order_id is not null then
    select * into v_order from public.orders where id = v_stop.order_id;
    v_fund := nullif(trim(v_order.health_fund), '');
    v_doc  := v_order.priority_order_id;
    v_cust := coalesce(v_cust, nullif(trim(v_order.customer_number), ''));
    select coalesce(jsonb_agg(jsonb_build_object(
             'name', coalesce(i->>'desc', ''), 'serial', coalesce(i->>'serial', ''),
             'catalog', coalesce(i->>'part', ''))), '[]'::jsonb)
      into v_lines
      from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) i
     where coalesce(i->>'desc', i->>'part', '') <> ''
       and coalesce(i->>'part', '') <> 'השתתפות עצמית';
  elsif v_stop.pickup_id is not null then
    select * into v_pick from public.pickups where id = v_stop.pickup_id;
    v_doc  := v_pick.priority_pickup_id;
    v_cust := coalesce(v_cust, nullif(trim(v_pick.customer_number), ''));
    select coalesce(jsonb_agg(jsonb_build_object(
             'name', coalesce(l->>'desc', ''), 'serial', coalesce(l->>'barcode', ''),
             'catalog', coalesce(l->>'part', ''))), '[]'::jsonb)
      into v_lines
      from jsonb_array_elements(coalesce(v_pick.lines, '[]'::jsonb)) l
     where coalesce(l->>'desc', l->>'part', '') <> '';
  end if;

  if v_call.id is not null and v_call.device_name ~* '^G[0-9]{3}E?$' then
    v_crane := jsonb_build_object('kind', 'inspection', 'serial', v_call.device_serial, 'model', v_call.device_name);
  elsif v_order.id is not null then
    select jsonb_build_object('kind', 'training', 'serial', coalesce(i->>'serial', i->>'part'), 'model', i->>'part')
      into v_crane
      from jsonb_array_elements(coalesce(v_order.items, '[]'::jsonb)) i
     where coalesce(i->>'part', '') ~* '^G[0-9]{3}E?$'
     limit 1;
  end if;

  v_fund := public.stop_health_fund(v_stop);

  return jsonb_build_object(
    'stop_id', v_stop.id,
    'source_type', v_stop.source_type,
    'order_id', v_stop.order_id,
    'service_call_id', v_stop.service_call_id,
    'driver', v_stop.driver,
    'customer_name', v_stop.customer_name,
    'phone', v_stop.phone,
    'address', v_stop.address,
    'city', v_stop.city,
    'customer_number', v_cust,
    'health_fund', v_fund,
    'doc_number', v_doc,
    'device_name', v_call.device_name,
    'device_desc', v_call.device_desc,
    'device_serial', v_call.device_serial,
    'install_date', coalesce(v_call.install_date, v_call.device_ship_date),
    'call_opened', (v_call.created_at at time zone 'Asia/Jerusalem')::date,
    'warranty_until', v_call.warranty_until,
    'fault_desc', coalesce(nullif(trim(v_call.fault_desc), ''), nullif(trim(v_call.symptom_desc), ''),
                           left(nullif(trim(v_call.fault_text), ''), 500)),
    'lines', v_lines,
    'crane', v_crane,
    'checklist', (select jsonb_build_object('kind', k.kind, 'serial', v_call.device_serial, 'model', v_call.device_name)
                    from (select public.stop_checklist_kind(v_stop) as kind) k where k.kind is not null),
    'chair_delivery', public.stop_chair_delivery(v_stop),
    'crane_signed', (select coalesce(jsonb_agg(jsonb_build_object(
                       'id', c.id, 'form_type', c.form_type, 'submitted_at', c.submitted_at)
                       order by c.submitted_at), '[]'::jsonb)
                       from public.crane_forms c where c.stop_id = v_stop.id),
    'signed', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', f.id, 'form_key', f.form_key, 'signed_at', f.signed_at, 'signed_by', f.signed_by)
                 order by f.signed_at), '[]'::jsonb)
                 from public.signed_forms f where f.stop_id = v_stop.id)
  );
end;
$function$;
