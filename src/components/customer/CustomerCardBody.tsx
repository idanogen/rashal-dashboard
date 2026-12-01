import { useMemo, useState } from 'react';
import {
  Truck, Wrench, PackageOpen, AlertTriangle, User, MapPin, Phone, MessageSquare,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { CustomerPhoneBook } from '@/components/customer/CustomerPhoneBook';
import { LastVisitBadge } from '@/components/customer/LastVisitBadge';
import { Section, OpenRow } from '@/components/customer/CardParts';
import { StockPanel } from '@/components/customer/CustomerStockPanel';
import { CustomerTimeline } from '@/components/customer/CustomerTimeline';
import { CustomerCallsPanel, RepeatAlert } from '@/components/customer/CustomerCallsPanel';
import { useCallsDocs, useCustomerCalls } from '@/hooks/useCustomerCalls';
import {
  AllPhotos, AllSignedDocs, DocumentsSection, WaAndSurveys, type PhotoItem, type SignedItem,
} from '@/components/customer/CardSideSections';
import { useStopDocs } from '@/hooks/useStopDocs';
import { focusDocRef } from '@/lib/card-focus';
import { answerLine, certaintyNote, identityNote } from '@/lib/customer-answer';
import { callPhotos, deviceRepeats } from '@/lib/customer-calls';
import type { CustomerCardData } from '@/lib/customer-card';
import { HEALTH_FUND_LABEL, recordFund } from '@/lib/health-fund';

/**
 * ⭐ כרטיס הלקוח החדש (עידן 01/12/2026: "הכיוון טוב, שיחליף את הכרטיס הקיים").
 * המבנה מהמוקאפ: מי הלקוח ופעולות, מבט אחד, הציוד, התראת קריאות חוזרות, ואז לשוניות
 * כשקריאות השירות ראשונות, כל אחת נפתחת למה שדווח, מה נעשה, טפסים ותמונות.
 * מה שהיה בכרטיס הקודם נשאר: התשובה ללקוח, אזהרות הזהות וההתאמה, הפתוחים, ספר הטלפונים,
 * הציר המלא (לשונית אחרונה) והדגשת מסמך שחיפשו.
 *
 * 🔴 המגירה צרה, ונקודות השבירה של Tailwind נמדדות מול החלון: `layout` מכריע, לא `md:`.
 */

type Tab = 'calls' | 'docs' | 'signed' | 'photos' | 'wa' | 'timeline';

const ACTION = 'inline-flex items-center gap-1 rounded-lg border bg-white px-2.5 py-1.5 text-[12px] font-semibold text-slate-700 hover:bg-slate-50';

const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit' }) : 'אין';

function Glance({ label, value, wide }: { label: string; value: string | number; wide: boolean }) {
  return (
    <div className="rounded-xl border bg-white px-3 py-2">
      <div className={`font-extrabold text-slate-900 ${wide ? 'text-xl' : 'text-lg'}`}><bdi>{value}</bdi></div>
      <div className="text-[11.5px] text-muted-foreground">{label}</div>
    </div>
  );
}

export function CustomerCardBody({
  data, layout = 'page', focus,
}: { data: CustomerCardData; layout?: 'page' | 'drawer'; focus?: string | null }) {
  const c = data.customer;
  const page = layout === 'page';
  const orders = data.open?.orders ?? [];
  const openCalls = data.open?.calls ?? [];
  const pickups = data.open?.pickups ?? [];
  const answer = answerLine(orders, openCalls, undefined, data.stock);
  const certainty = certaintyNote(data.match);
  const identity = identityNote(c);
  const timeline = useMemo(() => data.timeline ?? [], [data.timeline]);
  const lastVisit = timeline
    .filter((e) => e.kind === 'stop' && e.at)
    .reduce<(typeof timeline)[number] | null>((best, e) => (best && best.at >= e.at ? best : e), null);

  const callsQ = useCustomerCalls(c.customerNumber, c.phone, c.name);
  const calls = callsQ.data;
  const callDocs = useCallsDocs(calls);
  const callStops = useMemo(() => new Set((calls ?? []).flatMap((x) => x.visits.map((v) => v.id))), [calls]);
  const otherStops = useMemo(
    () => timeline.filter((e) => e.kind === 'stop' && e.stopId && !callStops.has(e.stopId)),
    [timeline, callStops],
  );
  const otherDocs = useStopDocs(otherStops.map((e) => e.stopId as string));
  const repeats = useMemo(() => deviceRepeats(calls ?? []), [calls]);

  const focusRef = focusDocRef(focus);
  const [tab, setTab] = useState<Tab>(focusRef && !/^SC/i.test(focusRef) ? 'timeline' : 'calls');

  const signedItems: SignedItem[] = [
    ...(calls ?? []).flatMap((x) => x.visits.map((v) => ({ stopId: v.id, context: `קריאה ${x.docno ?? ''}` }))),
    ...otherStops.map((e) => ({ stopId: e.stopId as string, context: (e.refs ?? []).join(' ') || e.title })),
  ];
  const allDocs = { ...(otherDocs.data ?? {}), ...(callDocs.data ?? {}) };
  const signedCount = signedItems.reduce((n, it) => n + (allDocs[it.stopId]?.signed.length ?? 0), 0);
  const photos: PhotoItem[] = [
    ...(calls ?? []).flatMap((x) => callPhotos(x).map((p) => ({ url: p.url, context: `${x.docno ?? ''} · ${p.by ?? ''}` }))),
    ...timeline
      .filter((e) => (e.photos ?? []).length > 0)
      .flatMap((e) => (e.photos ?? []).map((url) => ({ url, context: `${day(e.at)} · ${e.by ?? e.ref ?? ''}` }))),
  ].filter((p, i, a) => a.findIndex((q) => q.url === p.url) === i);

  // 🔴 רק משלם אמיתי. סוג הלקוח ("משרד הבריאות") אינו קופה (זיכרון real-fund-is-payer).
  const payer = (calls ?? []).find((x) => x.payerFund)?.payerFund ?? null;
  const fund = payer ? recordFund(payer, null) : 'none';
  const devices = (data.stock?.devices?.length ?? 0) + (data.stock?.accessories?.length ?? 0);
  const openNow = orders.length + openCalls.length + pickups.length;
  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: 'calls', label: 'קריאות שירות', count: calls?.length },
    { key: 'docs', label: 'אספקות ומסמכים' },
    { key: 'signed', label: 'מסמכים חתומים', count: signedCount },
    { key: 'photos', label: 'תמונות', count: photos.length },
    { key: 'wa', label: 'וואטסאפ וסקרים' },
    { key: 'timeline', label: 'ציר מלא' },
  ];

  return (
    <div className="space-y-3">
      {/* ── מי הלקוח ופעולות ── */}
      <div className="rounded-xl border bg-white p-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xl font-extrabold text-slate-900">{c.name || 'לא מזוהה'}</div>
            <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-muted-foreground">
              {c.customerNumber && <span>לקוח <bdi className="font-mono">{c.customerNumber}</bdi></span>}
              {fund !== 'none' && <span>קופה משלמת: <b className="text-slate-700">{HEALTH_FUND_LABEL[fund]}</b></span>}
            </div>
            {(c.address || c.city) && (
              <div className="mt-0.5 flex items-center gap-1 text-[12px] text-muted-foreground">
                <MapPin className="h-3 w-3" />{[c.address, c.city].filter(Boolean).join(', ')}
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {c.phone && (
              <a href={`/inbox?phone=${encodeURIComponent(c.phone)}`} className={ACTION}>
                <MessageSquare className="h-3.5 w-3.5" /> וואטסאפ
              </a>
            )}
            {c.phone && (
              <a href={`tel:${c.phone}`} className={ACTION}>
                <Phone className="h-3.5 w-3.5" /> <bdi>{c.phone}</bdi>
              </a>
            )}
          </div>
        </div>
        {c.agent && (
          <Badge variant="outline" className="mt-2 text-[11px]"><User className="me-1 h-3 w-3" /> {c.agent}</Badge>
        )}
        {c.customerNumber && (
          <div className="mt-3 border-t pt-2">
            <div className="mb-1 text-[12.5px] font-bold text-slate-800">טלפונים ואנשי קשר</div>
            <CustomerPhoneBook customerNumber={c.customerNumber} mainPhone={c.phone} />
          </div>
        )}
      </div>

      {/* ── במבט אחד ── */}
      <div className={`grid gap-2 ${page ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-2'}`}>
        <Glance label="קריאות שירות" value={calls ? calls.length : callsQ.isLoading ? '…' : data.counts?.calls ?? 0} wide={page} />
        <Glance label="פתוח עכשיו" value={openNow} wide={page} />
        <Glance label="ביקור אחרון" value={lastVisit ? day(lastVisit.at) : 'אין'} wide={page} />
        <Glance label="ציוד אצל הלקוח" value={devices} wide={page} />
      </div>

      {/* ── התשובה ללקוח ── */}
      <div
        className={`rounded-xl border-2 p-3 ${
          answer.tone === 'ok' ? 'border-emerald-300 bg-emerald-50/70'
            : answer.tone === 'warn' ? 'border-amber-300 bg-amber-50/70' : 'border-slate-200 bg-slate-50'
        }`}
      >
        <div className="text-[11px] font-semibold text-muted-foreground">התשובה ללקוח</div>
        <div className="mt-0.5 text-[15px] font-bold text-slate-900">{answer.text}</div>
        {lastVisit && (
          <LastVisitBadge
            date={lastVisit.at.slice(0, 10)}
            driver={lastVisit.ref}
            outcome={lastVisit.title === 'בוצע בשטח' ? 'completed' : 'not_completed'}
          />
        )}
      </div>

      {identity && <Note text={identity} />}
      <StockPanel stock={data.stock} />
      {repeats.map((r) => <RepeatAlert key={r.serial} r={r} />)}
      {certainty && <Note text={`${certainty} הן מוצגות כאן ומסומנות בנפרד.`} />}

      {/* ── פתוחים ── */}
      {openNow > 0 && (
        <div className={`grid gap-2 ${page ? 'md:grid-cols-2' : ''}`}>
          {orders.length > 0 && (
            <Section title="משלוחים פתוחים" icon={Truck} count={orders.length}>
              <div className="space-y-2">{orders.map((o) => <OpenRow key={o.id} item={o} icon={Truck} />)}</div>
            </Section>
          )}
          {openCalls.length > 0 && (
            <Section title="קריאות שירות פתוחות" icon={Wrench} count={openCalls.length}>
              <div className="space-y-2">{openCalls.map((o) => <OpenRow key={o.id} item={o} icon={Wrench} />)}</div>
            </Section>
          )}
          {pickups.length > 0 && (
            <Section title="איסופים פתוחים" icon={PackageOpen} count={pickups.length}>
              <div className="space-y-2">{pickups.map((o) => <OpenRow key={o.id} item={o} icon={PackageOpen} />)}</div>
            </Section>
          )}
        </div>
      )}

      {/* ── לשוניות ── */}
      <div className="flex flex-wrap gap-1 border-b pb-1" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold transition ${
              tab === t.key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {t.label}{t.count != null && <span className="ms-1 opacity-70">({t.count})</span>}
          </button>
        ))}
      </div>

      {tab === 'calls' && (
        <CustomerCallsPanel
          calls={calls}
          docs={callDocs.data}
          loading={callsQ.isLoading}
          error={callsQ.error instanceof Error ? callsQ.error : null}
          customer={c}
          focus={focusRef}
        />
      )}
      {tab === 'docs' && (
        <DocumentsSection data={data} />
      )}
      {tab === 'signed' && <AllSignedDocs items={signedItems} docs={allDocs} />}
      {tab === 'photos' && <AllPhotos photos={photos} />}
      {tab === 'wa' && <WaAndSurveys data={data} />}
      {tab === 'timeline' && <CustomerTimeline events={timeline} focus={focus} />}
    </div>
  );
}

function Note({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-1.5 rounded-lg bg-slate-50 px-3 py-2 text-[11.5px] text-muted-foreground">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
      <span>{text}</span>
    </div>
  );
}
