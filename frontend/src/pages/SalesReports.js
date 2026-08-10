import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Download, Mail, Search, TrendingDown, TrendingUp, X } from "lucide-react";
import { toast } from "sonner";
import { getPieDayHistory } from "../features/pieDay/pieDayApi";
import { buildPieDayReport } from "../features/pieDay/pieDayReportData";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "http://127.0.0.1:8000";
const API = `${BACKEND_URL}/api`;
const isoDate = (date) => date.toISOString().slice(0, 10);
const paramsFor = (filters) => Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== "" && value !== undefined));
const money = (value) => Number(value || 0).toFixed(2);

const SalesReports = () => {
  const navigate = useNavigate();
  const [analysis, setAnalysis] = useState(null);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [filters, setFilters] = useState({ start_date: "", end_date: "", employee_query: "", item_query: "", category: "", discounted: "" });
  const [reportTab, setReportTab] = useState("sales");
  const [pieDayHistory, setPieDayHistory] = useState([]);
  const [pieDayLoaded, setPieDayLoaded] = useState(false);
  const [pieDayLoading, setPieDayLoading] = useState(false);
  const [pieDayError, setPieDayError] = useState(false);
  const [pieDayFilters, setPieDayFilters] = useState({ start_date: "", end_date: "" });

  const load = async (activeFilters) => {
    setLoading(true);
    try {
      const reportFilters = { start_date: activeFilters.start_date, end_date: activeFilters.end_date };
      const [analysisResponse, logResponse] = await Promise.all([
        axios.get(`${API}/reports/sales/analysis`, { params: paramsFor(reportFilters) }),
        axios.get(`${API}/reports/sales/logs`, { params: paramsFor(activeFilters) }),
      ]);
      setAnalysis(analysisResponse.data);
      setLogs(logResponse.data);
    } catch (error) {
      toast.error("Could not load the sales analysis");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load({ start_date: "", end_date: "", employee_query: "", item_query: "", category: "", discounted: "" }); }, []); // Initial committee overview.

  const loadPieDayReport = async () => {
    setPieDayLoading(true);
    setPieDayError(false);
    try {
      const history = await getPieDayHistory();
      setPieDayHistory(history);
      setPieDayLoaded(true);
    } catch (error) {
      setPieDayError(true);
      toast.error("Could not load Pie Day history");
    } finally {
      setPieDayLoading(false);
    }
  };

  useEffect(() => {
    if (reportTab === "pie-day" && !pieDayLoaded && !pieDayLoading && !pieDayError) loadPieDayReport();
  }, [reportTab, pieDayLoaded, pieDayLoading, pieDayError]);

  const categories = useMemo(() => [...new Set((analysis?.items || []).map((item) => item.category))].sort(), [analysis]);
  const pieDayReport = useMemo(() => buildPieDayReport(pieDayHistory, pieDayFilters), [pieDayHistory, pieDayFilters]);
  const setPreset = (name) => {
    const now = new Date();
    if (name === "all") return setFilters((current) => ({ ...current, start_date: "", end_date: "" }));
    const start = new Date(now);
    if (name === "week") start.setDate(now.getDate() - 6);
    if (name === "month") start.setDate(1);
    setFilters((current) => ({ ...current, start_date: isoDate(start), end_date: isoDate(now) }));
  };
  const setCurrentBillingCycle = async () => {
    try {
      const response = await axios.get(`${API}/billing/cycles/current`);
      setFilters((current) => ({ ...current, start_date: response.data.start_date || "", end_date: response.data.end_date || "" }));
    } catch (error) { toast.error("Could not load the current billing period"); }
  };
  const downloadPdf = async () => {
    try {
      const response = await axios.get(`${API}/reports/sales/analysis.pdf`, {
        params: paramsFor({ start_date: filters.start_date, end_date: filters.end_date }),
        responseType: "blob",
      });
      const url = URL.createObjectURL(new Blob([response.data], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "JoeRoom Sales Analysis.pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) { toast.error("Could not download the sales report PDF"); }
  };
  const emailPdf = async () => {
    setSending(true);
    try {
      await axios.post(`${API}/reports/sales/analysis/email`, null, { params: paramsFor({ start_date: filters.start_date, end_date: filters.end_date }) });
      toast.success("The summary report was emailed to the configured committee recipients");
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not email the sales report");
    } finally { setSending(false); }
  };

  return (
    <div className="h-dvh overflow-y-auto bg-slate-50 p-4 sm:p-8">
      <div className="mx-auto max-w-7xl">
        <button onClick={() => navigate("/committee-dashboard")} className="mb-6 flex items-center gap-2 text-lg font-semibold text-slate-600 hover:text-slate-900"><ArrowLeft className="h-6 w-6" /> Back to Dashboard</button>
        <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between"><div><h1 className="text-3xl font-bold text-slate-900 sm:text-5xl" style={{ fontFamily: "Outfit" }}>Sales analysis</h1><p className="mt-2 text-slate-600">Find individual purchases, review all menu items, and prepare a committee-only summary.</p></div>{reportTab === "sales" && <div className="flex flex-wrap gap-2"><button onClick={downloadPdf} className="flex h-12 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 font-semibold text-slate-700"><Download className="h-5 w-5" /> Download PDF</button><button onClick={emailPdf} disabled={sending} className="flex h-12 items-center gap-2 rounded-xl bg-emerald-600 px-4 font-semibold text-white disabled:opacity-60"><Mail className="h-5 w-5" /> {sending ? "Sending…" : "Email report"}</button></div>}</div>

        <section className="mb-6 flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm" role="tablist" aria-label="Sales report type"><button type="button" role="tab" aria-selected={reportTab === "sales"} data-testid="sales-reports-sales-tab" onClick={() => setReportTab("sales")} className={`min-h-12 rounded-xl px-5 font-bold ${reportTab === "sales" ? "bg-slate-800 text-white" : "text-slate-700 hover:bg-slate-100"}`}>Joe Room sales</button><button type="button" role="tab" aria-selected={reportTab === "pie-day"} data-testid="sales-reports-pie-day-tab" onClick={() => setReportTab("pie-day")} className={`min-h-12 rounded-xl px-5 font-bold ${reportTab === "pie-day" ? "bg-amber-600 text-white" : "text-slate-700 hover:bg-slate-100"}`}>Pie Day</button></section>

        {reportTab === "sales" && <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex flex-wrap gap-2"><button onClick={() => setPreset("all")} className="rounded-full bg-slate-100 px-3 py-2 text-sm font-semibold">All time</button><button onClick={() => setPreset("week")} className="rounded-full bg-slate-100 px-3 py-2 text-sm font-semibold">This week</button><button onClick={() => setPreset("month")} className="rounded-full bg-slate-100 px-3 py-2 text-sm font-semibold">This month</button><button onClick={setCurrentBillingCycle} className="rounded-full bg-slate-100 px-3 py-2 text-sm font-semibold">Current billing cycle</button></div><div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-5"><input type="date" value={filters.start_date} onChange={(event) => setFilters({ ...filters, start_date: event.target.value })} className="h-12 rounded-xl border border-slate-300 px-3" /><input type="date" value={filters.end_date} onChange={(event) => setFilters({ ...filters, end_date: event.target.value })} className="h-12 rounded-xl border border-slate-300 px-3" /><div className="relative"><input value={filters.employee_query} onChange={(event) => setFilters({ ...filters, employee_query: event.target.value })} placeholder="Search employee/card" className="h-12 w-full rounded-xl border border-slate-300 px-3 pr-12" />{filters.employee_query && <button type="button" aria-label="Clear employee report search" onClick={() => setFilters({ ...filters, employee_query: "" })} className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>}</div><div className="relative"><input value={filters.item_query} onChange={(event) => setFilters({ ...filters, item_query: event.target.value })} placeholder="Search item" className="h-12 w-full rounded-xl border border-slate-300 px-3 pr-12" />{filters.item_query && <button type="button" aria-label="Clear item report search" onClick={() => setFilters({ ...filters, item_query: "" })} className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>}</div><div className="flex gap-2"><select value={filters.category} onChange={(event) => setFilters({ ...filters, category: event.target.value })} className="h-12 min-w-0 flex-1 rounded-xl border border-slate-300 px-3"><option value="">All categories</option>{categories.map((category) => <option key={category} value={category}>{category}</option>)}</select><select value={filters.discounted} onChange={(event) => setFilters({ ...filters, discounted: event.target.value })} className="h-12 min-w-0 flex-1 rounded-xl border border-slate-300 px-3"><option value="">All prices</option><option value="true">Discounted</option><option value="false">Normal price</option></select></div></div><button onClick={() => load(filters)} className="mt-3 flex h-12 items-center gap-2 rounded-xl bg-slate-800 px-5 font-semibold text-white"><Search className="h-5 w-5" /> Apply filters</button></section>}

        {reportTab === "pie-day" ? <PieDaySalesPanel loading={pieDayLoading} error={pieDayError} report={pieDayReport} filters={pieDayFilters} setFilters={setPieDayFilters} retry={loadPieDayReport} /> : loading || !analysis ? <div className="py-20 text-center text-xl text-slate-500">Loading sales analysis…</div> : <><section className="mb-6 grid gap-3 sm:grid-cols-3"><Metric label="Sales revenue" value={`$${analysis.overview.sales_revenue.toFixed(2)}`} /><Metric label="Orders" value={analysis.overview.order_count} /><Metric label="Items needing review" value={analysis.slow_sale_items.length} tone="amber" /></section>
          <section className="mb-6 grid gap-6 xl:grid-cols-2"><Panel title="Popular and zero-sale items" icon={<TrendingUp className="h-5 w-5" />}><ItemRows rows={analysis.items.slice(0, 10)} /><p className="mt-4 text-sm font-semibold text-amber-700">{analysis.zero_sale_items.length} active or archived item{analysis.zero_sale_items.length === 1 ? "" : "s"} had no sales in this period.</p></Panel><Panel title="28-day slow/no-sale review" icon={<TrendingDown className="h-5 w-5" />}><ItemRows rows={analysis.slow_sale_items.slice(0, 10)} slow /><p className="mt-4 text-sm text-slate-500">These are flags for committee review. Discounts remain a committee decision.</p></Panel></section>
          <section className="mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-200 p-5"><h2 className="text-xl font-bold text-slate-900">Purchase logs</h2><p className="mt-1 text-sm text-slate-500">Committee-only details. They are never included in the PDF or email report.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[720px]"><thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-4">Date</th><th className="p-4">Employee</th><th className="p-4">Item</th><th className="p-4">Category</th><th className="p-4">Qty</th><th className="p-4">Revenue</th></tr></thead><tbody>{logs.map((row) => <tr key={`${row.order_id}-${row.item_name}`} className="border-t border-slate-100"><td className="p-4 text-sm text-slate-600">{new Date(row.order_date).toLocaleString("en-NZ")}</td><td className="p-4 font-medium">{row.employee_name}</td><td className="p-4">{row.item_name}{row.discounted && <span className="ml-2 rounded-full bg-amber-100 px-2 py-1 text-xs font-bold text-amber-800">Discount</span>}</td><td className="p-4 text-sm text-slate-600">{row.category}</td><td className="p-4">{row.quantity}</td><td className="p-4 font-bold text-emerald-700">${row.revenue.toFixed(2)}</td></tr>)}{logs.length === 0 && <tr><td colSpan="6" className="p-10 text-center text-slate-500">No purchases match these filters.</td></tr>}</tbody></table></div></section></>}
      </div>
    </div>
  );
};

const Metric = ({ label, value, tone = "emerald" }) => <div className={`rounded-2xl border bg-white p-5 shadow-sm ${tone === "amber" ? "border-amber-200" : "border-slate-200"}`}><p className="text-sm font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className={`mt-2 text-3xl font-bold ${tone === "amber" ? "text-amber-700" : "text-emerald-700"}`}>{value}</p></div>;
const Panel = ({ title, icon, children }) => <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-4 flex items-center gap-2 text-slate-900">{icon}<h2 className="text-xl font-bold">{title}</h2></div>{children}</section>;
const ItemRows = ({ rows, slow = false }) => <div className="space-y-2">{rows.length ? rows.map((row) => <div key={row.item_id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3"><div className="min-w-0"><p className="truncate font-semibold text-slate-900">{row.item_name}</p><p className="text-sm text-slate-500">{slow ? (row.never_sold ? "Never sold" : `Last sold ${row.last_sold_at.slice(0, 10)}`) : `${row.total_quantity} sold`}</p></div><p className="shrink-0 font-bold text-emerald-700">${row.total_revenue.toFixed(2)}</p></div>) : <p className="py-6 text-center text-slate-500">Nothing to show.</p>}</div>;

const CollapsiblePieDayEvent = ({ event, index }) => {
  const eventKey = event.id || event.event_date || index;
  return (
    <details data-testid={`pie-day-sales-event-${eventKey}`} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <summary className="cursor-pointer list-none p-5 hover:bg-slate-50">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900">{event.event_date || "Undated Pie Day"} &middot; {event.bakery_name || "Bakery"}</h2>
            <p className="mt-1 text-sm text-slate-500">{event.orders.length} order{event.orders.length === 1 ? "" : "s"} &middot; Gross ${money(event.gross_sales)} &middot; Refunds/credits ${money(event.refunds)}</p>
          </div>
          <div className="flex items-center gap-3">
            <strong className="text-xl text-emerald-700">${money(event.net_sales)} net</strong>
            <span className="text-sm font-semibold text-slate-500">View details</span>
          </div>
        </div>
      </summary>
      <div className="border-t border-slate-200 p-5">
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl bg-slate-50 p-4">
            <h3 className="font-bold text-slate-900">Bakery items supplied</h3>
            <div className="mt-2 space-y-2">
              {event.items.length ? event.items.map((item) => <div key={item.item_id || item.item_name} className="flex justify-between gap-3 text-sm"><span>{item.quantity} &times; {item.item_name}</span><strong>${money(item.value)}</strong></div>) : <p className="text-sm text-slate-500">No item details recorded.</p>}
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 p-4">
            <h3 className="font-bold text-slate-900">Employee orders</h3>
            <div className="mt-2 space-y-2">
              {event.orders.length ? event.orders.map((order, orderIndex) => <details key={order.id || orderIndex} className="rounded-lg bg-white p-3">
                <summary className="cursor-pointer list-none">
                  <div className="flex justify-between gap-3"><span className="font-semibold">{order.employee_name}</span><strong>${money(order.current_total)}</strong></div>
                </summary>
                <div className="mt-2 border-t border-slate-100 pt-2 text-sm text-slate-600">
                  {order.current_lines.length ? order.current_lines.map((line, lineIndex) => <div key={line.menu_item_id || line.item_name || lineIndex} className="flex justify-between gap-3"><span>{line.quantity} &times; {line.item_name}</span><span>${money(line.value)}</span></div>) : <p>No item details recorded.</p>}
                  {order.adjustments?.length > 0 && <p className="mt-2 text-xs font-semibold text-amber-800">This order includes an append-only correction.</p>}
                </div>
              </details>) : <p className="text-sm text-slate-500">No individual orders recorded.</p>}
            </div>
          </div>
        </div>
      </div>
    </details>
  );
};

const PieDaySalesPanel = ({ loading, error, report, filters, setFilters, retry }) => {
  if (loading && !report.events.length) return <div data-testid="pie-day-sales-report" className="py-20 text-center text-xl text-slate-500">Loading Pie Day history...</div>;
  if (error && !report.events.length) return <section data-testid="pie-day-sales-report" className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center"><p className="text-lg font-semibold text-amber-900">Pie Day history could not be loaded.</p><button type="button" onClick={retry} className="mt-4 min-h-11 rounded-xl bg-amber-600 px-5 font-bold text-white">Try again</button></section>;
  return <section data-testid="pie-day-sales-report" className="space-y-6">
    <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm"><div className="flex flex-col gap-3 sm:flex-row sm:items-end"><div className="flex-1"><p className="text-sm font-bold uppercase tracking-wide text-amber-800">Finalized bakery history</p><p className="mt-1 text-sm text-amber-950">Pie Day is recorded separately from ordinary Joe Room sales. Date filters include both dates.</p></div><label className="text-sm font-semibold text-amber-950">From<input type="date" value={filters.start_date} onChange={(event) => setFilters((current) => ({ ...current, start_date: event.target.value }))} className="mt-1 block h-11 rounded-xl border border-amber-300 bg-white px-3" /></label><label className="text-sm font-semibold text-amber-950">To<input type="date" value={filters.end_date} onChange={(event) => setFilters((current) => ({ ...current, end_date: event.target.value }))} className="mt-1 block h-11 rounded-xl border border-amber-300 bg-white px-3" /></label><button type="button" onClick={() => setFilters({ start_date: "", end_date: "" })} className="min-h-11 rounded-xl border border-amber-300 bg-white px-4 font-bold text-amber-900">All dates</button><button type="button" onClick={retry} disabled={loading} className="min-h-11 rounded-xl border border-amber-300 bg-white px-4 font-bold text-amber-900 disabled:opacity-50">{loading ? "Refreshing..." : "Refresh"}</button></div></div>
    <div className="grid gap-3 sm:grid-cols-4"><Metric label="Gross bakery sales" value={`$${money(report.totals.gross_sales)}`} tone="amber" /><Metric label="Refunds and credits" value={`$${money(report.totals.refunds)}`} tone="amber" /><Metric label="Net Pie Day sales" value={`$${money(report.totals.net_sales)}`} /><Metric label="Orders" value={report.totals.order_count} /></div>
    {report.events.length ? report.events.map((event, index) => <CollapsiblePieDayEvent key={event.id || event.event_date || index} event={event} index={index} />) : <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">No finalized Pie Day events match these dates.</div>}
  </section>;
};

export default SalesReports;
