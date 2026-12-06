// קבצים בבועת שיחה בתיבת השיחות: שורת אטב, ותמונה קטנה שנפתחת בחלון גדול באותו מסך.
// הופרד מ-InboxBoard ב-06/12/2026 (1,371 שורות, מעל התקרה) כשהתמונה עברה מלשונית חדשה לחלון.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, FileText, Film, Image as ImageIcon, Loader2, Mic, Paperclip, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { attachmentUrl, attachmentDownloadUrl, type WaAttachment } from '@/lib/wa-inbox';

/**
 * ⭐ **הכתובת החתומה נשמרת במטמון של react-query ולא נמשכת בכל ציור.**
 * השרשור מתרענן כל כמה שניות, ובלי מטמון כל רענון היה מבקש חתימה חדשה
 * לכל תמונה, והתמונה הייתה מהבהבת. החתימה חיה חמש דקות, ולכן היא נחשבת
 * טרייה ארבע: העדכון תמיד מקדים את הפקיעה.
 */
const MEDIA_STALE_MS = 4 * 60 * 1000;

function useAttachmentUrl(messageId: string, index: number, enabled: boolean) {
  return useQuery({
    queryKey: ['wa-media', messageId, index],
    queryFn: () => attachmentUrl(messageId, index),
    enabled,
    staleTime: MEDIA_STALE_MS,
    gcTime: MEDIA_STALE_MS,
    refetchOnWindowFocus: false,
    retry: 1,
  });
}

const KIND_ICON = {
  pdf: FileText,
  image: ImageIcon,
  video: Film,
  audio: Mic,
  file: Paperclip,
} as const;

export function AttachmentPill({ messageId, att }: { messageId: string; att: WaAttachment }) {
  const [busy, setBusy] = useState(false);
  const Icon = KIND_ICON[att.kind] ?? Paperclip;

  async function open() {
    setBusy(true);
    try {
      const url = await attachmentUrl(messageId, att.index);
      window.open(url, '_blank', 'noopener');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'לא הצלחתי לפתוח את הקובץ');
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      onClick={open}
      disabled={busy}
      title={att.ready ? 'פתח את הקובץ' : 'הקובץ לא הועתק אלינו'}
      className={`mt-1.5 flex w-full items-center gap-1.5 rounded-lg border border-slate-900/10 px-2 py-1 text-xs transition hover:bg-white disabled:opacity-60 ${
        att.ready ? 'bg-white/70' : 'bg-white/40 text-muted-foreground'
      }`}
    >
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Icon className="h-3 w-3 shrink-0" />}
      <bdi className="truncate">{att.name}</bdi>
    </button>
  );
}

/**
 * תמונה מוצגת קטנה בתוך הבועה, ולא כשורת אטב.
 *
 * 🔴 **"קובץ מצורף" על תמונה הוא מסך שמסתיר את מה שהלקוח שלח.** לקוח
 * ששולח צילום של תקלה, של מד מונה או של חתימה מצפה שיראו אותו, ולחיצה
 * שפותחת לשונית חדשה בשביל כל תמונה היא מס על כל שיחה.
 * לכן (עידן 06/12/2026) היא נפתחת בחלון גדול באותו מסך; סגירה ב-Esc, בלחיצה בחוץ או ב-X.
 *
 * ⭐ ואם החתימה נכשלה או שהתמונה לא נטענה, יורדים חזרה לשורת האטב.
 * ריבוע שבור הוא בדיוק סוג הכשל השקט שמלמד לא לסמוך על המסך.
 */
export function ImageThumb({ messageId, att }: { messageId: string; att: WaAttachment }) {
  const [broken, setBroken] = useState(false);
  const [saving, setSaving] = useState(false);
  const [zoom, setZoom] = useState(false);
  const { data: url, isError } = useAttachmentUrl(messageId, att.index, !broken);

  // שמירה למחשב בלחיצה אחת (בקשת עידן, 31/08/2026): כתובת חתומה עם
  // content-disposition של הורדה, והדפדפן שומר בלי לעזוב את המסך.
  async function save() {
    setSaving(true);
    try {
      const dl = await attachmentDownloadUrl(messageId, att.index);
      const a = document.createElement('a');
      a.href = dl;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'לא הצלחתי לשמור את הקובץ');
    } finally {
      setSaving(false);
    }
  }

  if (isError || broken) return <AttachmentPill messageId={messageId} att={att} />;
  if (!url) return <div className="mt-1.5 h-28 w-40 animate-pulse rounded-lg bg-slate-900/5" />;

  return (
    <div className="relative mt-1.5 w-fit">
      <button
        onClick={() => setZoom(true)}
        title="הגדלה"
        className="block overflow-hidden rounded-lg border border-slate-900/10 transition hover:opacity-90"
      >
        <img
          src={url}
          alt={att.name}
          loading="lazy"
          onError={() => setBroken(true)}
          className="max-h-56 w-auto max-w-full object-contain"
        />
      </button>
      <button
        onClick={save}
        disabled={saving}
        title="שמור למחשב"
        className="absolute end-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow-sm ring-1 ring-slate-900/10 transition hover:bg-white disabled:opacity-60"
      >
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
      </button>
      <Dialog open={zoom} onOpenChange={setZoom}>
        <DialogContent
          showCloseButton={false}
          aria-describedby={undefined}
          dir="rtl"
          className="w-auto max-w-[min(92vw,1100px)] gap-0 border-0 bg-slate-950 p-0 sm:max-w-[min(92vw,1100px)]"
        >
          <DialogTitle className="sr-only">{att.name}</DialogTitle>
          <img src={url} alt={att.name} className="h-[85vh] w-auto max-w-[92vw] rounded-lg object-contain" />
          <div className="absolute end-2 top-2 flex gap-1.5">
            <button type="button" onClick={save} disabled={saving} title="שמור למחשב" className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow ring-1 ring-slate-900/10 hover:bg-white disabled:opacity-60">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            </button>
            <button type="button" onClick={() => setZoom(false)} aria-label="סגירה" className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow ring-1 ring-slate-900/10 hover:bg-white disabled:opacity-60">
              <X className="h-4 w-4" />
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
