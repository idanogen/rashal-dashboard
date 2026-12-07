import { supabase } from './supabase';
import type { Absence } from './absence-rules';

/**
 * קריאה וכתיבה של היעדרויות. הכתיבה נאכפת ב-RLS (`can_manage_absences`:
 * עמי, אבירם ועידן), הקריאה לכל המשרד. החסימה על שיבוץ חיה במסד.
 */

interface Row {
  id: string;
  assignee: string;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
  note: string | null;
}

const toAbsence = (r: Row): Absence => ({
  id: r.id,
  assignee: r.assignee,
  startDate: r.start_date,
  endDate: r.end_date,
  startTime: r.start_time ? r.start_time.slice(0, 5) : null,
  endTime: r.end_time ? r.end_time.slice(0, 5) : null,
  note: r.note,
});

/** כל ההיעדרויות שמסתיימות ב-`fromDate` ואחריו. */
export async function fetchAbsences(fromDate: string): Promise<Absence[]> {
  const { data, error } = await supabase
    .from('assignee_absences')
    .select('id, assignee, start_date, end_date, start_time, end_time, note')
    .gte('end_date', fromDate)
    .order('start_date', { ascending: true });
  if (error) throw new Error(`fetchAbsences: ${error.message}`);
  return (data as Row[]).map(toAbsence);
}

export interface AbsenceInput {
  assignee: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  note: string | null;
}

export async function createAbsence(v: AbsenceInput): Promise<Absence> {
  const { data, error } = await supabase
    .from('assignee_absences')
    .insert({
      assignee: v.assignee,
      start_date: v.startDate,
      end_date: v.endDate,
      start_time: v.startTime,
      end_time: v.endTime,
      note: v.note,
    })
    .select('id, assignee, start_date, end_date, start_time, end_time, note')
    .single();
  if (error) throw new Error(error.message);
  return toAbsence(data as Row);
}

export async function updateAbsence(id: string, v: AbsenceInput): Promise<void> {
  const { data, error } = await supabase
    .from('assignee_absences')
    .update({
      assignee: v.assignee,
      start_date: v.startDate,
      end_date: v.endDate,
      start_time: v.startTime,
      end_time: v.endTime,
      note: v.note,
    })
    .eq('id', id)
    .select('id');
  if (error) throw new Error(error.message);
  // עדכון שתפס אפס שורות אינו שגיאה ב-PostgREST: RLS סירב בשקט.
  if (!data || data.length === 0) throw new Error('אין הרשאה לעדכן היעדרות');
}

export async function deleteAbsence(id: string): Promise<void> {
  const { data, error } = await supabase.from('assignee_absences').delete().eq('id', id).select('id');
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error('אין הרשאה למחוק היעדרות');
}

export async function fetchCanManageAbsences(): Promise<boolean> {
  const { data, error } = await supabase.rpc('can_manage_absences');
  if (error) throw new Error(`can_manage_absences: ${error.message}`);
  return data === true;
}

export interface AbsenceConflict {
  stopId: string;
  absenceId: string;
  driver: string;
  date: string;
  customerName: string;
  sourceType: string;
  timeWindowStart: string | null;
  timeWindowEnd: string | null;
}

/** עבודות שעוד לא בוצעו ונופלות על היעדרות (שנשמרה אחרי השיבוץ). */
export async function fetchAbsenceConflicts(from: string, to: string): Promise<AbsenceConflict[]> {
  const { data, error } = await supabase.rpc('absence_conflicts', { p_from: from, p_to: to });
  if (error) throw new Error(`absence_conflicts: ${error.message}`);
  return ((data ?? []) as Array<Record<string, string | null>>).map((r) => ({
    stopId: r.stop_id as string,
    absenceId: r.absence_id as string,
    driver: r.driver as string,
    date: r.delivery_date as string,
    customerName: (r.customer_name as string) ?? '',
    sourceType: (r.source_type as string) ?? '',
    timeWindowStart: r.time_window_start,
    timeWindowEnd: r.time_window_end,
  }));
}
