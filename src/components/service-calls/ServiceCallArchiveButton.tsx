import { Archive, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { archiveCallManually, restoreArchivedCall } from '@/lib/calls-archive';

/**
 * "העבר לארכיון" ידני על קריאת שירות (עידן 01/12/2026), כמו בהזמנות.
 * מסתיר בדשבורד בלבד: הקריאה נשארת פתוחה בפריוריטי. הפיך: "בטל" בהודעה, ומסך הארכיון מחזיר.
 */
export function ServiceCallArchiveButton({ callId, label, onDone }: { callId: string; label: string; onDone: () => void }) {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['serviceCalls'] });
    qc.invalidateQueries({ queryKey: ['callsArchive'] });
  };
  const undo = () =>
    restoreArchivedCall(callId).then(
      () => { refresh(); toast.success('הקריאה חזרה לרשימה'); },
      (e) => toast.error('לא הוחזרה', { description: e instanceof Error ? e.message : undefined }),
    );
  const archive = useMutation({
    mutationFn: () => archiveCallManually(callId),
    onSuccess: () => {
      refresh();
      onDone();
      toast.success(`${label} עברה לארכיון`, {
        description: 'בפריוריטי היא נשארת פתוחה',
        action: { label: 'בטל', onClick: () => void undo() },
      });
    },
    onError: (e) => toast.error('הקריאה לא עברה לארכיון', { description: e instanceof Error ? e.message : undefined }),
  });

  return (
    <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground" onClick={() => archive.mutate()} disabled={archive.isPending}>
      {archive.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />}
      העבר לארכיון
    </Button>
  );
}
