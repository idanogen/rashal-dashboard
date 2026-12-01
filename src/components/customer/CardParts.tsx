import { Truck, AlertTriangle } from 'lucide-react';
import { matchLabel, mismatchNote, agoLabel, dayLabel, windowLabel, type OpenItem } from '@/lib/customer-answer';

/** חלקים משותפים לכרטיס הלקוח ולקבצים שפוצלו ממנו (24/11/2026). */

export function MatchTag({ kind }: { kind: OpenItem['match'] }) {
  const label = matchLabel(kind);
  if (!label) return null;
  return (
    <span
      className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500"
      title="הרשומה חוברה ללקוח בלי מספר לקוח, ולכן זו התאמה ולא ודאות"
    >
      {label}
    </span>
  );
}

export function Section({
  title, icon: Icon, count, children,
}: { title: string; icon: typeof Truck; count?: number; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border bg-white p-3">
      <div className="mb-2 flex items-center gap-1.5 text-[13px] font-bold text-slate-800">
        <Icon className="h-4 w-4 text-slate-500" />
        {title}
        {count != null && <span className="text-xs font-medium text-muted-foreground">({count})</span>}
      </div>
      {children}
    </div>
  );
}

/** שורה אחת של פריט פתוח. */
export function OpenRow({ item, icon: Icon }: { item: OpenItem; icon: typeof Truck }) {
  const note = mismatchNote(item);
  return (
    <div
      className={`rounded-xl border px-3 py-2 ${
        item.scheduled ? 'border-emerald-200 bg-emerald-50/60' : 'border-amber-200 bg-amber-50/50'
      }`}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Icon className="h-3.5 w-3.5 shrink-0 text-slate-500" />
        {item.ref && <bdi className="font-mono text-xs font-semibold text-slate-800">{item.ref}</bdi>}
        <span className="text-xs text-muted-foreground">{item.status}</span>
        {item.archived && (
          <span
            className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500"
            title="הרשומה אורכבה בניקוי ההיסטוריה, ועדיין יש לה עצירה ביומן"
          >
            מאורכב
          </span>
        )}
        <MatchTag kind={item.match} />
      </div>

      <div className="mt-1 text-[13px]">
        {item.scheduled ? (
          <span className="font-semibold text-emerald-800">
            {dayLabel(item.date)}
            {item.driver ? ` · ${item.driver}` : ''}
            {windowLabel(item.winStart, item.winEnd) ? ` · ${windowLabel(item.winStart, item.winEnd)}` : ''}
          </span>
        ) : (
          <span className="font-semibold text-amber-800">
            לא שובץ · נפתח {agoLabel(item.created)}
          </span>
        )}
      </div>

      {item.device && <div className="text-xs text-muted-foreground">{item.device}{item.fault ? ` · ${item.fault}` : ''}</div>}

      {/* 🔴 הפער בין הסטטוס ליומן נאמר, ולא נבלע. */}
      {note && (
        <div className="mt-1 flex items-start gap-1 text-[11px] text-red-700">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{note}</span>
        </div>
      )}
    </div>
  );
}
