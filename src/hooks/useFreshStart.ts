import { useEffect, useState } from 'react'
import { ACTIVITY_KEY, keysToClear, parseStamp, staleReason, type StaleReason } from '@/lib/fresh-start'
import { pageBusy } from '@/lib/page-busy'
import { track } from '@/lib/telemetry'

/** כל כמה זמן בודקים לשונית פתוחה שאף אחד לא נוגע בה (מסך שנשאר דולק בלילה). */
const CHECK_MS = 60 * 1000
/** החותמת המשותפת נכתבת לכל היותר פעם בדקה. */
const STAMP_EVERY_MS = 60 * 1000
/** סימן ללשונית שהטעינה הזאת היא רענון של המסך הנקי (sessionStorage, ללשונית בלבד). */
const RELOADED_KEY = 'rashal:freshStartReload'

/** האם המסך עומד נקי מאז רענון של המסך הנקי, בלי מגע. נמחק במגע הראשון. */
function hasReloadMark(): boolean {
  try { return sessionStorage.getItem(RELOADED_KEY) === '1' } catch { return false }
}

function readStamp(): number | null {
  try { return parseStamp(localStorage.getItem(ACTIVITY_KEY)) } catch { return null }
}

function writeStamp(now: number): void {
  try { localStorage.setItem(ACTIVITY_KEY, String(now)) } catch { /* אחסון חסום: אין מה לאפס */ }
}

/** מוחק את מפתחות הסינון והקיפול. מחזיר כמה נמחקו. */
function clearFilterKeys(): number {
  try {
    const all: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k) all.push(k)
    }
    const doomed = keysToClear(all)
    for (const k of doomed) localStorage.removeItem(k)
    return doomed.length
  } catch {
    return 0
  }
}

/** בטעינה: לפני שהמסכים קוראים את הסינונים מהאחסון. */
function startClean(now: number): void {
  const reason = staleReason(readStamp(), now)
  if (reason) {
    const cleared = clearFilterKeys()
    if (cleared > 0) track('action', 'fresh_start', { reason, path: 'load', cleared })
  }
  writeStamp(now)
}

interface Pending {
  reason: StaleReason
  /** החותמת המשותפת הייתה ישנה ברגע הזיהוי: גם האחסון מאתמול */
  clearKeys: boolean
}

/**
 * מסך נקי בבוקר ואחרי 5 שעות בלי מגע (הכלל ב-`src/lib/fresh-start.ts`).
 *
 * ⭐ שני מסלולים:
 * 1. **טעינה**: לפי החותמת המשותפת (`rashal:lastActivity`). אם ישנה, מוחקים
 *    את המפתחות לפני שהמסכים נטענים. רץ ב-initializer, לפני הילדים.
 * 2. **לשונית פתוחה**: סינונים בזיכרון (חיפוש, אזורים) שורדים לילה בלשונית
 *    שלא נסגרה, ולכן כשהלשונית עצמה לא נגעו בה מספיק זמן מרעננים אותה. נבדק
 *    כל דקה, בחזרה ללשונית, ובמגע הראשון לפני שהוא נרשם כפעילות.
 *
 * 🔴 **בלי רשת לא מרעננים** (מחשב שהתעורר משינה): נשאר ממתין עד `online`.
 * 🔴 **לא מוחקים עבודה.** חלון פתוח או טקסט בתיבת כתיבה (`pageBusy`, אותו
 * כלל של הרענון לגרסה חדשה) דוחים את האיפוס עד שהם נסגרים. הדחייה נזכרת
 * בנפרד, כי המגע שסוגר את החלון כבר מעדכן את חותמת הפעילות.
 *
 * 🔴 החותמת של הלשונית בזיכרון ולא משותפת: עבודה בלשונית אחת לא הופכת
 * לשונית אחרת שעומדת מאתמול ל"טרייה". מפתחות האחסון נמחקים רק אם גם
 * החותמת המשותפת ישנה, אחרת היינו מוחקים סינון שמישהו בחר היום בלשונית אחרת.
 *
 * כתובות (`?tab=`, `?q=`) נשארות: הן ניווט, ולפעמים קישור שנשלח.
 */
export function useFreshStart(): void {
  useState(() => {
    startClean(Date.now())
    return null
  })
  useEffect(() => {
    let reloading = false
    // חותמת הלשונית: בזיכרון של ה-effect, לא משותפת
    const lastTouch = { current: Date.now() }
    const lastStampWrite = { current: Date.now() }
    const pending: { current: Pending | null } = { current: null }
    // 🔴 אחרי רענון של המסך הנקי אין מה לאפס עד שמישהו נוגע. בלי זה לשונית
    // שאף אחד לא נוגע בה הייתה מתרעננת כל 5 שעות ובכל 04:00, כל סוף השבוע.
    let armed = !hasReloadMark()

    /** true = מרעננים, והמגע הנוכחי לא יגיע ליעד שלו. */
    const check = (): boolean => {
      if (reloading) return true
      const now = Date.now()
      if (!pending.current) {
        if (!armed) return false
        const reason = staleReason(lastTouch.current, now)
        if (!reason) return false
        pending.current = { reason, clearKeys: staleReason(readStamp(), now) !== null }
      }
      const busy = pageBusy()
      if (busy.openDialog || busy.draftText) return false
      // מחשב שהתעורר עוד לפני שהרשת חזרה: רענון עכשיו = דף שגיאה של הדפדפן במקום הדשבורד.
      if (!navigator.onLine) return false
      reloading = true
      const cleared = pending.current.clearKeys ? clearFilterKeys() : 0
      writeStamp(now)
      try { sessionStorage.setItem(RELOADED_KEY, '1') } catch { /* בלי הסימן: לכל היותר רענון נוסף */ }
      track('action', 'fresh_start', { reason: pending.current.reason, path: 'open-tab', cleared })
      window.location.reload()
      return true
    }

    const onTouch = (e: Event) => {
      if (check()) {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      const now = Date.now()
      lastTouch.current = now
      if (!armed) {
        armed = true
        try { sessionStorage.removeItem(RELOADED_KEY) } catch { /* פרטי */ }
      }
      if (now - lastStampWrite.current >= STAMP_EVERY_MS) {
        lastStampWrite.current = now
        writeStamp(now)
      }
    }
    // הלחיצה שנעצרה ב-pointerdown עוד תיצור click: לא לתת לה לפעול בזמן הרענון.
    const onClick = (e: Event) => {
      if (!reloading) return
      e.preventDefault()
      e.stopImmediatePropagation()
    }
    const onWake = () => { check() }

    const touchEvents = ['pointerdown', 'keydown', 'touchstart'] as const
    for (const ev of touchEvents) window.addEventListener(ev, onTouch, { capture: true })
    window.addEventListener('wheel', onTouch, { capture: true, passive: true })
    window.addEventListener('click', onClick, { capture: true })
    document.addEventListener('visibilitychange', onWake)
    window.addEventListener('focus', onWake)
    window.addEventListener('pageshow', onWake)
    window.addEventListener('online', onWake)
    const timer = setInterval(onWake, CHECK_MS)

    return () => {
      for (const ev of touchEvents) window.removeEventListener(ev, onTouch, { capture: true })
      window.removeEventListener('wheel', onTouch, { capture: true })
      window.removeEventListener('click', onClick, { capture: true })
      document.removeEventListener('visibilitychange', onWake)
      window.removeEventListener('focus', onWake)
      window.removeEventListener('pageshow', onWake)
      window.removeEventListener('online', onWake)
      clearInterval(timer)
    }
  }, [])
}
