import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Calendar, FileText } from 'lucide-react';
import { format } from 'date-fns';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const ExportHistory = () => {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    loadHistory();
  }, []);

  const loadHistory = async () => {
    try {
      const response = await axios.get(`${API}/billing/history`);
      setHistory(response.data);
    } catch (error) {
      console.error('Failed to load export history:', error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="max-w-7xl mx-auto">
        <button
          onClick={() => navigate('/committee-dashboard')}
          className="mb-6 flex items-center gap-2 text-slate-600 hover:text-slate-900 text-lg font-semibold"
        >
          <ArrowLeft className="w-6 h-6" />
          Back to Dashboard
        </button>

        <h1 className="text-5xl font-bold text-slate-900 mb-8" style={{fontFamily: 'Outfit'}}>Export History</h1>

        {loading ? (
          <div className="text-center py-20 text-xl text-slate-500">Loading history...</div>
        ) : history.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
            <FileText className="w-16 h-16 text-slate-300 mx-auto mb-4" />
            <p className="text-xl text-slate-500">No exports yet</p>
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Export Date</th>
                    <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Period Start</th>
                    <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Period End</th>
                    <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Total Orders</th>
                    <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Total Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {history.map(record => (
                    <tr key={record.id} className="hover:bg-slate-50">
                      <td className="px-6 py-4 text-slate-900 font-medium">
                        {format(new Date(record.export_date), 'MMM d, yyyy h:mm a')}
                      </td>
                      <td className="px-6 py-4 text-slate-600">
                        {format(new Date(record.start_date), 'MMM d, yyyy')}
                      </td>
                      <td className="px-6 py-4 text-slate-600">
                        {format(new Date(record.end_date), 'MMM d, yyyy')}
                      </td>
                      <td className="px-6 py-4 text-slate-900 font-semibold">{record.total_orders}</td>
                      <td className="px-6 py-4 text-emerald-600 font-bold">${record.total_amount.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ExportHistory;
