import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { ArrowLeft, Camera, CheckCircle2, FileText, Plus, ScanLine, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import ReceiptCropper from '../components/ReceiptCropper';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import SearchableSelect from '../components/ui/SearchableSelect';
import { StatePanel } from '../components/ui/StatePanel';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../components/ui/dialog';
import PageContainer from '../components/layout/PageContainer';

const API = `${process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000'}/api`;
const ITEM_CATEGORIES = ['Chocolate', 'Muesli Bars, Nuts, Chips, Noodles, Soup and Rice', 'Biscuits and Cookies', 'Misc', 'Drinks (Non Alcoholic)', 'Drinks (Alcoholic)', 'Freezer Items'];
const STEP_LABELS = ['Receipts', 'Match items', 'Check pricing', 'Save'];
const MAX_RECEIPT_OCR_PARTS = 12;
const OCR_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const RECEIPT_EXTENSION_TYPES = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};
let lineSequence = 0;
const nextLineKey = () => `restock-line-${lineSequence += 1}`;
const blankLine = () => ({ _lineKey: nextLineKey(), menu_item_id: '', menu_item_search: '', receipt_description: '', pack_count: 1, units_per_pack: 1, total_cost: '', future_sale_price: '' });
const money = (value) => Number(value.replace(/[$\s,]/g, '')).toFixed(2);
const dollars = (value) => `$${Number(value || 0).toFixed(2)}`;
const ignoredReceiptLine = (line) => /^(sub\s*total|total|gst|eftpos|cash|change|visa|mastercard|supervisor|auth|balance|trading hours|tel:|order online|kia kaha|call or text|customer copy|tax invoice|taxable items|approved)/i.test(line);
const packageUnits = (description) => Number((description.match(/(?:\b|\s)(\d{1,2})\s*(?:PK|PACK|X\s*\d{2,4}\s*ML|X\s*\d{2,3}\s*G)/i) || [])[1] || 1);
const draft = (description, packCount, unitsPerPack, totalCost, source) => ({ ...blankLine(), receipt_description: description.trim(), pack_count: packCount, units_per_pack: unitsPerPack, total_cost: totalCost, ocr_needs_review: true, ocr_source: source });

const receiptMimeType = (file) => {
  const declared = String(file?.mime_type || '').split(';')[0].trim().toLowerCase();
  if (declared) return declared;
  const dataMime = String(file?.file_data || '').match(/^data:([^;,]+)/i)?.[1]?.toLowerCase();
  if (dataMime) return dataMime;
  const extension = String(file?.file_name || '').split('.').pop()?.toLowerCase();
  return RECEIPT_EXTENSION_TYPES[extension] || '';
};

const isOcrImagePart = (part) => OCR_IMAGE_TYPES.has(receiptMimeType(part));
const isPdfReceipt = (receipt) => receiptMimeType(receipt) === 'application/pdf' || /\.pdf$/i.test(receipt?.file_name || '');
const isImageReceipt = (receipt) => receiptMimeType(receipt).startsWith('image/');
const isManualOnlyReceipt = (receipt) => isPdfReceipt(receipt) || (isImageReceipt(receipt) && !OCR_IMAGE_TYPES.has(receiptMimeType(receipt)));
const receiptPartStatus = (receipt) => {
  if (isManualOnlyReceipt(receipt)) return 'Manual-only attachment — never sent to image OCR. Enter its lines manually.';
  if ((receipt.parts || []).length) return `${receipt.parts.length} receipt crop${receipt.parts.length === 1 ? '' : 's'} ready to read`;
  return 'Choose one receipt or split / crop before reading.';
};

const warningText = (warning) => {
  if (typeof warning === 'string') return warning.trim();
  if (!warning || typeof warning !== 'object') return '';
  return String(warning.message || warning.warning || warning.detail || warning.error || warning.code || '').trim();
};

