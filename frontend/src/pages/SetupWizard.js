import React, { useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { CheckCircle } from 'lucide-react';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const SetupWizard = ({ onSetupComplete }) => {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const handlePinInput = (value, setter) => {
    if (value.length <= 4 && /^\d*$/.test(value)) {
      setter(value);
      setError('');
    }
  };
  
  const handleSubmit = async () => {
    if (pin.length !== 4) {
      setError('PIN must be 4 digits');
      return;
    }
    if (pin !== confirmPin) {
      setError('PINs do not match');
      return;
    }

    setLoading(true);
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
    <div className="h-dvh overflow-y-auto bg-slate-50 p-4 sm:flex sm:items-center sm:justify-center sm:p-8">
      <div className="mx-auto w-full max-w-2xl rounded-3xl border border-slate-200 bg-white p-6 shadow-lg sm:p-12">
        <div className="flex items-center justify-center mb-8">
          <CheckCircle className="w-16 h-16 text-emerald-600" strokeWidth={2} />
        </div>
        <h1 className="text-4xl sm:text-5xl font-bold text-slate-900 text-center mb-4" style={{fontFamily: 'Outfit'}}>
          Welcome to Joe Room Manager
        </h1>
        <p className="text-xl text-slate-600 text-center mb-12" style={{fontFamily: 'DM Sans'}}>
          Let's set up your committee access PIN
        </p>

        <div className="space-y-8">
          <div>
            <label className="block text-lg font-semibold text-slate-700 mb-3">Committee PIN (4 digits)</label>
            <input
              data-testid="setup-pin-input"
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={pin}
              onChange={(e) => handlePinInput(e.target.value, setPin)}
              className="w-full h-20 text-3xl text-center font-bold border-2 border-slate-300 rounded-2xl focus:outline-none focus:border-emerald-500 tracking-widest"
              placeholder="••••"
            />
          </div>

          <div>
            <label className="block text-lg font-semibold text-slate-700 mb-3">Confirm PIN</label>
            <input
              data-testid="setup-confirm-pin-input"
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={confirmPin}
              onChange={(e) => handlePinInput(e.target.value, setConfirmPin)}
              className="w-full h-20 text-3xl text-center font-bold border-2 border-slate-300 rounded-2xl focus:outline-none focus:border-emerald-500 tracking-widest"
              placeholder="••••"
            />
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-6 py-4 rounded-xl text-center">
              {error}
            </div>
          )}

          <button
            data-testid="setup-submit-btn"
            onClick={handleSubmit}
            disabled={loading || pin.length !== 4 || confirmPin.length !== 4}
            className="w-full h-20 bg-emerald-600 hover:bg-emerald-700 text-white text-2xl font-bold rounded-2xl shadow-lg active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? 'Setting up...' : 'Complete Setup'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SetupWizard;
