import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { AlertCircle, ChevronDown, ClipboardCheck, FileText, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  countSince, filterDone, inspectionFund, isUnmatchedCrane, localDay, matchesFieldSearch, serialKey,
  FUND_UNKNOWN, type FieldInspection,
} from '@/lib/field-inspections';
import { DoneFilterBar } from '@/components/inspections/DoneFilterBar';
import type { Crane } from '@/types/crane';
import { VERDICT_LABELS, type CraneVerdict } from '@/lib/crane-checklist';
import { openFieldInspectionDoc } from '@/lib/crane-inspections';

interface RecentFieldInspectionsProps {
  list: FieldInspection[];
  /** מאגר המנופים: התאמה לפי מספר סידורי (מנוף לא מוכר) והקופה של כל בדיקה. */
  cranes: Crane[];
  isLoading: boolean;
  error: Error | null;
  /** רגע הטעינה האחרונה (`dataUpdatedAt`): "היום" ו"7 ימים" נספרים ממנו, לא משעון בזמן רינדור. */
  asOf: number;
  /** החיפוש העליון של המסך. כשיש חיפוש מוצגות כל ההתאמות, בלי קיפול ל-6. */
  query: string;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

const COLLAPSED = 6;

/**
 * הבדיקות שהטכנאים מילאו באפליקציה, החדשה למעלה (עמי, 16/11/2026: "לא רואה
 * שמישהו בכלל מילא בדיקת מנופים"). נקודת הכניסה של המנהל: מי בדק, איפה ומתי.
 */
export function RecentFieldInspections({
  list, cranes, isLoading, error, asOf, query, collapsed, onToggleCollapsed,
}: RecentFieldInspectionsProps) {
  const [expanded, setExpanded] = useState(false);
  const [funds, setFunds] = useState<string[]>([]);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const knownSerials = useMemo(() => new Set(cranes.map((c) => serialKey(c.deviceNumber))), [cranes]);
  const fundBySerial = useMemo(
    () => new Map(cranes.filter((c) => c.customerType).map((c) => [serialKey(c.deviceNumber), c.customerType as string])),
    [cranes],
  );
  const cranesOnly = useMemo(() => list.filter((f) => f.formType === 'inspection'), [list]);
  const fundCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of filterDone(cranesOnly, fundBySerial, { funds: [], from, to })) {
      const k = inspectionFund(f, fundBySerial);
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [cranesOnly, fundBySerial, from, to]);
  const fundList = [...fundCounts.keys()].sort((a, b) => (a === FUND_UNKNOWN ? 1 : b === FUND_UNKNOWN ? -1 : a.localeCompare(b, 'he')));
  const filtering = funds.length > 0 || from !== '' || to !== '';
  const base = filtering ? filterDone(cranesOnly, fundBySerial, { funds, from, to }) : list;
  const searching = query.trim() !== '';
  const matches = searching ? base.filter((f) => matchesFieldSearch(f, query)) : base;
  const shown = expanded || searching || filtering ? matches : matches.slice(0, COLLAPSED);
  const toggleFund = (f: string) => setFunds((cur) => (cur.includes(f) ? cur.filter((x) => x !== f) : [...cur, f]));
  const exportXlsx = () => {
    const rows = matches.map((f) => [
      localDay(f.submittedAt).split('-').reverse().join('/'), inspectionFund(f, fundBySerial), f.customerName ?? '',
      f.customerNumber ?? '', f.craneSerial ?? '', f.callDocno ?? '', f.technician ?? '', verdictLabel(f.verdict),
    ]);
    const header = ['תאריך', 'קופה', 'לקוח', 'מספר לקוח', 'מספר מנוף', 'קריאה', 'טכנאי', 'תוצאה'];
    const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
    ws['!cols'] = [10, 14, 24, 12, 16, 12, 16, 14].map((wch) => ({ wch }));
    const wb = XLSX.utils.book_new();
    wb.Workbook = { Views: [{ RTL: true }] };
    XLSX.utils.book_append_sheet(wb, ws, 'בדיקות מנופים');
    const range = [from, to].filter(Boolean).join(' עד ');
    XLSX.writeFile(wb, `בדיקות-מנופים${funds.length ? `-${funds.join('-')}` : ''}${range ? `-${range}` : ''}.xlsx`);
  };
  const today = countSince(list, new Date(new Date(asOf).setHours(0, 0, 0, 0)).toISOString());
  const week = countSince(list, new Date(asOf - 7 * 86_400_000).toISOString());

