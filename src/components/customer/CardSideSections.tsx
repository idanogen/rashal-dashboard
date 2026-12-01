import { toast } from 'sonner';
import { FileText, MessageSquare, Star, FileSignature, Camera } from 'lucide-react';
import { Section } from '@/components/customer/CardParts';
import type { StopDocState } from '@/hooks/useStopDocs';
import { signedDocRows } from '@/lib/signed-docs';
import { openPrivateFile } from '@/lib/sb-open';
import type { CustomerCardData } from '@/lib/customer-card';

/**
 * לשוניות המשנה של כרטיס הלקוח (01/12/2026). וואטסאפ, סקרים ומסמכים עברו לכאן
 * כמו שהם מהכרטיס הקודם; "מסמכים חתומים" ו"תמונות" אוספים מכל הביקורים.
 */

const money = (n: number | null | undefined) =>
  n == null ? '' : `₪${Number(n).toLocaleString('he-IL', { maximumFractionDigits: 0 })}`;
const date = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('he-IL') : '');

export function WaAndSurveys({ data }: { data: CustomerCardData }) {
  const surveys = data.surveys ?? [];
  if (!data.wa && surveys.length === 0) {
    return <div className="rounded-xl border bg-slate-50 p-6 text-center text-sm text-muted-foreground">אין שיחת וואטסאפ או סקרים ללקוח.</div>;
  }
  return (
    <div className="grid gap-2 md:grid-cols-2">
      {data.wa && (
        <Section title="וואטסאפ" icon={MessageSquare} count={data.wa.messageCount ?? undefined}>
          <div className="space-y-1.5">
            {(data.wa.messages ?? []).slice(-6).map((m, i) => (
              <div
                key={i}
                className={`rounded-lg px-2 py-1 text-[11.5px] ${m.direction === 'out' ? 'bg-emerald-50 text-emerald-900' : 'bg-slate-50'}`}
              >
                {m.body || <span className="text-muted-foreground">קובץ</span>}
              </div>
            ))}
            <a
              href={`/inbox?phone=${encodeURIComponent(data.wa.phone ?? '')}`}
              className="block pt-1 text-center text-[11px] text-blue-700 hover:underline"
            >
              פתח את השיחה
            </a>
          </div>
        </Section>
      )}
      {surveys.length > 0 && (
        <Section title="סקרי שביעות רצון" icon={Star} count={surveys.length}>
          <div className="space-y-1.5">
            {surveys.map((s, i) => (
              <div key={i} className="rounded-lg bg-slate-50 px-2 py-1.5 text-[11.5px]">
                <div className="font-semibold text-slate-800">
                  {s.q1 ?? 'בלי ציון'} מתוך 5 · <bdi>{date(s.at)}</bdi>{s.driver ? ` · ${s.driver}` : ''}
                </div>
                {s.comment && <div className="text-muted-foreground">"{s.comment}"</div>}
              </div>
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}

/** תעודות משלוח וחשבוניות, כמו בכרטיס הקודם. */
export function DocumentsSection({ data }: { data: CustomerCardData }) {
  const notes = data.documents?.notes ?? [];
  const invoices = data.documents?.invoices ?? [];
  if (notes.length === 0 && invoices.length === 0) {
    return <div className="rounded-xl border bg-slate-50 p-6 text-center text-sm text-muted-foreground">אין תעודות משלוח או חשבוניות ללקוח.</div>;
  }
  return (
    <Section title="תעודות וחשבוניות" icon={FileText}>
      <div className="space-y-1">
        {notes.map((n, i) => (
          <div key={`n${i}`} className="flex items-center justify-between gap-2 text-[11.5px]">
            <span className="flex items-center gap-1.5">
              <bdi className="font-mono text-blue-700">{n.ref}</bdi>
              <span className="text-muted-foreground">תעודה{n.status ? ` · ${n.status}` : ''}</span>
            </span>
            <span className="text-muted-foreground"><bdi>{date(n.date)}</bdi></span>
          </div>
        ))}
        {invoices.map((v, i) => (
          <div key={`i${i}`} className="flex items-center justify-between gap-2 text-[11.5px]">
            <span className="flex items-center gap-1.5">
              <bdi className="font-mono text-blue-700">{v.ref}</bdi>
              <span className="text-muted-foreground">חשבונית · <bdi>{date(v.date)}</bdi></span>
            </span>
            <span className="text-muted-foreground"><bdi>{money(v.total)}</bdi></span>
          </div>
        ))}
      </div>
    </Section>
  );
}

export interface SignedItem { stopId: string; context: string }

/** כל הטפסים החתומים של הלקוח, מכל הביקורים, החדש למעלה. */
export function AllSignedDocs({ items, docs }: { items: SignedItem[]; docs: Record<string, StopDocState> | undefined }) {
  const fail = (e: Error) => toast.error(`פתיחת המסמך נכשלה: ${e.message}`);
  const rows = items
    .flatMap((it) => signedDocRows(docs?.[it.stopId]?.signed ?? []).map((r) => ({ ...r, context: it.context })))
    .sort((a, b) => b.signedAt.localeCompare(a.signedAt));
  if (rows.length === 0) {
    return <div className="rounded-xl border bg-slate-50 p-6 text-center text-sm text-muted-foreground">אין מסמכים חתומים ללקוח.</div>;
  }
  return (
    <div className="grid gap-1.5 sm:grid-cols-2">
      {rows.map((r) => (
        <button
          key={r.pdfPath}
          type="button"
          onClick={() => openPrivateFile('signed-forms', r.pdfPath).catch(fail)}
          className="flex items-start gap-2 rounded-xl border bg-white px-3 py-2 text-start hover:bg-slate-50"
        >
          <FileSignature className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span className="min-w-0">
            <span className="block text-[12.5px] font-semibold text-slate-800">{r.label}</span>
            <span className="block text-[11px] text-muted-foreground"><bdi>{r.when}</bdi> · {r.context}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export interface PhotoItem { url: string; context: string }

export function AllPhotos({ photos }: { photos: PhotoItem[] }) {
  if (photos.length === 0) {
    return <div className="rounded-xl border bg-slate-50 p-6 text-center text-sm text-muted-foreground">אין תמונות מהשטח ללקוח.</div>;
  }
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
      {photos.map((p) => (
        <button key={p.url} type="button" onClick={() => window.open(p.url, '_blank', 'noopener')} className="text-start">
          <img src={p.url} alt={p.context} loading="lazy" className="aspect-square w-full rounded-lg border object-cover hover:opacity-90" />
          <span className="mt-0.5 flex items-center gap-1 truncate text-[10.5px] text-muted-foreground">
            <Camera className="h-3 w-3 shrink-0" />{p.context}
          </span>
        </button>
      ))}
    </div>
  );
}
