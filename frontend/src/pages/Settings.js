import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Lock, Save, Info, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const Settings = () => {
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [settings, setSettings] = useState(null);
  const [thresholds, setThresholds] = useState({
    warning_balance_threshold: 40,
    warning_days_threshold: 14,
    blacklist_balance_threshold: 100,
    blacklist_days_threshold: 28
  });
  const [loading, setLoading] = useState(false);
  const [savingThresholds, setSavingThresholds] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    try {
      const response = await axios.get(`${API}/settings`);
      setSettings(response.data);
      setThresholds({
        warning_balance_threshold: response.data.warning_balance_threshold ?? 40,
        warning_days_threshold: response.data.warning_days_threshold ?? 14,
        blacklist_balance_threshold: response.data.blacklist_balance_threshold ?? 100,
        blacklist_days_threshold: response.data.blacklist_days_threshold ?? 28
      });
    } catch (error) {
      console.error('Failed to load settings');
    }
  };

  const handlePinUpdate = async (e) => {
    e.preventDefault();
    if (newPin.length !== 4) {
      toast.error('PIN must be 4 digits');
      return;
    }
    if (newPin !== confirmPin) {
      toast.error('PINs do not match');
      return;
    }

    setLoading(true);
    try {
      await axios.put(`${API}/settings`, { committee_pin: newPin });
      toast.success('Committee PIN updated successfully');
      setNewPin('');
      setConfirmPin('');
    } catch (error) {
      toast.error('Failed to update PIN');
    } finally {
      setLoading(false);
    }
  };

  const handleThresholdsSave = async (e) => {
    e.preventDefault();
    setSavingThresholds(true);
    try {
      await axios.put(`${API}/settings`, {
        warning_balance_threshold: parseFloat(thresholds.warning_balance_threshold),
        warning_days_threshold: parseInt(thresholds.warning_days_threshold),
        blacklist_balance_threshold: parseFloat(thresholds.blacklist_balance_threshold),
        blacklist_days_threshold: parseInt(thresholds.blacklist_days_threshold)
      });
      toast.success('Thresholds updated successfully');
      loadSettings();
    } catch (error) {
      toast.error('Failed to update thresholds');
    } finally {
      setSavingThresholds(false);
    }
  };

  return (
    <div className="h-dvh overflow-y-auto bg-slate-50 p-4 sm:p-8">
      <div className="max-w-4xl mx-auto">
        <button
          onClick={() => navigate('/committee-dashboard')}
          className="mb-6 flex items-center gap-2 text-slate-600 hover:text-slate-900 text-lg font-semibold"
        >
          <ArrowLeft className="w-6 h-6" />
          Back to Dashboard
        </button>

        <h1 className="mb-6 text-3xl font-bold text-slate-900 sm:mb-8 sm:text-5xl" style={{fontFamily: 'Outfit'}}>Settings</h1>

        {/* Version Info */}
        <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-8">
          <div className="flex items-center gap-3 mb-4">
            <Info className="w-8 h-8 text-blue-600" />
            <h2 className="text-3xl font-bold text-slate-900" style={{fontFamily: 'Outfit'}}>Application Info</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-6">
            <div>
              <div className="text-sm font-bold uppercase tracking-wide text-slate-500 mb-1">Version</div>
              <div className="text-2xl font-bold text-slate-900" data-testid="app-version">
                {settings?.app_version || '1.0.0'}
              </div>
            </div>
            <div>
              <div className="text-sm font-bold uppercase tracking-wide text-slate-500 mb-1">Last Export</div>
              <div className="text-lg font-semibold text-slate-700">
                {settings?.last_billing_export_date
                  ? new Date(settings.last_billing_export_date).toLocaleDateString()
                  : 'Never'}
              </div>
            </div>
          </div>
          <div className="mt-6 bg-blue-50 border border-blue-200 rounded-xl p-4 text-sm text-blue-800">
            <strong>How to update:</strong> Contact your system administrator to deploy the latest version.
            All committee members will automatically receive updates the next time they access the app.
          </div>
        </div>

        {/* Thresholds */}
        <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-8">
          <div className="flex items-center gap-3 mb-6">
            <AlertTriangle className="w-8 h-8 text-amber-600" />
            <h2 className="text-3xl font-bold text-slate-900" style={{fontFamily: 'Outfit'}}>
              Warning & Blacklist Rules
            </h2>
          </div>

          <form onSubmit={handleThresholdsSave} className="space-y-6">
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
              <h3 className="font-bold text-amber-900 mb-2">Warning Threshold</h3>
              <p className="text-sm text-amber-800 mb-4">
                Users will see a warning at login when their balance exceeds this amount for longer than the set days.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-2">Balance ($)</label>
                  <input
                    data-testid="warning-balance-input"
                    type="number"
                    step="0.01"
                    value={thresholds.warning_balance_threshold}
                    onChange={(e) => setThresholds({...thresholds, warning_balance_threshold: e.target.value})}
                    className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-2">Days</label>
                  <input
                    data-testid="warning-days-input"
                    type="number"
                    value={thresholds.warning_days_threshold}
                    onChange={(e) => setThresholds({...thresholds, warning_days_threshold: e.target.value})}
                    className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            </div>

            <div className="bg-red-50 border border-red-200 rounded-xl p-4">
              <h3 className="font-bold text-red-900 mb-2">Auto-Blacklist Threshold</h3>
              <p className="text-sm text-red-800 mb-4">
                Users will be automatically blacklisted when their balance exceeds this amount for longer than the set days.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-2">Balance ($)</label>
                  <input
                    data-testid="blacklist-balance-input"
                    type="number"
                    step="0.01"
                    value={thresholds.blacklist_balance_threshold}
                    onChange={(e) => setThresholds({...thresholds, blacklist_balance_threshold: e.target.value})}
                    className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-2">Days</label>
                  <input
                    data-testid="blacklist-days-input"
                    type="number"
                    value={thresholds.blacklist_days_threshold}
                    onChange={(e) => setThresholds({...thresholds, blacklist_days_threshold: e.target.value})}
                    className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            </div>

            <button
              data-testid="save-thresholds-btn"
              type="submit"
              disabled={savingThresholds}
              className="w-full h-16 bg-emerald-600 hover:bg-emerald-700 text-white text-xl font-bold rounded-xl shadow-lg active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-3"
            >
              <Save className="w-6 h-6" />
              {savingThresholds ? 'Saving...' : 'Save Thresholds'}
            </button>
          </form>
        </div>

        {/* PIN Update */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-8">
          <div className="flex items-center gap-3 mb-6">
            <Lock className="w-8 h-8 text-slate-700" />
            <h2 className="text-3xl font-bold text-slate-900" style={{fontFamily: 'Outfit'}}>Update Committee PIN</h2>
          </div>

          <form onSubmit={handlePinUpdate} className="space-y-6">
            <div>
              <label className="block text-lg font-semibold text-slate-700 mb-3">New PIN (4 digits)</label>
              <input
                data-testid="new-pin-input"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={newPin}
                onChange={(e) => /^\d{0,4}$/.test(e.target.value) && setNewPin(e.target.value)}
                className="w-full h-16 text-2xl text-center font-bold border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500 tracking-widest"
                placeholder="••••"
              />
            </div>

            <div>
              <label className="block text-lg font-semibold text-slate-700 mb-3">Confirm New PIN</label>
              <input
                data-testid="confirm-new-pin-input"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={confirmPin}
                onChange={(e) => /^\d{0,4}$/.test(e.target.value) && setConfirmPin(e.target.value)}
                className="w-full h-16 text-2xl text-center font-bold border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500 tracking-widest"
                placeholder="••••"
              />
            </div>

            <button
              data-testid="update-pin-btn"
              type="submit"
              disabled={loading || newPin.length !== 4 || confirmPin.length !== 4}
              className="w-full h-16 bg-emerald-600 hover:bg-emerald-700 text-white text-xl font-bold rounded-xl shadow-lg active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-3"
            >
              <Save className="w-6 h-6" />
              {loading ? 'Updating...' : 'Update PIN'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default Settings;
