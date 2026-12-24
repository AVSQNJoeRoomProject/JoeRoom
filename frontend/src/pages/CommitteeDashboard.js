import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  ClipboardList,
  FileSpreadsheet,
  LogOut,
  Package,
  Settings,
  ShoppingBag,
  Tag,
  TriangleAlert,
  UserRoundCog,
  UserX,
  Users,
  Utensils,
} from 'lucide-react';
import { format } from 'date-fns';

import AppHeader from '../components/layout/AppHeader';
import PageContainer from '../components/layout/PageContainer';
import { Button } from '../components/ui/button';
import StatePanel from '../components/ui/StatePanel';
import StatusBadge from '../components/ui/StatusBadge';
import { clearMerchSession } from '../lib/merchSessionStorage';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const DEFAULT_STATS = {
  orders_waiting: 0,
  total_sales: 0,
  low_stock_items: 0,
  blacklisted_employees: 0,
  active_employees: 0,
  last_billing_export: null,
};

const SUMMARY_TONES = {
  primary: {
    icon: 'bg-primary/10 text-primary',
    row: 'hover:bg-primary/5',
  },
  success: {
    icon: 'bg-success/10 text-success',
    row: 'hover:bg-success/5',
  },
  warning: {
    icon: 'bg-warning/10 text-warning',
    row: 'hover:bg-warning/5',
  },
  danger: {
    icon: 'bg-overdue/10 text-overdue',
    row: 'hover:bg-overdue/5',
  },
};

const SummaryRow = ({ icon: Icon, label, value, detail, testId, onClick, tone = 'primary' }) => {
  const toneStyle = SUMMARY_TONES[tone] || SUMMARY_TONES.primary;

  return (
    <Button
      data-testid={testId}
      type="button"
      variant="ghost"
      onClick={onClick}
      className={`group h-auto min-h-[68px] w-full justify-start rounded-control px-3 py-3 text-left whitespace-normal ${toneStyle.row}`}
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-control ${toneStyle.icon}`}>
        <Icon className="h-5 w-5" strokeWidth={2.1} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-semibold text-ink">{label}</span>
          <span className="text-xl font-semibold tabular-nums text-ink">{value}</span>
        </span>
        <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{detail}</span>
      </span>
      <ArrowRight className="h-5 w-5 shrink-0 text-muted-foreground motion-transform group-hover:translate-x-0.5" aria-hidden="true" />
    </Button>
  );
};

const ACTION_TONES = {
  primary: {
    icon: 'bg-primary/10 text-primary',
    row: 'hover:border-primary/40 hover:bg-primary/5',
  },
  catalog: {
    icon: 'bg-catalog/10 text-catalog',
    row: 'hover:border-catalog/40 hover:bg-catalog/5',
  },
  people: {
    icon: 'bg-people/10 text-people',
    row: 'hover:border-people/40 hover:bg-people/5',
  },
  inventory: {
    icon: 'bg-inventory/10 text-inventory',
    row: 'hover:border-inventory/40 hover:bg-inventory/5',
  },
  finance: {
    icon: 'bg-finance/10 text-finance',
    row: 'hover:border-finance/40 hover:bg-finance/5',
  },
  reports: {
    icon: 'bg-reports/10 text-reports',
    row: 'hover:border-reports/40 hover:bg-reports/5',
  },
  pieDay: {
    icon: 'bg-pie-day/10 text-pie-day',
    row: 'hover:border-pie-day/40 hover:bg-pie-day/5',
  },
  settings: {
    icon: 'bg-settings/10 text-settings',
    row: 'hover:border-settings/40 hover:bg-settings/5',
  },
};

const ActionRow = ({ icon: Icon, title, description, testId, onClick, tone = 'primary' }) => {
  const toneStyle = ACTION_TONES[tone] || ACTION_TONES.primary;

  return (
    <Button
      data-testid={testId}
      type="button"
      variant="outline"
      onClick={onClick}
      className={`group h-auto min-h-[68px] w-full justify-start rounded-control px-3 py-3 text-left whitespace-normal ${toneStyle.row}`}
    >
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-control ${toneStyle.icon}`}>
        <Icon className="h-5 w-5" strokeWidth={2.1} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-ink">{title}</span>
        <span className="mt-0.5 block text-xs leading-5 text-muted-foreground">{description}</span>
      </span>
      <ArrowRight className="h-5 w-5 shrink-0 text-muted-foreground motion-transform group-hover:translate-x-0.5" aria-hidden="true" />
    </Button>
  );
};

