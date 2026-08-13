import React, { useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Download, Package, Printer, Utensils } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '../components/ui/button';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { StatePanel } from '../components/ui/StatePanel';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table';
import { getPieDayHistory } from '../features/pieDay/pieDayApi';
import { buildPieDayReport } from '../features/pieDay/pieDayReportData';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const money = (value) => Number(value || 0).toFixed(2);

const InventoryReports = () => {
  const [reportType, setReportType] = useState('current');
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [pieDayLoaded, setPieDayLoaded] = useState(false);
  const [pieDayError, setPieDayError] = useState(false);
  const [pieDayHistory, setPieDayHistory] = useState([]);
  const exportingRef = useRef(false);
  const printingRef = useRef(false);
  const navigate = useNavigate();

  const loadReport = async (type) => {
    setLoading(true);
    setError(false);
    try {
      if (type === 'current') {
        const response = await axios.get(`${API}/menu-items`);
        setData(response.data);
      } else if (type === 'low-stock') {
        const response = await axios.get(`${API}/inventory/low-stock`);
        setData(response.data);
      } else if (type === 'history') {
        const response = await axios.get(`${API}/inventory/history`);
        setData(response.data);
      } else if (type === 'pie-day') {
        setPieDayError(false);
        const history = await getPieDayHistory();
        setPieDayHistory(history);
        setData([]);
        setPieDayLoaded(true);
      }
    } catch (loadError) {
      console.error('Failed to load report:', loadError);
      if (type === 'pie-day') setPieDayError(true);
      else setError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (reportType === 'pie-day' && pieDayLoaded) return;
    loadReport(reportType);
  }, [reportType, pieDayLoaded]);

  const pieDayReport = useMemo(() => reportType === 'pie-day' ? buildPieDayReport(pieDayHistory) : null, [reportType, pieDayHistory]);

  const exportLowStock = async () => {
    if (exporting || exportingRef.current) return;
    exportingRef.current = true;
    setExporting(true);
    try {
      const response = await axios.get(`${API}/inventory/shopping-list/export`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', 'Low Stock Report.xlsx');
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Report downloaded');
    } catch (exportError) {
      toast.error('Export failed');
    } finally {
      exportingRef.current = false;
      setExporting(false);
    }
  };

  const printLowStock = () => {
    if (printing || printingRef.current) return;
    printingRef.current = true;
    setPrinting(true);
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      printingRef.current = false;
      setPrinting(false);
      toast.error('Print window could not be opened');
      return;
    }
    const now = new Date().toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' });
    printWindow.document.write(`
      <html>
        <head>
          <title>Joe Room Low Stock Report</title>
          <style>
            body { font-family: 'DM Sans', Arial, sans-serif; padding: 40px; max-width: 800px; margin: 0 auto; color: #0F172A; }
            h1 { font-size: 28px; margin-bottom: 8px; border-bottom: 3px solid #F59E0B; padding-bottom: 12px; }
            p { color: #64748B; margin-bottom: 24px; }
            table { width: 100%; border-collapse: collapse; margin-top: 20px; }
            th { background: #FEF3C7; padding: 12px; text-align: left; border-bottom: 2px solid #F59E0B; }
            td { padding: 12px; border-bottom: 1px solid #E2E8F0; }
            .checkbox { display: inline-block; width: 20px; height: 20px; border: 2px solid #94A3B8; }
            .buy { font-weight: bold; color: #059669; }
          </style>
        </head>
        <body>
          <h1>Low Stock Report</h1>
          <p>Generated on ${now} • ${data.length} items need restocking</p>
          <table>
            <thead>
              <tr>
                <th style="width:40px;"></th>
                <th>Item Name</th>
                <th>Category</th>
                <th style="text-align:center;">Ready to sell</th>
                <th style="text-align:center;">Low-stock trigger</th>
                <th style="text-align:center;">Restock target</th>
                <th style="text-align:center;">Buy Qty</th>
              </tr>
            </thead>
            <tbody>
              ${data.map(item => `
                <tr>
                  <td><span class="checkbox"></span></td>
                  <td>${item.name}</td>
                  <td>${item.category}</td>
                  <td style="text-align:center;">${item.current_stock}</td>
                  <td style="text-align:center;">${item.reorder_trigger_level ?? item.reorder_level}</td>
                  <td style="text-align:center;">${item.reorder_level}</td>
                  <td style="text-align:center;" class="buy">${item.reorder_level - item.current_stock}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </body>
      </html>
    `);
    printWindow.document.close();
    setTimeout(() => {
      printWindow.print();
      printingRef.current = false;
      setPrinting(false);
    }, 500);
  };

  const reportModeOptions = [
    { value: 'current', label: <span><Package aria-hidden="true" className="mr-2 inline-block h-4 w-4 align-text-bottom" />Current inventory</span> },
    { value: 'low-stock', label: <span><AlertTriangle aria-hidden="true" className="mr-2 inline-block h-4 w-4 align-text-bottom" />Low stock</span> },
    { value: 'history', label: 'History' },
    { value: 'pie-day', label: <span data-testid="pie-day-items-tab"><Utensils aria-hidden="true" className="mr-2 inline-block h-4 w-4 align-text-bottom" />Pie Day items</span> },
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
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-app-h1 font-semibold tracking-tight text-ink">Inventory reports</h1>
              <StatusBadge variant={reportType === 'low-stock' ? 'warning' : reportType === 'pie-day' ? 'warning' : 'primary'}>
                {reportType === 'current' ? 'Current inventory' : reportType === 'low-stock' ? 'Low stock' : reportType === 'history' ? 'Stock history' : 'Pie Day items'}
              </StatusBadge>
            </div>
            <p className="mt-2 max-w-3xl text-app-sm leading-6 text-muted-foreground">Check ready-to-sell stock, restocking thresholds, movement history, and the separate finalized bakery supply record.</p>
          </div>

          {reportType === 'low-stock' && data.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" loading={printing} loadingLabel="Preparing..." data-testid="print-low-stock-btn" onClick={printLowStock}>
                <Printer aria-hidden="true" />
                Print
              </Button>
              <Button variant="primary" loading={exporting} loadingLabel="Exporting..." data-testid="export-low-stock-btn" onClick={exportLowStock}>
                <Download aria-hidden="true" />
                Export Excel
              </Button>
            </div>
          )}
        </header>

        <SegmentedControl
          name="inventory-report-type"
          ariaLabel="Inventory report type"
          value={reportType}
          onValueChange={setReportType}
          options={reportModeOptions}
        />

        {reportType === 'pie-day' ? (
          <PieDayInventoryContent loading={loading} error={pieDayError} report={pieDayReport} retry={() => loadReport('pie-day')} />
        ) : loading ? (
          <StatePanel variant="loading" title="Loading inventory report" description="Preparing the selected stock view." />
        ) : error ? (
          <StatePanel variant="error" title="Inventory report could not be loaded" description="The local inventory service did not return the selected report." action={<Button variant="primary" onClick={() => loadReport(reportType)}>Try again</Button>} />
        ) : data.length === 0 ? (
          <StatePanel variant="empty" title="No data available" description="There are no rows to show for this inventory view yet." />
        ) : (
          <InventoryTable reportType={reportType} data={data} />
        )}
      </main>
    </div>
  );
};

const InventoryTable = ({ reportType, data }) => {
  const stockView = reportType === 'current' || reportType === 'low-stock';
  return (
    <section className="overflow-hidden rounded-panel border border-border bg-surface shadow-panel" aria-label={stockView ? 'Inventory quantities' : 'Inventory history'}>
      <div className="border-b border-border bg-muted/40 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-app-h2 font-semibold text-ink">{stockView ? (reportType === 'low-stock' ? 'Items needing restock' : 'Current quantities') : 'Stock movement history'}</h2>
            <p className="mt-1 text-app-sm text-muted-foreground">{stockView ? 'Ready-to-sell stock is separate from storage stock.' : 'Every row records a stock movement and its reason.'}</p>
          </div>
          <StatusBadge variant={reportType === 'low-stock' ? 'warning' : 'neutral'}>{data.length} row{data.length === 1 ? '' : 's'}</StatusBadge>
        </div>
      </div>

      <div className="space-y-3 p-3 md:hidden">
        {stockView ? data.map((item) => {
          const trigger = item.reorder_trigger_level ?? item.reorder_level;
          const isLow = item.current_stock <= trigger;
          return (
            <article key={item.id} className="rounded-control border border-border bg-canvas p-4">
              <div className="flex items-start justify-between gap-3">
                <div><h3 className="font-semibold text-ink">{item.name}</h3><p className="mt-1 text-app-sm text-muted-foreground">{item.category}</p></div>
                <StatusBadge variant={isLow ? 'overdue' : 'success'}>{isLow ? 'Low stock' : 'Ready'}</StatusBadge>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 text-center text-app-sm font-semibold">
                <div className={`rounded-control p-3 ${isLow ? 'bg-overdue/5 text-overdue' : 'bg-success/5 text-success'}`}><div className="text-app-xs font-medium">Ready to sell</div>{item.current_stock}</div>
                <div className="rounded-control bg-credit/5 p-3 text-credit"><div className="text-app-xs font-medium">Storage</div>{item.storage_stock || 0}</div>
              </div>
              <p className="mt-3 text-app-sm leading-6 text-muted-foreground">Flag at {trigger}; restock ready-to-sell stock to {item.reorder_level}.</p>
            </article>
          );
        }) : data.map((record) => (
          <article key={record.id} className="rounded-control border border-border bg-canvas p-4">
            <div className="flex items-start justify-between gap-3"><h3 className="font-semibold text-ink">{record.menu_item_name}</h3><StatusBadge variant={record.quantity_change > 0 ? 'success' : 'overdue'}>{record.action}</StatusBadge></div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-app-sm"><span className="text-muted-foreground">{record.stock_location === 'storage' ? 'Storage' : 'Ready to sell'}</span><span className={`font-semibold ${record.quantity_change > 0 ? 'text-success' : 'text-overdue'}`}>{record.quantity_change > 0 ? '+' : ''}{record.quantity_change}</span></div>
            {record.reason && <p className="mt-2 text-app-sm text-muted-foreground">{record.reason}</p>}
          </article>
        ))}
      </div>

      <Table className="hidden min-w-[820px] md:table">
        <TableHeader className="bg-muted/40">
          <TableRow>
            {stockView ? (
              <>
                <TableHead>Item name</TableHead>
                <TableHead>Category</TableHead>
                <TableHead className="text-right">Ready to sell</TableHead>
                <TableHead className="text-right">Storage</TableHead>
                <TableHead className="text-right">Low-stock trigger</TableHead>
                <TableHead className="text-right">Restock target</TableHead>
              </>
            ) : (
              <>
                <TableHead>Item</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Location</TableHead>
                <TableHead className="text-right">Change</TableHead>
                <TableHead>Reason</TableHead>
              </>
            )}
          </TableRow>
        </TableHeader>
        <TableBody>
          {stockView ? data.map((item) => {
            const trigger = item.reorder_trigger_level ?? item.reorder_level;
            const isLow = item.current_stock <= trigger;
            return (
              <TableRow key={item.id}>
                <TableCell className="font-semibold text-ink">{item.name}</TableCell>
                <TableCell className="text-muted-foreground">{item.category}</TableCell>
                <TableCell className={`text-right font-semibold tabular-nums ${isLow ? 'text-overdue' : 'text-ink'}`}>{item.current_stock}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums text-credit">{item.storage_stock || 0}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums text-warning">{trigger}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{item.reorder_level}</TableCell>
              </TableRow>
            );
          }) : data.map((record) => (
            <TableRow key={record.id}>
              <TableCell className="font-semibold text-ink">{record.menu_item_name}</TableCell>
              <TableCell><StatusBadge variant={record.action === 'sale' ? 'overdue' : record.action === 'restock' ? 'success' : 'primary'}>{record.action}</StatusBadge></TableCell>
              <TableCell><StatusBadge variant={record.stock_location === 'storage' ? 'primary' : 'success'}>{record.stock_location === 'storage' ? 'Storage' : 'Ready to sell'}</StatusBadge></TableCell>
              <TableCell className={`text-right font-semibold tabular-nums ${record.quantity_change > 0 ? 'text-success' : 'text-overdue'}`}>{record.quantity_change > 0 ? '+' : ''}{record.quantity_change}</TableCell>
              <TableCell className="text-muted-foreground">{record.reason}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
};

const PieDayInventoryContent = ({ loading, error, report, retry }) => {
  const items = report?.items || [];
  const events = report?.events || [];
  if (loading && !events.length) return <StatePanel data-testid="pie-day-inventory-report" variant="loading" title="Loading Pie Day items" description="Reading finalized bakery quantities." />;
  if (error && !events.length) return <StatePanel data-testid="pie-day-inventory-report" variant="error" title="Pie Day history could not be loaded" description="The finalized bakery supply record was unavailable." action={<Button variant="primary" onClick={retry}>Try again</Button>} />;

  return (
    <section data-testid="pie-day-inventory-report" className="space-y-5">
      <div className="rounded-panel border border-warning/25 bg-warning/10 p-4 shadow-panel sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2"><StatusBadge variant="warning">Finalized bakery history</StatusBadge>{error && <StatusBadge variant="danger">Refresh failed</StatusBadge>}</div>
            <p className="mt-2 max-w-3xl text-app-sm leading-6 text-ink"><strong>External bakery quantities</strong> are not JoeRoom stock. These values are supplied by the bakery and do not affect low-stock or restocking reports.</p>
          </div>
          <Button type="button" variant="outline" loading={loading} loadingLabel="Refreshing..." onClick={retry}>Refresh Pie Day history</Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <ReportMetric label="Events" value={events.length} />
        <ReportMetric label="Bakery items" value={items.length} />
        <ReportMetric label="Net bakery value" value={`$${money(report?.totals?.net_sales)}`} tone="success" />
      </div>

      {items.length ? (
        <section className="overflow-hidden rounded-panel border border-border bg-surface shadow-panel" aria-label="Pie Day inventory quantities">
          <div className="border-b border-border bg-muted/40 p-4 sm:p-5"><h2 className="text-app-h2 font-semibold text-ink">Supplied bakery items</h2><p className="mt-1 text-app-sm text-muted-foreground">Aggregated from finalized Pie Day history.</p></div>
          <Table className="min-w-[680px]">
            <TableHeader className="bg-muted/40">
              <TableRow><TableHead>Bakery item</TableHead><TableHead className="text-right">Quantity supplied</TableHead><TableHead className="text-right">Value</TableHead><TableHead>Latest event</TableHead></TableRow>
            </TableHeader>
            <TableBody>{items.map((item) => <TableRow key={item.item_id || item.item_name}><TableCell className="font-semibold text-ink">{item.item_name}</TableCell><TableCell className="text-right font-semibold tabular-nums text-warning">{item.quantity}</TableCell><TableCell className="text-right font-semibold tabular-nums text-success">${money(item.value)}</TableCell><TableCell className="text-muted-foreground">{item.last_event_date || 'Not recorded'}</TableCell></TableRow>)}</TableBody>
          </Table>
        </section>
      ) : (
        <StatePanel variant="empty" title="No finalized Pie Day items yet" description="Bakery quantities will appear after a Pie Day event is finalized." />
      )}
    </section>
  );
};

const ReportMetric = ({ label, value, tone = 'warning' }) => (
  <div className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5">
    <p className="text-app-sm font-semibold text-muted-foreground">{label}</p>
    <p className={`mt-2 text-3xl font-semibold tracking-tight ${tone === 'success' ? 'text-success' : 'text-warning'}`}>{value}</p>
  </div>
);

export default InventoryReports;
