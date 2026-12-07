import type { ReactNode } from 'react'
import { useFreshStart } from '@/hooks/useFreshStart'

/**
 * עוטף את מסכי המשרד: מסך נקי בבוקר ואחרי 5 שעות בלי מגע.
 * חייב לעטוף את המסכים ולא לשבת לצידם, כדי שהאיפוס בטעינה ירוץ לפני
 * שהם קוראים את הסינונים מהאחסון.
 */
export function FreshStart({ children }: { children: ReactNode }) {
  useFreshStart()
  return <>{children}</>
}