const ActionGroup = ({ title, description, children }) => (
  <section aria-labelledby={`${title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-title`}>
    <h2 id={`${title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-title`} className="text-base font-semibold text-ink">
      {title}
    </h2>
    <p className="mt-1 text-sm leading-5 text-muted-foreground">{description}</p>
    <div className="mt-3 space-y-2.5">{children}</div>
  </section>
);

const CommitteeDashboard = () => {
  const [stats, setStats] = useState(null);
  const [billingCycle, setBillingCycle] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const navigate = useNavigate();

  const loadDashboardStats = async () => {
    setLoading(true);
    setLoadError('');

    try {
      const [dashboardResponse, billingResponse] = await Promise.all([
        axios.get(`${API}/reports/dashboard`),
        axios.get(`${API}/billing/cycles/current`),
      ]);
      setStats(dashboardResponse.data);
      setBillingCycle(billingResponse.data);
    } catch (error) {
      console.error('Failed to load dashboard stats:', error);
      setLoadError('The committee home could not load its current figures.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboardStats();
  }, []);

  const safeStats = { ...DEFAULT_STATS, ...(stats || {}) };
  const frozenCycle = billingCycle?.pending_frozen_cycle;
  const waitingOrders = Number(billingCycle?.orders_waiting || 0);
  const waitingMerchPurchases = Number(billingCycle?.merch_purchases_waiting || 0);
  const waitingBeerShoutSettlements = Number(billingCycle?.beer_shout_settlements_waiting || 0);
  const waitingPieDayEntries = Number(billingCycle?.pie_day_ledger_entries_waiting || 0);
  const waitingSupplementaryEntries = waitingMerchPurchases + waitingBeerShoutSettlements + waitingPieDayEntries;
  const waitingEntries = waitingOrders + waitingSupplementaryEntries;
  const waitingValue = Number(billingCycle?.total_amount || 0).toFixed(2);
  const waitingBreakdown = [
    waitingOrders > 0 ? `${waitingOrders} order${waitingOrders === 1 ? '' : 's'}` : null,
    waitingMerchPurchases > 0 ? `${waitingMerchPurchases} Merch purchase${waitingMerchPurchases === 1 ? '' : 's'}` : null,
    waitingBeerShoutSettlements > 0 ? `${waitingBeerShoutSettlements} Beer Shout settlement${waitingBeerShoutSettlements === 1 ? '' : 's'}` : null,
    waitingPieDayEntries > 0 ? `${waitingPieDayEntries} Pie Day ledger entr${waitingPieDayEntries === 1 ? 'y' : 'ies'}` : null,
  ].filter(Boolean).join(', ');
  const waitingQueueDescription = `${waitingBreakdown} ${waitingEntries === 1 ? 'is' : 'are'} waiting`;
  const waitingTotalDetail = waitingSupplementaryEntries > 0
    ? `$${waitingValue} total across current billing entries`
    : `$${waitingValue} for the next billing cycle`;

  const handleExit = () => {
    clearMerchSession();
    navigate('/employee-select');
  };

  const billingState = frozenCycle
    ? {
        badge: 'warning',
        badgeLabel: 'Needs attention',
        title: 'Import completed Joe Bill Manager totals',
        description: waitingEntries > 0
          ? `${frozenCycle.cycle_name || 'The frozen cycle'} is frozen. ${waitingQueueDescription} in the current cycle, totaling $${waitingValue}.`
          : `${frozenCycle.cycle_name || 'The frozen cycle'} is frozen. No current billing entries are queued for the next cycle.`,
      }
    : waitingEntries > 0
      ? {
          badge: 'success',
          badgeLabel: 'Ready to review',
          title: waitingSupplementaryEntries > 0
            ? `${waitingEntries} billing entr${waitingEntries === 1 ? 'y' : 'ies'} waiting to freeze`
            : `${waitingOrders} order${waitingOrders === 1 ? '' : 's'} waiting to freeze`,
          description: waitingSupplementaryEntries > 0
            ? `${waitingBreakdown}. $${waitingValue} is ready for the tick-transfer workbook.`
            : `$${waitingValue} is ready for the tick-transfer workbook.`,
        }
      : {
          badge: 'neutral',
          badgeLabel: 'Up to date',
          title: 'No billing entries are waiting to freeze',
          description: 'Review billing cycles when the committee is ready to prepare the next export.',
        };

  if (loading) {
    return (
      <PageContainer
        as="main"
        className="bg-canvas"
        contentClassName="flex min-h-[100dvh] flex-col"
      >
        <AppHeader title="Committee home" showClock={false} />
        <div className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center">
          <StatePanel
            variant="loading"
            title="Opening committee home"
            description="Preparing the figures and work areas for today."
            className="w-full max-w-md"
          />
        </div>
      </PageContainer>
    );
  }

  if (loadError) {
    return (
      <PageContainer
        as="main"
        className="bg-canvas"
        contentClassName="flex min-h-[100dvh] flex-col"
      >
        <AppHeader title="Committee home" showClock={false} />
        <div className="mx-auto flex w-full max-w-5xl flex-1 items-center justify-center">
          <StatePanel
            variant="error"
            title="Committee home unavailable"
            description={loadError}
            actionLabel="Try again"
            onAction={loadDashboardStats}
            className="w-full max-w-md"
          />
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer
      as="main"
      className="bg-canvas"
      contentClassName="flex min-h-[100dvh] flex-col"
    >
      <AppHeader
        title="Committee home"
        showClock={false}
        actions={(
          <Button
            data-testid="logout-btn"
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExit}
          >
            <LogOut className="h-5 w-5" aria-hidden="true" />
            Back to ordering
          </Button>
        )}
      />

      <div className="mx-auto flex w-full max-w-[1240px] flex-1 flex-col">
        <header className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-primary">Committee work</p>
            <h2 className="mt-1 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Run JoeRoom from one place</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Start with the task in front of you, then return to the ordering screen when you are done.
            </p>
          </div>
          <StatusBadge variant={billingState.badge}>{billingState.badgeLabel}</StatusBadge>
        </header>

        <div className="grid gap-5 pb-5 xl:grid-cols-[minmax(280px,0.76fr)_minmax(0,1.24fr)]">
          <div className="space-y-4">
            <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5" aria-labelledby="billing-priority-title">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-finance/10 text-finance">
                  <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Billing cycle</p>
                  <h2 id="billing-priority-title" className="mt-1 text-xl font-semibold leading-tight text-ink">{billingState.title}</h2>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{billingState.description}</p>
                </div>
              </div>
              <Button
                type="button"
                variant="primary"
                onClick={() => navigate('/billing-export')}
                className="mt-4 w-full"
              >
                Open billing cycles
                <ArrowRight className="h-5 w-5" aria-hidden="true" />
              </Button>
            </section>

            <section aria-labelledby="at-a-glance-title">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <h2 id="at-a-glance-title" className="text-base font-semibold text-ink">At a glance</h2>
                  <p className="mt-1 text-sm leading-5 text-muted-foreground">Tap a line to open the related work area.</p>
                </div>
              </div>
              <div className="mt-3 space-y-1.5 rounded-panel border border-border bg-surface p-1.5 shadow-panel">
                <SummaryRow
                  icon={ShoppingBag}
                  label="Orders waiting"
                  value={waitingOrders}
                  detail={waitingTotalDetail}
                  tone="success"
                  onClick={() => navigate('/billing-export')}
                  testId="summary-orders-btn"
                />
                <SummaryRow
                  icon={Package}
                  label="Low stock"
                  value={safeStats.low_stock_items}
                  detail={`${safeStats.low_stock_items === 1 ? 'item needs' : 'items need'} attention`}
                  tone="warning"
                  onClick={() => navigate('/inventory')}
                  testId="summary-inventory-btn"
                />
                <SummaryRow
                  icon={UserX}
                  label="Accounts to check"
                  value={safeStats.blacklisted_employees}
                  detail={`${safeStats.blacklisted_employees === 1 ? 'blacklisted employee' : 'blacklisted employees'}`}
                  tone="danger"
                  onClick={() => navigate('/employee-management')}
                  testId="summary-blacklist-btn"
                />
                <SummaryRow
                  icon={Users}
                  label="Active cards"
                  value={safeStats.active_employees}
                  detail={safeStats.last_billing_export ? `Last export ${format(new Date(safeStats.last_billing_export), 'd MMM yyyy')}` : 'No billing export recorded'}
                  onClick={() => navigate('/employee-management')}
                  testId="summary-employees-btn"
                />
              </div>
            </section>
          </div>

          <div className="grid content-start gap-5 md:grid-cols-2">
            <ActionGroup
              title="Catalog, people, orders"
              description="Keep the daily menu and account records accurate."
            >
              <ActionRow
                icon={ShoppingBag}
                title="Menu Manager"
                tone="catalog"
                description="Products, prices, stock, and availability"
                testId="menu-manager-btn"
                onClick={() => navigate('/menu-manager')}
              />
              <ActionRow
                icon={Tag}
                title="SQN Merch"
                tone="pieDay"
                description="Manage merch and add purchases to employee Joe Bills"
                testId="merch-btn"
                onClick={() => navigate('/merch')}
              />
              <ActionRow
                icon={UserRoundCog}
                title="Employee Management"
                tone="people"
                description="Cards, balances, imports, and blacklist actions"
                testId="employee-management-btn"
                onClick={() => navigate('/employee-management')}
              />
              <ActionRow
                icon={ClipboardList}
                title="Order Management"
                tone="primary"
                description="Review or correct an order"
                testId="order-management-btn"
                onClick={() => navigate('/order-management')}
              />
            </ActionGroup>

            <ActionGroup
              title="Inventory and receiving"
              description="Track shelf stock and what needs restocking."
            >
              <ActionRow
                icon={Package}
                title="Inventory"
                tone="inventory"
                description="Stock levels, adjustments, and shopping list"
                testId="inventory-btn"
                onClick={() => navigate('/inventory')}
              />
              <ActionRow
                icon={TriangleAlert}
                title="Inventory Reports"
                tone="inventory"
                description="Current stock, low stock, and history"
                testId="inventory-reports-btn"
                onClick={() => navigate('/inventory-reports')}
              />
            </ActionGroup>

            <ActionGroup
              title="Finance and reports"
              description="Prepare billing and understand what moved."
            >
              <ActionRow
                icon={FileSpreadsheet}
                title="Billing Cycles"
                tone="finance"
                description="Freeze, review, and import completed totals"
                testId="billing-export-btn"
                onClick={() => navigate('/billing-export')}
              />
              <ActionRow
                icon={BarChart3}
                title="Sales Reports"
                tone="reports"
                description="Sales by employee, product, or category"
                testId="sales-reports-btn"
                onClick={() => navigate('/sales-reports')}
              />
            </ActionGroup>

            <ActionGroup
              title="Pie Day and settings"
              description="Run the bakery workflow and tune JoeRoom."
            >
              <ActionRow
                icon={Utensils}
                title="Pie Day bakery"
                tone="pieDay"
                description="Bakery menu, shared orders, review, and finalization"
                testId="pie-day-admin-btn"
                onClick={() => navigate('/pie-day-admin')}
              />
              <ActionRow
                icon={Settings}
                title="Settings"
                tone="settings"
                description="Backups, email alerts, rules, and PIN"
                testId="settings-btn"
                onClick={() => navigate('/settings')}
              />
            </ActionGroup>
          </div>
        </div>
      </div>
    </PageContainer>
  );
};

export default CommitteeDashboard;
