import { OrderDetailDialog } from '@/components/orders/OrderDetailDialog';
import { recordFund } from '@/lib/health-fund';
import { ServiceCallDetailDialog } from '@/components/service-calls/ServiceCallDetailDialog';
import { Badge } from '@/components/ui/badge';
import { ProactiveTag } from './ProactiveTag';
import type { DispatchItemVM } from '@/components/dispatch/UnscheduledPanel';
import type { NewCustomer } from '@/types/customer';
import { isBareCustomer } from '@/types/customer';
import type { Order } from '@/types/order';
import type { Pickup } from '@/types/pickup';
import type { ServiceCall } from '@/types/service-call';
import { getZoneForCity } from '@/types/zone';
import { mediaBadge, MEDIA_BADGE_CLASS } from '@/lib/media-request-badge';
import { OrderItemsMeta } from '@/components/dispatch/OrderItemsMeta';
import type { MediaRequestState } from '@/hooks/useMediaRequests';
import {
  manualReasonLabel,
  mediaLabel,
  touchLabel,
  type ServiceCallLight,
  type ServiceLight,
} from '@/lib/service-call-light';

/** פס הצד של הכרטיס לפי הרמזור (15/09/2026). */
const LIGHT_BORDER: Record<ServiceLight, string> = {
  red: 'border-s-red-600',
  green: 'border-s-green-600',
  orange: 'border-s-orange-500',
  yellow: 'border-s-yellow-400',
};

/**
 * המרת ארבעת סוגי העבודה ל-DispatchItemVM. הבנאים האלה נקראים גם מהרכיבים
 * העוטפים וגם מ-DispatchPage, כדי שהחיפוש והסינון המשותפים יעבדו על אותו
 * מידע בדיוק שהכרטיס מציג.
 *
 * 🔴 dragId ו-dragData חייבים להישאר כפי שהם. ה-handlers ב-DispatchPage
 * מזהים לפיהם, ואין ביניהם חוזה מטיפוס שיתפוס שינוי.
 */

/** מחרוזת חיפוש אחת מכל השדות של הרשומה, מנוקה ומוכנה ב-lowercase. */
function haystack(...parts: (string | number | null | undefined)[]): string {
  return parts
    .filter((p) => p !== null && p !== undefined && p !== '')
    .join(' ')
    .toLowerCase();
}

function joinAddress(address?: string, city?: string): string | undefined {
  const line = `${address ?? ''}${city ? `${address ? ', ' : ''}${city}` : ''}`;
  return line || undefined;
}

/** תג קטן ברשימת הממתינים. */
const PILL = 'inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold';
const MARK_GREEN_BTN =
  'inline-flex items-center rounded-md border border-green-300 bg-green-50 px-2 py-0.5 text-[11px] font-bold text-green-800 hover:bg-green-100';
const IL_SHORT: Intl.DateTimeFormatOptions = {
  day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem',
};

// ─── הזמנות ────────────────────────────────────────────────
export function buildOrderItems(
  orders: Order[],
  zoneMap: Map<string, string>,
  groupSize?: Map<string, number>
): DispatchItemVM[] {
  return orders.map((order) => ({
    id: order.id,
    dragId: `order-${order.id}`,
    dragData: { type: 'order', order },
    zoneId: zoneMap.get(order.id) || 'unassigned',
    customerName: order.customerName,
    customerNumber: order.customerNumber,
    docNo: order.priorityOrderId,
    fund: recordFund(order.payerFund, order.healthFund),
    phone: order.phone,
    addressLine: joinAddress(order.address, order.city),
    created: order.created,
    dupCount: groupSize?.get(order.id),
    searchText: haystack(
      order.customerName,
      order.priorityOrderId,
      order.customerNumber,
      order.phone,
      order.fax,
      order.address,
      order.city,
      order.healthFund,
      order.payerFund,
      order.openedBy,
      order.agent,
      order.orderStatus,
      order.priorityStatus,
      order.customerStatus,
      order.customerRequestedTime,
      ...(order.items ?? []).flatMap((it) => [it.part, it.desc, it.serial])
    ),
    meta: order.items?.length ? <OrderItemsMeta items={order.items} /> : undefined,
    renderDetail: (open, onClose) => (
      <OrderDetailDialog order={order} open={open} onClose={onClose} />
    ),
  }));
}

