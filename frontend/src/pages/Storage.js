import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Archive, ArrowLeft, ArrowRightLeft, ClipboardList, FileText, Package, Search, X } from 'lucide-react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import TouchNumberInput from '../components/ui/TouchNumberInput';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import SearchableSelect from '../components/ui/SearchableSelect';
import { StatePanel } from '../components/ui/StatePanel';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs';
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../components/ui/alert-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import PageContainer from '../components/layout/PageContainer';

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
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const load = async () => {
    setLoading(true);
    setLoadError(false);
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
      setLoadError(false);
    } catch {
      setLoadError(true);
      toast.error('Could not load storage records');
    } finally {
      setLoading(false);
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

  const closeMove = () => {
    if (saving) return;
    setMove(null);
    setMovePriceAction('');
  };

  const hasData = storage.length > 0 || runs.length > 0;
  const canRenderSnapshot = !loading && (!loadError || hasData);
  const correctionLineOptions = correctionRun?.lines?.map(line => ({ value: line.id, label: `${line.menu_item_name} — ${line.receipt_description}` })) || [];

  return (
    <PageContainer as="main" className="touch-pan-y" contentClassName="gap-5">
      <div aria-busy={loading || undefined}>
        <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between"><div><button type="button" onClick={() => navigate('/inventory')} className="mb-3 inline-flex min-h-14 items-center gap-2 rounded-control px-2 text-sm font-semibold text-muted-foreground motion-color hover:bg-accent hover:text-accent-foreground"><ArrowLeft className="h-5 w-5" /> Inventory</button><p className="text-app-sm font-semibold uppercase tracking-[0.12em] text-credit">Inventory records</p><h1 className="mt-1 text-app-h1 font-semibold tracking-tight text-ink">Storage and restock history</h1><p className="mt-2 max-w-2xl text-app-body text-muted-foreground">Storage tells you what is waiting now. History explains where it came from.</p></div><Button type="button" onClick={() => navigate('/restock')} className="bg-success text-white hover:bg-success/90"><ClipboardList /> Record a restock</Button></header>

        <section className="grid gap-3 sm:grid-cols-3"><div className="rounded-panel border border-credit/20 bg-credit/5 p-4 shadow-panel"><p className="text-app-sm font-semibold text-credit">Waiting in Storage</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{storage.length}</p><p className="mt-1 text-sm text-muted-foreground">Batch records still available to move</p></div><div className="rounded-panel border border-success/20 bg-success/5 p-4 shadow-panel"><p className="text-app-sm font-semibold text-success">Restock runs</p><p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{runs.length}</p><p className="mt-1 text-sm text-muted-foreground">Immutable purchase history</p></div><div className="rounded-panel border border-warning/20 bg-warning/5 p-4 shadow-panel"><p className="text-app-sm font-semibold text-warning">Audit ready</p><p className="mt-1 text-app-h3 font-semibold text-ink">Originals stay</p><p className="mt-1 text-sm text-muted-foreground">Corrections append an audit record</p></div></section>

        <Tabs value={tab} onValueChange={setTab}><TabsList className="grid w-full grid-cols-2 sm:inline-flex sm:w-auto"><TabsTrigger value="storage"><Archive className="mr-2 h-4 w-4" />In Storage ({storage.length})</TabsTrigger><TabsTrigger value="history"><ClipboardList className="mr-2 h-4 w-4" />Restock history ({runs.length})</TabsTrigger></TabsList></Tabs>
        {loadError && hasData ? <div className="rounded-panel border border-overdue/20 bg-overdue/5 px-4 py-3 text-sm text-overdue" role="alert">The latest refresh failed. Showing the last storage snapshot.</div> : null}
        {loading && !hasData ? <StatePanel variant="loading" title="Loading storage records" description="Preparing current batches, restock history, and audit details." /> : null}
        {loading && hasData ? <div className="rounded-panel border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-primary" role="status">Refreshing storage snapshot…</div> : null}
        {!loading && loadError && !hasData ? <StatePanel variant="error" title="Storage could not load" description="Check the local connection and try again." actionLabel="Try again" onAction={load} /> : null}

        {canRenderSnapshot && tab === 'storage' ? <>
          <section className="rounded-panel border border-border bg-surface p-4 shadow-panel"><div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_220px_220px_auto] xl:items-end"><label className="block"><span className="mb-2 block text-app-sm font-semibold text-muted-foreground">Search storage</span><div className="relative"><Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Type an item or receipt name" className="pl-12 pr-14" />{search && <button type="button" aria-label="Clear storage search" onClick={() => setSearch('')} className="absolute right-1 top-1/2 flex min-h-14 min-w-14 -translate-y-1/2 items-center justify-center rounded-control text-muted-foreground hover:bg-accent hover:text-accent-foreground"><X className="h-5 w-5" /></button>}</div></label><SearchableSelect label="Category" options={[{ value: 'all', label: 'All categories' }, ...categories.map(option => ({ value: option, label: option }))]} value={category} onValueChange={setCategory} searchPlaceholder="Search categories" /><SearchableSelect label="Price group" options={[{ value: 'all', label: 'All prices' }, ...priceGroups.map(option => ({ value: option, label: option }))]} value={priceGroup} onValueChange={setPriceGroup} searchPlaceholder="Search price groups" /><Button type="button" variant="outline" onClick={clearFilters}>Clear filters</Button></div><p className="mt-3 text-sm text-muted-foreground">Showing <strong className="text-ink">{visibleStorage.length}</strong> of {storage.length} storage record{storage.length === 1 ? '' : 's'}.</p></section>

          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{visibleStorage.length ? visibleStorage.map(line => <article key={line.id} className="flex flex-col rounded-panel border border-border bg-surface p-4 shadow-panel"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="truncate text-app-h3 font-semibold text-ink">{line.menu_item_name}</h2><p className="mt-1 text-sm text-muted-foreground">{line.receipt_description}</p><p className="mt-2 text-xs font-semibold text-credit">{line.category}{line.price_group ? ` · ${line.price_group}` : ''}</p></div><StatusBadge variant="credit" className="shrink-0">{line.storage_quantity} stored</StatusBadge></div><div className="mt-4 grid grid-cols-2 gap-2 text-sm"><div className="rounded-control bg-muted/50 p-3"><div className="text-muted-foreground">Supplier cost</div><strong className="text-ink">${Number(line.unit_cost).toFixed(2)} each</strong></div><div className="rounded-control bg-success/5 p-3"><div className="text-success">Future sale price</div><strong className="text-success">${Number(line.future_sale_price).toFixed(2)}</strong></div></div><p className="mt-3 text-sm font-semibold text-ink">{line.is_legacy ? 'Recorded before Restock History' : `Received: ${displayRestockDate(line.restock_date)}`}</p>{!line.is_legacy && <p className="mt-1 text-xs text-muted-foreground">Restock record: {line.restock_run_id}</p>}<Button type="button" variant="outline" onClick={() => { setMove(line); setQuantity('1'); setMovePriceAction(line.is_legacy ? 'keep_current_price' : ''); }} className="mt-4 w-full border-credit/30 text-credit hover:border-credit hover:bg-credit/10"><ArrowRightLeft className="h-5 w-5" /> Move to fridge</Button></article>) : <StatePanel variant="empty" title={storage.length ? 'No stored items match' : 'No recorded stock is waiting in Storage yet'} description={storage.length ? 'Try clearing a filter or searching for another batch.' : 'Record a restock when a delivery arrives, or adjust Storage stock from Inventory.'} className="col-span-full" />}</section>
        </> : null}

        {canRenderSnapshot && tab === 'history' ? <section className="space-y-3">{runs.length ? runs.map(run => <article key={run.id} className="rounded-panel border border-border bg-surface p-4 shadow-panel"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-app-sm font-semibold text-primary">{run.id}</p><h2 className="mt-1 text-app-h3 font-semibold text-ink">{run.supplier_summary || 'Supplier not recorded'}</h2><p className="mt-1 text-sm text-muted-foreground">{displayRestockDate(run.restock_date)} · {run.line_count} receipt lines · {run.receipt_files?.length || 0} receipt file(s)</p></div><p className="text-xl font-semibold tabular-nums text-ink">${Number(run.total_cost).toFixed(2)}</p></div>{run.notes && <p className="mt-3 rounded-control bg-muted/50 p-3 text-sm text-muted-foreground">{run.notes}</p>}<div className="mt-4 flex flex-wrap gap-2">{!!run.receipt_files?.length && <Button type="button" variant="outline" onClick={() => setViewingReceipts(run)} className="border-primary/20 text-primary"><FileText className="h-5 w-5" /> View receipt{run.receipt_files.length === 1 ? '' : 's'}</Button>}<Button type="button" variant="outline" onClick={() => openCorrection(run)} className="border-warning/30 text-warning hover:bg-warning/5">Correct restock</Button></div></article>) : <StatePanel variant="empty" title="No restock history yet" description="Completed restock runs will appear here with receipt files and correction history." />}</section> : null}
      </div>

      <Dialog open={Boolean(move)} onOpenChange={(open) => { if (!open) closeMove(); }}><DialogContent className="max-w-2xl" onEscapeKeyDown={(event) => { if (saving) event.preventDefault(); }} onPointerDownOutside={(event) => { if (saving) event.preventDefault(); }}>{move ? <><DialogHeader><DialogTitle>Move to fridge</DialogTitle><DialogDescription>{move.menu_item_name} · {move.storage_quantity} in this storage record</DialogDescription></DialogHeader><section className="rounded-control border border-warning/20 bg-warning/5 p-4 text-ink"><strong className="text-warning">Check the price outcome first.</strong><div className="mt-3 grid grid-cols-2 gap-2 text-sm"><div className="rounded-control bg-surface/70 p-3"><span className="block text-muted-foreground">Current fridge price</span><strong className="text-lg">${Number(move.current_sale_price).toFixed(2)}</strong></div><div className="rounded-control bg-surface/70 p-3"><span className="block text-muted-foreground">{move.is_legacy ? 'Legacy stock' : "This batch's planned price"}</span><strong className="text-lg">{move.is_legacy || movePriceAction === 'keep_current_price' ? 'Current price remains' : `$${Number(move.future_sale_price).toFixed(2)}`}</strong></div></div>{move.pending_sale_price != null && !move.is_legacy && <p className="mt-2 text-sm">A next price of <strong>${Number(move.pending_sale_price).toFixed(2)}</strong> is already queued. Choosing to keep the current price will clear that queued change.</p>}</section>{!move.is_legacy && <fieldset><legend className="text-app-sm font-semibold text-ink">What should happen to the JoeRoom sale price?</legend><div className="mt-2 grid gap-2 sm:grid-cols-2"><Button type="button" variant={movePriceAction === 'keep_current_price' ? 'secondary' : 'outline'} onClick={() => setMovePriceAction('keep_current_price')} className={movePriceAction === 'keep_current_price' ? 'border-success/40 bg-success/10 text-success' : ''}><span className="text-left"><strong>Keep current ${Number(move.current_sale_price).toFixed(2)}</strong><span className="mt-1 block whitespace-normal text-sm font-normal">Do not queue a later change.</span></span></Button><Button type="button" variant={movePriceAction === 'use_batch_price' ? 'secondary' : 'outline'} onClick={() => setMovePriceAction('use_batch_price')} className={movePriceAction === 'use_batch_price' ? 'border-primary/40 bg-primary/10 text-primary' : ''}><span className="text-left"><strong>Use batch price ${Number(move.future_sale_price).toFixed(2)}</strong><span className="mt-1 block whitespace-normal text-sm font-normal">Policy 2 delays it while stock is mixed.</span></span></Button></div></fieldset>}<label className="text-app-lg font-semibold text-ink" htmlFor="storage-move-quantity">How many are you physically putting in the fridge?</label><TouchNumberInput id="storage-move-quantity" min={1} max={move.storage_quantity} value={quantity} onChange={setQuantity} ariaLabel="Quantity to move to fridge" className="mt-2" /><DialogFooter><Button type="button" variant="outline" data-escape-close onClick={closeMove} disabled={saving}>Cancel</Button><Button type="button" onClick={moveStock} loading={saving} loadingLabel="Moving" disabled={!move.is_legacy && !movePriceAction} className="bg-success text-white hover:bg-success/90">Confirm move to fridge</Button></DialogFooter></> : null}</DialogContent></Dialog>

      <AlertDialog open={Boolean(priceConflict)} onOpenChange={() => {}}><AlertDialogContent onEscapeKeyDown={event => event.preventDefault()} onPointerDownOutside={event => event.preventDefault()}>{priceConflict ? <><AlertDialogHeader><AlertDialogTitle>Choose the next {priceConflict.item_name} price</AlertDialogTitle><AlertDialogDescription>The fridge remains at <strong>${Number(priceConflict.current_price).toFixed(2)}</strong> until it is empty. These batches will be physically mixed, so choose one price for all of them after that.</AlertDialogDescription></AlertDialogHeader><div className="grid gap-3 sm:grid-cols-2"><section className="rounded-control border border-credit/20 bg-credit/5 p-4"><p className="text-app-sm font-semibold text-credit">Already queued</p><p className="mt-2 font-semibold text-ink">{priceConflict.queued.received_quantity || 'Unknown'} received {displayRestockDate(priceConflict.queued.restock_date)}</p><p className="text-sm text-muted-foreground">{priceConflict.queued.moved_quantity ? `${priceConflict.queued.moved_quantity} moved to the fridge` : 'Earlier storage batch'}</p><p className="mt-2 text-lg font-semibold text-credit">${Number(priceConflict.queued.future_sale_price).toFixed(2)} next</p></section><section className="rounded-control border border-warning/20 bg-warning/5 p-4"><p className="text-app-sm font-semibold text-warning">Incoming batch</p><p className="mt-2 font-semibold text-ink">{priceConflict.incoming.received_quantity} received {displayRestockDate(priceConflict.incoming.restock_date)}</p><p className="text-sm text-muted-foreground">{priceConflict.quantity} being moved now</p><p className="mt-2 text-lg font-semibold text-warning">${Number(priceConflict.incoming.future_sale_price).toFixed(2)} next</p></section></div><p className="text-sm text-muted-foreground">You will see this choice again whenever another differently priced batch is added to non-empty fridge stock.</p><AlertDialogFooter className="grid grid-cols-2"><Button type="button" variant="outline" onClick={() => resolvePriceConflict('keep_queued')} loading={saving} loadingLabel="Saving">Keep ${Number(priceConflict.queued.future_sale_price).toFixed(2)} next</Button><Button type="button" onClick={() => resolvePriceConflict('use_incoming')} loading={saving} loadingLabel="Saving" className="bg-success text-white hover:bg-success/90">Use ${Number(priceConflict.incoming.future_sale_price).toFixed(2)} next</Button></AlertDialogFooter></> : null}</AlertDialogContent></AlertDialog>

      <Dialog open={Boolean(viewingReceipts)} onOpenChange={(open) => { if (!open) setViewingReceipts(null); }}><DialogContent className="max-w-5xl overflow-hidden p-0"><div className="flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col"><DialogHeader className="border-b border-border px-6 pb-4 pt-6 pr-20"><DialogTitle>Receipts for {viewingReceipts?.id}</DialogTitle><DialogDescription>{viewingReceipts?.supplier_summary || 'Restock receipt'}</DialogDescription></DialogHeader><div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">{viewingReceipts?.receipt_files?.map((receipt, index) => <section key={`${receipt.file_name}-${index}`} className="rounded-control border border-border p-3"><h3 className="mb-3 text-app-sm font-semibold text-ink">{receipt.file_name || `Receipt ${index + 1}`}</h3>{receipt.file_data?.startsWith('data:image/') ? <img src={receipt.file_data} alt={receipt.file_name || `Receipt ${index + 1}`} className="mx-auto max-h-[70dvh] max-w-full rounded-control object-contain" /> : receipt.file_data?.startsWith('data:application/pdf') ? <iframe title={receipt.file_name || `Receipt ${index + 1}`} src={receipt.file_data} className="h-[70dvh] w-full rounded-control border border-border" /> : <p className="rounded-control bg-warning/5 p-4 text-sm text-warning">This receipt file cannot be previewed here.</p>}</section>)}</div></div></DialogContent></Dialog>

      <Dialog open={Boolean(correctionRun && correctionLine && correctionForm)} onOpenChange={(open) => { if (!open && !correcting) setCorrectionRun(null); }}><DialogContent className="max-w-2xl overflow-hidden p-0" onEscapeKeyDown={event => { if (correcting) event.preventDefault(); }} onPointerDownOutside={event => { if (correcting) event.preventDefault(); }}>{correctionRun && correctionLine && correctionForm ? <form onSubmit={saveCorrection} className="flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col"><DialogHeader className="border-b border-border px-6 pb-4 pt-6 pr-20"><DialogTitle>Correct restock</DialogTitle><DialogDescription>The original entry stays on record. Past purchases and billing are never changed.</DialogDescription></DialogHeader><div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"><SearchableSelect label="Restock item" options={correctionLineOptions} value={correctionLine.id} onValueChange={chooseCorrectionLine} searchPlaceholder="Search receipt lines" /><p className="mt-2 text-sm text-muted-foreground">Currently: {correctionLine.storage_quantity} in Storage{correctionLine.ready_quantity ? ` · ${correctionLine.ready_quantity} moved to the fridge` : ''}. {correctionLine.corrections?.length ? `${correctionLine.corrections.length} earlier correction(s) recorded.` : 'No earlier corrections.'}</p><label className="mt-4 flex gap-3 rounded-control border border-overdue/20 bg-overdue/5 p-4 text-overdue"><input type="checkbox" checked={correctionForm.remove_entire_line} onChange={event => setCorrectionForm(current => ({ ...current, remove_entire_line: event.target.checked, remove_ready_stock: false }))} className="mt-1 h-5 w-5 shrink-0" /><span><strong>Remove this incorrect item</strong><br /><span className="text-sm">Removes its remaining stock from Storage and leaves an audit record.</span></span></label>{correctionForm.remove_entire_line ? <>{correctionLine.ready_quantity > 0 && <label className="mt-3 flex gap-3 rounded-control border border-warning/20 bg-warning/5 p-4 text-warning"><input type="checkbox" checked={correctionForm.remove_ready_stock} onChange={event => setCorrectionForm(current => ({ ...current, remove_ready_stock: event.target.checked }))} className="mt-1 h-5 w-5 shrink-0" /><span><strong>Also remove its still-unsold fridge stock</strong><br /><span className="text-sm">Only use this when the physical item should not have been in JoeRoom. Past purchases remain unchanged.</span></span></label>}<p className="mt-3 rounded-control bg-overdue/5 p-3 text-sm text-overdue">This does not delete the receipt or original record. It records why the item was removed and adjusts the selected stock location.</p></> : <div className="mt-4 grid gap-3 sm:grid-cols-2"><label><span className="text-app-sm font-semibold text-muted-foreground">Receipt description</span><Input value={correctionForm.receipt_description} onChange={event => setCorrectionForm(current => ({ ...current, receipt_description: event.target.value }))} /></label><label><span className="text-app-sm font-semibold text-muted-foreground">Receipt total ($)</span><Input inputMode="decimal" value={correctionForm.total_cost} onChange={event => setCorrectionForm(current => ({ ...current, total_cost: event.target.value }))} /></label><label><span className="text-app-sm font-semibold text-muted-foreground">Packages bought</span><Input inputMode="numeric" value={correctionForm.pack_count} onChange={event => setCorrectionForm(current => ({ ...current, pack_count: event.target.value }))} /></label><label><span className="text-app-sm font-semibold text-muted-foreground">Items per package</span><Input inputMode="numeric" value={correctionForm.units_per_pack} onChange={event => setCorrectionForm(current => ({ ...current, units_per_pack: event.target.value }))} /></label><label><span className="text-app-sm font-semibold text-muted-foreground">Correct future sale price ($)</span><Input inputMode="decimal" value={correctionForm.future_sale_price} onChange={event => setCorrectionForm(current => ({ ...current, future_sale_price: event.target.value }))} /></label></div>}<label className="mt-4 block"><span className="text-app-sm font-semibold text-muted-foreground">Why is this being corrected?</span><Textarea required value={correctionForm.reason} onChange={event => setCorrectionForm(current => ({ ...current, reason: event.target.value }))} placeholder="e.g. Receipt reader read $33.99 instead of $23.99" className="mt-2" /></label></div><DialogFooter className="border-t border-border p-4 sm:p-6"><Button type="button" variant="outline" onClick={() => setCorrectionRun(null)} disabled={correcting}>Cancel</Button><Button type="submit" loading={correcting} loadingLabel="Saving" className="bg-success text-white hover:bg-success/90">{correctionForm.remove_entire_line ? 'Record removal' : 'Save correction'}</Button></DialogFooter></form> : null}</DialogContent></Dialog>
    </PageContainer>
  );
}
