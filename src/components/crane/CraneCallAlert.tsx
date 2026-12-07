import { useEffect, useRef, useState } from 'react';
import { Check, Construction, Eye } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { HOLD_MS, alertPlace, holdCompleted, type CraneCallAlert } from '@/lib/crane-call-alert';

const hhmm = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }) : '';

interface Props {
  alerts: CraneCallAlert[];
  onAck: (callId: string) => void;
  onOpen: (alert: CraneCallAlert) => void;
}

/**
 * ⭐ החלון החוסם של קריאת מנוף חדשה (עידן 07/12/2026: "אסור להם לפספס").
 * נסגר רק בהחזקת הכפתור `HOLD_MS`. לחיצה קצרה, לחיצה בחוץ ו-Esc לא סוגרות,
 * וההסבר כתוב בחלון עצמו. כמה קריאות באות אחת אחרי השנייה.
 *
 * 🔴 בנוי על Radix Dialog ולא על div משלנו: דיאלוג אחר שפתוח מתחת נסגר ב"לחיצה בחוץ",
 * ורק שכבה עליונה של Radix מונעת את זה (נבדק 07/12, עצירת האירוע ב-React לא מספיקה).
 * הסגירה ב-Esc ובלחיצה בחוץ מבוטלת כאן במפורש.
 */
