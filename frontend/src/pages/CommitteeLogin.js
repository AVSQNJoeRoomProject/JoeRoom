import React, { useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Lock } from 'lucide-react';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const CommitteeLogin = () => {
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handlePinInput = (digit) => {
    if (pin.length < 4) {
      const newPin = pin + digit;
      setPin(newPin);
      if (newPin.length === 4) {
        handleLogin(newPin);
      }
    }
  };

  const handleBackspace = () => {
    setPin(pin.slice(0, -1));
  };

  const handleLogin = async (pinToVerify) => {
    setLoading(true);
    try {
      await axios.post(`${API}/committee/login`, { pin: pinToVerify });
      navigate('/committee-dashboard');
    } catch (error) {
      toast.error('Invalid PIN');
      setPin('');
    } finally {
      setLoading(false);
    }
  };

  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Back'];

  return (
    <div className="h-dvh overflow-y-auto overscroll-contain bg-slate-100 px-4 py-3 touch-pan-y sm:px-6 sm:py-5" style={{ WebkitOverflowScrolling: 'touch' }}>
      <div className="mx-auto flex h-full max-w-5xl flex-col">
        <button
          data-testid="back-to-employee-select-btn"
          onClick={() => navigate('/employee-select')}
          className="flex h-11 w-fit shrink-0 items-center gap-2 rounded-xl px-2 text-base font-semibold text-slate-600 transition hover:bg-white hover:text-slate-900 sm:text-lg"
        >
          <ArrowLeft className="h-5 w-5 sm:h-6 sm:w-6" />
          Back to Employee Select
        </button>

        <main className="flex min-h-0 flex-1 items-center justify-center py-3 sm:py-5">
          <section className="grid w-full max-w-4xl overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-xl shadow-slate-300/40 md:grid-cols-[0.9fr_1.1fr]">
            <div className="flex min-h-[250px] flex-col justify-between bg-slate-900 p-6 text-white sm:p-8 md:min-h-[430px]">
              <div>
                <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/25 bg-white/10 sm:mb-7 sm:h-14 sm:w-14">
                  <Lock className="h-6 w-6 sm:h-7 sm:w-7" strokeWidth={2.25} />
                </div>
                <p className="mb-2 text-sm font-bold uppercase tracking-[0.22em] text-blue-100">JoeRoom</p>
                <h1 className="text-3xl font-bold leading-tight sm:text-4xl" style={{ fontFamily: 'Outfit' }}>
                  Committee access
                </h1>
                <p className="mt-3 max-w-xs text-base leading-6 text-blue-100 sm:text-lg">
                  Enter your PIN to manage the Joe Room.
                </p>
              </div>

              <div className="mt-7">
                <p className="mb-3 text-sm font-semibold text-blue-100">4-digit committee PIN</p>
                <div className="flex gap-2.5 sm:gap-3">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/30 bg-white/10 sm:h-12 sm:w-12"
                    >
                      {pin[i] && <div className="h-3.5 w-3.5 rounded-full bg-white" />}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-5 sm:p-7 md:p-8">
              <div className="mb-5 flex items-start justify-between sm:mb-6">
                <div>
                  <p className="text-sm font-bold uppercase tracking-[0.18em] text-indigo-600">Secure login</p>
                  <h2 className="mt-1 text-2xl font-bold text-slate-900 sm:text-3xl" style={{ fontFamily: 'Outfit' }}>
                    Enter PIN
                  </h2>
                </div>
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-700">
                  <Lock className="h-5 w-5" />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                {digits.map((digit) => {
                  const isClear = digit === 'Clear';
                  const isBack = digit === 'Back';
                  return (
                    <button
                      key={digit}
                      data-testid={`numpad-btn-${digit}`}
                      onClick={() => {
                        if (isClear) {
                          setPin('');
                        } else if (isBack) {
                          handleBackspace();
                        } else {
                          handlePinInput(digit);
                        }
                      }}
                      disabled={loading}
                      className={`h-14 rounded-2xl text-xl font-bold transition active:scale-95 disabled:opacity-50 sm:h-16 sm:text-2xl ${
                        isClear
                          ? 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                          : isBack
                            ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                            : 'bg-slate-100 text-slate-900 hover:bg-indigo-50 hover:text-indigo-800'
                      } ${isClear || isBack ? 'text-sm sm:text-base' : ''}`}
                    >
                      {digit}
                    </button>
                  );
                })}
              </div>

              <p className="mt-5 text-center text-sm text-slate-500">
                Need to return? Use the button at the top left.
              </p>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
};

export default CommitteeLogin;
