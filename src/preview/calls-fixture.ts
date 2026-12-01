import type { CustomerCall } from '@/lib/customer-calls';

/**
 * ?view=card: קריאות לדוגמה לכרטיס הלקוח החדש (01/12/2026). המבנה של `customer_calls`,
 * בדמות לקוח עם קריאות חוזרות על כסא אחד. שמות ומספרים בדויים.
 */

const visit = (o: Partial<CustomerCall['visits'][number]>) => ({
  id: crypto.randomUUID(), date: null, driver: 'דוד כהן', status: 'completed', kind: null, note: null,
  reason: null, officeNote: null, arrivedAt: null, completedAt: null, ...o,
});

const base = {
  priorityStatus: 'בוצעה', status: 'בוצע', callType: 'טלפונית', serviceType: 'תשלום מלא', faultDesc: null,
  deviceName: 'SRQ400M', deviceDesc: 'כסא ממונע Q400 M תוצרת SUNRISE MEDICAL', deviceSerial: '230250150700001',
  payerFund: 'קופת חולים לאומית', healthFund: 'לאומית', openedBy: 'שורה', closedBy: 'שורה', closedOn: null,
  archivedReason: null, match: 'number' as const, visits: [], thread: [],
};

export const CALLS_FIXTURE: CustomerCall[] = [
  {
    ...base, id: 'c1', docno: 'SC2604134', openedAt: '2026-11-15T07:32:00Z',
    faultText: 'מטען לא תקין\nלא עובד בכלל\n\n0541234567', closedOn: '2026-11-15',
    visits: [visit({ id: 'v1', date: '2026-11-15', arrivedAt: '2026-11-15T18:15:00Z', completedAt: '2026-11-15T19:45:00Z' })],
    thread: [
      { at: '2026-11-15T08:03:50Z', by: 'אבירם', role: 'team_manager', stopId: null, text: 'סומנה ירוקה ידנית, בלי תמונה מהלקוח: ברור מה צריך', photos: [] },
      { at: '2026-11-15T18:23:44Z', by: 'דוד כהן', role: 'driver', stopId: null, text: null, photos: ['/rashal-mark.png'] },
      { at: '2026-11-15T19:41:29Z', by: 'דוד כהן', role: 'driver', stopId: null, text: 'בוצע החלפת מצברים', photos: [] },
      { at: '2026-11-15T19:41:48Z', by: 'דוד כהן', role: 'driver', stopId: null, text: 'הוחלף מטען מלאי', photos: [] },
    ],
  },
  {
    ...base, id: 'c2', docno: 'SC2604128', openedAt: '2026-11-15T06:10:00Z', faultText: 'מצבר לא מחזיק חצי יום',
    visits: [visit({ id: 'v2', date: '2026-11-15', note: 'החלפת מצברים, החלפת מטען מלאי' })],
  },
  {
    ...base, id: 'c3', docno: 'SC2603921', openedAt: '2026-11-01T09:00:00Z', faultText: 'בורג נשבר ברקליין\nשלח תמונות בוואטס אפ',
    visits: [visit({ id: 'v3', date: '2026-11-15' })],
  },
  { ...base, id: 'c4', docno: 'SC2603682', openedAt: '2026-10-14T09:00:00Z', faultText: 'תקלה בברקסים, בעיה במצברים, כיוון רגליות' },
  {
    ...base, id: 'c5', docno: 'SC2603369', openedAt: '2026-09-24T09:00:00Z', priorityStatus: 'סופית',
    faultText: '0541234567 הכיסא כשהוא מכובה עדיין נוסע',
    visits: [visit({ id: 'v5', date: '2026-10-01', driver: 'רודי', status: 'not_completed', reason: 'הלקוח לא בבית' })],
  },
  { ...base, id: 'c6', docno: 'SC2602695', openedAt: '2026-08-09T09:00:00Z', priorityStatus: 'מבוטלת', status: 'בוטל', faultText: null },
  ...['SC2602578', 'SC2602424', 'SC2601622', 'SC2600711'].map((docno, i) => ({
    ...base, id: `o${i}`, docno, openedAt: `2026-0${7 - i}-10T09:00:00Z`, priorityStatus: 'סופית', faultText: 'נשבר פין בתוך המטען',
  })),
];
