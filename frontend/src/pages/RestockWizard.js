import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { ArrowLeft, Camera, CheckCircle2, FileText, Plus, ScanLine, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import ReceiptCropper from '../components/ReceiptCropper';

const API = `${process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000'}/api`;
const ITEM_CATEGORIES = ['Chocolate', 'Muesli Bars, Nuts, Chips, Noodles, Soup and Rice', 'Biscuits and Cookies', 'Misc', 'Drinks (Non Alcoholic)', 'Drinks (Alcoholic)', 'Freezer Items'];
const blankLine = () => ({ menu_item_id: '', menu_item_search: '', receipt_description: '', pack_count: 1, units_per_pack: 1, total_cost: '', future_sale_price: '' });
const money = (value) => Number(value.replace(/[$\s,]/g, '')).toFixed(2);
const dollars = (value) => `$${Number(value || 0).toFixed(2)}`;
const ignoredReceiptLine = (line) => /^(sub\s*total|total|gst|eftpos|cash|change|visa|mastercard|supervisor|auth|balance|trading hours|tel:|order online|kia kaha|call or text|customer copy|tax invoice|taxable items|approved)/i.test(line);
const packageUnits = (description) => Number((description.match(/(?:\b|\s)(\d{1,2})\s*(?:PK|PACK|X\s*\d{2,4}\s*ML|X\s*\d{2,3}\s*G)/i) || [])[1] || 1);
const draft = (description, packCount, unitsPerPack, totalCost, source) => ({ ...blankLine(), receipt_description: description.trim(), pack_count: packCount, units_per_pack: unitsPerPack, total_cost: totalCost, ocr_needs_review: true, ocr_source: source });

const matchWords = (value) => value
  .toLowerCase()
  .replace(/coca\s*-?\s*cola/g, 'coke')
  .replace(/([a-z])(\d)/g, '$1 $2')
  .replace(/(\d)([a-z])/g, '$1 $2')
  .replace(/[^a-z0-9]+/g, ' ')
  .split(' ')
  .filter(word => word.length > 1 && !/^\d/.test(word) && !['pk', 'pack', 'ml', 'g', 'can', 'cans'].includes(word));

// Only choose an item when its meaningful name words all occur in the receipt
// description and it is the most-specific candidate. This makes “Coke Vanilla”
// beat “Coke”, but leaves equal-strength alternatives for the committee.
const cautiousItemMatch = (description, items) => {
  const receiptWords = new Set(matchWords(description));
  if (!receiptWords.size) return null;
  const candidates = items.map(item => {
    const itemWords = matchWords(item.name);
    return { item, score: itemWords.length, matches: itemWords.length && itemWords.every(word => receiptWords.has(word)) };
  }).filter(candidate => candidate.matches).sort((a, b) => b.score - a.score);
  if (!candidates.length || (candidates[1] && candidates[0].score === candidates[1].score)) return null;
  return candidates[0].item;
};

const withCautiousMatches = (lines, items) => lines.map(line => {
  if (line.menu_item_id || line.menu_item_search) return line;
  const match = cautiousItemMatch(line.receipt_description, items);
  return match ? { ...line, menu_item_id: match.id, menu_item_search: match.name, auto_matched: true } : line;
});

const selectedJoeRoomItem = (line, items) => items.find(item => item.id === line.menu_item_id)
  || items.find(item => item.name.toLowerCase() === line.menu_item_search?.trim().toLowerCase())
  || null;

const withExactSelections = (lines, items) => lines.map(line => {
  const item = selectedJoeRoomItem(line, items);
  return item && line.menu_item_id !== item.id ? { ...line, menu_item_id: item.id, menu_item_search: item.name } : line;
});

const receiptDraftLines = (text) => {
  const lines = text.split(/\r?\n/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const drafts = [];
  let pendingDescription = '';
  for (const line of lines) {
    if (ignoredReceiptLine(line)) { pendingDescription = ''; continue; }
    // Costco normally keeps the product, pack quantity and both dollar amounts
    // together on one row. Prefer that complete row over trying to join it to
    // surrounding OCR text.
    const inlineCostco = line.match(/^(?:\d{4,}\s+)?(.+?[A-Za-z].*?)\s+(\d+)\s*[xX](?:\/)?\s*(\d+[.,]\d{2})\s+(\d+[.,]\d{2})(?:\s*[&@])?$/);
    if (inlineCostco && inlineCostco[1].length > 3) {
      const description = inlineCostco[1].replace(/^\d{4,}\s+/, '');
      drafts.push(draft(description, Number(inlineCostco[2]), packageUnits(description), money(inlineCostco[4]), 'Costco-style line'));
      pendingDescription = '';
      continue;
    }
    // Some Costco rows omit the printed "1x". They are still safe to draft
    // only when both the unit and line total are visible on the same product row.
    const singleCostco = line.match(/^(?:\d{4,}\s+)?(.+?[A-Za-z].*?)\s+(\d+[.,]\d{2})\s+(\d+[.,]\d{2})(?:\s*[&@])?$/);
    if (singleCostco && singleCostco[1].length > 3) {
      const description = singleCostco[1].replace(/^\d{4,}\s+/, '');
      drafts.push(draft(description, 1, packageUnits(description), money(singleCostco[3]), 'Costco-style line'));
      pendingDescription = '';
      continue;
    }
    const costco = line.match(/^(?:\d{4,}\s+)?(\d+)\s*[xX]\s+(\d+[.,]\d{2})\s+(\d+[.,]\d{2})(?:\s*[&@])?$/);
    if (costco && pendingDescription) {
      drafts.push(draft(pendingDescription, Number(costco[1]), packageUnits(pendingDescription), money(costco[3]), 'Costco-style line'));
      pendingDescription = '';
      continue;
    }
    // Pak'nSave often prints description, then "quantity @ unit price total".
    // If OCR misses the quantity but retains the two amounts, infer it only
    // when their division is an exact whole number; otherwise leave it for the
    // committee to add manually.
    const twoAmounts = line.match(/^\$?\s*(\d+[.,]\d{2})\s+\$?\s*(-?\d+[.,]\d{2})$/);
    if (twoAmounts && pendingDescription) {
      const unitPrice = Number(money(twoAmounts[1]));
      const total = Number(money(twoAmounts[2]));
      const inferredCount = total > 0 ? Math.round(total / unitPrice) : 0;
      if (inferredCount > 0 && Math.abs((unitPrice * inferredCount) - total) < 0.02) {
        drafts.push(draft(pendingDescription, inferredCount, packageUnits(pendingDescription), total.toFixed(2), 'Pak\'nSave inferred-quantity line'));
      }
      pendingDescription = '';
      continue;
    }
    const quantityOnly = line.match(/^(\d+)\s*@\s*\$?\s*(\d+[.,]\d{2})\s+\$?\s*(\d+[.,]\d{2})$/);
    if (quantityOnly && pendingDescription) {
      drafts.push(draft(pendingDescription, Number(quantityOnly[1]), packageUnits(pendingDescription), money(quantityOnly[3]), 'Pak\'nSave quantity line'));
      pendingDescription = '';
      continue;
    }
    const packNsave = line.match(/^(.*?)(?:\s+(\d+))?\s*@\s*\$?\s*(\d+[.,]\d{2})\s+\$?\s*(\d+[.,]\d{2})$/i);
    if (packNsave && packNsave[1].length > 4) {
      const description = packNsave[1];
      drafts.push(draft(description, Number(packNsave[2] || 1), packageUnits(description), money(packNsave[4]), 'Pak\'nSave-style line'));
      pendingDescription = '';
      continue;
    }
    const direct = line.match(/^(.*?[A-Za-z]{3,}.*?)\s+\$?\s*(\d+[.,]\d{2})$/);
    if (direct && direct[1].length > 4 && !/^(\d+\s*)+$/.test(direct[1])) {
      drafts.push(draft(direct[1], 1, packageUnits(direct[1]), money(direct[2]), 'Single-price line'));
      pendingDescription = '';
      continue;
    }
    if (/[A-Za-z]{3,}/.test(line) && !/^\d{4,}/.test(line)) pendingDescription = line;
  }
  return drafts.filter((line, index, all) => line.total_cost !== '0.00' && all.findIndex(other => other.receipt_description === line.receipt_description && other.total_cost === line.total_cost) === index);
};

export default function RestockWizard() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [reading, setReading] = useState(false);
  const [ocr, setOcr] = useState(null);
  const [croppingReceipt, setCroppingReceipt] = useState(null);
  const [newItemLineIndex, setNewItemLineIndex] = useState(null);
  const [newItem, setNewItem] = useState({ name: '', category: ITEM_CATEGORIES[0] });
  const [form, setForm] = useState({ restock_date: new Date().toISOString().slice(0, 10), supplier_summary: '', notes: '', receipts: [], lines: [blankLine()] });
  const restockTotal = form.lines.reduce((total, line) => total + (Number(line.total_cost) || 0), 0);
  useEffect(() => { axios.get(`${API}/menu-items`).then(r => setItems(r.data.filter(i => i.active))).catch(() => toast.error('Could not load menu items')); }, []);
  useEffect(() => {
    if (!items.length) return;
    setForm(previous => {
      const lines = withCautiousMatches(previous.lines, items);
      return lines.some((line, index) => line !== previous.lines[index]) ? { ...previous, lines } : previous;
    });
  }, [items]);
  useEffect(() => {
    if (!items.length) return;
    // A browser datalist can leave the displayed text behind if a selection
    // event is interrupted. Reconcile an exact visible name before pricing or
    // saving so the committee never has to select the same item twice.
    setForm(previous => {
      let changed = false;
      const lines = previous.lines.map(line => {
        if (line.menu_item_id || !line.menu_item_search?.trim()) return line;
        const item = items.find(candidate => candidate.name.toLowerCase() === line.menu_item_search.trim().toLowerCase());
        if (!item) return line;
        changed = true;
        return { ...line, menu_item_id: item.id };
      });
      return changed ? { ...previous, lines } : previous;
    });
  }, [items, form.lines]);
  const updateLine = (index, field, value) => setForm(f => ({ ...f, lines: f.lines.map((line, i) => i === index ? { ...line, [field]: value } : line) }));
  const startNewItem = (lineIndex) => { setNewItemLineIndex(lineIndex); setNewItem({ name: '', category: ITEM_CATEGORIES[0] }); };
  const createNewItem = async (event) => {
    event.preventDefault();
    if (!newItem.name.trim()) { toast.error('Enter a name for the new JoeRoom item'); return; }
    try {
      const response = await axios.post(`${API}/menu-items`, { name: newItem.name.trim(), category: newItem.category, price_group: '$0.00', price: 0, current_stock: 0, storage_stock: 0, reorder_level: 0, reorder_trigger_level: 0, active: true, discount_active: false, discount_price: null, cost_price: null });
      const created = response.data;
      setItems(previous => [...previous, created].sort((a, b) => a.name.localeCompare(b.name)));
      setForm(previous => ({ ...previous, lines: previous.lines.map((line, index) => index === newItemLineIndex ? { ...line, menu_item_id: created.id, menu_item_search: created.name } : line) }));
      setNewItemLineIndex(null);
      toast.success(`${created.name} was added and selected`);
    } catch (error) { toast.error(error.response?.data?.detail || 'Could not add the new JoeRoom item'); }
  };
  const addFiles = async (event) => {
    const files = Array.from(event.target.files || []);
    const receipts = await Promise.all(files.map(file => new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ file_name: file.name, note: '', file_data: reader.result, parts: [] });
      reader.readAsDataURL(file);
    })));
    setForm(f => ({ ...f, receipts: [...f.receipts, ...receipts] }));
  };
  const readReceipts = async () => {
    const imageReceipts = form.receipts.flatMap(receipt => receipt.parts || []);
    if (!imageReceipts.length) { toast.error('Prepare each receipt photo first. Choose “one receipt” or split and crop the receipts in the photo.'); return; }
    setReading(true); setOcr({ progress: 'Starting receipt reader…' });
    try {
      setOcr({ progress: 'Preparing local receipt reader…' });
      const response = await axios.post(`${API}/inventory/receipt-preview`, { parts: imageReceipts });
      const results = response.data.receipts || [];
      const rawText = results.map(result => `--- ${result.file_name} ---\n${(result.rows || []).map(row => row.text).join('\n')}`).join('\n');
      const drafted = results.flatMap(result => receiptDraftLines((result.rows || []).map(row => row.text).join('\n')));
      setForm(previous => ({ ...previous, lines: drafted.length ? withCautiousMatches(drafted, items) : [blankLine()] }));
      const failures = results.filter(result => result.error);
      setOcr({ rawText, count: drafted.length, warning: failures.length ? `${failures.length} receipt crop could not be read. Check it manually.` : drafted.length ? 'Draft lines come from the local receipt model. Check the description, package quantity and price against the receipt before saving.' : 'Text was detected but no safe purchase lines could be proposed. Enter the receipt manually.' });
      setStep(2);
    } catch (error) {
      setOcr({ error: 'JoeRoom could not read this image. You can still enter the receipt manually.' }); setStep(2);
    } finally { setReading(false); }
  };
  const submit = async () => {
    const reconciledLines = withExactSelections(form.lines, items);
    setForm(previous => ({ ...previous, lines: reconciledLines }));
    const lines = reconciledLines.map(({ menu_item_search, auto_matched, ...line }) => ({ ...line, pack_count: Number(line.pack_count), units_per_pack: Number(line.units_per_pack), total_cost: Number(line.total_cost), future_sale_price: Number(line.future_sale_price) }));
    const missing = lines.flatMap((line, index) => {
      const label = line.receipt_description || `receipt line ${index + 1}`;
      const fields = [];
      if (!line.menu_item_id) fields.push('JoeRoom item');
      if (!line.receipt_description.trim()) fields.push('receipt description');
      if (!line.total_cost) fields.push('receipt total');
      if (!line.future_sale_price) fields.push('future sale price');
      return fields.length ? [`${label}: ${fields.join(', ')}`] : [];
    });
    if (!form.supplier_summary.trim()) missing.unshift('supermarket(s)');
    if (missing.length) { toast.error(`Still needed: ${missing.slice(0, 3).join('; ')}${missing.length > 3 ? `; and ${missing.length - 3} more` : ''}`); setStep(missing.some(entry => entry.includes('future sale price')) ? 3 : 2); return; }
    setSaving(true);
    try { const r = await axios.post(`${API}/inventory/restocks`, { ...form, receipts: form.receipts.flatMap(receipt => receipt.parts || []), lines }); toast.success(r.data.message); navigate('/storage'); }
    catch (error) { toast.error(error.response?.data?.detail || 'Could not save this restock'); }
    finally { setSaving(false); }
  };
  return <div className="h-dvh overflow-y-scroll overscroll-contain bg-slate-50 p-4 pb-12 touch-pan-y sm:p-6" style={{ WebkitOverflowScrolling: 'touch' }}>
    <div className="mx-auto max-w-5xl">{step > 1 && !croppingReceipt && newItemLineIndex === null && <button data-escape-close onClick={() => setStep(current => Math.max(1, current - 1))} className="sr-only">Previous restock step</button>}<button onClick={() => navigate('/inventory')} className="mb-4 flex min-h-12 items-center gap-2 font-semibold text-slate-600"><ArrowLeft /> Inventory</button>
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-sm font-bold uppercase tracking-wide text-emerald-700">Restock workflow</p><h1 className="text-3xl font-bold text-slate-900 sm:text-4xl" style={{ fontFamily: 'Outfit' }}>Record a restock</h1><p className="mt-1 text-slate-600">Everything arrives in Storage first. Prices only change when stock is physically moved to the fridge.</p></div></div>
      <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">{['Receipts', 'Match items', 'Check pricing', 'Save'].map((label, i) => <button key={label} onClick={() => setStep(i + 1)} className={`min-h-14 rounded-xl px-3 text-sm font-bold ${step === i + 1 ? 'bg-blue-600 text-white' : i + 1 < step ? 'bg-emerald-100 text-emerald-800' : 'bg-white text-slate-500 border border-slate-200'}`}>{i + 1}. {label}</button>)}</div>
      {step === 1 && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-xl font-bold text-slate-900">Prepare receipt photos</h2><p className="mt-1 text-slate-600">For a photo with more than one receipt, split and crop each receipt before reading. This keeps Costco and Pak'nSave purchases separate.</p><div className="mt-5 grid gap-4 sm:grid-cols-2"><label className="block"><span className="text-sm font-bold text-slate-700">Restock date</span><input type="date" value={form.restock_date} onChange={e => setForm({ ...form, restock_date: e.target.value })} className="mt-1 h-14 w-full rounded-xl border border-slate-300 px-3 text-lg" /></label><label className="block"><span className="text-sm font-bold text-slate-700">Supermarket(s)</span><input placeholder="e.g. Pak'nSave and Costco" value={form.supplier_summary} onChange={e => setForm({ ...form, supplier_summary: e.target.value })} className="mt-1 h-14 w-full rounded-xl border border-slate-300 px-3 text-lg" /></label></div><label className="mt-5 flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50 p-4 text-center text-emerald-800"><Camera className="mb-2" /><span className="font-bold">Choose receipt photos or PDFs</span><span className="text-sm">Receipt images are processed locally. PDFs remain manual entry for now.</span><input type="file" multiple accept="image/*,application/pdf" onChange={addFiles} className="hidden" /></label>{form.receipts.length > 0 && <div className="mt-4 space-y-3">{form.receipts.map((receipt, i) => <div key={`${receipt.file_name}-${i}`} className="rounded-xl bg-slate-50 px-4 py-3"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><span className="flex items-center gap-2 font-medium text-slate-700"><FileText className="h-4 w-4" />{receipt.file_name}</span><div className="flex flex-wrap gap-2"><button onClick={() => setForm(f => ({ ...f, receipts: f.receipts.map((current, x) => x === i ? { ...current, parts: [{ file_name: current.file_name, file_data: current.file_data }] } : current) }))} className="min-h-10 rounded-lg border border-sky-300 px-3 text-sm font-bold text-sky-800">One receipt</button><button onClick={() => setCroppingReceipt(receipt)} className="min-h-10 rounded-lg border border-emerald-300 px-3 text-sm font-bold text-emerald-800">Split / crop</button><button onClick={() => setForm(f => ({ ...f, receipts: f.receipts.filter((_, x) => x !== i) }))} className="min-h-10 rounded-lg px-3 text-sm font-bold text-red-700">Remove</button></div></div><p className={`mt-2 text-sm font-semibold ${(receipt.parts || []).length ? 'text-emerald-700' : 'text-amber-700'}`}>{(receipt.parts || []).length ? `${receipt.parts.length} receipt crop${receipt.parts.length === 1 ? '' : 's'} ready to read` : 'Choose one receipt or split / crop before reading.'}</p></div>)}</div>}<button disabled={reading || !form.receipts.some(receipt => (receipt.parts || []).length)} onClick={readReceipts} className="mt-5 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-60"><ScanLine className="h-5 w-5" />{reading ? (ocr?.progress || 'Reading receipt…') : 'Read prepared receipts'}</button></section>}
      {step === 2 && <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"><h2 className="text-xl font-bold text-slate-900">Review and match receipt lines</h2><p className="mt-1 text-sm text-slate-600">A 24-pack and 6-pack can both map to Coke. Small and large drinks should map to separate menu items.</p>{ocr && <div className={`mt-4 rounded-2xl p-4 ${ocr.error ? 'bg-amber-50 text-amber-900' : 'bg-blue-50 text-blue-900'}`}><div className="font-bold">{ocr.error ? 'Manual review needed' : `Receipt reader found ${ocr.count} draft line${ocr.count === 1 ? '' : 's'}`}</div><p className="mt-1 text-sm">{ocr.error || ocr.warning}</p>{ocr.rawText && <details className="mt-3 text-sm"><summary className="cursor-pointer font-bold">Show text read from the receipt</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-white p-3 text-xs text-slate-700">{ocr.rawText}</pre></details>}</div>}<div className="mt-4 space-y-4">{form.lines.map((line, i) => <div key={i} className="rounded-2xl border border-slate-200 bg-slate-50 p-4"><div className="mb-3 flex items-center justify-between"><span className="font-bold text-slate-900">{line.ocr_needs_review ? 'OCR draft — check before saving' : `Receipt line ${i + 1}`}</span>{form.lines.length > 1 && <button onClick={() => setForm(f => ({ ...f, lines: f.lines.filter((_, x) => x !== i) }))} className="min-h-10 px-3 text-sm font-bold text-red-700">Remove</button>}</div><div className="grid gap-3 sm:grid-cols-2"><label><span className="text-xs font-bold text-slate-600">Receipt description</span><input value={line.receipt_description} onChange={e => updateLine(i, 'receipt_description', e.target.value)} placeholder="e.g. Coca-Cola 24 × 330mL" className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><div><label><span className="text-xs font-bold text-slate-600">JoeRoom item</span><input list={`joeroom-item-${i}`} value={line.menu_item_search || ''} onChange={e => { const search = e.target.value; const match = items.find(item => item.name.toLowerCase() === search.trim().toLowerCase()); setForm(f => ({ ...f, lines: f.lines.map((current, x) => x === i ? { ...current, menu_item_search: search, menu_item_id: match ? match.id : '' } : current) })); }} placeholder="Type an item name to search" className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /><datalist id={`joeroom-item-${i}`}>{items.map(item => <option key={item.id} value={item.name} />)}</datalist></label><button onClick={() => startNewItem(i)} className="mt-2 min-h-10 rounded-lg border border-blue-200 bg-white px-3 text-sm font-bold text-blue-800">+ New JoeRoom item</button></div><label><span className="text-xs font-bold text-slate-600">Packages bought</span><input inputMode="numeric" value={line.pack_count} onChange={e => updateLine(i, 'pack_count', e.target.value)} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><label><span className="text-xs font-bold text-slate-600">Items per package</span><input inputMode="numeric" value={line.units_per_pack} onChange={e => updateLine(i, 'units_per_pack', e.target.value)} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><label><span className="text-xs font-bold text-slate-600">Receipt total ($)</span><input inputMode="decimal" value={line.total_cost} onChange={e => updateLine(i, 'total_cost', e.target.value)} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><div className="rounded-xl bg-blue-50 px-3 py-2 text-sm text-blue-800"><strong>{Number(line.pack_count || 0) * Number(line.units_per_pack || 0)}</strong> total units<br/>Unit cost is calculated automatically.</div></div></div>)}</div><button onClick={() => setForm(f => ({ ...f, lines: [...f.lines, blankLine()] }))} className="mt-4 flex min-h-12 items-center gap-2 rounded-xl border-2 border-blue-200 px-4 font-bold text-blue-800"><Plus className="h-5 w-5" /> Add another receipt line</button><button onClick={() => { setForm(previous => ({ ...previous, lines: withExactSelections(previous.lines, items) })); setStep(3); }} className="mt-4 min-h-14 w-full rounded-xl bg-emerald-600 font-bold text-white">Check supplier costs and sale prices</button></section>}
      {step === 3 && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="text-xl font-bold text-slate-900">Choose the future sale price</h2><p className="mt-1 text-slate-600">First compare the original purchase total with the receipt. Then choose each future JoeRoom price. This does not change the current price while existing fridge stock remains.</p><div className="mt-4 rounded-2xl border border-blue-200 bg-blue-50 p-4 text-blue-950"><div className="text-sm font-bold uppercase tracking-wide text-blue-700">Original purchase total</div><div className="mt-1 text-3xl font-bold">{dollars(restockTotal)}</div><p className="mt-1 text-sm text-blue-800">This is the total of all receipt lines below. Check it matches the supermarket receipt total before saving.</p></div><div className="mt-4 space-y-3">{form.lines.map((line, i) => { const units = Number(line.pack_count || 0) * Number(line.units_per_pack || 0); const unitCost = units ? Number(line.total_cost || 0) / units : 0; const existingItem = selectedJoeRoomItem(line, items); const hasExistingPrice = existingItem && Number(existingItem.price) > 0; return <div key={i} className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-[1fr_200px]"><div><div className="font-bold text-slate-900">{line.receipt_description || `Receipt line ${i + 1}`}</div><div className="mt-1 text-sm text-slate-700"><span className="font-semibold">Original purchase: {dollars(line.total_cost)}</span> for {units} unit{units === 1 ? '' : 's'} <span className="text-slate-500">({dollars(unitCost)} each)</span></div><div className="mt-1 text-sm font-semibold text-emerald-800">{!existingItem ? 'No JoeRoom item selected — choose it in step 2' : hasExistingPrice ? `Current JoeRoom price: ${dollars(existingItem.price)}` : `JoeRoom item selected: ${existingItem.name} · no current sale price`}</div></div><label><span className="text-xs font-bold text-slate-600">Future sale price ($)</span><input inputMode="decimal" value={line.future_sale_price} onChange={e => updateLine(i, 'future_sale_price', e.target.value)} placeholder="e.g. 3.50" className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3 text-lg font-bold" /></label></div>; })}</div><label className="mt-4 block text-sm font-bold text-slate-700">Committee note (optional)<textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className="mt-1 min-h-20 w-full rounded-xl border border-slate-300 p-3 font-normal" placeholder="Any helpful note about this restock" /></label><button onClick={() => setStep(4)} className="mt-4 min-h-14 w-full rounded-xl bg-emerald-600 font-bold text-white">Review and save</button></section>}
      {step === 4 && <section className="rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm"><CheckCircle2 className="h-10 w-10 text-emerald-600" /><h2 className="mt-3 text-2xl font-bold text-slate-900">Ready to save this restock</h2><p className="mt-2 text-slate-600">{form.lines.length} receipt line{form.lines.length === 1 ? '' : 's'} will be added to Storage. The current fridge price remains unchanged. If a new price is different, Policy 2 will keep the mixed fridge at the old price until it empties.</p><button disabled={saving} onClick={submit} className="mt-5 min-h-14 w-full rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-60">{saving ? 'Saving…' : 'Save restock to Storage'}</button></section>}
      {croppingReceipt && <ReceiptCropper receipt={croppingReceipt} onClose={() => setCroppingReceipt(null)} onSave={(parts) => { setForm(previous => ({ ...previous, receipts: previous.receipts.map(receipt => receipt.file_data === croppingReceipt.file_data ? { ...receipt, parts } : receipt) })); setCroppingReceipt(null); }} />}
      {newItemLineIndex !== null && <div className="fixed inset-0 z-[80] flex items-end bg-slate-950/50 sm:items-center sm:justify-center sm:p-5"><form onSubmit={createNewItem} className="w-full rounded-t-3xl bg-white p-5 shadow-xl sm:max-w-lg sm:rounded-3xl"><h2 className="text-2xl font-bold text-slate-900">New JoeRoom item</h2><p className="mt-1 text-sm text-slate-600">It starts with no fridge stock. You will choose its first JoeRoom sale price in the next step, after seeing its purchase cost.</p><label className="mt-4 block text-sm font-bold text-slate-700">Item name<input autoFocus value={newItem.name} onChange={event => setNewItem(current => ({ ...current, name: event.target.value }))} placeholder="e.g. Coke Vanilla" className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3 font-normal" /></label><label className="mt-3 block text-sm font-bold text-slate-700">Category<select value={newItem.category} onChange={event => setNewItem(current => ({ ...current, category: event.target.value }))} className="touch-select mt-1 h-12 w-full rounded-xl border border-slate-300 px-3 font-normal">{ITEM_CATEGORIES.map(category => <option key={category} value={category}>{category}</option>)}</select></label><label className="mt-3 block text-sm font-bold text-slate-700">Add to receipt line<select value={newItemLineIndex} onChange={event => setNewItemLineIndex(Number(event.target.value))} className="touch-select mt-1 h-12 w-full rounded-xl border border-slate-300 px-3 font-normal">{form.lines.map((line, index) => <option key={index} value={index}>{line.receipt_description || `Receipt line ${index + 1}`}</option>)}</select></label><p className="mt-2 text-xs text-slate-500">You can adjust the reorder reminder later in Menu Manager.</p><div className="mt-5 grid grid-cols-2 gap-3"><button data-escape-close type="button" onClick={() => setNewItemLineIndex(null)} className="min-h-12 rounded-xl border border-slate-300 font-bold text-slate-700">Cancel</button><button type="submit" className="min-h-12 rounded-xl bg-emerald-600 font-bold text-white">Create and select</button></div></form></div>}
    </div></div>;
}
