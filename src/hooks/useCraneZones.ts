import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchCraneCities } from '@/lib/cranes';
import { getZoneForCity } from '@/types/zone';
import { useZoneCenters } from './useZoneCenters';
import type { Crane } from '@/types/crane';

/**
 * אזור לכל מנוף (מזהה מנוף → מזהה אזור), לפי העיר בכרטיס הלקוח בפריוריטי.
 * מנוף בלי ת.ז. או בלי עיר לא מקבל אזור, ולכן לא נספר בשום אזור ונעלם כשמסננים.
 */
export function useCraneZones(cranes: Crane[]): Map<string, string> {
  const ids = useMemo(() => [...new Set(cranes.map((c) => c.customerIdNumber ?? '').filter(Boolean))].sort(), [cranes]);
  const q = useQuery({
    queryKey: ['crane-cities', ids.length, ids[0], ids[ids.length - 1]],
    queryFn: () => fetchCraneCities(ids),
    enabled: ids.length > 0,
    staleTime: 10 * 60_000,
  });
  const cities = useMemo(() => [...new Set([...(q.data?.values() ?? [])].map((v) => v.city).filter(Boolean))], [q.data]);
  const centersVersion = useZoneCenters(cities);
  return useMemo(() => {
    const m = new Map<string, string>();
    for (const c of cranes) {
      const city = q.data?.get(c.customerIdNumber ?? '')?.city;
      const z = city ? getZoneForCity(city) : undefined;
      if (z) m.set(c.id, z);
    }
    return m;
    // centersVersion: יישוב שלא ברשימה מקבל אזור כשמרכז המיקום עונה.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cranes, q.data, centersVersion]);
}
