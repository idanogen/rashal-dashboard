import { useMemo, useState } from 'react';
import type { CalendarStop } from '@/types/delivery';
import { assigneeStyle } from '@/types/delivery';
import { type AssigneeName } from '@/types/route';
import { useAssignees } from '@/hooks/useAssignees';
import { RouteMap } from './RouteMap';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Navigation,
  XCircle,
  Truck,
  MapPin,
  Phone,
  Package,
  Undo2,
  UserPlus,
  Wrench,
  ClipboardList,
  Wand2,
  Sparkles,
  GripVertical,
  AlertTriangle,
} from 'lucide-react';
import { buildWazeUrl, buildTelUrl } from '@/lib/navigation';
import { getCityCoordinates } from '@/lib/geocoding';
import { compareStopsByTime } from '@/lib/stop-order';
import { optimizeRouteOrder } from '@/lib/directions';
import { WAREHOUSE_LOCATION } from '@/lib/maps';
import { toast } from 'sonner';
import { motion, AnimatePresence } from 'framer-motion';
import { RouteCelebration } from './RouteCelebration';
import {
  DndContext,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
} from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

interface DayMapDialogProps {
  open: boolean;
  onClose: () => void;
  date: string | null;
  /** All calendar stops for the selected date (both drivers, both types). */
  stops: CalendarStop[];
  /**
   * Called when user clicks "אופטימיזציה" — receives the active driver
   * and the new ordered list of stopIds (nearest-neighbour from warehouse).
   */
  onOptimize?: (driver: AssigneeName, orderedIds: string[]) => void;
}


const sourceConfig = {
  delivery: { Icon: Package, color: 'text-blue-600', bg: 'bg-blue-50', label: 'משלוח' },
  service: { Icon: Wrench, color: 'text-orange-600', bg: 'bg-orange-50', label: 'שירות' },
  task: { Icon: ClipboardList, color: 'text-amber-600', bg: 'bg-amber-50', label: 'משימה' },
  pickup: { Icon: Undo2, color: 'text-teal-600', bg: 'bg-teal-50', label: 'איסוף' },
  customer: { Icon: UserPlus, color: 'text-violet-600', bg: 'bg-violet-50', label: 'לקוח חדש' },
} as const;

