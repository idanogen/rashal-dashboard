import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DndContext } from '@dnd-kit/core';
import { AbsencesPanel } from '@/components/absences/AbsencesPanel';
import { DeliveryCalendar } from '@/components/deliveries/DeliveryCalendar';
import { DriverSelector } from '@/components/deliveries/DriverSelector';
import { ABSENCES_KEY, ABSENCE_CONFLICTS_KEY } from '@/hooks/useAbsences';
import { ASSIGNEES_QUERY_KEY } from '@/hooks/useAssignees';
import { toLocalDateStr } from '@/lib/calendar-meta';
import type { Absence } from '@/lib/absence-rules';
import type { AbsenceConflict } from '@/lib/absences';
import type { Assignee } from '@/types/assignee';

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return toLocalDateStr(d);
};

const TEAM: Assignee[] = [
  { name: 'דוד חסידים', kind: 'both', color: 'purple', active: true, sortOrder: 1 },
  { name: 'אולג', kind: 'technician', color: 'emerald', active: true, sortOrder: 2 },
  { name: 'מוהנד', kind: 'driver', color: 'sky', active: true, sortOrder: 3 },
  { name: 'רודי', kind: 'driver', color: 'amber', active: true, sortOrder: 4 },
];

/**
 * ?view=absences: היעדרויות (07/12/2026) עם פרטים בדויים. מסך הצוות, היומן עם פס אפור
 * ועבודה אדומה, ו-`&picker=1` בורר העובד ביום שבו דוד לא זמין.
 */
export function AbsenceScene() {
  const qc = useQueryClient();
  const today = day(0);
  const [seeded] = useState(() => {
    const absences: Absence[] = [
      { id: 'a1', assignee: 'דוד חסידים', startDate: today, endDate: day(3), startTime: null, endTime: null, note: 'חופש' },
      { id: 'a2', assignee: 'אולג', startDate: today, endDate: today, startTime: '08:00', endTime: '12:00', note: null },
    ];
    const conflicts: AbsenceConflict[] = [{
      stopId: 's1', absenceId: 'a1', driver: 'דוד חסידים', date: today, customerName: 'כהן מרים', sourceType: 'service',
      timeWindowStart: '09:00', timeWindowEnd: '11:00',
    }];
    qc.setQueryData(ASSIGNEES_QUERY_KEY, TEAM);
    qc.setQueryData(ABSENCES_KEY, absences);
    qc.setQueryData(ABSENCE_CONFLICTS_KEY, conflicts);
    qc.setQueryData(['canManageAbsences'], true);
    return true;
  });
  const picker = new URLSearchParams(window.location.search).get('picker') === '1';
  if (!seeded) return null;

  const base = { status: 'planned' as const, deliveryDate: today, scheduledBy: 'עמי גז', city: 'חיפה', phone: '0500000000' };
  const stops = [
    { ...base, stopId: 's1', sourceId: 'c1', sourceType: 'service' as const, driver: 'דוד חסידים', customerName: 'כהן מרים',
      address: 'הנשיא 14', timeWindowStart: '09:00', timeWindowEnd: '11:00' },
    { ...base, stopId: 's2', sourceId: 'o1', sourceType: 'delivery' as const, driver: 'מוהנד', customerName: 'לוי שרה',
      address: 'הרצל 4', timeWindowStart: '10:00', timeWindowEnd: '12:00' },
    { ...base, stopId: 's3', sourceId: 'c2', sourceType: 'service' as const, driver: 'אולג', customerName: 'פרץ יוסף',
      address: 'רגר 31', timeWindowStart: '13:00', timeWindowEnd: '15:00' },
  ];
  const groups = ['דוד חסידים', 'מוהנד', 'אולג'].map((d) => ({
    id: `${today}__${d}`, date: today, driver: d, stops: stops.filter((s) => s.driver === d),
  }));

  return (
    <div dir="rtl" className="min-h-screen space-y-6 bg-slate-50 p-6">
      <div className="mx-auto max-w-3xl"><AbsencesPanel /></div>
      <div className="mx-auto max-w-sm">
        <DndContext><DeliveryCalendar deliveries={groups} onResolveStop={() => {}} /></DndContext>
      </div>
      <DriverSelector open={picker} onClose={() => {}} onSelectDriver={() => {}} date={today} orderInfo="שיבוץ ל-היום" />
    </div>
  );
}
