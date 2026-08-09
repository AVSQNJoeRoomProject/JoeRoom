import React, { useEffect, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  Calendar,
  ClipboardList,
  FileSpreadsheet,
  LogOut,
  Package,
  Settings,
  ShoppingBag,
  TriangleAlert,
  UserRoundCog,
  UserX,
  Users,
  Utensils,
} from "lucide-react";
import { format } from "date-fns";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "http://127.0.0.1:8000";
const API = `${BACKEND_URL}/api`;

const STAT_TONES = {
  emerald: {
    icon: "bg-emerald-100 text-emerald-700",
    border: "border-emerald-200 hover:border-emerald-400",
  },
  amber: {
    icon: "bg-amber-100 text-amber-700",
    border: "border-amber-200 hover:border-amber-400",
  },
  rose: {
    icon: "bg-rose-100 text-rose-700",
    border: "border-rose-200 hover:border-rose-400",
  },
  blue: {
    icon: "bg-blue-100 text-blue-700",
    border: "border-blue-200 hover:border-blue-400",
  },
  slate: {
    icon: "bg-slate-100 text-slate-700",
    border: "border-slate-200 hover:border-slate-400",
  },
};

const CommitteeDashboard = () => {
  const [stats, setStats] = useState(null);
  const [billingCycle, setBillingCycle] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    loadDashboardStats();
  }, []);

  const loadDashboardStats = async () => {
    try {
      const [dashboardResponse, billingResponse] = await Promise.all([
        axios.get(`${API}/reports/dashboard`),
        axios.get(`${API}/billing/cycles/current`),
      ]);
      setStats(dashboardResponse.data);
      setBillingCycle(billingResponse.data);
    } catch (error) {
      console.error("Failed to load dashboard stats:", error);
    } finally {
      setLoading(false);
    }
  };

  const SummaryCard = ({ icon: Icon, label, value, detail, tone, onClick, testId }) => {
    const colours = STAT_TONES[tone];
    return (
      <button
        data-testid={testId}
        type="button"
        onClick={onClick}
        className={`min-h-40 rounded-3xl border bg-white p-5 text-left shadow-sm transition-colors active:scale-[0.98] ${colours.border}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className={`flex h-12 w-12 items-center justify-center rounded-2xl ${colours.icon}`}>
            <Icon className="h-6 w-6" strokeWidth={2.25} />
          </div>
          <ArrowRight className="h-5 w-5 text-slate-400" />
        </div>
        <p className="mt-5 text-sm font-bold uppercase tracking-[0.14em] text-slate-500">{label}</p>
        <p className="mt-1 text-3xl font-bold tracking-tight text-slate-900" style={{ fontFamily: "Outfit" }}>{value}</p>
        <p className="mt-1 text-sm text-slate-600">{detail}</p>
      </button>
    );
  };

  const ActionCard = ({ icon: Icon, title, description, testId, onClick, tone = "slate" }) => {
    const colours = STAT_TONES[tone];
    return (
      <button
        data-testid={testId}
        type="button"
        onClick={onClick}
        className={`group flex min-h-28 items-center gap-4 rounded-2xl border bg-white p-4 text-left shadow-sm transition-colors active:scale-[0.98] ${colours.border}`}
      >
        <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${colours.icon}`}>
          <Icon className="h-6 w-6" strokeWidth={2.25} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-lg font-bold text-slate-900">{title}</p>
          <p className="mt-0.5 text-sm leading-5 text-slate-600">{description}</p>
        </div>
        <ArrowRight className="h-5 w-5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5" />
      </button>
    );
  };

  const BillingPriority = () => {
    const frozenCycle = billingCycle?.pending_frozen_cycle;
    const waitingOrders = billingCycle?.orders_waiting || 0;
    const waitingValue = Number(billingCycle?.total_amount || 0).toFixed(2);
    const content = frozenCycle
      ? {
          eyebrow: "Billing cycle needs attention",
          title: "Import the completed Joe Bill Manager totals",
          description: `${frozenCycle.cycle_name} is frozen. ${waitingOrders} new order${waitingOrders === 1 ? " is" : "s are"} safely queued for the next cycle.`,
          panel: "border-amber-300 bg-amber-50",
          icon: "bg-amber-100 text-amber-700",
          button: "bg-amber-600 hover:bg-amber-700",
        }
      : waitingOrders > 0
        ? {
            eyebrow: "Billing cycle is ready",
            title: `${waitingOrders} order${waitingOrders === 1 ? "" : "s"} are waiting to freeze`,
            description: `$${waitingValue} is ready for the tick-transfer workbook.`,
            panel: "border-emerald-300 bg-emerald-50",
            icon: "bg-emerald-100 text-emerald-700",
            button: "bg-emerald-600 hover:bg-emerald-700",
          }
        : {
            eyebrow: "Billing is up to date",
            title: "No orders are waiting to freeze",
            description: "Open billing cycles to review transfer copies and completed-workbook history.",
            panel: "border-slate-200 bg-white",
            icon: "bg-slate-100 text-slate-700",
            button: "bg-slate-800 hover:bg-slate-900",
          };

    return (
      <section className={`rounded-3xl border p-5 shadow-sm sm:p-6 ${content.panel}`}>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex gap-4">
            <div className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${content.icon}`}>
              <FileSpreadsheet className="h-7 w-7" strokeWidth={2.25} />
            </div>
            <div>
              <p className="text-sm font-bold uppercase tracking-[0.14em] text-slate-600">{content.eyebrow}</p>
              <h2 className="mt-1 text-2xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>{content.title}</h2>
              <p className="mt-2 max-w-3xl text-slate-700">{content.description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate("/billing-export")}
            className={`flex h-14 shrink-0 items-center justify-center gap-2 rounded-2xl px-5 font-bold text-white transition-colors active:scale-95 ${content.button}`}
          >
            Open billing cycles
            <ArrowRight className="h-5 w-5" />
          </button>
        </div>
      </section>
    );
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100">
        <div className="rounded-2xl bg-white px-6 py-5 text-lg font-semibold text-slate-600 shadow-sm">Opening committee centre…</div>
      </div>
    );
  }

  const safeStats = stats || {
    orders_waiting: 0,
    total_sales: 0,
    low_stock_items: 0,
    blacklisted_employees: 0,
    active_employees: 0,
    last_billing_export: null,
  };

  return (
    <main className="h-dvh overflow-y-auto bg-slate-100 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl pb-8">
        <header className="mb-6 flex flex-col gap-4 sm:mb-8 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.2em] text-indigo-700">JoeRoom</p>
            <h1 className="mt-1 text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl" style={{ fontFamily: "Outfit" }}>
              Committee centre
            </h1>
            <p className="mt-2 text-base text-slate-600 sm:text-lg">Everything needed to keep JoeRoom running, with billing ready whenever the committee runs a cycle.</p>
          </div>
          <button
            data-testid="logout-btn"
            type="button"
            onClick={() => navigate("/employee-select")}
            className="flex h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 font-bold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 active:scale-95"
          >
            <LogOut className="h-5 w-5" />
            Back to ordering
          </button>
        </header>

        <BillingPriority />

        <section className="mt-6 sm:mt-8">
          <div className="mb-4 flex items-end justify-between gap-4">
            <div>
              <p className="text-sm font-bold uppercase tracking-[0.14em] text-slate-500">Current status</p>
              <h2 className="mt-1 text-2xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>JoeRoom at a glance</h2>
            </div>
              <p className="hidden text-sm text-slate-500 sm:block">Tap a card to manage it</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 sm:gap-4">
            <SummaryCard icon={ShoppingBag} label="Unbilled orders" value={safeStats.orders_waiting} detail={`$${Number(safeStats.total_sales).toFixed(2)} for the next billing cycle`} tone="emerald" onClick={() => navigate("/billing-export")} testId="summary-orders-btn" />
            <SummaryCard icon={Package} label="Restock" value={safeStats.low_stock_items} detail={safeStats.low_stock_items === 1 ? "item needs attention" : "items need attention"} tone="amber" onClick={() => navigate("/inventory")} testId="summary-inventory-btn" />
            <SummaryCard icon={UserX} label="Accounts to check" value={safeStats.blacklisted_employees} detail={safeStats.blacklisted_employees === 1 ? "blacklisted employee" : "blacklisted employees"} tone="rose" onClick={() => navigate("/employee-management")} testId="summary-blacklist-btn" />
            <SummaryCard icon={Users} label="Active cards" value={safeStats.active_employees} detail={safeStats.last_billing_export ? `Last export ${format(new Date(safeStats.last_billing_export), "d MMM yyyy")}` : "No billing export recorded"} tone="blue" onClick={() => navigate("/employee-management")} testId="summary-employees-btn" />
          </div>
        </section>

        <section className="mt-8">
          <div className="mb-4">
              <p className="text-sm font-bold uppercase tracking-[0.14em] text-slate-500">Manage JoeRoom</p>
              <h2 className="mt-1 text-2xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>Routine management</h2>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            <ActionCard icon={Package} title="Inventory" description="Stock levels, adjustments, and shopping list" testId="inventory-btn" onClick={() => navigate("/inventory")} tone="amber" />
            <ActionCard icon={ClipboardList} title="Order Management" description="Review or correct an order" testId="order-management-btn" onClick={() => navigate("/order-management")} tone="emerald" />
            <ActionCard icon={UserRoundCog} title="Employee Management" description="Cards, balances, imports, and blacklist actions" testId="employee-management-btn" onClick={() => navigate("/employee-management")} tone="blue" />
            <ActionCard icon={ShoppingBag} title="Menu Manager" description="Products, prices, stock, and availability" testId="menu-manager-btn" onClick={() => navigate("/menu-manager")} tone="slate" />
            <ActionCard icon={Utensils} title="Pie Day bakery" description="Bakery menu, shared orders, review, and finalization" testId="pie-day-admin-btn" onClick={() => navigate("/pie-day-admin")} tone="amber" />
          </div>
        </section>

        <section className="mt-8">
          <div className="mb-4">
            <p className="text-sm font-bold uppercase tracking-[0.14em] text-slate-500">Review and configure</p>
            <h2 className="mt-1 text-2xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>Reports and settings</h2>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <ActionCard icon={BarChart3} title="Sales Reports" description="Sales by employee, product, or category" testId="sales-reports-btn" onClick={() => navigate("/sales-reports")} tone="emerald" />
            <ActionCard icon={TriangleAlert} title="Inventory Reports" description="Current stock, low stock, and history" testId="inventory-reports-btn" onClick={() => navigate("/inventory-reports")} tone="amber" />
            <ActionCard icon={Settings} title="Settings" description="Backups, email alerts, rules, and PIN" testId="settings-btn" onClick={() => navigate("/settings")} tone="slate" />
          </div>
        </section>
      </div>
    </main>
  );
};

export default CommitteeDashboard;
