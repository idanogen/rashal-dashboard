/** כפתור סינון קטן במסך הבדיקות (הוצא מ-InspectionsPage, 01/12/2026). */
export function FilterPill({
  children,
  active,
  onClick,
  tone,
}: {
  children: React.ReactNode;
  active: boolean;
  onClick: () => void;
  tone?: 'red' | 'amber';
}) {
  const base = 'rounded px-2 py-1 font-medium transition-colors';
  if (active) {
    if (tone === 'red') return <button onClick={onClick} className={`${base} bg-red-100 text-red-800`}>{children}</button>;
    if (tone === 'amber') return <button onClick={onClick} className={`${base} bg-amber-100 text-amber-800`}>{children}</button>;
    return <button onClick={onClick} className={`${base} bg-primary text-primary-foreground`}>{children}</button>;
  }
  return (
    <button onClick={onClick} className={`${base} bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground`}>
      {children}
    </button>
  );
}
