import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { mapAlertRows, type CraneCallAlert } from '@/lib/crane-call-alert';

export const CRANE_ALERTS_KEY = ['craneCallAlerts'] as const;

/**
 * קריאות המנוף החדשות שמחכות לאישור של המשתמש המחובר (07/12/2026).
 * מי שאינו נמען מקבל רשימה ריקה מהמסד. רענון: הערוץ החי של `service_calls`
 * (`useRealtimeSync`), כל 60 שניות כשהמסך גלוי, ובחזרה לחזית.
 */
export function useCraneCallAlerts(enabled = true) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: CRANE_ALERTS_KEY,
    enabled,
    queryFn: async (): Promise<CraneCallAlert[]> => {
      const { data, error } = await supabase.rpc('crane_call_alerts_pending');
      if (error) throw error;
      return mapAlertRows(data);
    },
    staleTime: 30_000,
  });

  useEffect(() => {
    if (!enabled) return;
    const refresh = () => {
      if (document.visibilityState === 'visible') qc.invalidateQueries({ queryKey: CRANE_ALERTS_KEY });
    };
    const t = setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [qc, enabled]);

  const ack = useMutation({
    mutationFn: async (callId: string) => {
      const { error } = await supabase.rpc('crane_call_alert_ack', { p_call: callId });
      if (error) throw error;
    },
    // הקריאה יורדת מהמסך מיד; אם האישור נכשל היא חוזרת עם הודעה, כי אישור שלא נרשם אינו אישור.
    onMutate: async (callId) => {
      await qc.cancelQueries({ queryKey: CRANE_ALERTS_KEY });
      const prev = qc.getQueryData<CraneCallAlert[]>(CRANE_ALERTS_KEY);
      qc.setQueryData<CraneCallAlert[]>(CRANE_ALERTS_KEY, (cur) => (cur ?? []).filter((a) => a.callId !== callId));
      return { prev };
    },
    onError: (_e, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(CRANE_ALERTS_KEY, ctx.prev);
      toast.error('האישור לא נרשם, נסה שוב');
    },
    onSettled: () => qc.invalidateQueries({ queryKey: CRANE_ALERTS_KEY }),
  });

  return { alerts: query.data ?? [], ack: (callId: string) => ack.mutate(callId) };
}
