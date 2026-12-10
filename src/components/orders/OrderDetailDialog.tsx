import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Phone, MapPin, FileText, User, Building2, Calendar, Package } from 'lucide-react';
import type { Order } from '@/types/order';
import { StatusDropdown } from './StatusDropdown';
import { OrderArchiveButton } from './OrderArchiveButton';
import { getDaysSinceCreated, getDaysColor } from '@/lib/utils';
import { daysAgoLabel } from '@/lib/days-label';

interface OrderDetailDialogProps {
  order: Order | null;
  open: boolean;
  onClose: () => void;
}

export function OrderDetailDialog({ order, open, onClose }: OrderDetailDialogProps) {
  if (!order) return null;

  const googleMapsUrl = order.address
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
        `${order.address}${order.city ? ', ' + order.city : ''}`
      )}`
    : null;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <User className="h-5 w-5 text-primary" />
            {order.customerName}
          </DialogTitle>
          {order.priorityOrderId && (
            <p className="text-sm text-muted-foreground">
              הזמנה בפריוריטי <bdi className="font-semibold text-foreground select-all">{order.priorityOrderId}</bdi>
            </p>
          )}
        </DialogHeader>

        <div className="space-y-5 pt-2">
          {/* Status Section */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                סטטוס הזמנה
              </label>
              <StatusDropdown
                orderId={order.id}
                currentValue={order.orderStatus}
                type="orderStatus"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                סטטוס טיפול
              </label>
              <StatusDropdown
                orderId={order.id}
                currentValue={order.status}
                type="status"
              />
            </div>
          </div>

          {/* Info Grid */}
          <div className="space-y-3 rounded-lg border bg-muted/30 p-4">
            {/* Phone */}
            {order.phone && (
              <InfoRow icon={Phone} label="טלפון">
                <a
                  href={`tel:${order.phone}`}
                  className="font-medium text-primary underline-offset-2 hover:underline"
                  dir="ltr"
                >
                  {order.phone}
                </a>
              </InfoRow>
            )}

            {/* Address */}
            {(order.address || order.city) && (
              <InfoRow icon={MapPin} label="כתובת">
                <div className="flex items-center gap-2">
                  <span>
                    {order.address}
                    {order.address && order.city ? ', ' : ''}
                    {order.city}
                  </span>
                  {googleMapsUrl && (
                    <a
                      href={googleMapsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 text-xs text-primary hover:underline"
                    >
                      מפה ↗
                    </a>
                  )}
                </div>
              </InfoRow>
            )}

            {/* Health Fund */}
            {order.healthFund && (
              <InfoRow icon={Building2} label="קופ״ח">
                {order.healthFund}
              </InfoRow>
            )}

            {/* Customer Status */}
            {order.customerStatus && (
              <InfoRow icon={User} label="סוג לקוח">
                <Badge variant="outline" className="text-xs">
                  {order.customerStatus}
                </Badge>
              </InfoRow>
            )}

            {/* Opened By */}
            {order.openedBy && (
              <InfoRow icon={User} label="נפתח ע״י">
                {order.openedBy}
              </InfoRow>
            )}

            {/* Agent */}
            {order.agent && (
              <InfoRow icon={User} label="סוכן">
                {order.agent}
              </InfoRow>
            )}

            {/* Fax */}
            {order.fax && (
              <InfoRow icon={FileText} label="פקס">
                <span dir="ltr">{order.fax}</span>
              </InfoRow>
            )}

            {/* Created */}
            {order.created && (
              <InfoRow icon={Calendar} label="תאריך יצירה">
                {new Date(order.created).toLocaleDateString('he-IL')}
                {(() => {
                  const days = getDaysSinceCreated(order.created);
                  if (days === null) return null;
                  return (
                    <span className={`mr-1 font-semibold ${getDaysColor(days)}`}>
                      ({daysAgoLabel(days)})
                    </span>
                  );
                })()}
              </InfoRow>
            )}
          </div>

          {/* Equipment / Items (עמי #2 — ציוד להזמנה) */}
          {order.items && order.items.length > 0 && (
            <div>
              <label className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Package className="h-3.5 w-3.5" />
                ציוד להזמנה ({order.items.length})
              </label>
              <div className="overflow-hidden rounded-lg border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-muted/50 text-xs text-muted-foreground">
                      <th className="p-2 text-start font-medium">פריט</th>
                      <th className="p-2 text-start font-medium">מק״ט</th>
                      <th className="p-2 text-center font-medium">כמות</th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.items.map((item, i) => (
                      <tr key={i} className="border-t">
                        <td className="p-2">
                          {item.desc ?? item.part ?? '—'}
                          {item.serial && (
                            <span className="ms-1 text-xs text-muted-foreground" dir="ltr">
                              ({item.serial})
                            </span>
                          )}
                        </td>
                        <td className="p-2 text-muted-foreground" dir="ltr">
                          {item.part ?? '—'}
                        </td>
                        <td className="p-2 text-center font-medium">{item.qty ?? 1}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Documents */}
          {order.documents && order.documents.length > 0 && (
            <div>
              <label className="mb-2 block text-xs font-medium text-muted-foreground">
                מסמכים ({order.documents.length})
              </label>
              <div className="space-y-1.5">
                {order.documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center gap-2 rounded-md border bg-card p-2 text-sm"
                  >
                    <FileText className="h-4 w-4 text-muted-foreground" />
                    <span className="truncate flex-1">{doc.filename}</span>
                    {doc.sizeBytes != null && (
                      <span className="text-xs text-muted-foreground">
                        {(doc.sizeBytes / 1024).toFixed(0)} KB
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <OrderArchiveButton order={order} onDone={onClose} />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function InfoRow({
  icon: Icon,
  label,
  children,
}: {
  icon: React.ElementType;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 text-sm">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <span className="text-muted-foreground">{label}: </span>
        <span>{children}</span>
      </div>
    </div>
  );
}
