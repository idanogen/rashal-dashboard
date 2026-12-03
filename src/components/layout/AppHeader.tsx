import { useMemo } from 'react';
import { RefreshCw, LogOut, Settings, ChevronDown, DownloadCloud } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import { useQueryClient } from '@tanstack/react-query';
import { useState, useEffect, useRef } from 'react';
import { NavLink } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth-context';
import { useCurrentProfile } from '@/hooks/useProfile';
import { BrandMark } from '@/components/BrandMark';
import { screenAllow } from '@/lib/screen-access';
import { ROLE_LABELS } from '@/types/profile';
import { useFreshness, pullNow, formatAgo, isWorkHoursIL } from '@/lib/sync-freshness';
import { useOfficeTasks } from '@/hooks/useOfficeTasks';
import { useStaffMessages } from '@/hooks/useStaffChat';
import { myOpenCounts } from '@/lib/office-tasks';
import { openCountForDesks } from '@/lib/call-followups';
import { useCallFollowups, useMyDesks } from '@/hooks/useCallFollowups';
import { localDateStr as toLocalDateStr } from '@/lib/visit-history';

/**
 * הקישורים בתפריט.
 *
 * 🔴 **הרשימה מסוננת לפי אותה מפה שהנתב עצמו קורא ממנה** (`screen-access`).
 * קישור שמוביל למסך חסום הוא בדיוק אותה תקלה שחוזרת כאן: מסך שמבטיח
 * פעולה שלא תקרה. עד 23/08/2026 "דשבורד הנהלה" הופיע לכולם, וכשהוא
 * הוגבל למנהל מערכת הוא היה מוביל את השאר למסך "אין הרשאת גישה".
 */
const PRIMARY_LINKS = [
  // ⭐ הבוקר שלי (25/11/2026): ראשון מימין, רק למי שזה מסך הבית שלו (אילונה) ולמנהל מערכת.
  { to: '/my-day', label: '☀️ הבוקר שלי' },
  { to: '/dispatch', label: 'מסך סדרן' },
  { to: '/orders', label: 'דשבורד' },
  { to: '/inbox', label: '💬 שיחות' },
  // ⭐ נקודת הכניסה כשלקוח מתקשר, ולכן היא בשורה הראשית ולא בתפריט הניהול.
  { to: '/customer', label: '🪪 כרטיס לקוח' },
  // ⭐ משימות למשרד (08/10/2026). המונה האדום ליד הקישור: כמה פתוחות עליי.
  { to: '/tasks', label: '✅ משימות' },
  // ⭐ צ'אט צוות (09/10/2026). המונה הכחול: הודעות שלא קראתי.
  { to: '/chat', label: '💬 צוות' },
  // ⭐ רכש לקריאות (15/11/2026): רק למי שרשום על שולחן רכש ולמנהל מערכת.
  // המונה: בקשות שעוד לא הוזמנו.
  { to: '/parts', label: '🛒 רכש' },
];

const ADMIN_LINKS = [
  { to: '/overview', label: 'דשבורד הנהלה' },
  // ⭐ בתפריט הניהול ולא בשורה הראשית: זה מסך שקוראים בו פעם ביום, לא
  // מסך שעובדים בו. 🔴 והוא פתוח למנהל צוות ולסדרן, בניגוד לדשבורד
  // ההנהלה שלצידו, כי שביעות רצון אינה כסף. הסינון עצמו נעשה בהמשך
  // הקובץ מול `screenAllow`, ולכן מי שאינו מורשה פשוט לא יראה אותו.
  { to: '/surveys', label: '⭐ סקרי שביעות רצון' },
  { to: '/morning', label: '☀️ דוח בוקר' },
  { to: '/performance', label: '📊 ביצועי הצוות' },
  { to: '/work-report', label: '🧾 דוח עבודה לפי עובד' },
  { to: '/collections', label: '💰 גיול חובות' },
  { to: '/pickups-report', label: '📦 דוח איסופים לקופה' },
  { to: '/inspections', label: 'בדיקות מנופים' },
  { to: '/whatsapp', label: 'וואטסאפ' },
  { to: '/admin/wa-templates', label: '💬 תבניות וואטסאפ' },
  { to: '/admin/wa-automations', label: '🤖 אוטומציות וואטסאפ' },
  { to: '/admin/users', label: '👥 משתמשים' },
  { to: '/admin/team', label: '🚚 צוות השטח' },
  { to: '/admin/permissions', label: '🛡️ הרשאות' },
  { to: '/admin/app-logs', label: '🩺 מי נתקע היום' },
];

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'rounded-md px-3 py-1.5 text-sm font-medium transition-colors',
    isActive
      ? 'bg-primary/10 text-primary'
      : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
  );

