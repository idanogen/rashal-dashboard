import { useCallback, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  createAbsence, deleteAbsence, fetchAbsenceConflicts, fetchAbsences, fetchCanManageAbsences, updateAbsence,
  type AbsenceInput,
} from '@/lib/absences';
import { absenceOn, type Absence } from '@/lib/absence-rules';
import { toLocalDateStr } from '@/lib/calendar-meta';

export const ABSENCES_KEY = ['absences'] as const;
export const ABSENCE_CONFLICTS_KEY = ['absenceConflicts'] as const;

const shiftDays = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return toLocalDateStr(d);
};

/**
 * ההיעדרויות מהחודש האחרון והלאה (הלוח מציג גם שבוע שעבר). מתעדכן חי דרך
 * `useRealtimeSync` (הטבלה בפרסום). נהג לא רואה כלום (RLS), וזה בסדר: הוא לא משבץ.
 */
export function useAbsences() {
  const query = useQuery({
    queryKey: ABSENCES_KEY,
    queryFn: () => fetchAbsences(shiftDays(-30)),
    staleTime: 60_000,
  });
  const list: Absence[] = useMemo(() => query.data ?? [], [query.data]);
  const lookup = useCallback((name: string, date: string) => absenceOn(list, name, date), [list]);
  return { list, lookup, isLoading: query.isLoading, error: query.error };
}

/** מזהי העצירות שנתפסו בהיעדרות, מהשבוע שעבר ועד חודשיים קדימה. */
export function useAbsenceConflicts() {
  const query = useQuery({
    queryKey: ABSENCE_CONFLICTS_KEY,
    queryFn: () => fetchAbsenceConflicts(shiftDays(-7), shiftDays(60)),
    staleTime: 60_000,
  });
  const list = useMemo(() => query.data ?? [], [query.data]);
  const ids = useMemo(() => new Set(list.map((c) => c.stopId)), [list]);
  return { list, ids, error: query.error };
}

export function useCanManageAbsences() {
  const query = useQuery({ queryKey: ['canManageAbsences'], queryFn: fetchCanManageAbsences, staleTime: 5 * 60_000 });
  return query.data === true;
}

export function useAbsenceMutations() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ABSENCES_KEY });
    qc.invalidateQueries({ queryKey: ABSENCE_CONFLICTS_KEY });
  };
  const onError = (e: Error) => toast.error('השמירה נכשלה', { description: e.message });
  const save = useMutation({
    mutationFn: (v: { id?: string; input: AbsenceInput }) =>
      v.id ? updateAbsence(v.id, v.input).then(() => null) : createAbsence(v.input),
    onSuccess: refresh,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteAbsence(id),
    onSuccess: () => {
      refresh();
      toast.success('ההיעדרות נמחקה');
    },
    onError,
  });
  return { save, remove };
}
