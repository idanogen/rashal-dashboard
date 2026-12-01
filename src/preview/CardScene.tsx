import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CustomerCardBody } from '@/components/customer/CustomerCard';
import { customerCallsKey } from '@/lib/customer-card';
import { CARD_FIXTURE } from './card-fixture';
import { CALLS_FIXTURE } from './calls-fixture';

/**
 * ?view=card: כרטיס לקוח עם ההודעות והתמונות מהשטח על הציר (07/09/2026).
 * 01/12/2026: הכרטיס החדש, עם קריאות לדוגמה במטמון. `&layout=drawer` למגירה הצרה.
 */
export function CardScene() {
  const qc = useQueryClient();
  const c = CARD_FIXTURE.customer;
  useState(() => qc.setQueryData(customerCallsKey(c.customerNumber, c.phone, c.name), CALLS_FIXTURE));
  const params = new URLSearchParams(window.location.search);
  const drawer = params.get('layout') === 'drawer';
  return (
    <div dir="rtl" className="min-h-screen bg-slate-50 p-4">
      <div className={`mx-auto ${drawer ? 'max-w-3xl' : 'max-w-5xl'}`}>
        <CustomerCardBody data={CARD_FIXTURE} layout={drawer ? 'drawer' : 'page'} focus={params.get('focus')} />
      </div>
    </div>
  );
}
