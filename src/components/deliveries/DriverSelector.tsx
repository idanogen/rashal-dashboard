import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { type AssigneeName } from '@/types/route';
import { useAssignees } from '@/hooks/useAssignees';
import { Truck, Package } from 'lucide-react';
import { useAbsences } from '@/hooks/useAbsences';
import { absenceShortLabel, blocksWholeDay } from '@/lib/absence-rules';

interface DriverSelectorProps {
  open: boolean;
  onClose: () => void;
  onSelectDriver: (driver: AssigneeName) => void;
  orderInfo?: string;
  customerName?: string;
  /** רשימת המשובצים להצגה. ברירת המחדל היא כל הצוות הפעיל מטבלת `assignees`. */
  assignees?: AssigneeName[];
  /** כותרת הדיאלוג — ברירת מחדל "בחר נהג למשלוח". */
  title?: string;
  /** היום שאליו משבצים (YYYY-MM-DD). עובד שלא זמין כל היום מוצג אפור ולא לבחירה. */
  date?: string;
}

export function DriverSelector({
  open,
  onClose,
  onSelectDriver,
  orderInfo,
  customerName,
  assignees,
  title = 'בחר עובד',
  date,
}: DriverSelectorProps) {
  const team = useAssignees();
  const { lookup } = useAbsences();
  const list = assignees ?? team.assignable;
  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md" dir="rtl">
        <DialogHeader>
          <DialogTitle className="text-base">{title}</DialogTitle>
        </DialogHeader>

        {orderInfo && (
          <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10">
              <Package className="h-4 w-4 text-primary" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold">{orderInfo}</div>
              {customerName && (
                <div className="truncate text-xs text-muted-foreground">
                  {customerName}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3 py-2">
          {list.map((name) => {
            const absence = date ? lookup(name, date) : null;
            const blocked = blocksWholeDay(absence);
            return (
            <button
              key={name}
              disabled={blocked}
              title={blocked ? 'לא זמין ביום הזה, אי אפשר לשבץ' : undefined}
              className="group relative flex h-24 flex-col items-center justify-center gap-2.5 rounded-xl border border-primary/20 bg-gradient-to-br
                from-primary/10 to-primary/5 transition-all duration-200 hover:shadow-md hover:ring-2 hover:ring-primary/30 active:scale-[0.97]
                disabled:cursor-not-allowed disabled:from-muted disabled:to-muted disabled:opacity-60 disabled:hover:shadow-none disabled:hover:ring-0"
              onClick={() => onSelectDriver(name)}
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-background/80 text-primary shadow-sm
                transition-transform group-hover:scale-110">
                <Truck className="h-5 w-5" />
              </div>
              <span className="text-sm font-medium">{name}</span>
              {absence && (
                <span className="-mt-2 text-[10px] font-semibold leading-none text-red-700">{absenceShortLabel(absence)}</span>
              )}
            </button>
            );
          })}
        </div>

        <Button
          variant="ghost"
          onClick={onClose}
          className="w-full text-muted-foreground hover:text-foreground"
        >
          ביטול
        </Button>
      </DialogContent>
    </Dialog>
  );
}