const warningLabel = (warning, fallbackName = 'Receipt part') => {
  if (typeof warning === 'string') {
    const message = warning.trim();
    return message ? `${fallbackName}: ${message}` : '';
  }
  if (!warning || typeof warning !== 'object') return '';
  const name = warning.file_name || warning.filename || warning.name || fallbackName;
  const message = warningText(warning);
  return message ? `${name}: ${message}` : '';
};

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
  const [creatingNewItem, setCreatingNewItem] = useState(false);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [itemsLoadError, setItemsLoadError] = useState(false);
  const [form, setForm] = useState({ restock_date: new Date().toISOString().slice(0, 10), supplier_summary: '', notes: '', receipts: [], lines: [blankLine()] });
  const restockTotal = form.lines.reduce((total, line) => total + (Number(line.total_cost) || 0), 0);

  useEffect(() => {
    let mounted = true;
    setItemsLoading(true);
    axios.get(`${API}/menu-items`).then(response => {
      if (!mounted) return;
      setItems(response.data.filter(i => i.active));
      setItemsLoadError(false);
    }).catch(() => {
      if (!mounted) return;
      setItemsLoadError(true);
      toast.error('Could not load menu items');
    }).finally(() => {
      if (mounted) setItemsLoading(false);
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!items.length) return;
    setForm(previous => {
      const lines = withCautiousMatches(previous.lines, items);
      return lines.some((line, index) => line !== previous.lines[index]) ? { ...previous, lines } : previous;
    });
  }, [items]);

  useEffect(() => {
    if (!items.length) return;
    // A browser datalist could leave displayed text behind if a selection event
    // is interrupted. Reconcile an exact visible name before pricing or saving.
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
    setCreatingNewItem(true);
    try {
      const response = await axios.post(`${API}/menu-items`, { name: newItem.name.trim(), category: newItem.category, price_group: '$0.00', price: 0, current_stock: 0, storage_stock: 0, reorder_level: 0, reorder_trigger_level: 0, active: true, discount_active: false, discount_price: null, cost_price: null });
      const created = response.data;
      setItems(previous => [...previous, created].sort((a, b) => a.name.localeCompare(b.name)));
      setForm(previous => ({ ...previous, lines: previous.lines.map((line, index) => index === newItemLineIndex ? { ...line, menu_item_id: created.id, menu_item_search: created.name } : line) }));
      setNewItemLineIndex(null);
      toast.success(`${created.name} was added and selected`);
    } catch (error) { toast.error(error.response?.data?.detail || 'Could not add the new JoeRoom item'); }
    finally { setCreatingNewItem(false); }
  };

  const addFiles = async (event) => {
    const files = Array.from(event.target.files || []);
    const receipts = await Promise.all(files.map(file => new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ file_name: file.name, mime_type: file.type || '', note: '', file_data: reader.result, parts: [] });
      reader.readAsDataURL(file);
    })));
    setForm(f => ({ ...f, receipts: [...f.receipts, ...receipts] }));
  };

  const readReceipts = async () => {
    const preparedParts = form.receipts.flatMap(receipt => receipt.parts || []);
    const imageReceipts = preparedParts.filter(isOcrImagePart);
    if (!imageReceipts.length) {
      setOcr({ error: 'No JPEG, PNG, or WebP receipt parts are prepared. PDFs and other files are manual-only; enter their lines below.' });
      setStep(2);
      return;
    }
    const partsToRead = imageReceipts.slice(0, MAX_RECEIPT_OCR_PARTS);
    const skippedPartCount = imageReceipts.length - partsToRead.length;
    setReading(true); setOcr({ progress: 'Starting receipt reader…' });
    try {
      setOcr({ progress: 'Preparing local receipt reader…' });
      const response = await axios.post(`${API}/inventory/receipt-preview`, { parts: partsToRead });
      const results = response.data.receipts || [];
      const rawText = results.map(result => `--- ${result.file_name} ---\n${(result.rows || []).map(row => row.text).join('\n')}`).join('\n');
      const drafted = results.flatMap(result => receiptDraftLines((result.rows || []).map(row => row.text).join('\n')));
      setForm(previous => ({ ...previous, lines: drafted.length ? withCautiousMatches(drafted, items) : [blankLine()] }));
      const resultWarnings = results.flatMap(result => {
        const name = result.file_name || 'Receipt part';
        const rows = result.rows || [];
        const hasText = rows.some(row => String(row?.text || '').trim());
        const code = String(result.code || result.status || result.error_code || '').toLowerCase();
        const explicitWarnings = [
          ...((Array.isArray(result.warnings) ? result.warnings : result.warnings ? [result.warnings] : []).map(warning => warningLabel(warning, name))),
          warningLabel(result.warning, name),
          warningLabel(result.error, name),
        ].filter(Boolean);
        if (result.unsupported || code.includes('unsupported')) {
          return [`${name}: ${explicitWarnings[0] || 'Unsupported image format. Use JPEG, PNG, or WebP, or enter it manually.'}`];
        }
        if (result.no_text || code.includes('no_text') || code.includes('no-text') || (!hasText && !explicitWarnings.length)) {
          return [`${name}: ${explicitWarnings[0] || 'No text was detected. Enter this receipt manually.'}`];
        }
        return explicitWarnings;
      });
      const responseWarnings = (Array.isArray(response.data.warnings) ? response.data.warnings : []).map(warning => warningLabel(warning)).filter(Boolean);
      const manualOnlyReceipts = form.receipts.filter(isManualOnlyReceipt);
      const manualOnlyWarning = manualOnlyReceipts.length
        ? [`${manualOnlyReceipts.map(receipt => receipt.file_name).join(', ')}: manual-only attachment; it was not sent to image OCR.`]
        : [];
      const warnings = [
        ...resultWarnings,
        ...responseWarnings,
        ...manualOnlyWarning,
        ...(skippedPartCount ? [`${skippedPartCount} prepared image part${skippedPartCount === 1 ? '' : 's'} were not sent. OCR is limited to ${MAX_RECEIPT_OCR_PARTS} parts per read.`] : []),
      ];
      const uniqueWarnings = [...new Set(warnings)];
      setOcr({
        rawText,
        count: drafted.length,
        warnings: uniqueWarnings,
        warning: drafted.length
          ? 'Draft lines come from the local receipt model. Check the description, package quantity and price against the receipt before saving.'
          : uniqueWarnings.length
            ? 'Review the receipt-part notes below, then enter any missing lines manually.'
            : 'No safe purchase lines were proposed. Enter the receipt manually.',
      });
      setStep(2);
    } catch (error) {
      setOcr({ error: 'JoeRoom could not read this image. You can still enter the receipt manually.' }); setStep(2);
    } finally { setReading(false); }
  };

  const submit = async () => {
    const reconciledLines = withExactSelections(form.lines, items);
    setForm(previous => ({ ...previous, lines: reconciledLines }));
    const lines = reconciledLines.map(({ menu_item_search, auto_matched, _lineKey, ...line }) => ({ ...line, pack_count: Number(line.pack_count), units_per_pack: Number(line.units_per_pack), total_cost: Number(line.total_cost), future_sale_price: Number(line.future_sale_price) }));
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
    const receipts = form.receipts.flatMap(receipt => (receipt.parts || []).length ? receipt.parts : [{ file_name: receipt.file_name, note: receipt.note || '', file_data: receipt.file_data }]);
    try { const r = await axios.post(`${API}/inventory/restocks`, { ...form, receipts, lines }); toast.success(r.data.message); navigate('/storage'); }
    catch (error) { toast.error(error.response?.data?.detail || 'Could not save this restock'); }
    finally { setSaving(false); }
  };

  const closeNewItem = () => {
    if (creatingNewItem) return;
    setNewItemLineIndex(null);
  };

  const lineOptions = form.lines.map((line, index) => ({ value: index, label: line.receipt_description || `Receipt line ${index + 1}` }));
  const itemOptions = [{ value: '', label: 'Choose a JoeRoom item' }, ...items.map(item => ({ value: item.id, label: item.name, keywords: [item.category] }))];
  const preparedReceiptParts = form.receipts.flatMap(receipt => receipt.parts || []);
  const ocrableReceiptParts = preparedReceiptParts.filter(isOcrImagePart);
  const manualOnlyReceipts = form.receipts.filter(isManualOnlyReceipt);

  return (
    <PageContainer as="main" className="touch-pan-y" contentClassName="gap-5">
      {step > 1 && !croppingReceipt && newItemLineIndex === null && <button data-escape-close type="button" onClick={() => setStep(current => Math.max(1, current - 1))} className="sr-only">Previous restock step</button>}
      <div aria-busy={saving || reading || undefined}>
        <header className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between"><div><button type="button" onClick={() => navigate('/inventory')} className="mb-3 inline-flex min-h-14 items-center gap-2 rounded-control px-2 text-sm font-semibold text-muted-foreground motion-color hover:bg-accent hover:text-accent-foreground"><ArrowLeft className="h-5 w-5" /> Inventory</button><p className="text-app-sm font-semibold uppercase tracking-[0.12em] text-success">Restock workflow</p><h1 className="mt-1 text-app-h1 font-semibold tracking-tight text-ink">Record a restock</h1><p className="mt-2 max-w-2xl text-app-body text-muted-foreground">Everything arrives in Storage first. Prices only change when stock is physically moved to the fridge.</p></div><StatusBadge variant="credit">Step {step} of {STEP_LABELS.length}</StatusBadge></header>

        <nav aria-label="Restock progress" className="rounded-panel border border-border bg-surface p-3 shadow-panel"><ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">{STEP_LABELS.map((label, index) => { const number = index + 1; const completed = number < step; const current = number === step; return <li key={label}><button type="button" onClick={() => setStep(number)} aria-current={current ? 'step' : undefined} className={`flex min-h-14 w-full items-center gap-3 rounded-control border px-3 text-left text-sm font-semibold motion-color focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 ${current ? 'border-primary bg-primary text-white shadow-control' : completed ? 'border-success/20 bg-success/5 text-success hover:bg-success/10' : 'border-border bg-muted/40 text-muted-foreground hover:bg-accent'}`}><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-current text-xs">{completed ? '✓' : number}</span><span>{label}</span></button></li>; })}</ol></nav>

        {itemsLoading ? <StatePanel variant="loading" title="Loading menu items" description="Preparing safe item matching for this restock." className="min-h-32" /> : null}
        {!itemsLoading && itemsLoadError ? <div className="rounded-panel border border-overdue/20 bg-overdue/5 px-4 py-3 text-sm text-overdue" role="alert">Menu items could not be loaded. You can still enter the receipt, but select or create an item before saving.</div> : null}

        {step === 1 && <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5"><div className="flex items-start gap-3"><div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-success/10 text-success"><Camera className="h-6 w-6" /></div><div><h2 className="text-app-h2 font-semibold text-ink">Prepare receipt photos</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">For a photo with more than one receipt, split and crop each receipt before reading. This keeps Costco and Pak'nSave purchases separate.</p></div></div><div className="mt-5 grid gap-4 sm:grid-cols-2"><label className="block"><span className="mb-2 block text-app-sm font-semibold text-muted-foreground">Restock date</span><Input type="date" value={form.restock_date} onChange={e => setForm({ ...form, restock_date: e.target.value })} /></label><label className="block"><span className="mb-2 block text-app-sm font-semibold text-muted-foreground">Supermarket(s)</span><Input placeholder="e.g. Pak'nSave and Costco" value={form.supplier_summary} onChange={e => setForm({ ...form, supplier_summary: e.target.value })} /></label></div><label htmlFor="receipt-file-input" className="mt-5 flex min-h-32 cursor-pointer flex-col items-center justify-center rounded-panel border-2 border-dashed border-success/30 bg-success/5 p-4 text-center text-success motion-color hover:bg-success/10"><Camera className="mb-2 h-7 w-7" /><span className="font-semibold">Choose receipt photos or PDFs</span><span className="mt-1 text-sm text-muted-foreground">JPEG, PNG, and WebP photos can be read by OCR. PDFs and other formats stay attached for manual entry only.</span><input id="receipt-file-input" type="file" multiple accept="image/*,application/pdf" onChange={addFiles} className="sr-only" /></label>{form.receipts.length > 0 && <div className="mt-4 space-y-2">{form.receipts.map((receipt, i) => <article key={`${receipt.file_name}-${i}`} className="rounded-control border border-border bg-muted/40 p-3"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><span className="flex min-w-0 items-center gap-2 font-semibold text-ink"><FileText className="h-4 w-4 shrink-0 text-credit" /><span className="truncate">{receipt.file_name}</span></span><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{isOcrImagePart(receipt) ? <><Button type="button" variant="outline" onClick={() => setForm(f => ({ ...f, receipts: f.receipts.map((current, x) => x === i ? { ...current, parts: [{ file_name: current.file_name, file_data: current.file_data }] } : current) }))} className="text-xs">One receipt</Button><Button type="button" variant="outline" onClick={() => setCroppingReceipt(receipt)} className="border-success/30 text-success text-xs">Split / crop</Button></> : <span className="flex min-h-14 items-center justify-center rounded-control border border-border bg-muted/50 px-2 text-center text-xs font-semibold text-muted-foreground">{isPdfReceipt(receipt) ? "Manual only · PDF" : "Manual only · use JPEG, PNG, or WebP"}</span>}<Button type="button" variant="ghost" onClick={() => setForm(f => ({ ...f, receipts: f.receipts.filter((_, x) => x !== i) }))} className="text-xs text-overdue"><Trash2 className="h-4 w-4" /> Remove</Button></div></div><p className={isManualOnlyReceipt(receipt) ? 'mt-2 text-sm font-semibold text-muted-foreground' : 'mt-2 text-sm font-semibold text-success'}>{receiptPartStatus(receipt)}</p></article>)}</div>}<div className="mt-5 grid gap-2 sm:grid-cols-2"><Button type="button" disabled={reading || !ocrableReceiptParts.length} onClick={readReceipts} loading={reading} loadingLabel={ocr?.progress || 'Reading receipt…'} className="bg-success text-white hover:bg-success/90"><ScanLine className="h-5 w-5" /> Read prepared receipts</Button>{(!ocrableReceiptParts.length || manualOnlyReceipts.length > 0) ? <Button type="button" variant="outline" onClick={() => setStep(2)} disabled={reading}>Enter receipt lines manually</Button> : null}</div>{ocrableReceiptParts.length > MAX_RECEIPT_OCR_PARTS ? <p className="mt-2 text-sm text-muted-foreground">Only the first {MAX_RECEIPT_OCR_PARTS} prepared image parts will be sent per read.</p> : null}</section>}

        {step === 2 && <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5"><div className="flex items-start justify-between gap-3"><div><h2 className="text-app-h2 font-semibold text-ink">Review and match receipt lines</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">A 24-pack and 6-pack can both map to Coke. Small and large drinks should map to separate menu items.</p></div><StatusBadge variant="warning">Check every draft</StatusBadge></div>{ocr && <div className={`mt-4 rounded-control border p-4 ${ocr.error ? 'border-warning/20 bg-warning/5 text-warning' : 'border-primary/20 bg-primary/5 text-primary'}`}><div className="font-semibold">{ocr.error ? 'Manual review needed' : `Receipt reader found ${ocr.count} draft line${ocr.count === 1 ? '' : 's'}`}</div><p className="mt-1 text-sm">{ocr.error || ocr.warning}</p>{ocr.warnings?.length ? <ul role="status" aria-label="Receipt OCR warnings" className="mt-3 space-y-1 text-sm"><li className="font-semibold">Receipt parts needing attention:</li>{ocr.warnings.map((warning, index) => <li key={index}>• {warning}</li>)}</ul> : null}{ocr.rawText && <details className="mt-3 text-sm"><summary className="cursor-pointer min-h-14 py-3 font-semibold">Show text read from the receipt</summary><pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-control bg-surface p-3 text-xs text-muted-foreground">{ocr.rawText}</pre></details>}</div>}{form.lines.length === 0 ? <StatePanel variant="empty" title="No receipt lines yet" description="Add a line manually to continue." className="mt-4" /> : <div className="mt-4 space-y-3">{form.lines.map((line, i) => { const selectedItem = selectedJoeRoomItem(line, items); const lineValue = line.menu_item_id || selectedItem?.id || ''; return <article key={line._lineKey || `receipt-line-${i}`} className="rounded-panel border border-border bg-muted/30 p-4"><div className="mb-3 flex items-start justify-between gap-3"><div><p className="text-app-sm font-semibold uppercase tracking-[0.08em] text-muted-foreground">Receipt line {i + 1}</p><h3 className="mt-1 text-app-h3 font-semibold text-ink">{line.ocr_needs_review ? 'OCR draft — check before saving' : line.receipt_description || 'New receipt line'}</h3></div>{form.lines.length > 1 && <Button type="button" variant="ghost" onClick={() => setForm(f => ({ ...f, lines: f.lines.filter((_, x) => x !== i) }))} className="text-overdue"><Trash2 className="h-4 w-4" /> Remove</Button>}</div><div className="grid gap-3 sm:grid-cols-2"><label className="block"><span className="text-app-sm font-semibold text-muted-foreground">Receipt description</span><Input value={line.receipt_description} onChange={e => updateLine(i, 'receipt_description', e.target.value)} placeholder="e.g. Coca-Cola 24 × 330mL" className="mt-2" /></label><SearchableSelect label="JoeRoom item" options={itemOptions} value={lineValue} onValueChange={value => { const item = items.find(candidate => candidate.id === value); setForm(f => ({ ...f, lines: f.lines.map((current, x) => x === i ? { ...current, menu_item_id: value, menu_item_search: item?.name || '' } : current) })); }} placeholder={itemsLoading ? 'Loading items…' : 'Choose a JoeRoom item'} searchPlaceholder="Search item names or categories" emptyMessage="No matching JoeRoom item." /><label className="block"><span className="text-app-sm font-semibold text-muted-foreground">Packages bought</span><Input inputMode="numeric" value={line.pack_count} onChange={e => updateLine(i, 'pack_count', e.target.value)} className="mt-2" /></label><label className="block"><span className="text-app-sm font-semibold text-muted-foreground">Items per package</span><Input inputMode="numeric" value={line.units_per_pack} onChange={e => updateLine(i, 'units_per_pack', e.target.value)} className="mt-2" /></label><label className="block"><span className="text-app-sm font-semibold text-muted-foreground">Receipt total ($)</span><Input inputMode="decimal" value={line.total_cost} onChange={e => updateLine(i, 'total_cost', e.target.value)} className="mt-2" /></label><div className="rounded-control border border-credit/20 bg-credit/5 p-3 text-sm text-credit"><strong>{Number(line.pack_count || 0) * Number(line.units_per_pack || 0)}</strong> total units<br />Unit cost is calculated automatically.</div></div><Button type="button" variant="outline" onClick={() => startNewItem(i)} className="mt-3 border-primary/20 text-primary">+ New JoeRoom item</Button></article>; })}</div>}<div className="mt-4 grid gap-2 sm:grid-cols-2"><Button type="button" variant="outline" onClick={() => setForm(f => ({ ...f, lines: [...f.lines, blankLine()] }))}><Plus className="h-5 w-5" /> Add another receipt line</Button><Button type="button" onClick={() => { setForm(previous => ({ ...previous, lines: withExactSelections(previous.lines, items) })); setStep(3); }} className="bg-success text-white hover:bg-success/90">Check supplier costs and sale prices</Button></div></section>}

        {step === 3 && <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5"><h2 className="text-app-h2 font-semibold text-ink">Choose the future sale price</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">First compare the original purchase total with the receipt. Then choose each future JoeRoom price. This does not change the current price while existing fridge stock remains.</p><div className="mt-4 rounded-panel border border-credit/20 bg-credit/5 p-4 text-credit"><div className="text-app-sm font-semibold uppercase tracking-[0.08em]">Original purchase total</div><div className="mt-1 text-3xl font-semibold tabular-nums text-ink">{dollars(restockTotal)}</div><p className="mt-1 text-sm">This is the total of all receipt lines below. Check it matches the supermarket receipt total before saving.</p></div><div className="mt-4 space-y-3">{form.lines.map((line, i) => { const units = Number(line.pack_count || 0) * Number(line.units_per_pack || 0); const unitCost = units ? Number(line.total_cost || 0) / units : 0; const existingItem = selectedJoeRoomItem(line, items); const hasExistingPrice = existingItem && Number(existingItem.price) > 0; return <article key={line._lineKey || `pricing-line-${i}`} className="grid gap-3 rounded-panel border border-border bg-muted/30 p-4 sm:grid-cols-[1fr_220px]"><div><h3 className="text-app-h3 font-semibold text-ink">{line.receipt_description || `Receipt line ${i + 1}`}</h3><p className="mt-1 text-sm text-muted-foreground"><span className="font-semibold text-ink">Original purchase: {dollars(line.total_cost)}</span> for {units} unit{units === 1 ? '' : 's'} ({dollars(unitCost)} each)</p><p className="mt-2 text-sm font-semibold text-success">{!existingItem ? 'No JoeRoom item selected — choose it in step 2' : hasExistingPrice ? `Current JoeRoom price: ${dollars(existingItem.price)}` : `JoeRoom item selected: ${existingItem.name} · no current sale price`}</p></div><label className="block"><span className="text-app-sm font-semibold text-muted-foreground">Future sale price ($)</span><Input inputMode="decimal" value={line.future_sale_price} onChange={e => updateLine(i, 'future_sale_price', e.target.value)} placeholder="e.g. 3.50" className="mt-2 text-lg font-semibold" /></label></article>; })}</div><label className="mt-4 block"><span className="text-app-sm font-semibold text-muted-foreground">Committee note (optional)</span><Textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className="mt-2" placeholder="Any helpful note about this restock" /></label><Button type="button" onClick={() => setStep(4)} className="mt-4 w-full bg-success text-white hover:bg-success/90">Review and save</Button></section>}

        {step === 4 && <section className="rounded-panel border border-success/20 bg-surface p-5 shadow-panel"><CheckCircle2 className="h-10 w-10 text-success" /><h2 className="mt-3 text-app-h2 font-semibold text-ink">Ready to save this restock</h2><p className="mt-2 max-w-3xl text-muted-foreground">{form.lines.length} receipt line{form.lines.length === 1 ? '' : 's'} will be added to Storage. The current fridge price remains unchanged. If a new price is different, Policy 2 will keep the mixed fridge at the old price until it empties.</p><div className="mt-4 rounded-control bg-muted/50 p-4 text-sm text-muted-foreground"><strong className="text-ink">Final check:</strong> {form.supplier_summary || 'Supermarket not entered'} · {dollars(restockTotal)} original purchase total.</div><Button type="button" disabled={saving} onClick={submit} loading={saving} loadingLabel="Saving" className="mt-5 w-full bg-success text-white hover:bg-success/90">Save restock to Storage</Button></section>}
      </div>

      {croppingReceipt && <ReceiptCropper receipt={croppingReceipt} onClose={() => setCroppingReceipt(null)} onSave={(parts) => { setForm(previous => ({ ...previous, receipts: previous.receipts.map(receipt => receipt.file_data === croppingReceipt.file_data ? { ...receipt, parts } : receipt) })); setCroppingReceipt(null); }} />}

      <Dialog open={newItemLineIndex !== null} onOpenChange={(open) => { if (!open) closeNewItem(); }}><DialogContent className="max-w-lg" onEscapeKeyDown={event => { if (creatingNewItem) event.preventDefault(); }} onPointerDownOutside={event => { if (creatingNewItem) event.preventDefault(); }}><form onSubmit={createNewItem}><DialogHeader><DialogTitle>New JoeRoom item</DialogTitle><DialogDescription>It starts with no fridge stock. You will choose its first JoeRoom sale price in the next step, after seeing its purchase cost.</DialogDescription></DialogHeader><label className="block"><span className="text-app-sm font-semibold text-muted-foreground">Item name</span><Input autoFocus value={newItem.name} onChange={event => setNewItem(current => ({ ...current, name: event.target.value }))} placeholder="e.g. Coke Vanilla" className="mt-2" /></label><SearchableSelect label="Category" options={ITEM_CATEGORIES.map(category => ({ value: category, label: category }))} value={newItem.category} onValueChange={category => setNewItem(current => ({ ...current, category }))} searchPlaceholder="Search item categories" /><SearchableSelect label="Add to receipt line" options={lineOptions} value={newItemLineIndex ?? ''} onValueChange={value => setNewItemLineIndex(Number(value))} searchPlaceholder="Search receipt lines" /><p className="text-xs text-muted-foreground">You can adjust the reorder reminder later in Menu Manager.</p><DialogFooter><Button type="button" variant="outline" data-escape-close onClick={closeNewItem} disabled={creatingNewItem}>Cancel</Button><Button type="submit" loading={creatingNewItem} loadingLabel="Creating" className="bg-success text-white hover:bg-success/90">Create and select</Button></DialogFooter></form></DialogContent></Dialog>
    </PageContainer>
  );
}
