import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Download, Mail, Search, TrendingDown, TrendingUp, X } from "lucide-react";
import { toast } from "sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "http://127.0.0.1:8000";
const API = `${BACKEND_URL}/api`;
const isoDate = (date) => date.toISOString().slice(0, 10);
const paramsFor = (filters) => Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== "" && value !== undefined));

const SalesReports = () => {
  const navigate = useNavigate();
  const [analysis, setAnalysis] = useState(null);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [filters, setFilters] = useState({ start_date: "", end_date: "", employee_query: "", item_query: "", category: "", discounted: "" });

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

  const categories = useMemo(() => [...new Set((analysis?.items || []).map((item) => item.category))].sort(), [analysis]);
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
        <div className="mb-6 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between"><div><h1 className="text-3xl font-bold text-slate-900 sm:text-5xl" style={{ fontFamily: "Outfit" }}>Sales analysis</h1><p className="mt-2 text-slate-600">Find individual purchases, review all menu items, and prepare a committee-only summary.</p></div><div className="flex flex-wrap gap-2"><button onClick={downloadPdf} className="flex h-12 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 font-semibold text-slate-700"><Download className="h-5 w-5" /> Download PDF</button><button onClick={emailPdf} disabled={sending} className="flex h-12 items-center gap-2 rounded-xl bg-emerald-600 px-4 font-semibold text-white disabled:opacity-60"><Mail className="h-5 w-5" /> {sending ? "Sending…" : "Email report"}</button></div></div>

        <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex flex-wrap gap-2"><button onClick={() => setPreset("all")} className="rounded-full bg-slate-100 px-3 py-2 text-sm font-semibold">All time</button><button onClick={() => setPreset("week")} className="rounded-full bg-slate-100 px-3 py-2 text-sm font-semibold">This week</button><button onClick={() => setPreset("month")} className="rounded-full bg-slate-100 px-3 py-2 text-sm font-semibold">This month</button><button onClick={setCurrentBillingCycle} className="rounded-full bg-slate-100 px-3 py-2 text-sm font-semibold">Current billing cycle</button></div><div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-5"><input type="date" value={filters.start_date} onChange={(event) => setFilters({ ...filters, start_date: event.target.value })} className="h-12 rounded-xl border border-slate-300 px-3" /><input type="date" value={filters.end_date} onChange={(event) => setFilters({ ...filters, end_date: event.target.value })} className="h-12 rounded-xl border border-slate-300 px-3" /><div className="relative"><input value={filters.employee_query} onChange={(event) => setFilters({ ...filters, employee_query: event.target.value })} placeholder="Search employee/card" className="h-12 w-full rounded-xl border border-slate-300 px-3 pr-12" />{filters.employee_query && <button type="button" aria-label="Clear employee report search" onClick={() => setFilters({ ...filters, employee_query: "" })} className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>}</div><div className="relative"><input value={filters.item_query} onChange={(event) => setFilters({ ...filters, item_query: event.target.value })} placeholder="Search item" className="h-12 w-full rounded-xl border border-slate-300 px-3 pr-12" />{filters.item_query && <button type="button" aria-label="Clear item report search" onClick={() => setFilters({ ...filters, item_query: "" })} className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>}</div><div className="flex gap-2"><select value={filters.category} onChange={(event) => setFilters({ ...filters, category: event.target.value })} className="h-12 min-w-0 flex-1 rounded-xl border border-slate-300 px-3"><option value="">All categories</option>{categories.map((category) => <option key={category} value={category}>{category}</option>)}</select><select value={filters.discounted} onChange={(event) => setFilters({ ...filters, discounted: event.target.value })} className="h-12 min-w-0 flex-1 rounded-xl border border-slate-300 px-3"><option value="">All prices</option><option value="true">Discounted</option><option value="false">Normal price</option></select></div></div><button onClick={() => load(filters)} className="mt-3 flex h-12 items-center gap-2 rounded-xl bg-slate-800 px-5 font-semibold text-white"><Search className="h-5 w-5" /> Apply filters</button></section>

        {loading || !analysis ? <div className="py-20 text-center text-xl text-slate-500">Loading sales analysis…</div> : <><section className="mb-6 grid gap-3 sm:grid-cols-3"><Metric label="Sales revenue" value={`$${analysis.overview.sales_revenue.toFixed(2)}`} /><Metric label="Orders" value={analysis.overview.order_count} /><Metric label="Items needing review" value={analysis.slow_sale_items.length} tone="amber" /></section>
          <section className="mb-6 grid gap-6 xl:grid-cols-2"><Panel title="Popular and zero-sale items" icon={<TrendingUp className="h-5 w-5" />}><ItemRows rows={analysis.items.slice(0, 10)} /><p className="mt-4 text-sm font-semibold text-amber-700">{analysis.zero_sale_items.length} active or archived item{analysis.zero_sale_items.length === 1 ? "" : "s"} had no sales in this period.</p></Panel><Panel title="28-day slow/no-sale review" icon={<TrendingDown className="h-5 w-5" />}><ItemRows rows={analysis.slow_sale_items.slice(0, 10)} slow /><p className="mt-4 text-sm text-slate-500">These are flags for committee review. Discounts remain a committee decision.</p></Panel></section>
          <section className="mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-200 p-5"><h2 className="text-xl font-bold text-slate-900">Purchase logs</h2><p className="mt-1 text-sm text-slate-500">Committee-only details. They are never included in the PDF or email report.</p></div><div className="overflow-x-auto"><table className="w-full min-w-[720px]"><thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="p-4">Date</th><th className="p-4">Employee</th><th className="p-4">Item</th><th className="p-4">Category</th><th className="p-4">Qty</th><th className="p-4">Revenue</th></tr></thead><tbody>{logs.map((row) => <tr key={`${row.order_id}-${row.item_name}`} className="border-t border-slate-100"><td className="p-4 text-sm text-slate-600">{new Date(row.order_date).toLocaleString("en-NZ")}</td><td className="p-4 font-medium">{row.employee_name}</td><td className="p-4">{row.item_name}{row.discounted && <span className="ml-2 rounded-full bg-amber-100 px-2 py-1 text-xs font-bold text-amber-800">Discount</span>}</td><td className="p-4 text-sm text-slate-600">{row.category}</td><td className="p-4">{row.quantity}</td><td className="p-4 font-bold text-emerald-700">${row.revenue.toFixed(2)}</td></tr>)}{logs.length === 0 && <tr><td colSpan="6" className="p-10 text-center text-slate-500">No purchases match these filters.</td></tr>}</tbody></table></div></section></>}
      </div>
    </div>
  );
};

