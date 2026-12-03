import * as XLSX from 'xlsx';
import { ACTION_LABEL, summarize, type WorkItem } from './work-report.ts';

const DETAIL_HEADER = ['תאריך', 'עובד', 'פעולה', 'סוג', 'לקוח', 'עיר', 'מסמך', 'מה'];

function detailRows(items: readonly WorkItem[]) {
  return items.map((i) => [i.date, i.driver, ACTION_LABEL[i.action], i.category, i.customer, i.city, i.doc, i.what]);
}

/** בונה את הקובץ (בלי להוריד), כדי שייבדק ב-test/work-report.test.mjs. */
export function buildWorkReportBook(month: string, items: readonly WorkItem[], onlyDriver?: string): XLSX.WorkBook {
  const list = onlyDriver ? items.filter((i) => i.driver === onlyDriver) : items;
  const { workers, usedCategories } = summarize(list);
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };
  const summary = [
    [`דוח עבודה ${month}`], [],
    ['עובד', ...usedCategories, 'סה"כ'],
    ...workers.map((w) => [w.driver, ...usedCategories.map((c) => w.byCategory[c] ?? 0), w.total]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(summary);
  ws['!views'] = [{ RTL: true }];
  XLSX.utils.book_append_sheet(wb, ws, 'סיכום');
  for (const w of workers) {
    const rows = list.filter((i) => i.driver === w.driver).sort((a, b) => a.date.localeCompare(b.date));
    const sheet = XLSX.utils.aoa_to_sheet([[`${w.driver} · ${month}`], DETAIL_HEADER, ...detailRows(rows)]);
    sheet['!views'] = [{ RTL: true }];
    // שם גיליון: עד 31 תווים, בלי תווים אסורים.
    XLSX.utils.book_append_sheet(wb, sheet, w.driver.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  }
  return wb;
}
