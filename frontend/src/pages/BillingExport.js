import React, { useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Download, Calendar } from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const BillingExport = () => {
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleExport = async (e) => {
    e.preventDefault();
    if (!startDate || !endDate) {
      toast.error('Please select both start and end dates');
      return;
    }

    if (!window.confirm('⚠ Warning: This will reset ALL employee balances to $0.00 after export. Continue?')) {
      return;
    }

    setLoading(true);
    try {
      const response = await axios.post(
        `${API}/billing/export`,
        {
          start_date: new Date(startDate).toISOString(),
          end_date: new Date(endDate).toISOString()
        },
        {
          responseType: 'blob'
        }
      );

      // Create download link
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'Billing Export.xlsx');
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      toast.success('Billing export downloaded successfully');
      
      // Reset form
      setStartDate('');
      setEndDate('');
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Export failed');
    } finally {
      setLoading(false);
    }
  };

  const setLastFortnight = () => {
    const today = new Date();
    const twoWeeksAgo = new Date(today);
    twoWeeksAgo.setDate(today.getDate() - 14);
    setStartDate(format(twoWeeksAgo, 'yyyy-MM-dd'));
    setEndDate(format(today, 'yyyy-MM-dd'));
  };

  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="max-w-4xl mx-auto">
        <button
          onClick={() => navigate('/committee-dashboard')}
          className="mb-6 flex items-center gap-2 text-slate-600 hover:text-slate-900 text-lg font-semibold"
        >
          <ArrowLeft className="w-6 h-6" />
          Back to Dashboard
        </button>

        <div className="bg-white rounded-3xl shadow-lg border border-slate-200 p-12">
          <div className="flex items-center justify-center mb-8">
            <Download className="w-16 h-16 text-emerald-600" strokeWidth={2} />
          </div>
          <h1 className="text-5xl font-bold text-slate-900 text-center mb-4" style={{fontFamily: 'Outfit'}}>
            Billing Export
          </h1>
          <p className="text-xl text-slate-600 text-center mb-12" style={{fontFamily: 'DM Sans'}}>
            Generate Excel workbook for fortnightly billing
          </p>

          <form onSubmit={handleExport} className="space-y-8">
            <div className="grid grid-cols-2 gap-6">
              <div>
                <label className="block text-lg font-semibold text-slate-700 mb-3">
                  <Calendar className="w-5 h-5 inline-block mr-2" />
                  Start Date
                </label>
                <input
                  data-testid="billing-start-date-input"
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-lg font-semibold text-slate-700 mb-3">
                  <Calendar className="w-5 h-5 inline-block mr-2" />
                  End Date
                </label>
                <input
                  data-testid="billing-end-date-input"
                  type="date"
                  required
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={setLastFortnight}
              className="w-full h-14 border-2 border-slate-300 text-slate-700 font-semibold rounded-xl hover:bg-slate-50 active:scale-95 transition-all"
            >
              Set to Last 14 Days
            </button>

            <div className="bg-blue-50 border border-blue-200 rounded-xl p-6">
              <h3 className="font-semibold text-blue-900 mb-2">Export Information</h3>
              <ul className="text-blue-800 space-y-1 text-sm">
                <li>• Only unexported orders will be included</li>
                <li>• Orders will be grouped by employee and price</li>
                <li>• After export, orders will be marked as exported</li>
                <li>• Export will be recorded in Export History</li>
              </ul>
            </div>

            <div className="bg-amber-50 border-2 border-amber-300 rounded-xl p-6">
              <h3 className="font-bold text-amber-900 mb-2">⚠ Important: Balance Reset</h3>
              <p className="text-amber-800 text-sm">
                After the export is generated, <strong>all employee balances will be reset to $0.00</strong>.
                The system only keeps balances for the current billing period. Make sure to record all outstanding
                amounts in the master billing workbook before continuing.
              </p>
            </div>

            <button
              data-testid="generate-export-btn"
              type="submit"
              disabled={loading || !startDate || !endDate}
              className="w-full h-20 bg-emerald-600 hover:bg-emerald-700 text-white text-2xl font-bold rounded-2xl shadow-lg active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-3"
            >
              <Download className="w-8 h-8" />
              {loading ? 'Generating...' : 'Generate & Download Export'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default BillingExport;
