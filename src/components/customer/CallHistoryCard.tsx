import { useState } from 'react';
import { ChevronDown, FileSignature, Camera, MessageCircle, Repeat, Info } from 'lucide-react';
import { MatchTag } from '@/components/customer/CardParts';
import { VisitDocs } from '@/components/customer/CustomerTimeline';
import { StopCallInfoSheet } from '@/components/driver/StopCallInfoSheet';
import type { StopDocState } from '@/hooks/useStopDocs';
import { HEALTH_FUND_LABEL, recordFund } from '@/lib/health-fund';
import {
  callNotes, callPhotos, callTone, reportedText, visitTimes,
  type CustomerCall, type CallTone,
} from '@/lib/customer-calls';
import type { ServiceCall } from '@/types/service-call';

/**
 * קריאת שירות אחת בכרטיס הלקוח החדש (עידן 01/12/2026, לפי המוקאפ שאושר).
 * סגורה: תאריך, מה דווח, מי ביקר, סטטוס ומונים. פתוחה: מה הלקוח דיווח, מה נעשה בכל
 * ביקור, הטפסים החתומים, התמונות וההערות. "כל פרטי הקריאה" פותח את הגיליון הקיים
 * (תמונות מהלקוח, טופס פריוריטי, היסטוריית מכשיר), לא עותק שני שלו.
 */

const TONE: Record<CallTone, { pill: string; dot: string }> = {
  done: { pill: 'bg-emerald-50 text-emerald-800 border-emerald-200', dot: 'bg-emerald-500' },
  open: { pill: 'bg-blue-50 text-blue-800 border-blue-200', dot: 'bg-blue-500' },
  cancelled: { pill: 'bg-slate-100 text-slate-500 border-slate-200', dot: 'bg-slate-300' },
};

const day = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit' }) : '';
const CHIP = 'inline-flex items-center gap-1 rounded-md bg-slate-50 px-1.5 py-0.5 text-[11px] text-slate-600';
const H = 'mb-1 text-[11.5px] font-bold text-slate-500';

export interface CardCustomer { name: string | null; customerNumber: string | null; phone: string | null; city: string | null; address: string | null }

function asServiceCall(c: CustomerCall, who: CardCustomer): ServiceCall {
  return {
    id: c.id, customerName: who.name ?? '', created: c.openedAt, customerNumber: who.customerNumber ?? undefined,
    phone: who.phone ?? undefined, city: who.city ?? undefined, address: who.address ?? undefined,
    deviceSerial: c.deviceSerial ?? undefined, deviceName: c.deviceName ?? undefined,
    deviceDesc: c.deviceDesc ?? undefined, priorityStatus: c.priorityStatus ?? undefined,
  };
}

/** מי ביקר ומתי, בשורה אחת לכותרת הסגורה. */
function visitLine(c: CustomerCall): string {
  const done = c.visits.filter((v) => v.status === 'completed');
  if (done.length > 1) return `${done.length} ביקורים · אחרון של ${done[done.length - 1].driver ?? 'טכנאי'} ${day(done[done.length - 1].date)}`;
  if (done.length === 1) return `ביקור של ${done[0].driver ?? 'טכנאי'} ${day(done[0].date)}`;
  const planned = c.visits.find((v) => v.status === 'planned' || v.status === 'in_progress');
  if (planned) return `משובץ ל${planned.driver ?? ''} ${day(planned.date)}`;
  if (c.closedBy && callTone(c) === 'done') return `טופל ע"י ${c.closedBy}${c.closedOn ? ` · ${day(c.closedOn)}` : ''}`;
  return '';
}

