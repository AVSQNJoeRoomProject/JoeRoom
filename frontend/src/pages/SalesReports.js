import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const SalesReports = () => {
  const [reportType, setReportType] = useState('by-employee');
  const [data, setData] = useState([]);
  const [dataType, setDataType] = useState(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const loadReport = async (type) => {
    setLoading(true);
    setData([]);
    setDataType(null);
    try {
      let endpoint = `${API}/reports/sales/${type}`;
      const response = await axios.get(endpoint);
      setData(response.data);
      setDataType(type);
    } catch (error) {
      toast.error('Failed to load report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport(reportType);
  }, [reportType]);

  const tabs = [
    { id: 'by-employee', label: 'By Employee', icon: null },
    { id: 'by-item', label: 'By Item', icon: null },
    { id: 'by-category', label: 'By Category', icon: null },
    { id: 'popular-items', label: 'Popular Items', icon: TrendingUp }
  ];

  return (
    <div className="h-dvh overflow-y-auto bg-slate-50 p-4 sm:p-8">
      <div className="max-w-7xl mx-auto">
        <button
          onClick={() => navigate('/committee-dashboard')}
          className="mb-6 flex items-center gap-2 text-slate-600 hover:text-slate-900 text-lg font-semibold"
        >
          <ArrowLeft className="w-6 h-6" />
          Back to Dashboard
        </button>

        <h1 className="mb-6 text-3xl font-bold text-slate-900 sm:mb-8 sm:text-5xl" style={{fontFamily: 'Outfit'}}>Sales Reports</h1>

        {/* Report Type Selector */}
        <div className="flex gap-4 mb-6 flex-wrap">
          {tabs.map(tab => (
            <button
              key={tab.id}
              data-testid={`report-tab-${tab.id}`}
              onClick={() => setReportType(tab.id)}
              className={`h-14 px-8 font-semibold rounded-xl transition-all flex items-center gap-2 ${reportType === tab.id ? 'bg-emerald-600 text-white' : 'bg-white text-slate-700 border-2 border-slate-200'}`}
            >
              {tab.icon && <tab.icon className="w-5 h-5" />}
              {tab.label}
            </button>
          ))}
        </div>

        {/* Report Content */}
        {loading ? (
          <div className="text-center py-20 text-xl text-slate-500">Loading report...</div>
        ) : data.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
            <p className="text-xl text-slate-500">No data available</p>
          </div>
        ) : (
          <>
            <div className="space-y-3 md:hidden">
              {dataType === reportType && reportType === 'by-employee' && data.map((row, i) => (
                <div key={i} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="font-bold text-slate-900">{row.employee_name}</div>
                  <div className="mt-1 text-sm text-slate-500">{format(new Date(row.order_date), 'MMM d, yyyy h:mm a')}</div>
                  <div className="mt-3 text-xl font-bold text-emerald-600">${row.total_amount.toFixed(2)}</div>
                </div>
              ))}
              {dataType === reportType && reportType === 'by-item' && data.map((row, i) => (
                <div key={i} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="font-bold text-slate-900">{row.item_name}</div>
                  <div className="mt-1 text-sm text-slate-600">{row.employee_name} · {format(new Date(row.order_date), 'MMM d, yyyy h:mm a')}</div>
                  <div className="mt-3 flex justify-between"><span>{row.quantity} sold</span><span className="font-bold text-emerald-600">${row.revenue.toFixed(2)}</span></div>
                </div>
              ))}
              {dataType === reportType && reportType === 'by-category' && data.map((row, i) => (
                <div key={i} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="font-bold text-slate-900">{row.category}</div>
                  <div className="mt-3 flex justify-between text-sm"><span>{row.total_quantity} items</span><span className="text-lg font-bold text-emerald-600">${row.total_revenue.toFixed(2)}</span></div>
                </div>
              ))}
              {dataType === reportType && reportType === 'popular-items' && data.map((row, i) => (
                <div key={i} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 font-bold text-slate-700">{i + 1}</span>
                  <div className="min-w-0 flex-1"><div className="truncate font-bold text-slate-900">{row.item_name}</div><div className="text-sm text-slate-500">{row.order_count} orders · {row.total_quantity} items</div></div>
                  <div className="font-bold text-emerald-600">${row.total_revenue.toFixed(2)}</div>
                </div>
              ))}
            </div>
            <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:block">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    {reportType === 'by-employee' && (
                      <>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Date</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Employee</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Amount</th>
                      </>
                    )}
                    {reportType === 'by-item' && (
                      <>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Date</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Item</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Employee</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Qty</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Revenue</th>
                      </>
                    )}
                    {reportType === 'by-category' && (
                      <>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Category</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Total Quantity</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Total Revenue</th>
                      </>
                    )}
                    {reportType === 'popular-items' && (
                      <>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Rank</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Item</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Times Ordered</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Total Quantity</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Total Revenue</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {dataType === reportType && reportType === 'by-employee' && data.map((row, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="px-6 py-4 text-slate-600">{format(new Date(row.order_date), 'MMM d, yyyy h:mm a')}</td>
                      <td className="px-6 py-4 text-slate-900 font-medium">{row.employee_name}</td>
                      <td className="px-6 py-4 text-emerald-600 font-bold">${row.total_amount.toFixed(2)}</td>
                    </tr>
                  ))}
                  {dataType === reportType && reportType === 'by-item' && data.map((row, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="px-6 py-4 text-slate-600">{format(new Date(row.order_date), 'MMM d, yyyy h:mm a')}</td>
                      <td className="px-6 py-4 text-slate-900 font-medium">{row.item_name}</td>
                      <td className="px-6 py-4 text-slate-700">{row.employee_name}</td>
                      <td className="px-6 py-4 text-slate-900">{row.quantity}</td>
                      <td className="px-6 py-4 text-emerald-600 font-bold">${row.revenue.toFixed(2)}</td>
                    </tr>
                  ))}
                  {dataType === reportType && reportType === 'by-category' && data.map((row, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="px-6 py-4 text-slate-900 font-medium">{row.category}</td>
                      <td className="px-6 py-4 text-slate-900">{row.total_quantity}</td>
                      <td className="px-6 py-4 text-emerald-600 font-bold">${row.total_revenue.toFixed(2)}</td>
                    </tr>
                  ))}
                  {dataType === reportType && reportType === 'popular-items' && data.map((row, i) => (
                    <tr key={i} className="hover:bg-slate-50">
                      <td className="px-6 py-4">
                        <span className={`inline-flex items-center justify-center w-8 h-8 rounded-full font-bold ${i === 0 ? 'bg-yellow-100 text-yellow-700' : i === 1 ? 'bg-slate-200 text-slate-700' : i === 2 ? 'bg-orange-100 text-orange-700' : 'bg-slate-100 text-slate-600'}`}>
                          {i + 1}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-slate-900 font-medium">{row.item_name}</td>
                      <td className="px-6 py-4 text-slate-900">{row.order_count}</td>
                      <td className="px-6 py-4 text-slate-900 font-semibold">{row.total_quantity}</td>
                      <td className="px-6 py-4 text-emerald-600 font-bold">${row.total_revenue.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default SalesReports;
