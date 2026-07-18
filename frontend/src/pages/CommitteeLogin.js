import React, { useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Lock } from 'lucide-react';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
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
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="max-w-2xl mx-auto">
        <button
          data-testid="back-to-employee-select-btn"
          onClick={() => navigate('/employee-select')}
          className="mb-8 flex items-center gap-2 text-slate-600 hover:text-slate-900 text-lg font-semibold"
        >
          <ArrowLeft className="w-6 h-6" />
          Back to Employee Select
        </button>

        <div className="bg-white rounded-3xl shadow-lg border border-slate-200 p-12">
          <div className="flex items-center justify-center mb-8">
            <Lock className="w-16 h-16 text-slate-700" strokeWidth={2} />
          </div>
          <h1 className="text-4xl font-bold text-slate-900 text-center mb-4" style={{fontFamily: 'Outfit'}}>
            Committee Login
          </h1>
          <p className="text-xl text-slate-600 text-center mb-12" style={{fontFamily: 'DM Sans'}}>
            Enter your 4-digit PIN
          </p>

          {/* PIN Display */}
          <div className="flex items-center justify-center gap-4 mb-12">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="w-16 h-16 rounded-xl border-2 border-slate-300 flex items-center justify-center bg-slate-50"
              >
                {pin[i] && <div className="w-4 h-4 rounded-full bg-emerald-600"></div>}
              </div>
            ))}
          </div>

          {/* Number Pad */}
          <div className="grid grid-cols-3 gap-4 max-w-md mx-auto">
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
                className="h-20 text-2xl font-bold bg-slate-100 hover:bg-slate-200 text-slate-900 rounded-2xl active:scale-95 transition-all disabled:opacity-50"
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
