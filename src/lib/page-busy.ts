/**
 * האם יש על המסך עבודה שרענון ימחק: חלון פתוח (Radix מסמן role=dialog)
 * או טקסט בתיבת כתיבה. משותף לרענון לגרסה חדשה ולמסך הנקי בבוקר.
 */
export function pageBusy(): { openDialog: boolean; draftText: boolean } {
  const openDialog = !!document.querySelector('[role="dialog"], [role="alertdialog"]')
  const draftText = Array.from(document.querySelectorAll<HTMLElement>('textarea, [contenteditable="true"]'))
    .some((el) => ((el as HTMLTextAreaElement).value ?? el.textContent ?? '').trim() !== '')
  return { openDialog, draftText }
}