/** האות הראשונה לעיגול. מדלגת על תווים שאינם אות, כדי ש-"ר.שעל" לא ייתן נקודה. */
function userInitial(name?: string): string {
  const m = (name ?? '').match(/[\p{L}\p{N}]/u);
  return m ? m[0].toUpperCase() : '?';
}

export function AppHeader() {
  const queryClient = useQueryClient();
  const { signOut } = useAuth();
  const { data: profile } = useCurrentProfile();
  const role = profile?.role;
  const canSee = (to: string) => !!role && screenAllow(to).includes(role);
  // מונה המשימות שלי (08/10/2026): רק לצוות המשרד, בלי שאילתה לנהג.
  const { user } = useAuth();
  const tasksQuery = useOfficeTasks(!!role && screenAllow('/tasks').includes(role));
  // צ'אט צוות: הערוץ החי נפתח כאן פעם אחת לכל האפליקציה, והתראת הדפדפן יוצאת ממנו.
  const staffChat = useStaffMessages(!!role && screenAllow('/chat').includes(role));
  const myDesks = useMyDesks(canSee('/parts'));
  const showParts = myDesks.length > 0 || role === 'admin';
  const showMyDay = profile?.homeScreen === '/my-day' || role === 'admin';
  const followups = useCallFollowups(showParts);
  const partsOpen = useMemo(
    () => openCountForDesks(followups.data ?? [], myDesks.length > 0 ? myDesks : ['warehouse', 'workshop']),
    [followups.data, myDesks],
  );
  const myTasks = useMemo(
    () => myOpenCounts(tasksQuery.data ?? [], user?.id ?? '', toLocalDateStr(new Date())),
    [tasksQuery.data, user?.id],
  );
  // 🔴 07/09/2026: עד כה נמדד הזמן מאז הטעינה האחרונה מהמסד, וזה נקרא
  // "עודכן". זה לא ענה על השאלה שהמשרד שואל: "מתי בפעם האחרונה משכתם
  // מפריוריטי". מהיום השעון הוא ריצת הסנכרון האחרונה שהצליחה, מהשרת.
  const fresh = useFreshness();
  // השעון מתקדם כל 15 שניות ב-state, כי קריאה לשעון בתוך הרינדור אינה טהורה.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(interval);
  }, []);
  const pullAgoMs = fresh.pullAt ? Math.max(0, now - new Date(fresh.pullAt).getTime()) : null;
  const timeAgo = pullAgoMs === null ? 'טוען' : formatAgo(pullAgoMs);
  // מעל 30 דקות בשעות העבודה, או ערוץ שנפל ולא חזר: מכתימים.
  const isStale =
    (pullAgoMs !== null && pullAgoMs > 30 * 60_000 && isWorkHoursIL()) || fresh.channel === 'down';
  const [pullNote, setPullNote] = useState<string | null>(null);

  // הגובה האמיתי של הכותרת נמסר כמשתנה CSS, כדי שאלמנטים דביקים אחרים
  // (שורת המתגים במסך הסדרן) ייצמדו בדיוק מתחתיה. הגובה משתנה בין מובייל
  // לדסקטופ, ומספר קשיח היה משאיר סדק שתוכן נגלל מאחוריו.
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const publish = () =>
      document.documentElement.style.setProperty(
        '--app-header-h',
        `${el.offsetHeight}px`
      );
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /**
   * "משוך עכשיו": משיכה מיידית מפריוריטי (פעם בדקה לכל היותר, השרת שומר),
   * ואז רענון של מה שהשתנה. הלחיצה השנייה בתוך דקה מקבלת "כבר נמשך".
   */
  async function handlePullNow() {
    setPullNote(null);
    const r = await pullNow(queryClient);
    if (r.ok) setPullNote(r.skipped === 'recent' ? 'נמשך לפני פחות מדקה' : 'נמשך');
    else setPullNote(r.skipped === 'busy' ? null : 'המשיכה נכשלה');
    setTimeout(() => setPullNote(null), 4_000);
  }

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-50 border-b bg-card/80 backdrop-blur-sm"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-3">
            <BrandMark className="h-9 w-9" />
            <div className="hidden sm:block">
              <h1 className="text-lg font-bold leading-tight">דשבורד הזמנות</h1>
              <p className="text-xs text-muted-foreground">ר.שעל ציוד רפואי</p>
            </div>
          </div>

          {/* Navigation
              שורה ראשונה: מה שעושים כל יום. מה שמגדירים פעם בכמה שבועות
              (דשבורד הנהלה, בדיקות מנופים, וואטסאפ, משתמשים) עבר לתפריט "ניהול",
              אחרי שבדיקה הראתה שהתפריט משרת בפועל סדרן אחד. */}
          <nav className="flex items-center gap-1">
            {PRIMARY_LINKS.filter((l) => canSee(l.to) && (l.to !== '/parts' || showParts) && (l.to !== '/my-day' || showMyDay)).map((link) => (
              <NavLink key={link.to} to={link.to} className={navLinkClass}>
                {link.to === '/chat' && staffChat.unread > 0 && (
                  <span
                    className="me-1 inline-flex min-w-[1.25rem] justify-center rounded-full bg-blue-600 px-1 text-[10.5px] font-bold text-white"
                    title="הודעות שלא קראתי"
                  >
                    {staffChat.unread}
                  </span>
                )}
                {link.to === '/parts' && partsOpen > 0 && (
                  <span
                    className="me-1 inline-flex min-w-[1.25rem] justify-center rounded-full bg-violet-600 px-1 text-[10.5px] font-bold text-white"
                    title="בקשות שעוד לא הוזמנו"
                  >
                    {partsOpen}
                  </span>
                )}
                {link.to === '/tasks' && myTasks.open > 0 && (
                  <span
                    className={cn(
                      'me-1 inline-flex min-w-[1.25rem] justify-center rounded-full px-1 text-[10.5px] font-bold text-white',
                      myTasks.overdue > 0 ? 'bg-red-600' : 'bg-slate-500',
                    )}
                    title={myTasks.overdue > 0 ? `${myTasks.overdue} באיחור` : 'משימות פתוחות עליי'}
                  >
                    {myTasks.open}
                  </span>
                )}
                {link.label}
              </NavLink>
            ))}

            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  'flex items-center gap-1 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors',
                  'hover:bg-muted/50 hover:text-foreground data-[state=open]:bg-muted/50',
                )}
              >
                <Settings className="h-4 w-4" />
                ניהול
                <ChevronDown className="h-3.5 w-3.5 opacity-60" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel className="text-xs text-muted-foreground">
                  ניהול והגדרות
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {ADMIN_LINKS.filter((l) => canSee(l.to)).map((link) => (
                  <DropdownMenuItem key={link.to} asChild>
                    <NavLink to={link.to} className="cursor-pointer">
                      {link.label}
                    </NavLink>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {/* מי מחובר. 🔴 עד 23/08/2026 לא הופיע כאן שום שם, ולכן במחשב
              משותף אי אפשר היה לדעת בשם מי נרשמת הפעולה. */}
          {profile && (
            <div className="hidden items-center gap-2 md:flex">
              <div
                className="flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-primary"
                aria-hidden
              >
                {userInitial(profile.fullName ?? profile.username)}
              </div>
              <div className="leading-tight">
                <p className="text-xs font-semibold">
                  {profile.fullName || profile.username || 'משתמש'}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {ROLE_LABELS[profile.role] ?? profile.role}
                </p>
              </div>
            </div>
          )}
          <span
            className={cn(
              'hidden items-center gap-1.5 text-xs sm:flex',
              isStale ? 'font-medium text-amber-600' : 'text-muted-foreground'
            )}
            title={
              fresh.channel === 'down'
                ? 'הערוץ החי נפל ומנסה להתחבר מחדש. בינתיים המסך בודק שינויים פעם בדקה.'
                : 'מתי המשיכה האחרונה מפריוריטי הצליחה. המסך בודק שינויים פעם בדקה ובכל חזרה לחלון, '
                  + 'ושינויים מגיעים גם בזמן אמת.'
            }
            data-testid="sync-freshness"
          >
            <span
              aria-hidden
              className={cn('inline-block h-2 w-2 rounded-full', isStale ? 'bg-amber-500' : 'bg-emerald-500')}
            />
            {pullNote ?? <>סונכרן מפריוריטי {timeAgo}</>}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={handlePullNow}
            disabled={fresh.pulling}
            title="משיכה מיידית מפריוריטי, למקרה של 'רגע רשמתי שם'. פעם בדקה לכל היותר."
          >
            {fresh.pulling
              ? <RefreshCw className="h-4 w-4 animate-spin" />
              : <DownloadCloud className="h-4 w-4" />}
            <span className="hidden sm:inline">משוך עכשיו</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => signOut()}
            title={profile ? `התנתקות מהחשבון של ${profile.fullName || profile.username}` : 'התנתק'}
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </header>
  );
}
