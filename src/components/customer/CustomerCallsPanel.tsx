import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { CallHistoryCard, type CardCustomer } from '@/components/customer/CallHistoryCard';
import type { StopDocState } from '@/hooks/useStopDocs';
import { focusedCallId, type CustomerCall, type DeviceRepeat } from '@/lib/customer-calls';

/**
 * קריאות השירות של הלקוח בכרטיס החדש (עידן 01/12/2026).
 * הנתונים מ-`customer_calls`: כל הקריאות, לא רק מה שנכנס ב-150 אירועי הציר.
 */

const monthYear = (iso: string) => new Date(iso).toLocaleDateString('he-IL', { month: '2-digit', year: 'numeric' });

/** ⚠️ מכשיר שחוזר אלינו. עובדות בלבד: כמה, על מה, באיזה טווח. */
export function RepeatAlert({ r }: { r: DeviceRepeat }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50/70 px-3 py-2.5">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
      <div className="text-[12.5px] text-red-900">
        <div className="font-bold">קריאות חוזרות על אותו מכשיר</div>
        <div>
          {r.count} קריאות ב-{r.months} חודשים על {r.device ?? 'מכשיר'} (סידורי <bdi className="font-mono">{r.serial}</bdi>),
          {' '}מ-<bdi>{monthYear(r.firstAt)}</bdi> עד <bdi>{monthYear(r.lastAt)}</bdi>.
          {r.visited > 0 && ` ב-${r.visited} מהן היה ביקור בשטח.`}
        </div>
      </div>
    </div>
  );
}

const FIRST = 8;

export function CustomerCallsPanel({
  calls, docs, loading, error, customer, focus,
}: {
  calls: CustomerCall[] | undefined;
  docs: Record<string, StopDocState> | undefined;
  loading: boolean;
  error: Error | null;
  customer: CardCustomer;
  focus?: string | null;
}) {
  const list = useMemo(() => calls ?? [], [calls]);
  const focused = focusedCallId(list, focus);
  const focusIndex = focused ? list.findIndex((c) => c.id === focused) : -1;
  const [all, setAll] = useState(false);
  const shown = all || focusIndex >= FIRST ? list : list.slice(0, FIRST);

  useEffect(() => {
    if (!focused) return;
    const el = document.querySelector(`[data-call="${list[focusIndex]?.docno}"]`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [focused, focusIndex, list]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> טוען קריאות שירות…
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
        לא הצלחתי לטעון את קריאות השירות. {error.message}
      </div>
    );
  }
  if (list.length === 0) {
    return <div className="rounded-xl border bg-slate-50 p-6 text-center text-sm text-muted-foreground">אין קריאות שירות ללקוח.</div>;
  }
  // הקריאות הוותיקות לפני שהמערכת שמרה ביקורים (09/2026) מוצגות כמו שהן: מספר, תאריך, סטטוס.
  return (
    <div className="space-y-2">
      {shown.map((c) => (
        <CallHistoryCard
          key={c.id}
          call={c}
          customer={customer}
          docs={docs}
          defaultOpen={c.id === focused}
          highlight={c.id === focused}
        />
      ))}
      {!all && list.length > shown.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="w-full rounded-xl border border-dashed bg-white py-2 text-[12.5px] font-semibold text-slate-600 hover:bg-slate-50"
        >
          עוד {list.length - shown.length} קריאות ישנות יותר
        </button>
      )}
    </div>
  );
}

