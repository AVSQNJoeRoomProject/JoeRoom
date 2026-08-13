import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Download, Mail, Search, TrendingDown, TrendingUp, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { SearchableSelect } from '../components/ui/SearchableSelect';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { StatePanel } from '../components/ui/StatePanel';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { getPieDayHistory } from '../features/pieDay/pieDayApi';
import { buildPieDayReport } from '../features/pieDay/pieDayReportData';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;
const isoDate = (date) => date.toISOString().slice(0, 10);
const paramsFor = (filters) => Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== '' && value !== undefined));
const money = (value) => Number(value || 0).toFixed(2);

const Amount = ({ value, className = '' }) => {
  const amount = Number(value || 0);
  const credit = amount < 0;
  return (
    <span className={`tabular-nums ${className} ${credit ? 'text-credit' : ''}`} aria-label={credit ? `Credit -$${Math.abs(amount).toFixed(2)}` : `$${amount.toFixed(2)}`}>
      {credit ? `-$${Math.abs(amount).toFixed(2)}` : `$${amount.toFixed(2)}`}
    </span>
  );
};

const SalesReports = () => {
  const navigate = useNavigate();
  const [analysis, setAnalysis] = useState(null);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [reportError, setReportError] = useState(false);
  const [sending, setSending] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [cycleLoading, setCycleLoading] = useState(false);
  const [filters, setFilters] = useState({ start_date: '', end_date: '', employee_query: '', item_query: '', category: '', discounted: '' });
  const [reportTab, setReportTab] = useState('sales');
  const [pieDayHistory, setPieDayHistory] = useState([]);
  const [pieDayLoaded, setPieDayLoaded] = useState(false);
  const [pieDayLoading, setPieDayLoading] = useState(false);
  const [pieDayError, setPieDayError] = useState(false);
  const [pieDayFilters, setPieDayFilters] = useState({ start_date: '', end_date: '' });
  const sendingRef = useRef(false);
  const downloadingRef = useRef(false);
  const cycleLoadingRef = useRef(false);

  const load = async (activeFilters) => {
    setLoading(true);
    setReportError(false);
    try {
      const reportFilters = { start_date: activeFilters.start_date, end_date: activeFilters.end_date };
      const [analysisResponse, logResponse] = await Promise.all([
        axios.get(`${API}/reports/sales/analysis`, { params: paramsFor(reportFilters) }),
        axios.get(`${API}/reports/sales/logs`, { params: paramsFor(activeFilters) }),
      ]);
      setAnalysis(analysisResponse.data);
      setLogs(logResponse.data);
    } catch (error) {
      setReportError(true);
      toast.error('Could not load the sales analysis');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load({ start_date: '', end_date: '', employee_query: '', item_query: '', category: '', discounted: '' });
  }, []);

  const loadPieDayReport = useCallback(async () => {
    if (pieDayLoading) return;
    setPieDayLoading(true);
    setPieDayError(false);
    try {
      const history = await getPieDayHistory();
      setPieDayHistory(history);
      setPieDayLoaded(true);
    } catch (error) {
      setPieDayError(true);
      toast.error('Could not load Pie Day history');
    } finally {
      setPieDayLoading(false);
    }
  }, [pieDayLoading]);

  useEffect(() => {
    if (reportTab === 'pie-day' && !pieDayLoaded && !pieDayLoading && !pieDayError) loadPieDayReport();
  }, [reportTab, pieDayLoaded, pieDayLoading, pieDayError, loadPieDayReport]);

  const categories = useMemo(() => [...new Set((analysis?.items || []).map((item) => item.category))].sort(), [analysis]);
  const categoryOptions = useMemo(() => [
    { value: '', label: 'All categories' },
    ...categories.map((category) => ({ value: category, label: category })),
  ], [categories]);
  const pieDayReport = useMemo(() => buildPieDayReport(pieDayHistory, pieDayFilters), [pieDayHistory, pieDayFilters]);

  const setPreset = (name) => {
    const now = new Date();
    if (name === 'all') return setFilters((current) => ({ ...current, start_date: '', end_date: '' }));
    const start = new Date(now);
    if (name === 'week') start.setDate(now.getDate() - 6);
    if (name === 'month') start.setDate(1);
    setFilters((current) => ({ ...current, start_date: isoDate(start), end_date: isoDate(now) }));
  };

  const setCurrentBillingCycle = async () => {
    if (cycleLoading || cycleLoadingRef.current) return;
    cycleLoadingRef.current = true;
    setCycleLoading(true);
    try {
      const response = await axios.get(`${API}/billing/cycles/current`);
      setFilters((current) => ({ ...current, start_date: response.data.start_date || '', end_date: response.data.end_date || '' }));
    } catch (error) {
      toast.error('Could not load the current billing period');
    } finally {
      cycleLoadingRef.current = false;
      setCycleLoading(false);
    }
  };

  const downloadPdf = async () => {
    if (downloading || downloadingRef.current) return;
    downloadingRef.current = true;
    setDownloading(true);
    try {
      const response = await axios.get(`${API}/reports/sales/analysis.pdf`, {
        params: paramsFor({ start_date: filters.start_date, end_date: filters.end_date }),
        responseType: 'blob',
      });
      const url = URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'JoeRoom Sales Analysis.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      toast.error('Could not download the sales report PDF');
    } finally {
      downloadingRef.current = false;
      setDownloading(false);
    }
  };

  const emailPdf = async () => {
    if (sending || sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    try {
      await axios.post(`${API}/reports/sales/analysis/email`, null, { params: paramsFor({ start_date: filters.start_date, end_date: filters.end_date }) });
      toast.success('The summary report was emailed to the configured committee recipients');
    } catch (error) {
      toast.error(error.response?.data?.detail || 'Could not email the sales report');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const reportModeOptions = [
    { value: 'sales', label: <span data-testid="sales-reports-sales-tab">Joe Room sales</span> },
    { value: 'pie-day', label: <span data-testid="sales-reports-pie-day-tab">Pie Day history</span> },
  ];

  return (
    <div className="h-dvh overflow-y-auto overscroll-contain bg-canvas p-3 sm:p-5">
      <main className="mx-auto max-w-7xl space-y-5 pb-8">
        <header className="flex flex-col gap-4 xl:flex-row xl:items-start xl:justify-between">
          <div className="space-y-2">
            <Button variant="ghost" size="sm" className="-ml-3 w-fit justify-start px-3 text-muted-foreground" onClick={() => navigate('/committee-dashboard')}>
              <ArrowLeft aria-hidden="true" />
              Back to dashboard
            </Button>
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-app-h1 font-semibold tracking-tight text-ink">Sales reports</h1>
                <StatusBadge variant={reportTab === 'pie-day' ? 'warning' : 'primary'}>{reportTab === 'pie-day' ? 'Pie Day history' : 'Joe Room sales'}</StatusBadge>
              </div>
              <p className="mt-2 max-w-3xl text-app-sm leading-6 text-muted-foreground">Review committee-only purchase detail, item performance, and the finalized bakery history used in billing.</p>
            </div>
          </div>
          {reportTab === 'sales' && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" loading={downloading} loadingLabel="Downloading..." onClick={downloadPdf}>
                <Download aria-hidden="true" />
                Download PDF
              </Button>
              <Button variant="primary" loading={sending} loadingLabel="Sending..." onClick={emailPdf}>
                <Mail aria-hidden="true" />
                Email report
              </Button>
            </div>
          )}
        </header>

        <SegmentedControl
          name="sales-report-type"
          ariaLabel="Sales report type"
          value={reportTab}
          onValueChange={setReportTab}
          options={reportModeOptions}
          className="max-w-xl"
        />

        {reportTab === 'sales' && (
          <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5" aria-label="Sales report filters">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="text-app-h2 font-semibold text-ink">Filter the sales view</h2>
                <p className="mt-1 text-app-sm leading-6 text-muted-foreground">Presets update the date fields. Apply filters to reload the analysis and purchase log with the selected values.</p>
              </div>
              <StatusBadge variant="neutral">Committee only</StatusBadge>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setPreset('all')}>All time</Button>
              <Button size="sm" variant="secondary" onClick={() => setPreset('week')}>This week</Button>
              <Button size="sm" variant="secondary" onClick={() => setPreset('month')}>This month</Button>
              <Button size="sm" variant="secondary" loading={cycleLoading} loadingLabel="Loading cycle..." onClick={setCurrentBillingCycle}>Current billing cycle</Button>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
              <label className="block text-app-sm font-semibold text-ink">
                <span className="mb-2 block">From</span>
                <Input type="date" value={filters.start_date} onChange={(event) => setFilters({ ...filters, start_date: event.target.value })} />
              </label>
              <label className="block text-app-sm font-semibold text-ink">
                <span className="mb-2 block">To</span>
                <Input type="date" value={filters.end_date} onChange={(event) => setFilters({ ...filters, end_date: event.target.value })} />
              </label>
              <label className="block text-app-sm font-semibold text-ink">
                <span className="mb-2 block">Employee or card</span>
                <div className="relative">
                  <Input type="search" value={filters.employee_query} onChange={(event) => setFilters({ ...filters, employee_query: event.target.value })} placeholder="Search employee or card" className="pr-14" />
                  {filters.employee_query && <Button type="button" variant="ghost" size="icon" aria-label="Clear employee report search" onClick={() => setFilters({ ...filters, employee_query: '' })} className="absolute right-1 top-1/2 min-h-12 min-w-12 -translate-y-1/2 text-muted-foreground"><X aria-hidden="true" /></Button>}
                </div>
              </label>
              <label className="block text-app-sm font-semibold text-ink">
                <span className="mb-2 block">Menu item</span>
                <div className="relative">
                  <Input type="search" value={filters.item_query} onChange={(event) => setFilters({ ...filters, item_query: event.target.value })} placeholder="Search menu item" className="pr-14" />
                  {filters.item_query && <Button type="button" variant="ghost" size="icon" aria-label="Clear item report search" onClick={() => setFilters({ ...filters, item_query: '' })} className="absolute right-1 top-1/2 min-h-12 min-w-12 -translate-y-1/2 text-muted-foreground"><X aria-hidden="true" /></Button>}
                </div>
              </label>
              <div className="grid gap-3 sm:grid-cols-2 xl:col-span-1 xl:grid-cols-1">
                <SearchableSelect label="Category" options={categoryOptions} value={filters.category} onValueChange={(value) => setFilters({ ...filters, category: value })} placeholder="All categories" searchPlaceholder="Search categories" emptyMessage="No matching categories." />
                <div>
                  <span className="mb-2 block text-app-sm font-semibold text-ink">Price</span>
                  <Select value={filters.discounted || '__all__'} onValueChange={(value) => setFilters({ ...filters, discounted: value === '__all__' ? '' : value })}>
                    <SelectTrigger aria-label="Price filter"><SelectValue placeholder="All prices" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__all__">All prices</SelectItem>
                      <SelectItem value="true">Discounted</SelectItem>
                      <SelectItem value="false">Normal price</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
            <div className="mt-4 flex justify-end">
              <Button variant="primary" loading={loading} loadingLabel="Applying..." onClick={() => load(filters)}>
                <Search aria-hidden="true" />
                Apply filters
              </Button>
            </div>
          </section>
        )}

        {reportTab === 'pie-day' ? (
          <PieDaySalesPanel loading={pieDayLoading} error={pieDayError} report={pieDayReport} filters={pieDayFilters} setFilters={setPieDayFilters} retry={loadPieDayReport} />
        ) : loading ? (
          <StatePanel variant="loading" title="Loading sales analysis" description="Preparing totals, item review, and purchase logs." />
        ) : reportError ? (
          <StatePanel variant="error" title="Sales analysis could not be loaded" description="The local reporting service did not return the selected totals and logs." action={<Button variant="primary" onClick={() => load(filters)}>Try again</Button>} />
        ) : !analysis ? (
          <StatePanel variant="empty" title="No sales analysis" description="Apply a date range or filter to load the committee report." />
        ) : (
          <>
            <section className="grid gap-3 sm:grid-cols-3" aria-label="Sales totals">
              <Metric label="Sales revenue" value={<Amount value={analysis.overview.sales_revenue} className="text-success" />} />
              <Metric label="Orders" value={analysis.overview.order_count} tone="primary" />
              <Metric label="Items needing review" value={analysis.slow_sale_items.length} tone="warning" />
            </section>

            <section className="grid gap-5 xl:grid-cols-2">
              <Panel title="Popular and zero-sale items" icon={<TrendingUp aria-hidden="true" />}>
                <ItemRows rows={analysis.items.slice(0, 10)} />
                <p className="mt-4 text-app-sm font-semibold text-warning">{analysis.zero_sale_items.length} active or archived item{analysis.zero_sale_items.length === 1 ? '' : 's'} had no sales in this period.</p>
              </Panel>
              <Panel title="28-day slow/no-sale review" icon={<TrendingDown aria-hidden="true" />}>
                <ItemRows rows={analysis.slow_sale_items.slice(0, 10)} slow />
                <p className="mt-4 text-app-sm text-muted-foreground">These are flags for committee review. Discounts remain a committee decision.</p>
              </Panel>
            </section>

            <section className="overflow-hidden rounded-panel border border-border bg-surface shadow-panel" aria-label="Purchase logs">
              <div className="flex flex-col gap-2 border-b border-border bg-muted/40 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                <div>
                  <h2 className="text-app-h2 font-semibold text-ink">Purchase logs</h2>
                  <p className="mt-1 text-app-sm leading-6 text-muted-foreground">Committee-only details. They are never included in the PDF or email report.</p>
                </div>
                <StatusBadge variant="neutral">{logs.length} row{logs.length === 1 ? '' : 's'}</StatusBadge>
              </div>
              {logs.length === 0 ? (
                <StatePanel variant="empty" title="No purchases match these filters" description="Try a wider date range or clear one of the search filters." className="rounded-none border-0 shadow-none" />
              ) : (
                <Table className="min-w-[760px]">
                  <TableHeader className="bg-muted/40">
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Employee</TableHead>
                      <TableHead>Item</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead className="text-right">Qty</TableHead>
                      <TableHead className="text-right">Revenue</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logs.map((row) => (
                      <TableRow key={`${row.order_id}-${row.item_name}`}>
                        <TableCell className="text-app-sm text-muted-foreground">{new Date(row.order_date).toLocaleString('en-NZ')}</TableCell>
                        <TableCell className="font-semibold text-ink">{row.employee_name}</TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-2">
                            <span>{row.item_name}</span>
                            {row.discounted && <StatusBadge variant="warning">Discount</StatusBadge>}
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{row.category}</TableCell>
                        <TableCell className="text-right tabular-nums">{row.quantity}</TableCell>
                        <TableCell className="text-right font-semibold"><Amount value={row.revenue} className="text-success" /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
};

const Metric = ({ label, value, tone = 'success' }) => {
  const toneClass = tone === 'warning' ? 'text-warning' : tone === 'primary' ? 'text-primary' : 'text-success';
  return (
    <div className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5">
      <p className="text-app-sm font-semibold text-muted-foreground">{label}</p>
      <p className={`mt-2 text-3xl font-semibold tracking-tight ${toneClass}`}>{value}</p>
    </div>
  );
};

const Panel = ({ title, icon, children }) => (
  <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5">
    <div className="mb-4 flex items-center gap-2 text-primary">
      {icon}
      <h2 className="text-app-h2 font-semibold text-ink">{title}</h2>
    </div>
    {children}
  </section>
);

const ItemRows = ({ rows, slow = false }) => (
  <div className="space-y-2">
    {rows.length ? rows.map((row) => (
      <div key={row.item_id} className="flex items-center justify-between gap-3 rounded-control border border-border bg-canvas p-3">
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{row.item_name}</p>
          <p className="mt-1 text-app-sm text-muted-foreground">{slow ? (row.never_sold ? 'Never sold' : `Last sold ${row.last_sold_at?.slice(0, 10) || 'date unavailable'}`) : `${row.total_quantity} sold`}</p>
        </div>
        <p className="shrink-0 font-semibold"><Amount value={row.total_revenue} className="text-success" /></p>
      </div>
    )) : <StatePanel variant="empty" title="Nothing to show" description="No item rows match this view." className="min-h-32 shadow-none" />}
  </div>
);

const CollapsiblePieDayEvent = ({ event, index }) => {
  const eventKey = event.id || event.event_date || index;
  return (
    <details data-testid={`pie-day-sales-event-${eventKey}`} className="overflow-hidden rounded-panel border border-border bg-surface shadow-panel">
      <summary className="cursor-pointer list-none p-4 motion-color hover:bg-muted/40 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-app-h2 font-semibold text-ink">{event.event_date || 'Undated Pie Day'} <span className="font-normal text-muted-foreground">/ {event.bakery_name || 'Bakery'}</span></h2>
            <p className="mt-1 text-app-sm text-muted-foreground">{event.orders.length} order{event.orders.length === 1 ? '' : 's'}, gross ${money(event.gross_sales)}, refunds and credits ${money(event.refunds)}</p>
          </div>
          <div className="flex items-center gap-3 sm:text-right">
            <strong className="text-app-lg font-semibold"><Amount value={event.net_sales} className="text-success" /> net</strong>
            <span className="text-app-sm font-semibold text-primary">View details</span>
          </div>
        </div>
      </summary>
      <div className="border-t border-border p-4 sm:p-5">
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-control border border-border bg-canvas p-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-app-h3 font-semibold text-ink">Bakery items supplied</h3>
              <StatusBadge variant="warning">External bakery</StatusBadge>
            </div>
            <div className="mt-3 space-y-2">
              {event.items.length ? event.items.map((item) => <div key={item.item_id || item.item_name} className="flex justify-between gap-3 text-app-sm"><span>{item.quantity} x {item.item_name}</span><strong><Amount value={item.value} /></strong></div>) : <p className="text-app-sm text-muted-foreground">No item details recorded.</p>}
            </div>
          </div>
          <div className="rounded-control border border-border bg-canvas p-4">
            <h3 className="text-app-h3 font-semibold text-ink">Employee orders</h3>
            <div className="mt-3 space-y-2">
              {event.orders.length ? event.orders.map((order, orderIndex) => <details key={order.id || orderIndex} className="rounded-control border border-border bg-surface p-3">
                <summary className="cursor-pointer list-none">
                  <div className="flex justify-between gap-3"><span className="font-semibold text-ink">{order.employee_name}</span><strong><Amount value={order.current_total} /></strong></div>
                </summary>
                <div className="mt-3 border-t border-border pt-3 text-app-sm text-muted-foreground">
                  {order.current_lines.length ? order.current_lines.map((line, lineIndex) => <div key={line.menu_item_id || line.item_name || lineIndex} className="flex justify-between gap-3"><span>{line.quantity} x {line.item_name}</span><span><Amount value={line.value} /></span></div>) : <p>No item details recorded.</p>}
                  {order.adjustments?.length > 0 && <p className="mt-2 font-semibold text-warning">This order includes an append-only correction.</p>}
                </div>
              </details>) : <p className="text-app-sm text-muted-foreground">No individual orders recorded.</p>}
            </div>
          </div>
        </div>
      </div>
    </details>
  );
};

const PieDaySalesPanel = ({ loading, error, report, filters, setFilters, retry }) => {
  const events = report?.events || [];
  if (loading && !events.length) return <StatePanel data-testid="pie-day-sales-report" variant="loading" title="Loading Pie Day history" description="Reading finalized bakery snapshots." />;
  if (error && !events.length) return <StatePanel data-testid="pie-day-sales-report" variant="error" title="Pie Day history could not be loaded" description="The finalized bakery snapshots were unavailable." action={<Button variant="primary" onClick={retry}>Try again</Button>} />;

  return (
    <section data-testid="pie-day-sales-report" className="space-y-5">
      <div className="rounded-panel border border-warning/25 bg-warning/10 p-4 shadow-panel sm:p-5">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2"><StatusBadge variant="warning">Finalized bakery history</StatusBadge>{error && <StatusBadge variant="danger">Refresh failed</StatusBadge>}</div>
            <p className="mt-2 max-w-3xl text-app-sm leading-6 text-ink">Pie Day is recorded separately from ordinary Joe Room sales. Date filters include both dates, and the values do not change regular inventory.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(8rem,1fr)_minmax(8rem,1fr)_auto_auto]">
            <label className="block text-app-sm font-semibold text-ink"><span className="mb-2 block">From</span><Input type="date" value={filters.start_date} onChange={(event) => setFilters((current) => ({ ...current, start_date: event.target.value }))} /></label>
            <label className="block text-app-sm font-semibold text-ink"><span className="mb-2 block">To</span><Input type="date" value={filters.end_date} onChange={(event) => setFilters((current) => ({ ...current, end_date: event.target.value }))} /></label>
            <Button type="button" variant="outline" onClick={() => setFilters({ start_date: '', end_date: '' })}>All dates</Button>
            <Button type="button" variant="outline" loading={loading} loadingLabel="Refreshing..." onClick={retry}>Refresh</Button>
          </div>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Gross bakery sales" value={<Amount value={report.totals.gross_sales} className="text-warning" />} tone="warning" />
        <Metric label="Refunds and credits" value={<Amount value={report.totals.refunds} className="text-credit" />} tone="credit" />
        <Metric label="Net Pie Day sales" value={<Amount value={report.totals.net_sales} className="text-success" />} />
        <Metric label="Orders" value={report.totals.order_count} tone="primary" />
      </div>

      {events.length ? events.map((event, index) => <CollapsiblePieDayEvent key={event.id || event.event_date || index} event={event} index={index} />) : <StatePanel variant="empty" title="No finalized Pie Day events" description="No bakery snapshots match these dates." />}
    </section>
  );
};

export default SalesReports;
