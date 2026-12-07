import { useState } from 'react';
import { CalendarOff, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAbsenceConflicts, useAbsenceMutations, useAbsences, useCanManageAbsences } from '@/hooks/useAbsences';
import { absenceRange, type Absence } from '@/lib/absence-rules';
import { toLocalDateStr } from '@/lib/calendar-meta';
import { AbsenceDialog } from './AbsenceDialog';

/**
 * "לא זמינים" במסך צוות השטח: מהיום והלאה. רק עמי, אבירם ועידן רואים כפתורים
 * (`can_manage_absences`); מנהל צוות אחר רואה את הרשימה בלבד.
 */
export function AbsencesPanel() {
  const { list, isLoading, error } = useAbsences();
  const conflicts = useAbsenceConflicts();
  const canManage = useCanManageAbsences();
  const { remove } = useAbsenceMutations();
  const [dialog, setDialog] = useState<{ existing: Absence | null } | null>(null);
  const today = toLocalDateStr(new Date());
  const upcoming = list.filter((a) => a.endDate >= today);
  const redCount = (id: string) => conflicts.list.filter((c) => c.absenceId === id).length;

  return (
    <section className="space-y-2 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <CalendarOff className="h-4 w-4 text-primary" />
            לא זמינים
          </h2>
          <p className="text-xs text-muted-foreground">
            בזמן הזה אי אפשר לשבץ להם כלום, בשום מסך.
          </p>
        </div>
        {canManage && (
          <Button size="sm" onClick={() => setDialog({ existing: null })}>
            <Plus className="ms-1 h-4 w-4" />
            סימון לא זמין
          </Button>
        )}
      </div>

      {error ? (
        <p className="text-sm text-red-700">טעינת ההיעדרויות נכשלה: {(error as Error).message}</p>
      ) : isLoading ? null : upcoming.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">אין היעדרויות מהיום והלאה.</p>
      ) : (
        <ul className="divide-y">
          {upcoming.map((a) => {
            const red = redCount(a.id);
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <span className="font-semibold">{a.assignee}</span>
                <span className="text-muted-foreground"><bdi>{absenceRange(a)}</bdi></span>
                {a.note && <span className="text-xs text-muted-foreground">· {a.note}</span>}
                {red > 0 && (
                  <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
                    {red === 1 ? 'עבודה אחת להעביר' : `${red} עבודות להעביר`}
                  </span>
                )}
                {canManage && (
                  <span className="ms-auto flex gap-1">
                    <Button variant="ghost" size="icon" className="h-7 w-7" title="עריכה"
                      onClick={() => setDialog({ existing: a })}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-red-600" title="מחיקה"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (window.confirm(`למחוק את ההיעדרות של ${a.assignee}?`)) remove.mutate(a.id);
                      }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <AbsenceDialog open={dialog !== null} existing={dialog?.existing} onClose={() => setDialog(null)} />
    </section>
  );
}