// ─── קריאות שירות ──────────────────────────────────────────
export function buildServiceCallItems(
  calls: ServiceCall[],
  zoneMap: Map<string, string>,
  groupSize?: Map<string, number>,
  mediaStates?: Map<string, MediaRequestState>,
  /** רמזור קריאות השירות (15/09/2026). בלעדיו הכרטיס נראה כמו קודם. */
  lights?: Map<string, ServiceCallLight>,
  /** "סמן ירוק" בכרטיס אדום. */
  onMarkGreen?: (call: ServiceCall) => void,
  /** פתיחת מה שהלקוח שלח (עידן, 15/09/2026: "אין לי במסך פה גישה לתמונות ולסרטונים"). */
  onOpenMedia?: (call: ServiceCall) => void,
  /** קריאות שיש להן טופס קריאה מהמייל (עידן, 19/10/2026: "שיהיה חיווי לקובץ"). */
  docIds?: Set<string>,
  proactiveIds?: Set<string>
): DispatchItemVM[] {
  return calls.map((call) => {
    const mediaState = mediaStates?.get(call.id);
    const badge = mediaState ? mediaBadge(mediaState.state) : null;
    const light = lights?.get(call.id);
    const touch = light ? touchLabel(light.touch) : null;
    const media = light ? mediaLabel(light) : null;
    const returnedNotDone = light?.touch?.status === 'not_completed' && light.touch.kind !== 'follow_up';
    return {
    id: call.id,
    dragId: `servicecall-${call.id}`,
    dragData: { type: 'serviceCall', call },
    accentBorder: light ? LIGHT_BORDER[light.light] : undefined,
    zoneId: zoneMap.get(call.id) || 'unassigned',
    customerName: call.customerName,
    customerNumber: call.customerNumber,
    fund: recordFund(call.payerFund, call.healthFund),
    phone: call.phone,
    addressLine: joinAddress(call.address, call.city),
    created: call.created,
    dupCount: groupSize?.get(call.id),
    searchText: haystack(
      call.customerName,
      call.customerNumber,
      call.phone,
      call.address,
      call.city,
      call.healthFund,
      call.payerFund,
      call.openedBy,
      call.serviceCallStatus,
      call.priorityStatus,
      call.customerStatus,
      call.deviceSerial,
      call.deviceName,
      call.deviceDesc,
      call.faultDesc,
      call.symptomDesc,
      call.callType,
      call.serviceType
    ),
    meta: (
      <>
        {proactiveIds?.has(call.id) && <ProactiveTag />}
        {/* ⭐ "נהג כבר נגע" (עידן, 15/09/2026): מי ומתי, בכל צבע. */}
        {touch && (
          <p className="mt-1 flex flex-wrap gap-1">
            <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-800">
              👷 {touch}
            </span>
            {light?.light === 'orange' && (
              <span className="inline-flex items-center rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-700">↩ להמשך טיפול</span>
            )}
            {returnedNotDone && (
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">↩ חזר מהקו: לא בוצע</span>
            )}
          </p>
        )}
        {light?.touch?.note && (light.light === 'orange' || returnedNotDone) && (
          <p className="mt-1 rounded-md bg-orange-50 px-2 py-1 text-[11px] text-orange-950">"{light.touch.note}"</p>
        )}
        {light?.light === 'yellow' && (
          <p className="mt-1">
            <span className="inline-flex items-center rounded-full bg-yellow-50 px-2 py-0.5 text-[11px] font-bold text-yellow-800">🏪 פרונטלית, מגיע לבד</span>
          </p>
        )}
        {light && (media || (light.light === 'green' && light.manual)) && (
          <p className="mt-1 flex flex-wrap gap-1">
            {media && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenMedia?.(call);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                title="לצפייה במה שהלקוח שלח"
                className={`${PILL} bg-green-50 text-green-800 underline-offset-2 hover:bg-green-100 hover:underline`}
              >
                {media} ‹
              </button>
            )}
            {!media && light.manual && (
              <span
                className="inline-flex items-center rounded-md border border-dashed border-green-300 bg-green-50 px-2 py-0.5 text-[11px] text-green-800"
                title={light.manual.note ? `${manualReasonLabel(light.manual.reason)} · ${light.manual.note}` : manualReasonLabel(light.manual.reason)}
              >
                ✍ ירוק ידני · {light.manual.by} · <bdi>{new Date(light.manual.at).toLocaleString('he-IL', IL_SHORT)}</bdi>
              </span>
            )}
          </p>
        )}
        {light?.light === 'red' && onMarkGreen && (
          <p className="mt-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onMarkGreen(call);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className={MARK_GREEN_BTN}
            >
              ✓ סמן ירוק
            </button>
          </p>
        )}
        {/* ⭐ חיווי טופס הקריאה מהמייל (עידן, 19/10/2026). לחיצה פותחת את הכרטיס, שם הטופס. */}
        {docIds?.has(call.id) && (
          <p className="mt-1">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenMedia?.(call);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              title="טופס הקריאה המקורי מפריוריטי נקלט מהמייל. לחיצה לצפייה."
              className={`${PILL} bg-indigo-50 text-indigo-700 underline-offset-2 hover:bg-indigo-100 hover:underline`}
            >
              📄 טופס הקריאה ‹
            </button>
          </p>
        )}
        {/* חיווי "תמונה לפני טכנאי": ירוק = יש תמונה, אפשר לתאם. בירוק מהרמזור
            כבר מוצג מה הגיע, ולכן התג הזה נשאר לאדום (מה קורה עם הבקשה). */}
        {badge && light?.light !== 'green' && (
          <p className="mt-0.5">
            <span
              className={`inline-block rounded-full px-2 py-1 text-xs font-semibold ${MEDIA_BADGE_CLASS[badge.tone]}`}
              title={mediaState?.mediaReceivedAt ? `התקבלה ${new Date(mediaState.mediaReceivedAt).toLocaleString('he-IL')}` : badge.long}
            >
              {badge.label}
            </span>
          </p>
        )}
        {(call.faultDesc || call.symptomDesc) && (
          <p className="mt-0.5 text-[11px] font-medium text-amber-800">
            תקלה: {call.faultDesc ?? call.symptomDesc}
            {call.faultDesc && call.symptomDesc ? ` · ${call.symptomDesc}` : ''}
          </p>
        )}
        {(call.deviceName || call.deviceSerial) && (
          <p
            className="mt-0.5 text-[11px] text-muted-foreground"
            title={call.deviceDesc ?? undefined}
          >
            מכשיר: <bdi>{call.deviceName ?? '—'}</bdi>
            {call.deviceSerial && (
              <>
                {' '}
                · סריאלי <bdi>{call.deviceSerial}</bdi>
              </>
            )}
          </p>
        )}
      </>
    ),
    renderDetail: (open, onClose) => (
      <ServiceCallDetailDialog call={call} open={open} onClose={onClose} />
    ),
    };
  });
}

