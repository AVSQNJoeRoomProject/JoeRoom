import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  CircleAlert,
  Info,
  MapPin,
  Minus,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Utensils,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useSession } from "../contexts/SessionContext";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { Skeleton } from "../components/ui/skeleton";
import { StatePanel } from "../components/ui/StatePanel";
import { StatusBadge } from "../components/ui/StatusBadge";
import {
  bakeryItemName,
  bakeryItemPrice,
  money,
  normalisePieDayItems,
  orderQuantities,
  pieDayOrderItems,
  pieDayTotal,
  pieDayIsActive,
  pieDayOrderingIsOpen,
  pieDayOrderNeedsAttention,
  pieDayOrderAttentionLabel,
} from "../features/pieDay/pieDayUi";
import {
  createPieDayOrder,
  cancelPieDayOrder,
  getPieDayMenu,
  getPieDayOrder,
  getPieDayOrders,
  getPieDayStatus,
  updatePieDayOrder,
} from "../features/pieDay/pieDayApi";

const emptyQuantities = {};

const normaliseOrder = (value) => {
  if (!value) return null;
  if (Array.isArray(value)) return value[0] || null;
  return value.order || value.current_order || value;
};

const lifecycleValue = (value) => String(
  value?.status || value?.event_status || value?.event?.status || "",
).toLowerCase();

const lifecycleCopy = (status, active) => {
  const lifecycle = lifecycleValue(status);
  if (lifecycle === "active" || (!lifecycle && active)) {
    return {
      label: "Ordering open",
      variant: "success",
      message: "Choose quantities, review the exact charge, and confirm your order.",
    };
  }
  if (lifecycle === "final_review") {
    return {
      label: "Committee review",
      variant: "primary",
      message: "The committee is checking the bakery order. Ordering is paused while review is open.",
    };
  }
  if (lifecycle === "finalized") {
    return {
      label: "Finalized",
      variant: "success",
      message: "This Pie Day is complete. The final charge is read-only.",
    };
  }
  if (lifecycle === "setup" || lifecycle === "not_started") {
    return {
      label: lifecycle === "setup" ? "Setup in progress" : "Not open",
      variant: "warning",
      message: "The committee must choose a bakery before orders can be accepted.",
    };
  }
  return {
    label: "Unavailable",
    variant: "neutral",
    message: "Pie Day status could not be confirmed. Please tell the committee.",
  };
};

