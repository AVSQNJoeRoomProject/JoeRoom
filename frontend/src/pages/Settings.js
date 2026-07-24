import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Lock, Save, Info, AlertTriangle, Database, Download, ShieldCheck, Upload, Mail, Send } from 'lucide-react';
import { toast } from 'sonner';
import TouchNumberInput from '../components/ui/TouchNumberInput';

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
    blacklist_days_threshold: 28,
    immediate_blacklist_balance_threshold: 200
  });
  const [loading, setLoading] = useState(false);
  const [savingThresholds, setSavingThresholds] = useState(false);
  const [backupBusy, setBackupBusy] = useState('');
  const [restoreFile, setRestoreFile] = useState(null);
  const [restoreConfirmation, setRestoreConfirmation] = useState('');
  const [restoring, setRestoring] = useState(false);
  const [notificationEmail, setNotificationEmail] = useState('');
  const [savingNotificationEmail, setSavingNotificationEmail] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [gmailClientFile, setGmailClientFile] = useState(null);
  const [savingGmailClient, setSavingGmailClient] = useState(false);
  const [connectingGmail, setConnectingGmail] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    try {
      const response = await axios.get(`${API}/settings`);
      setSettings(response.data);
      setNotificationEmail(response.data.committee_notification_email || '');
      setThresholds({
        warning_balance_threshold: response.data.warning_balance_threshold ?? 40,
        warning_days_threshold: response.data.warning_days_threshold ?? 14,
        blacklist_balance_threshold: response.data.blacklist_balance_threshold ?? 100,
        blacklist_days_threshold: response.data.blacklist_days_threshold ?? 28,
        immediate_blacklist_balance_threshold: response.data.immediate_blacklist_balance_threshold ?? 200
      });
    } catch (error) {
      console.error('Failed to load settings');
    }
  };

  const handleNotificationEmailSave = async (event) => {
    event.preventDefault();
    setSavingNotificationEmail(true);
    try {
      await axios.put(`${API}/settings`, { committee_notification_email: notificationEmail });
      toast.success('Committee notification email saved');
      loadSettings();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Could not save the committee email');
    } finally {
      setSavingNotificationEmail(false);
    }
  };

  const handleTestEmail = async () => {
    setTestingEmail(true);
    try {
      const response = await axios.post(`${API}/settings/test-committee-email`);
      toast.success(response.data.message);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Test email could not be sent');
    } finally {
      setTestingEmail(false);
    }
  };

  const handleGmailClientSave = async () => {
    if (!gmailClientFile) {
      toast.error('Choose the Google OAuth client JSON file first');
      return;
    }

    setSavingGmailClient(true);
    try {
      const formData = new FormData();
      formData.append('file', gmailClientFile);
      const response = await axios.post(`${API}/settings/gmail/client-configuration`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      toast.success(response.data.message);
      setGmailClientFile(null);
      await loadSettings();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Could not save the Google client file');
    } finally {
      setSavingGmailClient(false);
    }
  };

  const handleGmailConnect = async () => {
    setConnectingGmail(true);
    try {
      const response = await axios.post(`${API}/settings/gmail/start-authorization`);
      window.open(response.data.authorization_url, '_blank', 'noopener,noreferrer');
      toast.message('Google sign-in has opened in your browser. Approve access, then return to JoeRoom.');

      let checksRemaining = 60;
      const statusTimer = window.setInterval(async () => {
        checksRemaining -= 1;
        await loadSettings();
        if (checksRemaining <= 0) {
          window.clearInterval(statusTimer);
        }
      }, 5000);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Could not start the Google sign-in');
    } finally {
      setConnectingGmail(false);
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
        blacklist_days_threshold: parseInt(thresholds.blacklist_days_threshold),
        immediate_blacklist_balance_threshold: parseFloat(thresholds.immediate_blacklist_balance_threshold)
      });
      toast.success('Thresholds updated successfully');
      loadSettings();
    } catch (error) {
      toast.error('Failed to update thresholds');
    } finally {
      setSavingThresholds(false);
    }
  };

  const downloadDataFile = async (endpoint, fallbackName, busyKey) => {
    setBackupBusy(busyKey);
    try {
      const response = await axios.get(`${API}${endpoint}`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/zip' }));
      const contentDisposition = response.headers['content-disposition'];
      const filename = contentDisposition?.match(/filename="?([^";]+)"?/)?.[1] || fallbackName;
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Your JoeRoom data download is ready. Store it somewhere separate.');
    } catch (error) {
      toast.error('Could not create the data download. Please try again.');
    } finally {
      setBackupBusy('');
    }
  };

  const handleRestore = async (e) => {
    e.preventDefault();
    if (!restoreFile) {
      toast.error('Choose a JoeRoom backup ZIP or database file first.');
      return;
    }
    if (restoreConfirmation !== 'RESTORE') {
      toast.error('Type RESTORE to confirm replacing the current app data.');
      return;
    }

    setRestoring(true);
    try {
      const formData = new FormData();
      formData.append('file', restoreFile);
      const response = await axios.post(`${API}/data/restore`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      toast.success(response.data.message);
      setRestoreFile(null);
      setRestoreConfirmation('');
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Could not restore that backup. Your current data was not replaced.');
    } finally {
      setRestoring(false);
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

        {/* Committee email alerts */}
        <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-8">
          <div className="mb-3 flex items-center gap-3">
            <Mail className="h-8 w-8 text-indigo-600" />
            <h2 className="text-3xl font-bold text-slate-900" style={{fontFamily: 'Outfit'}}>Committee email alerts</h2>
          </div>
          <p className="mb-5 text-slate-600">JoeRoom uses this address for new-card alerts, employee feedback, and the tick-transfer spreadsheet created for each billing export.</p>

          <form onSubmit={handleNotificationEmailSave} className="space-y-4">
            <label className="block">
              <span className="mb-2 block text-sm font-semibold text-slate-700">Committee email address</span>
              <input
                data-testid="committee-notification-email"
                type="text"
                inputMode="email"
                value={notificationEmail}
                onChange={(event) => setNotificationEmail(event.target.value)}
                placeholder="committee@example.com"
                className="h-14 w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-lg outline-none focus:border-emerald-500"
              />
              <span className="mt-2 block text-sm text-slate-500">Use commas to notify more than one committee member.</span>
            </label>

            <div className={`rounded-xl border p-4 text-sm ${settings?.email_notifications_ready ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
              {settings?.email_notifications_ready
                ? `Email alerts are ready to send from this device${settings?.gmail_api_ready ? ` using Gmail (${settings.gmail_account_email}).` : '.'}`
                : 'Set the committee address here, then complete the one-time Gmail connection below before alerts can be sent.'}
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <button data-testid="save-committee-notification-email" type="submit" disabled={savingNotificationEmail} className="flex h-14 flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
                <Save className="h-5 w-5" />
                {savingNotificationEmail ? 'Saving...' : 'Save email address'}
              </button>
              <button data-testid="test-committee-email" type="button" onClick={handleTestEmail} disabled={testingEmail || !settings?.email_notifications_ready} className="flex h-14 flex-1 items-center justify-center gap-2 rounded-xl border-2 border-indigo-200 bg-white px-5 font-bold text-indigo-700 hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50">
                <Send className="h-5 w-5" />
                {testingEmail ? 'Sending...' : 'Send test email'}
              </button>
            </div>
          </form>

          <div className="mt-6 rounded-xl border border-blue-200 bg-blue-50 p-4">
            <h3 className="text-lg font-bold text-blue-950">Connect Gmail securely</h3>
            <p className="mt-1 text-sm leading-6 text-blue-900">
              This uses Gmail&apos;s normal HTTPS connection, so it works on networks that block the older SMTP email port. No Gmail app password is needed.
            </p>

            {settings?.gmail_api_ready ? (
              <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-900">
                <p>Gmail is connected as {settings.gmail_account_email}. Committee alerts and billing exports will use this account.</p>
                <button
                  data-testid="reconnect-gmail"
                  type="button"
                  onClick={handleGmailConnect}
                  disabled={connectingGmail}
                  className="mt-3 h-11 rounded-lg border border-emerald-300 bg-white px-4 font-bold text-emerald-800 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {connectingGmail ? 'Opening Google...' : 'Reconnect Gmail'}
                </button>
              </div>
            ) : (
              <>
                <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm leading-6 text-blue-900">
                  <li>Create a Google OAuth <strong>Web application</strong> client and add the redirect address shown in the manager guide.</li>
                  <li>Download its JSON file, choose it below, then select <strong>Save Google client file</strong>.</li>
                  <li>Select <strong>Connect Gmail</strong> and sign in as the Gmail account that should send alerts.</li>
                </ol>

                <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                  <label className="flex min-h-14 flex-1 items-center rounded-xl border-2 border-dashed border-blue-300 bg-white px-4 text-sm font-semibold text-blue-900 hover:bg-blue-100">
                    <input
                      data-testid="gmail-oauth-client-file"
                      type="file"
                      accept="application/json,.json"
                      onChange={(event) => setGmailClientFile(event.target.files?.[0] || null)}
                      className="sr-only"
                    />
                    {gmailClientFile ? gmailClientFile.name : 'Choose Google client JSON'}
                  </label>
                  <button
                    data-testid="save-gmail-oauth-client"
                    type="button"
                    onClick={handleGmailClientSave}
                    disabled={savingGmailClient || !gmailClientFile}
                    className="h-14 rounded-xl bg-blue-700 px-5 font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {savingGmailClient ? 'Saving...' : 'Save Google client file'}
                  </button>
                  <button
                    data-testid="connect-gmail"
                    type="button"
                    onClick={handleGmailConnect}
                    disabled={connectingGmail || !settings?.gmail_oauth_client_configured}
                    title={!settings?.gmail_oauth_client_configured ? 'Save the Google OAuth client file first' : undefined}
                    className="h-14 rounded-xl bg-emerald-600 px-5 font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {connectingGmail ? 'Opening Google...' : 'Connect Gmail'}
                  </button>
                </div>
              </>
            )}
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
                  <TouchNumberInput
                    data-testid="warning-balance-input"
                    value={thresholds.warning_balance_threshold}
                    onChange={(warning_balance_threshold) => setThresholds({...thresholds, warning_balance_threshold})}
                    step={1}
                    allowDecimal
                    ariaLabel="Warning balance"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-2">Days</label>
                  <TouchNumberInput
                    data-testid="warning-days-input"
                    value={thresholds.warning_days_threshold}
                    onChange={(warning_days_threshold) => setThresholds({...thresholds, warning_days_threshold})}
                    min={0}
                    ariaLabel="Warning days"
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
                  <TouchNumberInput
                    data-testid="blacklist-balance-input"
                    value={thresholds.blacklist_balance_threshold}
                    onChange={(blacklist_balance_threshold) => setThresholds({...thresholds, blacklist_balance_threshold})}
                    step={1}
                    allowDecimal
                    ariaLabel="Delayed blacklist balance"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-700 mb-2">Days</label>
                  <TouchNumberInput
                    data-testid="blacklist-days-input"
                    value={thresholds.blacklist_days_threshold}
                    onChange={(blacklist_days_threshold) => setThresholds({...thresholds, blacklist_days_threshold})}
                    min={0}
                    ariaLabel="Delayed blacklist days"
                  />
                </div>
              </div>
            </div>

            <div className="bg-red-100 border border-red-300 rounded-xl p-4">
              <h3 className="font-bold text-red-950 mb-2">Immediate Blacklist Threshold</h3>
              <p className="text-sm text-red-900 mb-4">
                Users are automatically blacklisted as soon as their balance exceeds this amount.
              </p>
              <div>
                <label className="block text-sm font-semibold text-slate-700 mb-2">Balance ($)</label>
                <TouchNumberInput
                  data-testid="immediate-blacklist-balance-input"
                  value={thresholds.immediate_blacklist_balance_threshold}
                  onChange={(immediate_blacklist_balance_threshold) => setThresholds({...thresholds, immediate_blacklist_balance_threshold})}
                  step={1}
                  allowDecimal
                  ariaLabel="Immediate blacklist balance"
                />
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

        {/* Data backup and transfer */}
        <div className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-8">
          <div className="flex items-center gap-3 mb-3">
            <Database className="w-8 h-8 text-indigo-600" />
            <h2 className="text-3xl font-bold text-slate-900" style={{fontFamily: 'Outfit'}}>
              Data Backup & PC Transfer
            </h2>
          </div>
          <p className="mb-6 text-slate-600">
            Backups contain the roster, balances, orders, settings, and every billing-cycle history snapshot. They are created safely while JoeRoom is open.
          </p>

          <div className="grid gap-4 md:grid-cols-2 mb-6">
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4">
              <h3 className="font-bold text-indigo-950 mb-2">Regular data backup</h3>
              <p className="text-sm text-indigo-900 mb-4">
                Save this ZIP to a USB drive or cloud folder before updates or important billing work.
              </p>
              <button
                type="button"
                onClick={() => downloadDataFile('/data/backup', 'JoeRoom-data-backup.zip', 'backup')}
                disabled={Boolean(backupBusy)}
                className="w-full h-12 rounded-xl bg-indigo-600 text-white font-bold hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <Download className="w-5 h-5" />
                {backupBusy === 'backup' ? 'Preparing backup...' : 'Download data backup'}
              </button>
            </div>

            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <h3 className="font-bold text-emerald-950 mb-2">Move to another PC</h3>
              <p className="text-sm text-emerald-900 mb-4">
                Downloads the data and a README. Add the current JoeRoom Setup EXE to the same transfer folder.
              </p>
              <button
                type="button"
                onClick={() => downloadDataFile('/data/transfer-kit', 'JoeRoom-data-transfer-kit.zip', 'transfer')}
                disabled={Boolean(backupBusy)}
                className="w-full h-12 rounded-xl bg-emerald-600 text-white font-bold hover:bg-emerald-700 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <Download className="w-5 h-5" />
                {backupBusy === 'transfer' ? 'Preparing transfer kit...' : 'Download data transfer kit'}
              </button>
            </div>
          </div>

          <form onSubmit={handleRestore} className="rounded-xl border border-amber-300 bg-amber-50 p-4">
            <div className="flex gap-3">
              <ShieldCheck className="w-6 h-6 shrink-0 text-amber-700" />
              <div>
                <h3 className="font-bold text-amber-950">Restore JoeRoom data</h3>
                <p className="mt-1 text-sm text-amber-900">
                  This replaces the current data. JoeRoom validates the backup first and automatically keeps a dated pre-restore safety copy.
                </p>
              </div>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-slate-700">Backup ZIP or JoeRoom.db</span>
                <input
                  type="file"
                  accept=".zip,.db,application/zip,application/x-sqlite3"
                  onChange={(e) => setRestoreFile(e.target.files?.[0] || null)}
                  className="block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-slate-700">Type RESTORE to confirm</span>
                <input
                  value={restoreConfirmation}
                  onChange={(e) => setRestoreConfirmation(e.target.value)}
                  placeholder="RESTORE"
                  className="w-full h-10 rounded-lg border border-slate-300 bg-white px-3 font-semibold uppercase"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={restoring || !restoreFile || restoreConfirmation !== 'RESTORE'}
              className="mt-4 h-12 rounded-xl bg-amber-700 px-5 text-white font-bold hover:bg-amber-800 disabled:cursor-not-allowed disabled:opacity-50 flex items-center gap-2"
            >
              <Upload className="w-5 h-5" />
              {restoring ? 'Restoring safely...' : 'Restore selected data'}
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
