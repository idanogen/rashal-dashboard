import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useStopDocs } from '@/hooks/useStopDocs';
import { customerCallsKey, fetchCustomerCalls } from '@/lib/customer-card';
import type { CustomerCall } from '@/lib/customer-calls';

/** כרטיס הלקוח החדש (01/12/2026): הקריאות מ-`customer_calls` והטפסים של הביקורים שלהן. */
export function useCustomerCalls(num: string | null, phone: string | null, name: string | null) {
  return useQuery({
    queryKey: customerCallsKey(num, phone, name),
    queryFn: () => fetchCustomerCalls(num, phone, name),
    enabled: Boolean(num || phone || name),
    staleTime: 30 * 1000,
  });
}

/** הטפסים החתומים של כל הביקורים של כל הקריאות, בשאילתה אחת. */
export function useCallsDocs(calls: CustomerCall[] | undefined) {
  const ids = useMemo(() => (calls ?? []).flatMap((c) => c.visits.map((v) => v.id)), [calls]);
  return useStopDocs(ids);
}

