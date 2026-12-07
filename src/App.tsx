import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import { trackScreen } from './lib/telemetry';
import { Toaster } from 'sonner';
import { AppShell } from '@/components/layout/AppShell';
import { CraneCallAlertGate } from '@/components/crane/CraneCallAlertGate';
import { DriverShell } from '@/components/layout/DriverShell';
import { DashboardPage } from '@/pages/DashboardPage';
import { ManagementDashboard } from '@/pages/ManagementDashboard';
import { SurveysPage } from '@/pages/SurveysPage';
import { CollectionsPage } from '@/pages/CollectionsPage';
import { DispatchPage } from '@/pages/DispatchPage';
import { MyDayPage } from '@/pages/MyDayPage';
import { InspectionsPage } from '@/pages/InspectionsPage';
import { FormsDemoPage } from '@/pages/FormsDemoPage';
import { SignStopPage } from '@/pages/SignStopPage';
import { RouteNavigationPage } from '@/pages/RouteNavigationPage';
import { WhatsAppPage } from '@/pages/WhatsAppPage';
import { InboxPage } from '@/pages/InboxPage';
import { CustomerPage } from '@/pages/CustomerPage';
import { TasksPage } from '@/pages/TasksPage';
import { PartsPage } from '@/pages/PartsPage';
import { CallsArchivePage } from '@/pages/CallsArchivePage';
import { StaffChatPage } from '@/pages/StaffChatPage';
import { AdminUsersPage } from '@/pages/AdminUsersPage';
import { WaAutomationsPage } from '@/pages/WaAutomationsPage';
import { TeamPage } from '@/pages/TeamPage';
import { TeamPerformancePage } from '@/pages/TeamPerformancePage';
import { MorningReportPage } from '@/pages/MorningReportPage';
import { PickupsReportPage } from '@/pages/PickupsReportPage';
import { WorkReportPage } from '@/pages/WorkReportPage';
import { WhatsAppTemplatesPage } from '@/pages/WhatsAppTemplatesPage';
import { DriverDashboardPage } from '@/pages/DriverDashboardPage';
import { LoginPage } from '@/pages/LoginPage';
import { SurveyPage } from '@/pages/SurveyPage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage';
import { AuthProvider } from '@/lib/auth-context';
import { screenAllow } from '@/lib/screen-access';
import { PermissionsPage } from '@/pages/PermissionsPage';
import { AppLogsPage } from '@/pages/AppLogsPage';
import { GlobalChatProvider } from '@/context/GlobalChatContext';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { FreshStart } from '@/components/FreshStart';
import { ProtectedAdminRoute } from '@/components/ProtectedAdminRoute';
import { RoleBasedRoute, RedirectDriversHome, HomeByRole } from '@/components/RoleBasedRoute';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      // Freshness comes from the realtime channel (useRealtimeSync), which
      // invalidates the affected key the moment a row changes. Refetching whole
      // tables again on every window focus only duplicated that work — with
      // ~6k orders and ~5.5k service calls it meant multi-MB refetches each
      // time the user switched tabs.
      refetchOnWindowFocus: false,
      staleTime: 60 * 1000,
    },
  },
});

// 🔴 מי מגיע לאיזה מסך יושב ב-`lib/screen-access.ts`, מקור יחיד שגם
// הנתב וגם מסך ההרשאות קוראים ממנו.

