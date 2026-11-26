import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Archive, ArrowLeft, CheckCircle2, LockKeyhole, Pencil, Plus, Search, ShoppingBag, UserRound, X } from 'lucide-react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';

import PageContainer from '../components/layout/PageContainer';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { StatePanel } from '../components/ui/StatePanel';
import { StatusBadge } from '../components/ui/StatusBadge';
import { clearMerchSession, getMerchSession, saveMerchSession } from '../lib/merchSessionStorage';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const emptyItem = { name: '', price: '', cost_price: '', current_stock: '0' };

const Merch = () => {
  const navigate = useNavigate();
  const [initialSession] = useState(() => getMerchSession());
  const [committeePin, setCommitteePin] = useState('');
  const [sessionToken, setSessionToken] = useState(() => initialSession?.session_token || '');
  const [sessionExpiresAt, setSessionExpiresAt] = useState(() => initialSession?.expires_at || '');
  const [accessBusy, setAccessBusy] = useState(false);
  const [items, setItems] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [employeeQuery, setEmployeeQuery] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const [quantities, setQuantities] = useState({});
  const [loading, setLoading] = useState(Boolean(initialSession?.session_token));
  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const [manageMenu, setManageMenu] = useState(false);
  const [editingItemId, setEditingItemId] = useState(null);
  const [itemForm, setItemForm] = useState(emptyItem);
  const [savingItem, setSavingItem] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => () => {
    mountedRef.current = false;
  }, []);

  const clearSession = useCallback(() => {
    clearMerchSession();
    setSessionToken('');
    setSessionExpiresAt('');
  }, []);

  const exitMerch = useCallback(() => {
    clearSession();
    navigate('/employee-select');
  }, [clearSession, navigate]);

  const loadWorkspace = useCallback(async (token = sessionToken) => {
    if (!token) return;
    setLoading(true);
    try {
      const headers = { 'x-merch-session': token };
      const [itemsResponse, employeesResponse, purchasesResponse] = await Promise.all([
        axios.get(`${API}/merch/items`, { headers }),
        axios.get(`${API}/employees?active_only=true`),
        axios.get(`${API}/merch/purchases`, { headers }),
      ]);
      if (!mountedRef.current) return;
      setItems(Array.isArray(itemsResponse.data) ? itemsResponse.data : []);
      setEmployees(Array.isArray(employeesResponse.data) ? employeesResponse.data : []);
      setPurchases(Array.isArray(purchasesResponse.data) ? purchasesResponse.data : []);
    } catch (error) {
      if (!mountedRef.current) return;
      if (error.response?.status === 401) {
        clearSession();
        toast.error('The Merch session expired. Enter the PIN again.');
      } else {
        toast.error('Merch could not load. Try again.');
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [clearSession, sessionToken]);

  useEffect(() => {
    if (initialSession?.session_token) {
      loadWorkspace(initialSession.session_token);
    }
  }, [initialSession, loadWorkspace]);

  const openSession = async (event) => {
    event.preventDefault();
    if (!committeePin.trim() || accessBusy) return;
    setAccessBusy(true);
    try {
      const response = await axios.post(`${API}/committee/login`, { pin: committeePin.trim() });
      const token = response.data?.session_token;
      const expiresAt = response.data?.expires_at;
      if (!token || !expiresAt) {
        toast.error('Committee access did not return a Merch session. Try again.');
        return;
      }
      saveMerchSession(token, expiresAt);
      setSessionToken(token);
      setSessionExpiresAt(expiresAt);
      setCommitteePin('');
      await loadWorkspace(token);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'The committee PIN could not be accepted.');
    } finally {
      setAccessBusy(false);
    }
  };

  useEffect(() => {
    if (!sessionToken || !sessionExpiresAt) return undefined;

    const expiresAt = Date.parse(sessionExpiresAt);
    const delay = expiresAt - Date.now();
    if (!Number.isFinite(expiresAt) || delay <= 0) {
      clearSession();
      return undefined;
    }
    // Browser timers use a signed 32-bit delay. A persisted future token must
    // not wrap around and lock immediately; normal backend tokens are only
    // five minutes long.
    if (delay > 2147000000) return undefined;

    const timeoutId = window.setTimeout(clearSession, delay);
    return () => window.clearTimeout(timeoutId);
  }, [clearSession, sessionExpiresAt, sessionToken]);

  const filteredEmployees = useMemo(() => {
    const query = employeeQuery.trim().toLowerCase();
    if (!query) return employees.slice(0, 30);
    return employees.filter((employee) => `${employee.display_name} ${employee.service_number || ''}`.toLowerCase().includes(query)).slice(0, 30);
  }, [employeeQuery, employees]);

  const activeItems = useMemo(() => items.filter((item) => item.active), [items]);
  const cartLines = useMemo(
    () => activeItems
      .map((item) => ({ item, quantity: Math.max(0, Number.parseInt(quantities[item.id] || 0, 10) || 0) }))
      .filter((line) => line.quantity > 0),
    [activeItems, quantities],
  );
  const cartTotal = cartLines.reduce((total, line) => total + Number(line.item.price || 0) * line.quantity, 0);

  const updateQuantity = (item, nextValue) => {
    const next = Math.max(0, Math.min(Number(item.current_stock || 0), Number.parseInt(nextValue || 0, 10) || 0));
    setQuantities((previous) => ({ ...previous, [item.id]: next }));
  };

  const submitPurchase = async () => {
    if (!selectedEmployee || cartLines.length === 0 || purchaseBusy) return;
    setPurchaseBusy(true);
    try {
      const response = await axios.post(
        `${API}/merch/purchases`,
        { employee_id: selectedEmployee.id, items: cartLines.map((line) => ({ merch_item_id: line.item.id, quantity: line.quantity })) },
        { headers: { 'x-merch-session': sessionToken } },
      );
      toast.success(`Merch added to ${selectedEmployee.display_name}'s Joe Bill: $${Number(response.data.total_amount).toFixed(2)}`);
      setQuantities({});
      setSelectedEmployee(null);
      await loadWorkspace();
    } catch (error) {
      if (error.response?.status === 401) {
        clearSession();
        toast.error('The Merch session expired. Enter the PIN again.');
      } else {
        toast.error(error.response?.data?.detail || 'The merch purchase could not be saved.');
      }
    } finally {
      setPurchaseBusy(false);
    }
  };

  const resetItemForm = () => {
    setItemForm(emptyItem);
    setEditingItemId(null);
  };

  const saveItem = async (event) => {
    event.preventDefault();
    if (!itemForm.name.trim() || savingItem) return;
    setSavingItem(true);
    try {
      const payload = {
        name: itemForm.name.trim(),
        price: Number(itemForm.price || 0),
        cost_price: itemForm.cost_price === '' ? null : Number(itemForm.cost_price),
        current_stock: Math.max(0, Number.parseInt(itemForm.current_stock || 0, 10) || 0),
      };
      const config = { headers: { 'x-merch-session': sessionToken } };
      if (editingItemId) {
        await axios.put(`${API}/merch/items/${editingItemId}`, payload, config);
        toast.success('Merch item updated.');
      } else {
        await axios.post(`${API}/merch/items`, payload, config);
        toast.success('Merch item added.');
      }
      resetItemForm();
      await loadWorkspace();
    } catch (error) {
      if (error.response?.status === 401) {
        clearSession();
        toast.error('The Merch session expired. Enter the PIN again.');
      } else {
        toast.error(error.response?.data?.detail || 'The merch item could not be saved.');
      }
    } finally {
      setSavingItem(false);
    }
  };

  const editItem = (item) => {
    setEditingItemId(item.id);
    setItemForm({ name: item.name, price: String(item.price ?? ''), cost_price: item.cost_price == null ? '' : String(item.cost_price), current_stock: String(item.current_stock ?? 0) });
  };

  const archiveItem = async (item) => {
    if (!window.confirm(`Archive ${item.name}? Purchase history will remain available.`)) return;
    try {
      await axios.delete(`${API}/merch/items/${item.id}`, { headers: { 'x-merch-session': sessionToken } });
      toast.success(`${item.name} archived.`);
      await loadWorkspace();
    } catch (error) {
      if (error.response?.status === 401) {
        clearSession();
        toast.error('The Merch session expired. Enter the PIN again.');
      } else {
        toast.error(error.response?.data?.detail || 'The merch item could not be archived.');
      }
    }
  };

  if (!sessionToken) {
    return (
      <PageContainer as="main" className="bg-canvas" contentClassName="flex min-h-[100dvh] flex-col justify-center">
        <section className="mx-auto w-full max-w-lg rounded-panel border border-pie-day/25 bg-surface p-6 shadow-panel sm:p-8" aria-labelledby="merch-access-title">
          <div className="flex h-14 w-14 items-center justify-center rounded-control bg-pie-day text-pie-day-foreground shadow-control"><LockKeyhole className="h-7 w-7" aria-hidden="true" /></div>
          <StatusBadge variant="pieDay" className="mt-5">Committee access</StatusBadge>
          <h1 id="merch-access-title" className="mt-3 text-app-h1 font-semibold tracking-tight text-ink">SQN Merch</h1>
          <p className="mt-2 text-app-body leading-7 text-muted-foreground">Enter the committee PIN to choose a member and add merch to their Joe Bill.</p>
          <form onSubmit={openSession} className="mt-6 space-y-4">
            <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Committee PIN</span><Input autoFocus type="password" inputMode="numeric" value={committeePin} onInputCapture={(event) => setCommitteePin(event.currentTarget.value)} onChange={(event) => setCommitteePin(event.target.value)} placeholder="Enter committee PIN" /></label>
            <div className="grid gap-3 sm:grid-cols-2"><Button type="button" variant="outline" onClick={exitMerch}>Cancel</Button><Button type="submit" variant="pieDay" loading={accessBusy} loadingLabel="Checking PIN">Open Merch</Button></div>
          </form>
        </section>
      </PageContainer>
    );
  }

  return (
    <PageContainer as="main" className="bg-canvas" contentClassName="gap-5">
      <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div><Button type="button" variant="ghost" onClick={exitMerch} className="-ml-2 justify-start px-2 text-muted-foreground"><ArrowLeft /> Back to ordering</Button><p className="mt-4 text-app-sm font-semibold uppercase tracking-[0.12em] text-pie-day">Committee merch</p><h1 className="mt-1 text-app-h1 font-semibold tracking-tight text-ink">SQN Merch</h1><p className="mt-2 max-w-2xl text-app-body text-muted-foreground">Select the active JoeRoom employee, choose their merch, and confirm the charge before leaving this screen.</p></div>
        <div className="flex flex-wrap gap-2"><Button type="button" variant={manageMenu ? 'secondary' : 'outline'} onClick={() => setManageMenu((value) => !value)}><ShoppingBag /> {manageMenu ? 'Close menu editor' : 'Manage merch menu'}</Button><Button type="button" variant="outline" onClick={clearSession}>Lock</Button></div>
      </header>

      {manageMenu ? (
        <section className="rounded-panel border border-pie-day/25 bg-surface p-4 shadow-panel sm:p-5" aria-labelledby="merch-menu-editor-title">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><StatusBadge variant="pieDay">SQN Merch</StatusBadge><h2 id="merch-menu-editor-title" className="mt-2 text-app-h2 font-semibold text-ink">Edit the merch menu</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">Add flexible item names such as “T-Shirts - L”. Archived items remain in purchase history.</p></div>{editingItemId ? <Button type="button" variant="ghost" onClick={resetItemForm}><X /> Cancel edit</Button> : null}</div>
          <form onSubmit={saveItem} className="mt-5 grid gap-3 md:grid-cols-[minmax(0,2fr)_1fr_1fr_1fr_auto] md:items-end">
            <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Item name</span><Input value={itemForm.name} onChange={(event) => setItemForm({ ...itemForm, name: event.target.value })} placeholder="T-Shirts - L" /></label>
            <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Price ($)</span><Input type="number" min="0" step="0.01" value={itemForm.price} onChange={(event) => setItemForm({ ...itemForm, price: event.target.value })} /></label>
            <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Cost ($)</span><Input type="number" min="0" step="0.01" value={itemForm.cost_price} onChange={(event) => setItemForm({ ...itemForm, cost_price: event.target.value })} /></label>
            <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Stock</span><Input type="number" min="0" step="1" value={itemForm.current_stock} onChange={(event) => setItemForm({ ...itemForm, current_stock: event.target.value })} /></label>
            <Button type="submit" variant="pieDay" loading={savingItem} loadingLabel="Saving"><Plus /> {editingItemId ? 'Save' : 'Add'}</Button>
          </form>
          <div className="mt-5 divide-y divide-border rounded-control border border-border bg-muted/30">{items.length === 0 ? <p className="p-4 text-sm text-muted-foreground">No merch items have been added yet.</p> : items.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-3"><div><p className="font-semibold text-ink">{item.name}</p><p className="text-sm text-muted-foreground">${Number(item.price).toFixed(2)} · {item.current_stock} in stock · {item.active ? 'Active' : 'Archived'}</p></div><div className="flex gap-2"><Button type="button" size="sm" variant="outline" onClick={() => editItem(item)}><Pencil /> Edit</Button>{item.active ? <Button type="button" size="sm" variant="outline" onClick={() => archiveItem(item)} className="text-overdue"><Archive /> Archive</Button> : null}</div></div>)}</div>
        </section>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5" aria-labelledby="merch-employee-title">
          <div className="flex items-start gap-3"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-people/10 text-people"><UserRound className="h-5 w-5" /></div><div><h2 id="merch-employee-title" className="text-app-h2 font-semibold text-ink">Choose an employee</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">Search by name or service number.</p></div></div>
          <div className="relative mt-5"><Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" /><Input value={employeeQuery} onChange={(event) => setEmployeeQuery(event.target.value)} placeholder="Search employee" className="pl-12" /></div>
          <div className="mt-4 max-h-[32rem] space-y-2 overflow-y-auto pr-1">{filteredEmployees.map((employee) => <button key={employee.id} type="button" onClick={() => setSelectedEmployee(employee)} className={`flex min-h-16 w-full items-center justify-between gap-3 rounded-control border px-4 py-3 text-left motion-standard ${selectedEmployee?.id === employee.id ? 'border-people bg-people/10 shadow-control' : 'border-border bg-muted/30 hover:border-people/50 hover:bg-people/5'}`}><span className="min-w-0"><strong className="block truncate text-lg text-ink">{employee.display_name}</strong><span className="mt-1 block text-sm text-muted-foreground">Current Joe Bill ${Number(employee.balance || 0).toFixed(2)}</span></span>{selectedEmployee?.id === employee.id ? <CheckCircle2 className="h-6 w-6 shrink-0 text-people" /> : null}</button>)}{filteredEmployees.length === 0 ? <StatePanel variant="empty" title="No employees found" description="Try a different name or service number." className="min-h-40 shadow-none" /> : null}</div>
        </section>

        <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5" aria-labelledby="merch-selection-title">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><ShoppingBag className="h-5 w-5 text-pie-day" /><h2 id="merch-selection-title" className="text-app-h2 font-semibold text-ink">Merch to purchase</h2></div><p className="mt-1 text-sm leading-6 text-muted-foreground">{selectedEmployee ? `Charging ${selectedEmployee.display_name}` : 'Choose an employee first.'}</p></div>{loading ? <StatusBadge variant="neutral">Refreshing</StatusBadge> : null}</div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">{activeItems.map((item) => { const quantity = Number(quantities[item.id] || 0); const unavailable = Number(item.current_stock || 0) <= 0; return <article key={item.id} className={`rounded-panel border p-4 ${unavailable ? 'border-border bg-muted/40 opacity-65' : quantity ? 'border-pie-day/50 bg-pie-day/5' : 'border-border bg-surface'}`}><div className="flex items-start justify-between gap-3"><div><h3 className="text-app-h3 font-semibold text-ink">{item.name}</h3><p className="mt-1 text-sm text-muted-foreground">${Number(item.price).toFixed(2)} · {item.current_stock} available</p></div>{quantity ? <StatusBadge variant="pieDay">{quantity} selected</StatusBadge> : null}</div><div className="mt-4 flex items-center gap-2"><Input type="number" min="0" max={item.current_stock} step="1" value={quantity} disabled={unavailable} onChange={(event) => updateQuantity(item, event.target.value)} aria-label={`Quantity of ${item.name}`} /><span className="text-sm text-muted-foreground">quantity</span></div></article>; })}</div>
          {activeItems.length === 0 ? <StatePanel variant="empty" title="Merch menu is empty" description="Use Manage merch menu to add the first SQN Merch item." className="mt-5 min-h-40 shadow-none" /> : null}
          <div className="mt-5 rounded-panel border border-pie-day/25 bg-pie-day/5 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold text-pie-day">Purchase total</p><p className="mt-1 text-3xl font-semibold tabular-nums text-ink">${cartTotal.toFixed(2)}</p></div><Button type="button" variant="pieDay" onClick={submitPurchase} disabled={!selectedEmployee || cartLines.length === 0} loading={purchaseBusy} loadingLabel="Saving purchase">Add to Joe Bill</Button></div><p className="mt-3 text-sm leading-6 text-muted-foreground">The purchase is recorded separately as a Merch Bill and included in the next billing export.</p></div>
        </section>
      </div>
      {purchases.length > 0 ? <section className="rounded-panel border border-pie-day/25 bg-surface p-4 shadow-panel sm:p-5" aria-labelledby="merch-bill-history-title"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-app-sm font-semibold uppercase tracking-[0.12em] text-pie-day">Separate audit trail</p><h2 id="merch-bill-history-title" className="mt-1 text-app-h2 font-semibold text-ink">Recent Merch Bills</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">These charges are kept separately and will appear in the next Joe Bill export.</p></div><StatusBadge variant="pieDay">{purchases.length} recorded</StatusBadge></div><div className="mt-4 divide-y divide-border rounded-control border border-border bg-muted/20">{purchases.slice(0, 8).map((purchase) => <div key={purchase.id} className="flex flex-wrap items-center justify-between gap-3 p-3"><div><p className="font-semibold text-ink">{purchase.employee_name}</p><p className="text-sm text-muted-foreground">{purchase.items?.map((line) => `${line.quantity} × ${line.merch_item_name}`).join(', ') || 'Merch purchase'} · {purchase.exported ? 'Exported' : 'Waiting for billing export'}</p></div><p className="text-lg font-semibold tabular-nums text-pie-day">${Number(purchase.total_amount || 0).toFixed(2)}</p></div>)}</div></section> : null}
    </PageContainer>
  );
};

export default Merch;
