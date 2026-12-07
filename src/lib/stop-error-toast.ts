import { toast } from 'sonner';
import { ABSENCE_HINT, absenceBlockMessage } from './absence-rules';

/**
 * הודעת שגיאה על כתיבה לעצירה. חסימת היעדרות מהמסד ("לא ניתן לשבץ לדוד ב-14/12:
 * לא זמין ...") מוצגת ככותרת, בלי הקידומת הטכנית ובלי "שגיאה", כי זו לא תקלה.
 */
export function toastStopError(title: string, err: unknown): void {
  const absence = absenceBlockMessage(err);
  if (absence) {
    toast.error(absence, { description: ABSENCE_HINT });
    return;
  }
  toast.error(title, { description: err instanceof Error ? err.message : undefined });
}
