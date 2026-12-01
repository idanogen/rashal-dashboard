import { useMemo, useState } from 'react';
import { Loader2, AlertCircle, Search, Upload, Filter, ChevronDown, Truck } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { useCranes } from '@/hooks/useCranes';
import { useCraneInspections, useFieldInspections } from '@/hooks/useCraneInspections';
import { craneInspectionsBySerial, periodicFromField, serialKey } from '@/lib/field-inspections';
import { RecentFieldInspections } from '@/components/inspections/RecentFieldInspections';
import { useLatestSync } from '@/hooks/useCraneSync';
import { computeCraneStatus } from '@/lib/cranes';
import { InspectionStatsCards } from '@/components/inspections/InspectionStatsCards';
import { CustomerTypeFilter, type CustomerTypeKey } from '@/components/inspections/CustomerTypeFilter';
import { CranesTable } from '@/components/inspections/CranesTable';
import { FilterPill } from '@/components/inspections/FilterPill';
import { ZoneFilter } from '@/components/deliveries/ZoneFilter';
import { useCraneZones } from '@/hooks/useCraneZones';
import { CraneDetailDialog } from '@/components/inspections/CraneDetailDialog';
import { SyncDialog } from '@/components/inspections/SyncDialog';
import { CraneCallButton } from '@/components/inspections/CraneCallButton';
import { useCraneCalls } from '@/hooks/useCraneCalls';
import { craneCallMark, serialMatchKey } from '@/lib/crane-call';
import type { Crane, CraneStatus } from '@/types/crane';

type UrgencyFilter = 'all' | 'overdue' | 'due_soon' | 'unknown';

const MAIN_CUSTOMER_TYPES = new Set([
  'כללית הנדסה',
  'משרד הבריאות',
  'מכבי',
  'מאוחדת',
  'לאומית',
]);

/** קיפול שני החלקים נשמר לכל דפדפן (עידן, 17/11/2026). מפתחות `collapse:*` כמו במסך הסדרן. */
const COLLAPSE_FIELD_KEY = 'collapse:inspections-field';
const COLLAPSE_CRANES_KEY = 'collapse:inspections-cranes';

function useCollapsed(key: string): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  });
  const toggle = () =>
    setCollapsed((v) => {
      try {
        localStorage.setItem(key, v ? '0' : '1');
      } catch {
        /* בלי אחסון הקיפול פשוט לא נזכר */
      }
      return !v;
    });
  return [collapsed, toggle];
}

