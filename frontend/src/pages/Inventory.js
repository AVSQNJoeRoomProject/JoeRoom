import React, { useState, useEffect, useMemo } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Plus, Minus, Package, AlertTriangle, Download, Printer, Check, X, ArrowRightLeft, Store, Warehouse, Search, SlidersHorizontal, ClipboardList } from 'lucide-react';
import { toast } from 'sonner';
import TouchNumberInput from '../components/ui/TouchNumberInput';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const Inventory = () => {
  const [menuItems, setMenuItems] = useState([]);
  const [lowStockItems, setLowStockItems] = useState([]);
  const [shoppingList, setShoppingList] = useState([]);
  const [activeTab, setActiveTab] = useState('all');
  const [stockLocation, setStockLocation] = useState('ready');
  const [inventoryQuery, setInventoryQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('active');
  const [stockFilter, setStockFilter] = useState('all');
  const [inventorySort, setInventorySort] = useState('name');
  // Track delta as string per item to allow easy typing including negative values
  const [deltaInputs, setDeltaInputs] = useState({}); // itemId -> string like "-5" or "12"
  const [savingIds, setSavingIds] = useState(new Set());
  const [showReasonModal, setShowReasonModal] = useState(null);
  const [reasonInput, setReasonInput] = useState('');
  const [moveItem, setMoveItem] = useState(null);
  const [moveQuantity, setMoveQuantity] = useState('1');
  const [moveLines, setMoveLines] = useState([]);
  const [moveLineId, setMoveLineId] = useState('');
  const [movePriceAction, setMovePriceAction] = useState('');
  const [loadingMoveLines, setLoadingMoveLines] = useState(false);
  const [moveLinesLoaded, setMoveLinesLoaded] = useState(false);
  const [movingStock, setMovingStock] = useState(false);
  const [priceConflict, setPriceConflict] = useState(null);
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
        stock_location: stockLocation,
        reason: reason
      });
      toast.success(`${stockLocation === 'ready' ? 'Ready-to-sell' : 'Storage'} stock ${delta > 0 ? 'added' : 'adjusted'}: ${delta > 0 ? '+' : ''}${delta}`);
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

  const getLocationStock = (item) => stockLocation === 'ready'
    ? item.current_stock
    : (item.storage_stock || 0);

  const getReorderTrigger = (item) => item.reorder_trigger_level ?? item.reorder_level;

  const selectStockLocation = (location) => {
    setStockLocation(location);
    setDeltaInputs({});
  };

  const openMoveModal = async (item) => {
    setMoveItem(item);
    setMoveQuantity(item.storage_stock > 0 ? '1' : '');
    setMoveLines([]);
    setMoveLineId('');
    setMovePriceAction('');
    setMoveLinesLoaded(false);
    setLoadingMoveLines(true);
    try {
      const response = await axios.get(`${API}/inventory/storage`);
      const recordedLines = response.data.filter((line) => line.menu_item_id === item.id);
      const recordedQuantity = recordedLines.reduce((total, line) => total + Number(line.storage_quantity || 0), 0);
      const legacyQuantity = Math.max(0, Number(item.storage_stock || 0) - recordedQuantity);
      const lines = legacyQuantity > 0
        ? [...recordedLines, {
            id: `legacy:${item.id}`,
            is_legacy: true,
            menu_item_id: item.id,
            storage_quantity: legacyQuantity,
            future_sale_price: item.price,
            receipt_description: 'Legacy stock recorded before Restock History',
          }]
        : recordedLines;
      setMoveLines(lines);
      setMoveLineId(lines[0]?.id || '');
      setMovePriceAction(lines[0]?.is_legacy ? 'keep_current_price' : '');
      setMoveLinesLoaded(true);
    } catch {
      toast.error('Could not load the storage price records for this item');
    } finally {
      setLoadingMoveLines(false);
    }
  };

  const moveToSale = async (priceConflictChoice) => {
    const quantity = Number.parseInt(moveQuantity, 10);
    const selectedLine = moveLines.find((line) => line.id === moveLineId);
    const availableQuantity = selectedLine?.storage_quantity ?? moveItem.storage_stock;
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > availableQuantity) {
      toast.error(selectedLine ? 'Enter a quantity available in the selected storage batch' : 'Enter a quantity available in Storage');
      return;
    }
    if (selectedLine && !selectedLine.is_legacy && !movePriceAction) {
      toast.error('Choose whether to keep the current price or use this batch price');
      return;
    }
    const conflictChoice = typeof priceConflictChoice === 'string' ? priceConflictChoice : null;
    setMovingStock(true);
    try {
      const response = await axios.post(`${API}/inventory/move-to-sale`, {
        menu_item_id: moveItem.id,
        restock_line_id: selectedLine?.is_legacy ? undefined : (moveLineId || undefined),
        use_legacy_stock: Boolean(selectedLine?.is_legacy),
        price_action: selectedLine?.is_legacy ? 'keep_current_price' : movePriceAction,
        quantity,
        ...(conflictChoice ? { price_conflict_choice: conflictChoice } : {}),
      });
      toast.success(response.data.message);
      setDeltaInputs((previous) => {
        const next = { ...previous };
        delete next[moveItem.id];
        return next;
      });
      setMoveItem(null);
      setMoveQuantity('1');
      setMovePriceAction('');
      setPriceConflict(null);
      await loadData();
    } catch (error) {
      const detail = error.response?.data?.detail;
      if (error.response?.status === 409 && detail?.code === 'mixed_price_decision_required') {
        setPriceConflict(detail);
        return;
      }
      toast.error(detail || 'Could not move stock to shelf/fridge');
    } finally {
      setMovingStock(false);
    }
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
                <th style="text-align:center;">Ready to sell</th>
                <th style="text-align:center;">Low-stock trigger</th>
                <th style="text-align:center;">Restock target</th>
                <th style="text-align:center;">Buy Qty</th>
              </tr>
            </thead>
            <tbody>
              ${shoppingList.map(item => `
                <tr>
                  <td><span class="checkbox"></span></td>
                  <td>${item.name}</td>
                  <td style="text-align:center;">${item.current_stock}</td>
                  <td style="text-align:center;">${item.reorder_trigger_level}</td>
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

  const inventoryCategories = useMemo(
    () => [...new Set(menuItems.map((item) => item.category).filter(Boolean))].sort(),
    [menuItems],
  );

  const sourceItems = activeTab === 'low-stock' ? lowStockItems : menuItems;
  const displayItems = useMemo(() => {
    const query = inventoryQuery.trim().toLowerCase();
    return sourceItems
      .filter((item) => {
        if (statusFilter === 'active' && !item.active) return false;
        if (statusFilter === 'archived' && item.active) return false;
        if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
        if (stockFilter === 'storage' && (item.storage_stock || 0) === 0) return false;
        if (stockFilter === 'not-ready' && !(item.current_stock === 0 && (item.storage_stock || 0) > 0)) return false;
        if (!query) return true;
        return `${item.name} ${item.category}`.toLowerCase().includes(query);
      })
      .sort((a, b) => {
        if (inventorySort === 'ready-low') return a.current_stock - b.current_stock || a.name.localeCompare(b.name);
        if (inventorySort === 'storage-high') return (b.storage_stock || 0) - (a.storage_stock || 0) || a.name.localeCompare(b.name);
        if (inventorySort === 'category') return a.category.localeCompare(b.category) || a.name.localeCompare(b.name);
        return a.name.localeCompare(b.name);
      });
  }, [categoryFilter, inventoryQuery, inventorySort, sourceItems, statusFilter, stockFilter]);

  // Render helpers deliberately return elements instead of nested components.
  // Nested component definitions are recreated on every Inventory render, which
  // remounts the adjustment input and causes it to lose focus after one digit.
  const renderStockRow = (item) => {
    const inputValue = deltaInputs[item.id] ?? '';
    const delta = getDelta(item.id);
    const projectedStock = getLocationStock(item) + delta;
    const isSaving = savingIds.has(item.id);
    const hasPending = delta !== 0;
    const isLow = stockLocation === 'ready' && item.current_stock <= getReorderTrigger(item);

    return (
      <tr key={item.id} className={`hover:bg-slate-50 ${hasPending ? 'bg-emerald-50/50' : ''}`}>
        <td className="px-6 py-4">
          <div className="text-slate-900 font-medium">{item.name}</div>
          <div className="text-sm text-slate-500">{item.category}</div>
          <div className="mt-2 flex flex-wrap gap-2 text-xs font-semibold">
            <span className="rounded-full bg-emerald-100 px-2 py-1 text-emerald-800">Ready: {item.current_stock}</span>
            <span className="rounded-full bg-sky-100 px-2 py-1 text-sky-800">Storage: {item.storage_stock || 0}</span>
          </div>
        </td>
        <td className="px-6 py-4">
          <div className="flex items-center gap-3">
            <div className={`min-w-[80px] text-center px-4 py-2 rounded-xl font-bold text-2xl ${
              hasPending
                ? projectedStock <= getReorderTrigger(item)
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
        <td className="px-6 py-4 text-slate-600"><div>Flag at <span className="font-semibold text-amber-700">{getReorderTrigger(item)}</span></div><div className="mt-1 text-sm">Target {item.reorder_level}</div></td>
        <td className="px-6 py-4 text-right">
          <div className="flex flex-col items-end gap-2">
            <button
              data-testid={`move-to-sale-${item.id}`}
              onClick={() => openMoveModal(item)}
              disabled={(item.storage_stock || 0) === 0}
              className="flex h-10 items-center gap-2 rounded-lg border-2 border-sky-200 px-3 text-sm font-semibold text-sky-800 transition hover:border-sky-400 hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ArrowRightLeft className="h-4 w-4" /> Move from storage
            </button>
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
          </div>
        </td>
      </tr>
    );
  };

  const renderStockCard = (item) => {
    const inputValue = deltaInputs[item.id] ?? '';
    const delta = getDelta(item.id);
    const projectedStock = getLocationStock(item) + delta;
    const isSaving = savingIds.has(item.id);
    const hasPending = delta !== 0;
    const isLow = stockLocation === 'ready' && item.current_stock <= getReorderTrigger(item);

    return (
      <div key={item.id} className={`rounded-2xl border border-slate-200 bg-white p-4 shadow-sm ${hasPending ? 'ring-2 ring-emerald-200' : ''}`}>
        <div className="flex items-start justify-between gap-3"><div><div className="font-bold text-slate-900">{item.name}</div><div className="text-sm text-slate-500">{item.category}</div></div><div className="text-right text-sm text-slate-500">Flag at <span className="font-bold text-amber-700">{getReorderTrigger(item)}</span><br />Target <span className="font-bold text-slate-900">{item.reorder_level}</span></div></div>
        <div className="mt-3 grid grid-cols-2 gap-2 text-center text-sm font-semibold"><div className="rounded-xl bg-emerald-50 px-2 py-2 text-emerald-800"><div className="text-xs font-medium text-emerald-700">Ready to sell</div>{item.current_stock}</div><div className="rounded-xl bg-sky-50 px-2 py-2 text-sky-800"><div className="text-xs font-medium text-sky-700">Storage</div>{item.storage_stock || 0}</div></div>
        <div className="mt-4 flex items-center justify-between gap-2"><div className={`min-w-[70px] rounded-xl px-3 py-2 text-center text-xl font-bold ${hasPending ? (stockLocation === 'ready' && projectedStock <= getReorderTrigger(item) ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800') : isLow ? 'bg-red-50 text-red-700' : 'bg-slate-50 text-slate-900'}`}>{projectedStock}{hasPending && <div className="text-xs font-medium">({delta > 0 ? '+' : ''}{delta})</div>}</div><button data-testid={`stock-decrease-${item.id}`} onClick={() => incrementDelta(item.id, -1)} disabled={isSaving} className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-100 text-red-700 disabled:opacity-50"><Minus className="h-5 w-5" strokeWidth={3} /></button><input data-testid={`stock-delta-input-${item.id}`} type="text" inputMode="numeric" pattern="-?[0-9]*" placeholder="0" value={inputValue} onChange={(e) => { const val = e.target.value; if (val === '' || val === '-' || /^-?\d+$/.test(val)) setInputValue(item.id, val); }} className="h-12 w-20 rounded-xl border-2 border-slate-300 text-center font-semibold focus:border-emerald-500 focus:outline-none" /><button data-testid={`stock-increase-${item.id}`} onClick={() => incrementDelta(item.id, 1)} disabled={isSaving} className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 disabled:opacity-50"><Plus className="h-5 w-5" strokeWidth={3} /></button></div>
        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3"><button data-testid={`move-to-sale-${item.id}`} onClick={() => openMoveModal(item)} disabled={(item.storage_stock || 0) === 0} className="flex h-10 items-center gap-2 rounded-lg border-2 border-sky-200 px-3 text-sm font-semibold text-sky-800 disabled:cursor-not-allowed disabled:opacity-50"><ArrowRightLeft className="h-4 w-4" />Move to shelf/fridge</button>{hasPending ? <><button data-testid={`stock-cancel-${item.id}`} onClick={() => cancelAdjustment(item.id)} className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-200 text-slate-700"><X className="h-5 w-5" /></button><button data-testid={`stock-save-quick-${item.id}`} onClick={() => commitAdjustment(item.id)} disabled={isSaving} className="flex h-10 items-center gap-2 rounded-lg bg-emerald-600 px-4 font-semibold text-white disabled:opacity-50"><Check className="h-5 w-5" />Save</button><button data-testid={`stock-save-with-reason-${item.id}`} onClick={() => openReasonModal(item.id)} disabled={isSaving} className="h-10 rounded-lg border-2 border-slate-300 px-3 text-sm font-medium text-slate-700 disabled:opacity-50">+ Note</button></> : <span className="self-center text-sm text-slate-400">No changes</span>}</div>
      </div>
    );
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

        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:mb-8">
          <h1 className="text-3xl font-bold text-slate-900 sm:text-5xl" style={{fontFamily: 'Outfit'}}>Inventory Management</h1>
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <button onClick={() => navigate('/storage')} className="min-h-12 rounded-xl border-2 border-sky-200 bg-white px-4 text-sm font-bold text-sky-800"><ClipboardList className="mr-1 inline h-5 w-5" />Restock history</button>
            <button onClick={() => navigate('/restock')} className="min-h-12 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white"><Plus className="mr-1 inline h-5 w-5" />Record a restock</button>
          </div>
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
            onClick={() => { setActiveTab('low-stock'); setStatusFilter('active'); }}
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

        {activeTab !== 'shopping-list' && (
          <section className="mb-5 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sky-950">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <h2 className="font-bold">Keep storage separate from sale stock</h2>
                <p className="mt-1 text-sm leading-6 text-sky-900">Only <strong>Ready to sell</strong> stock on the shelf or in the fridge can be ordered. Receive deliveries into Storage, then use <strong>Move from storage</strong> when items are physically put out.</p>
              </div>
              <div className="flex shrink-0 rounded-xl bg-white p-1 shadow-sm" role="group" aria-label="Stock location to adjust">
                <button type="button" onClick={() => selectStockLocation('ready')} className={`flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition ${stockLocation === 'ready' ? 'bg-emerald-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}><Store className="h-4 w-4" />Ready to sell</button>
                <button type="button" onClick={() => selectStockLocation('storage')} className={`flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-semibold transition ${stockLocation === 'storage' ? 'bg-sky-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}><Warehouse className="h-4 w-4" />Storage stock</button>
              </div>
            </div>
          </section>
        )}

        {activeTab !== 'shopping-list' && (
          <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
              <label className="relative min-w-0 flex-1 xl:max-w-lg">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                <input data-testid="inventory-search-input" type="search" value={inventoryQuery} onChange={(event) => setInventoryQuery(event.target.value)} placeholder="Find an item by name or category" className="h-12 w-full rounded-xl border border-slate-300 bg-white pl-11 pr-12 outline-none transition focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100" />
                {inventoryQuery && <button type="button" aria-label="Clear inventory search" onClick={() => setInventoryQuery("")} className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"><X className="h-5 w-5" /></button>}
              </label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} aria-label="Filter inventory by category" className="touch-select h-12 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 outline-none focus:border-emerald-500"><option value="all">All categories</option>{inventoryCategories.map((category) => <option key={category} value={category}>{category}</option>)}</select>
                <select value={inventorySort} onChange={(event) => setInventorySort(event.target.value)} aria-label="Sort inventory items" className="touch-select h-12 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 outline-none focus:border-emerald-500"><option value="name">Sort: Name</option><option value="ready-low">Sort: Ready stock (low first)</option><option value="storage-high">Sort: Storage (high first)</option><option value="category">Sort: Category</option></select>
              </div>
            </div>
            <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-600"><SlidersHorizontal className="h-4 w-4" />Show</div>
              <div className="flex flex-wrap gap-2">
                {[['active', 'Active'], ['all', 'All'], ['archived', 'Archived']].map(([filter, label]) => <button key={filter} type="button" onClick={() => setStatusFilter(filter)} className={`rounded-full px-3 py-2 text-sm font-semibold transition ${statusFilter === filter ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}`}>{label}</button>)}
                <span className="mx-1 hidden h-9 w-px bg-slate-200 sm:block" />
                {[['all', 'All stock'], ['storage', 'Has storage'], ['not-ready', 'Needs moving']].map(([filter, label]) => <button key={filter} type="button" onClick={() => setStockFilter(filter)} className={`rounded-full px-3 py-2 text-sm font-semibold transition ${stockFilter === filter ? 'bg-sky-600 text-white' : 'bg-sky-50 text-sky-800 hover:bg-sky-100'}`}>{label}</button>)}
              </div>
            </div>
            <p className="mt-3 text-sm text-slate-500">Showing {displayItems.length} of {sourceItems.length} item{sourceItems.length === 1 ? '' : 's'}.</p>
          </section>
        )}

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
                      <div className="text-slate-600 text-sm">Ready: {item.current_stock} • Flag at: {item.reorder_trigger_level} • Target: {item.reorder_level}</div>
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
          {displayItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center text-slate-500">No inventory items match those filters.</div>
          ) : <>
          <div className="space-y-3 md:hidden">
            <div className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm text-blue-800"><strong>Adjusting {stockLocation === 'ready' ? 'ready-to-sell shelf/fridge' : 'storage'} stock:</strong> Enter a positive or negative number, then tap Save.</div>
            {displayItems.map(renderStockCard)}
          </div>
          <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:block">
            <div className="p-4 bg-blue-50 border-b border-blue-100 text-sm text-blue-800">
              <strong>Adjusting {stockLocation === 'ready' ? 'ready-to-sell shelf/fridge' : 'storage'} stock:</strong> Type the amount to add (e.g., <code className="bg-white px-2 py-0.5 rounded">12</code>) or remove (e.g., <code className="bg-white px-2 py-0.5 rounded">-30</code>) directly, or use +/− buttons for one-at-a-time changes. Click Save to commit.
            </div>
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Item</th>
                    <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">{stockLocation === 'ready' ? 'Ready-to-sell' : 'Storage'} adjustment</th>
                    <th className="px-6 py-4 text-left text-sm font-bold text-slate-700 uppercase">Low-stock trigger / target</th>
                    <th className="px-6 py-4 text-right text-sm font-bold text-slate-700 uppercase">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {displayItems.map(renderStockRow)}
                </tbody>
              </table>
            </div>
          </div>
          </>}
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
                data-escape-close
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

      {moveItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 sm:p-8">
          <div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <div className="flex items-start gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-sky-100 text-sky-700"><ArrowRightLeft className="h-6 w-6" /></div>
              <div>
                <h2 className="text-2xl font-bold text-slate-900" style={{fontFamily: 'Outfit'}}>Move stock to shelf/fridge</h2>
                <p className="mt-1 text-slate-600">{moveItem.name}</p>
              </div>
            </div>
            <div className="mt-6 grid grid-cols-2 gap-3 text-center text-sm font-semibold"><div className="rounded-2xl bg-sky-50 p-4 text-sky-800"><div className="text-xs font-medium text-sky-700">In storage now</div><div className="mt-1 text-2xl font-bold">{moveItem.storage_stock || 0}</div></div><div className="rounded-2xl bg-emerald-50 p-4 text-emerald-800"><div className="text-xs font-medium text-emerald-700">Ready to sell now</div><div className="mt-1 text-2xl font-bold">{moveItem.current_stock}</div></div></div>
            <section className="mt-4 rounded-2xl bg-amber-50 p-4 text-amber-950"><p className="font-bold">Price outcome</p><div className="mt-3 grid grid-cols-2 gap-3 text-sm"><div><span className="block text-amber-800">Current fridge price</span><strong className="text-lg">${Number(moveItem.price).toFixed(2)}</strong></div><div><span className="block text-amber-800">Selected stock price</span><strong className="text-lg">{moveLines.find((line) => line.id === moveLineId)?.is_legacy || movePriceAction === 'keep_current_price' ? 'Current price remains' : moveLineId ? `$${Number(moveLines.find((line) => line.id === moveLineId)?.future_sale_price).toFixed(2)}` : moveLinesLoaded ? 'Choose stock' : 'Loading…'}</strong></div></div></section>
            {loadingMoveLines ? <p className="mt-4 text-sm text-slate-500">Loading storage price records…</p> : moveLines.length ? <label className="mt-4 block text-sm font-semibold text-slate-800">Which storage stock are you physically moving?<select value={moveLineId} onChange={(event) => { const nextId = event.target.value; const nextLine = moveLines.find((line) => line.id === nextId); setMoveLineId(nextId); setMovePriceAction(nextLine?.is_legacy ? 'keep_current_price' : ''); setMoveQuantity('1'); }} className="touch-select mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 font-normal">{moveLines.map((line) => <option key={line.id} value={line.id}>{line.storage_quantity} available · {line.is_legacy ? `legacy stock · keep current $${Number(moveItem.price).toFixed(2)}` : `planned $${Number(line.future_sale_price).toFixed(2)} · ${line.receipt_description}`}</option>)}</select></label> : moveLinesLoaded ? <p className="mt-4 rounded-xl bg-slate-100 p-3 text-sm text-slate-700">No movable Storage stock was found for this item.</p> : <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">Could not load this item’s storage records. Try again before moving stock.</p>}
            {moveLines.find((line) => line.id === moveLineId) && !moveLines.find((line) => line.id === moveLineId)?.is_legacy && <fieldset className="mt-4"><legend className="text-sm font-bold text-slate-800">What should happen to the JoeRoom sale price?</legend><div className="mt-2 grid gap-2 sm:grid-cols-2"><button type="button" onClick={() => setMovePriceAction('keep_current_price')} className={`min-h-16 rounded-xl border-2 p-3 text-left text-sm ${movePriceAction === 'keep_current_price' ? 'border-emerald-500 bg-emerald-50 text-emerald-950' : 'border-slate-200 bg-white text-slate-700'}`}><strong>Keep current ${Number(moveItem.price).toFixed(2)}</strong><span className="mt-1 block font-normal">Do not queue a later price change.</span></button><button type="button" onClick={() => setMovePriceAction('use_batch_price')} className={`min-h-16 rounded-xl border-2 p-3 text-left text-sm ${movePriceAction === 'use_batch_price' ? 'border-blue-500 bg-blue-50 text-blue-950' : 'border-slate-200 bg-white text-slate-700'}`}><strong>Use batch price ${Number(moveLines.find((line) => line.id === moveLineId)?.future_sale_price).toFixed(2)}</strong><span className="mt-1 block font-normal">Policy 2 delays it until mixed stock sells out.</span></button></div></fieldset>}
            <label className="mt-6 block text-lg font-semibold text-slate-800">How many are you putting on the shelf or in the fridge?</label>
            <TouchNumberInput data-testid="move-to-sale-quantity-input" min={1} max={moveLines.find((line) => line.id === moveLineId)?.storage_quantity || moveItem.storage_stock || 0} value={moveQuantity} onChange={setMoveQuantity} ariaLabel="Move quantity" autoFocus className="mt-2" />
            <p className="mt-3 text-sm leading-6 text-slate-500">These items will become available for employees to order immediately. Storage stock stays unavailable until moved.</p>
            <div className="mt-6 flex gap-3"><button data-escape-close type="button" onClick={() => { setMoveItem(null); setMoveQuantity('1'); setMoveLines([]); setMoveLineId(''); setMovePriceAction(''); setMoveLinesLoaded(false); }} disabled={movingStock} className="h-14 flex-1 rounded-xl border-2 border-slate-300 font-semibold text-slate-700 disabled:opacity-50">Cancel</button><button data-testid="confirm-move-to-sale-btn" type="button" onClick={() => moveToSale()} disabled={movingStock || loadingMoveLines || !moveLinesLoaded || (moveLines.length > 0 && !moveLineId) || Boolean(moveLines.find((line) => line.id === moveLineId) && !moveLines.find((line) => line.id === moveLineId)?.is_legacy && !movePriceAction)} className="h-14 flex-1 rounded-xl bg-emerald-600 font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50">{movingStock ? 'Moving…' : 'Move to shelf/fridge'}</button></div>
          </div>
        </div>
      )}
      {priceConflict && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/60 p-4 sm:p-8"><div className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl"><p className="text-sm font-bold uppercase tracking-wide text-amber-700">Price decision required</p><h2 className="mt-1 text-2xl font-bold text-slate-900" style={{fontFamily: 'Outfit'}}>Choose the next {priceConflict.item_name} price</h2><p className="mt-3 text-slate-600">The fridge remains at <strong>${Number(priceConflict.current_sale_price ?? priceConflict.current_price).toFixed(2)}</strong> until it is empty. These batches will be mixed, so choose one next price.</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="rounded-2xl bg-sky-50 p-4"><p className="text-sm font-bold text-sky-800">Already queued</p><p className="mt-2 text-lg font-bold text-sky-950">${Number(priceConflict.queued.future_sale_price).toFixed(2)}</p><p className="text-sm text-slate-600">{priceConflict.queued.received_quantity || 'Unknown'} received on {priceConflict.queued.restock_date || 'an earlier restock'}</p></div><div className="rounded-2xl bg-amber-50 p-4"><p className="text-sm font-bold text-amber-800">Incoming batch</p><p className="mt-2 text-lg font-bold text-amber-950">${Number(priceConflict.incoming.future_sale_price).toFixed(2)}</p><p className="text-sm text-slate-600">{priceConflict.incoming.received_quantity} received on {priceConflict.incoming.restock_date}</p></div></div><div className="mt-5 grid gap-3 sm:grid-cols-2"><button onClick={() => moveToSale('keep_queued')} disabled={movingStock} className="min-h-14 rounded-xl border-2 border-sky-300 font-bold text-sky-900 disabled:opacity-60">Keep ${Number(priceConflict.queued.future_sale_price).toFixed(2)} next</button><button onClick={() => moveToSale('use_incoming')} disabled={movingStock} className="min-h-14 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-60">Use ${Number(priceConflict.incoming.future_sale_price).toFixed(2)} next</button></div><button data-escape-close onClick={() => setPriceConflict(null)} disabled={movingStock} className="mt-3 min-h-12 w-full rounded-xl text-sm font-semibold text-slate-600">Cancel</button></div></div>}
    </div>
  );
};

export default Inventory;