export function CraneCallAlertView({ alerts, onAck, onOpen }: Props) {
  const cur = alerts[0];
  const [holding, setHolding] = useState(false);
  // על איזו קריאה שוחרר הכפתור מוקדם מדי. קריאה אחרת = ההערה יורדת לבד.
  const [shortFor, setShortFor] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  // 🔴 הטיימר והמזהה ב-ref: רענון של הרשימה באמצע ההחזקה לא מאפס אותה, והאישור הולך לקריאה שהוחזקה.
  const timer = useRef<number | undefined>(undefined);
  const startedAt = useRef(0);
  const holdId = useRef<string | null>(null);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  if (!cur) return null;

  const start = () => {
    if (holdId.current) return;
    const id = cur.callId;
    holdId.current = id;
    startedAt.current = Date.now();
    setHolding(true);
    setShortFor(null);
    timer.current = window.setTimeout(() => {
      holdId.current = null;
      setHolding(false);
      onAck(id);
    }, HOLD_MS);
  };
  const stop = () => {
    const id = holdId.current;
    if (!id) return;
    window.clearTimeout(timer.current);
    // 🔴 שחרור בדיוק כשהפס מתמלא יכול להקדים את הטיימר: אם הזמן עבר, מאשרים כאן ולא מפספסים.
    const done = holdCompleted(startedAt.current, Date.now());
    holdId.current = null;
    setHolding(false);
    if (done) onAck(id);
    else setShortFor(id);
  };
  const isHoldKey = (k: string) => k === ' ' || k === 'Enter';
  const place = alertPlace(cur);
  const tooShort = shortFor === cur.callId;

  const nudge = () => {
    setShake(true);
    window.setTimeout(() => setShake(false), 320);
  };

  return (
    <DialogPrimitive.Root open>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[1100] bg-slate-900/55 animate-in fade-in" />
        <DialogPrimitive.Content
          dir="rtl"
          role="alertdialog"
          // לחיצה בחוץ ו-Esc לא סוגרות, רק מנערות את החלון כדי שיהיה ברור שהוא מחכה.
          onEscapeKeyDown={(e) => { e.preventDefault(); nudge(); }}
          onPointerDownOutside={(e) => { e.preventDefault(); nudge(); }}
          onInteractOutside={(e) => e.preventDefault()}
          className={`fixed inset-x-0 bottom-0 z-[1101] mx-auto w-full max-w-[540px] overflow-hidden rounded-t-2xl bg-white shadow-2xl
            outline-none transition-transform sm:bottom-auto sm:top-1/2 sm:rounded-2xl
            ${shake ? 'translate-x-2 sm:-translate-y-1/2' : 'sm:-translate-y-1/2'}`}
        >
        <div className="flex items-center gap-2.5 bg-red-700 px-5 py-3.5 text-[17px] font-bold text-white">
          <Construction className="size-5 shrink-0" />
          <DialogPrimitive.Title className="text-[17px] font-bold">קריאת שירות חדשה למנוף</DialogPrimitive.Title>
          {alerts.length > 1 && (
            <span className="ms-auto rounded-full bg-white/20 px-2.5 py-0.5 text-[13px] font-medium tabular-nums">
              1 מתוך {alerts.length}
            </span>
          )}
        </div>

        <div className="grid gap-3.5 px-5 py-4">
          <h2 className="text-2xl font-bold text-slate-900">
            {cur.customerName}{cur.city ? ` · ${cur.city}` : ''}
          </h2>
          {cur.fault && (
            <div className="rounded-md border-s-[3px] border-red-700 bg-red-50 px-3 py-2 text-[15px] font-medium text-slate-900">
              {cur.fault}
            </div>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13.5px]">
            <dt className="text-slate-500">מכשיר</dt>
            <dd className="font-medium text-slate-900">
              מנוף <bdi>{cur.deviceName}</bdi>
              {cur.deviceSerial && <> · סריאלי <bdi className="tabular-nums">{cur.deviceSerial}</bdi></>}
            </dd>
            {place && (<><dt className="text-slate-500">כתובת</dt><dd className="font-medium text-slate-900">{place}</dd></>)}
            {cur.phone && (
              <>
                <dt className="text-slate-500">טלפון</dt>
                <dd className="font-medium text-slate-900"><bdi className="tabular-nums">{cur.phone}</bdi></dd>
              </>
            )}
            {cur.fund && (<><dt className="text-slate-500">קופה</dt><dd className="font-medium text-slate-900">{cur.fund}</dd></>)}
            <dt className="text-slate-500">נפתחה</dt>
            <dd className="font-medium text-slate-900">
              <bdi className="tabular-nums">{hhmm(cur.openedAt ?? cur.arrivedAt)}</bdi>
              {cur.openedBy ? ` על ידי ${cur.openedBy}` : ''}
              {cur.docno && <> · <bdi className="tabular-nums">{cur.docno}</bdi></>}
            </dd>
          </dl>
          {cur.seenBy.length > 0 && (
            <div className="flex items-center gap-1.5 text-xs text-cyan-700">
              <Eye className="size-3.5" />
              {cur.seenBy.map((s) => `${s.name} ראה ב-${hhmm(s.at)}`).join(' · ')}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
          <button
            type="button"
            autoFocus
            className="relative min-w-[200px] flex-1 touch-none overflow-hidden rounded-lg bg-[#14223a] px-4 py-3 text-base font-bold text-white select-none"
            onPointerDown={(e) => { e.preventDefault(); start(); }}
            onPointerUp={stop}
            onPointerLeave={stop}
            onPointerCancel={stop}
            onKeyDown={(e) => { if (isHoldKey(e.key) && !e.repeat) { e.preventDefault(); start(); } }}
            onKeyUp={(e) => { if (isHoldKey(e.key)) stop(); }}
            onBlur={stop}
            onContextMenu={(e) => e.preventDefault()}
          >
            <span
              aria-hidden
              className="absolute inset-y-0 start-0 bg-cyan-700"
              style={{ width: holding ? '100%' : '0%', transition: `width ${holding ? HOLD_MS : 150}ms linear` }}
            />
            <span className="relative inline-flex items-center gap-2">
              <Check className="size-4" />
              החזק שנייה: ראיתי את הקריאה
            </span>
          </button>
          <button
            type="button"
            className="rounded-lg border border-slate-300 bg-white px-4 py-3 text-[14.5px] font-bold text-slate-900"
            onClick={() => onOpen(cur)}
          >
            פתח את הקריאה
          </button>
          <DialogPrimitive.Description
            className={`w-full text-[12.5px] ${tooShort ? 'font-semibold text-red-700' : 'text-slate-600'}`}
            aria-live="polite"
          >
            {tooShort
              ? 'לחיצה קצרה לא סוגרת. מחזיקים את הכפתור לחוץ שנייה מלאה.'
              : 'כדי לסגור מחזיקים את הכפתור לחוץ שנייה, עד שהפס מתמלא. לחיצה קצרה, לחיצה בחוץ או Esc לא סוגרות.'}
          </DialogPrimitive.Description>
        </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
