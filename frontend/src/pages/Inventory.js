import React, { useState, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Plus, Minus, Package, AlertTriangle, Download, Printer, Check, X } from 'lucide-react';
import { toast } from 'sonner';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const Inventory = () => {
  const [menuItems, setMenuItems] = useState([]);
  const [lowStockItems, setLowStockItems] = useState([]);
  const [shoppingList, setShoppingList] = useState([]);
  const [activeTab, setActiveTab] = useState('all');
  // Track delta as string per item to allow easy typing including negative values
  const [deltaInputs, setDeltaInputs] = useState({}); // itemId -> string like "-5" or "12"
  const [savingIds, setSavingIds] = useState(new Set());
  const [showReasonModal, setShowReasonModal] = useState(null);
  const [reasonInput, setReasonInput] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const [itemsRes, lowStockRes, shoppingRes] = await Promise.all([
        axios.get(`${API}/menu-items`),
        axios.get(`${API}/inventory/low-stock`),
        axios.get(`${API}/inventory/shopping-list`)
      ]);
      setMenuItems(itemsRes.data);
      setLowStockItems(lowStockRes.data);
      setShoppingList(shoppingRes.data);
    } catch (error) {
      toast.error('Failed to load inventory');
    }
  };

  const getDelta = (itemId) => {
    const val = deltaInputs[itemId];
    if (val === undefined || val === '' || val === '-') return 0;
    const n = parseInt(val);
    return isNaN(n) ? 0 : n;
  };

  const setInputValue = (itemId, value) => {
    setDeltaInputs(prev => ({ ...prev, [itemId]: value }));
  };

  const incrementDelta = (itemId, amount) => {
    const current = getDelta(itemId);
    const newDelta = current + amount;
    setInputValue(itemId, newDelta === 0 ? '' : newDelta.toString());
  };

  const commitAdjustment = async (itemId, reason = '') => {
    const delta = getDelta(itemId);
    if (delta === 0) return;

    setSavingIds(prev => new Set(prev).add(itemId));
    try {
      await axios.post(`${API}/inventory/adjust`, {
        menu_item_id: itemId,
        quantity_change: delta,
        reason: reason
      });
      toast.success(`Stock ${delta > 0 ? 'added' : 'adjusted'}: ${delta > 0 ? '+' : ''}${delta}`);
      setDeltaInputs(prev => {
        const newState = { ...prev };
        delete newState[itemId];
        return newState;
      });
      loadData();
    } catch (error) {
      toast.error('Failed to adjust stock');
    } finally {
      setSavingIds(prev => {
        const newSet = new Set(prev);
        newSet.delete(itemId);
        return newSet;
      });
      setShowReasonModal(null);
      setReasonInput('');
    }
  };

  const openReasonModal = (itemId) => {
    setShowReasonModal(itemId);
    setReasonInput('');
  };

  const cancelAdjustment = (itemId) => {
    setDeltaInputs(prev => {
      const newState = { ...prev };
      delete newState[itemId];
      return newState;
    });
  };

  const exportShoppingList = async () => {
    try {
      const response = await axios.get(`${API}/inventory/shopping-list/export`, {
        responseType: 'blob'
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'Shopping List.xlsx');
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Shopping list downloaded');
    } catch (error) {
      toast.error(error.response?.status === 404 ? 'No low stock items to export' : 'Export failed');
    }
  };

  const printShoppingList = () => {
    const printWindow = window.open('', '_blank');
    const now = new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' });
    const rows = shoppingList.map(item => `
      <tr>
        <td>${item.name}</td>
        <td style="text-align:center;">${item.current_stock}</td>
        <td style="text-align:center;">${item.reorder_level}</td>
        <td style="text-align:center;font-weight:bold;">${item.suggested_quantity}</td>
      </tr>
    `).join('');

    printWindow.document.write(`
      <html>
        <head>
          <title>Joe Room Shopping List</title>
          <style>
            body { font-family: 'DM Sans', Arial, sans-serif; padding: 40px; max-width: 800px; margin: 0 auto; color: #0F172A; }
            h1 { font-size: 28px; margin-bottom: 8px; border-bottom: 3px solid #059669; padding-bottom: 12px; }
            p { color: #64748B; margin-bottom: 24px; }
            table { width: 100%; border-collapse: collapse; margin-top: 20px; }
            th { background: #F1F5F9; padding: 12px; text-align: left; border-bottom: 2px solid #CBD5E1; }
            td { padding: 12px; border-bottom: 1px solid #E2E8F0; }
            .checkbox { display: inline-block; width: 20px; height: 20px; border: 2px solid #94A3B8; margin-right: 8px; vertical-align: middle; }
            .footer { margin-top: 40px; padding-top: 20px; border-top: 1px solid #E2E8F0; color: #64748B; font-size: 12px; }
          </style>
        </head>
        <body>
          <h1>Joe Room Shopping List</h1>
          <p>Generated on ${now} • ${shoppingList.length} items to restock</p>
          <table>
            <thead>
              <tr>
                <th style="width:40px;"></th>
                <th>Item Name</th>
                <th style="text-align:center;">Current</th>
                <th style="text-align:center;">Reorder Level</th>
                <th style="text-align:center;">Buy Qty</th>
              </tr>
            </thead>
            <tbody>
              ${shoppingList.map(item => `
                <tr>
                  <td><span class="checkbox"></span></td>
                  <td>${item.name}</td>
                  <td style="text-align:center;">${item.current_stock}</td>
                  <td style="text-align:center;">${item.reorder_level}</td>
                  <td style="text-align:center;font-weight:bold;">${item.suggested_quantity}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          <div class="footer">Joe Room Manager • Print and take to the shops</div>
        </body>
      </html>
    `);
    printWindow.document.close();
    setTimeout(() => printWindow.print(), 500);
  };

  const displayItems = activeTab === 'low-stock' ? lowStockItems : menuItems;

  // Render helpers deliberately return elements instead of nested components.
  // Nested component definitions are recreated on every Inventory render, which
  // remounts the adjustment input and causes it to lose focus after one digit.
  const renderStockRow = (item) => {
    const inputValue = deltaInputs[item.id] ?? '';
    const delta = getDelta(item.id);
    const projectedStock = item.current_stock + delta;
    const isSaving = savingIds.has(item.id);
    const hasPending = delta !== 0;
    const isLow = item.current_stock < item.reorder_level;

    return (
      <tr key={item.id} className={`hover:bg-slate-50 ${hasPending ? 'bg-emerald-50/50' : ''}`}>
        <td className="px-6 py-4">
          <div className="text-slate-900 font-medium">{item.name}</div>
          <div className="text-sm text-slate-500">{item.category}</div>
        </td>
        <td className="px-6 py-4">
          <div className="flex items-center gap-3">
            <div className={`min-w-[80px] text-center px-4 py-2 rounded-xl font-bold text-2xl ${
              hasPending
                ? projectedStock < item.reorder_level
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-emerald-100 text-emerald-800'
                : isLow ? 'bg-red-50 text-red-700' : 'bg-slate-50 text-slate-900'
            }`}>
              {projectedStock}
              {hasPending && (
                <div className="text-xs font-medium">
                  ({delta > 0 ? '+' : ''}{delta})
                </div>
              )}
            </div>
            <button
              data-testid={`stock-decrease-${item.id}`}
              onClick={() => incrementDelta(item.id, -1)}
              disabled={isSaving}
              className="w-14 h-14 flex items-center justify-center bg-red-100 hover:bg-red-200 text-red-700 rounded-xl active:scale-95 transition-all disabled:opacity-50"
            >
              <Minus className="w-6 h-6" strokeWidth={3} />
            </button>
            <input
              data-testid={`stock-delta-input-${item.id}`}
              type="text"
              inputMode="numeric"
              pattern="-?[0-9]*"
              placeholder="0"
              value={inputValue}
              onChange={(e) => {
                const val = e.target.value;
                // Allow empty, minus alone, or valid integer (with optional minus)
                if (val === '' || val === '-' || /^-?\d+$/.test(val)) {
                  setInputValue(item.id, val);
                }
              }}
              className="w-24 h-14 px-2 text-center border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500 text-xl font-semibold"
            />
            <button
              data-testid={`stock-increase-${item.id}`}
              onClick={() => incrementDelta(item.id, 1)}
              disabled={isSaving}
              className="w-14 h-14 flex items-center justify-center bg-emerald-100 hover:bg-emerald-200 text-emerald-700 rounded-xl active:scale-95 transition-all disabled:opacity-50"
            >
              <Plus className="w-6 h-6" strokeWidth={3} />
            </button>
          </div>
        </td>
        <td className="px-6 py-4 text-slate-600">{item.reorder_level}</td>
        <td className="px-6 py-4 text-right">
          {hasPending ? (
            <div className="flex items-center justify-end gap-2">
              <button
                data-testid={`stock-cancel-${item.id}`}
                onClick={() => cancelAdjustment(item.id)}
                className="w-11 h-11 flex items-center justify-center bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg active:scale-95"
              >
                <X className="w-5 h-5" />
              </button>
              <button
                data-testid={`stock-save-quick-${item.id}`}
                onClick={() => commitAdjustment(item.id)}
                disabled={isSaving}
                className="h-11 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg active:scale-95 flex items-center gap-2 disabled:opacity-50"
              >
                <Check className="w-5 h-5" />
                Save
              </button>
              <button
                data-testid={`stock-save-with-reason-${item.id}`}
                onClick={() => openReasonModal(item.id)}
                disabled={isSaving}
                className="h-11 px-3 border-2 border-slate-300 hover:border-slate-400 text-slate-700 font-medium rounded-lg active:scale-95 text-sm disabled:opacity-50"
              >
                + Note
              </button>
            </div>
          ) : (
            <span className="text-slate-400 text-sm">No changes</span>
          )}
        </td>
      </tr>
    );
  };

  const renderStockCard = (item) => {
    const inputValue = deltaInputs[item.id] ?? '';
    const delta = getDelta(item.id);
    const projectedStock = item.current_stock + delta;
    const isSaving = savingIds.has(item.id);
    const hasPending = delta !== 0;
    const isLow = item.current_stock < item.reorder_level;

    return (
      <div key={item.id} className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${hasPending ? 'ring-2 ring-emerald-200' : ''}`}>
        <div className="flex items-start justify-between gap-3"><div><div className="font-bold text-slate-900">{item.name}</div><div className="text-sm text-slate-500">{item.category}</div></div><div className="text-right text-sm text-slate-500">Reorder at <span className="font-bold text-slate-900">{item.reorder_level}</span></div></div>
        <div className="mt-4 flex items-center justify-between gap-2"><div className={`min-w-[70px] rounded-xl px-3 py-2 text-center text-xl font-bold ${hasPending ? projectedStock < item.reorder_level ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800' : isLow ? 'bg-red-50 text-red-700' : 'bg-slate-50 text-slate-900'}`}>{projectedStock}{hasPending && <div className="text-xs font-medium">({delta > 0 ? '+' : ''}{delta})</div>}</div><button data-testid={`stock-decrease-${item.id}`} onClick={() => incrementDelta(item.id, -1)} disabled={isSaving} className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-100 text-red-700 disabled:opacity-50"><Minus className="h-5 w-5" strokeWidth={3} /></button><input data-testid={`stock-delta-input-${item.id}`} type="text" inputMode="numeric" pattern="-?[0-9]*" placeholder="0" value={inputValue} onChange={(e) => { const val = e.target.value; if (val === '' || val === '-' || /^-?\d+$/.test(val)) setInputValue(item.id, val); }} className="h-12 w-20 rounded-xl border-2 border-slate-300 text-center font-semibold focus:border-emerald-500 focus:outline-none" /><button data-testid={`stock-increase-${item.id}`} onClick={() => incrementDelta(item.id, 1)} disabled={isSaving} className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 disabled:opacity-50"><Plus className="h-5 w-5" strokeWidth={3} /></button></div>
        {hasPending ? <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3"><button data-testid={`stock-cancel-${item.id}`} onClick={() => cancelAdjustment(item.id)} className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-200 text-slate-700"><X className="h-5 w-5" /></button><button data-testid={`stock-save-quick-${item.id}`} onClick={() => commitAdjustment(item.id)} disabled={isSaving} className="flex h-10 items-center gap-2 rounded-lg bg-emerald-600 px-4 font-semibold text-white disabled:opacity-50"><Check className="h-5 w-5" />Save</button><button data-testid={`stock-save-with-reason-${item.id}`} onClick={() => openReasonModal(item.id)} disabled={isSaving} className="h-10 rounded-lg border-2 border-slate-300 px-3 text-sm font-medium text-slate-700 disabled:opacity-50">+ Note</button></div> : <div className="mt-3 text-right text-sm text-slate-400">No changes</div>}
      </div>
    );
  };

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

        <div className="mb-6 flex items-center justify-between sm:mb-8">
          <h1 className="text-3xl font-bold text-slate-900 sm:text-5xl" style={{fontFamily: 'Outfit'}}>Inventory Management</h1>
        </div>

        {/* Tabs */}
        <div className="mb-6 flex flex-wrap gap-2 sm:gap-4">
          <button
            data-testid="tab-all-items"
            onClick={() => setActiveTab('all')}
            className={`h-12 px-4 text-sm font-semibold rounded-xl transition-all sm:h-14 sm:px-8 sm:text-base ${activeTab === 'all' ? 'bg-emerald-600 text-white' : 'bg-white text-slate-700 border-2 border-slate-200'}`}
          >
            <Package className="w-5 h-5 inline-block mr-2" />
            All Items ({menuItems.length})
          </button>
          <button
            data-testid="tab-low-stock"
            onClick={() => setActiveTab('low-stock')}
            className={`h-12 px-4 text-sm font-semibold rounded-xl transition-all sm:h-14 sm:px-8 sm:text-base ${activeTab === 'low-stock' ? 'bg-amber-600 text-white' : 'bg-white text-slate-700 border-2 border-slate-200'}`}
          >
            <AlertTriangle className="w-5 h-5 inline-block mr-2" />
            Low Stock ({lowStockItems.length})
          </button>
          <button
            data-testid="tab-shopping-list"
            onClick={() => setActiveTab('shopping-list')}
            className={`h-12 px-4 text-sm font-semibold rounded-xl transition-all sm:h-14 sm:px-8 sm:text-base ${activeTab === 'shopping-list' ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 border-2 border-slate-200'}`}
          >
            Shopping List ({shoppingList.length})
          </button>
        </div>

        {/* Content */}
        {activeTab === 'shopping-list' ? (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-8">
            <div className="flex items-center justify-between mb-6 flex-wrap gap-4">
              <h2 className="text-3xl font-bold text-slate-900" style={{fontFamily: 'Outfit'}}>Shopping List</h2>
              <div className="flex gap-3">
                <button
                  data-testid="print-shopping-list-btn"
                  onClick={printShoppingList}
                  disabled={shoppingList.length === 0}
                  className="h-12 px-6 bg-slate-700 hover:bg-slate-800 text-white font-semibold rounded-xl active:scale-95 transition-all flex items-center gap-2 disabled:opacity-50"
                >
                  <Printer className="w-5 h-5" />
                  Print
                </button>
                <button
                  data-testid="export-shopping-list-btn"
                  onClick={exportShoppingList}
                  disabled={shoppingList.length === 0}
                  className="h-12 px-6 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl active:scale-95 transition-all flex items-center gap-2 disabled:opacity-50"
                >
                  <Download className="w-5 h-5" />
                  Export Excel
                </button>
              </div>
            </div>
            {shoppingList.length === 0 ? (
              <p className="text-xl text-slate-500 text-center py-12">No items need restocking</p>
            ) : (
              <div className="space-y-3">
                {shoppingList.map((item, index) => (
                  <div key={index} className="flex items-center justify-between p-4 bg-slate-50 rounded-xl border border-slate-200">
                    <div className="flex-1">
                      <div className="text-xl font-semibold text-slate-900">{item.name}</div>
                      <div className="text-slate-600 text-sm">Current: {item.current_stock} • Reorder Level: {item.reorder_level}</div>
                    </div>
                    <div className="text-2xl font-bold text-emerald-600">
                      Buy {item.suggested_quantity}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <>
          <div className="space-y-3 md:hidden">
            <div className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800"><strong>Quick Restock:</strong> Enter a positive or negative number, then tap Save.</div>
            {displayItems.map(renderStockCard)}
          </div>
          <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:block">
            <div className="p-4 bg-blue-50 border-b border-blue-100 text-sm text-blue-800">
              <strong>Quick Restock:</strong> Type the amount to add (e.g., <code className="bg-white px-2 py-0.5 rounded">12</code>) or remove (e.g., <code className="bg-white px-2 py-0.5 rounded">-30</code>) directly, or use +/− buttons for one-at-a-time changes. Click Save to commit.
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Item</th>
                    <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Stock Adjustment</th>
                    <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Reorder Level</th>
                    <th className="px-6 py-4 text-right text-sm font-bold text-slate-700 uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {displayItems.map(renderStockRow)}
                </tbody>
              </table>
            </div>
          </div>
          </>
        )}
      </div>

      {/* Reason Modal (Optional) */}
      {showReasonModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-8 z-50">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-8">
            <h2 className="text-2xl font-bold text-slate-900 mb-4" style={{fontFamily: 'Outfit'}}>
              Add a Note (Optional)
            </h2>
            <p className="text-slate-600 mb-6">
              Add a reason for this adjustment (e.g., "Damaged", "Correction after audit"). You can leave it blank.
            </p>
            <input
              data-testid="reason-modal-input"
              type="text"
              placeholder="Reason (optional)"
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
              autoFocus
              className="w-full h-14 px-4 border-2 border-slate-300 rounded-xl focus:outline-none focus:border-emerald-500 mb-6"
            />
            <div className="flex gap-3">
              <button
                onClick={() => { setShowReasonModal(null); setReasonInput(''); }}
                className="flex-1 h-14 border-2 border-slate-300 text-slate-700 font-semibold rounded-xl active:scale-95"
              >
                Cancel
              </button>
              <button
                data-testid="reason-modal-save-btn"
                onClick={() => commitAdjustment(showReasonModal, reasonInput)}
                className="flex-1 h-14 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl active:scale-95"
              >
                Save Adjustment
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Inventory;