  return (
    <section className="rounded-lg border bg-card shadow-sm">
      <div className={`flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 ${collapsed ? '' : 'border-b'}`}>
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          className="flex items-center gap-2 text-sm font-semibold hover:text-primary"
        >
          <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${collapsed ? 'rotate-90' : ''}`} />
          <ClipboardCheck className="h-4 w-4 text-muted-foreground" />
          בדיקות טכנאים מהשטח
        </button>
        {!isLoading && !error && (
          <p className="text-xs text-muted-foreground">
            {searching && (
              <>
                נמצאו <span className="font-semibold text-foreground tabular-nums">{matches.length}</span>
                {' · '}
              </>
            )}
            היום <span className="font-semibold text-foreground tabular-nums">{today}</span>
            {' · '}7 ימים אחרונים <span className="font-semibold text-foreground tabular-nums">{week}</span>
            {' · '}סה"כ <span className="tabular-nums">{list.length}</span>
          </p>
        )}
      </div>

      {!collapsed && !isLoading && !error && cranesOnly.length > 0 && (
        <DoneFilterBar
          funds={fundList}
          counts={fundCounts}
          selected={funds}
          onToggle={toggleFund}
          onClear={() => setFunds([])}
          from={from}
          to={to}
          onFrom={setFrom}
          onTo={setTo}
          onExport={exportXlsx}
          exportCount={matches.length}
        />
      )}

      {collapsed ? null : isLoading ? (
        <div className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          טוען בדיקות…
        </div>
      ) : error ? (
        <div className="flex items-center justify-center gap-2 py-6 text-sm text-red-600">
          <AlertCircle className="h-4 w-4" />
          שגיאה בטעינת הבדיקות: {error.message}
        </div>
      ) : list.length === 0 ? (
        <div className="py-6 text-center text-sm text-muted-foreground">עוד לא מולאה בדיקה באפליקציה</div>
      ) : matches.length === 0 ? (
        <div className="py-6 text-center text-sm text-muted-foreground">אין בדיקת טכנאי שמתאימה לחיפוש או לסינון</div>
      ) : (
        <>
          <ul className="divide-y">
            {shown.map((f) => (
              <FieldInspectionLine
                key={f.id}
                f={f}
                unmatched={isUnmatchedCrane(f, knownSerials)}
                fund={f.formType === 'inspection' ? inspectionFund(f, fundBySerial) : undefined}
              />
            ))}
          </ul>
          {!searching && !filtering && list.length > COLLAPSED && (
            <div className="border-t px-4 py-2">
              <Button variant="ghost" size="sm" onClick={() => setExpanded((v) => !v)}>
                {expanded ? 'הצג פחות' : `הצג את כל ${list.length} הבדיקות`}
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function FieldInspectionLine({
  f, unmatched, compact, fund,
}: { f: FieldInspection; unmatched?: boolean; compact?: boolean; fund?: string }) {
  const failed = f.verdict === 'out_of_service';
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
      <span className="w-28 shrink-0 tabular-nums text-muted-foreground">{fmtDateTime(f.submittedAt)}</span>
      {!compact && (
        <Badge variant="outline" className="shrink-0 text-xs font-normal">
          {f.formType === 'chair_inspection' ? 'כיסא ממונע' : 'מנוף'}
        </Badge>
      )}
      <span className="font-medium">{f.technician || 'טכנאי לא ידוע'}</span>
      {!compact && <span className="min-w-0 truncate">{f.customerName || '—'}</span>}
      {!compact && f.craneSerial && (
        <bdi className="font-mono text-xs text-muted-foreground">{f.craneSerial}</bdi>
      )}
      {!compact && fund && fund !== FUND_UNKNOWN && <span className="text-xs text-muted-foreground">{fund}</span>}
      {!compact && f.callDocno && <bdi className="font-mono text-xs text-blue-700">{f.callDocno}</bdi>}
      {unmatched && (
        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">
          {f.craneSerial ? 'המספר לא במאגר המנופים' : 'בלי מספר מנוף'}
        </span>
      )}
      <span className={failed ? 'ms-auto font-semibold text-red-600' : 'ms-auto text-xs text-muted-foreground'}>
        {verdictLabel(f.verdict)}
      </span>
      <SignedDocButton formId={f.id} />
      {f.notes && <span className="basis-full ps-[7.75rem] text-xs text-muted-foreground">הערות: {f.notes}</span>}
    </li>
  );
}

/** המסמך החתום: PDF מהאפליקציה, או נבנה כאן מהנתונים השמורים (מנוף). */
function SignedDocButton({ formId }: { formId: string }) {
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      await openFieldInspectionDoc(formId);
    } catch (e) {
      toast.error('הטופס החתום לא נפתח', { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={open} disabled={busy}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
      טופס חתום
    </Button>
  );
}

function verdictLabel(v: string | null): string {
  if (!v) return 'בלי סיכום';
  return VERDICT_LABELS[v as CraneVerdict] ?? v;
}

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${mi}`;
}
