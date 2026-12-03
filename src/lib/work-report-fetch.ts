import * as XLSX from 'xlsx';
import { buildWorkReportBook } from './work-report-xlsx';
import { supabase } from './supabase';
import { monthRange, toWorkItem, type WorkItem, type WorkLine, type WorkStopRow } from './work-report';

const COLS =
  'id, driver, delivery_date, source_type, customer_name, city, completed_at, notes, ' +
  'orders(items, priority_order_id), pickups(lines, priority_pickup_id), service_calls(priority_call_id, device_desc)';

type Raw = Omit<WorkStopRow, 'order_items' | 'pickup_lines' | 'call_number' | 'device_desc' | 'doc'> & {
  orders: { items: WorkLine[] | null; priority_order_id: string | null } | null;
  pickups: { lines: WorkLine[] | null; priority_pickup_id: string | null } | null;
  service_calls: { priority_call_id: string | null; device_desc: string | null } | null;
};

/** כל העצירות שסומנו "בוצע" ביום עבודה בחודש. מעומד, כי PostgREST חותך ב-1,000. */
export async function fetchWorkReport(month: string): Promise<WorkItem[]> {
  const { from, to } = monthRange(month);
  const PAGE = 1000;
  const out: WorkItem[] = [];
  for (let start = 0; ; start += PAGE) {
    const { data, error } = await supabase
      .from('calendar_stops')
      .select(COLS)
      .eq('status', 'completed')
      .gte('delivery_date', from)
      .lte('delivery_date', to)
      .order('delivery_date')
      .order('id')
      .range(start, start + PAGE - 1);
    if (error) throw new Error(`דוח עבודה: ${error.message}`);
    const rows = (data as unknown as Raw[]) ?? [];
    for (const r of rows) {
      out.push(toWorkItem({
        ...r,
        order_items: r.orders?.items ?? null,
        pickup_lines: r.pickups?.lines ?? null,
        call_number: r.service_calls?.priority_call_id ?? null,
        device_desc: r.service_calls?.device_desc ?? null,
        doc: r.orders?.priority_order_id ?? r.pickups?.priority_pickup_id ?? null,
      }));
    }
    if (rows.length < PAGE) return out;
  }
}

/** קובץ אחד: גיליון סיכום לכל העובדים, וגיליון פירוט לכל עובד (או רק לעובד שנבחר). */
export function downloadWorkReport(month: string, items: readonly WorkItem[], onlyDriver?: string) {
  XLSX.writeFile(buildWorkReportBook(month, items, onlyDriver), `דוח-עבודה-${onlyDriver ? `${onlyDriver}-` : ''}${month}.xlsx`);
}
