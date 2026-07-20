import React, { useState, useEffect } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import {
  ShoppingBag,
  Package,
  AlertTriangle,
  UserX,
  Users,
  Calendar,
  FileText,
  BarChart3,
  FileSpreadsheet,
  Settings,
  LogOut,
  ArrowRight,
  Clock3,
} from "lucide-react";
import { format } from "date-fns";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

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

  const StatCard = ({
    icon: Icon,
    title,
    value,
    subtitle,
    color = "emerald",
  }) => (
    <div className="bg-white rounded-2xl border-2 border-slate-200 p-5 shadow-sm">
      <div className="flex items-start justify-between mb-4">
        <div
          className={`w-14 h-14 rounded-xl bg-${color}-100 flex items-center justify-center`}
        >
          <Icon className={`w-7 h-7 text-${color}-600`} strokeWidth={2.5} />
        </div>
      </div>
      <div className="text-sm font-bold uppercase tracking-wide text-slate-500 mb-2">
        {title}
      </div>
      <div className="text-3xl font-bold text-slate-900 mb-1">{value}</div>
      {subtitle && <div className="text-sm text-slate-600">{subtitle}</div>}
    </div>
  );

  const ActionButton = ({
    icon: Icon,
    title,
    testId,
    onClick,
    color = "emerald",
  }) => (
    <button
      data-testid={testId}
      onClick={onClick}
      className={`h-20 px-8 bg-white border-2 border-slate-200 hover:border-${color}-500 hover:shadow-md rounded-2xl active:scale-98 transition-all flex items-center gap-4`}
    >
      <Icon className={`w-7 h-7 text-${color}-600`} strokeWidth={2.5} />
      <span className="text-xl font-semibold text-slate-900">{title}</span>
    </button>
  );

  const BillingPriority = () => {
    const frozenCycle = billingCycle?.pending_frozen_cycle;
    const waitingOrders = billingCycle?.orders_waiting || 0;
    const waitingValue = Number(billingCycle?.total_amount || 0).toFixed(2);

    const content = frozenCycle
      ? {
          icon: Clock3,
          eyebrow: "Billing action needed",
          title: "Import final Joe Bill Manager totals",
          description: `${frozenCycle.cycle_name} is frozen and waiting for its completed Print BILLS workbook. ${waitingOrders} new order${waitingOrders === 1 ? " is" : "s are"} safely queued for the next cycle.`,
          button: "Open Billing Cycles",
          className: "border-amber-300 bg-amber-50",
          iconClassName: "bg-amber-100 text-amber-700",
          buttonClassName: "bg-amber-600 hover:bg-amber-700",
        }
      : waitingOrders > 0
        ? {
            icon: FileSpreadsheet,
            eyebrow: "Billing cycle ready",
            title: `${waitingOrders} order${waitingOrders === 1 ? "" : "s"} ready to freeze`,
            description: `$${waitingValue} is waiting. Freeze the cycle when you are ready to download the tick-transfer workbook.`,
            button: "Open Billing Cycles",
            className: "border-emerald-300 bg-emerald-50",
            iconClassName: "bg-emerald-100 text-emerald-700",
            buttonClassName: "bg-emerald-600 hover:bg-emerald-700",
          }
        : {
            icon: FileSpreadsheet,
            eyebrow: "Billing cycles",
            title: "No orders are waiting to freeze",
            description: "Billing history, transfer copies, and completed-workbook imports are all kept in one place.",
            button: "Open Billing Cycles",
            className: "border-slate-300 bg-white",
            iconClassName: "bg-slate-100 text-slate-700",
            buttonClassName: "bg-slate-800 hover:bg-slate-900",
          };
    const Icon = content.icon;

    return (
      <section className={`mb-8 rounded-3xl border-2 p-5 shadow-sm sm:p-6 ${content.className}`}>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex gap-4">
            <div className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${content.iconClassName}`}><Icon className="h-7 w-7" /></div>
            <div>
              <p className="text-sm font-bold uppercase tracking-wide text-slate-600">{content.eyebrow}</p>
              <h2 className="mt-1 text-2xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>{content.title}</h2>
              <p className="mt-2 max-w-3xl text-slate-700">{content.description}</p>
            </div>
          </div>
          <button onClick={() => navigate("/billing-export")} className={`flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl px-5 font-bold text-white transition active:scale-95 ${content.buttonClassName}`}>
            {content.button} <ArrowRight className="h-5 w-5" />
          </button>
        </div>
      </section>
    );
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-2xl text-slate-600">Loading dashboard...</div>
      </div>
    );
  }

  return (
    <div className="h-dvh overflow-y-auto bg-slate-50 p-5 md:p-8">
      <div className="max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1
              className="text-5xl font-bold text-slate-900 mb-2"
              style={{ fontFamily: "Outfit" }}
            >
              Committee Dashboard
            </h1>
            <p
              className="text-xl text-slate-600"
              style={{ fontFamily: "DM Sans" }}
            >
              Manage your Joe Room
            </p>
          </div>
          <button
            data-testid="logout-btn"
            onClick={() => navigate("/employee-select")}
            className="h-16 px-8 bg-slate-200 hover:bg-slate-300 text-slate-700 text-lg font-semibold rounded-2xl active:scale-95 transition-all flex items-center gap-3"
          >
            <LogOut className="w-6 h-6" />
            Exit
          </button>
        </div>

        <BillingPriority />

        {/* Stats Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-12">
          <StatCard
            icon={ShoppingBag}
            title="Orders Waiting"
            value={stats.orders_waiting}
            subtitle="For the next billing cycle"
            color="emerald"
          />
          <StatCard
            icon={FileSpreadsheet}
            title="Total Sales"
            value={`$${stats.total_sales}`}
            subtitle="Waiting to be frozen"
            color="emerald"
          />
          <StatCard
            icon={AlertTriangle}
            title="Low Stock Items"
            value={stats.low_stock_items}
            subtitle="Need restocking"
            color="amber"
          />
          <StatCard
            icon={UserX}
            title="Blacklisted"
            value={stats.blacklisted_employees}
            subtitle="Employees"
            color="red"
          />
          <StatCard
            icon={Users}
            title="Active Employees"
            value={stats.active_employees}
            subtitle="Total"
            color="blue"
          />
          <StatCard
            icon={Calendar}
            title="Last Export"
            value={
              stats.last_billing_export
                ? format(new Date(stats.last_billing_export), "MMM d")
                : "Never"
            }
            subtitle={
              stats.last_billing_export
                ? format(new Date(stats.last_billing_export), "yyyy")
                : ""
            }
            color="slate"
          />
        </div>

        {/* Action Buttons */}
        <div className="space-y-6">
          <h2
            className="text-3xl font-bold text-slate-900"
            style={{ fontFamily: "Outfit" }}
          >
            Actions
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            <ActionButton
              icon={FileSpreadsheet}
              title="Billing Cycles"
              testId="billing-export-btn"
              onClick={() => navigate("/billing-export")}
              color="emerald"
            />
            <ActionButton
              icon={ShoppingBag}
              title="Order Management"
              testId="order-management-btn"
              onClick={() => navigate("/order-management")}
              color="amber"
            />
            <ActionButton
              icon={Package}
              title="Inventory"
              testId="inventory-btn"
              onClick={() => navigate("/inventory")}
              color="blue"
            />
            <ActionButton
              icon={FileText}
              title="Menu Manager"
              testId="menu-manager-btn"
              onClick={() => navigate("/menu-manager")}
              color="purple"
            />
            <ActionButton
              icon={Users}
              title="Employee Management"
              testId="employee-management-btn"
              onClick={() => navigate("/employee-management")}
              color="cyan"
            />
            <ActionButton
              icon={BarChart3}
              title="Sales Reports"
              testId="sales-reports-btn"
              onClick={() => navigate("/sales-reports")}
              color="emerald"
            />
            <ActionButton
              icon={BarChart3}
              title="Inventory Reports"
              testId="inventory-reports-btn"
              onClick={() => navigate("/inventory-reports")}
              color="blue"
            />
            <ActionButton
              icon={Settings}
              title="Settings"
              testId="settings-btn"
              onClick={() => navigate("/settings")}
              color="slate"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

export default CommitteeDashboard;
