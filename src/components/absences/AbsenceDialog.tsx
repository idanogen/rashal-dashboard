import { useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useAssignees } from '@/hooks/useAssignees';
import { useAbsenceMutations } from '@/hooks/useAbsences';
import { fetchAbsenceConflicts, type AbsenceConflict } from '@/lib/absences';
import { validateAbsenceInput, type Absence } from '@/lib/absence-rules';
import { toLocalDateStr } from '@/lib/calendar-meta';

interface Props {
  open: boolean;
  onClose: () => void;
  /** עריכה של היעדרות קיימת (לקצר, להאריך, לתקן). בלי = חדשה. */
  existing?: Absence | null;
  /** עובד שנבחר מראש (לחיצה על "לא זמין" בשורה שלו). */
  presetAssignee?: string;
}

const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/**
 * סימון "לא זמין" לעובד: יום, כמה ימים, או שעות בכל אחד מהימים.
 *
 * 🔴 אחרי השמירה בודקים מה כבר שובץ לו בזמן הזה (הכרעה 07/12: שומרים, ומראים
 * רשימה לטיפול). אותן עבודות אדומות ביומן עד שמעבירים. אין העברה המונית: כל
 * העברה של קריאה כותבת שם טכנאי לפריוריטי.
 */
export function AbsenceDialog(props: Props) {
  // הטופס נבנה מחדש בכל פתיחה, כך שהערכים ההתחלתיים נלקחים מהפתיחה ולא מאפקט.
  if (!props.open) return null;
  return <AbsenceDialogBody key={props.existing?.id ?? 'new'} {...props} />;
}

function AbsenceDialogBody({ open, onClose, existing, presetAssignee }: Props) {
  const { active } = useAssignees();
  const { save } = useAbsenceMutations();
  const [today] = useState(() => toLocalDateStr(new Date()));
  const [assignee, setAssignee] = useState(existing?.assignee ?? presetAssignee ?? '');
  const [startDate, setStartDate] = useState(existing?.startDate ?? today);
  const [endDate, setEndDate] = useState(existing?.endDate ?? today);
  const [partial, setPartial] = useState(!!existing?.startTime);
  const [startTime, setStartTime] = useState(existing?.startTime ?? '08:00');
  const [endTime, setEndTime] = useState(existing?.endTime ?? '12:00');
  const [note, setNote] = useState(existing?.note ?? '');
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<AbsenceConflict[] | null>(null);

  const submit = async () => {
    const problem = validateAbsenceInput({ assignee, startDate, endDate, partial, startTime, endTime });
    if (problem) return setError(problem);
    setError(null);
    const input = {
      assignee,
      startDate,
      endDate,
      startTime: partial ? startTime : null,
      endTime: partial ? endTime : null,
      note: note.trim() || null,
    };
    try {
      const created = await save.mutateAsync({ id: existing?.id, input });
      const absenceId = existing?.id ?? created?.id;
      const all = await fetchAbsenceConflicts(startDate, endDate);
      const mine = all.filter((c) => c.absenceId === absenceId);
      if (mine.length === 0) return onClose();
      setConflicts(mine);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'השמירה נכשלה');
    }
  };

  if (conflicts) {
    return (
      <Dialog open={open} onOpenChange={onClose}>
        <DialogContent className="sm:max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle>נשמר. ל{assignee} כבר משובצות {conflicts.length} עבודות בזמן הזה</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            הן מסומנות באדום ביומן עד שמעבירים אותן לעובד אחר או ליום אחר. עד אז הלקוח יקבל
            תזכורת כרגיל.
          </p>
          <ul className="max-h-64 space-y-1.5 overflow-y-auto">
            {conflicts.map((c) => (
              <li key={c.stopId} className="flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm">
                <AlertTriangle className="h-4 w-4 flex-shrink-0 text-red-600" />
                <span className="font-medium"><bdi>{ddmm(c.date)}</bdi></span>
                <span className="truncate">{c.customerName}</span>
                {c.timeWindowStart && (
                  <span className="ms-auto text-xs text-muted-foreground" dir="ltr">
                    {c.timeWindowStart}-{c.timeWindowEnd}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button onClick={onClose}>הבנתי</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md" dir="rtl">
        <DialogHeader>
          <DialogTitle>{existing ? 'עריכת היעדרות' : 'סימון לא זמין'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs">עובד</Label>
            <Select value={assignee} onValueChange={setAssignee}>
              <SelectTrigger className="w-full"><SelectValue placeholder="בחירת עובד" /></SelectTrigger>
              <SelectContent>
                {active.map((a) => <SelectItem key={a.name} value={a.name}>{a.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="abs-from" className="text-xs">מתאריך</Label>
              <Input id="abs-from" type="date" dir="ltr" value={startDate} onChange={(e) => {
                setStartDate(e.target.value);
                if (e.target.value > endDate) setEndDate(e.target.value);
              }} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="abs-to" className="text-xs">עד תאריך (כולל)</Label>
              <Input id="abs-to" type="date" dir="ltr" value={endDate} min={startDate} onChange={(e) => setEndDate(e.target.value)} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={partial} onCheckedChange={(v) => setPartial(v === true)} />
            רק חלק מהיום
          </label>
          {partial && (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="abs-t1" className="text-xs">משעה</Label>
                <Input id="abs-t1" type="time" dir="ltr" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="abs-t2" className="text-xs">עד שעה</Label>
                <Input id="abs-t2" type="time" dir="ltr" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
              </div>
              <p className="col-span-2 text-xs text-muted-foreground">
                אפשר לשבץ לו בימים האלה. חלון שעות שנופל על השעות האלה ייחסם בתיאום.
              </p>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="abs-note" className="text-xs">הערה (לא חובה)</Label>
            <Input id="abs-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose}>ביטול</Button>
          <Button onClick={submit} disabled={save.isPending}>
            {save.isPending && <Loader2 className="ms-1 h-4 w-4 animate-spin" />}
            שמירה
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
