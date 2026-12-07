import { CalendarOff } from 'lucide-react';
import { absenceShortLabel, type Absence } from '@/lib/absence-rules';

/**
 * פס אפור מקווקו בראש עמודת היום, שורה לכל עובד שלא זמין באותו יום.
 * רק תצוגה: החסימה עצמה במסד.
 */
export function DayAbsenceBands({ absences }: { absences: Absence[] }) {
  if (absences.length === 0) return null;
  return (
    <div className="space-y-1 border-b px-2 py-1.5">
      {absences.map((a) => (
        <div
          key={a.id}
          title={a.note ?? undefined}
          className="flex items-center gap-1.5 rounded-md border border-dashed border-slate-300 px-2 py-0.5 text-[11px] text-slate-600
            bg-[repeating-linear-gradient(135deg,#f1f5f9_0_6px,#e2e8f0_6px_12px)]"
        >
          <CalendarOff className="h-3 w-3 flex-shrink-0" />
          <span className="truncate font-semibold">{a.assignee}</span>
          <span className="truncate">· {a.startTime ? absenceShortLabel(a) : 'לא זמין'}</span>
        </div>
      ))}
    </div>
  );
}

/** תג קטן ליד שם העובד בקבוצה שלו ביומן. */
export function AbsentBadge({ absence }: { absence: Absence | null }) {
  if (!absence) return null;
  return (
    <span className="rounded bg-white/70 px-1 text-[10px] font-bold text-red-700">
      {absence.startTime ? absenceShortLabel(absence) : 'לא זמין'}
    </span>
  );
}
