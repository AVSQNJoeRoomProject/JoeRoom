import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Archive, ArrowLeft, ArrowRightLeft, ClipboardList, FileText, Package, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import TouchNumberInput from '../components/ui/TouchNumberInput';

const API = `${process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000'}/api`;
const displayRestockDate = (value) => value
  ? new Date(`${value}T00:00:00`).toLocaleDateString('en-NZ', { day: '2-digit', month: '2-digit', year: 'numeric' })
  : 'Date not recorded';

export default function Storage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState('storage');
  const [storage, setStorage] = useState([]);
  const [runs, setRuns] = useState([]);
  const [move, setMove] = useState(null);
  const [quantity, setQuantity] = useState('1');
  const [movePriceAction, setMovePriceAction] = useState('');
  const [saving, setSaving] = useState(false);
  const [priceConflict, setPriceConflict] = useState(null);
  const [viewingReceipts, setViewingReceipts] = useState(null);
  const [correctionRun, setCorrectionRun] = useState(null);
  const [correctionLine, setCorrectionLine] = useState(null);
  const [correctionForm, setCorrectionForm] = useState(null);
  const [correcting, setCorrecting] = useState(false);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [priceGroup, setPriceGroup] = useState('all');

  const load = async () => {
    try {
      const [storageResponse, runsResponse, menuResponse] = await Promise.all([
        axios.get(`${API}/inventory/storage`),
        axios.get(`${API}/inventory/restocks`),
        axios.get(`${API}/menu-items`),
      ]);
      const menuItems = Object.fromEntries(menuResponse.data.map(item => [item.id, item]));
      const recordedByItem = storageResponse.data.reduce((totals, line) => ({ ...totals, [line.menu_item_id]: (totals[line.menu_item_id] || 0) + Number(line.storage_quantity || 0) }), {});
      const recordedStorage = storageResponse.data.map(line => ({
        ...line,
        category: line.category || menuItems[line.menu_item_id]?.category || 'Uncategorised',
        price_group: `$${Number(line.future_sale_price).toFixed(2)}`,
        current_sale_price: line.current_sale_price ?? menuItems[line.menu_item_id]?.price,
      }));
      const legacyStorage = menuResponse.data.flatMap(item => {
        const quantity = Math.max(0, Number(item.storage_stock || 0) - Number(recordedByItem[item.id] || 0));
        return quantity ? [{
          id: `legacy:${item.id}`,
          is_legacy: true,
          menu_item_id: item.id,
          menu_item_name: item.name,
          receipt_description: 'Legacy stock recorded before Restock History',
          storage_quantity: quantity,
          unit_cost: item.cost_price || 0,
          future_sale_price: item.price,
          current_sale_price: item.price,
          pending_sale_price: item.pending_sale_price,
          category: item.category || 'Uncategorised',
          price_group: item.price_group || `$${Number(item.price).toFixed(2)}`,
          restock_date: null,
          restock_run_id: null,
        }] : [];
      });
      setStorage([...recordedStorage, ...legacyStorage]);
      setRuns(runsResponse.data);
    } catch {
      toast.error('Could not load storage records');
    }
  };

  useEffect(() => { load(); }, []);

  const categories = useMemo(() => [...new Set(storage.map(line => line.category).filter(Boolean))].sort(), [storage]);
  const priceGroups = useMemo(() => [...new Set(storage.map(line => line.price_group).filter(Boolean))].sort((a, b) => Number(a.replace('$', '')) - Number(b.replace('$', ''))), [storage]);
  const visibleStorage = useMemo(() => {
    const query = search.trim().toLowerCase();
    return storage.filter(line => {
      if (category !== 'all' && line.category !== category) return false;
      if (priceGroup !== 'all' && line.price_group !== priceGroup) return false;
      return !query || `${line.menu_item_name} ${line.receipt_description} ${line.category} ${line.price_group}`.toLowerCase().includes(query);
    });
  }, [category, priceGroup, search, storage]);

  const completeMove = async (line, count, priceConflictChoice) => {
    const result = await axios.post(`${API}/inventory/move-to-sale`, {
      menu_item_id: line.menu_item_id,
      restock_line_id: line.is_legacy ? undefined : line.id,
      use_legacy_stock: Boolean(line.is_legacy),
      price_action: line.is_legacy ? 'keep_current_price' : movePriceAction,
      quantity: count,
      ...(priceConflictChoice ? { price_conflict_choice: priceConflictChoice } : {}),
    });
    toast.success(result.data.message);
    setMove(null);
    setMovePriceAction('');
    setPriceConflict(null);
    load();
  };

  const moveStock = async () => {
    const count = Number(quantity);
    if (!Number.isInteger(count) || count < 1 || count > move.storage_quantity) {
      toast.error('Choose a quantity available in this storage record');
      return;
    }
    if (!move.is_legacy && !movePriceAction) {
      toast.error('Choose whether to keep the current price or use this batch price');
      return;
    }
    setSaving(true);
    try {
      await completeMove(move, count);
    } catch (error) {
      const detail = error.response?.data?.detail;
      if (error.response?.status === 409 && detail?.code === 'mixed_price_decision_required') {
        setPriceConflict({ ...detail, line: move, quantity: count });
        return;
      }
      toast.error(detail || 'Could not move stock');
    } finally {
      setSaving(false);
    }
  };

  const resolvePriceConflict = async (choice) => {
    if (!priceConflict) return;
    setSaving(true);
    try {
      await completeMove(priceConflict.line, priceConflict.quantity, choice);
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Could not move stock');
    } finally {
      setSaving(false);
    }
  };

  const clearFilters = () => {
    setSearch('');
    setCategory('all');
    setPriceGroup('all');
  };

  const openCorrection = async (run) => {
    try {
      const response = await axios.get(`${API}/inventory/restocks/${run.id}`);
      const firstLine = response.data.lines[0];
      setCorrectionRun(response.data);
      setCorrectionLine(firstLine);
      setCorrectionForm({ receipt_description: firstLine.receipt_description, pack_count: firstLine.pack_count, units_per_pack: firstLine.units_per_pack, total_cost: firstLine.total_cost, future_sale_price: firstLine.future_sale_price, reason: '', remove_entire_line: false, remove_ready_stock: false });
    } catch {
      toast.error('Could not open this restock for correction');
    }
  };

  const chooseCorrectionLine = (lineId) => {
    const line = correctionRun.lines.find(candidate => candidate.id === lineId);
    setCorrectionLine(line);
    setCorrectionForm({ receipt_description: line.receipt_description, pack_count: line.pack_count, units_per_pack: line.units_per_pack, total_cost: line.total_cost, future_sale_price: line.future_sale_price, reason: '', remove_entire_line: false, remove_ready_stock: false });
  };

  const saveCorrection = async (event) => {
    event.preventDefault();
    setCorrecting(true);
    try {
      const response = await axios.post(`${API}/inventory/restock-lines/${correctionLine.id}/corrections`, {
        ...correctionForm,
        pack_count: Number(correctionForm.pack_count),
        units_per_pack: Number(correctionForm.units_per_pack),
        total_cost: Number(correctionForm.total_cost),
        future_sale_price: Number(correctionForm.future_sale_price),
      });
      toast.success(response.data.message);
      setCorrectionRun(null);
      setCorrectionLine(null);
      load();
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Could not save this correction');
    } finally {
      setCorrecting(false);
    }
  };

  return <div className="h-dvh overflow-y-scroll overscroll-contain bg-slate-50 p-4 pb-12 touch-pan-y sm:p-6" style={{ WebkitOverflowScrolling: 'touch' }}>
    <div className="mx-auto max-w-6xl">
      <button onClick={() => navigate('/inventory')} className="mb-4 flex min-h-12 items-center gap-2 font-semibold text-slate-600"><ArrowLeft /> Inventory</button>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div><p className="text-sm font-bold uppercase tracking-wide text-sky-700">Inventory</p><h1 className="text-3xl font-bold text-slate-900 sm:text-4xl" style={{ fontFamily: 'Outfit' }}>Storage & restock history</h1><p className="mt-1 text-slate-600">Storage tells you what is waiting now. History explains where it came from.</p></div>
        <button onClick={() => navigate('/restock')} className="min-h-14 rounded-xl bg-emerald-600 px-5 font-bold text-white">+ Record a restock</button>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2">
        <button onClick={() => setTab('storage')} className={`min-h-14 rounded-xl font-bold ${tab === 'storage' ? 'bg-sky-600 text-white' : 'border border-slate-200 bg-white text-slate-700'}`}><Archive className="mr-2 inline h-5 w-5" />In Storage ({storage.length})</button>
        <button onClick={() => setTab('history')} className={`min-h-14 rounded-xl font-bold ${tab === 'history' ? 'bg-slate-800 text-white' : 'border border-slate-200 bg-white text-slate-700'}`}><ClipboardList className="mr-2 inline h-5 w-5" />Restock History ({runs.length})</button>
      </div>

      {tab === 'storage' ? <>
        <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
            <label className="block flex-1"><span className="text-sm font-bold text-slate-700">Search Storage</span><div className="relative mt-1"><Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-slate-400" /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Type an item or receipt name" className="h-12 w-full rounded-xl border border-slate-300 py-2 pl-11 pr-12" />{search && <button type="button" aria-label="Clear storage search" onClick={() => setSearch('')} className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"><X className="h-5 w-5" /></button>}</div></label>
            <label className="block lg:w-60"><span className="text-sm font-bold text-slate-700">Category</span><select value={category} onChange={event => setCategory(event.target.value)} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3"><option value="all">All categories</option>{categories.map(option => <option key={option} value={option}>{option}</option>)}</select></label>
            <label className="block lg:w-44"><span className="text-sm font-bold text-slate-700">Price group</span><select value={priceGroup} onChange={event => setPriceGroup(event.target.value)} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3"><option value="all">All prices</option>{priceGroups.map(option => <option key={option} value={option}>{option}</option>)}</select></label>
            <button onClick={clearFilters} className="min-h-12 rounded-xl border border-slate-300 px-4 font-bold text-slate-700">Clear</button>
          </div>
          <p className="mt-3 text-sm text-slate-600">Showing <strong>{visibleStorage.length}</strong> of {storage.length} storage record{storage.length === 1 ? '' : 's'}.</p>
        </section>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleStorage.length ? visibleStorage.map(line => <article key={line.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-start justify-between gap-3"><div><h2 className="text-xl font-bold text-slate-900">{line.menu_item_name}</h2><p className="text-sm text-slate-500">{line.receipt_description}</p><p className="mt-1 text-xs font-semibold text-sky-700">{line.category}{line.price_group ? ` · ${line.price_group}` : ''}</p></div><span className="rounded-full bg-sky-100 px-3 py-1 text-sm font-bold text-sky-800">{line.storage_quantity} stored</span></div>
            <div className="mt-4 grid grid-cols-2 gap-2 text-sm"><div className="rounded-xl bg-slate-50 p-3"><div className="text-slate-500">Supplier cost</div><strong>${Number(line.unit_cost).toFixed(2)} each</strong></div><div className="rounded-xl bg-emerald-50 p-3"><div className="text-emerald-700">Future sale price</div><strong className="text-emerald-800">${Number(line.future_sale_price).toFixed(2)}</strong></div></div>
            <p className="mt-3 text-sm font-semibold text-slate-700">{line.is_legacy ? 'Recorded before Restock History' : `Received: ${displayRestockDate(line.restock_date)}`}</p>{!line.is_legacy && <p className="mt-1 text-xs text-slate-500">Restock record: {line.restock_run_id}</p>}
            <button onClick={() => { setMove(line); setQuantity('1'); setMovePriceAction(line.is_legacy ? 'keep_current_price' : ''); }} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-sky-200 font-bold text-sky-800"><ArrowRightLeft className="h-5 w-5" />Move to fridge</button>
          </article>) : <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center text-slate-500"><Package className="mx-auto mb-3 h-10 w-10" />{storage.length ? 'No stored items match these filters.' : 'No recorded stock is waiting in Storage yet.'}</div>}
        </div>
      </> : <div className="mt-5 space-y-3">
        {runs.length ? runs.map(run => <article key={run.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-bold text-blue-700">{run.id}</h2><p className="text-lg font-bold text-slate-900">{run.supplier_summary || 'Supplier not recorded'}</p><p className="text-sm text-slate-500">{displayRestockDate(run.restock_date)} · {run.line_count} receipt lines · {run.receipt_files?.length || 0} receipt file(s)</p></div><div className="text-xl font-bold text-slate-900">${Number(run.total_cost).toFixed(2)}</div></div>
          {run.notes && <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">{run.notes}</p>}
          <div className="mt-4 flex flex-wrap gap-3">{!!run.receipt_files?.length && <button onClick={() => setViewingReceipts(run)} className="flex min-h-12 items-center gap-2 rounded-xl border-2 border-blue-200 px-4 font-bold text-blue-800"><FileText className="h-5 w-5" />View receipt{run.receipt_files.length === 1 ? '' : 's'}</button>}<button onClick={() => openCorrection(run)} className="min-h-12 rounded-xl border-2 border-amber-200 px-4 font-bold text-amber-900">Correct restock</button></div>
        </article>) : <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center text-slate-500">No restock history has been recorded yet.</div>}
      </div>}
    </div>

    {move && <div className="fixed inset-0 z-50 flex items-end bg-black/50 p-0 sm:items-center sm:justify-center sm:p-4"><div className="max-h-dvh w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-lg sm:rounded-3xl"><div className="flex justify-between gap-3"><div><h2 className="text-2xl font-bold text-slate-900" style={{ fontFamily: 'Outfit' }}>Move to fridge</h2><p className="text-slate-600">{move.menu_item_name} · {move.storage_quantity} in this storage record</p></div><button data-escape-close onClick={() => { setMove(null); setMovePriceAction(''); }} className="p-2 text-slate-500"><X /></button></div><div className="mt-5 rounded-2xl bg-amber-50 p-4 text-amber-900"><strong>Check the price outcome first.</strong><div className="mt-3 grid grid-cols-2 gap-2 text-sm"><div className="rounded-xl bg-white/70 p-3"><span className="block text-amber-800">Current fridge price</span><strong className="text-lg">${Number(move.current_sale_price).toFixed(2)}</strong></div><div className="rounded-xl bg-white/70 p-3"><span className="block text-amber-800">{move.is_legacy ? 'Legacy stock' : "This batch's planned price"}</span><strong className="text-lg">{move.is_legacy || movePriceAction === 'keep_current_price' ? 'Current price remains' : `$${Number(move.future_sale_price).toFixed(2)}`}</strong></div></div>{move.pending_sale_price != null && !move.is_legacy && <p className="mt-2 text-sm">A next price of <strong>${Number(move.pending_sale_price).toFixed(2)}</strong> is already queued. Choosing to keep the current price will clear that queued change.</p>}</div>{!move.is_legacy && <fieldset className="mt-4"><legend className="text-sm font-bold text-slate-800">What should happen to the JoeRoom sale price?</legend><div className="mt-2 grid gap-2 sm:grid-cols-2"><button type="button" onClick={() => setMovePriceAction('keep_current_price')} className={`min-h-16 rounded-xl border-2 p-3 text-left text-sm ${movePriceAction === 'keep_current_price' ? 'border-emerald-500 bg-emerald-50 text-emerald-950' : 'border-slate-200 text-slate-700'}`}><strong>Keep current ${Number(move.current_sale_price).toFixed(2)}</strong><span className="mt-1 block font-normal">Do not queue a later change.</span></button><button type="button" onClick={() => setMovePriceAction('use_batch_price')} className={`min-h-16 rounded-xl border-2 p-3 text-left text-sm ${movePriceAction === 'use_batch_price' ? 'border-blue-500 bg-blue-50 text-blue-950' : 'border-slate-200 text-slate-700'}`}><strong>Use batch price ${Number(move.future_sale_price).toFixed(2)}</strong><span className="mt-1 block font-normal">Policy 2 delays it while stock is mixed.</span></button></div></fieldset>}<label className="mt-5 block font-bold text-slate-800">How many are you physically putting in the fridge?</label><TouchNumberInput min={1} max={move.storage_quantity} value={quantity} onChange={setQuantity} ariaLabel="Quantity to move to fridge" className="mt-2" /><button disabled={saving || (!move.is_legacy && !movePriceAction)} onClick={moveStock} className="mt-5 min-h-14 w-full rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-60">{saving ? 'Moving…' : 'Confirm move to fridge'}</button></div></div>}
    {priceConflict && <div className="fixed inset-0 z-[80] flex items-end bg-slate-950/60 p-0 sm:items-center sm:justify-center sm:p-4"><div className="w-full rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-xl sm:rounded-3xl"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold uppercase tracking-wide text-amber-700">Price decision required</p><h2 className="text-2xl font-bold text-slate-900" style={{ fontFamily: 'Outfit' }}>Choose the next {priceConflict.item_name} price</h2></div><button onClick={() => setPriceConflict(null)} className="p-2 text-slate-500"><X /></button></div><p className="mt-3 text-slate-600">The fridge remains at <strong>${Number(priceConflict.current_price).toFixed(2)}</strong> until it is empty. These batches will be physically mixed, so choose one price for all of them after that.</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><section className="rounded-2xl border border-sky-200 bg-sky-50 p-4"><p className="text-sm font-bold text-sky-800">Already queued</p><p className="mt-2 font-semibold text-slate-900">{priceConflict.queued.received_quantity || 'Unknown'} received {displayRestockDate(priceConflict.queued.restock_date)}</p><p className="text-sm text-slate-600">{priceConflict.queued.moved_quantity ? `${priceConflict.queued.moved_quantity} moved to the fridge` : 'Earlier storage batch'}</p><p className="mt-2 text-lg font-bold text-sky-900">${Number(priceConflict.queued.future_sale_price).toFixed(2)} next</p></section><section className="rounded-2xl border border-amber-200 bg-amber-50 p-4"><p className="text-sm font-bold text-amber-800">Incoming batch</p><p className="mt-2 font-semibold text-slate-900">{priceConflict.incoming.received_quantity} received {displayRestockDate(priceConflict.incoming.restock_date)}</p><p className="text-sm text-slate-600">{priceConflict.quantity} being moved now</p><p className="mt-2 text-lg font-bold text-amber-900">${Number(priceConflict.incoming.future_sale_price).toFixed(2)} next</p></section></div><p className="mt-4 text-sm text-slate-600">You will see this choice again whenever another differently priced batch is added to non-empty fridge stock.</p><div className="mt-5 grid gap-3 sm:grid-cols-2"><button disabled={saving} onClick={() => resolvePriceConflict('keep_queued')} className="min-h-14 rounded-xl border-2 border-sky-300 font-bold text-sky-900 disabled:opacity-60">Keep ${Number(priceConflict.queued.future_sale_price).toFixed(2)} next</button><button disabled={saving} onClick={() => resolvePriceConflict('use_incoming')} className="min-h-14 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-60">Use ${Number(priceConflict.incoming.future_sale_price).toFixed(2)} next</button></div></div></div>}
    {viewingReceipts && <div className="fixed inset-0 z-[60] bg-slate-950/60 p-3 sm:p-6"><div className="mx-auto flex h-full max-w-5xl flex-col rounded-3xl bg-white shadow-2xl"><div className="flex items-center justify-between gap-4 border-b border-slate-200 p-4 sm:p-5"><div><h2 className="text-xl font-bold text-slate-900">Receipts for {viewingReceipts.id}</h2><p className="text-sm text-slate-600">{viewingReceipts.supplier_summary || 'Restock receipt'}</p></div><button onClick={() => setViewingReceipts(null)} className="rounded-xl p-3 text-slate-600"><X /></button></div><div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">{viewingReceipts.receipt_files.map((receipt, index) => <section key={`${receipt.file_name}-${index}`} className="rounded-2xl border border-slate-200 p-3"><h3 className="mb-3 text-sm font-bold text-slate-700">{receipt.file_name || `Receipt ${index + 1}`}</h3>{receipt.file_data?.startsWith('data:image/') ? <img src={receipt.file_data} alt={receipt.file_name || `Receipt ${index + 1}`} className="mx-auto max-h-[70dvh] max-w-full rounded-lg object-contain" /> : receipt.file_data?.startsWith('data:application/pdf') ? <iframe title={receipt.file_name || `Receipt ${index + 1}`} src={receipt.file_data} className="h-[70dvh] w-full rounded-lg border border-slate-200" /> : <p className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">This receipt file cannot be previewed here.</p>}</section>)}</div></div></div>}
    {correctionRun && correctionLine && correctionForm && <div className="fixed inset-0 z-[70] bg-slate-950/60 p-3 sm:p-6"><form onSubmit={saveCorrection} className="mx-auto flex h-full max-w-2xl flex-col rounded-3xl bg-white shadow-2xl"><div className="flex items-center justify-between gap-4 border-b border-slate-200 p-4 sm:p-5"><div><h2 className="text-xl font-bold text-slate-900">Correct restock</h2><p className="text-sm text-slate-600">The original entry stays on record. Past purchases and billing are never changed.</p></div><button type="button" onClick={() => setCorrectionRun(null)} className="rounded-xl p-3 text-slate-600"><X /></button></div><div className="flex-1 overflow-y-auto p-4 sm:p-5"><label className="block text-sm font-bold text-slate-700">Restock item<select value={correctionLine.id} onChange={event => chooseCorrectionLine(event.target.value)} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3 font-normal">{correctionRun.lines.map(line => <option key={line.id} value={line.id}>{line.menu_item_name} — {line.receipt_description}</option>)}</select></label><p className="mt-2 text-sm text-slate-600">Currently: {correctionLine.storage_quantity} in Storage{correctionLine.ready_quantity ? ` · ${correctionLine.ready_quantity} moved to the fridge` : ''}. {correctionLine.corrections?.length ? `${correctionLine.corrections.length} earlier correction(s) recorded.` : 'No earlier corrections.'}</p><label className="mt-4 flex gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-red-950"><input type="checkbox" checked={correctionForm.remove_entire_line} onChange={event => setCorrectionForm(current => ({ ...current, remove_entire_line: event.target.checked, remove_ready_stock: false }))} className="mt-1 h-5 w-5" /><span><strong>Remove this incorrect item</strong><br /><span className="text-sm">Removes its remaining stock from Storage and leaves an audit record.</span></span></label>{correctionForm.remove_entire_line ? <>{correctionLine.ready_quantity > 0 && <label className="mt-3 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950"><input type="checkbox" checked={correctionForm.remove_ready_stock} onChange={event => setCorrectionForm(current => ({ ...current, remove_ready_stock: event.target.checked }))} className="mt-1 h-5 w-5" /><span><strong>Also remove its still-unsold fridge stock</strong><br /><span className="text-sm">Only use this when the physical item should not have been in JoeRoom. Past purchases remain unchanged.</span></span></label>}<p className="mt-3 text-sm text-red-800">This does not delete the receipt or original record. It records why the item was removed and adjusts the selected stock location.</p></> : <div className="mt-4 grid gap-3 sm:grid-cols-2"><label><span className="text-sm font-bold text-slate-700">Receipt description</span><input value={correctionForm.receipt_description} onChange={event => setCorrectionForm(current => ({ ...current, receipt_description: event.target.value }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><label><span className="text-sm font-bold text-slate-700">Receipt total ($)</span><input inputMode="decimal" value={correctionForm.total_cost} onChange={event => setCorrectionForm(current => ({ ...current, total_cost: event.target.value }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><label><span className="text-sm font-bold text-slate-700">Packages bought</span><input inputMode="numeric" value={correctionForm.pack_count} onChange={event => setCorrectionForm(current => ({ ...current, pack_count: event.target.value }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><label><span className="text-sm font-bold text-slate-700">Items per package</span><input inputMode="numeric" value={correctionForm.units_per_pack} onChange={event => setCorrectionForm(current => ({ ...current, units_per_pack: event.target.value }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><label><span className="text-sm font-bold text-slate-700">Correct future sale price ($)</span><input inputMode="decimal" value={correctionForm.future_sale_price} onChange={event => setCorrectionForm(current => ({ ...current, future_sale_price: event.target.value }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label></div>}<label className="mt-4 block text-sm font-bold text-slate-700">Why is this being corrected?<textarea required value={correctionForm.reason} onChange={event => setCorrectionForm(current => ({ ...current, reason: event.target.value }))} placeholder="e.g. Receipt reader read $33.99 instead of $23.99" className="mt-1 min-h-24 w-full rounded-xl border border-slate-300 p-3 font-normal" /></label></div><div className="grid grid-cols-2 gap-3 border-t border-slate-200 p-4 sm:p-5"><button type="button" onClick={() => setCorrectionRun(null)} className="min-h-12 rounded-xl border border-slate-300 font-bold text-slate-700">Cancel</button><button disabled={correcting} type="submit" className="min-h-12 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-60">{correcting ? 'Saving…' : correctionForm.remove_entire_line ? 'Record removal' : 'Save correction'}</button></div></form></div>}
  </div>;
}