const Metric = ({ label, value, tone = "emerald" }) => <div className={`rounded-2xl border bg-white p-5 shadow-sm ${tone === "amber" ? "border-amber-200" : "border-slate-200"}`}><p className="text-sm font-semibold uppercase tracking-wide text-slate-500">{label}</p><p className={`mt-2 text-3xl font-bold ${tone === "amber" ? "text-amber-700" : "text-emerald-700"}`}>{value}</p></div>;
const Panel = ({ title, icon, children }) => <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="mb-4 flex items-center gap-2 text-slate-900">{icon}<h2 className="text-xl font-bold">{title}</h2></div>{children}</section>;
const ItemRows = ({ rows, slow = false }) => <div className="space-y-2">{rows.length ? rows.map((row) => <div key={row.item_id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3"><div className="min-w-0"><p className="truncate font-semibold text-slate-900">{row.item_name}</p><p className="text-sm text-slate-500">{slow ? (row.never_sold ? "Never sold" : `Last sold ${row.last_sold_at.slice(0, 10)}`) : `${row.total_quantity} sold`}</p></div><p className="shrink-0 font-bold text-emerald-700">${row.total_revenue.toFixed(2)}</p></div>) : <p className="py-6 text-center text-slate-500">Nothing to show.</p>}</div>;
export default SalesReports;