/** מעבר מסך ללוגים (01/11/2026). */
function ScreenTracker() {
  const { pathname } = useLocation();
  useEffect(() => {
    trackScreen(pathname);
  }, [pathname]);
  return null;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ScreenTracker />
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />

            {/* סקר שביעות רצון — המסך היחיד שנפתח בלי משתמש. הלקוח מגיע אליו
                מקישור בוואטסאפ, והטוקן שבכתובת הוא כל הזיהוי. חייב לשבת מעל
                ה-catch-all, אחרת ProtectedRoute יזרוק אותו למסך התחברות. */}
            <Route path="/s/:token" element={<SurveyPage />} />

            {/* בחירת סיסמה חדשה מקישור שנשלח בוואטסאפ. מאותו טעם כמו הסקר
                הוא נפתח בלי משתמש מחובר, וחייב לשבת מעל ה-catch-all: מי
                שנעול בחוץ לא יכול לעבור דרך מסך ההתחברות. */}
            <Route path="/reset/:token" element={<ResetPasswordPage />} />
            <Route path="/forgot" element={<ForgotPasswordPage />} />
            {/* 16/10/2026: חתימה על טופס קופה. מחוץ ל-ProtectedRoute כי מהאפליקציה
                ההתחברות מגיעה באסימון בכתובת (`#t=`) ולא בסשן של הדפדפן. ההרשאה
                נבדקת במסד (`stop_form_access`). */}
            <Route path="/sign/:stopId" element={<SignStopPage />} />

            {/* Driver view — minimal layout, mobile-first */}
            <Route
              path="/driver"
              element={
                <ProtectedRoute>
                  <RoleBasedRoute allow={['driver']}>
                    <DriverShell>
                      <DriverDashboardPage />
                    </DriverShell>
                  </RoleBasedRoute>
                </ProtectedRoute>
              }
            />

            {/* Staff (admin / dispatcher / viewer) — full dashboard */}
            <Route
              path="/*"
              element={
                <ProtectedRoute>
                  <RedirectDriversHome>
                    <FreshStart>
                    <GlobalChatProvider>
                    <CraneCallAlertGate />
                    <AppShell>
                      <Routes>
                        {/* שורש: סדרן ממשיך למסך הסדרן, שאר הצוות רואה את הדשבורד */}
                        <Route path="/" element={<RoleBasedRoute allow={screenAllow('/')}><HomeByRole><DashboardPage /></HomeByRole></RoleBasedRoute>} />
                        {/* אותו דשבורד בכתובת קבועה, כדי שגם לסדרן תהיה דרך אליו */}
                        <Route path="/orders" element={<RoleBasedRoute allow={screenAllow('/orders')}><DashboardPage /></RoleBasedRoute>} />
                        <Route path="/overview" element={<RoleBasedRoute allow={screenAllow('/overview')}><ManagementDashboard /></RoleBasedRoute>} />
                        <Route path="/surveys" element={<RoleBasedRoute allow={screenAllow('/surveys')}><SurveysPage /></RoleBasedRoute>} />
                        <Route path="/performance" element={<RoleBasedRoute allow={screenAllow('/performance')}><TeamPerformancePage /></RoleBasedRoute>} />
                        {/* דוח בוקר למנהלים (09/09/2026). הקישור מהוואטסאפ של שבע בבוקר
                            נוחת על /morning/<תאריך>. */}
                        <Route path="/morning" element={<RoleBasedRoute allow={screenAllow('/morning')}><MorningReportPage /></RoleBasedRoute>} />
                        <Route path="/work-report" element={<RoleBasedRoute allow={screenAllow('/work-report')}><WorkReportPage /></RoleBasedRoute>} />
                        <Route path="/pickups-report" element={<RoleBasedRoute allow={screenAllow('/pickups-report')}><PickupsReportPage /></RoleBasedRoute>} />
                        <Route path="/morning/:date" element={<RoleBasedRoute allow={screenAllow('/morning')}><MorningReportPage /></RoleBasedRoute>} />
                        <Route path="/collections" element={<RoleBasedRoute allow={screenAllow('/collections')}><CollectionsPage /></RoleBasedRoute>} />
                        <Route path="/my-day" element={<RoleBasedRoute allow={screenAllow('/my-day')}><MyDayPage /></RoleBasedRoute>} />
                        <Route path="/dispatch" element={<RoleBasedRoute allow={screenAllow('/dispatch')}><DispatchPage /></RoleBasedRoute>} />
                        {/* הראוטים הישנים מפנים למסך הסדרן המאוחד עם הטאב המתאים */}
                        <Route path="/routes" element={<Navigate to="/dispatch?tab=deliveries" replace />} />
                        <Route path="/service-calls" element={<Navigate to="/dispatch?tab=service" replace />} />
                        <Route path="/pickups" element={<Navigate to="/dispatch?tab=pickups" replace />} />
                        <Route path="/inspections" element={<RoleBasedRoute allow={screenAllow('/inspections')}><InspectionsPage /></RoleBasedRoute>} />
                        <Route path="/forms-demo" element={<RoleBasedRoute allow={screenAllow('/forms-demo')}><FormsDemoPage /></RoleBasedRoute>} />
                        <Route path="/whatsapp" element={<RoleBasedRoute allow={screenAllow('/whatsapp')}><WhatsAppPage /></RoleBasedRoute>} />
                        <Route path="/inbox" element={<RoleBasedRoute allow={screenAllow('/inbox')}><InboxPage /></RoleBasedRoute>} />
                        <Route path="/customer" element={<RoleBasedRoute allow={screenAllow('/customer')}><CustomerPage /></RoleBasedRoute>} />
                        <Route path="/tasks" element={<RoleBasedRoute allow={screenAllow('/tasks')}><TasksPage /></RoleBasedRoute>} />
                        <Route path="/parts" element={<RoleBasedRoute allow={screenAllow('/parts')}><PartsPage /></RoleBasedRoute>} />
                        <Route path="/calls-archive" element={<RoleBasedRoute allow={screenAllow('/calls-archive')}><CallsArchivePage /></RoleBasedRoute>} />
                        <Route path="/chat" element={<RoleBasedRoute allow={screenAllow('/chat')}><StaffChatPage /></RoleBasedRoute>} />
                        <Route
                          path="/admin/wa-templates"
                          element={
                            <ProtectedAdminRoute allow={screenAllow('/admin/wa-templates')}>
                              <WhatsAppTemplatesPage />
                            </ProtectedAdminRoute>
                          }
                        />
                        <Route
                          path="/admin/wa-automations"
                          element={
                            <ProtectedAdminRoute allow={screenAllow('/admin/wa-automations')}>
                              <WaAutomationsPage />
                            </ProtectedAdminRoute>
                          }
                        />
                        <Route
                          path="/admin/users"
                          element={
                            <ProtectedAdminRoute allow={screenAllow('/admin/users')}>
                              <AdminUsersPage />
                            </ProtectedAdminRoute>
                          }
                        />
                        <Route
                          path="/admin/permissions"
                          element={
                            <ProtectedAdminRoute allow={screenAllow('/admin/permissions')}>
                              <PermissionsPage />
                            </ProtectedAdminRoute>
                          }
                        />
                        <Route
                          path="/admin/team"
                          element={
                            <ProtectedAdminRoute allow={screenAllow('/admin/team')}>
                              <TeamPage />
                            </ProtectedAdminRoute>
                          }
                        />
                        {['/admin/app-logs', '/admin/app-logs/:date'].map((p) => (
                          <Route
                            key={p}
                            path={p}
                            element={
                              <ProtectedAdminRoute allow={screenAllow('/admin/app-logs')}>
                                <AppLogsPage />
                              </ProtectedAdminRoute>
                            }
                          />
                        ))}
                        <Route
                          path="/route-navigation"
                          element={<RoleBasedRoute allow={screenAllow('/route-navigation')}><RouteNavigationPage /></RoleBasedRoute>}
                        />
                      </Routes>
                    </AppShell>
                    </GlobalChatProvider>
                    </FreshStart>
                  </RedirectDriversHome>
                </ProtectedRoute>
              }
            />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
      <Toaster
        position="bottom-left"
        dir="rtl"
        richColors
        closeButton
        expand
        toastOptions={{
          style: {
            fontFamily: 'Assistant, system-ui, sans-serif',
          },
          classNames: {
            toast:
              'rounded-2xl border shadow-2xl px-5 py-4 gap-3 items-center',
            title: 'text-[15px] font-bold leading-tight',
            description: 'text-sm opacity-90',
            icon: 'scale-125',
            actionButton: 'rounded-lg font-semibold',
            cancelButton: 'rounded-lg',
            closeButton: 'rounded-full',
          },
        }}
      />
    </QueryClientProvider>
  );
}

export default App;
