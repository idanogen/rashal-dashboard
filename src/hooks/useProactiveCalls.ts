import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

/**
 * קריאות שנפתחו ממסך המנופים = בדיקה יזומה, לא תקלה (עמי 29/11/2026: "שיהיה רשום בדיקה
 * יזומה ולא יבלבל את המערכת כתקלה"). המקור: `crane_call_requests.docno` שנפתחה בהצלחה.
 * מחזיר את מזהי הקריאות אצלנו (`service_calls.id`).
 */
export function useProactiveCallIds() {
  return useQuery({
    queryKey: ['proactive-call-ids'],
    queryFn: async (): Promise<Set<string>> => {
      // 🔴 רק בקשה שיצרה את הקריאה (reused = מצאה קריאה פתוחה, אולי תקלה אמיתית),
      //    ו-90 יום אחורה: רשימה ארוכה ב-in() נופלת על אורך ה-URL והתג נעלם בשקט.
      const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
      const { data: reqs, error } = await supabase.from('crane_call_requests')
        .select('docno').eq('state', 'done').not('docno', 'is', null).not('reused', 'is', true)
        .gte('created_at', since).limit(300);
      if (error) throw new Error(`crane_call_requests: ${error.message}`);
      const docnos = [...new Set((reqs ?? []).map((r) => String(r.docno)))];
      if (!docnos.length) return new Set();
      const { data: calls, error: cErr } = await supabase.from('service_calls')
        .select('id').in('priority_call_id', docnos);
      if (cErr) throw new Error(`service_calls: ${cErr.message}`);
      return new Set((calls ?? []).map((c) => String(c.id)));
    },
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
}
