import { useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { serialMatchKey, type CraneCallRequest, type OpenCall } from '@/lib/crane-call';

/**
 * הקריאות הפתוחות לפי מספר מכשיר, והבקשות לפתיחה ממסך המנופים (26/11/2026).
 * רענון: כל 60 שניות כשהמסך גלוי, בחזרה לחזית, וכל 4 שניות כשיש בקשה בדרך.
 */
export function useCraneCalls() {
  const qc = useQueryClient();
  const openQ = useQuery({
    queryKey: ['crane-open-calls'],
    queryFn: async (): Promise<OpenCall[]> => {
      const { data, error } = await supabase.rpc('crane_open_calls');
      if (error) throw error;
      return ((data ?? []) as Record<string, string | null>[]).map((r) => ({
        deviceSerial: r.device_serial ?? '', docno: r.docno ?? '', status: r.status ?? '',
        openedAt: r.opened_at ?? '', openedBy: r.opened_by,
      }));
    },
    staleTime: 30_000,
  });
  const reqQ = useQuery({
    queryKey: ['crane-call-requests'],
    queryFn: async (): Promise<CraneCallRequest[]> => {
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const { data, error } = await supabase.from('crane_call_requests')
        .select('id, device_number, state, docno, error, created_at, requested_by_name')
        .gte('created_at', since).order('created_at', { ascending: false }).limit(500);
      if (error) throw error;
      return (data ?? []).map((r) => ({
        id: r.id, deviceNumber: r.device_number, state: r.state, docno: r.docno, error: r.error,
        createdAt: r.created_at, requestedByName: r.requested_by_name,
      }));
    },
    staleTime: 30_000,
  });

  const inFlight = (reqQ.data ?? []).some((r) => r.state === 'pending' || r.state === 'sending');
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      qc.invalidateQueries({ queryKey: ['crane-open-calls'] });
      qc.invalidateQueries({ queryKey: ['crane-call-requests'] });
    };
    const t = setInterval(refresh, inFlight ? 4_000 : 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [qc, inFlight]);

  const openBySerial = useMemo(() => {
    const m = new Map<string, OpenCall>();
    for (const c of openQ.data ?? []) m.set(serialMatchKey(c.deviceSerial), c);
    return m;
  }, [openQ.data]);
  /** הבקשה האחרונה לכל מכשיר (הרשימה ממוינת מהחדשה). */
  const requestBySerial = useMemo(() => {
    const m = new Map<string, CraneCallRequest>();
    for (const r of reqQ.data ?? []) {
      const k = serialMatchKey(r.deviceNumber);
      if (!m.has(k)) m.set(k, r);
    }
    return m;
  }, [reqQ.data]);

  return { openBySerial, requestBySerial, error: openQ.error ?? reqQ.error };
}

export function useRequestCraneCall() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ craneId, text }: { craneId: string; text: string }) => {
      const { data, error } = await supabase.rpc('crane_call_request', { p_crane_id: craneId, p_text: text });
      if (error) throw new Error(error.message);
      return data as number;
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['crane-call-requests'] });
      qc.invalidateQueries({ queryKey: ['crane-open-calls'] });
    },
  });
}
