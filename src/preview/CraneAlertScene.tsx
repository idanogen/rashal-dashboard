import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CraneCallAlertGate } from '@/components/crane/CraneCallAlertGate';
import { CRANE_ALERTS_KEY } from '@/hooks/useCraneCallAlerts';
import { DispatchPage } from '@/pages/DispatchPage';
import { CraneCallAlertView } from '@/components/crane/CraneCallAlert';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import type { CraneCallAlert } from '@/lib/crane-call-alert';

const base = (i: number, o: Partial<CraneCallAlert>): CraneCallAlert => ({
  callId: `c${i}`, docno: `SC2609910${i}`, customerName: 'לוי שרה', customerNumber: '990001', city: 'חיפה',
  address: 'הנשיא 14', phone: '050-5550142', deviceName: 'G175', deviceSerial: '9990001175',
  fault: 'המנוף נעצר באמצע הרמה ולא יורד, המטופלת בערסל', fund: 'כללית', openedBy: 'שורה',
  openedAt: '2026-12-07T09:12:00+02:00', arrivedAt: '2026-12-07T09:15:00+02:00', seenBy: [], ...o,
});
const FIXTURES: CraneCallAlert[] = [
  base(1, { seenBy: [{ name: 'עמי גז', at: '2026-12-07T09:16:00+02:00' }] }),
  base(2, { customerName: 'פרץ יוסף', city: 'באר שבע', address: 'רגר 31', deviceName: 'G150E', fault: 'השלט לא מגיב' }),
  base(3, { customerName: 'מזרחי רחל', city: 'נתניה', address: null, phone: null, fund: null, fault: null }),
];

/**
 * ?view=crane-alert: החלון החוסם מעל מסך הסדרן האמיתי, עם פרטים בדויים.
 * `&n=3` לכמה קריאות, `&bare=1` בלי מסך הסדרן (לבדיקת נייד), `&dialog=1` כשדיאלוג אחר כבר פתוח מתחת (Radix חוסם לחיצות בכל העמוד).
 */
export function CraneAlertScene() {
  const p = new URLSearchParams(window.location.search);
  const qc = useQueryClient();
  // `&gate=1`: השער האמיתי מול מטמון מוזרק. `window.__craneArrive()` מדמה קריאה שהגיעה עכשיו.
  useEffect(() => {
    (window as unknown as { __craneArrive?: () => void }).__craneArrive = () => qc.setQueryData(CRANE_ALERTS_KEY, FIXTURES.slice(0, 1));
  }, [qc]);
  const [alerts, setAlerts] = useState(FIXTURES.slice(0, Number(p.get('n') ?? 1)));
  const [opened, setOpened] = useState('');
  const [under, setUnder] = useState(true);
  if (p.get('gate')) return (<><div className="min-h-screen bg-slate-50 p-4">מסך כלשהו</div><CraneCallAlertGate /></>);
  return (
    <>
      {p.get('bare') ? <div className="min-h-screen bg-slate-50 p-4 text-sm text-slate-500">מסך כלשהו</div> : <DispatchPage />}
      {p.get('dialog') && (
        <Dialog open={under} onOpenChange={setUnder}>
          <DialogContent><DialogTitle>דיאלוג אחר שהיה פתוח</DialogTitle></DialogContent>
        </Dialog>
      )}
      <CraneCallAlertView
        alerts={alerts}
        onAck={(id) => setAlerts((a) => a.filter((x) => x.callId !== id))}
        onOpen={(a) => setOpened(a.docno)}
      />
      <div id="scene-state" className="fixed bottom-1 start-1 z-[1200] text-[10px] text-slate-400">
        pending={alerts.length} opened={opened} under={under ? 'open' : 'closed'}
      </div>
    </>
  );
}
