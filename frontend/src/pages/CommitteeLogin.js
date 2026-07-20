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

  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '←'];

  return (
    <div className="h-dvh overflow-y-auto bg-slate-50 p-4 sm:p-8">
      <div className="max-w-2xl mx-auto">
        <button
          data-testid="back-to-employee-select-btn"
          onClick={() => navigate('/employee-select')}
          className="mb-8 flex items-center gap-2 text-slate-600 hover:text-slate-900 text-lg font-semibold"
        >
          <ArrowLeft className="w-6 h-6" />
          Back to Employee Select
        </button>

        <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-lg sm:p-12">
          <div className="mb-5 flex items-center justify-center sm:mb-8">
            <Lock className="h-12 w-12 text-slate-700 sm:h-16 sm:w-16" strokeWidth={2} />
          </div>
          <h1 className="text-4xl font-bold text-slate-900 text-center mb-4" style={{fontFamily: 'Outfit'}}>
            Committee Login
          </h1>
          <p className="mb-6 text-center text-lg text-slate-600 sm:mb-12 sm:text-xl" style={{fontFamily: 'DM Sans'}}>
            Enter your 4-digit PIN
          </p>

          {/* PIN Display */}
          <div className="mb-7 flex items-center justify-center gap-3 sm:mb-12 sm:gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="flex h-12 w-12 items-center justify-center rounded-xl border-2 border-slate-300 bg-slate-50 sm:h-16 sm:w-16"
              >
                {pin[i] && <div className="w-4 h-4 rounded-full bg-emerald-600"></div>}
              </div>
            ))}
          </div>

          {/* Number Pad */}
          <div className="mx-auto grid max-w-md grid-cols-3 gap-3 sm:gap-4">
            {digits.map((digit) => (
              <button
                key={digit}
                data-testid={`numpad-btn-${digit}`}
                onClick={() => {
                  if (digit === 'C') {
                    setPin('');
                  } else if (digit === '←') {
                    handleBackspace();
                  } else {
                    handlePinInput(digit);
                  }
                }}
                disabled={loading}
                className="h-16 rounded-2xl bg-slate-100 text-xl font-bold text-slate-900 transition-all hover:bg-slate-200 active:scale-95 disabled:opacity-50 sm:h-20 sm:text-2xl"
              >
                {digit}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CommitteeLogin;
