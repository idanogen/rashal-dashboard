import { useEffect, useRef, useState } from 'react';
import { CraneCallAlertView } from '@/components/crane/CraneCallAlert';
import { StopCallInfoSheet } from '@/components/driver/StopCallInfoSheet';
import { useCraneCallAlerts } from '@/hooks/useCraneCallAlerts';
import { alertTabTitle, type CraneCallAlert } from '@/lib/crane-call-alert';
import type { ServiceCall } from '@/types/service-call';

/**
 * מחבר את החלון החוסם של קריאת מנוף חדשה למסד ולמסך (07/12/2026). יושב פעם אחת מעל כל מסכי המשרד.
 *
 * - 🔴 באמצע גרירה החלון מחכה: אם כפתור העכבר לחוץ כשהקריאה מגיעה, הוא נפתח רק אחרי
 *   השחרור. חלון שנוחת באמצע גרירה שובר את השיבוץ, שהוא רוב העבודה במסך הסדרן.
 * - "פתח את הקריאה" מציג את כרטיס הקריאה, והחלון חוזר כשסוגרים אותו. רק ההחזקה מאשרת.
 * - כותרת הלשונית מראה כמה מחכות, ומהבהבת כשהלשונית ברקע (עובדים בפריוריטי).
 */
export function CraneCallAlertGate() {
  const { alerts, ack } = useCraneCallAlerts();
  const [shown, setShown] = useState(false);
  const [pointerHeld, setPointerHeld] = useState(false);
  const [openCall, setOpenCall] = useState<CraneCallAlert | null>(null);
  const has = alerts.length > 0;

  useEffect(() => {
    const down = () => setPointerHeld(true);
    const up = () => setPointerHeld(false);
    // 🔴 גם mouseup/touchend/blur: כשהכפתור שהוחזק יורד מהמסך באמצע הלחיצה, pointerup עלול לא להגיע,
    // ו"לחוץ" תקוע היה מסתיר את החלון הבא לנצח.
    const ups = ['pointerup', 'pointercancel', 'mouseup', 'touchend', 'touchcancel', 'blur'] as const;
    window.addEventListener('pointerdown', down, true);
    for (const e of ups) window.addEventListener(e, up, true);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      for (const e of ups) window.removeEventListener(e, up, true);
    };
  }, []);

  // החלון נפתח רק כשהעכבר משוחרר, ומרגע שנפתח הוא נשאר עד שאין מה לאשר.
  if (!has && shown) setShown(false);
  if (has && !shown && !pointerHeld) setShown(true);
  const waitingForRelease = has && !shown;

  // כותרת הלשונית: מספר הקריאות שמחכות, ומהבהבת כשהלשונית ברקע.
  const baseTitle = useRef<string | null>(null);
  useEffect(() => {
    if (baseTitle.current === null) baseTitle.current = document.title;
    const base = baseTitle.current;
    const full = alertTabTitle(alerts.length, base);
    document.title = full;
    if (!alerts.length) return;
    let flip = false;
    const t = window.setInterval(() => {
      flip = !flip;
      document.title = document.hidden && flip ? 'קריאת מנוף חדשה!' : full;
    }, 1000);
    return () => { window.clearInterval(t); document.title = base; };
  }, [alerts.length]);

  if (!has) return null;
  if (waitingForRelease) {
    return (
      <div dir="rtl" className="pointer-events-none fixed inset-x-0 top-3 z-[1100] flex justify-center">
        <span className="rounded-full bg-[#14223a] px-4 py-1.5 text-[13px] font-semibold text-white shadow-lg">
          קריאת מנוף חדשה. החלון ייפתח כשתשחרר את הכרטיס
        </span>
      </div>
    );
  }
  // הקריאה שנפתחה לצפייה כבר לא ברשימה (אושרה ממסך אחר, בוטלה): חוזרים לחלון ולא לכרטיס ישן.
  if (openCall && alerts.some((a) => a.callId === openCall.callId)) {
    const call: ServiceCall = {
      id: openCall.callId,
      customerName: openCall.customerName,
      customerNumber: openCall.customerNumber ?? undefined,
      phone: openCall.phone ?? undefined,
      city: openCall.city ?? undefined,
      address: openCall.address ?? undefined,
    } as ServiceCall;
    return <StopCallInfoSheet call={call} open readOnly onOpenChange={(o) => { if (!o) setOpenCall(null); }} />;
  }
  return <CraneCallAlertView alerts={alerts} onAck={ack} onOpen={setOpenCall} />;
}