const PieDayMenuItem = ({ item, quantity, orderingOpen, onQuantityChange }) => {
  const unavailable = !item.available;
  const itemName = bakeryItemName(item);
  const atLimit = item.max_quantity != null && quantity >= Number(item.max_quantity);

  return (
    <article
      className={`flex min-h-[184px] flex-col justify-between rounded-panel border p-4 shadow-panel motion-standard ${
        unavailable
          ? "border-border bg-muted/60 opacity-70"
          : "border-border bg-surface hover:border-primary/40 hover:shadow-control"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-app-h3 font-semibold text-ink">{itemName}</h3>
          <p className="mt-2 text-app-lg font-bold tabular-nums text-ink">${money(bakeryItemPrice(item))} each</p>
          {item.description ? <p className="mt-2 text-sm leading-5 text-muted-foreground">{item.description}</p> : null}
          {item.max_quantity != null ? (
            <p className="mt-2 text-xs font-semibold text-muted-foreground">Limit {item.max_quantity}</p>
          ) : null}
        </div>
        {unavailable ? <StatusBadge variant="neutral">Unavailable</StatusBadge> : null}
      </div>

      <div className="mt-4 flex items-center justify-between gap-3 rounded-control bg-accent/60 p-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={`Decrease ${itemName}`}
          disabled={!orderingOpen || unavailable || quantity <= 0}
          onClick={() => onQuantityChange(item, quantity - 1)}
        >
          <Minus aria-hidden="true" className="h-5 w-5" />
        </Button>
        <span className="min-w-12 text-center text-2xl font-bold tabular-nums text-ink" aria-label={`${quantity} selected`}>
          {quantity}
        </span>
        <Button
          type="button"
          variant="primary"
          size="icon"
          aria-label={`Increase ${itemName}`}
          disabled={!orderingOpen || unavailable || atLimit}
          onClick={() => onQuantityChange(item, quantity + 1)}
        >
          <Plus aria-hidden="true" className="h-5 w-5" />
        </Button>
      </div>
    </article>
  );
};

const PieDay = () => {
  const { currentEmployee, updateCurrentEmployee, updateActivity } = useSession();
  const navigate = useNavigate();
  const [status, setStatus] = useState(null);
  const [eventId, setEventId] = useState(null);
  const [items, setItems] = useState([]);
  const [quantities, setQuantities] = useState(emptyQuantities);
  const [existingOrder, setExistingOrder] = useState(null);
  const [currentOrders, setCurrentOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState(null);
  const [error, setError] = useState("");
  const [menuQuery, setMenuQuery] = useState("");
  const scrollContainerRef = useRef(null);

  const load = useCallback(async () => {
    if (!currentEmployee?.id) return;
    setLoading(true);
    setError("");
    try {
      const statusResult = await getPieDayStatus().catch(() => null);
      const resolvedEventId = statusResult?.event?.id || statusResult?.id || null;
      setEventId(resolvedEventId);
      const [menuResult, orderResult, ordersResult] = await Promise.all([
        getPieDayMenu(resolvedEventId).catch((loadError) => {
          if (loadError?.response?.status !== 404) throw loadError;
          return [];
        }),
        getPieDayOrder(resolvedEventId, currentEmployee.id).catch((loadError) => {
          if (loadError?.response?.status !== 404) throw loadError;
          return null;
        }),
        getPieDayOrders(resolvedEventId).catch((loadError) => {
          if (loadError?.response?.status !== 404) throw loadError;
          return [];
        }),
      ]);
      setStatus(statusResult);
      const normalisedItems = normalisePieDayItems(menuResult);
      setItems(normalisedItems);
      const order = normaliseOrder(orderResult);
      setExistingOrder(order);
      setQuantities(order ? orderQuantities(order) : {});
      setCurrentOrders((Array.isArray(ordersResult) ? ordersResult : ordersResult?.orders || []).filter((order) => order.status !== "cancelled"));
      return true;
    } catch (loadError) {
      console.error("Failed to load Pie Day", loadError);
      setError(loadError.response?.data?.detail || "Pie Day is not available right now. Please tell the committee.");
      return false;
    } finally {
      setLoading(false);
    }
  }, [currentEmployee?.id]);

  useEffect(() => {
    if (!currentEmployee) {
      navigate("/employee-select");
      return;
    }
    load();
  }, [currentEmployee, load, navigate]);

  const total = useMemo(() => pieDayTotal(items, quantities), [items, quantities]);
  const selectedItems = useMemo(() => items.filter((item) => Number(quantities[item.id] || 0) > 0), [items, quantities]);
  const visibleItems = useMemo(() => {
    const query = menuQuery.trim().toLowerCase();
    if (!query) return items;
    return items.filter((item) => (
      bakeryItemName(item).toLowerCase().includes(query)
      || String(item.description || "").toLowerCase().includes(query)
    ));
  }, [items, menuQuery]);
  const active = pieDayIsActive(status);
  const orderingOpen = pieDayOrderingIsOpen(status);
  const existingTotal = Number(existingOrder?.total_amount ?? existingOrder?.total ?? existingOrder?.amount ?? 0);
  const hasExistingOrder = Boolean(existingOrder?.id || existingOrder?.order_id || existingOrder?.items?.length || existingOrder?.lines?.length);
  const duplicateWarning = hasExistingOrder && selectedItems.length > 0;
  const estimatedBalance = Number(currentEmployee?.balance || 0) - existingTotal + total;
  const lifecycle = lifecycleCopy(status, active);
  const bakeryName = status?.bakery_name || status?.bakery || status?.event?.bakery_name || "Selected bakery";
  const bakeryPhone = status?.bakery_phone || status?.bakery?.phone || status?.event?.bakery_phone || "";
  const bakeryAddress = status?.bakery_address || status?.bakery?.address || status?.event?.bakery_address || "";
  const bakeryInstructions = status?.bakery_instructions || status?.instructions || status?.event?.instructions || "";

  const setQuantity = (item, next) => {
    if (!orderingOpen) return;
    const safe = Math.max(0, Number(next) || 0);
    setQuantities((current) => ({ ...current, [item.id]: safe }));
    setConfirmedOrder(null);
  };

  const cancelOrder = async () => {
    if (!eventId || !existingOrder?.id) return;
    setSaving(true);
    try {
      await cancelPieDayOrder(eventId, existingOrder.id);
      setExistingOrder(null);
      setConfirmedOrder(null);
      setQuantities({});
      setCancelConfirmOpen(false);
      toast.success("Pie Day order cancelled");
      await load();
      try {
        const employeeResponse = await axios.get(`${process.env.REACT_APP_BACKEND_URL || "http://127.0.0.1:8000"}/api/employees/${currentEmployee.id}`);
        updateCurrentEmployee(employeeResponse.data);
      } catch {
        // The next card refresh will reconcile any stale balance display.
      }
    } catch (cancelError) {
      toast.error(cancelError.response?.data?.detail || "Could not cancel this Pie Day order");
    } finally {
      setSaving(false);
    }
  };

  const reviewOrder = () => {
    if (!selectedItems.length) {
      toast.error("Choose at least one bakery item first");
      return;
    }
    setReviewOpen(true);
  };

  const submitOrder = async () => {
    if (!currentEmployee?.id || !selectedItems.length || saving) return;
    setSaving(true);
    try {
      if (!eventId) {
        toast.error("Pie Day has not been opened by the committee yet");
        return;
      }
      const payload = {
        employee_id: currentEmployee.id,
        items: pieDayOrderItems(items, quantities),
      };
      const response = hasExistingOrder && (existingOrder.id || existingOrder.order_id)
        ? await updatePieDayOrder(eventId, existingOrder.id || existingOrder.order_id, payload)
        : await createPieDayOrder(eventId, payload);
      const result = response?.order || response;
      setExistingOrder(result);
      setConfirmedOrder(result);
      setReviewOpen(false);
      toast.success("Pie Day order saved");
      try {
        const employeeResponse = await axios.get(`${process.env.REACT_APP_BACKEND_URL || "http://127.0.0.1:8000"}/api/employees/${currentEmployee.id}`);
        updateCurrentEmployee(employeeResponse.data);
      } catch {
        // The order is already saved; a stale card balance is corrected on the next refresh.
      }
      await load();
    } catch (saveError) {
      const detail = saveError.response?.data?.detail;
      toast.error(typeof detail === "string" ? detail : "Could not save this Pie Day order");
    } finally {
      setSaving(false);
    }
  };

  if (!currentEmployee) return null;

  if (loading) {
    return (
      <main className="page-scroll-root bg-canvas p-4 sm:p-6" aria-busy="true">
        <div className="mx-auto max-w-6xl space-y-5">
          <Skeleton variant="text" className="w-48" />
          <div className="grid gap-4 rounded-panel border border-border bg-surface p-5 shadow-panel lg:grid-cols-[1fr_19rem]">
            <div className="space-y-3"><Skeleton variant="title" className="w-40" /><Skeleton variant="text" className="w-4/5" /><Skeleton variant="text" className="w-3/5" /></div>
            <Skeleton className="min-h-28" />
          </div>
          <StatePanel variant="loading" title="Loading Pie Day" description="Preparing the bakery menu and your current order." />
        </div>
      </main>
    );
  }

  return (
    <main
      ref={scrollContainerRef}
      onPointerDown={updateActivity}
      onKeyDown={updateActivity}
      className="page-scroll-root bg-canvas p-4 sm:p-6 [touch-action:pan-y]"
    >
      <div className="mx-auto max-w-6xl pb-10">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Button type="button" variant="ghost" size="sm" onClick={() => navigate("/employee-select")}>
            <ArrowLeft aria-hidden="true" className="h-5 w-5" />
            Back to employee selection
          </Button>
          <Button type="button" variant="outline" size="sm" loading={loading} loadingLabel="Refreshing" onClick={load}>
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            Refresh
          </Button>
        </div>

        <header className="grid gap-4 rounded-panel border border-primary/20 bg-primary/5 p-5 shadow-panel lg:grid-cols-[minmax(0,1fr)_18rem] lg:p-6">
          <div className="flex min-w-0 gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-control bg-primary text-primary-foreground shadow-control">
              <Utensils aria-hidden="true" className="h-7 w-7" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge variant={lifecycle.variant}>{lifecycle.label}</StatusBadge>
                <span className="text-sm font-semibold text-muted-foreground">Pie Day</span>
              </div>
              <h1 className="mt-3 text-app-h1 font-semibold text-ink">Order from {bakeryName}</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
                Choose quantities for <strong className="text-ink">{currentEmployee.display_name}</strong>. Review the exact charge before confirming.
              </p>
              <p className="mt-2 text-sm font-semibold text-ink">{lifecycle.message}</p>
            </div>
          </div>

          <aside className="rounded-control border border-primary/15 bg-surface p-4 shadow-control" aria-label="Balance summary">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Balance summary</p>
            <div className="mt-3 flex items-end justify-between gap-3">
              <div>
                <p className="text-sm text-muted-foreground">Current balance</p>
                <p className="mt-1 text-app-h2 font-semibold tabular-nums text-ink">${money(currentEmployee.balance)}</p>
              </div>
              <div className="text-right">
                <p className="text-sm text-muted-foreground">After this order</p>
                <p className={`mt-1 text-app-h3 font-semibold tabular-nums ${estimatedBalance < 0 ? "text-credit" : "text-ink"}`}>${money(estimatedBalance)}</p>
              </div>
            </div>
          </aside>
        </header>

        <div className="mt-4 space-y-3">
          {error ? <StatePanel variant="error" title="Pie Day could not load" description={error} action={<Button type="button" variant="outline" onClick={load}>Try again</Button>} /> : null}
          {!orderingOpen ? (
            <div role="status" className="flex gap-3 rounded-panel border border-border bg-surface p-4 shadow-panel">
              <Info aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              <div>
                <p className="font-semibold text-ink">Ordering is paused</p>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{active ? "The committee is reviewing the Pie Day sheet. Ordering is paused until they cancel the review or finalize it." : "Pie Day ordering is not currently open. The committee must choose a bakery before orders can be accepted."}</p>
              </div>
            </div>
          ) : null}
          {selectedItems.some((item) => Number(quantities[item.id] || 0) >= 2) ? (
            <div role="status" className="flex gap-3 rounded-panel border border-warning/25 bg-warning/10 p-4 text-ink">
              <CircleAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
              <p className="text-sm leading-6"><strong>Check repeated quantities.</strong> You selected two or more of at least one bakery item. Confirm that this is intentional before saving.</p>
            </div>
          ) : null}
          {confirmedOrder ? (
            <div role="status" className="flex gap-3 rounded-panel border border-success/25 bg-success/10 p-4 text-ink sm:p-5">
              <Check aria-hidden="true" className="mt-0.5 h-6 w-6 shrink-0 text-success" />
              <div>
                <h2 className="font-semibold">Pie Day order confirmed</h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">Exact charge: <strong className="text-ink">${money(confirmedOrder.total_amount ?? confirmedOrder.total ?? confirmedOrder.amount ?? total)}</strong>. This amount is included in {currentEmployee.display_name}&apos;s balance and the committee&apos;s pending Pie Day billing.</p>
              </div>
            </div>
          ) : null}
        </div>

        <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <section className="min-w-0 rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-6" aria-labelledby="pie-day-menu-title">
            <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Bakery menu</p>
                <h2 id="pie-day-menu-title" className="mt-1 text-app-h2 font-semibold text-ink">Choose what you need</h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">Set a quantity for each available pie or bakery item.</p>
              </div>
              <div className="rounded-status bg-warning/10 px-3 py-2 text-sm font-semibold tabular-nums text-warning">${money(total)} estimated</div>
            </div>

            <label className="relative mt-5 block">
              <span className="sr-only">Search bakery menu</span>
              <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" value={menuQuery} onChange={(event) => setMenuQuery(event.target.value)} placeholder="Search bakery menu" className="pl-12" />
            </label>

            {items.length === 0 ? (
              <StatePanel className="mt-5" variant="empty" title="Menu not published" description="The bakery menu has not been published yet." />
            ) : visibleItems.length === 0 ? (
              <StatePanel className="mt-5" variant="empty" title="No matching items" description="Try a different menu search." action={<Button type="button" variant="outline" onClick={() => setMenuQuery("")}>Clear search</Button>} />
            ) : (
              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                {visibleItems.map((item) => (
                  <PieDayMenuItem
                    key={item.id}
                    item={item}
                    quantity={Number(quantities[item.id] || 0)}
                    orderingOpen={orderingOpen}
                    onQuantityChange={setQuantity}
                  />
                ))}
              </div>
            )}
          </section>

          <aside className="space-y-4 lg:sticky lg:top-4" aria-label="Order review summary">
            <section className="rounded-panel border border-primary/20 bg-primary/5 p-4 shadow-panel sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-primary">Your order</p>
                  <h2 className="mt-1 text-app-h2 font-semibold text-ink">Review before saving</h2>
                </div>
                <ShoppingBag aria-hidden="true" className="h-6 w-6 text-primary" />
              </div>
              {selectedItems.length ? (
                <div className="mt-4 space-y-2">
                  {selectedItems.map((item) => (
                    <div key={item.id} className="flex justify-between gap-3 rounded-control bg-surface px-3 py-2 text-sm">
                      <span><strong>{quantities[item.id]}×</strong> {bakeryItemName(item)}</span>
                      <strong className="shrink-0 tabular-nums text-ink">${money(bakeryItemPrice(item) * quantities[item.id])}</strong>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-4 rounded-control bg-surface p-3 text-sm leading-5 text-muted-foreground">No items selected yet. Use the plus buttons to build the order.</p>
              )}
              <div className="mt-4 flex items-center justify-between border-t border-primary/15 pt-4">
                <span className="font-semibold text-ink">Exact charge</span>
                <strong className="text-app-h2 tabular-nums text-primary">${money(total)}</strong>
              </div>
              <Button type="button" variant="primary" className="mt-4 w-full" disabled={!selectedItems.length || !orderingOpen} onClick={reviewOrder}>
                Review Pie Day order
                <ChevronRight aria-hidden="true" className="h-5 w-5" />
              </Button>
            </section>

            {hasExistingOrder ? (
              <section className="rounded-panel border border-credit/20 bg-credit/10 p-4 shadow-panel sm:p-5">
                <div className="flex items-start gap-3">
                  <Pencil aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-credit" />
                  <div>
                    <h2 className="font-semibold text-ink">Existing Pie Day order</h2>
                    <p className="mt-1 text-sm leading-6 text-muted-foreground">This card already has an order worth <strong className="text-ink">${money(existingTotal || pieDayTotal(items, quantities))}</strong>. Changing quantities replaces that order.</p>
                    <Button type="button" variant="destructive" size="sm" className="mt-3" disabled={!orderingOpen || saving} onClick={() => setCancelConfirmOpen(true)}>
                      Cancel this order
                    </Button>
                  </div>
                </div>
              </section>
            ) : null}

            {hasExistingOrder && ["needs_reconfirmation", "needs_update"].includes(existingOrder?.status) ? (
              <div role="status" className="flex gap-3 rounded-panel border border-warning/25 bg-warning/10 p-4">
                <CircleAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
                <p className="text-sm leading-6 text-ink"><strong>Bakery details changed.</strong> Check the quantities and confirm this order again so the committee can finalize it.</p>
              </div>
            ) : null}

            {(bakeryPhone || bakeryAddress || bakeryInstructions) ? (
              <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5">
                <h2 className="text-app-h3 font-semibold text-ink">Bakery details</h2>
                <p className="mt-1 text-sm text-muted-foreground">Keep this information handy when the committee confirms the order.</p>
                <div className="mt-4 space-y-2 text-sm">
                  {bakeryPhone ? <a className="flex min-h-14 items-center gap-2 font-semibold text-primary underline underline-offset-4" href={`tel:${bakeryPhone}`}><Phone aria-hidden="true" className="h-4 w-4" />{bakeryPhone}</a> : null}
                  {bakeryAddress ? <p className="flex items-start gap-2 text-muted-foreground"><MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />{bakeryAddress}</p> : null}
                  {bakeryInstructions ? <p className="border-t border-border pt-3 leading-5 text-muted-foreground">{bakeryInstructions}</p> : null}
                </div>
              </section>
            ) : null}
          </aside>
        </div>

        <section className="mt-5 rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-6" aria-labelledby="pie-day-current-orders-title">
          <div className="flex items-start gap-3">
            <ShoppingBag aria-hidden="true" className="mt-0.5 h-6 w-6 text-muted-foreground" />
            <div>
              <h2 id="pie-day-current-orders-title" className="text-app-h3 font-semibold text-ink">Current Pie Day orders</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">Shared-laptop view for orders already entered today.</p>
            </div>
          </div>
          {currentOrders.length === 0 ? (
            <p className="mt-4 rounded-control bg-muted p-4 text-sm text-muted-foreground">No other Pie Day orders have been entered yet.</p>
          ) : (
            <div className="mt-4 divide-y divide-border rounded-control border border-border">
              {currentOrders.map((order, index) => {
                const employeeName = order.employee_name || order.employee?.display_name || order.name || "Employee";
                const orderTotal = order.total_amount ?? order.total ?? order.amount;
                const isMine = String(order.employee_id || order.employee?.id) === String(currentEmployee.id);
                const needsAttention = pieDayOrderNeedsAttention(order);
                return (
                  <div key={order.id || order.order_id || `${employeeName}-${index}`} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-semibold text-ink">{employeeName}{isMine ? " (this card)" : ""}</p>
                      <p className="mt-1 text-sm text-muted-foreground">{order.status || "Submitted"} · <span className="tabular-nums">${money(orderTotal)}</span></p>
                      {needsAttention ? <p className="mt-1 text-xs font-semibold text-warning">{pieDayOrderAttentionLabel(order)} after bakery changes</p> : null}
                    </div>
                    {isMine && orderingOpen ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setConfirmedOrder(null);
                          setQuantities(orderQuantities(order));
                          setExistingOrder(order);
                          scrollContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                      >
                        <Pencil aria-hidden="true" className="h-4 w-4" />
                        Edit this order
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <Dialog open={reviewOpen} onOpenChange={setReviewOpen}>
        <DialogContent className="max-w-xl overflow-hidden p-0">
          <div className="flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col">
            <DialogHeader className="border-b border-border px-6 pb-4 pt-6 pr-20 text-left">
              <StatusBadge variant="warning" className="w-fit">Final check</StatusBadge>
              <DialogTitle className="mt-2">Review Pie Day order</DialogTitle>
              <DialogDescription>Confirm quantities and the exact charge before saving this order.</DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-6">
              {duplicateWarning ? (
                <div className="flex gap-3 rounded-control border border-warning/25 bg-warning/10 p-4 text-sm leading-6 text-ink">
                  <CircleAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
                  <p><strong>This card already has a Pie Day order.</strong> Confirming replaces the previous quantities. The balance adjustment will use the new exact total.</p>
                </div>
              ) : null}
              <div className="mt-4 space-y-2">
                {selectedItems.map((item) => (
                  <div key={item.id} className="flex justify-between gap-3 rounded-control bg-muted p-3">
                    <span><strong>{quantities[item.id]}×</strong> {bakeryItemName(item)}</span>
                    <strong className="shrink-0 tabular-nums text-ink">${money(bakeryItemPrice(item) * quantities[item.id])}</strong>
                  </div>
                ))}
              </div>
              <div className="mt-5 flex items-center justify-between border-t border-border pt-4 text-app-h3 font-semibold">
                <span>Exact Pie Day charge</span>
                <span className="tabular-nums text-primary">${money(total)}</span>
              </div>
              <p className="mt-3 text-sm leading-6 text-muted-foreground">This amount will be added to the employee&apos;s balance and included in pending Pie Day billing. You can still edit quantities.</p>
            </div>
            <DialogFooter className="border-t border-border p-6 sm:flex-row">
              <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => setReviewOpen(false)}>Edit quantities</Button>
              <Button type="button" variant="primary" className="w-full sm:flex-1" loading={saving} loadingLabel="Saving" onClick={submitOrder}>
                {hasExistingOrder ? "Replace and confirm" : "Confirm Pie Day order"}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={cancelConfirmOpen} onOpenChange={setCancelConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this Pie Day order?</AlertDialogTitle>
            <AlertDialogDescription>The pending charge will be removed from this card. You can enter a new order while ordering is open.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep order</AlertDialogCancel>
            <AlertDialogAction className="bg-overdue text-overdue-foreground hover:bg-overdue/90" onClick={() => { void cancelOrder(); }}>Cancel order</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  );
};

export default PieDay;
