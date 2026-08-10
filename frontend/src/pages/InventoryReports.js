import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Package, AlertTriangle, Download, Printer, Utensils } from 'lucide-react';
import { toast } from 'sonner';
import { getPieDayHistory } from '../features/pieDay/pieDayApi';
import { buildPieDayReport } from '../features/pieDay/pieDayReportData';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const InventoryReports = () => {
  const [reportType, setReportType] = useState('current');
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [pieDayLoaded, setPieDayLoaded] = useState(false);
  const [pieDayError, setPieDayError] = useState(false);
  const [pieDayHistory, setPieDayHistory] = useState([]);
  const navigate = useNavigate();

  const loadReport = async (type) => {
    setLoading(true);
    try {
      if (type === 'current') {
        const response = await axios.get(`${API}/menu-items`);
        setData(response.data);
      } else if (type === 'low-stock') {
        const response = await axios.get(`${API}/inventory/low-stock`);
        setData(response.data);
      } else if (type === 'history') {
        const response = await axios.get(`${API}/inventory/history`);
        setData(response.data);
      } else if (type === 'pie-day') {
        setPieDayError(false);
        const history = await getPieDayHistory();
        setPieDayHistory(history);
        setData([]);
        setPieDayLoaded(true);
      }
    } catch (error) {
      console.error('Failed to load report:', error);
      if (type === 'pie-day') setPieDayError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (reportType === 'pie-day' && pieDayLoaded) return;
    loadReport(reportType);
  }, [reportType, pieDayLoaded]);

  const pieDayReport = reportType === 'pie-day' ? buildPieDayReport(pieDayHistory) : null;

  const exportLowStock = async () => {
    try {
      const response = await axios.get(`${API}/inventory/shopping-list/export`, {
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'Low Stock Report.xlsx');
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Report downloaded');
    } catch (error) {
      toast.error('Export failed');
    }
  };

  const printLowStock = () => {
    const printWindow = window.open('', '_blank');
    const now = new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' });
    printWindow.document.write(`
      <html>
        <head>
          <title>Joe Room Low Stock Report</title>
          <style>
            body { font-family: 'DM Sans', Arial, sans-serif; padding: 40px; max-width: 800px; margin: 0 auto; color: #0F172A; }
            h1 { font-size: 28px; margin-bottom: 8px; border-bottom: 3px solid #F59E0B; padding-bottom: 12px; }
            p { color: #64748B; margin-bottom: 24px; }
            table { width: 100%; border-collapse: collapse; margin-top: 20px; }
            th { background: #FEF3C7; padding: 12px; text-align: left; border-bottom: 2px solid #F59E0B; }
            td { padding: 12px; border-bottom: 1px solid #E2E8F0; }
            .checkbox { display: inline-block; width: 20px; height: 20px; border: 2px solid #94A3B8; }
            .buy { font-weight: bold; color: #059669; }
          </style>
        </head>
        <body>
          <h1>Low Stock Report</h1>
          <p>Generated on ${now} • ${data.length} items need restocking</p>
          <table>
            <thead>
              <tr>
                <th style="width:40px;"></th>
                <th>Item Name</th>
                <th>Category</th>
                <th style="text-align:center;">Ready to sell</th>
                <th style="text-align:center;">Low-stock trigger</th>
                <th style="text-align:center;">Restock target</th>
                <th style="text-align:center;">Buy Qty</th>
              </tr>
            </thead>
            <tbody>
              ${data.map(item => `
                <tr>
                  <td><span class="checkbox"></span></td>
                  <td>${item.name}</td>
                  <td>${item.category}</td>
                  <td style="text-align:center;">${item.current_stock}</td>
                  <td style="text-align:center;">${item.reorder_trigger_level ?? item.reorder_level}</td>
                  <td style="text-align:center;">${item.reorder_level}</td>
                  <td style="text-align:center;" class="buy">${item.reorder_level - item.current_stock}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </body>
      </html>
    `);
    printWindow.document.close();
    setTimeout(() => printWindow.print(), 500);
  };

  return (
    <div className="h-dvh overflow-y-auto overscroll-contain bg-slate-50 p-4 sm:p-8 [touch-action:pan-y]">
      <div className="max-w-7xl mx-auto">
        <button
          onClick={() => navigate('/committee-dashboard')}
          className="mb-6 flex items-center gap-2 text-slate-600 hover:text-slate-900 text-lg font-semibold"
        >
          <ArrowLeft className="w-6 h-6" />
          Back to Dashboard
        </button>

        <h1 className="mb-6 text-3xl font-bold text-slate-900 sm:mb-8 sm:text-5xl" style={{fontFamily: 'Outfit'}}>Inventory Reports</h1>

        {/* Report Type Selector */}
        <div className="flex gap-4 mb-6 flex-wrap justify-between">
          <div className="flex gap-4 flex-wrap">
            <button
              onClick={() => setReportType('current')}
              className={`h-14 px-8 font-semibold rounded-xl transition-all ${reportType === 'current' ? 'bg-emerald-600 text-white' : 'bg-white text-slate-700 border-2 border-slate-200'}`}
            >
              <Package className="w-5 h-5 inline-block mr-2" />
              Current Inventory
            </button>
            <button
              onClick={() => setReportType('low-stock')}
              className={`h-14 px-8 font-semibold rounded-xl transition-all ${reportType === 'low-stock' ? 'bg-amber-600 text-white' : 'bg-white text-slate-700 border-2 border-slate-200'}`}
            >
              <AlertTriangle className="w-5 h-5 inline-block mr-2" />
              Low Stock
            </button>
            <button
              onClick={() => setReportType('history')}
              className={`h-14 px-8 font-semibold rounded-xl transition-all ${reportType === 'history' ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 border-2 border-slate-200'}`}
            >
              History
            </button>
            <button
              data-testid="pie-day-items-tab"
              onClick={() => setReportType('pie-day')}
              className={`h-14 px-8 font-semibold rounded-xl transition-all ${reportType === 'pie-day' ? 'bg-amber-600 text-white' : 'bg-white text-slate-700 border-2 border-slate-200'}`}
            >
              <Utensils className="w-5 h-5 inline-block mr-2" />
              Pie Day items
            </button>
          </div>

          {reportType === 'low-stock' && data.length > 0 && (
            <div className="flex gap-3">
              <button
                data-testid="print-low-stock-btn"
                onClick={printLowStock}
                className="h-14 px-6 bg-slate-700 hover:bg-slate-800 text-white font-semibold rounded-xl active:scale-95 transition-all flex items-center gap-2"
              >
                <Printer className="w-5 h-5" />
                Print
              </button>
              <button
                data-testid="export-low-stock-btn"
                onClick={exportLowStock}
                className="h-14 px-6 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl active:scale-95 transition-all flex items-center gap-2"
              >
                <Download className="w-5 h-5" />
                Export Excel
              </button>
            </div>
          )}
        </div>

        {/* Report Content */}
        {reportType === 'pie-day' ? (
          <PieDayInventoryContent loading={loading} error={pieDayError} report={pieDayReport} retry={() => loadReport('pie-day')} />
        ) : loading ? (
          <div className="text-center py-20 text-xl text-slate-500">Loading report...</div>
        ) : data.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center">
            <p className="text-xl text-slate-500">No data available</p>
          </div>
        ) : (
          <>
            <div className="space-y-3 md:hidden">
              {(reportType === 'current' || reportType === 'low-stock') && data.map((item) => (
                <div key={item.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="font-bold text-slate-900">{item.name}</div>
                  <div className="mt-1 text-sm text-slate-500">{item.category}</div>
                  <div className="mt-3 grid grid-cols-2 gap-2 text-center text-sm font-semibold"><div className={`rounded-xl p-2 ${item.current_stock <= (item.reorder_trigger_level ?? item.reorder_level) ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-800'}`}><div className="text-xs font-medium">Ready to sell</div>{item.current_stock}</div><div className="rounded-xl bg-sky-50 p-2 text-sky-800"><div className="text-xs font-medium">Storage</div>{item.storage_stock || 0}</div></div><div className="mt-3 text-sm text-slate-500">Flag at {item.reorder_trigger_level ?? item.reorder_level}; restock ready-to-sell stock to {item.reorder_level}</div>
                </div>
              ))}
              {reportType === 'history' && data.map((record) => (
                <div key={record.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="font-bold text-slate-900">{record.menu_item_name}</div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-medium text-slate-700">{record.action}</span><span className={`rounded-full px-3 py-1 text-sm font-medium ${record.stock_location === 'storage' ? 'bg-sky-100 text-sky-800' : 'bg-emerald-100 text-emerald-800'}`}>{record.stock_location === 'storage' ? 'Storage' : 'Ready to sell'}</span><span className={`font-bold ${record.quantity_change > 0 ? 'text-green-600' : 'text-red-600'}`}>{record.quantity_change > 0 ? '+' : ''}{record.quantity_change}</span></div>
                  {record.reason && <div className="mt-2 text-sm text-slate-500">{record.reason}</div>}
                </div>
              ))}
            </div>
            <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:block">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    {(reportType === 'current' || reportType === 'low-stock') && (
                      <>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Item Name</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Category</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Ready to sell</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Storage</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Low-stock trigger</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Restock target</th>
                      </>
                    )}
                    {reportType === 'history' && (
                      <>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Item</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Action</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Location</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Change</th>
                        <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Reason</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(reportType === 'current' || reportType === 'low-stock') && data.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="px-6 py-4 text-slate-900 font-medium">{item.name}</td>
                      <td className="px-6 py-4 text-slate-600">{item.category}</td>
                      <td className="px-6 py-4">
                        <span className={`font-semibold ${item.current_stock <= (item.reorder_trigger_level ?? item.reorder_level) ? 'text-red-600' : 'text-slate-900'}`}>
                          {item.current_stock}
                        </span>
                      </td>
                      <td className="px-6 py-4 font-semibold text-sky-800">{item.storage_stock || 0}</td>
                      <td className="px-6 py-4 font-semibold text-amber-700">{item.reorder_trigger_level ?? item.reorder_level}</td>
                      <td className="px-6 py-4 text-slate-600">{item.reorder_level}</td>
                    </tr>
                  ))}
                  {reportType === 'history' && data.map((record) => (
                    <tr key={record.id} className="hover:bg-slate-50">
                      <td className="px-6 py-4 text-slate-900 font-medium">{record.menu_item_name}</td>
                      <td className="px-6 py-4">
                        <span className={`px-3 py-1 rounded-full text-sm font-medium ${
                          record.action === 'sale' ? 'bg-red-100 text-red-700' :
                          record.action === 'restock' ? 'bg-green-100 text-green-700' :
                          'bg-blue-100 text-blue-700'
                        }`}>
                          {record.action}
                        </span>
                      </td>
                      <td className="px-6 py-4"><span className={`rounded-full px-3 py-1 text-sm font-medium ${record.stock_location === 'storage' ? 'bg-sky-100 text-sky-800' : 'bg-emerald-100 text-emerald-800'}`}>{record.stock_location === 'storage' ? 'Storage' : 'Ready to sell'}</span></td>
                      <td className="px-6 py-4">
                        <span className={`font-semibold ${record.quantity_change > 0 ? 'text-green-600' : 'text-red-600'}`}>
                          {record.quantity_change > 0 ? '+' : ''}{record.quantity_change}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-slate-600">{record.reason}</td>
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

const money = (value) => Number(value || 0).toFixed(2);

const PieDayInventoryContent = ({ loading, error, report, retry }) => {
  if (loading && !report?.events?.length) return <div data-testid="pie-day-inventory-report" className="text-center py-20 text-xl text-slate-500">Loading Pie Day items...</div>;
  if (error && !report?.events?.length) return <div data-testid="pie-day-inventory-report" className="rounded-2xl border border-amber-200 bg-amber-50 p-12 text-center"><p className="text-xl font-semibold text-amber-900">Pie Day history could not be loaded.</p><button type="button" onClick={retry} className="mt-4 min-h-11 rounded-xl bg-amber-600 px-5 font-bold text-white">Try again</button></div>;
  const items = report?.items || [];
  return <section data-testid="pie-day-inventory-report" className="space-y-5">
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 shadow-sm"><h2 className="text-2xl font-bold text-amber-950">Pie Day items</h2><p className="mt-1 text-sm text-amber-900"><strong>External bakery quantities — not JoeRoom stock.</strong> These values are supplied by the bakery and do not affect low-stock or restocking reports.</p><button type="button" onClick={retry} disabled={loading} className="mt-4 min-h-11 rounded-xl border border-amber-300 bg-white px-4 font-bold text-amber-900 disabled:opacity-50">{loading ? 'Refreshing...' : 'Refresh Pie Day history'}</button></div>
    <div className="grid gap-3 sm:grid-cols-3"><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-sm font-semibold uppercase tracking-wide text-slate-500">Events</p><p className="mt-2 text-3xl font-bold text-amber-700">{report?.events?.length || 0}</p></div><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-sm font-semibold uppercase tracking-wide text-slate-500">Bakery items</p><p className="mt-2 text-3xl font-bold text-amber-700">{items.length}</p></div><div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><p className="text-sm font-semibold uppercase tracking-wide text-slate-500">Net bakery value</p><p className="mt-2 text-3xl font-bold text-emerald-700">${money(report?.totals?.net_sales)}</p></div></div>
    {items.length ? <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="overflow-x-auto"><table className="w-full min-w-[620px]"><thead className="border-b border-slate-200 bg-slate-50"><tr><th className="px-6 py-4 text-left text-sm font-bold uppercase text-slate-700">Bakery item</th><th className="px-6 py-4 text-right text-sm font-bold uppercase text-slate-700">Quantity supplied</th><th className="px-6 py-4 text-right text-sm font-bold uppercase text-slate-700">Value</th><th className="px-6 py-4 text-left text-sm font-bold uppercase text-slate-700">Latest event</th></tr></thead><tbody className="divide-y divide-slate-200">{items.map((item) => <tr key={item.item_id || item.item_name}><td className="px-6 py-4 font-semibold text-slate-900">{item.item_name}</td><td className="px-6 py-4 text-right font-bold text-amber-800">{item.quantity}</td><td className="px-6 py-4 text-right font-bold text-emerald-700">${money(item.value)}</td><td className="px-6 py-4 text-slate-600">{item.last_event_date || '—'}</td></tr>)}</tbody></table></div></div> : <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">No finalized Pie Day items yet.</div>}
  </section>;
};

export default InventoryReports;
