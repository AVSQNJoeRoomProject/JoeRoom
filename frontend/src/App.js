import React, { useEffect, useState } from 'react';
import '@/App.css';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import axios from 'axios';
import { Toaster } from 'sonner';
import { SessionProvider } from './contexts/SessionContext';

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
import EscapeNavigation from './components/EscapeNavigation';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

function App() {
  const [setupCompleted, setSetupCompleted] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    checkSetupStatus();
  }, []);

  const checkSetupStatus = async () => {
  try {
    const response = await axios.get(`${API}/setup/status`);
    setSetupCompleted(response.data.setup_completed);
  } catch (error) {
    console.error('Failed to check setup status:', error);
    setSetupCompleted(false);
  } finally {
    setLoading(false);
  }
};

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-2xl text-slate-600 font-semibold" style={{fontFamily: 'Outfit'}}>
          Loading Joe Room Manager...
        </div>
      </div>
    );
  }

  return (
    <div className="App">
      <SessionProvider>
        <HashRouter>
          <EscapeNavigation />
          <Routes>
            {!setupCompleted ? (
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
