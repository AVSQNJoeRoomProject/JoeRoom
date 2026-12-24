import React, { useEffect, useState } from 'react';
import '@/App.css';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import axios from 'axios';
import { Toaster } from 'sonner';
import { SessionProvider } from './contexts/SessionContext';
import PageContainer from './components/layout/PageContainer';
import AppHeader from './components/layout/AppHeader';
import StatusBadge from './components/ui/StatusBadge';
import { CircleAlert, LoaderCircle, RefreshCw } from 'lucide-react';

// Pages
import SetupWizard from './pages/SetupWizard';
import EmployeeSelect from './pages/EmployeeSelect';
import OrderingScreen from './pages/OrderingScreen';
import OrderConfirmation from './pages/OrderConfirmation';
import CommitteeLogin from './pages/CommitteeLogin';
import CommitteeDashboard from './pages/CommitteeDashboard';
import MenuManager from './pages/MenuManager';
import EmployeeManagement from './pages/EmployeeManagement';
import Inventory from './pages/Inventory';
import BillingExport from './pages/BillingExport';
import ExportHistory from './pages/ExportHistory';
import SalesReports from './pages/SalesReports';
import InventoryReports from './pages/InventoryReports';
import Settings from './pages/Settings';
import OrderManagement from './pages/OrderManagement';
import RestockWizard from './pages/RestockWizard';
import Storage from './pages/Storage';
import PieDay from './pages/PieDay';
import PieDayAdmin from './pages/PieDayAdmin';
import Merch from './pages/Merch';
import EscapeNavigation from './components/EscapeNavigation';
import { resolveSeasonalTheme } from './styles/theme';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