export function CallHistoryCard({
  call: c, customer, docs, defaultOpen = false, highlight = false,
}: {
  call: CustomerCall;
  customer: CardCustomer;
  docs: Record<string, StopDocState> | undefined;
  defaultOpen?: boolean;
  highlight?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [sheet, setSheet] = useState(false);
  const tone = callTone(c);
  const reported = reportedText(c);
  const photos = callPhotos(c);
  const notes = callNotes(c);
  const forms = c.visits.reduce((n, v) => n + (docs?.[v.id]?.signed.length ?? 0), 0);
  const visits = c.visits.filter((v) => v.status === 'completed' || v.status === 'not_completed');
  const fund = recordFund(c.payerFund, c.healthFund);
  const opened = new Date(c.openedAt);

  return (
    <div
      data-call={c.docno ?? undefined}
      className={`overflow-hidden rounded-xl border bg-white ${highlight ? 'ring-2 ring-amber-300' : ''}`}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-start gap-3 px-3 py-2.5 text-start hover:bg-slate-50/70"
      >
        <div className="w-11 shrink-0 text-center">
          <div className="font-mono text-[13px] font-bold text-slate-800">{day(c.openedAt)}</div>
          <div className="font-mono text-[10.5px] text-muted-foreground">{opened.getFullYear()}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <bdi className="font-mono text-[11.5px] font-semibold text-blue-700">{c.docno}</bdi>
            <span className="truncate text-[13.5px] font-semibold text-slate-900">{reported || c.deviceName || 'קריאת שירות'}</span>
            <MatchTag kind={c.match} />
          </div>
          <div className="mt-0.5 text-[11.5px] text-muted-foreground">
            {[c.openedBy && `נפתחה ע"י ${c.openedBy}`, c.callType, visitLine(c)].filter(Boolean).join(' · ')}
          </div>
          <div className="mt-1 flex flex-wrap gap-1">
            {visits.length > 1 && <span className={CHIP}><Repeat className="h-3 w-3" />{visits.length} ביקורים</span>}
            {forms > 0 && <span className={CHIP}><FileSignature className="h-3 w-3" />{forms} טפסים</span>}
            {photos.length > 0 && <span className={CHIP}><Camera className="h-3 w-3" />{photos.length}</span>}
            {notes.length > 0 && <span className={CHIP}><MessageCircle className="h-3 w-3" />{notes.length}</span>}
          </div>
        </div>
        <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${TONE[tone].pill}`}>
          {c.priorityStatus ?? c.status}
        </span>
        <ChevronDown className={`mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="space-y-3 border-t bg-slate-50/40 px-3 py-3">
          <div>
            <div className={H}>מה הלקוח דיווח</div>
            <div className="text-[13px] text-slate-800">{reported || 'אין תאור תקלה בקריאה'}</div>
            <div className="mt-0.5 text-[11.5px] text-muted-foreground">
              {[c.deviceDesc || c.deviceName, c.deviceSerial && `סידורי ${c.deviceSerial}`,
                fund !== 'none' && `קופה: ${HEALTH_FUND_LABEL[fund]}`].filter(Boolean).join(' · ')}
            </div>
          </div>

          <div>
            <div className={H}>מה נעשה</div>
            {visits.length === 0 && (
              <div className="text-[12.5px] text-slate-600">{visitLine(c) || 'אין ביקור רשום אצלנו לקריאה הזו'}</div>
            )}
            <div className="space-y-2">
              {visits.map((v) => (
                <div key={v.id} className="rounded-lg border bg-white px-2.5 py-2">
                  <div className="text-[12.5px] font-semibold text-slate-800">
                    {v.driver ?? 'טכנאי'} · <bdi>{day(v.date)}</bdi>
                    {visitTimes(v) && <span className="font-normal text-muted-foreground"> · {visitTimes(v)}</span>}
                    {v.status === 'not_completed' && <span className="ms-1 text-red-700">לא בוצע</span>}
                  </div>
                  {(v.note || v.reason) && <div className="text-[12.5px] text-slate-700">{v.note || v.reason}</div>}
                  {v.officeNote && <div className="text-[11.5px] text-red-700">הערת משרד: {v.officeNote}</div>}
                  <VisitDocs stopId={v.id} state={docs?.[v.id]} />
                </div>
              ))}
            </div>
          </div>

          {photos.length > 0 && (
            <div>
              <div className={H}>תמונות מהשטח</div>
              <div className="flex flex-wrap gap-1.5">
                {photos.map((p) => (
                  <img
                    key={p.url}
                    src={p.url}
                    alt={`תמונה של ${p.by ?? ''}`}
                    loading="lazy"
                    className="h-20 w-20 cursor-pointer rounded-md border object-cover hover:opacity-90"
                    onClick={() => window.open(p.url, '_blank', 'noopener')}
                  />
                ))}
              </div>
            </div>
          )}

          {notes.length > 0 && (
            <div>
              <div className={H}>הערות ושיחה</div>
              <div className="space-y-1">
                {notes.map((n, i) => (
                  <div key={i} className="text-[12.5px] leading-snug">
                    <span className="font-semibold text-slate-600">{n.by ?? ''}</span>
                    <span className="text-[10.5px] text-muted-foreground"> · {day(n.at)}: </span>
                    <span className="text-slate-800">{n.text}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setSheet(true)}
            className="inline-flex items-center gap-1 rounded-lg border bg-white px-2 py-1 text-[11.5px] font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Info className="h-3.5 w-3.5" /> כל פרטי הקריאה (תמונות מהלקוח, טופס פריוריטי)
          </button>
        </div>
      )}
      {sheet && (
        <StopCallInfoSheet call={asServiceCall(c, customer)} open={sheet} onOpenChange={setSheet} readOnly />
      )}
    </div>
  );
}
