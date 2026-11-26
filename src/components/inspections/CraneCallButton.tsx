import { useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Loader2, PhoneCall } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useRequestCraneCall } from '@/hooks/useCraneCalls';
import {
  CRANE_CALL_DEFAULT_TEXT, CRANE_CALL_FAULT_CODE, craneCallBlock, type CallMark,
} from '@/lib/crane-call';
import type { Crane } from '@/types/crane';

interface Props {
  crane: Crane;
  /** כל המנופים, כדי להציע את המנוף שבאמת אצל הלקוח כשזה חזר. */
  allCranes: Crane[];
  mark: CallMark;
  /** פתיחת חלון פרטים של מנוף אחר (המנוף החי של אותו לקוח). */
  onShowCrane?: (c: Crane) => void;
}

/**
 * תא "קריאה" בשורת המנוף (עידן 26/11/2026): תג של הקריאה הפתוחה, או כפתור שפותח קריאה בפריוריטי.
 * מנוף שחזר מהלקוח: הלחיצה מסבירה את הבלבול ומציעה את המנוף שבאמת אצל הלקוח.
 */
export function CraneCallButton({ crane, allCranes, mark, onShowCrane }: Props) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(CRANE_CALL_DEFAULT_TEXT);
  const req = useRequestCraneCall();
  const block = craneCallBlock(crane, allCranes);

  if (mark?.kind === 'open') {
    return (
      <span className="inline-flex flex-col leading-tight" title={mark.openedBy ? `נפתחה ע"י ${mark.openedBy}` : undefined}>
        <span className="font-semibold text-emerald-700">קריאה <bdi>{mark.docno}</bdi></span>
        <span className="text-xs text-muted-foreground">{shortDate(mark.openedAt)} · {mark.status}</span>
      </span>
    );
  }
  if (mark?.kind === 'sending') {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> נפתחת בפריוריטי…
      </span>
    );
  }

  const submit = async () => {
    try {
      await req.mutateAsync({ craneId: crane.id, text });
      toast.success('הבקשה נשלחה לפריוריטי');
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'פתיחת הקריאה נכשלה');
    }
  };

  return (
    <div className="flex flex-col items-start gap-1" onClick={(e) => e.stopPropagation()}>
      {(mark?.kind === 'failed' || mark?.kind === 'unknown') && (
        <span className="max-w-[220px] text-xs text-red-600" title={mark.error}>
          {mark.kind === 'unknown' ? 'לא ידוע אם נפתחה, לבדוק בפריוריטי' : `נכשל: ${mark.error}`}
        </span>
      )}
      <Button size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs" disabled={mark?.kind === 'unknown'}
        onClick={() => setOpen(true)}>
        <PhoneCall className="h-3.5 w-3.5" /> פתיחת קריאה
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg" onClick={(e) => e.stopPropagation()}>
          {block?.kind === 'returned' ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-amber-700">
                  <AlertTriangle className="h-5 w-5" /> המנוף הזה כבר לא אצל הלקוח
                </DialogTitle>
                <DialogDescription className="text-start leading-relaxed text-foreground">
                  לפי לוג התנועות בפריוריטי, מנוף <bdi>{crane.deviceNumber}</bdi> חזר מ{crane.customerName ?? 'הלקוח'} ב-
                  <bdi>{shortDate(block.returnedAt)}</bdi> ולא נשלח שוב. לכן הוא מופיע כאן "פג תוקף" למרות שאין
                  מה לבדוק אצל הלקוח. קריאה צריכה להיפתח על המנוף שנמצא אצלו היום.
                </DialogDescription>
              </DialogHeader>
              {block.others.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-sm font-semibold">אצל הלקוח רשום היום:</p>
                  {block.others.map((o) => (
                    <button key={o.id} type="button"
                      onClick={() => { setOpen(false); onShowCrane?.(allCranes.find((c) => c.id === o.id)!); }}
                      className="flex w-full items-center justify-between rounded-md border px-3 py-2 text-sm hover:bg-muted/50">
                      <span>מנוף <bdi className="font-mono">{o.deviceNumber}</bdi></span>
                      <span className="text-xs text-muted-foreground">{o.shipDate ? `נשלח ${shortDate(o.shipDate)}` : ''}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">אין אצל הלקוח מנוף אחר במאגר. כנראה אין לו מנוף היום.</p>
              )}
              <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>סגירה</Button></DialogFooter>
            </>
          ) : block ? (
            <>
              <DialogHeader>
                <DialogTitle>אי אפשר לפתוח קריאה</DialogTitle>
                <DialogDescription className="text-start">
                  {block.kind === 'cancelled' ? 'המנוף מבוטל.' : 'למנוף אין מספר לקוח, לכן פריוריטי לא תדע על מי לפתוח.'}
                </DialogDescription>
              </DialogHeader>
              <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>סגירה</Button></DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>פתיחת קריאת שירות בפריוריטי</DialogTitle>
                <DialogDescription className="text-start">
                  {crane.customerName} · מנוף <bdi className="font-mono">{crane.deviceNumber}</bdi> · <bdi>{crane.model}</bdi>
                </DialogDescription>
              </DialogHeader>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 rounded-md bg-muted/40 p-3 text-sm">
                <dt className="text-muted-foreground">סוג קריאה</dt><dd>טלפונית</dd>
                <dt className="text-muted-foreground">סוג שירות</dt><dd>תשלום מלא</dd>
                <dt className="text-muted-foreground">קוד תקלה</dt><dd><bdi>{CRANE_CALL_FAULT_CODE}</bdi> ביקורת כללית + הדגש שימוש לערסל</dd>
                <dt className="text-muted-foreground">לטיפול</dt><dd>אילונה</dd>
                <dt className="text-muted-foreground">סטטוס</dt><dd>לביצוע</dd>
              </dl>
              <label className="space-y-1 text-sm">
                <span className="font-semibold">תאור התקלה</span>
                <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className="text-base sm:text-sm" />
              </label>
              <p className="text-xs text-muted-foreground">כתובת, קופה, דגם ואחריות פריוריטי משלימה מכרטיס הלקוח והמכשיר.</p>
              <DialogFooter className="gap-2">
                <Button variant="outline" onClick={() => setOpen(false)}>ביטול</Button>
                <Button onClick={submit} disabled={req.isPending || !text.trim()}>
                  {req.isPending && <Loader2 className="h-4 w-4 animate-spin" />} פתיחת הקריאה
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function shortDate(iso: string): string {
  if (!iso) return '';
  const d = iso.length > 10 ? new Date(iso) : null;
  if (d) return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  const [y, m, day] = iso.split('-');
  return `${day}/${m}/${y}`;
}
