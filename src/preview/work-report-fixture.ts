import { toWorkItem, type WorkItem, type WorkLine } from '@/lib/work-report';

/**
 * נתוני תצוגה לדוח העבודה (`?view=work-report`). בצורה של נובמבר 2026 (מוהנד: 76 אספקות ו-29 איסופים),
 * מוגרלים בעקביות ולא אמיתיים: הדוח החי נשען על RLS ודורש התחברות.
 */
const CRANE: WorkLine[] = [{ part: 'G175', desc: 'מנוף חשמלי SUNRISE MEDICAL למשקל עד 175 ק"ג' }, { part: 'השתתפות', desc: 'השתתפות עצמית לקוח' }];
const CHAIR: WorkLine[] = [{ part: '218RAFPS', desc: 'גרדיאן שלמות רוחב מושב 45 תוצרת SUNRISE MEDICAL' }];
const POWER: WorkLine[] = [{ part: 'Q300', desc: 'כסא ממונע Q300 MINI' }];
const ACC: WorkLine[] = [{ part: 'JEV1818F', desc: 'כרית ויסקו 45X45' }];
const CITIES = ['חדרה', 'טמרה', 'ירושלים', 'בית שאן', 'עילוט', 'אום אל פחם', 'קלנסווה', 'חיפה'];
const NAMES = ['אבו ראס מוחמד', 'שמעוני שמעון', 'דיאב יומנא', 'הס אסתר', 'אגבאריה אמנה', 'שרפלר רחל', 'חדד יהודה'];

type Mix = Partial<Record<'dc' | 'dch' | 'dp' | 'da' | 'pc' | 'pch' | 'pp' | 'pa' | 'service' | 'task', number>>;
const PEOPLE: Record<string, Mix> = {
  'רודי': { dc: 28, dch: 30, da: 16, pc: 22, pch: 24, pa: 4, task: 14 },
  'מוהנד': { dc: 31, dch: 27, dp: 3, da: 15, pc: 12, pch: 15, pp: 2, task: 3 },
  'דוד חסידים': { dc: 24, dch: 20, dp: 2, da: 10, pc: 14, pch: 15, pp: 4, service: 3, task: 8 },
  'אבי': { dc: 1, da: 3, service: 74, task: 19 },
  'דוד גוזלן': { dch: 2, da: 1, pch: 1, service: 77, task: 15 },
};

export function workReportFixture(): WorkItem[] {
  const out: WorkItem[] = [];
  let n = 0;
  for (const [driver, mix] of Object.entries(PEOPLE)) {
    for (const [k, count] of Object.entries(mix)) {
      for (let i = 0; i < (count ?? 0); i++) {
        n += 1;
        const pickup = k.startsWith('p');
        const lines = { dc: CRANE, pc: CRANE, dch: CHAIR, pch: CHAIR, dp: POWER, pp: POWER, da: ACC, pa: ACC }[k] ?? null;
        const src = k === 'service' || k === 'task' ? k : pickup ? 'pickup' : 'delivery';
        out.push(toWorkItem({
          id: `w${n}`, driver, delivery_date: `2026-11-${String(1 + (n % 29)).padStart(2, '0')}`, source_type: src,
          customer_name: NAMES[n % NAMES.length], city: CITIES[n % CITIES.length], completed_at: null,
          order_items: src === 'delivery' ? lines : null, pickup_lines: src === 'pickup' ? lines : null,
          call_number: src === 'service' ? `SC26${String(3900 + n)}` : null, device_desc: src === 'service' ? 'כסא ממונע Q6 EDGE' : null,
          doc: src === 'delivery' ? `SO26${String(3800 + n)}` : src === 'pickup' ? `RT26${String(2100 + n)}` : null,
        }));
      }
    }
  }
  return out;
}
