import { useMemo, useState } from 'react';
import { AlertCircle, ClipboardList, Download, Loader2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { defaultMonth, headerGroups, summarize, type WorkItem } from '@/lib/work-report';
import { downloadWorkReport, fetchWorkReport } from '@/lib/work-report-fetch';

/**
 * טענה: "בתחילת החודש עמי רואה כמה כל עובד ביצע מכל סוג, בלי לעבור קריאה קריאה" (עמי 02/12, עידן 03/12/2026).
 * הרקע: מוהנד עובד כקבלן משנה ומגיש חשבונית לפי כמויות, והתשלום שונה לכל סוג. הכלל ב-src/lib/work-report.ts.
 * המוקד הוא טבלת העובדים; לחיצה על עובד פותחת את הפירוט שלו, והאקסל יורד לכולם או לעובד אחד.
 */
export function WorkReportPage() {
  const [month, setMonth] = useState(() => defaultMonth(new Date()));
  const [picked, setPicked] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ['workReport', month],
    queryFn: () => fetchWorkReport(month),
    enabled: /^\d{4}-\d{2}$/.test(month),
    staleTime: 60_000,
  });
  const summary = useMemo(() => (q.data ? summarize(q.data) : null), [q.data]);

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold">
          <ClipboardList className="h-5 w-5 text-muted-foreground" />
          דוח עבודה לפי עובד
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          כל מה שסומן "בוצע" בחודש, לפי יום העבודה. אספקות ואיסופים מחולקים לפי מה שנמסר או נאסף בפועל: מנוף, כיסא
          ממונע, כיסא, או אביזרים בלבד. כל ביקור נספר פעם אחת, גם כשנמסרו או נאספו בו כמה פריטים (הפריט הכבד קובע).
          לחיצה על עובד מציגה כל ביצוע שלו.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
        <label className="space-y-1 text-xs text-muted-foreground">
          חודש
          <Input
            type="month"
            value={month}
            onChange={(e) => { setMonth(e.target.value); setPicked(null); }}
            className="h-10 text-base sm:text-sm"
          />
        </label>
        <Button className="ms-auto h-10 gap-1.5" disabled={!q.data?.length} onClick={() => q.data && downloadWorkReport(month, q.data)}>
          <Download className="h-4 w-4" />
          אקסל לכל העובדים
        </Button>
      </div>

      {q.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          סופר…
        </div>
      ) : q.error ? (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-red-600">
          <AlertCircle className="h-4 w-4" />
          {q.error.message}
        </div>
      ) : summary && summary.workers.length === 0 ? (
        <p className="py-10 text-center text-sm text-muted-foreground">אין ביצועים בחודש הזה.</p>
      ) : summary && q.data ? (
        <>
          <section className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground">
                <tr>
                  <th rowSpan={2} className="px-3 py-2 text-start font-medium">עובד</th>
                  {headerGroups(summary.usedCategories).map((g) => (
                    <th
                      key={g.group}
                      colSpan={g.subs.length || 1}
                      rowSpan={g.subs.length ? 1 : 2}
                      className="border-s px-2 pt-2 pb-1 text-center font-semibold text-foreground"
                    >
                      {g.group}
                    </th>
                  ))}
                  <th rowSpan={2} className="border-s px-3 py-2 text-center font-semibold text-foreground">סה"כ</th>
                </tr>
                <tr>
                  {headerGroups(summary.usedCategories).flatMap((g) =>
                    g.subs.map((sub, i) => (
                      <th key={`${g.group}-${sub}`} className={`px-2 pb-2 text-center font-medium ${i === 0 ? 'border-s' : ''}`}>{sub}</th>
                    )),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y">
                {summary.workers.map((w) => (
                  <tr
                    key={w.driver}
                    onClick={() => setPicked(picked === w.driver ? null : w.driver)}
                    className={`cursor-pointer hover:bg-muted/40 ${picked === w.driver ? 'bg-sky-50' : ''}`}
                  >
                    <td className="px-3 py-2 font-medium">{w.driver}</td>
                    {summary.usedCategories.map((c, i) => (
                      <td key={c} className={`px-2 py-2 text-center tabular-nums ${groupStart(summary.usedCategories, i) ? 'border-s' : ''}`}>
                        {w.byCategory[c] ? w.byCategory[c] : <span className="text-slate-300">·</span>}
                      </td>
                    ))}
                    <td className="border-s px-3 py-2 text-center font-bold tabular-nums">{w.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          {picked && <WorkerDetail month={month} driver={picked} items={q.data} />}
        </>
      ) : null}
    </div>
  );
}

/** תא ראשון בקבוצה (אספקה/איסוף/שירות) מקבל קו מפריד. */
function groupStart(cats: readonly string[], i: number): boolean {
  return i === 0 || cats[i].split(' · ')[0] !== cats[i - 1].split(' · ')[0];
}

export function WorkerDetail({ month, driver, items }: { month: string; driver: string; items: WorkItem[] }) {
  const rows = useMemo(
    () => items.filter((i) => i.driver === driver).sort((a, b) => a.date.localeCompare(b.date)),
    [items, driver],
  );
  return (
    <section className="rounded-lg border bg-card">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        <span className="text-sm font-semibold">{driver}</span>
        <span className="text-xs text-muted-foreground">
          <bdi>{rows.length}</bdi> ביצועים
        </span>
        <Button variant="outline" size="sm" className="ms-auto gap-1.5" onClick={() => downloadWorkReport(month, items, driver)}>
          <Download className="h-3.5 w-3.5" />
          אקסל ל{driver}
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-start font-medium">תאריך</th>
              <th className="px-3 py-2 text-start font-medium">סוג</th>
              <th className="px-3 py-2 text-start font-medium">לקוח</th>
              <th className="px-3 py-2 text-start font-medium">עיר</th>
              <th className="px-3 py-2 text-start font-medium">מסמך</th>
              <th className="px-3 py-2 text-start font-medium">מה</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((i) => (
              <tr key={i.id}>
                <td className="whitespace-nowrap px-3 py-1.5 tabular-nums"><bdi>{i.date.split('-').reverse().join('/')}</bdi></td>
                <td className="whitespace-nowrap px-3 py-1.5">{i.category}</td>
                <td className="px-3 py-1.5">{i.customer}</td>
                <td className="px-3 py-1.5">{i.city}</td>
                <td className="whitespace-nowrap px-3 py-1.5 font-mono text-xs"><bdi>{i.doc}</bdi></td>
                <td className="max-w-md px-3 py-1.5 text-xs text-muted-foreground">{i.what}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