export function InspectionsPage() {
  const cranesQ = useCranes();
  const inspectionsQ = useCraneInspections();
  const latestSyncQ = useLatestSync();
  const fieldQ = useFieldInspections();
  const calls = useCraneCalls();

  const [customerType, setCustomerType] = useState<CustomerTypeKey>('כללית הנדסה');
  const [urgencyFilter, setUrgencyFilter] = useState<UrgencyFilter>('all');
  /**
   * <span>מההערות של עידן, 20/08:</span> "מנוף, סינון לפי G175 G150".
   * ⭐ הנתון נקי לחלוטין: 2,055 מנופים, ובדיוק שני דגמים בטבלה.
   */
  const [modelFilter, setModelFilter] = useState<string>('all');
  const [zones, setZones] = useState<string[]>([]);
  const [zonesCollapsed, setZonesCollapsed] = useState(false);
  const [search, setSearch] = useState('');
  const [includeCancelled, setIncludeCancelled] = useState(false);
  const [selectedCrane, setSelectedCrane] = useState<Crane | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [fieldCollapsed, toggleField] = useCollapsed(COLLAPSE_FIELD_KEY);
  const [cranesCollapsed, toggleCranes] = useCollapsed(COLLAPSE_CRANES_KEY);

  // בדיקות הטכנאים מהשטח, לפי מספר המנוף (16/11/2026).
  const fieldBySerial = useMemo(() => craneInspectionsBySerial(fieldQ.data ?? []), [fieldQ.data]);

  // Compute status for each crane
  const cranesWithStatus = useMemo(() => {
    const inspections = inspectionsQ.data ?? [];
    const inspectionsByCrane = new Map<string, typeof inspections>();
    for (const ins of inspections) {
      const arr = inspectionsByCrane.get(ins.craneId) ?? [];
      arr.push(ins);
      inspectionsByCrane.set(ins.craneId, arr);
    }
    // ⭐ בדיקת טכנאי בקריאת שירות נחשבת תקופתית (עמי, 16/11/2026), `countsAsPeriodic`.
    return (cranesQ.data ?? []).map((c) => ({
      crane: c,
      status: computeCraneStatus(c, [
        ...(inspectionsByCrane.get(c.id) ?? []),
        ...periodicFromField(fieldBySerial.get(serialKey(c.deviceNumber))),
      ]),
    }));
  }, [cranesQ.data, inspectionsQ.data, fieldBySerial]);

  const knownSerials = useMemo(
    () => new Set((cranesQ.data ?? []).map((c) => serialKey(c.deviceNumber))),
    [cranesQ.data]
  );

  // Apply "include cancelled" toggle
  const visibleCranes = useMemo(
    () => cranesWithStatus.filter((r) => includeCancelled || !r.crane.cancelledAt),
    [cranesWithStatus, includeCancelled]
  );

  // אזור לכל מנוף, מהעיר בכרטיס הלקוח בפריוריטי (עידן 01/12/2026)
  const visibleCraneList = useMemo(() => visibleCranes.map((r) => r.crane), [visibleCranes]);
  const zoneOf = useCraneZones(visibleCraneList);

  // Count by customer type (for tabs)
  const countByType = useMemo(() => {
    const counts: Record<string, number> = {};
    let otherCount = 0;
    for (const { crane } of visibleCranes) {
      const t = crane.customerType ?? '';
      if (MAIN_CUSTOMER_TYPES.has(t)) {
        counts[t] = (counts[t] ?? 0) + 1;
      } else {
        otherCount += 1;
      }
    }
    counts['אחר'] = otherCount;
    return counts;
  }, [visibleCranes]);

  /** הדגמים שקיימים בפועל, עם הספירה שלהם, ממוינים מהגדול לקטן. */
  const models = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { crane } of visibleCranes) {
      const m = (crane.model ?? '').trim();
      if (m) counts.set(m, (counts.get(m) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);
  }, [visibleCranes]);

  // Apply all filters → table rows
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleCranes.filter(({ crane, status }) => {
      // Customer type
      if (customerType !== 'הכל') {
        if (customerType === 'אחר') {
          if (MAIN_CUSTOMER_TYPES.has(crane.customerType ?? '')) return false;
        } else if (crane.customerType !== customerType) {
          return false;
        }
      }
      // Urgency
      if (urgencyFilter !== 'all' && status.urgency !== urgencyFilter) return false;
      // דגם
      if (modelFilter !== 'all' && (crane.model ?? '') !== modelFilter) return false;
      // אזור
      if (zones.length && !zones.includes(zoneOf.get(crane.id) ?? '')) return false;
      // Search
      if (q) {
        const hay =
          (crane.customerName ?? '') +
          ' ' +
          crane.deviceNumber +
          ' ' +
          (crane.phone ?? '') +
          ' ' +
          (crane.customerIdNumber ?? '');
        if (!hay.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [visibleCranes, customerType, urgencyFilter, modelFilter, search, zones, zoneOf]);

  const countByZone = useMemo(() => {
    const m = new Map<string, number>();
    for (const { crane } of visibleCranes) {
      if (customerType !== 'הכל' && (customerType === 'אחר'
        ? MAIN_CUSTOMER_TYPES.has(crane.customerType ?? '') : crane.customerType !== customerType)) continue;
      const z = zoneOf.get(crane.id);
      if (z) m.set(z, (m.get(z) ?? 0) + 1);
    }
    return m;
  }, [visibleCranes, customerType, zoneOf]);

  // Stats for cards (based on currently-selected customer type)
  const stats = useMemo(() => {
    const byTypeRows = visibleCranes.filter(({ crane }) => {
      if (customerType === 'הכל') return true;
      if (customerType === 'אחר') return !MAIN_CUSTOMER_TYPES.has(crane.customerType ?? '');
      return crane.customerType === customerType;
    });
    return {
      totalActive: byTypeRows.length,
      overdue: byTypeRows.filter((r) => r.status.urgency === 'overdue').length,
      dueSoon: byTypeRows.filter((r) => r.status.urgency === 'due_soon').length,
      unknown: byTypeRows.filter((r) => r.status.urgency === 'unknown').length,
    };
  }, [visibleCranes, customerType]);

  function handleRowClick(crane: Crane) {
    setSelectedCrane(crane);
    setDetailOpen(true);
  }

  /** תא הקריאה בשורה ובחלון הפרטים (26/11/2026). */
  function callCell(crane: Crane) {
    const k = serialMatchKey(crane.deviceNumber);
    return (
      <CraneCallButton
        crane={crane}
        allCranes={cranesQ.data ?? []}
        mark={craneCallMark(calls.openBySerial.get(k), calls.requestBySerial.get(k))}
        onShowCrane={handleRowClick}
      />
    );
  }

  const selectedStatus: CraneStatus | undefined = useMemo(
    () => cranesWithStatus.find((r) => r.crane.id === selectedCrane?.id)?.status,
    [cranesWithStatus, selectedCrane]
  );

  if (cranesQ.isLoading || inspectionsQ.isLoading) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />
        טוען מנופים…
      </div>
    );
  }

  if (cranesQ.error) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-red-600">
        <AlertCircle className="h-5 w-5" />
        שגיאה בטעינת מנופים: {cranesQ.error.message}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">בדיקות מנופים</h1>
          <p className="text-sm text-muted-foreground">
            ניהול בדיקות תקופתיות (כל 3 שנים) למנופי G150 ו-G175
          </p>
        </div>
        <div className="flex items-center gap-2">
          {latestSyncQ.data && (
            <div className="text-xs text-muted-foreground">
              סנכרון אחרון: {fmtDateTime(latestSyncQ.data.syncedAt)}
            </div>
          )}
          <Button onClick={() => setSyncOpen(true)}>
            <Upload className="h-4 w-4" />
            סנכרן דוח
          </Button>
        </div>
      </div>

      {/* חיפוש אחד למעלה: מסנן גם את בדיקות הטכנאים וגם את מאגר המנופים */}
      <div className="relative max-w-xl">
        <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="חיפוש לקוח / טכנאי / מס' מכשיר / טלפון…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-10 ps-9 text-base sm:text-sm"
        />
      </div>

      <RecentFieldInspections
        list={fieldQ.data ?? []}
        knownSerials={knownSerials}
        isLoading={fieldQ.isLoading}
        error={fieldQ.error}
        asOf={fieldQ.dataUpdatedAt}
        query={search}
        collapsed={fieldCollapsed}
        onToggleCollapsed={toggleField}
      />

      <section className="rounded-lg border bg-card shadow-sm">
        <div className={`flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 ${cranesCollapsed ? '' : 'border-b'}`}>
          <button
            type="button"
            onClick={toggleCranes}
            aria-expanded={!cranesCollapsed}
            className="flex items-center gap-2 text-sm font-semibold hover:text-primary"
          >
            <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${cranesCollapsed ? 'rotate-90' : ''}`} />
            <Truck className="h-4 w-4 text-muted-foreground" />
            מאגר המנופים והבדיקות התקופתיות
          </button>
          <p className="text-xs text-muted-foreground">
            מוצגים <span className="font-semibold text-foreground tabular-nums">{filteredRows.length}</span>
            {' · '}פג תוקף <span className="tabular-nums">{stats.overdue}</span>
          </p>
        </div>
        {!cranesCollapsed && (
        <div className="space-y-4 p-4">

      {/* Customer type tabs */}
      <CustomerTypeFilter
        value={customerType}
        onChange={(v) => {
          setCustomerType(v);
          setUrgencyFilter('all');
        }}
        countByType={countByType}
        totalCount={visibleCranes.length}
      />

      {/* Stats */}
      <InspectionStatsCards {...stats} />

      <ZoneFilter
        selectedZones={zones}
        onZoneToggle={(id) => setZones((z) => (z.includes(id) ? z.filter((x) => x !== id) : [...z, id]))}
        onClearAll={() => setZones([])}
        orderCountByZone={countByZone}
        collapsed={zonesCollapsed}
        onToggleCollapse={() => setZonesCollapsed((c) => !c)}
      />

      {/* Filter + search row */}
      <div className="flex flex-wrap items-center gap-2 rounded-md border bg-card p-3">
        {/* ⭐ **בורר הדגמים נגזר מהנתונים ואינו רשימה קשיחה.** דגם חדש
            שייכנס במלאי יופיע כאן לבד, ודגם שייעלם לא יישאר ככפתור מת
            שמסנן לאפס. 🔴 והספירה על הכפתור היא מה שהופך אותו לשימושי:
            בלעדיה צריך ללחוץ כדי לדעת אם יש שם משהו. */}
        <div className="flex items-center gap-1 text-xs">
          <Filter className="h-3.5 w-3.5 text-muted-foreground" />
          <FilterPill active={modelFilter === 'all'} onClick={() => setModelFilter('all')}>כל הדגמים</FilterPill>
          {models.map((m) => (
            <FilterPill key={m.name} active={modelFilter === m.name} onClick={() => setModelFilter(m.name)}>
              <bdi>{m.name}</bdi> ({m.count})
            </FilterPill>
          ))}
        </div>

        <div className="flex items-center gap-1 text-xs">
          <FilterPill active={urgencyFilter === 'all'} onClick={() => setUrgencyFilter('all')}>הכל</FilterPill>
          <FilterPill active={urgencyFilter === 'overdue'} onClick={() => setUrgencyFilter('overdue')} tone="red">
            פג תוקף ({stats.overdue})
          </FilterPill>
          <FilterPill active={urgencyFilter === 'due_soon'} onClick={() => setUrgencyFilter('due_soon')} tone="amber">
            דחוף ({stats.dueSoon})
          </FilterPill>
          <FilterPill active={urgencyFilter === 'unknown'} onClick={() => setUrgencyFilter('unknown')}>
            ללא ת.התקנה ({stats.unknown})
          </FilterPill>
        </div>

        <label className="ms-auto flex items-center gap-1.5 text-xs text-muted-foreground">
          <Checkbox checked={includeCancelled} onCheckedChange={(v) => setIncludeCancelled(!!v)} />
          כלול מבוטלים
        </label>
      </div>

      {/* Table */}
      <CranesTable rows={filteredRows} onRowClick={handleRowClick} fieldBySerial={fieldBySerial} renderCall={callCell} />
        </div>
        )}
      </section>

      {/* Dialogs */}
      <CraneDetailDialog
        open={detailOpen}
        onOpenChange={setDetailOpen}
        crane={selectedCrane}
        status={selectedStatus}
        fieldInspections={selectedCrane ? fieldBySerial.get(serialKey(selectedCrane.deviceNumber)) ?? [] : []}
        callSlot={selectedCrane ? callCell(selectedCrane) : undefined}
      />
      <SyncDialog open={syncOpen} onOpenChange={setSyncOpen} />
    </div>
  );
}

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${year} ${hh}:${mm}`;
}
