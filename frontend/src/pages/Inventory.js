import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Plus, Minus, Package, AlertTriangle, Download, Printer, Check, X, ArrowRightLeft, Warehouse, Search, SlidersHorizontal, ClipboardList } from 'lucide-react';
import { toast } from 'sonner';
import TouchNumberInput from '../components/ui/TouchNumberInput';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import SearchableSelect from '../components/ui/SearchableSelect';
import { StatePanel } from '../components/ui/StatePanel';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../components/ui/alert-dialog';
import PageContainer from '../components/layout/PageContainer';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const Inventory = () => {
  const [menuItems, setMenuItems] = useState([]);
  const [lowStockItems, setLowStockItems] = useState([]);
  const [shoppingList, setShoppingList] = useState([]);
  const [assetSummary, setAssetSummary] = useState(null);
  const [variances, setVariances] = useState([]);
  const [activeTab, setActiveTab] = useState('all');
  const [stockLocation, setStockLocation] = useState('ready');
  const [inventoryQuery, setInventoryQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('active');
  const [stockFilter, setStockFilter] = useState('all');
  const [inventorySort, setInventorySort] = useState('name');
  // Track delta as string per item to allow easy typing including negative values.
  const [deltaInputs, setDeltaInputs] = useState({});
  const [savingIds, setSavingIds] = useState(new Set());
  const [showReasonModal, setShowReasonModal] = useState(null);
  const [reasonInput, setReasonInput] = useState('');
  const [moveItem, setMoveItem] = useState(null);
  const [moveQuantity, setMoveQuantity] = useState('1');
  const [moveLines, setMoveLines] = useState([]);
  const [moveLineId, setMoveLineId] = useState('');
  const [movePriceAction, setMovePriceAction] = useState('');
  const [moveExpectedReadyQuantity, setMoveExpectedReadyQuantity] = useState(0);
  const [moveActualReadyQuantity, setMoveActualReadyQuantity] = useState('');
  const [movePhysicalCheckNote, setMovePhysicalCheckNote] = useState('');
  const [loadingMoveLines, setLoadingMoveLines] = useState(false);
  const [moveLinesLoaded, setMoveLinesLoaded] = useState(false);
  const [movingStock, setMovingStock] = useState(false);
  const [priceConflict, setPriceConflict] = useState(null);
  const [reconcileItem, setReconcileItem] = useState(null);
  const [reconcileLocation, setReconcileLocation] = useState('ready');
  const [reconcileQuantity, setReconcileQuantity] = useState('0');
  const [reconcileNote, setReconcileNote] = useState('');
  const [reconciling, setReconciling] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [exportingShoppingList, setExportingShoppingList] = useState(false);
  const [printingShoppingList, setPrintingShoppingList] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [itemsRes, lowStockRes, shoppingRes, assetsRes, variancesRes] = await Promise.all([
        axios.get(`${API}/menu-items`),
        axios.get(`${API}/inventory/low-stock`),
        axios.get(`${API}/inventory/shopping-list`),
        axios.get(`${API}/inventory/assets`),
        axios.get(`${API}/inventory/variances`),
      ]);
      setMenuItems(itemsRes.data);
      setLowStockItems(lowStockRes.data);
      setShoppingList(shoppingRes.data);
      setAssetSummary(assetsRes.data);
      setVariances(Array.isArray(variancesRes.data) ? variancesRes.data.filter((record) => record && record.menu_item_name) : []);
      setLoadError(false);
    } catch (error) {
      setLoadError(true);
      toast.error('Failed to load inventory');
    } finally {
      setLoading(false);
    }
  };

  const getDelta = (itemId) => {
    const val = deltaInputs[itemId];
    if (val === undefined || val === '' || val === '-') return 0;
    const n = parseInt(val);
    return isNaN(n) ? 0 : n;
  };

  const setInputValue = (itemId, value) => {
    setDeltaInputs((prev) => ({ ...prev, [itemId]: value }));
  };

  const incrementDelta = (itemId, amount) => {
    const current = getDelta(itemId);
    const newDelta = current + amount;
    setInputValue(itemId, newDelta === 0 ? '' : newDelta.toString());
  };

  const commitAdjustment = async (itemId, reason = '') => {
    const delta = getDelta(itemId);
    if (delta === 0) return;

    setSavingIds((prev) => new Set(prev).add(itemId));
    try {
      await axios.post(`${API}/inventory/adjust`, {
        menu_item_id: itemId,
        quantity_change: delta,
        stock_location: stockLocation,
        reason: reason,
      });
      toast.success(`${stockLocation === 'ready' ? 'Ready-to-sell' : 'Storage'} stock ${delta > 0 ? 'added' : 'adjusted'}: ${delta > 0 ? '+' : ''}${delta}`);
      setDeltaInputs((prev) => {
        const newState = { ...prev };
        delete newState[itemId];
        return newState;
      });
      loadData();
    } catch (error) {
      toast.error('Failed to adjust stock');
    } finally {
      setSavingIds((prev) => {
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
    setDeltaInputs((prev) => {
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

  const openPhysicalCheck = (item) => {
    setReconcileItem(item);
    setReconcileLocation(stockLocation);
    setReconcileQuantity(String(stockLocation === 'ready' ? item.current_stock : (item.storage_stock || 0)));
    setReconcileNote('');
  };

  const submitPhysicalCheck = async () => {
    if (!reconcileItem || reconciling) return;
    const actualQuantity = Number.parseInt(reconcileQuantity, 10);
    if (!Number.isInteger(actualQuantity) || actualQuantity < 0) {
      toast.error('Enter a whole number of items found.');
      return;
    }
    setReconciling(true);
    try {
      const response = await axios.post(`${API}/inventory/reconcile`, {
        menu_item_id: reconcileItem.id,
        stock_location: reconcileLocation,
        actual_quantity: actualQuantity,
        note: reconcileNote,
        confirmed: true,
      });
      const variance = Number(response.data.variance?.variance_quantity || 0);
      toast.success(variance < 0 ? `Physical check saved. ${Math.abs(variance)} missing from digital stock.` : 'Physical check saved.');
      setReconcileItem(null);
      await loadData();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'The physical check could not be saved.');
    } finally {
      setReconciling(false);
    }
  };

  const resetMove = () => {
    if (movingStock) return;
    setMoveItem(null);
    setMoveQuantity('1');
    setMoveLines([]);
    setMoveLineId('');
    setMovePriceAction('');
    setMoveExpectedReadyQuantity(0);
    setMoveActualReadyQuantity('');
    setMovePhysicalCheckNote('');
    setMoveLinesLoaded(false);
    setPriceConflict(null);
  };

  const openMoveModal = async (item) => {
    setMoveItem(item);
    setMoveQuantity(item.storage_stock > 0 ? '1' : '');
    setMoveLines([]);
    setMoveLineId('');
    setMovePriceAction('');
    const readyQuantity = Number(item.current_stock || 0);
    setMoveExpectedReadyQuantity(readyQuantity);
    // Do not silently reuse the digital value: moving storage stock requires
    // a fresh physical shelf/fridge count from the person doing the move.
    setMoveActualReadyQuantity('');
    setMovePhysicalCheckNote('');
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
    const expectedReadyQuantity = Number(moveExpectedReadyQuantity);
    const actualReadyQuantity = Number.parseInt(moveActualReadyQuantity, 10);
    if (!Number.isInteger(actualReadyQuantity) || actualReadyQuantity < 0) {
      toast.error('Enter the whole number of Ready / shelf / fridge items found.');
      return;
    }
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
        physical_check: {
          expected_quantity: expectedReadyQuantity,
          actual_quantity: actualReadyQuantity,
          note: movePhysicalCheckNote.trim(),
        },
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
      setMoveExpectedReadyQuantity(0);
      setMoveActualReadyQuantity('');
      setMovePhysicalCheckNote('');
      setPriceConflict(null);
      await loadData();
    } catch (error) {
      const detail = error.response?.data?.detail;
      if (error.response?.status === 409 && detail?.code === 'mixed_price_decision_required') {
        setPriceConflict(detail);
        return;
      }
      if (error.response?.status === 409) {
        toast.error('Stock changed while this move was open. Inventory was reloaded; recount Ready stock before trying again.');
        setMoveItem(null);
        setMoveQuantity('1');
        setMoveLines([]);
        setMoveLineId('');
        setMovePriceAction('');
        setMoveExpectedReadyQuantity(0);
        setMoveActualReadyQuantity('');
        setMovePhysicalCheckNote('');
        setMoveLinesLoaded(false);
        setPriceConflict(null);
        await loadData();
        return;
      }
      toast.error(detail || 'Could not move stock to shelf/fridge');
    } finally {
      setMovingStock(false);
    }
  };

  const exportShoppingList = async () => {
    setExportingShoppingList(true);
    try {
      const response = await axios.get(`${API}/inventory/shopping-list/export`, {
        responseType: 'blob',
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
    } finally {
      setExportingShoppingList(false);
    }
  };

  const printShoppingList = () => {
    setPrintingShoppingList(true);
    try {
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
      setTimeout(() => {
        printWindow.print();
        setPrintingShoppingList(false);
      }, 500);
    } catch (error) {
      setPrintingShoppingList(false);
      toast.error('Print failed');
    }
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
  const renderAdjustmentControls = (item) => {
    const inputValue = deltaInputs[item.id] ?? '';
    const isSaving = savingIds.has(item.id);
    return (
      <div className="flex min-w-0 items-center gap-2">
        <Button type="button" size="icon" data-testid={`stock-decrease-${item.id}`} aria-label={`Decrease ${item.name} stock`} onClick={() => incrementDelta(item.id, -1)} disabled={isSaving} className="bg-overdue/10 text-overdue hover:bg-overdue/15"><Minus className="h-5 w-5" strokeWidth={3} /></Button>
        <Input data-testid={`stock-delta-input-${item.id}`} type="text" inputMode="numeric" pattern="-?[0-9]*" placeholder="0" value={inputValue} disabled={isSaving} onChange={(e) => { const val = e.target.value; if (val === '' || val === '-' || /^-?\d+$/.test(val)) setInputValue(item.id, val); }} className="min-h-14 w-24 px-2 text-center text-xl font-semibold" aria-label={`Stock adjustment for ${item.name}`} />
        <Button type="button" size="icon" data-testid={`stock-increase-${item.id}`} aria-label={`Increase ${item.name} stock`} onClick={() => incrementDelta(item.id, 1)} disabled={isSaving} className="bg-success/10 text-success hover:bg-success/15"><Plus className="h-5 w-5" strokeWidth={3} /></Button>
      </div>
    );
  };

  const renderPendingActions = (item) => {
    const hasPending = getDelta(item.id) !== 0;
    const isSaving = savingIds.has(item.id);
    return hasPending ? (
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="button" size="icon" variant="secondary" data-testid={`stock-cancel-${item.id}`} aria-label={`Cancel pending adjustment for ${item.name}`} onClick={() => cancelAdjustment(item.id)} disabled={isSaving}><X className="h-5 w-5" /></Button>
        <Button type="button" data-testid={`stock-save-quick-${item.id}`} onClick={() => commitAdjustment(item.id)} loading={isSaving} loadingLabel="Saving" className="bg-success text-white hover:bg-success/90"><Check className="h-5 w-5" /> Save</Button>
        <Button type="button" variant="outline" data-testid={`stock-save-with-reason-${item.id}`} onClick={() => openReasonModal(item.id)} disabled={isSaving}>+ Note</Button>
      </div>
    ) : <StatusBadge variant="neutral">No changes</StatusBadge>;
  };

  const renderStockRow = (item) => {
    const delta = getDelta(item.id);
    const projectedStock = getLocationStock(item) + delta;
    const hasPending = delta !== 0;
    const isLow = stockLocation === 'ready' && item.current_stock <= getReorderTrigger(item);
    const stockTone = hasPending
      ? projectedStock <= getReorderTrigger(item) ? 'border-warning/20 bg-warning/10 text-warning' : 'border-success/20 bg-success/10 text-success'
      : isLow ? 'border-overdue/20 bg-overdue/10 text-overdue' : 'border-border bg-muted text-ink';
    return (
      <TableRow key={item.id} className={hasPending ? 'bg-success/5' : ''}>
        <TableCell className="min-w-[220px]"><div className="font-semibold text-ink">{item.name}</div><div className="text-sm text-muted-foreground">{item.category}</div><div className="mt-2 flex flex-wrap gap-2"><StatusBadge variant="success">Ready {item.current_stock}</StatusBadge><StatusBadge variant="credit">Storage {item.storage_stock || 0}</StatusBadge></div></TableCell>
        <TableCell className="min-w-[330px]"><div className="flex items-center gap-3"><div className={`min-w-20 rounded-control border px-3 py-2 text-center text-xl font-bold tabular-nums ${stockTone}`}>{projectedStock}{hasPending && <div className="text-xs font-medium">({delta > 0 ? '+' : ''}{delta})</div>}</div>{renderAdjustmentControls(item)}</div></TableCell>
        <TableCell className="min-w-[170px] text-muted-foreground"><div>Flag at <span className="font-semibold text-warning">{getReorderTrigger(item)}</span></div><div className="mt-1 text-sm">Target <span className="font-semibold text-ink">{item.reorder_level}</span></div></TableCell>
        <TableCell className="min-w-[260px] text-right"><div className="flex flex-col items-end gap-2"><Button type="button" variant="outline" data-testid={`physical-check-${item.id}`} onClick={() => openPhysicalCheck(item)} className="border-warning/30 text-warning hover:border-warning hover:bg-warning/10"><ClipboardList className="h-4 w-4" /> Physical check</Button><Button type="button" variant="outline" data-testid={`move-to-sale-${item.id}`} onClick={() => openMoveModal(item)} disabled={(item.storage_stock || 0) === 0} className="border-credit/30 text-credit hover:border-credit hover:bg-credit/10"><ArrowRightLeft className="h-4 w-4" /> Move from storage</Button>{renderPendingActions(item)}</div></TableCell>
      </TableRow>
    );
  };

  const renderStockCard = (item) => {
    const delta = getDelta(item.id);
    const projectedStock = getLocationStock(item) + delta;
    const hasPending = delta !== 0;
    const isLow = stockLocation === 'ready' && item.current_stock <= getReorderTrigger(item);
    const stockTone = hasPending
      ? projectedStock <= getReorderTrigger(item) ? 'border-warning/30 bg-warning/10 text-warning' : 'border-success/30 bg-success/10 text-success'
      : isLow ? 'border-overdue/30 bg-overdue/10 text-overdue' : 'border-border bg-muted text-ink';
    return (
      <article key={item.id} className={`rounded-panel border bg-surface p-4 shadow-panel ${hasPending ? 'ring-2 ring-success/20' : 'border-border'}`}>
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="truncate text-app-h3 font-semibold text-ink">{item.name}</h2><p className="text-sm text-muted-foreground">{item.category}</p></div><div className="shrink-0 text-right text-sm text-muted-foreground">Flag at <span className="font-bold text-warning">{getReorderTrigger(item)}</span><br />Target <span className="font-bold text-ink">{item.reorder_level}</span></div></div>
        <div className="mt-3 grid grid-cols-2 gap-2"><StatusBadge variant="success" className="justify-center">Ready {item.current_stock}</StatusBadge><StatusBadge variant="credit" className="justify-center">Storage {item.storage_stock || 0}</StatusBadge></div>
        <div className="mt-4 flex items-center justify-between gap-2"><div className={`min-w-16 rounded-control border px-3 py-2 text-center text-xl font-bold tabular-nums ${stockTone}`}>{projectedStock}{hasPending && <div className="text-xs font-medium">({delta > 0 ? '+' : ''}{delta})</div>}</div>{renderAdjustmentControls(item)}</div>
        <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-border pt-3"><Button type="button" variant="outline" data-testid={`physical-check-${item.id}`} onClick={() => openPhysicalCheck(item)} className="w-full border-warning/30 text-warning hover:border-warning hover:bg-warning/10"><ClipboardList className="h-4 w-4" /> Physical check</Button><Button type="button" variant="outline" data-testid={`move-to-sale-${item.id}`} onClick={() => openMoveModal(item)} disabled={(item.storage_stock || 0) === 0} className="w-full border-credit/30 text-credit hover:border-credit hover:bg-credit/10"><ArrowRightLeft className="h-4 w-4" /> Move to shelf/fridge</Button>{renderPendingActions(item)}</div>
      </article>
    );
  };

  const selectedMoveLine = moveLines.find((line) => line.id === moveLineId);
  const moveActualReadyNumber = Number.parseInt(moveActualReadyQuantity, 10);
  const moveReadyDifference = Number.isInteger(moveActualReadyNumber)
    ? moveActualReadyNumber - moveExpectedReadyQuantity
    : 0;
  const formattedMoveReadyDifference = moveReadyDifference > 0 ? `+${moveReadyDifference}` : String(moveReadyDifference);
  const moveLineOptions = moveLines.map((line) => ({
    value: line.id,
    label: `${line.storage_quantity} available · ${line.is_legacy ? `legacy stock · keep current $${Number(moveItem?.price).toFixed(2)}` : `planned $${Number(line.future_sale_price).toFixed(2)} · ${line.receipt_description}`}`,
  }));
  const hasAnyData = menuItems.length > 0 || lowStockItems.length > 0 || shoppingList.length > 0;
  const canRenderSnapshot = !loading && (!loadError || hasAnyData);

  return (
    <PageContainer as="main" className="[touch-action:pan-y]" contentClassName="gap-5">
      <div aria-busy={loading || undefined}>
        <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div><button type="button" onClick={() => navigate('/committee-dashboard')} className="mb-3 inline-flex min-h-14 items-center gap-2 rounded-control px-2 text-sm font-semibold text-muted-foreground motion-color hover:bg-accent hover:text-accent-foreground"><ArrowLeft className="h-5 w-5" /> Back to Dashboard</button><p className="text-app-sm font-semibold uppercase tracking-[0.12em] text-primary">Stock control</p><h1 className="mt-1 text-app-h1 font-semibold tracking-tight text-ink">Inventory management</h1><p className="mt-2 max-w-2xl text-app-body text-muted-foreground">Keep shelf stock, storage stock, and pending adjustments visible in one touch-first workspace.</p></div>
          <div className="grid grid-cols-2 gap-2 sm:flex"><Button type="button" variant="outline" onClick={() => navigate('/storage')} className="border-credit/30 text-credit hover:border-credit hover:bg-credit/10"><ClipboardList /> Restock history</Button><Button type="button" onClick={() => navigate('/restock')} className="bg-success text-white hover:bg-success/90"><Plus /> Record a restock</Button></div>
        </header>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6" aria-label="Inventory summary"><div className="rounded-panel border border-border bg-surface p-4 shadow-panel"><p className="text-app-sm font-semibold text-muted-foreground">Tracked items</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{menuItems.length}</p><p className="mt-1 text-sm text-muted-foreground">Ready and storage quantities</p></div><div className="rounded-panel border border-warning/20 bg-warning/5 p-4 shadow-panel"><p className="text-app-sm font-semibold text-warning">Low stock</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{lowStockItems.length}</p><p className="mt-1 text-sm text-muted-foreground">Items at or below their trigger</p></div><div className="rounded-panel border border-credit/20 bg-credit/5 p-4 shadow-panel"><p className="text-app-sm font-semibold text-credit">Shopping list</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{shoppingList.length}</p><p className="mt-1 text-sm text-muted-foreground">Suggested quantities ready to print</p></div><div className="rounded-panel border border-success/20 bg-success/5 p-4 shadow-panel"><p className="text-app-sm font-semibold text-success">Stock at cost</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">${Number(assetSummary?.physical_cost_value || 0).toFixed(2)}</p><p className="mt-1 text-sm text-muted-foreground">Current physical asset value</p></div><div className="rounded-panel border border-primary/20 bg-primary/5 p-4 shadow-panel"><p className="text-app-sm font-semibold text-primary">Stock at retail</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">${Number(assetSummary?.physical_retail_value || 0).toFixed(2)}</p><p className="mt-1 text-sm text-muted-foreground">Potential sale value</p></div><div className="rounded-panel border border-pie-day/20 bg-pie-day/5 p-4 shadow-panel"><p className="text-app-sm font-semibold text-pie-day">Outstanding bills</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">${Number(assetSummary?.outstanding_employee_bills || 0).toFixed(2)}</p><p className="mt-1 text-sm text-muted-foreground">Employee Joe Bills</p></div></section>

        {variances.length > 0 ? <section className="rounded-panel border border-warning/20 bg-warning/5 p-4 shadow-panel sm:p-5" aria-labelledby="physical-check-history-title"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-app-sm font-semibold uppercase tracking-[0.12em] text-warning">Loss tracking</p><h2 id="physical-check-history-title" className="mt-1 text-app-h2 font-semibold text-ink">Recent physical checks</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">Every confirmed count stays here so unexplained shortages can be followed up.</p></div><StatusBadge variant="warning">{variances.length} recorded</StatusBadge></div><div className="mt-4 divide-y divide-warning/15 rounded-control border border-warning/15 bg-surface">{variances.slice(0, 8).map((record) => { const missing = Number(record.variance_quantity) < 0; return <div key={record.id} className="flex flex-wrap items-center justify-between gap-3 p-3"><div><p className="font-semibold text-ink">{record.menu_item_name}</p><p className="text-sm text-muted-foreground">{record.stock_location === 'ready' ? 'Ready / fridge' : 'Storage'} · Expected {record.expected_quantity}, found {record.actual_quantity}{record.note ? ` · ${record.note}` : ''}</p></div><div className="text-right"><StatusBadge variant={record.attention ? 'warning' : missing ? 'danger' : 'success'}>{missing ? `${Math.abs(record.variance_quantity)} missing` : record.variance_quantity > 0 ? `+${record.variance_quantity} found` : 'No variance'}</StatusBadge><p className="mt-1 text-xs text-muted-foreground">{record.loss_value ? `$${Number(record.loss_value).toFixed(2)} loss value` : 'No loss value'}</p></div></div>; })}</div></section> : null}

        <Tabs value={activeTab} onValueChange={(value) => { setActiveTab(value); if (value === 'low-stock') setStatusFilter('active'); }}><TabsList className="grid w-full grid-cols-3 sm:inline-flex sm:w-auto"><TabsTrigger value="all" data-testid="tab-all-items"><Package className="mr-2 h-4 w-4" />All items ({menuItems.length})</TabsTrigger><TabsTrigger value="low-stock" data-testid="tab-low-stock"><AlertTriangle className="mr-2 h-4 w-4" />Low stock ({lowStockItems.length})</TabsTrigger><TabsTrigger value="shopping-list" data-testid="tab-shopping-list">Shopping list ({shoppingList.length})</TabsTrigger></TabsList></Tabs>

        {loadError && hasAnyData ? <div className="rounded-panel border border-overdue/20 bg-overdue/5 px-4 py-3 text-sm text-overdue" role="alert">The latest refresh failed. Showing the last inventory snapshot.</div> : null}
        {loading && !hasAnyData ? <StatePanel variant="loading" title="Loading inventory" description="Preparing stock levels, low-stock flags, and the shopping list." /> : null}
        {loading && hasAnyData ? <div className="rounded-panel border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-primary" role="status">Refreshing inventory snapshot…</div> : null}
        {!loading && loadError && !hasAnyData ? <StatePanel variant="error" title="Inventory could not load" description="Check the local connection and try again." actionLabel="Try again" onAction={loadData} /> : null}

        {canRenderSnapshot && activeTab !== 'shopping-list' ? <>
          <section className="rounded-panel border border-credit/20 bg-credit/5 p-4 shadow-panel"><div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between"><div><div className="flex items-center gap-2"><Warehouse className="h-5 w-5 text-credit" /><h2 className="text-app-h3 font-semibold text-ink">Separate storage from sale stock</h2></div><p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">Only <strong className="text-ink">Ready to sell</strong> stock on the shelf or in the fridge can be ordered. Receive deliveries into Storage, then use <strong className="text-ink">Move from storage</strong> when items are physically put out.</p></div><div className="w-full shrink-0 lg:max-w-sm"><p className="mb-2 text-app-sm font-semibold text-muted-foreground">Adjusting location</p><SegmentedControl ariaLabel="Stock location to adjust" value={stockLocation} onValueChange={selectStockLocation} options={[{ value: 'ready', label: 'Ready to sell' }, { value: 'storage', label: 'Storage stock' }]} /></div></div></section>
          <section className="rounded-panel border border-border bg-surface p-4 shadow-panel" aria-label="Inventory filters">
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(220px,0.65fr)_minmax(220px,0.55fr)] xl:items-end">
              <label className="block min-w-0"><span className="mb-2 block text-app-sm font-semibold text-muted-foreground">Search items</span><div className="relative"><Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input data-testid="inventory-search-input" type="search" value={inventoryQuery} onChange={(event) => setInventoryQuery(event.target.value)} placeholder="Find by name or category" className="pl-12 pr-14" />{inventoryQuery && <button type="button" aria-label="Clear inventory search" onClick={() => setInventoryQuery('')} className="absolute right-1 top-1/2 flex min-h-14 min-w-14 -translate-y-1/2 items-center justify-center rounded-control text-muted-foreground hover:bg-accent hover:text-accent-foreground"><X className="h-5 w-5" /></button>}</div></label>
              <SearchableSelect label="Category" ariaLabel="Filter inventory by category" options={[{ value: 'all', label: 'All categories' }, ...inventoryCategories.map((option) => ({ value: option, label: option }))]} value={categoryFilter} onValueChange={setCategoryFilter} searchPlaceholder="Search categories" />
              <div>
                <div className="mb-2 text-app-sm font-semibold text-muted-foreground">Sort items</div>
                <SegmentedControl
                  ariaLabel="Sort inventory items"
                  value={inventorySort}
                  onValueChange={setInventorySort}
                  options={[
                    { value: 'name', label: 'Name' },
                    { value: 'ready-low', label: 'Ready stock (low first)' },
                    { value: 'storage-high', label: 'Storage (high first)' },
                    { value: 'category', label: 'Category' },
                  ]}
                />
              </div>
            </div>
            <div className="mt-4 grid gap-4 border-t border-border pt-4 lg:grid-cols-2"><div><div className="mb-2 flex items-center gap-2 text-app-sm font-semibold text-muted-foreground"><SlidersHorizontal className="h-4 w-4" />Status</div><SegmentedControl ariaLabel="Inventory status filter" value={statusFilter} onValueChange={setStatusFilter} options={[{ value: 'active', label: 'Active' }, { value: 'all', label: 'All' }, { value: 'archived', label: 'Archived' }]} /></div><div><div className="mb-2 text-app-sm font-semibold text-muted-foreground">Stock view</div><SegmentedControl ariaLabel="Inventory stock filter" value={stockFilter} onValueChange={setStockFilter} options={[{ value: 'all', label: 'All stock' }, { value: 'storage', label: 'Has storage' }, { value: 'not-ready', label: 'Needs moving' }]} /></div></div><p className="mt-3 text-sm text-muted-foreground">Showing <strong className="text-ink">{displayItems.length}</strong> of {sourceItems.length} item{sourceItems.length === 1 ? '' : 's'}.</p>
          </section>
        </> : null}

        {canRenderSnapshot && activeTab === 'shopping-list' ? <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5"><div className="flex flex-col gap-4 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-app-sm font-semibold uppercase tracking-[0.12em] text-credit">Purchase planning</p><h2 className="mt-1 text-app-h2 font-semibold text-ink">Shopping list</h2><p className="mt-1 text-sm text-muted-foreground">Print or export the current low-stock suggestions for the next shop.</p></div><div className="grid grid-cols-2 gap-2"><Button type="button" variant="outline" data-testid="print-shopping-list-btn" onClick={printShoppingList} disabled={shoppingList.length === 0} loading={printingShoppingList} loadingLabel="Preparing"><Printer /> Print</Button><Button type="button" data-testid="export-shopping-list-btn" onClick={exportShoppingList} disabled={shoppingList.length === 0} loading={exportingShoppingList} loadingLabel="Exporting" className="bg-success text-white hover:bg-success/90"><Download /> Export Excel</Button></div></div>{shoppingList.length === 0 ? <StatePanel variant="empty" title="No items need restocking" description="Items at or below their low-stock trigger will appear here." className="mt-4 min-h-40 border-0 shadow-none" /> : <div className="mt-4 space-y-2">{shoppingList.map((item, index) => <article key={index} className="flex flex-col gap-3 rounded-control border border-border bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between"><div><h3 className="text-app-h3 font-semibold text-ink">{item.name}</h3><p className="mt-1 text-sm text-muted-foreground">Ready {item.current_stock} · Flag at {item.reorder_trigger_level} · Target {item.reorder_level}</p></div><StatusBadge variant="success" className="self-start sm:self-auto">Buy {item.suggested_quantity}</StatusBadge></article>)}</div>}</section> : null}

        {canRenderSnapshot && activeTab !== 'shopping-list' ? displayItems.length === 0 ? <StatePanel variant="empty" title="No inventory items match" description="Try clearing a filter or searching for another item." /> : <><div className="space-y-3 md:hidden"><div className="rounded-control border border-primary/20 bg-primary/5 p-3 text-sm text-primary"><strong>Adjusting {stockLocation === 'ready' ? 'ready-to-sell shelf/fridge' : 'storage'} stock:</strong> Enter a positive or negative number, then tap Save.</div>{displayItems.map(renderStockCard)}</div><section className="hidden overflow-hidden rounded-panel border border-border bg-surface shadow-panel md:block" aria-label="Inventory table"><div className="border-b border-primary/20 bg-primary/5 p-4 text-sm text-primary"><strong>Adjusting {stockLocation === 'ready' ? 'ready-to-sell shelf/fridge' : 'storage'} stock:</strong> Type the amount to add (for example, <code className="rounded bg-surface px-2 py-0.5">12</code>) or remove (for example, <code className="rounded bg-surface px-2 py-0.5">-30</code>) directly, or use +/− for one-at-a-time changes. Save commits the adjustment.</div><Table><TableHeader className="bg-muted/60"><TableRow><TableHead>Item</TableHead><TableHead>{stockLocation === 'ready' ? 'Ready-to-sell' : 'Storage'} adjustment</TableHead><TableHead>Low-stock trigger / target</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader><TableBody>{displayItems.map(renderStockRow)}</TableBody></Table></section></> : null}
      </div>

      <Dialog open={Boolean(reconcileItem)} onOpenChange={(open) => { if (!open && !reconciling) setReconcileItem(null); }}><DialogContent onEscapeKeyDown={(event) => { if (reconciling) event.preventDefault(); }} onPointerDownOutside={(event) => { if (reconciling) event.preventDefault(); }}>{reconcileItem ? <><DialogHeader><DialogTitle className="flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-control bg-warning/10 text-warning"><ClipboardList className="h-5 w-5" /></span>Physical stock check</DialogTitle><DialogDescription>{reconcileItem.name} · confirm what is physically present. Saving replaces the digital quantity and records the variance for audit.</DialogDescription></DialogHeader><div className="grid gap-3 sm:grid-cols-2"><div className="rounded-control border border-border bg-muted/50 p-4"><p className="text-sm font-semibold text-muted-foreground">Location</p><select value={reconcileLocation} onChange={(event) => { const nextLocation = event.target.value; setReconcileLocation(nextLocation); setReconcileQuantity(String(nextLocation === 'ready' ? reconcileItem.current_stock : (reconcileItem.storage_stock || 0))); }} className="touch-select mt-2 w-full rounded-control border border-input bg-surface px-3 text-ink"><option value="ready">Ready / fridge</option><option value="storage">Storage</option></select></div><div className="rounded-control border border-border bg-muted/50 p-4"><p className="text-sm font-semibold text-muted-foreground">Digital quantity</p><p className="mt-2 text-2xl font-semibold tabular-nums text-ink">{reconcileLocation === 'ready' ? reconcileItem.current_stock : (reconcileItem.storage_stock || 0)}</p></div></div><label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Actual quantity found</span><Input data-testid="physical-check-quantity" type="number" min="0" step="1" inputMode="numeric" value={reconcileQuantity} onChange={(event) => setReconcileQuantity(event.target.value)} autoFocus /></label><label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Note (optional)</span><Input data-testid="physical-check-note" value={reconcileNote} onChange={(event) => setReconcileNote(event.target.value)} placeholder="For example: checked during restock day" /></label><div className="rounded-control border border-warning/25 bg-warning/5 p-4 text-sm leading-6 text-warning">Difference: <strong>{Number(reconcileQuantity || 0) - Number(reconcileLocation === 'ready' ? reconcileItem.current_stock : (reconcileItem.storage_stock || 0))}</strong>. The check is saved as an append-only audit record.</div><DialogFooter className="grid grid-cols-2"><Button type="button" variant="outline" data-escape-close onClick={() => setReconcileItem(null)} disabled={reconciling}>Cancel</Button><Button type="button" data-testid="physical-check-save-btn" onClick={submitPhysicalCheck} loading={reconciling} loadingLabel="Saving">Confirm check</Button></DialogFooter></> : null}</DialogContent></Dialog>

      <Dialog open={showReasonModal !== null} onOpenChange={(open) => { if (!open && !savingIds.has(showReasonModal)) { setShowReasonModal(null); setReasonInput(''); } }}><DialogContent onEscapeKeyDown={(event) => { if (savingIds.has(showReasonModal)) event.preventDefault(); }} onPointerDownOutside={(event) => { if (savingIds.has(showReasonModal)) event.preventDefault(); }}><DialogHeader><DialogTitle>Add a note (optional)</DialogTitle><DialogDescription>Add a reason for this adjustment, such as “Damaged” or “Correction after audit”. You can leave it blank.</DialogDescription></DialogHeader><Input data-testid="reason-modal-input" type="text" placeholder="Reason (optional)" value={reasonInput} onChange={(e) => setReasonInput(e.target.value)} autoFocus /><DialogFooter><Button type="button" variant="outline" data-escape-close onClick={() => { setShowReasonModal(null); setReasonInput(''); }} disabled={savingIds.has(showReasonModal)}>Cancel</Button><Button type="button" data-testid="reason-modal-save-btn" onClick={() => commitAdjustment(showReasonModal, reasonInput)} loading={savingIds.has(showReasonModal)} loadingLabel="Saving" className="bg-success text-white hover:bg-success/90">Save adjustment</Button></DialogFooter></DialogContent></Dialog>

      <Dialog open={Boolean(moveItem)} onOpenChange={(open) => { if (!open) resetMove(); }}><DialogContent className="max-w-2xl" onEscapeKeyDown={(event) => { if (movingStock) event.preventDefault(); }} onPointerDownOutside={(event) => { if (movingStock) event.preventDefault(); }}>{moveItem ? <><DialogHeader><div className="flex items-start gap-3"><div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-credit/10 text-credit"><ArrowRightLeft className="h-6 w-6" /></div><div><DialogTitle>Move stock to shelf/fridge</DialogTitle><DialogDescription>{moveItem.name}</DialogDescription></div></div></DialogHeader><div className="grid grid-cols-2 gap-3 text-center"><div className="rounded-control border border-credit/20 bg-credit/5 p-4 text-credit"><div className="text-app-sm font-semibold">In storage now</div><div className="mt-1 text-2xl font-semibold tabular-nums">{moveItem.storage_stock || 0}</div></div><div className="rounded-control border border-success/20 bg-success/5 p-4 text-success"><div className="text-app-sm font-semibold">Ready to sell now</div><div className="mt-1 text-2xl font-semibold tabular-nums">{moveItem.current_stock}</div></div></div><section className="rounded-control border border-border bg-muted/40 p-4 text-ink"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-semibold text-ink">Confirm Ready / shelf / fridge count</p><p className="mt-1 text-sm leading-6 text-muted-foreground">Count what is physically on the shelf or in the fridge before moving this batch. This check is required and stays separate from Storage.</p></div><StatusBadge variant="neutral">Required</StatusBadge></div><div className="mt-4 grid gap-3 sm:grid-cols-3"><div className="rounded-control border border-border bg-surface p-3"><p className="text-sm font-semibold text-muted-foreground">Digital quantity</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{moveExpectedReadyQuantity}</p></div><label className="block sm:col-span-2"><span className="mb-2 block text-sm font-semibold text-ink">Actual quantity found</span><Input data-testid="move-physical-check-quantity" type="number" min="0" step="1" inputMode="numeric" required value={moveActualReadyQuantity} onChange={(event) => setMoveActualReadyQuantity(event.target.value)} autoFocus /></label></div><div className="mt-3 rounded-control border border-border bg-surface p-3 text-sm text-muted-foreground">Signed difference: <strong className="text-ink">{formattedMoveReadyDifference}</strong> <span className="ml-1">(found minus digital)</span></div><label className="mt-3 block"><span className="mb-2 block text-sm font-semibold text-ink">Note (optional)</span><Input data-testid="move-physical-check-note" value={movePhysicalCheckNote} onChange={(event) => setMovePhysicalCheckNote(event.target.value)} placeholder="For example: counted during restock day" /></label></section><section className="rounded-control border border-warning/20 bg-warning/5 p-4 text-ink"><p className="font-semibold text-warning">Price outcome</p><div className="mt-3 grid grid-cols-2 gap-3 text-sm"><div><span className="block text-muted-foreground">Current fridge price</span><strong className="text-lg">${Number(moveItem.price).toFixed(2)}</strong></div><div><span className="block text-muted-foreground">Selected stock price</span><strong className="text-lg">{selectedMoveLine?.is_legacy || movePriceAction === 'keep_current_price' ? 'Current price remains' : moveLineId ? `$${Number(selectedMoveLine?.future_sale_price).toFixed(2)}` : moveLinesLoaded ? 'Choose stock' : 'Loading…'}</strong></div></div></section>{loadingMoveLines ? <StatePanel variant="loading" title="Loading storage price records" description="Preparing the available batch choices for this item." className="min-h-32 border-0 p-3 shadow-none" /> : moveLines.length ? <SearchableSelect label="Which storage stock are you physically moving?" options={moveLineOptions} value={moveLineId} onValueChange={(nextId) => { const nextLine = moveLines.find((line) => line.id === nextId); setMoveLineId(nextId); setMovePriceAction(nextLine?.is_legacy ? 'keep_current_price' : ''); setMoveQuantity('1'); }} searchPlaceholder="Search storage records" /> : moveLinesLoaded ? <div className="rounded-control bg-muted p-4 text-sm text-muted-foreground">No movable Storage stock was found for this item.</div> : <div className="rounded-control border border-overdue/20 bg-overdue/5 p-4 text-sm text-overdue">Could not load this item’s storage records. Try again before moving stock.</div>}{selectedMoveLine && !selectedMoveLine.is_legacy ? <fieldset><legend className="text-app-sm font-semibold text-ink">What should happen to the JoeRoom sale price?</legend><div className="mt-2 grid gap-2 sm:grid-cols-2"><Button type="button" variant={movePriceAction === 'keep_current_price' ? 'secondary' : 'outline'} onClick={() => setMovePriceAction('keep_current_price')} className={movePriceAction === 'keep_current_price' ? 'border-success/40 bg-success/10 text-success' : ''}><span className="text-left"><strong>Keep current ${Number(moveItem.price).toFixed(2)}</strong><span className="mt-1 block whitespace-normal text-sm font-normal">Do not queue a later price change.</span></span></Button><Button type="button" variant={movePriceAction === 'use_batch_price' ? 'secondary' : 'outline'} onClick={() => setMovePriceAction('use_batch_price')} className={movePriceAction === 'use_batch_price' ? 'border-primary/40 bg-primary/10 text-primary' : ''}><span className="text-left"><strong>Use batch price ${Number(selectedMoveLine.future_sale_price).toFixed(2)}</strong><span className="mt-1 block whitespace-normal text-sm font-normal">Policy 2 delays it until mixed stock sells out.</span></span></Button></div></fieldset> : null}<div><label className="text-app-lg font-semibold text-ink" htmlFor="move-to-sale-quantity-input">How many are you putting on the shelf or in the fridge?</label><TouchNumberInput data-testid="move-to-sale-quantity-input" id="move-to-sale-quantity-input" min={1} max={selectedMoveLine?.storage_quantity || moveItem.storage_stock || 0} value={moveQuantity} onChange={setMoveQuantity} ariaLabel="Move quantity" autoFocus className="mt-2" /><p className="mt-3 text-sm leading-6 text-muted-foreground">These items will become available for employees to order immediately. Storage stock stays unavailable until moved.</p></div><DialogFooter className="grid grid-cols-2"><Button type="button" variant="outline" data-escape-close onClick={resetMove} disabled={movingStock}>Cancel</Button><Button type="button" data-testid="confirm-move-to-sale-btn" onClick={() => moveToSale()} loading={movingStock} loadingLabel="Moving" disabled={loadingMoveLines || !moveLinesLoaded || (moveLines.length > 0 && !moveLineId) || Boolean(selectedMoveLine && !selectedMoveLine.is_legacy && !movePriceAction)} className="bg-success text-white hover:bg-success/90">Move to shelf/fridge</Button></DialogFooter></> : null}</DialogContent></Dialog>

      <AlertDialog open={Boolean(priceConflict)} onOpenChange={(open) => { if (!open && !movingStock) setPriceConflict(null); }}><AlertDialogContent onEscapeKeyDown={(event) => { if (movingStock) event.preventDefault(); }} onPointerDownOutside={(event) => { if (movingStock) event.preventDefault(); }}>{priceConflict ? <><AlertDialogHeader><AlertDialogTitle>Choose the next {priceConflict.item_name} price</AlertDialogTitle><AlertDialogDescription>The fridge remains at <strong>${Number(priceConflict.current_sale_price ?? priceConflict.current_price).toFixed(2)}</strong> until it is empty. These batches will be mixed, so choose one next price.</AlertDialogDescription></AlertDialogHeader><div className="grid gap-3 sm:grid-cols-2"><div className="rounded-control border border-credit/20 bg-credit/5 p-4"><p className="text-app-sm font-semibold text-credit">Already queued</p><p className="mt-2 text-lg font-semibold text-ink">${Number(priceConflict.queued.future_sale_price).toFixed(2)}</p><p className="text-sm text-muted-foreground">{priceConflict.queued.received_quantity || 'Unknown'} received on {priceConflict.queued.restock_date || 'an earlier restock'}</p></div><div className="rounded-control border border-warning/20 bg-warning/5 p-4"><p className="text-app-sm font-semibold text-warning">Incoming batch</p><p className="mt-2 text-lg font-semibold text-ink">${Number(priceConflict.incoming.future_sale_price).toFixed(2)}</p><p className="text-sm text-muted-foreground">{priceConflict.incoming.received_quantity} received on {priceConflict.incoming.restock_date}</p></div></div><AlertDialogFooter className="grid grid-cols-2"><Button type="button" variant="outline" onClick={() => moveToSale('keep_queued')} loading={movingStock} loadingLabel="Saving">Keep ${Number(priceConflict.queued.future_sale_price).toFixed(2)} next</Button><Button type="button" onClick={() => moveToSale('use_incoming')} loading={movingStock} loadingLabel="Saving" className="bg-success text-white hover:bg-success/90">Use ${Number(priceConflict.incoming.future_sale_price).toFixed(2)} next</Button><AlertDialogCancel data-escape-close disabled={movingStock} className="col-span-2">Cancel</AlertDialogCancel></AlertDialogFooter></> : null}</AlertDialogContent></AlertDialog>
    </PageContainer>
  );
};

export default Inventory;
