/** תג "בדיקה יזומה" על קריאה שנפתחה ממסך המנופים (עמי 29/11/2026). */
export function ProactiveTag() {
  return (
    <p className="mt-1">
      <span
        className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-800"
        title="נפתחה ממסך המנופים: ביקורת תקופתית (קוד 123), לא תקלה. אין צורך בתמונה מהלקוח."
      >
        🔎 בדיקה יזומה · מנוף
      </span>
    </p>
  );
}
