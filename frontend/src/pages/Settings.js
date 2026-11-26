import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Database,
  Download,
  Info,
  Lock,
  Mail,
  Palette,
  RefreshCcw,
  Save,
  Send,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import RemoteUpdateCard from '../components/RemoteUpdateCard';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import StatePanel from '../components/ui/StatePanel';
import StatusBadge from '../components/ui/StatusBadge';
import TouchNumberInput from '../components/ui/TouchNumberInput';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const DEFAULT_THRESHOLDS = {
  warning_balance_threshold: 40,
  warning_days_threshold: 14,
  blacklist_balance_threshold: 100,
  blacklist_days_threshold: 28,
  immediate_blacklist_balance_threshold: 200,
  variance_missing_units_threshold: 2,
  variance_loss_value_threshold: 10,
};

const SETTINGS_SECTION_OPTIONS = [
  { value: 'alerts', label: 'Alerts' },
  { value: 'rules', label: 'Rules' },
  { value: 'experience', label: 'Experience' },
  { value: 'data', label: 'Data' },
  { value: 'security', label: 'Security' },
];

const Settings = () => {
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [settings, setSettings] = useState(null);
  const [thresholds, setThresholds] = useState(DEFAULT_THRESHOLDS);
  const [loading, setLoading] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsLoadError, setSettingsLoadError] = useState('');
  const [savingThresholds, setSavingThresholds] = useState(false);
  const [savingExperience, setSavingExperience] = useState(false);
  const [socialClubPin, setSocialClubPin] = useState('');
  const [themeMode, setThemeMode] = useState('standard');
  const [backupBusy, setBackupBusy] = useState('');
  const [restoreFile, setRestoreFile] = useState(null);
  const [restoreConfirmation, setRestoreConfirmation] = useState('');
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [notificationEmail, setNotificationEmail] = useState('');
  const [savingNotificationEmail, setSavingNotificationEmail] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [gmailClientFile, setGmailClientFile] = useState(null);
  const [savingGmailClient, setSavingGmailClient] = useState(false);
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [activeSection, setActiveSection] = useState('alerts');
  const navigate = useNavigate();

  useEffect(() => {
    loadSettings();
  }, []);

  const loadSettings = async () => {
    setSettingsLoading(true);
    setSettingsLoadError('');
    try {
      const response = await axios.get(`${API}/settings`);
      setSettings(response.data);
      setNotificationEmail(response.data.committee_notification_email || '');
      setSocialClubPin(response.data.social_club_pin || '');
      const loadedThemeMode = response.data.theme_mode || 'standard';
      setThemeMode(loadedThemeMode);
      try {
        window.localStorage.setItem('joeroom-theme-mode', loadedThemeMode);
      } catch {
        // Local storage is optional; the backend remains the source of truth.
      }
      window.dispatchEvent(new CustomEvent('joeroom-theme-change', { detail: loadedThemeMode }));
      setThresholds({
        warning_balance_threshold: response.data.warning_balance_threshold ?? 40,
        warning_days_threshold: response.data.warning_days_threshold ?? 14,
        blacklist_balance_threshold: response.data.blacklist_balance_threshold ?? 100,
        blacklist_days_threshold: response.data.blacklist_days_threshold ?? 28,
        immediate_blacklist_balance_threshold: response.data.immediate_blacklist_balance_threshold ?? 200,
        variance_missing_units_threshold: response.data.variance_missing_units_threshold ?? 2,
        variance_loss_value_threshold: response.data.variance_loss_value_threshold ?? 10,
      });
    } catch (error) {
      console.error('Failed to load settings');
      setSettingsLoadError('Settings could not be loaded. Check the local connection and try again.');
    } finally {
      setSettingsLoading(false);
    }
  };

  const handleNotificationEmailSave = async (event) => {
    event.preventDefault();
    if (savingNotificationEmail) return;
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
    if (testingEmail) return;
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
    if (savingGmailClient) return;

    setSavingGmailClient(true);
    try {
      const formData = new FormData();
      formData.append('file', gmailClientFile);
      const response = await axios.post(`${API}/settings/gmail/client-configuration`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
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
    if (connectingGmail) return;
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

  const handlePinUpdate = async (event) => {
    event.preventDefault();
    if (newPin.length !== 4) {
      toast.error('PIN must be 4 digits');
      return;
    }
    if (newPin !== confirmPin) {
      toast.error('PINs do not match');
      return;
    }
    if (loading) return;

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

  const handleThresholdsSave = async (event) => {
    event.preventDefault();
    if (savingThresholds) return;
    setSavingThresholds(true);
    try {
      await axios.put(`${API}/settings`, {
        warning_balance_threshold: parseFloat(thresholds.warning_balance_threshold),
        warning_days_threshold: parseInt(thresholds.warning_days_threshold),
        blacklist_balance_threshold: parseFloat(thresholds.blacklist_balance_threshold),
        blacklist_days_threshold: parseInt(thresholds.blacklist_days_threshold),
        immediate_blacklist_balance_threshold: parseFloat(thresholds.immediate_blacklist_balance_threshold),
        variance_missing_units_threshold: parseInt(thresholds.variance_missing_units_threshold, 10),
        variance_loss_value_threshold: parseFloat(thresholds.variance_loss_value_threshold),
      });
      toast.success('Thresholds updated successfully');
      loadSettings();
    } catch (error) {
      toast.error('Failed to update thresholds');
    } finally {
      setSavingThresholds(false);
    }
  };

  const handleExperienceSave = async (event) => {
    event.preventDefault();
    if (savingExperience) return;
    setSavingExperience(true);
    try {
      await axios.put(`${API}/settings`, {
        social_club_pin: socialClubPin.trim(),
        theme_mode: themeMode,
      });
      try {
        window.localStorage.setItem('joeroom-theme-mode', themeMode);
      } catch {
        // Local storage is optional; the backend remains the source of truth.
      }
      window.dispatchEvent(new CustomEvent('joeroom-theme-change', { detail: themeMode }));
      toast.success('Merch access and theme settings saved');
      await loadSettings();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Could not save these settings');
    } finally {
      setSavingExperience(false);
    }
  };

  const downloadDataFile = async (endpoint, fallbackName, busyKey) => {
    if (backupBusy || restoring) return;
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
      toast.success(
        busyKey === 'transfer'
          ? 'Your JoeRoom transfer kit is ready. Include the current Setup EXE when moving to another PC.'
          : 'Your JoeRoom backup is ready. Store it somewhere separate.',
      );
    } catch (error) {
      toast.error('Could not create the data download. Please try again.');
    } finally {
      setBackupBusy('');
    }
  };

  const handleRestore = (event) => {
    event.preventDefault();
    if (!restoreFile) {
      toast.error('Choose a JoeRoom backup ZIP or database file first.');
      return;
    }
    if (restoreConfirmation !== 'RESTORE') {
      toast.error('Type RESTORE to confirm replacing the current app data.');
      return;
    }
    if (restoring || backupBusy) return;

    setRestoreDialogOpen(true);
  };

  const handleRestoreConfirmed = async () => {
    if (restoring) return;
    setRestoreDialogOpen(false);
    setRestoring(true);
    try {
      const formData = new FormData();
      formData.append('file', restoreFile);
      const response = await axios.post(`${API}/data/restore`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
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

  const handleSectionChange = (section) => {
    setActiveSection(section);
    document.getElementById(`settings-${section}`)?.scrollIntoView({ block: 'start' });
  };

  const pageHeader = (
    <header className="flex flex-col gap-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <Button
            type="button"
            variant="ghost"
            onClick={() => navigate('/committee-dashboard')}
            className="-ml-2 justify-start px-2 text-muted-foreground"
          >
            <ArrowLeft aria-hidden="true" />
            Back to dashboard
          </Button>
          <div className="mt-4 flex items-start gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-primary text-primary-foreground shadow-control">
              <Info className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge variant={settings ? 'primary' : 'neutral'}>
                  {settingsLoading && !settings ? 'Loading settings' : 'Committee settings'}
                </StatusBadge>
                {settingsLoading && settings ? <StatusBadge variant="primary">Refreshing</StatusBadge> : null}
              </div>
              <h1 className="mt-2 text-app-h1 font-semibold tracking-tight text-ink">Settings</h1>
              <p className="mt-1 max-w-2xl text-app-body text-muted-foreground">
                Keep notifications, account rules, data safety, and committee access ready for the next session.
              </p>
            </div>
          </div>
        </div>
        <div className="rounded-control border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-primary sm:max-w-xs">
          <p className="font-semibold">Local-first workspace</p>
          <p className="mt-1 leading-5 text-primary/80">Changes stay on this JoeRoom device unless you choose a backup or transfer download.</p>
        </div>
      </div>
      {settingsLoadError && settings ? (
        <div className="flex flex-col gap-3 rounded-panel border border-overdue/25 bg-overdue/5 p-4 sm:flex-row sm:items-center sm:justify-between" role="alert">
          <div className="flex items-start gap-3">
            <StatusBadge variant="overdue">Refresh failed</StatusBadge>
            <p className="pt-1 text-sm leading-6 text-overdue">The last saved settings are still shown. {settingsLoadError}</p>
          </div>
          <Button type="button" variant="outline" onClick={loadSettings} disabled={settingsLoading} loading={settingsLoading} loadingLabel="Retrying…">
            <RefreshCcw aria-hidden="true" />
            Retry
          </Button>
        </div>
      ) : null}
    </header>
  );

  const pageStart = (content) => (
    <div className="h-dvh overflow-y-auto overscroll-contain bg-canvas p-3 sm:p-5">
      <main className="mx-auto max-w-5xl space-y-5 pb-10">
        {pageHeader}
        {content}
      </main>
    </div>
  );

  if (settingsLoading && !settings) {
    return pageStart(
      <StatePanel
        variant="loading"
        title="Loading settings"
        description="Preparing application details, email alerts, account rules, and data safety controls."
      />,
    );
  }

  if (!settings) {
    return pageStart(
      <StatePanel
        variant="error"
        title="Settings could not load"
        description={settingsLoadError || 'Check the local connection and try again.'}
        actionLabel="Try again"
        onAction={loadSettings}
      />,
    );
  }

  return pageStart(
    <>
      <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5" aria-labelledby="application-info-title">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-primary/10 text-primary">
              <Info className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 id="application-info-title" className="text-app-h2 font-semibold text-ink">Application info</h2>
                <StatusBadge variant="primary">JoeRoom</StatusBadge>
              </div>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">Version and update controls for this installed workspace.</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:min-w-[19rem]">
            <div className="rounded-control border border-border bg-canvas px-3 py-2">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Version</p>
              <p className="mt-1 text-app-h2 font-semibold tabular-nums text-ink" data-testid="app-version">
                {settings?.app_version || '1.0.0'}
              </p>
            </div>
            <div className="rounded-control border border-border bg-canvas px-3 py-2">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Last export</p>
              <p className="mt-1 text-sm font-semibold text-ink">
                {settings?.last_billing_export_date
                  ? new Date(settings.last_billing_export_date).toLocaleDateString()
                  : 'Never'}
              </p>
            </div>
          </div>
        </div>
        <RemoteUpdateCard />
      </section>

      <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5" aria-label="Settings sections">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-app-sm font-semibold uppercase tracking-[0.12em] text-primary">Jump to a section</p>
            <p className="mt-1 text-sm text-muted-foreground">All controls remain on this page so the Surface has one scroll owner.</p>
          </div>
          <SegmentedControl
            options={SETTINGS_SECTION_OPTIONS}
            value={activeSection}
            onValueChange={handleSectionChange}
            ariaLabel="Settings sections"
            className="lg:max-w-2xl"
          />
        </div>
      </section>

      <section id="settings-alerts" className="scroll-mt-4 rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5" aria-labelledby="committee-email-title">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-credit/10 text-credit">
            <Mail className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="committee-email-title" className="text-app-h2 font-semibold text-ink">Committee email alerts</h2>
              <StatusBadge variant={settings?.email_notifications_ready ? 'success' : 'warning'}>
                {settings?.email_notifications_ready ? 'Ready' : 'Setup needed'}
              </StatusBadge>
            </div>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">JoeRoom uses this address for new-card alerts, employee feedback, and the tick-transfer spreadsheet created for each billing export.</p>
          </div>
        </div>

        <div className={`mt-5 flex flex-col gap-3 rounded-control border p-4 sm:flex-row sm:items-start sm:justify-between ${settings?.email_notifications_ready ? 'border-success/25 bg-success/5' : 'border-warning/25 bg-warning/5'}`} role="status">
          <div className="flex items-start gap-3">
            <StatusBadge variant={settings?.email_notifications_ready ? 'success' : 'warning'}>
              {settings?.email_notifications_ready ? 'Email alerts ready' : 'Email setup incomplete'}
            </StatusBadge>
            <p className={`pt-1 text-sm leading-6 ${settings?.email_notifications_ready ? 'text-success' : 'text-warning'}`}>
              {settings?.email_notifications_ready
                ? `Email alerts are ready to send from this device${settings?.gmail_api_ready ? ` using Gmail (${settings.gmail_account_email}).` : '.'}`
                : 'Set the committee address here, then complete the one-time Gmail connection below before alerts can be sent.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleNotificationEmailSave} className="mt-5 space-y-4" aria-busy={savingNotificationEmail || undefined}>
          <label className="block">
            <span className="mb-2 block text-sm font-semibold text-ink">Committee email address</span>
            <Input
              data-testid="committee-notification-email"
              type="text"
              inputMode="email"
              value={notificationEmail}
              onChange={(event) => setNotificationEmail(event.target.value)}
              placeholder="committee@example.com"
            />
            <span className="mt-2 block text-sm text-muted-foreground">Use commas to notify more than one committee member.</span>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <Button data-testid="save-committee-notification-email" type="submit" disabled={savingNotificationEmail} loading={savingNotificationEmail} loadingLabel="Saving..." className="w-full">
              <Save aria-hidden="true" />
              Save email address
            </Button>
            <Button
              data-testid="test-committee-email"
              type="button"
              variant="outline"
              onClick={handleTestEmail}
              disabled={testingEmail || savingNotificationEmail || !settings?.email_notifications_ready}
              loading={testingEmail}
              loadingLabel="Sending..."
              className="w-full"
            >
              <Send aria-hidden="true" />
              Send test email
            </Button>
          </div>
        </form>

        <div className="mt-5 rounded-panel border border-primary/20 bg-primary/5 p-4" aria-labelledby="gmail-connection-title">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h3 id="gmail-connection-title" className="text-app-h3 font-semibold text-ink">Connect Gmail securely</h3>
              <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">This uses Gmail&apos;s normal HTTPS connection, so it works on networks that block the older SMTP email port. No Gmail app password is needed.</p>
            </div>
            <StatusBadge variant={settings?.gmail_api_ready ? 'success' : 'neutral'}>
              {settings?.gmail_api_ready ? 'Connected' : 'One-time setup'}
            </StatusBadge>
          </div>

          {settings?.gmail_api_ready ? (
            <div className="mt-4 flex flex-col gap-3 rounded-control border border-success/25 bg-success/5 p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm font-medium leading-6 text-success">Gmail is connected as {settings.gmail_account_email}. Committee alerts and billing exports will use this account.</p>
              <Button
                data-testid="reconnect-gmail"
                type="button"
                variant="outline"
                onClick={handleGmailConnect}
                disabled={connectingGmail}
                loading={connectingGmail}
                loadingLabel="Opening Google..."
                className="shrink-0 border-success/30 text-success hover:border-success hover:bg-success/10"
              >
                Reconnect Gmail
              </Button>
            </div>
          ) : (
            <>
              <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm leading-6 text-muted-foreground">
                <li>Create a Google OAuth <strong>Web application</strong> client and add the redirect address shown in the manager guide.</li>
                <li>Download its JSON file, choose it below, then select <strong>Save Google client file</strong>.</li>
                <li>Select <strong>Connect Gmail</strong> and sign in as the Gmail account that should send alerts.</li>
              </ol>

              <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto] lg:items-end">
                <label className="block min-w-0">
                  <span className="mb-2 block text-sm font-semibold text-ink">Google OAuth client JSON</span>
                  <Input
                    data-testid="gmail-oauth-client-file"
                    type="file"
                    accept="application/json,.json"
                    onChange={(event) => setGmailClientFile(event.target.files?.[0] || null)}
                  />
                  <span className="mt-2 block truncate text-sm text-muted-foreground">{gmailClientFile ? `Selected: ${gmailClientFile.name}` : 'Choose Google client JSON'}</span>
                </label>
                <Button
                  data-testid="save-gmail-oauth-client"
                  type="button"
                  onClick={handleGmailClientSave}
                  disabled={savingGmailClient || !gmailClientFile}
                  loading={savingGmailClient}
                  loadingLabel="Saving..."
                  className="w-full lg:w-auto"
                >
                  Save Google client file
                </Button>
                <Button
                  data-testid="connect-gmail"
                  type="button"
                  variant="outline"
                  onClick={handleGmailConnect}
                  disabled={connectingGmail || !settings?.gmail_oauth_client_configured}
                  loading={connectingGmail}
                  loadingLabel="Opening Google..."
                  title={!settings?.gmail_oauth_client_configured ? 'Save the Google OAuth client file first' : undefined}
                  className="w-full border-primary/25 text-primary hover:border-primary hover:bg-primary/5 lg:w-auto"
                >
                  Connect Gmail
                </Button>
              </div>
            </>
          )}
        </div>
      </section>

      <section id="settings-rules" className="scroll-mt-4 rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5" aria-labelledby="thresholds-title">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-warning/10 text-warning">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="thresholds-title" className="text-app-h2 font-semibold text-ink">Warning and blacklist rules</h2>
              <StatusBadge variant="warning">Automatic account rules</StatusBadge>
            </div>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">Set the balance and timing points used when JoeRoom warns or automatically blacklists an account.</p>
          </div>
        </div>

        <form onSubmit={handleThresholdsSave} className="mt-5 space-y-4" aria-busy={savingThresholds || undefined}>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-panel border border-warning/25 bg-warning/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-app-h3 font-semibold text-ink">Warning threshold</h3>
                <StatusBadge variant="warning">Early warning</StatusBadge>
              </div>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">Users will see a warning at login when their balance exceeds this amount for longer than the set days.</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-ink">Balance ($)</span>
                  <TouchNumberInput
                    data-testid="warning-balance-input"
                    value={thresholds.warning_balance_threshold}
                    onChange={(warning_balance_threshold) => setThresholds({ ...thresholds, warning_balance_threshold })}
                    step={1}
                    allowDecimal
                    ariaLabel="Warning balance"
                    disabled={savingThresholds}
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-ink">Days</span>
                  <TouchNumberInput
                    data-testid="warning-days-input"
                    value={thresholds.warning_days_threshold}
                    onChange={(warning_days_threshold) => setThresholds({ ...thresholds, warning_days_threshold })}
                    min={0}
                    ariaLabel="Warning days"
                    disabled={savingThresholds}
                  />
                </label>
              </div>
            </div>

            <div className="rounded-panel border border-overdue/25 bg-overdue/5 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-app-h3 font-semibold text-ink">Auto-blacklist threshold</h3>
                <StatusBadge variant="overdue">Delayed action</StatusBadge>
              </div>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">Users will be automatically blacklisted when their balance exceeds this amount for longer than the set days.</p>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-ink">Balance ($)</span>
                  <TouchNumberInput
                    data-testid="blacklist-balance-input"
                    value={thresholds.blacklist_balance_threshold}
                    onChange={(blacklist_balance_threshold) => setThresholds({ ...thresholds, blacklist_balance_threshold })}
                    step={1}
                    allowDecimal
                    ariaLabel="Delayed blacklist balance"
                    disabled={savingThresholds}
                  />
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-ink">Days</span>
                  <TouchNumberInput
                    data-testid="blacklist-days-input"
                    value={thresholds.blacklist_days_threshold}
                    onChange={(blacklist_days_threshold) => setThresholds({ ...thresholds, blacklist_days_threshold })}
                    min={0}
                    ariaLabel="Delayed blacklist days"
                    disabled={savingThresholds}
                  />
                </label>
              </div>
            </div>

            <div className="rounded-panel border border-overdue/35 bg-overdue/10 p-4 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-app-h3 font-semibold text-ink">Immediate blacklist threshold</h3>
                <StatusBadge variant="danger">Immediate action</StatusBadge>
              </div>
              <p className="mt-2 text-sm leading-6 text-overdue">Users are automatically blacklisted as soon as their balance exceeds this amount.</p>
              <label className="mt-4 block max-w-sm">
                <span className="mb-2 block text-sm font-semibold text-ink">Balance ($)</span>
                <TouchNumberInput
                  data-testid="immediate-blacklist-balance-input"
                  value={thresholds.immediate_blacklist_balance_threshold}
                  onChange={(immediate_blacklist_balance_threshold) => setThresholds({ ...thresholds, immediate_blacklist_balance_threshold })}
                  step={1}
                  allowDecimal
                  ariaLabel="Immediate blacklist balance"
                  disabled={savingThresholds}
                />
              </label>
            </div>
          </div>

          <Button data-testid="save-thresholds-btn" type="submit" disabled={savingThresholds} loading={savingThresholds} loadingLabel="Saving..." className="w-full">
            <Save aria-hidden="true" />
            Save thresholds
          </Button>
        </form>
      </section>

      <section id="settings-experience" className="scroll-mt-4 rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5" aria-labelledby="experience-title">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-pie-day/10 text-pie-day">
            <Palette className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="experience-title" className="text-app-h2 font-semibold text-ink">Merch access and themes</h2>
              <StatusBadge variant="pieDay">Shared Social Club controls</StatusBadge>
            </div>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">Set the one shared PIN used for the Merch screen and choose a decorative seasonal theme. Themes change accents only; status colours keep their meaning.</p>
          </div>
        </div>

        <form onSubmit={handleExperienceSave} className="mt-5 space-y-4" aria-busy={savingExperience || undefined}>
          <div className="grid gap-4 lg:grid-cols-2">
            <label className="block rounded-panel border border-pie-day/25 bg-pie-day/5 p-4">
              <span className="block text-sm font-semibold text-ink">Social Club Merch PIN</span>
              <span className="mt-1 block text-sm leading-6 text-muted-foreground">Members enter this shared PIN before selecting an employee. Leave blank to disable Merch access.</span>
              <Input
                data-testid="social-club-pin-input"
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={socialClubPin}
                onChange={(event) => setSocialClubPin(event.target.value)}
                placeholder="Shared PIN"
                className="mt-4 text-center text-2xl font-bold tracking-widest"
              />
            </label>
            <label className="block rounded-panel border border-primary/20 bg-primary/5 p-4">
              <span className="block text-sm font-semibold text-ink">JoeRoom theme</span>
              <span className="mt-1 block text-sm leading-6 text-muted-foreground">Choose a seasonal accent set or let JoeRoom follow the calendar.</span>
              <select
                data-testid="theme-mode-select"
                value={themeMode}
                onChange={(event) => setThemeMode(event.target.value)}
                className="touch-select mt-4 w-full rounded-control border border-input bg-surface px-4 text-ink shadow-control"
              >
                <option value="standard">Standard</option>
                <option value="auto">Auto seasonal</option>
                <option value="christmas">Christmas</option>
                <option value="halloween">Halloween</option>
                <option value="matariki">Matariki</option>
              </select>
            </label>
          </div>

          <div className="rounded-panel border border-warning/25 bg-warning/5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-app-h3 font-semibold text-ink">Physical stock variance alerts</h3>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">A physical check is marked for attention when the unexplained shortage reaches either threshold.</p>
              </div>
              <StatusBadge variant="warning">Recommended defaults</StatusBadge>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Missing units</span><TouchNumberInput data-testid="variance-units-input" value={thresholds.variance_missing_units_threshold} onChange={(variance_missing_units_threshold) => setThresholds({ ...thresholds, variance_missing_units_threshold })} min={1} ariaLabel="Missing unit threshold" disabled={savingThresholds} /><span className="mt-2 block text-sm text-muted-foreground">Default: 2 units</span></label>
              <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Loss value ($)</span><TouchNumberInput data-testid="variance-value-input" value={thresholds.variance_loss_value_threshold} onChange={(variance_loss_value_threshold) => setThresholds({ ...thresholds, variance_loss_value_threshold })} step={1} allowDecimal ariaLabel="Loss value threshold" disabled={savingThresholds} /><span className="mt-2 block text-sm text-muted-foreground">Default: $10</span></label>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Button type="submit" variant="pieDay" disabled={savingExperience} loading={savingExperience} loadingLabel="Saving…"><Save aria-hidden="true" /> Save access and theme</Button>
            <Button type="button" variant="outline" onClick={handleThresholdsSave} disabled={savingThresholds} loading={savingThresholds} loadingLabel="Saving…"><Save aria-hidden="true" /> Save variance threshold</Button>
          </div>
        </form>
      </section>

      <section id="settings-data" className="scroll-mt-4 rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5" aria-labelledby="data-safety-title">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-credit/10 text-credit">
            <Database className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="data-safety-title" className="text-app-h2 font-semibold text-ink">Data backup and PC transfer</h2>
              <StatusBadge variant="credit">Local data safety</StatusBadge>
            </div>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">Backups contain the roster, balances, orders, settings, and every billing-cycle history snapshot. They are created safely while JoeRoom is open.</p>
          </div>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <div className="rounded-panel border border-credit/20 bg-credit/5 p-4">
            <h3 className="text-app-h3 font-semibold text-ink">Regular data backup</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Save this ZIP to a USB drive or cloud folder before updates or important billing work.</p>
            <Button
              type="button"
              onClick={() => downloadDataFile('/data/backup', 'JoeRoom-data-backup.zip', 'backup')}
              disabled={Boolean(backupBusy) || restoring}
              loading={backupBusy === 'backup'}
              loadingLabel="Preparing backup..."
              className="mt-4 w-full"
            >
              <Download aria-hidden="true" />
              Download data backup
            </Button>
          </div>

          <div className="rounded-panel border border-success/20 bg-success/5 p-4">
            <h3 className="text-app-h3 font-semibold text-ink">Move to another PC</h3>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Downloads the data and a README. Add the current JoeRoom Setup EXE to the same transfer folder.</p>
            <Button
              type="button"
              onClick={() => downloadDataFile('/data/transfer-kit', 'JoeRoom-data-transfer-kit.zip', 'transfer')}
              disabled={Boolean(backupBusy) || restoring}
              loading={backupBusy === 'transfer'}
              loadingLabel="Preparing transfer kit..."
              className="mt-4 w-full bg-success text-success-foreground hover:bg-success/90"
            >
              <Download aria-hidden="true" />
              Download data transfer kit
            </Button>
          </div>
        </div>

        <form onSubmit={handleRestore} className="mt-5 rounded-panel border border-overdue/35 bg-overdue/5 p-4" aria-busy={restoring || undefined}>
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-overdue/10 text-overdue">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-app-h3 font-semibold text-ink">Restore JoeRoom data</h3>
                <StatusBadge variant="danger">Replaces current data</StatusBadge>
              </div>
              <p className="mt-1 text-sm leading-6 text-overdue">This replaces the current data. JoeRoom validates the backup first and automatically keeps a dated pre-restore safety copy.</p>
            </div>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <label className="block">
              <span className="mb-2 block text-sm font-semibold text-ink">Backup ZIP or JoeRoom.db</span>
              <Input
                data-testid="restore-file-input"
                type="file"
                accept=".zip,.db,application/zip,application/x-sqlite3"
                onChange={(event) => setRestoreFile(event.target.files?.[0] || null)}
              />
            </label>
            <label className="block">
              <span className="mb-2 block text-sm font-semibold text-ink">Type RESTORE to confirm</span>
              <Input
                data-testid="restore-confirmation-input"
                value={restoreConfirmation}
                onChange={(event) => setRestoreConfirmation(event.target.value)}
                placeholder="RESTORE"
                className="font-semibold uppercase"
              />
            </label>
          </div>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm leading-6 text-muted-foreground">The confirmation dialog appears only after a file is selected and RESTORE is typed exactly.</p>
            <Button
              type="submit"
              variant="destructive"
              disabled={restoring || Boolean(backupBusy) || !restoreFile || restoreConfirmation !== 'RESTORE'}
              loading={restoring}
              loadingLabel="Restoring safely..."
              className="w-full sm:w-auto"
            >
              <Upload aria-hidden="true" />
              Restore selected data
            </Button>
          </div>
        </form>
      </section>

      <section id="settings-security" className="scroll-mt-4 rounded-panel border border-overdue/25 bg-surface p-4 shadow-panel sm:p-5" aria-labelledby="pin-title">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-overdue/10 text-overdue">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="pin-title" className="text-app-h2 font-semibold text-ink">Update committee PIN</h2>
              <StatusBadge variant="danger">Protected action</StatusBadge>
            </div>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">Changing the PIN affects committee access on this device. Both fields must contain the same four digits.</p>
          </div>
        </div>

        <form onSubmit={handlePinUpdate} className="mt-5 space-y-4" aria-busy={loading || undefined}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-2 block text-sm font-semibold text-ink">New PIN (4 digits)</span>
              <Input
                data-testid="new-pin-input"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={newPin}
                onChange={(event) => /^\d{0,4}$/.test(event.target.value) && setNewPin(event.target.value)}
                className="text-center text-2xl font-bold tracking-widest"
                placeholder="••••"
              />
            </label>

            <label className="block">
              <span className="mb-2 block text-sm font-semibold text-ink">Confirm new PIN</span>
              <Input
                data-testid="confirm-new-pin-input"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={confirmPin}
                onChange={(event) => /^\d{0,4}$/.test(event.target.value) && setConfirmPin(event.target.value)}
                className="text-center text-2xl font-bold tracking-widest"
                placeholder="••••"
              />
            </label>
          </div>

          <Button
            data-testid="update-pin-btn"
            type="submit"
            disabled={loading || newPin.length !== 4 || confirmPin.length !== 4}
            loading={loading}
            loadingLabel="Updating..."
            className="w-full bg-overdue text-overdue-foreground hover:bg-overdue/90"
          >
            <Save aria-hidden="true" />
            Update PIN
          </Button>
        </form>
      </section>

      <AlertDialog
        open={restoreDialogOpen}
        onOpenChange={(open) => {
          if (!restoring) setRestoreDialogOpen(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Restore current JoeRoom data?</AlertDialogTitle>
            <AlertDialogDescription>
              The selected backup will replace the current app data. JoeRoom validates it first and keeps a dated pre-restore safety copy.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="rounded-control border border-overdue/25 bg-overdue/5 p-4 text-sm leading-6 text-overdue">
            Continue only if this is the intended backup. This action cannot be undone from the Settings screen.
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={restoring}>Keep current data</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleRestoreConfirmed}
              disabled={restoring}
              className="bg-overdue text-overdue-foreground hover:bg-overdue/90"
            >
              {restoring ? 'Restoring safely...' : 'Restore selected data'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>,
  );
};

export default Settings;