// ─── איסופים ───────────────────────────────────────────────
export function buildPickupItems(
  pickups: Pickup[],
  onShowDetails: (pickup: Pickup) => void
): DispatchItemVM[] {
  return pickups.map((pickup) => {
    const lineCount = pickup.lines?.length ?? 0;
    return {
      id: pickup.id,
      dragId: pickup.id,
      dragData: { type: 'pickup', pickup },
      zoneId: getZoneForCity(pickup.city) || 'unassigned',
      customerName: pickup.customerName,
      customerNumber: pickup.customerNumber,
      phone: pickup.phone,
      addressLine: joinAddress(pickup.address, pickup.city),
      created: pickup.created,
      searchText: haystack(
        pickup.customerName,
        pickup.customerNumber,
        pickup.phone,
        pickup.address,
        pickup.city,
        pickup.priorityPickupId,
        pickup.priorityStatus,
        pickup.pickupStatus,
        pickup.sourceOrder,
        pickup.deliveryNote,
        pickup.reference,
        pickup.toWarehouse,
        pickup.agent,
        pickup.openedBy,
        ...(pickup.lines ?? []).flatMap((l) => [
          l.part,
          l.desc,
          l.barcode,
          l.sourceOrder,
          l.returnReason,
        ])
      ),
      meta: pickup.priorityPickupId ? (
        <p className="mt-0.5 text-[11px] text-muted-foreground" dir="ltr">
          מסמך: {pickup.priorityPickupId}
        </p>
      ) : undefined,
      footerBadges: (
        <>
          {pickup.priorityStatus && (
            <Badge variant="outline" className="h-4 px-1 text-[10px]">
              {pickup.priorityStatus}
            </Badge>
          )}
          {lineCount > 0 && (
            <Badge variant="outline" className="h-4 px-1 text-[10px]">
              {lineCount} פריטים
            </Badge>
          )}
        </>
      ),
      onShowDetails: () => onShowDetails(pickup),
    };
  });
}

// ─── לקוחות חדשים ──────────────────────────────────────────
export function buildCustomerItems(customers: NewCustomer[]): DispatchItemVM[] {
  return customers.map((customer) => ({
    id: customer.customerNumber,
    dragId: customer.customerNumber,
    dragData: { type: 'customer', customer },
    zoneId: getZoneForCity(customer.city) || 'unassigned',
    customerName: customer.customerName,
    customerNumber: customer.customerNumber,
    phone: customer.phone,
    addressLine: joinAddress(customer.address, customer.city),
    created: customer.openedAt,
    searchText: haystack(
      customer.customerName,
      customer.customerNumber,
      customer.phone,
      customer.fax,
      customer.address,
      customer.city,
      customer.agent,
      customer.healthFund,
      customer.openedBy
    ),
    nameBadge: isBareCustomer(customer) ? (
      <span className="ms-1 inline-flex h-4 shrink-0 items-center rounded bg-violet-600 px-1 text-[10px] font-semibold text-white">
        ללא הזמנה
      </span>
    ) : undefined,
    footerBadges: (
      <>
        {customer.healthFund && (
          <Badge variant="outline" className="h-4 max-w-[140px] truncate px-1 text-[10px]">
            {customer.healthFund}
          </Badge>
        )}
        {customer.hasOrder && (
          <Badge variant="secondary" className="h-4 px-1 text-[10px]">
            יש הזמנה
          </Badge>
        )}
        {customer.hasServiceCall && (
          <Badge variant="secondary" className="h-4 px-1 text-[10px]">
            יש קריאה
          </Badge>
        )}
        {customer.hasPickup && (
          <Badge variant="secondary" className="h-4 px-1 text-[10px]">
            יש איסוף
          </Badge>
        )}
        {customer.openedBy && (
          <span className="text-[10px] text-muted-foreground">נפתח ע"י {customer.openedBy}</span>
        )}
      </>
    ),
  }));
}
