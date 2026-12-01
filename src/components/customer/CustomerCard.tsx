import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { CustomerCardBody } from '@/components/customer/CustomerCardBody';
import { fetchCustomerCard, customerCardKey } from '@/lib/customer-card';

export { CustomerCardBody };

/**
 * כרטיס הלקוח.
 *
 * ⭐ **רכיב אחד, שלוש נקודות כניסה** (מסך ייעודי · מגירה מכל רשימה ·
 * החלונית שבפריוריטי). זה מה שכבר עבד לנו בתיבת השיחות: אי אפשר שאחד
 * יתקן באג והשני יישאר איתו. מ-01/12/2026 הגוף הוא הכרטיס החדש (`CustomerCardBody.tsx`).
 *
 * 🔴 **המסך קורא בלבד.** אין כאן שום כתיבה, לא לפריוריטי ולא אצלנו.
 */

/**
 * העטיפה שמושכת את הנתונים.
 *
 * ⭐ נטענת רק כשיש למי לטעון, ולכן פתיחת מגירה היא הדבר שמתחיל את
 * העבודה, לא ציור המסך. [[render_must_not_start_work]]
 */
export function CustomerCard({
  customerNumber, phone, layout = 'page', focus,
}: { customerNumber: string | null; phone: string | null; layout?: 'page' | 'drawer'; focus?: string | null }) {
  const q = useQuery({
    queryKey: customerCardKey(customerNumber, phone),
    queryFn: () => fetchCustomerCard(customerNumber, phone),
    enabled: Boolean(customerNumber || phone),
    staleTime: 30 * 1000,
  });

  if (q.isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> טוען את הכרטיס…
      </div>
    );
  }
  if (q.isError) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        לא הצלחתי לטעון את הכרטיס. {q.error instanceof Error ? q.error.message : ''}
      </div>
    );
  }
  if (!q.data || q.data.ok === false) {
    return (
      <div className="rounded-xl border bg-slate-50 p-4 text-sm text-muted-foreground">
        {q.data?.error === 'need customer or phone' ? 'בחר לקוח כדי לראות את הכרטיס.' : 'לא נמצא לקוח.'}
      </div>
    );
  }
  return <CustomerCardBody data={q.data} layout={layout} focus={focus} />;
}