export function DayMapDialog({ open, onClose, date, stops, onOptimize }: DayMapDialogProps) {
  // סדר המשובצים מגיע מטבלת הצוות, כולל מי שכבר לא פעיל, כדי שיום ישן
  // עם עצירות שלו עדיין ייפתח בטאב שלו.
  const { order: driverOrder } = useAssignees();
  const [activeDriver, setActiveDriver] = useState<AssigneeName>('');
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [celebration, setCelebration] = useState<{
    show: boolean;
    distance: number;
    unresolvableCount: number;
  }>({ show: false, distance: 0, unresolvableCount: 0 });

  // Group stops for this day by driver, filtering cancelled.
  const stopsByDriver = useMemo(() => {
    const map = new Map<AssigneeName, CalendarStop[]>();
    driverOrder.forEach((d) => map.set(d, []));
    stops
      .filter((s) => s.status !== 'cancelled')
      // סדר קנוני משותף: שעת תיאום ראשי (sequence שובר-שוויון, נסמך על סדר הקלט).
      .sort(compareStopsByTime)
      .forEach((s) => {
        const list = map.get(s.driver as AssigneeName);
        if (list) list.push(s);
      });
    return map;
  }, [stops, driverOrder]);

  // Auto-select a driver that has stops.
  const effectiveDriver = useMemo(() => {
    if ((stopsByDriver.get(activeDriver)?.length ?? 0) > 0) return activeDriver;
    for (const d of driverOrder) {
      if ((stopsByDriver.get(d)?.length ?? 0) > 0) return d;
    }
    return activeDriver;
  }, [activeDriver, stopsByDriver, driverOrder]);

  const activeStops = stopsByDriver.get(effectiveDriver) ?? [];

  const formattedDate = useMemo(() => {
    if (!date) return '';
    const d = new Date(date + 'T00:00:00');
    return d.toLocaleDateString('he-IL', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }, [date]);

  // First non-resolved stop — for the "navigate to next" primary action.
  const nextStop = useMemo(() => {
    return activeStops.find(
      (s) => s.status !== 'completed' && s.status !== 'not_completed',
    );
  }, [activeStops]);

  const nextStopWazeUrl = useMemo(() => {
    if (!nextStop) return null;
    // נקודה מדויקת אם קיימת (geocoded), אחרת מרכז העיר.
    const coords = nextStop.coordinates ?? getCityCoordinates(nextStop.city);
    return buildWazeUrl({
      address: nextStop.address ?? nextStop.city ?? null,
      coordinates: coords ?? null,
    });
  }, [nextStop]);

  const handleOptimize = async () => {
    if (!onOptimize || activeStops.length < 2 || isOptimizing) return;

    setIsOptimizing(true);
    try {
      // סידור לפי כבישים במרכז המיקום, מהמחסן ובחזרה (src/lib/route-order.ts).
      const result = await optimizeRouteOrder(
        activeStops.map((s) => ({ id: s.stopId, coordinates: s.coordinates })),
        WAREHOUSE_LOCATION,
      );
      setCelebration({
        show: true,
        distance: result.distanceKm,
        unresolvableCount: result.unresolvableCount,
      });
      onOptimize(effectiveDriver, result.orderedIds);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'הסידור נכשל, הסדר לא שונה');
    } finally {
      setIsOptimizing(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent
        className="!max-w-none w-[96vw] h-[95vh] lg:h-[92vh] flex flex-col p-0 gap-0 [&>button:last-child]:hidden"
        dir="rtl"
        aria-describedby={undefined}
      >
        {/* כותרת לקורא מסך: Radix מתריע בקונסול בלי DialogTitle (אבירם, 22 פעמים בשבועיים) */}
        <DialogTitle className="sr-only">מפת היום {formattedDate}</DialogTitle>
        {/* Header */}
        <div className="z-10 flex flex-shrink-0 items-center justify-between gap-2 border-b p-3">
          <div className="flex min-w-0 items-center gap-2">
            <Navigation className="h-4 w-4 flex-shrink-0 text-primary" />
            <span className="truncate text-sm font-bold">{formattedDate}</span>
          </div>

          {/* Driver tabs — only assignees that have stops this day */}
          <div className="flex flex-shrink-0 items-center gap-1">
            {driverOrder.filter(
              (d) => (stopsByDriver.get(d)?.length ?? 0) > 0 || d === effectiveDriver
            ).map((driver) => {
              const cfg = assigneeStyle(driver);
              const count = stopsByDriver.get(driver)?.length ?? 0;
              const isActive = effectiveDriver === driver;
              return (
                <button
                  key={driver}
                  onClick={() => setActiveDriver(driver)}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all ${
                    isActive
                      ? `${cfg.color} ring-1 ring-current/20 shadow-sm`
                      : 'text-muted-foreground hover:bg-muted/50'
                  }`}
                >
                  <div
                    className={`h-2 w-2 rounded-full ${cfg.badgeColor}`}
                  />
                  <span>{driver}</span>
                  <span className="opacity-60">({count})</span>
                </button>
              );
            })}
          </div>

          <button
            onClick={onClose}
            className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full border hover:bg-muted/60"
            title="סגור"
          >
            <XCircle className="h-5 w-5 text-muted-foreground" />
          </button>
        </div>

        {/* Action bar: Optimize + primary CTA */}
        <div className="mx-3 mt-2 flex flex-shrink-0 items-center gap-2">
          {/* Optimize button — with live pulsing + sparkle animation when active */}
          {onOptimize && activeStops.length >= 2 && (
            <motion.button
              onClick={handleOptimize}
              disabled={isOptimizing}
              whileHover={!isOptimizing ? { scale: 1.04 } : {}}
              whileTap={!isOptimizing ? { scale: 0.96 } : {}}
              animate={
                isOptimizing
                  ? {
                      boxShadow: [
                        '0 0 0 0 rgba(16, 185, 129, 0.6)',
                        '0 0 0 12px rgba(16, 185, 129, 0)',
                      ],
                    }
                  : {}
              }
              transition={
                isOptimizing
                  ? { duration: 1, repeat: Infinity, ease: 'easeOut' }
                  : { type: 'spring', stiffness: 400, damping: 20 }
              }
              className="relative flex items-center gap-1.5 overflow-hidden rounded-lg border border-emerald-300 bg-gradient-to-l from-emerald-50 to-emerald-100 px-3.5 py-2 text-sm font-semibold text-emerald-700 shadow-sm transition-colors hover:from-emerald-100 hover:to-emerald-200 disabled:cursor-wait dark:border-emerald-800 dark:from-emerald-950/50 dark:to-emerald-900/30 dark:text-emerald-400"
            >
              {/* Shimmer sweep when optimizing */}
              {isOptimizing && (
                <motion.span
                  className="absolute inset-0 bg-gradient-to-l from-transparent via-white/60 to-transparent dark:via-white/10"
                  initial={{ x: '-100%' }}
                  animate={{ x: '100%' }}
                  transition={{ duration: 1.2, repeat: Infinity, ease: 'linear' }}
                />
              )}
              <motion.span
                animate={
                  isOptimizing
                    ? { rotate: [0, 360] }
                    : { rotate: 0 }
                }
                transition={
                  isOptimizing
                    ? { duration: 1.2, repeat: Infinity, ease: 'linear' }
                    : {}
                }
                className="relative z-10 flex"
              >
                {isOptimizing ? (
                  <Sparkles className="h-4 w-4" />
                ) : (
                  <Wand2 className="h-4 w-4" />
                )}
              </motion.span>
              <span className="relative z-10">
                {isOptimizing ? 'מסדר…' : 'סדר מחדש מהמחסן'}
              </span>
            </motion.button>
          )}

          {/* Primary CTA — navigate to next stop */}
          {nextStop && nextStopWazeUrl && (
            <a
              href={nextStopWazeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-1 items-center justify-between gap-2 rounded-xl bg-gradient-to-l from-sky-500 to-sky-600 px-4 py-2.5 text-white shadow-md transition-all hover:shadow-lg active:scale-[0.98]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full bg-white text-sky-600 shadow-sm">
                  <Navigation className="h-6 w-6" />
                </div>
                <div className="min-w-0 text-right">
                  <div className="text-[10px] font-medium opacity-90">
                    נווט לעצירה הבאה ב-Waze
                  </div>
                  <div className="truncate text-sm font-bold">
                    {nextStop.customerName}
                  </div>
                </div>
              </div>
            </a>
          )}
        </div>

        {/* Content: map + stops list */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          {/* Map */}
          <div className="flex-shrink-0 lg:flex-1">
            <RouteMap
              stops={activeStops}
              height={
                typeof window !== 'undefined' && window.innerWidth >= 1024
                  ? 'calc(92vh - 110px)'
                  : '50vh'
              }
            />
          </div>

          {/* Side panel — stops list */}
          <div className="flex-1 overflow-y-auto border-t lg:w-80 lg:flex-none lg:border-s lg:border-t-0 xl:w-96">
            <div className="flex flex-col gap-2 p-3">
              {driverOrder.map((driver) => {
                const cfg = assigneeStyle(driver);
                const ds = stopsByDriver.get(driver) ?? [];
                const isActive = effectiveDriver === driver;
                if (!isActive) return null;
                return (
                  <div key={driver} className="space-y-1.5">
                    <div
                      className={`flex items-center justify-between rounded-md px-2.5 py-1.5 ${cfg.color}`}
                    >
                      <div className="flex items-center gap-2">
                        <Truck className="h-3.5 w-3.5" />
                        <span className="text-xs font-bold">{driver}</span>
                      </div>
                      <Badge variant="outline" className="text-[10px]">
                        {ds.length} עצירות
                      </Badge>
                    </div>
                    {ds.length === 0 ? (
                      <div className="py-6 text-center text-xs text-muted-foreground/60">
                        אין עצירות
                      </div>
                    ) : (
                      <SortableStopsList
                        stops={ds}
                        onReorder={(orderedIds) => {
                          onOptimize?.(driver, orderedIds);
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="hidden flex-shrink-0 justify-end border-t p-2 lg:flex">
          <Button variant="ghost" size="sm" onClick={onClose}>
            סגור
          </Button>
        </div>
      </DialogContent>

      {/* Celebration overlay — renders OUTSIDE DialogContent so it covers the whole screen */}
      <RouteCelebration
        show={celebration.show}
        distance={celebration.distance}
        unresolvableCount={celebration.unresolvableCount}
        onComplete={() => setCelebration((c) => ({ ...c, show: false }))}
      />
    </Dialog>
  );
}

// ─── Sortable wrapper — drag-to-reorder לעצירות ────────────────
function SortableStopsList({
  stops,
  onReorder,
}: {
  stops: CalendarStop[];
  onReorder: (orderedIds: string[]) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  // Optimistic local order — מציג מיד את הסדר החדש לפני שה-DB מתעדכן.
  // מסתנכרן מחדש כש-props.stops משתנה (אחרי שה-mutation מסיים).
  const [localOrder, setLocalOrder] = useState<string[] | null>(null);

  // אם הproפס השתנו אחרי mutation — נקה את ה-local order
  const propsIds = useMemo(() => stops.map((s) => s.stopId), [stops]);
  const effectiveIds = useMemo(() => {
    if (!localOrder) return propsIds;
    // אם ה-IDs שונים (הוספה/הסרה) — חזור לסדר מה-props
    if (
      localOrder.length !== propsIds.length ||
      !localOrder.every((id) => propsIds.includes(id))
    ) {
      return propsIds;
    }
    return localOrder;
  }, [localOrder, propsIds]);

  const orderedStops = useMemo(() => {
    const byId = new Map(stops.map((s) => [s.stopId, s]));
    return effectiveIds
      .map((id) => byId.get(id))
      .filter((s): s is CalendarStop => Boolean(s));
  }, [stops, effectiveIds]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = effectiveIds.indexOf(active.id as string);
    const newIndex = effectiveIds.indexOf(over.id as string);
    if (oldIndex < 0 || newIndex < 0) return;

    const next = arrayMove(effectiveIds, oldIndex, newIndex);
    setLocalOrder(next);
    onReorder(next);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={effectiveIds} strategy={verticalListSortingStrategy}>
        <motion.div className="space-y-1" layout>
          <AnimatePresence initial={false}>
            {orderedStops.map((stop, idx) => (
              <motion.div
                key={stop.stopId}
                layout
                initial={{ opacity: 0, y: -8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                transition={{
                  type: 'spring',
                  stiffness: 350,
                  damping: 28,
                }}
              >
                <SortableSideStopItem stop={stop} index={idx + 1} />
              </motion.div>
            ))}
          </AnimatePresence>
        </motion.div>
      </SortableContext>
    </DndContext>
  );
}

function SortableSideStopItem({
  stop,
  index,
}: {
  stop: CalendarStop;
  index: number;
}) {
  const isResolved =
    stop.status === 'completed' || stop.status === 'not_completed';
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: stop.stopId,
    disabled: isResolved,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : 1,
    zIndex: isDragging ? 10 : 'auto',
  };

  return (
    <div ref={setNodeRef} style={style}>
      <SideStopItem
        stop={stop}
        index={index}
        dragHandleProps={isResolved ? undefined : { ...listeners, ...attributes }}
      />
    </div>
  );
}

interface SideStopItemProps {
  stop: CalendarStop;
  index: number;
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement>;
}

function SideStopItem({ stop, index, dragHandleProps }: SideStopItemProps) {
  // נקודה מדויקת (geocoded) אם קיימת, אחרת מרכז העיר.
  const coords = stop.coordinates ?? getCityCoordinates(stop.city);
  const hasMapLocation = Boolean(coords);
  const wazeUrl = buildWazeUrl({
    address: stop.address ?? stop.city ?? null,
    coordinates: coords ?? null,
  });
  const telUrl = buildTelUrl(stop.phone);
  const src = sourceConfig[stop.sourceType];
  const SrcIcon = src.Icon;
  const isDelivered = stop.status === 'completed';
  const isNotDelivered = stop.status === 'not_completed';

  return (
    <div
      className={`flex items-center gap-2 rounded-lg border bg-background/80 p-2 text-xs transition-all hover:shadow-sm ${
        !hasMapLocation ? 'border-amber-300 bg-amber-50/40 dark:bg-amber-950/10' : ''
      }`}
      title={!hasMapLocation ? `העיר "${stop.city ?? '—'}" לא נמצאת במאגר הקואורדינטות — לא מוצגת במפה` : undefined}
    >
      {dragHandleProps && (
        <div
          {...dragHandleProps}
          className="flex-shrink-0 cursor-grab active:cursor-grabbing text-muted-foreground/40 hover:text-muted-foreground transition-colors -my-2 -ms-1 py-2 ps-1"
          title="גרור לסידור מחדש"
        >
          <GripVertical className="h-4 w-4" />
        </div>
      )}
      <div
        className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
          hasMapLocation
            ? 'bg-primary/10 text-primary'
            : 'bg-amber-100 text-amber-700 ring-1 ring-amber-300 dark:bg-amber-900/40 dark:text-amber-400'
        }`}
      >
        {index}
      </div>
      <span
        className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md ${src.bg} ${src.color}`}
        title={src.label}
      >
        <SrcIcon className="h-3 w-3" />
      </span>
      <div className="min-w-0 flex-1">
        <div
          className={`truncate font-medium ${isNotDelivered ? 'text-muted-foreground line-through' : ''}`}
        >
          {stop.customerName}
          {isDelivered && <span className="ms-1 text-emerald-600">✓</span>}
          {!hasMapLocation && (
            <AlertTriangle
              className="ms-1 inline-block h-3 w-3 text-amber-600 align-text-bottom"
              aria-label="העיר לא במאגר הקואורדינטות"
            />
          )}
        </div>
        {(stop.address || stop.city) && (
          <p className="mt-0.5 flex items-center gap-0.5 truncate text-[10px] text-muted-foreground">
            <MapPin className="h-2.5 w-2.5 flex-shrink-0" />
            {stop.address}
            {stop.address && stop.city ? ', ' : ''}
            {stop.city}
          </p>
        )}
      </div>

      {telUrl && (
        <a
          href={telUrl}
          className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-600 transition-colors hover:bg-emerald-500/20"
          title={`חייג ללקוח${stop.phone ? ` — ${stop.phone}` : ''}`}
        >
          <Phone className="h-3.5 w-3.5" />
        </a>
      )}

      {wazeUrl && (
        <a
          href={wazeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={`flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-sky-500/10 text-sky-600 transition-colors hover:bg-sky-500/20 ${
            isDelivered ? 'opacity-40 grayscale' : ''
          }`}
          title="נווט ב-Waze"
        >
          <Navigation className="h-3.5 w-3.5" />
        </a>
      )}
    </div>
  );
}
