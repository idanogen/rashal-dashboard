import { supabase } from './supabase';
import {
  PAST_MEDIA_PAGE, PUBLIC_MEDIA_BUCKET, parsePastMedia, pastMediaKey, tilePathOf,
  type PastMedia, type PastMediaPage,
} from './media-history';

/** מי הלקוח: עצירה, קריאה שלא שובצה, או מספר לקוח. המסד גוזר מהעצירה מספר וטלפון. */
export interface PastMediaTarget {
  stopId?: string | null;
  serviceCallId?: string | null;
  customerNumber?: string | null;
}

export const pastMediaTargetKey = (t: PastMediaTarget) => [t.stopId ?? '', t.serviceCallId ?? '', t.customerNumber ?? ''];

export async function fetchPastMedia(t: PastMediaTarget, before: string | null): Promise<PastMediaPage> {
  const { data, error } = await supabase.rpc('customer_media_history', {
    p_stop_id: t.stopId || null,
    p_service_call_id: t.serviceCallId || null,
    p_customer_number: t.customerNumber || null,
    p_before: before,
    p_limit: PAST_MEDIA_PAGE,
  });
  if (error) throw new Error(error.message);
  return parsePastMedia(data);
}

/** כמה זמן חיה כתובת חתומה לקובץ מהדלי הפרטי. */
const SIGNED_SECONDS = 600;

export interface PastMediaUrls {
  thumb: Record<string, string>;
  full: Record<string, string>;
}

/**
 * כתובות לעמוד אחד: לאריח המוקטנת השמורה (כ-7KB, `tilePathOf`), ולפתיחה המקור.
 * הדלי הציבורי לא דורש בקשה לשרת; בדלי הפרטי חתימה אחת באצווה לכל הנתיבים.
 * 🔴 05/12/2026: בלי render/image של סופבייס (מכסה של 100 במחזור, עידן).
 */
export async function pastMediaUrls(items: PastMedia[]): Promise<PastMediaUrls> {
  const thumb: Record<string, string> = {};
  const full: Record<string, string> = {};
  const byBucket = new Map<string, PastMedia[]>();
  for (const m of items) byBucket.set(m.bucket, [...(byBucket.get(m.bucket) ?? []), m]);
  await Promise.all(
    [...byBucket.entries()].map(async ([bucket, list]) => {
      const store = supabase.storage.from(bucket);
      const tiles = list.map(tilePathOf);
      if (bucket === PUBLIC_MEDIA_BUCKET) {
        list.forEach((m, i) => {
          const k = pastMediaKey(m);
          full[k] = store.getPublicUrl(m.path).data.publicUrl;
          if (tiles[i]) thumb[k] = store.getPublicUrl(tiles[i]!).data.publicUrl;
        });
        return;
      }
      const paths = [...new Set([...list.map((m) => m.path), ...tiles.filter((t): t is string => !!t)])];
      const { data } = await store.createSignedUrls(paths, SIGNED_SECONDS);
      const signed = new Map<string, string>();
      for (const s of data ?? []) if (s.path && s.signedUrl) signed.set(s.path, s.signedUrl);
      list.forEach((m, i) => {
        const k = pastMediaKey(m);
        const f = signed.get(m.path);
        if (f) full[k] = f;
        const t = tiles[i] ? signed.get(tiles[i]!) : undefined;
        if (t) thumb[k] = t;
      });
    }),
  );
  return { thumb, full };
}
