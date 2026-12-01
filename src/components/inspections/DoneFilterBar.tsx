import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FilterPill } from '@/components/inspections/FilterPill';

/**
 * סינון בדיקות הטכנאים לפי קופה ותאריכים, וייצוא לאקסל (עמי ועידן 01/12/2026: "בדיקות יזומות
 * של כללית שבוצעו", אבירם פותח אותן בפורטל לחיוב). בחירה מרובה של קופות; בלי בחירה = הכל.
 */
export function DoneFilterBar({
  funds, counts, selected, onToggle, onClear, from, to, onFrom, onTo, onExport, exportCount,
}: {
  funds: string[];
  counts: Map<string, number>;
  selected: string[];
  onToggle: (fund: string) => void;
  onClear: () => void;
  from: string;
  to: string;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
  onExport: () => void;
  exportCount: number;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5 text-sm">
      <span className="text-xs font-semibold text-muted-foreground">קופה:</span>
      <FilterPill active={selected.length === 0} onClick={onClear}>הכל</FilterPill>
      {funds.map((f) => (
        <FilterPill key={f} active={selected.includes(f)} onClick={() => onToggle(f)}>
          {f} <span className="tabular-nums opacity-70">({counts.get(f) ?? 0})</span>
        </FilterPill>
      ))}
      <span className="ms-2 text-xs font-semibold text-muted-foreground">מתאריך</span>
      <input
        type="date"
        value={from}
        onChange={(e) => onFrom(e.target.value)}
        className="h-8 rounded-md border bg-background px-2 text-xs"
        aria-label="מתאריך"
      />
      <span className="text-xs font-semibold text-muted-foreground">עד</span>
      <input
        type="date"
        value={to}
        onChange={(e) => onTo(e.target.value)}
        className="h-8 rounded-md border bg-background px-2 text-xs"
        aria-label="עד תאריך"
      />
      <Button variant="outline" size="sm" className="ms-auto h-8 gap-1.5 text-xs" onClick={onExport} disabled={exportCount === 0}>
        <Download className="h-3.5 w-3.5" />
        ייצוא לאקסל ({exportCount})
      </Button>
    </div>
  );
}
