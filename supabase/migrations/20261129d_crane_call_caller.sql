-- ════════════════════════════════════════════════════════════════════════
-- "מי פנה" לקריאה שנפתחת ממסך המנופים (29/11/2026, עידן אישר בדיקה חיה)
--
-- פתיחת קריאה מה-API נחסמה ב-26/11 ב"יש למלא את שם איש הקשר שפתח את הקריאה".
-- זה חוק עסקי 323 במסך קריאות שרות: "קו רוחב" (`GPSX`) ריק = שגיאה, לכל המשתמשים.
-- המשרד כותב שם את הפונה, כמעט תמיד הקופה, וב"קו אורך" (`GPSY`) את הטלפון
-- (נקרא ב-8 קריאות ידניות, בית הידע של רוני 29/11). הפונקציה נותנת לפונקציית
-- הפתיחה את אותם שני ערכים: הקופה של הלקוח המשלם האחרון, אחרת סוג הלקוח,
-- בשם מנורמל (`fund_label`, 20261110_stop_health_fund.sql), אחרת "ר.שעל".
-- ════════════════════════════════════════════════════════════════════════

create or replace function public.crane_call_caller(p_custname text)
returns jsonb
language sql stable security definer
set search_path = public
as $$
  -- 'source': document = משלם ממסמך אמיתי (קריאה או הזמנה), customer = סוג הלקוח מהעותק שלנו
  -- של כרטיס הלקוח (🔴 עלול להיות ישן חודשים, הפונקציה קוראת אותו חי מפריוריטי), none = אין.
  with doc as (
    select public.fund_label(x.payer) as fund from (
      select sc.payer_fund payer, sc.created_at at from public.service_calls sc
       where sc.customer_number = p_custname and sc.payer_fund is not null
      union all
      select o.payer_fund, o.created_at from public.orders o
       where o.customer_number = p_custname and o.payer_fund is not null
    ) x where public.fund_label(x.payer) is not null order by x.at desc limit 1
  ), cust as (
    select public.fund_label(pc.customer_type) as fund, nullif(trim(pc.phone), '') as phone
      from public.priority_customers pc where pc.custname = p_custname limit 1
  )
  select jsonb_build_object(
    'caller', left(coalesce((select fund from doc), (select fund from cust), 'ר.שעל'), 20),
    'source', case when exists (select 1 from doc) then 'document'
                   when (select fund from cust) is not null then 'customer' else 'none' end,
    'phone', left(coalesce((select phone from cust), ''), 20)
  );
$$;
revoke all on function public.crane_call_caller(text) from public, anon, authenticated;
