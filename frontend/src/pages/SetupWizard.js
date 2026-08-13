import React, { useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, CircleAlert, KeyRound } from 'lucide-react';

import AppHeader from '../components/layout/AppHeader';
import PageContainer from '../components/layout/PageContainer';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import StatusBadge from '../components/ui/StatusBadge';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;
const PIN_LENGTH = 4;

const SetupWizard = ({ onSetupComplete }) => {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const handlePinInput = (value, setter) => {
    const nextValue = value.replace(/\D/g, '').slice(0, PIN_LENGTH);
    setter(nextValue);
    setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (loading) {
      return;
    }

    if (pin.length !== PIN_LENGTH) {
      setError('PIN must be 4 digits');
      return;
    }

    if (pin !== confirmPin) {
      setError('PINs do not match');
      return;
    }

    setLoading(true);
    setError('');

    try {
      await axios.post(`${API}/setup`, { committee_pin: pin });
      onSetupComplete();
      navigate('/employee-select');
    } catch (err) {
      setError(err.response?.data?.detail || 'Setup failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <PageContainer
      as="main"
      className="bg-canvas"
      contentClassName="flex min-h-[100dvh] flex-col"
    >
      <AppHeader title="First-run setup" showClock={false} />

      <div className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-5 py-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-8 lg:py-8">
        <section className="rounded-panel border border-primary/20 bg-primary/5 p-5 sm:p-7" aria-labelledby="setup-title">
          <StatusBadge variant="primary">First-run setup</StatusBadge>
          <h2 id="setup-title" className="mt-4 text-app-h1 font-semibold tracking-tight text-ink">
            Set up committee access
          </h2>
          <p className="mt-3 max-w-md text-base leading-7 text-muted-foreground">
            Create the four-digit PIN committee members will use to manage JoeRoom.
          </p>

          <div className="mt-7 flex items-start gap-3 border-t border-primary/15 pt-5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-surface text-primary shadow-control">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="font-semibold text-ink">One shared access step</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Choose a PIN your committee can enter quickly at the JoeRoom screen.
              </p>
            </div>
          </div>
        </section>

        <form
          className="rounded-panel border border-border bg-surface p-5 shadow-panel sm:p-7"
          onSubmit={handleSubmit}
          aria-busy={loading}
          noValidate
        >
          <div className="flex items-start justify-between gap-4 border-b border-border pb-5">
            <div>
              <h2 className="text-app-h2 font-semibold text-ink">Create your PIN</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Both fields must match before setup can finish.
              </p>
            </div>
            <CheckCircle2 className="mt-1 h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
          </div>

          <div className="mt-6 space-y-5">
            <div className="space-y-2">
              <label htmlFor="setup-pin" className="block text-sm font-semibold text-ink">
                Committee PIN
              </label>
              <p id="setup-pin-helper" className="text-sm text-muted-foreground">
                Enter 4 digits.
              </p>
              <Input
                id="setup-pin"
                data-testid="setup-pin-input"
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="new-password"
                enterKeyHint="next"
                maxLength={PIN_LENGTH}
                value={pin}
                onChange={(event) => handlePinInput(event.target.value, setPin)}
                aria-describedby={`setup-pin-helper${error ? ' setup-error' : ''}`}
                aria-invalid={Boolean(error)}
                className="h-14 text-center text-xl font-semibold tracking-[0.55em]"
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="setup-confirm-pin" className="block text-sm font-semibold text-ink">
                Confirm PIN
              </label>
              <p id="setup-confirm-pin-helper" className="text-sm text-muted-foreground">
                Re-enter the same 4 digits.
              </p>
              <Input
                id="setup-confirm-pin"
                data-testid="setup-confirm-pin-input"
                type="password"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="new-password"
                enterKeyHint="done"
                maxLength={PIN_LENGTH}
                value={confirmPin}
                onChange={(event) => handlePinInput(event.target.value, setConfirmPin)}
                aria-describedby={`setup-confirm-pin-helper${error ? ' setup-error' : ''}`}
                aria-invalid={Boolean(error)}
                className="h-14 text-center text-xl font-semibold tracking-[0.55em]"
              />
            </div>

            {error ? (
              <div
                id="setup-error"
                className="flex items-start gap-3 rounded-control border border-overdue/25 bg-overdue/5 px-4 py-3 text-sm text-overdue"
                role="alert"
              >
                <CircleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}

            <Button
              type="submit"
              data-testid="setup-submit-btn"
              variant="primary"
              size="lg"
              loading={loading}
              loadingLabel="Saving setup"
              className="w-full"
            >
              Complete setup
            </Button>

            {loading ? (
              <p className="text-center text-sm text-muted-foreground" role="status" aria-live="polite">
                Saving your committee access PIN...
              </p>
            ) : null}
          </div>
        </form>
      </div>
    </PageContainer>
  );
};

export default SetupWizard;