function App() {
  const [setupCompleted, setSetupCompleted] = useState(null);
  const [loading, setLoading] = useState(true);
  const [setupStatusUnavailable, setSetupStatusUnavailable] = useState(false);

  useEffect(() => {
    checkSetupStatus();
  }, []);

  useEffect(() => {
    if (setupCompleted !== true) return undefined;

    let themeMode = 'standard';
    let midnightTimer = null;

    const applyTheme = (mode) => {
      themeMode = mode || 'standard';
      document.documentElement.dataset.theme = resolveSeasonalTheme(themeMode);
    };

    const scheduleAutomaticRefresh = () => {
      if (midnightTimer !== null) {
        window.clearTimeout(midnightTimer);
        midnightTimer = null;
      }
      if (themeMode !== 'auto') return;

      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      const delay = Math.max(nextMidnight.getTime() - now.getTime(), 1000);
      midnightTimer = window.setTimeout(() => {
        applyTheme(themeMode);
        scheduleAutomaticRefresh();
      }, delay);
    };

    let storedMode = 'standard';
    try {
      storedMode = window.localStorage.getItem('joeroom-theme-mode') || 'standard';
    } catch {
      storedMode = 'standard';
    }
    applyTheme(storedMode);
    scheduleAutomaticRefresh();

    const refreshAutomaticTheme = () => {
      if (themeMode !== 'auto') return;
      applyTheme(themeMode);
      scheduleAutomaticRefresh();
    };
    const handleThemeChange = (event) => {
      applyTheme(event.detail || 'standard');
      scheduleAutomaticRefresh();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshAutomaticTheme();
    };
    window.addEventListener('joeroom-theme-change', handleThemeChange);
    window.addEventListener('focus', refreshAutomaticTheme);
    window.addEventListener('pageshow', refreshAutomaticTheme);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('joeroom-theme-change', handleThemeChange);
      window.removeEventListener('focus', refreshAutomaticTheme);
      window.removeEventListener('pageshow', refreshAutomaticTheme);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (midnightTimer !== null) window.clearTimeout(midnightTimer);
    };
  }, [setupCompleted]);

  const checkSetupStatus = async () => {
    setLoading(true);
    setSetupCompleted(null);
    setSetupStatusUnavailable(false);

    try {
      const response = await axios.get(`${API}/setup/status`);
      setSetupCompleted(response.data.setup_completed);
    } catch (error) {
      console.error('Failed to check setup status:', error);
      setSetupCompleted(null);
      setSetupStatusUnavailable(true);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <PageContainer
        as="main"
        className="bg-canvas"
        contentClassName="flex min-h-[100dvh] flex-col justify-center"
      >
        <AppHeader title="Opening workspace" showClock={false} />
        <section
          className="mx-auto flex w-full max-w-md items-center gap-4 rounded-panel border border-border bg-surface p-5 shadow-panel sm:p-6"
          aria-labelledby="app-loading-title"
        >
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-control bg-primary/10 text-primary">
            <LoaderCircle className="h-7 w-7 animate-spin" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <StatusBadge variant="primary">Local workspace</StatusBadge>
            <h2 id="app-loading-title" className="mt-3 text-app-h2 font-semibold text-ink">
              Opening JoeRoom
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground" role="status" aria-live="polite">
              Checking setup status. This will only take a moment.
            </p>
          </div>
        </section>
      </PageContainer>
    );
  }

  if (setupStatusUnavailable) {
    return (
      <PageContainer
        as="main"
        className="bg-canvas"
        contentClassName="flex min-h-[100dvh] flex-col justify-center"
      >
        <AppHeader title="Workspace unavailable" showClock={false} />
        <section
          className="mx-auto w-full max-w-md rounded-panel border border-overdue/20 bg-surface p-5 shadow-panel sm:p-6"
          aria-labelledby="app-unavailable-title"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-control bg-overdue/10 text-overdue">
            <CircleAlert className="h-7 w-7" aria-hidden="true" />
          </div>
          <StatusBadge variant="danger" className="mt-4">Status unavailable</StatusBadge>
          <h2 id="app-unavailable-title" className="mt-3 text-app-h2 font-semibold text-ink">
            JoeRoom cannot confirm setup status
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground" role="alert" aria-live="assertive">
            The local JoeRoom service is unavailable right now. Your setup has not been marked incomplete.
          </p>
          <button
            type="button"
            onClick={checkSetupStatus}
            className="mt-5 flex min-h-14 w-full items-center justify-center gap-2 rounded-control bg-primary px-5 text-base font-semibold text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <RefreshCw className="h-5 w-5" aria-hidden="true" />
            Try again
          </button>
        </section>
      </PageContainer>
    );
  }

  return (
    <div className="App">
      <SessionProvider>
        <HashRouter>
          <EscapeNavigation />
          <Routes>
            {setupCompleted === false ? (
              <>
                <Route
                  path="/setup"
                  element={
                    <SetupWizard
                      onSetupComplete={() => setSetupCompleted(true)}
                    />
                  }
                />
                <Route path="*" element={<Navigate to="/setup" replace />} />
              </>
            ) : (
              <>
                <Route path="/employee-select" element={<EmployeeSelect />} />
                <Route path="/ordering" element={<OrderingScreen />} />
                <Route path="/order-confirmation" element={<OrderConfirmation />} />
                <Route path="/committee-login" element={<CommitteeLogin />} />
                <Route path="/committee-dashboard" element={<CommitteeDashboard />} />
                <Route path="/menu-manager" element={<MenuManager />} />
                <Route path="/employee-management" element={<EmployeeManagement />} />
                <Route path="/inventory" element={<Inventory />} />
                <Route path="/restock" element={<RestockWizard />} />
                <Route path="/storage" element={<Storage />} />
                <Route path="/pie-day" element={<PieDay />} />
                <Route path="/pie-day-admin" element={<PieDayAdmin />} />
                <Route path="/pie-day-review" element={<PieDayAdmin />} />
                <Route path="/merch" element={<Merch />} />
                <Route path="/billing-export" element={<BillingExport />} />
                <Route path="/export-history" element={<ExportHistory />} />
                <Route path="/sales-reports" element={<SalesReports />} />
                <Route path="/inventory-reports" element={<InventoryReports />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/order-management" element={<OrderManagement />} />
                <Route path="/" element={<Navigate to="/employee-select" replace />} />
                <Route path="*" element={<Navigate to="/employee-select" replace />} />
              </>
            )}
          </Routes>
        </HashRouter>
        <Toaster position="top-center" richColors />
      </SessionProvider>
    </div>
  );
}

export default App;
