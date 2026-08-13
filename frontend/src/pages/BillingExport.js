import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';

import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '../components/ui/alert-dialog';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { StatePanel } from '../components/ui/StatePanel';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const cycleDate = (value) => format(new Date(value), 'd MMM yyyy');

const filenameFromResponse = (response, fallback) => {
  const header = response.headers?.['content-disposition'];
  const match = header?.match(/filename="?([^";]+)"?/i);
  return match?.[1] || fallback;
};

const saveDownload = (response, fallbackFilename) => {
  const url = window.URL.createObjectURL(new Blob([response.data]));
  const link = document.createElement('a');
  link.href = url;
  link.download = filenameFromResponse(response, fallbackFilename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
};

const restoreDialogFocus = (event, targetRef) => {
  event.preventDefault();
  targetRef.current?.focus({ preventScroll: true });
};

const Currency = ({ value, className = '' }) => {
  const amount = Number(value || 0);
  const credit = amount < 0;
  const formatted = credit ? `-$${Math.abs(amount).toFixed(2)}` : `$${amount.toFixed(2)}`;

  return (
    <span
      className={`tabular-nums ${className} ${credit ? 'text-credit' : ''}`}
      aria-label={credit ? `Credit ${formatted}` : formatted}
    >
      {formatted}
    </span>
  );
};

const MetricTile = ({ label, value, tone = 'ink' }) => (
  <div className="rounded-control border border-border bg-canvas px-4 py-3">
    <p className="text-app-sm font-medium text-muted-foreground">{label}</p>
    <p className={`mt-1 text-app-h2 font-semibold tabular-nums ${tone === 'success' ? 'text-success' : tone === 'credit' ? 'text-credit' : 'text-ink'}`}>
      {value}
    </p>
  </div>
);

const BillingStateLayout = ({ children }) => (
  <div className="h-dvh overflow-y-auto overscroll-contain bg-canvas p-4 sm:p-6">
    <main className="mx-auto max-w-6xl space-y-5 pb-8">
      <h1 className="text-app-h1 font-semibold tracking-tight text-ink">Billing export</h1>
      {children}
    </main>
  </div>
);

const BillingExport = () => {
  const [currentCycle, setCurrentCycle] = useState(null);
  const [cycles, setCycles] = useState([]);
  const [cycleName, setCycleName] = useState('');
  const [periodStartDate, setPeriodStartDate] = useState('');
  const [periodEndDate, setPeriodEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [freezing, setFreezing] = useState(false);
  const [downloading, setDownloading] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [importPreview, setImportPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [freezeConfirmOpen, setFreezeConfirmOpen] = useState(false);
  const [reconcileConfirmOpen, setReconcileConfirmOpen] = useState(false);
  const freezeTriggerRef = useRef(null);
  const reconcileTriggerRef = useRef(null);
  const freezingRef = useRef(false);
  const reconcilingRef = useRef(false);
  const previewingRef = useRef(false);
  const downloadingRef = useRef(false);
  const refreshingRef = useRef(false);
  const navigate = useNavigate();

  const loadBillingData = useCallback(async () => {
    try {
      setLoadError(false);
      const [currentResponse, cyclesResponse] = await Promise.all([
        axios.get(`${API}/billing/cycles/current`),
        axios.get(`${API}/billing/cycles`),
      ]);
      setCurrentCycle(currentResponse.data);
      setCycles(cyclesResponse.data);
      setPeriodStartDate(currentResponse.data.start_date || '');
      setPeriodEndDate(currentResponse.data.end_date || '');
    } catch (error) {
      setLoadError(true);
      toast.error(error.response?.data?.detail || 'Could not load billing cycles');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBillingData();
  }, [loadBillingData]);

  const refreshBillingData = async () => {
    if (refreshing || refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      await loadBillingData();
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  };

  const frozenCycle = currentCycle?.pending_frozen_cycle;

  const downloadCycleFile = async (cycle, type = 'transfer') => {
    const downloadKey = `${cycle.id}:${type}`;
    if (downloading || downloadingRef.current) return;
    downloadingRef.current = true;
    setDownloading(downloadKey);
    try {
      const response = await axios.get(`${API}/billing/cycles/${cycle.id}/${type}`, {
        responseType: 'blob',
      });
      saveDownload(response, type === 'transfer' ? cycle.transfer_filename : cycle.final_bills_filename);
    } catch (error) {
      toast.error('Could not download the cycle snapshot');
    } finally {
      downloadingRef.current = false;
      setDownloading('');
    }
  };

  const freezeCycle = () => {
    if (!currentCycle?.can_freeze || freezing || freezingRef.current) return;
    if (!periodStartDate || !periodEndDate) {
      toast.error('Choose a billing-period start and end date');
      return;
    }
    if (periodStartDate > periodEndDate) {
      toast.error('The billing-period start date must be before the end date');
      return;
    }
    setFreezeConfirmOpen(true);
  };

  const confirmFreezeCycle = async () => {
    if (freezing || freezingRef.current) return;
    freezingRef.current = true;
    setFreezeConfirmOpen(false);
    setFreezing(true);
    try {
      const response = await axios.post(
        `${API}/billing/cycles/freeze`,
        {
          cycle_name: cycleName.trim() || undefined,
          start_date: periodStartDate,
          end_date: periodEndDate,
        },
        { responseType: 'blob' }
      );
      saveDownload(response, 'Joe Cabinet Tick Transfer.xlsx');
      setCycleName('');
      const emailDelivery = response.headers?.['x-committee-email-delivery'];
      const salesAnalysisDelivery = response.headers?.['x-committee-sales-analysis'];
      const reason = response.headers?.['x-committee-email-delivery-reason'];
      if (emailDelivery === 'sent' && salesAnalysisDelivery === 'attached') {
        toast.success('Cycle frozen. The tick-transfer workbook and aggregate Sales Analysis PDF were emailed together.');
      } else if (emailDelivery === 'sent' && salesAnalysisDelivery === 'unavailable') {
        toast.warning(reason
          ? `Cycle frozen and workbook emailed, but the aggregate Sales Analysis PDF was unavailable: ${reason}`
          : 'Cycle frozen and workbook emailed, but the aggregate Sales Analysis PDF was unavailable');
      } else {
        toast.warning(reason
          ? `Cycle frozen and workbook downloaded, but the workbook + aggregate PDF email was not sent: ${reason}`
          : 'Cycle frozen and workbook downloaded, but the workbook + aggregate PDF email could not be sent');
      }
      await loadBillingData();
    } catch (error) {
      const detail = error.response?.data?.detail;
      toast.error(typeof detail === 'string' ? detail : 'Could not freeze the billing cycle');
    } finally {
      freezingRef.current = false;
      setFreezing(false);
    }
  };

  const getFormData = () => {
    const formData = new FormData();
    formData.append('file', selectedFile);
    return formData;
  };

  const previewImport = async () => {
    if (!frozenCycle || !selectedFile) {
      toast.error('Choose the completed Master workbook first');
      return;
    }
    if (previewing || previewingRef.current) return;
    previewingRef.current = true;
    setPreviewing(true);
    try {
      const response = await axios.post(
        `${API}/billing/cycles/${frozenCycle.id}/import-preview`,
        getFormData()
      );
      setImportPreview(response.data);
      if (response.data.can_import) {
        toast.success('Import preview is ready to apply');
      } else {
        toast.error('Fix the listed names or totals before applying this file');
      }
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Could not read Print BILLS');
      setImportPreview(null);
    } finally {
      previewingRef.current = false;
      setPreviewing(false);
    }
  };

  const reconcileCycle = () => {
    if (!frozenCycle || !selectedFile || !importPreview?.can_import || reconciling || reconcilingRef.current) return;
    setReconcileConfirmOpen(true);
  };

  const confirmReconcileCycle = async () => {
    if (reconciling || reconcilingRef.current) return;
    reconcilingRef.current = true;
    setReconcileConfirmOpen(false);
    setReconciling(true);
    try {
      const response = await axios.post(
        `${API}/billing/cycles/${frozenCycle.id}/reconcile`,
        getFormData()
      );
      toast.success(response.data.message);
      setSelectedFile(null);
      setImportPreview(null);
      await loadBillingData();
    } catch (error) {
      const detail = error.response?.data?.detail;
      toast.error(typeof detail === 'string' ? detail : 'The final totals could not be imported');
    } finally {
      reconcilingRef.current = false;
      setReconciling(false);
    }
  };

  const onFileChange = (event) => {
    setSelectedFile(event.target.files?.[0] || null);
    setImportPreview(null);
  };

  const issues = importPreview?.issues;
  const issueGroups = issues ? [
    ['Unknown names', issues.unknown_names],
    ['Duplicate names in Print BILLS', issues.duplicate_names],
    ['Ambiguous app names', issues.ambiguous_names],
    ['Rows with invalid TOTAL values', issues.invalid_rows],
  ].filter(([, values]) => values?.length) : [];
  const pieDayRows = importPreview?.matched_rows || [];
  const hasPieDayColumn = pieDayRows.some((row) => row.pie_day_total != null || row.pie_day_amount != null || row.pie_day != null);
  const removedCount = importPreview?.removed_from_print_bills?.length || 0;
  const removalNote = removedCount
    ? ` ${removedCount} card${removedCount === 1 ? '' : 's'} removed from Print BILLS will be archived; their existing JoeRoom balances and history will be retained.`
    : '';
  const freezeConfirmation = `Freeze every waiting order for ${periodStartDate ? cycleDate(periodStartDate) : 'the selected start date'} to ${periodEndDate ? cycleDate(periodEndDate) : 'the selected end date'}? A permanent snapshot will be kept. Purchases made after this point remain in the next billing cycle and balances will not be reset.`;
  const reconcileConfirmation = importPreview
    ? `Apply ${importPreview.matched_rows.length} final totals? JoeRoom will keep any purchases made after ${cycleDate(frozenCycle?.frozen_at)} on top of each official balance.${removalNote}`
    : '';
  const currentStatus = frozenCycle
    ? { variant: 'warning', label: 'Frozen, awaiting final totals' }
    : currentCycle?.can_freeze
      ? { variant: 'primary', label: 'Open cycle' }
      : { variant: 'neutral', label: 'Ready for next cycle' };

  const historyRows = useMemo(() => cycles || [], [cycles]);

  if (loading) {
    return (
      <BillingStateLayout>
        <StatePanel variant="loading" title="Loading billing cycles" description="Checking the open cycle and permanent export history." />
      </BillingStateLayout>
    );
  }

  if (loadError && !currentCycle) {
    return (
      <BillingStateLayout>
        <StatePanel
          variant="error"
          title="Billing cycles could not be loaded"
          description="The local billing service did not return the cycle status or history."
          action={<Button variant="primary" loading={refreshing} loadingLabel="Retrying..." onClick={refreshBillingData}>Try again</Button>}
        />
      </BillingStateLayout>
    );
  }

  return (
    <div className="h-dvh overflow-y-auto overscroll-contain bg-canvas p-3 sm:p-5">
      <main className="mx-auto max-w-6xl space-y-5 pb-8">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <Button variant="ghost" size="sm" className="-ml-3 w-fit justify-start px-3 text-muted-foreground" onClick={() => navigate('/committee-dashboard')}>
              <ArrowLeft aria-hidden="true" />
              Back to dashboard
            </Button>
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-app-h1 font-semibold tracking-tight text-ink">Billing export</h1>
                <StatusBadge variant={currentStatus.variant}>{currentStatus.label}</StatusBadge>
              </div>
              <p className="mt-2 max-w-3xl text-app-sm leading-6 text-muted-foreground">
                Freeze waiting purchases into a permanent snapshot, move official totals through the Master workbook, and keep later purchases in the next cycle.
              </p>
            </div>
          </div>
          <Button variant="outline" loading={refreshing} loadingLabel="Refreshing..." onClick={refreshBillingData}>
            <RefreshCw aria-hidden="true" />
            Refresh
          </Button>
        </header>

        <section className="rounded-panel border border-primary/20 bg-primary/5 p-4 shadow-panel sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <p className="text-app-sm font-semibold uppercase tracking-[0.12em] text-primary">Official workbook workflow</p>
              <h2 className="mt-1 text-app-h2 font-semibold text-ink">Three checkpoints keep the ledger safe</h2>
              <p className="mt-1 max-w-3xl text-app-sm leading-6 text-muted-foreground">
                The transfer workbook is generated from the frozen snapshot. The completed Master workbook remains the official source for final totals.
              </p>
            </div>
            <StatusBadge variant="primary" icon={<FileSpreadsheet aria-hidden="true" />}>Manual preview before apply</StatusBadge>
          </div>
          <ol className="mt-4 grid gap-3 lg:grid-cols-3">
            <li className="rounded-control border border-border bg-surface p-4 shadow-control">
              <p className="text-app-sm font-semibold text-primary">01. Freeze and download</p>
              <p className="mt-2 text-app-sm leading-6 text-muted-foreground">The workbook and aggregate Sales Analysis PDF are emailed together when committee email is connected. Copy the $0.50-$4.50 columns into matching Joe Bill Manager tick columns.</p>
            </li>
            <li className="rounded-control border border-border bg-surface p-4 shadow-control">
              <p className="text-app-sm font-semibold text-primary">02. Run Print Bill Cycle</p>
              <p className="mt-2 text-app-sm leading-6 text-muted-foreground">Email the single bills spreadsheet as usual, then save the completed Joe Bill Manager workbook.</p>
            </li>
            <li className="rounded-control border border-border bg-surface p-4 shadow-control">
              <p className="text-app-sm font-semibold text-primary">03. Preview and apply</p>
              <p className="mt-2 text-app-sm leading-6 text-muted-foreground">Upload the saved workbook. JoeRoom blocks unknown, duplicate, ambiguous, or invalid matches before balances change.</p>
            </li>
          </ol>
          <div className="mt-4 rounded-control border border-warning/25 bg-warning/10 p-3 text-app-sm leading-6 text-ink">
            <strong>Pie Day:</strong> bakery charges remain in their separate column and are included in each employee total. They are not converted into regular menu ticks.
          </div>
        </section>

        <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-primary/10 text-primary">
                <FileSpreadsheet className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-app-h2 font-semibold text-ink">Open billing cycle</h2>
                  <StatusBadge variant={currentStatus.variant}>{currentStatus.label}</StatusBadge>
                </div>
                <p className="mt-1 max-w-3xl text-app-sm leading-6 text-muted-foreground">
                  Only waiting orders are included in this snapshot. Purchases made after a freeze remain allowed and are carried by the next cycle.
                </p>
              </div>
            </div>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <MetricTile label="Waiting orders" value={currentCycle?.orders_waiting || 0} />
            <MetricTile label="Waiting value" value={<Currency value={currentCycle?.total_amount} />} tone="success" />
            <MetricTile label="Billing period" value={periodStartDate && periodEndDate ? `${cycleDate(periodStartDate)} to ${cycleDate(periodEndDate)}` : 'Not set'} />
          </div>

          {frozenCycle ? (
            <div className="mt-5 flex flex-col gap-4 rounded-control border border-warning/30 bg-warning/10 p-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-ink">Snapshot waiting for official totals</p>
                  <p className="mt-1 text-app-sm leading-6 text-muted-foreground">{frozenCycle.cycle_name} is frozen. New purchases are safely waiting for the next billing cycle.</p>
                </div>
              </div>
              <Button
                variant="outline"
                loading={downloading === `${frozenCycle.id}:transfer`}
                loadingLabel="Downloading..."
                onClick={() => downloadCycleFile(frozenCycle)}
                className="shrink-0"
              >
                <Download aria-hidden="true" />
                Download frozen copy
              </Button>
            </div>
          ) : (
            <div className="mt-5 space-y-4 rounded-control border border-border bg-canvas p-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-app-sm font-semibold text-ink">
                  <span className="mb-2 block">Cycle starts</span>
                  <Input data-testid="billing-start-date" type="date" value={periodStartDate} onChange={(event) => setPeriodStartDate(event.target.value)} />
                </label>
                <label className="block text-app-sm font-semibold text-ink">
                  <span className="mb-2 block">Cycle ends</span>
                  <Input data-testid="billing-end-date" type="date" value={periodEndDate} onChange={(event) => setPeriodEndDate(event.target.value)} />
                </label>
              </div>
              <p className="rounded-control border border-border bg-surface px-3 py-2 text-app-sm leading-6 text-muted-foreground">
                The default starts on the previous freeze date. Changing these dates updates the workbook and cycle history; every waiting order is still included safely.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <label className="block flex-1 text-app-sm font-semibold text-ink">
                  <span className="mb-2 block">Cycle name <span className="font-normal text-muted-foreground">(optional)</span></span>
                  <Input value={cycleName} onChange={(event) => setCycleName(event.target.value)} maxLength={100} placeholder="For example, August cycle" />
                </label>
                <Button ref={freezeTriggerRef} data-testid="generate-export-btn" type="button" loading={freezing} loadingLabel="Freezing..." disabled={!currentCycle?.can_freeze} onClick={freezeCycle} className="shrink-0">
                  <Download aria-hidden="true" />
                  Freeze and download ticks
                </Button>
              </div>
            </div>
          )}
        </section>

        {frozenCycle && (
          <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-control bg-credit/10 text-credit">
                  <Upload className="h-6 w-6" aria-hidden="true" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-app-h2 font-semibold text-ink">Import official Print BILLS totals</h2>
                    <StatusBadge variant="warning">Manual review required</StatusBadge>
                  </div>
                  <p className="mt-1 max-w-3xl text-app-sm leading-6 text-muted-foreground">After pasting ticks into Master and running Print Bill Cycle, upload the saved Master workbook. JoeRoom checks names and totals before changing any balances.</p>
                </div>
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-3 lg:flex-row lg:items-end">
              <label className="block flex-1 text-app-sm font-semibold text-ink">
                <span className="mb-2 block">Completed Master workbook</span>
                <Input type="file" accept=".xlsx,.xlsm" onChange={onFileChange} />
              </label>
              <Button type="button" variant="outline" loading={previewing} loadingLabel="Reading workbook..." disabled={!selectedFile} onClick={previewImport} className="shrink-0">
                <Upload aria-hidden="true" />
                Preview import
              </Button>
            </div>
            {selectedFile && <p className="mt-2 text-app-sm text-muted-foreground">Selected: {selectedFile.name}</p>}

            {importPreview && (
              <div className="mt-5 space-y-3">
                {issueGroups.length > 0 ? (
                  <div className="rounded-control border border-overdue/25 bg-overdue/5 p-4 text-app-sm text-overdue" role="alert">
                    <div className="flex items-center gap-2 font-semibold"><StatusBadge variant="danger">Import blocked</StatusBadge><span>Fix these rows before applying the workbook.</span></div>
                    <div className="mt-3 space-y-2">
                      {issueGroups.map(([title, values]) => (
                        <p key={title}><span className="font-semibold">{title}:</span> {values.join(', ')}</p>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-control border border-success/25 bg-success/5 p-4 text-app-sm text-ink">
                    <div className="flex flex-wrap items-center gap-2"><StatusBadge variant="success">Ready to import</StatusBadge><span>{importPreview.matched_rows.length} final totals matched.</span></div>
                    <p className="mt-2 text-muted-foreground">The resulting balance is the official Master TOTAL plus purchases made after this cycle was frozen.</p>
                  </div>
                )}

                {importPreview.removed_from_print_bills?.length > 0 && (
                  <div className="rounded-control border border-warning/30 bg-warning/10 p-4 text-app-sm text-ink">
                    <div className="flex items-center gap-2 font-semibold"><StatusBadge variant="warning">Cards removed from Print BILLS</StatusBadge></div>
                    <p className="mt-2 leading-6 text-muted-foreground">These people are no longer in the Master workbook. Applying this import will archive their JoeRoom cards so they cannot place new orders. Their existing JoeRoom balances and history will be retained.</p>
                    <p className="mt-2 font-semibold">{importPreview.removed_from_print_bills.map((employee) => employee.employee_name).join(', ')}</p>
                  </div>
                )}

                {importPreview.resolved_snapshot_names?.length > 0 && (
                  <div className="rounded-control border border-primary/20 bg-primary/5 p-4 text-app-sm text-ink">
                    <p className="font-semibold">Resolved employee records</p>
                    <div className="mt-2 space-y-1">
                      {importPreview.resolved_snapshot_names.map((resolution) => (
                        <p key={`${resolution.frozen_name}-${resolution.matched_name}`}>{resolution.frozen_name} -&gt; {resolution.matched_name}</p>
                      ))}
                    </div>
                    <p className="mt-2 text-muted-foreground">The frozen snapshot stays unchanged. This only links its deleted record to the matching Master employee.</p>
                  </div>
                )}

                {importPreview.matched_rows.length > 0 && (
                  <div className="overflow-hidden rounded-control border border-border">
                    <Table className="min-w-[700px]">
                      <TableHeader className="bg-muted/60">
                        <TableRow>
                          <TableHead>Employee</TableHead>
                          <TableHead className="text-right">Official TOTAL</TableHead>
                          <TableHead className="text-right">After-freeze purchases</TableHead>
                          {hasPieDayColumn && <TableHead className="text-right">Pie Day</TableHead>}
                          <TableHead className="text-right">New app balance</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {importPreview.matched_rows.map((row) => (
                          <TableRow key={row.employee_id}>
                            <TableCell className="font-semibold text-ink">{row.employee_name}</TableCell>
                            <TableCell className="text-right"><Currency value={row.official_total} /></TableCell>
                            <TableCell className="text-right"><Currency value={row.post_export_amount} /></TableCell>
                            {hasPieDayColumn && <TableCell className="text-right"><Currency value={row.pie_day_total ?? row.pie_day_amount ?? row.pie_day} /></TableCell>}
                            <TableCell className="text-right font-semibold"><Currency value={row.resulting_balance} className="text-success" /></TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                )}

                {importPreview.can_import && (
                  <div className="flex justify-end">
                    <Button ref={reconcileTriggerRef} type="button" loading={reconciling} loadingLabel="Applying totals..." onClick={reconcileCycle}>
                      <CheckCircle2 aria-hidden="true" />
                      Apply final totals
                    </Button>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-app-h2 font-semibold text-ink">Billing cycle history</h2>
              <p className="mt-1 text-app-sm leading-6 text-muted-foreground">Frozen transfer workbooks and imported Master workbooks remain available as permanent snapshots.</p>
            </div>
            <StatusBadge variant="neutral">{historyRows.length} snapshot{historyRows.length === 1 ? '' : 's'}</StatusBadge>
          </div>

          {historyRows.length === 0 ? (
            <StatePanel variant="empty" title="No billing cycles yet" description="Freeze a waiting cycle to create the first permanent export snapshot." className="mt-4 min-h-40 shadow-none" />
          ) : (
            <div className="mt-4 overflow-hidden rounded-control border border-border">
              <Table className="min-w-[760px]">
                <TableHeader className="bg-muted/60">
                  <TableRow>
                    <TableHead>Cycle</TableHead>
                    <TableHead>Period</TableHead>
                    <TableHead className="text-right">Orders</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Files</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historyRows.map((cycle) => (
                    <TableRow key={cycle.id}>
                      <TableCell>
                        <p className="font-semibold text-ink">{cycle.cycle_name}</p>
                        <p className="mt-1 text-app-xs text-muted-foreground">{cycleDate(cycle.created_at || cycle.start_date)}</p>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{cycleDate(cycle.start_date)} to {cycleDate(cycle.end_date)}</TableCell>
                      <TableCell className="text-right font-semibold">{cycle.total_orders}</TableCell>
                      <TableCell className="text-right font-semibold"><Currency value={cycle.total_amount} className="text-success" /></TableCell>
                      <TableCell>
                        <StatusBadge variant={cycle.status === 'reconciled' ? 'success' : 'warning'}>
                          {cycle.status === 'reconciled' ? `Reconciled ${cycleDate(cycle.reconciled_at)}` : 'Awaiting final totals'}
                        </StatusBadge>
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-2">
                          <Button variant="outline" size="sm" loading={downloading === `${cycle.id}:transfer`} loadingLabel="Downloading..." onClick={() => downloadCycleFile(cycle)}>
                            Transfer copy
                          </Button>
                          {cycle.final_bills_filename && <Button variant="outline" size="sm" loading={downloading === `${cycle.id}:final-bills`} loadingLabel="Downloading..." onClick={() => downloadCycleFile(cycle, 'final-bills')}>
                            Final bills copy
                          </Button>}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      </main>

      <AlertDialog open={freezeConfirmOpen} onOpenChange={setFreezeConfirmOpen}>
        <AlertDialogContent onCloseAutoFocus={(event) => restoreDialogFocus(event, freezeTriggerRef)}>
          <AlertDialogHeader>
            <AlertDialogTitle>Freeze this billing cycle?</AlertDialogTitle>
            <AlertDialogDescription>{freezeConfirmation}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="rounded-control border border-warning/25 bg-warning/10 p-3 text-app-sm leading-6 text-ink">
            Purchases remain available after the freeze. They will not be included in this permanent snapshot.
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={freezing}>Review dates</AlertDialogCancel>
            <AlertDialogAction disabled={freezing} onClick={confirmFreezeCycle}>Freeze and download</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={reconcileConfirmOpen} onOpenChange={setReconcileConfirmOpen}>
        <AlertDialogContent onCloseAutoFocus={(event) => restoreDialogFocus(event, reconcileTriggerRef)}>
          <AlertDialogHeader>
            <AlertDialogTitle>Apply official Print BILLS totals?</AlertDialogTitle>
            <AlertDialogDescription>{reconcileConfirmation}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="rounded-control border border-overdue/25 bg-overdue/5 p-3 text-app-sm leading-6 text-ink">
            This updates balances and can archive cards removed from Print BILLS. Check the preview rows and match warnings before continuing.
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={reconciling}>Keep preview</AlertDialogCancel>
            <AlertDialogAction disabled={reconciling} onClick={confirmReconcileCycle}>Apply final totals</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default BillingExport;
