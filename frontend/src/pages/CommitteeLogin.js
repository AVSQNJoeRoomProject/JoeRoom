import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, CircleAlert, LockKeyhole, X } from 'lucide-react';
import { toast } from 'sonner';

import AppHeader from '../components/layout/AppHeader';
import PageContainer from '../components/layout/PageContainer';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import StatusBadge from '../components/ui/StatusBadge';
import { clearMerchSession, saveMerchSession } from '../lib/merchSessionStorage';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;
const PIN_LENGTH = 4;
const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Back'];

const CommitteeLogin = () => {
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const inputRef = useRef(null);

  const handleLogin = useCallback(async (pinToVerify) => {
    if (loading) {
      return;
    }

    if (pinToVerify.length !== PIN_LENGTH) {
      setError('Enter a 4-digit PIN');
      inputRef.current?.focus();
      return;
    }

    setLoading(true);
    setError('');

    try {
      const response = await axios.post(`${API}/committee/login`, { pin: pinToVerify });
      saveMerchSession(response.data?.session_token, response.data?.expires_at);
      navigate('/committee-dashboard');
    } catch {
      toast.error('Invalid PIN');
      setError('Invalid PIN. Try again.');
      setPin('');
      inputRef.current?.focus();
    } finally {
      setLoading(false);
    }
  }, [loading, navigate]);

  const handlePinInput = useCallback((digit) => {
    if (loading || pin.length >= PIN_LENGTH) {
      return;
    }

    const nextPin = `${pin}${digit}`;
    setPin(nextPin);
    setError('');

    if (nextPin.length === PIN_LENGTH) {
      handleLogin(nextPin);
    }
  }, [handleLogin, loading, pin]);

  const handlePinChange = (event) => {
    const nextPin = event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH);
    setPin(nextPin);
    setError('');

    if (nextPin.length === PIN_LENGTH) {
      handleLogin(nextPin);
    }
  };

  const handleBackspace = useCallback(() => {
    if (loading) {
      return;
    }

    setPin((currentPin) => currentPin.slice(0, -1));
    setError('');
  }, [loading]);

  const handleClear = () => {
    if (loading) {
      return;
    }

    setPin('');
    setError('');
    inputRef.current?.focus();
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    handleLogin(pin);
  };

  useEffect(() => {
    const handleHardwareKey = (event) => {
      const isInputTarget = event.target?.tagName === 'INPUT';

      if (isInputTarget) {
        return;
      }

      if (event.key === 'Enter') {
        event.preventDefault();
        handleLogin(pin);
        return;
      }

      if (loading) {
        return;
      }

      if (/^\d$/.test(event.key)) {
        event.preventDefault();
        handlePinInput(event.key);
      } else if (event.key === 'Backspace' || event.key === 'Delete') {
        event.preventDefault();
        handleBackspace();
      }
    };

    window.addEventListener('keydown', handleHardwareKey);
    return () => window.removeEventListener('keydown', handleHardwareKey);
  }, [handleBackspace, handleLogin, handlePinInput, loading, pin]);

  return (
    <PageContainer
      as="main"
      className="bg-canvas"
      contentClassName="flex min-h-[100dvh] flex-col"
    >
      <AppHeader
        title="Committee access"
        showClock={false}
        actions={(
          <Button
            data-testid="back-to-employee-select-btn"
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              clearMerchSession();
              navigate('/employee-select');
            }}
            className="px-3 text-sm text-muted-foreground hover:text-ink"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
            Back to Employee Select
          </Button>
        )}
      />

      <div className="mx-auto grid w-full max-w-5xl flex-1 items-center gap-5 py-4 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-8 lg:py-7">
        <section className="rounded-panel border border-primary/20 bg-primary/5 p-5 sm:p-7" aria-labelledby="committee-login-title">
          <StatusBadge variant="primary">Committee access</StatusBadge>
          <h2 id="committee-login-title" className="mt-4 text-app-h1 font-semibold tracking-tight text-ink">
            Keep the room moving
          </h2>
          <p className="mt-3 max-w-md text-base leading-7 text-muted-foreground">
            Enter the committee PIN to manage the menu, people, orders, and reports.
          </p>

          <div className="mt-8 flex items-start gap-3 border-t border-primary/15 pt-5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-surface text-primary shadow-control">
              <LockKeyhole className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="font-semibold text-ink">Private committee tools</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                Your PIN stays on this local JoeRoom screen.
              </p>
            </div>
          </div>
        </section>

        <form
          className="rounded-panel border border-border bg-surface p-5 shadow-panel sm:p-7"
          onSubmit={handleSubmit}
          aria-busy={loading}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <StatusBadge variant={loading ? 'primary' : 'neutral'}>
                {loading ? 'Checking PIN' : 'Ready for PIN'}
              </StatusBadge>
              <h2 className="mt-3 text-app-h2 font-semibold text-ink">Enter your PIN</h2>
            </div>
            <CheckCircle2 className="mt-1 h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
          </div>

          <div className="mt-5 space-y-2">
            <label htmlFor="committee-pin" className="block text-sm font-semibold text-ink">
              4-digit committee PIN
            </label>
            <Input
              ref={inputRef}
              id="committee-pin"
              data-testid="committee-pin-input"
              type="password"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="one-time-code"
              maxLength={PIN_LENGTH}
              value={pin}
              onChange={handlePinChange}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  handleLogin(pin);
                } else if (/^\d$/.test(event.key)) {
                  event.preventDefault();
                  handlePinInput(event.key);
                } else if (event.key === 'Backspace' || event.key === 'Delete') {
                  event.preventDefault();
                  handleBackspace();
                }
              }}
              aria-describedby="committee-pin-helper committee-pin-status"
              aria-invalid={Boolean(error)}
              className="h-16 text-center text-2xl font-semibold tracking-[0.7em]"
              autoFocus
            />
            <div className="flex items-center justify-between gap-3">
              <p id="committee-pin-helper" className="text-sm text-muted-foreground">
                Use the keypad or hardware number keys.
              </p>
              <p id="committee-pin-status" className="shrink-0 text-sm font-semibold tabular-nums text-primary" role="status" aria-live="polite">
                {pin.length}/{PIN_LENGTH}
              </p>
            </div>
          </div>

          {error ? (
            <div
              className="mt-4 flex items-start gap-3 rounded-control border border-overdue/25 bg-overdue/5 px-4 py-3 text-sm text-overdue"
              role="alert"
            >
              <CircleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="mt-5 grid grid-cols-3 gap-2.5 sm:gap-3" role="group" aria-label="Committee PIN keypad">
            {DIGITS.map((digit) => {
              const isClear = digit === 'Clear';
              const isBack = digit === 'Back';

              return (
                <Button
                  key={digit}
                  data-testid={`numpad-btn-${digit}`}
                  type="button"
                  variant={isClear || isBack ? 'outline' : 'secondary'}
                  size="lg"
                  disabled={loading}
                  onClick={() => {
                    if (isClear) {
                      handleClear();
                    } else if (isBack) {
                      handleBackspace();
                    } else {
                      handlePinInput(digit);
                    }
                  }}
                  aria-label={isBack ? 'Backspace' : digit}
                  className={`h-16 min-h-16 rounded-control text-xl font-semibold tabular-nums ${
                    isClear || isBack ? 'text-muted-foreground hover:text-ink' : 'text-ink'
                  } ${isClear ? 'text-sm' : ''}`}
                >
                  {isClear ? <X className="h-5 w-5" aria-hidden="true" /> : null}
                  {isBack ? <ArrowLeft className="h-5 w-5" aria-hidden="true" /> : null}
                  <span>{isClear ? 'Clear' : isBack ? 'Backspace' : digit}</span>
                </Button>
              );
            })}
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={loading}
            loadingLabel="Checking PIN"
            disabled={pin.length !== PIN_LENGTH}
            className="mt-4 w-full"
          >
            Continue
          </Button>

          {loading ? (
            <p className="mt-3 text-center text-sm text-muted-foreground" role="status" aria-live="polite">
              Checking your committee access...
            </p>
          ) : null}
        </form>
      </div>
    </PageContainer>
  );
};

export default CommitteeLogin;
