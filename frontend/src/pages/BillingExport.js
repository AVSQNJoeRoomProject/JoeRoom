import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { format } from 'date-fns';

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

const Currency = ({ value, className = '' }) => (
  <span className={className}>${Number(value || 0).toFixed(2)}</span>
);

const BillingExport = () => {
  const [currentCycle, setCurrentCycle] = useState(null);
  const [cycles, setCycles] = useState([]);
  const [cycleName, setCycleName] = useState('');
  const [periodStartDate, setPeriodStartDate] = useState('');
  const [periodEndDate, setPeriodEndDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [freezing, setFreezing] = useState(false);
  const [selectedFile, setSelectedFile] = useState(null);
  const [importPreview, setImportPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const navigate = useNavigate();

  const loadBillingData = useCallback(async () => {
    try {
      const [currentResponse, cyclesResponse] = await Promise.all([
        axios.get(`${API}/billing/cycles/current`),
        axios.get(`${API}/billing/cycles`),
      ]);
      setCurrentCycle(currentResponse.data);
      setCycles(cyclesResponse.data);
      setPeriodStartDate(currentResponse.data.start_date || '');
      setPeriodEndDate(currentResponse.data.end_date || '');
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Could not load billing cycles');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBillingData();
  }, [loadBillingData]);

  const frozenCycle = currentCycle?.pending_frozen_cycle;

  const downloadCycleFile = async (cycle, type = 'transfer') => {
    try {
      const response = await axios.get(`${API}/billing/cycles/${cycle.id}/${type}`, {
        responseType: 'blob',
      });
      saveDownload(response, type === 'transfer' ? cycle.transfer_filename : cycle.final_bills_filename);
    } catch (error) {
      toast.error('Could not download the cycle snapshot');
    }
  };

  const freezeCycle = async () => {
    if (!currentCycle?.can_freeze) return;
    if (!periodStartDate || !periodEndDate) {
      toast.error('Choose a billing-period start and end date');
      return;
    }
    if (periodStartDate > periodEndDate) {
      toast.error('The billing-period start date must be before the end date');
      return;
    }
    const confirmed = window.confirm(
      `Freeze every waiting order for ${cycleDate(periodStartDate)} to ${cycleDate(periodEndDate)}? A permanent snapshot will be kept. Purchases made after this point remain in the next billing cycle and balances will not be reset.`
    );
    if (!confirmed) return;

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
      setPreviewing(false);
    }
  };

  const reconcileCycle = async () => {
    if (!frozenCycle || !selectedFile || !importPreview?.can_import) return;
    const removedCount = importPreview.removed_from_print_bills?.length || 0;
    const removalNote = removedCount
      ? ` ${removedCount} card${removedCount === 1 ? '' : 's'} removed from Print BILLS will be archived; their existing JoeRoom balances and history will be retained.`
      : '';
    const confirmed = window.confirm(
      `Apply ${importPreview.matched_rows.length} final totals? JoeRoom will keep any purchases made after ${cycleDate(frozenCycle.frozen_at)} on top of each official balance.${removalNote}`
    );
    if (!confirmed) return;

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

  if (loading) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-50 text-xl text-slate-600">
        Loading billing cycles...
      </div>
    );
  }

  return (
    <div className="h-dvh overflow-y-auto bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-5xl pb-8">
        <button
          onClick={() => navigate('/committee-dashboard')}
          className="mb-5 flex items-center gap-2 font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-5 w-5" />
          Back to Dashboard
        </button>

        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 sm:text-4xl" style={{ fontFamily: 'Outfit' }}>
              Billing Cycles
            </h1>
            <p className="mt-1 text-slate-600">
              Freeze purchases when the committee is ready, email the tick-transfer workbook and aggregate Sales Analysis PDF together, then import the official Print BILLS totals.
            </p>
          </div>
          <button
            onClick={loadBillingData}
            className="flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" /> Refresh
          </button>
        </div>

        <section className="mb-6 rounded-2xl border border-slate-200 bg-slate-100 p-4 sm:p-5">
          <h2 className="text-lg font-bold text-slate-900">How to complete a billing cycle</h2>
          <ol className="mt-3 grid gap-3 text-sm text-slate-700 md:grid-cols-3">
            <li className="rounded-xl bg-white p-3"><strong>1. Freeze & download ticks.</strong><br />The committee email contains the same tick-transfer workbook plus an aggregate Sales Analysis PDF. Every active person is listed alphabetically, including zero-tick rows. Copy the $0.50–$4.50 columns into the matching Joe Bill Manager tick columns in one paste.</li>
            <li className="rounded-xl bg-white p-3"><strong>2. Run Joe Bill Manager’s Print Bill Cycle.</strong><br />Email the single bills spreadsheet as usual, then save the completed Joe Bill Manager workbook.</li>
            <li className="rounded-xl bg-white p-3"><strong>3. Upload the saved Joe Bill Manager workbook.</strong><br />Preview the final totals, then apply them. JoeRoom keeps later purchases for the next cycle.</li>
          </ol>
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><strong>Pie Day:</strong> Pie Day bakery charges are shown in a separate column and included in each employee total. They are not converted into regular menu ticks.</p>
        </section>

        <section className="mb-6 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-4 flex items-start gap-3">
            <div className="rounded-xl bg-emerald-100 p-3 text-emerald-700"><FileSpreadsheet className="h-6 w-6" /></div>
            <div>
              <h2 className="text-xl font-bold text-slate-900">1. Freeze and email the waiting orders</h2>
              <p className="mt-1 text-sm text-slate-600">
                JoeRoom downloads the tick-transfer workbook and emails it together with an aggregate Sales Analysis PDF when committee email is connected. The workbook lists every active person alphabetically, including zero-tick rows. Copy only the $0.50–$4.50 columns into the matching Joe Bill Manager tick columns; every $5 item is already two $2.50 ticks.
              </p>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl bg-slate-50 p-4">
              <div className="text-sm font-medium text-slate-500">Waiting orders</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{currentCycle?.orders_waiting || 0}</div>
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <div className="text-sm font-medium text-slate-500">Waiting value</div>
              <Currency value={currentCycle?.total_amount} className="mt-1 block text-2xl font-bold text-emerald-700" />
            </div>
            <div className="rounded-xl bg-slate-50 p-4">
              <div className="text-sm font-medium text-slate-500">Billing period</div>
              <div className="hidden">
                {currentCycle ? `${cycleDate(currentCycle.start_date)} – ${cycleDate(currentCycle.end_date)}` : '—'}
              </div>
              <div className="mt-1 text-base font-bold text-slate-900">
                {periodStartDate && periodEndDate ? `${cycleDate(periodStartDate)} to ${cycleDate(periodEndDate)}` : 'Not set'}
              </div>
            </div>
          </div>

          {frozenCycle ? (
            <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex items-center gap-2 font-bold text-amber-950"><AlertTriangle className="h-5 w-5" /> Cycle awaiting final totals</div>
                  <p className="mt-1 text-sm text-amber-900">{frozenCycle.cycle_name} is frozen. New purchases are safely waiting for the next cycle.</p>
                </div>
                <button
                  onClick={() => downloadCycleFile(frozenCycle)}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl border border-amber-400 bg-white px-4 font-semibold text-amber-900 hover:bg-amber-100"
                >
                  <Download className="h-4 w-4" /> Download frozen copy
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-slate-700">Cycle starts</span>
                  <input
                    data-testid="billing-start-date"
                    type="date"
                    value={periodStartDate}
                    onChange={(event) => setPeriodStartDate(event.target.value)}
                    className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-800 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                  />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-slate-700">Cycle ends</span>
                  <input
                    data-testid="billing-end-date"
                    type="date"
                    value={periodEndDate}
                    onChange={(event) => setPeriodEndDate(event.target.value)}
                    className="h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-800 outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                  />
                </label>
              </div>
              <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm leading-5 text-slate-600">
                The default starts on the previous freeze date. Changing these dates updates the workbook and cycle history; every waiting order is still included safely.
              </p>
              <div className="flex flex-col gap-3 sm:flex-row">
              <input
                value={cycleName}
                onChange={(event) => setCycleName(event.target.value)}
                maxLength={100}
                placeholder="Cycle name (optional)"
                className="h-12 flex-1 rounded-xl border border-slate-300 px-4 outline-none focus:border-emerald-500"
              />
              <button
                data-testid="generate-export-btn"
                type="button"
                disabled={freezing || !currentCycle?.can_freeze}
                onClick={freezeCycle}
                className="flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 font-bold text-white shadow-sm hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {freezing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />}
                {freezing ? 'Freezing…' : 'Freeze & Download Ticks'}
              </button>
              </div>
            </div>
          )}
        </section>

        {frozenCycle && (
          <section className="mb-6 rounded-2xl border border-blue-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-4 flex items-start gap-3">
              <div className="rounded-xl bg-blue-100 p-3 text-blue-700"><Upload className="h-6 w-6" /></div>
              <div>
                <h2 className="text-xl font-bold text-slate-900">2. Import final Print BILLS totals</h2>
                <p className="mt-1 text-sm text-slate-600">After pasting ticks into Master and running Print Bill Cycle, upload the saved Master workbook. JoeRoom checks names and totals before changing any balances.</p>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <input
                type="file"
                accept=".xlsx,.xlsm"
                onChange={onFileChange}
                className="block w-full rounded-xl border border-slate-300 bg-slate-50 p-2 text-sm sm:flex-1"
              />
              <button
                type="button"
                onClick={previewImport}
                disabled={!selectedFile || previewing}
                className="flex h-11 items-center justify-center gap-2 rounded-xl border border-blue-300 bg-blue-50 px-4 font-bold text-blue-800 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {previewing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
                Preview import
              </button>
            </div>
            {selectedFile && <p className="mt-2 text-sm text-slate-500">Selected: {selectedFile.name}</p>}

            {importPreview && (
              <div className="mt-5">
                {issueGroups.length > 0 ? (
                  <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900">
                    <div className="mb-2 flex items-center gap-2 font-bold"><AlertTriangle className="h-5 w-5" /> Import blocked</div>
                    {issueGroups.map(([title, values]) => (
                      <div key={title} className="mb-2 last:mb-0"><span className="font-semibold">{title}:</span> {values.join(', ')}</div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">
                    <div className="flex items-center gap-2 font-bold"><CheckCircle2 className="h-5 w-5" /> Ready to import {importPreview.matched_rows.length} final totals</div>
                    <p className="mt-1">The resulting balance is the official Master TOTAL plus purchases made after this cycle was frozen.</p>
                  </div>
                )}

                {importPreview.removed_from_print_bills?.length > 0 && (
                  <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
                    <div className="flex items-center gap-2 font-bold"><AlertTriangle className="h-5 w-5" /> Cards removed from Print BILLS</div>
                    <p className="mt-1">These people are no longer in the Master workbook. Applying this import will archive their JoeRoom cards so they cannot place new orders. Their existing JoeRoom balances and history will be retained.</p>
                    <div className="mt-2 font-semibold">{importPreview.removed_from_print_bills.map((employee) => employee.employee_name).join(', ')}</div>
                  </div>
                )}

                {importPreview.resolved_snapshot_names?.length > 0 && (
                  <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950">
                    <div className="font-bold">Resolved employee record{importPreview.resolved_snapshot_names.length > 1 ? 's' : ''}</div>
                    {importPreview.resolved_snapshot_names.map((resolution) => (
                      <div key={`${resolution.frozen_name}-${resolution.matched_name}`} className="mt-1">
                        {resolution.frozen_name} → {resolution.matched_name}
                      </div>
                    ))}
                    <p className="mt-2 text-blue-900">The frozen snapshot is kept unchanged; this only links its deleted record to the one matching Master employee.</p>
                  </div>
                )}

                {importPreview.matched_rows.length > 0 && (
                  <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full min-w-[640px] text-sm">
                      <thead className="bg-slate-100 text-left text-slate-600">
                        <tr>
                          <th className="px-4 py-3 font-bold">Employee</th>
                          <th className="px-4 py-3 text-right font-bold">Official TOTAL</th>
                          <th className="px-4 py-3 text-right font-bold">After-freeze purchases</th>
                          {hasPieDayColumn && <th className="px-4 py-3 text-right font-bold">Pie Day</th>}
                          <th className="px-4 py-3 text-right font-bold">New app balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 bg-white">
                        {importPreview.matched_rows.map((row) => (
                          <tr key={row.employee_id}>
                            <td className="px-4 py-3 font-medium text-slate-900">{row.employee_name}</td>
                            <td className="px-4 py-3 text-right"><Currency value={row.official_total} /></td>
                            <td className="px-4 py-3 text-right"><Currency value={row.post_export_amount} /></td>
                            {hasPieDayColumn && <td className="px-4 py-3 text-right"><Currency value={row.pie_day_total ?? row.pie_day_amount ?? row.pie_day} /></td>}
                            <td className="px-4 py-3 text-right font-bold text-emerald-700"><Currency value={row.resulting_balance} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {importPreview.can_import && (
                  <button
                    type="button"
                    onClick={reconcileCycle}
                    disabled={reconciling}
                    className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                  >
                    {reconciling ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCircle2 className="h-5 w-5" />}
                    {reconciling ? 'Applying totals…' : 'Apply final totals'}
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-xl font-bold text-slate-900">Billing cycle history</h2>
          <p className="mt-1 text-sm text-slate-600">Each frozen transfer and imported Master workbook is kept as a permanent snapshot.</p>
          {cycles.length === 0 ? (
            <p className="py-8 text-center text-slate-500">No billing cycles have been frozen yet.</p>
          ) : (
            <div className="mt-4 space-y-3">
              {cycles.map((cycle) => (
                <div key={cycle.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div>
                      <div className="font-bold text-slate-900">{cycle.cycle_name}</div>
                      <div className="mt-1 text-sm text-slate-600">{cycleDate(cycle.start_date)} – {cycleDate(cycle.end_date)} · {cycle.total_orders} orders · <Currency value={cycle.total_amount} /></div>
                      <div className={`mt-2 inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${cycle.status === 'reconciled' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'}`}>
                        {cycle.status === 'reconciled' ? `Reconciled ${cycleDate(cycle.reconciled_at)}` : 'Awaiting final totals'}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => downloadCycleFile(cycle)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Transfer copy</button>
                      {cycle.final_bills_filename && <button onClick={() => downloadCycleFile(cycle, 'final-bills')} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Final bills copy</button>}
                    </div>
                  </div>
                  <p className="mt-3 text-xs leading-5 text-slate-500">
                    <strong className="text-slate-600">Transfer copy:</strong> the frozen tick sheet sent to Master.{' '}
                    {cycle.final_bills_filename && <><strong className="text-slate-600">Final bills copy:</strong> the completed Master workbook imported back into JoeRoom.</>}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default BillingExport;
