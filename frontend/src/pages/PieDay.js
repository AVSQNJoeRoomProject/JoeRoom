import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { ArrowLeft, Check, ChevronRight, CircleAlert, Minus, Pencil, Plus, RefreshCw, ShoppingBag, Utensils, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useSession } from "../contexts/SessionContext";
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
  const [confirmedOrder, setConfirmedOrder] = useState(null);
  const [error, setError] = useState("");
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
  const active = pieDayIsActive(status);
  const orderingOpen = pieDayOrderingIsOpen(status);
  const existingTotal = Number(existingOrder?.total_amount ?? existingOrder?.total ?? existingOrder?.amount ?? 0);
  const hasExistingOrder = Boolean(existingOrder?.id || existingOrder?.order_id || existingOrder?.items?.length || existingOrder?.lines?.length);
  const duplicateWarning = hasExistingOrder && selectedItems.length > 0;
  const estimatedBalance = Number(currentEmployee.balance || 0) - existingTotal + total;

  const setQuantity = (item, next) => {
    if (!orderingOpen) return;
    const safe = Math.max(0, Number(next) || 0);
    setQuantities((current) => ({ ...current, [item.id]: safe }));
    setConfirmedOrder(null);
  };

  const cancelOrder = async () => {
    if (!eventId || !existingOrder?.id || !window.confirm("Cancel this Pie Day order? The pending charge will be removed from this card.")) return;
    setSaving(true);
    try {
      await cancelPieDayOrder(eventId, existingOrder.id);
      setExistingOrder(null);
      setConfirmedOrder(null);
      setQuantities({});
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
    if (!currentEmployee?.id || !selectedItems.length) return;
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
    return <div className="flex h-dvh items-center justify-center bg-slate-50 text-lg font-semibold text-slate-600">Loading Pie Day bakery menu…</div>;
  }

  return (
    <main ref={scrollContainerRef} onPointerDown={updateActivity} onKeyDown={updateActivity} className="h-dvh min-h-0 overflow-y-auto overscroll-contain bg-slate-50 p-4 sm:p-6 [touch-action:pan-y]">
      <div className="mx-auto max-w-6xl pb-10">
        <button type="button" onClick={() => navigate("/employee-select")} className="mb-5 flex min-h-11 items-center gap-2 font-semibold text-slate-600 hover:text-slate-900">
          <ArrowLeft className="h-5 w-5" /> Back to employee selection
        </button>

        <header className="mb-5 flex flex-col gap-4 rounded-3xl border border-amber-200 bg-amber-50 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-amber-200 text-amber-800"><Utensils className="h-7 w-7" /></div>
            <div>
              <p className="text-sm font-bold uppercase tracking-[0.16em] text-amber-800">Tuesday bakery orders</p>
              <h1 className="mt-1 text-3xl font-bold text-slate-900 sm:text-4xl" style={{ fontFamily: "Outfit" }}>Pie Day</h1>
              <p className="mt-1 max-w-2xl text-slate-700">Choose quantities for {currentEmployee.display_name}. The estimated charge is included in this card&apos;s balance and pending billing.</p>
              <p className="mt-2 text-sm font-semibold text-amber-900">Current balance: ${money(currentEmployee.balance)} · after this order: approximately ${money(estimatedBalance)}</p>
            </div>
          </div>
          <button type="button" onClick={load} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-amber-300 bg-white px-4 font-bold text-amber-900 hover:bg-amber-100"><RefreshCw className="h-4 w-4" /> Refresh</button>
        </header>

        {!orderingOpen && <div role="status" className="mb-5 flex gap-3 rounded-2xl border border-slate-300 bg-white p-4 text-slate-700"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-slate-500" /><p>{active ? "The committee is reviewing the Pie Day sheet. Ordering is paused until they cancel the review or finalize it." : "Pie Day ordering is not currently open. The committee must choose a bakery before orders can be accepted."}</p></div>}
        {error && <div role="alert" className="mb-5 rounded-2xl border border-red-300 bg-red-50 p-4 text-red-900">{error}</div>}

        {selectedItems.some((item) => Number(quantities[item.id] || 0) >= 2) && <div role="status" className="mb-5 flex gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0" /><p><strong>Check repeated quantities.</strong> You selected two or more of at least one bakery item. Please confirm that this is intentional before saving.</p></div>}

        {confirmedOrder && (
          <section className="mb-5 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-950 sm:p-5">
            <div className="flex items-start gap-3"><Check className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" /><div><h2 className="font-bold">Pie Day order confirmed</h2><p className="mt-1">Exact charge: <strong>${money(confirmedOrder.total_amount ?? confirmedOrder.total ?? confirmedOrder.amount ?? total)}</strong>. This amount is included in {currentEmployee.display_name}&apos;s balance and the committee&apos;s pending Pie Day billing.</p></div></div>
          </section>
        )}

        {hasExistingOrder && <section className="mb-5 rounded-2xl border border-blue-300 bg-blue-50 p-4 text-blue-950 sm:p-5"><div className="flex items-start gap-3"><Pencil className="mt-0.5 h-5 w-5 shrink-0" /><div><h2 className="font-bold">Existing Pie Day order</h2><p className="mt-1">This card already has an order worth <strong>${money(existingTotal || pieDayTotal(items, quantities))}</strong>. Changing quantities replaces that order; review the duplicate warning before saving.</p><button type="button" disabled={!orderingOpen || saving} onClick={cancelOrder} className="mt-3 min-h-11 rounded-xl border border-red-300 bg-white px-4 font-bold text-red-700 hover:bg-red-50 disabled:opacity-50">Cancel this order</button></div></div></section>}
        {hasExistingOrder && ["needs_reconfirmation", "needs_update"].includes(existingOrder?.status) && <section role="status" className="mb-5 flex gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 sm:p-5"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0" /><p><strong>Bakery details changed.</strong> Please check the quantities and confirm this order again so the committee can finalize it.</p></section>}

        <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="mb-4 flex items-end justify-between gap-3"><div><h2 className="text-2xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>Bakery menu</h2><p className="mt-1 text-sm text-slate-600">Set a quantity for each pie or bakery item.</p></div><span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-bold text-amber-900">${money(total)} estimated</span></div>
          {items.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center text-slate-600">The bakery menu has not been published yet.</div> : <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{items.map((item) => { const quantity = Number(quantities[item.id] || 0); const unavailable = !item.available; return <article key={item.id} className={`rounded-2xl border p-4 ${unavailable ? "border-slate-200 bg-slate-50 opacity-60" : "border-amber-200 bg-white"}`}><div className="flex items-start justify-between gap-3"><div><h3 className="font-bold text-slate-900">{bakeryItemName(item)}</h3><p className="mt-1 text-lg font-extrabold text-amber-700">${money(bakeryItemPrice(item))} each</p>{item.description && <p className="mt-1 text-sm text-slate-600">{item.description}</p>}{item.max_quantity != null && <p className="mt-1 text-xs font-semibold text-slate-500">Limit {item.max_quantity}</p>}</div>{unavailable && <span className="rounded-full bg-slate-200 px-2 py-1 text-xs font-bold text-slate-600">Unavailable</span>}</div><div className="mt-4 flex items-center justify-between rounded-xl bg-amber-50 p-2"><button type="button" aria-label={`Decrease ${bakeryItemName(item)}`} disabled={!orderingOpen || unavailable || quantity <= 0} onClick={() => setQuantity(item, quantity - 1)} className="flex h-11 w-11 items-center justify-center rounded-lg bg-white text-slate-700 shadow-sm disabled:opacity-40"><Minus className="h-5 w-5" /></button><span className="text-2xl font-bold text-slate-900" aria-label={`${quantity} selected`}>{quantity}</span><button type="button" aria-label={`Increase ${bakeryItemName(item)}`} disabled={!orderingOpen || unavailable || (item.max_quantity != null && quantity >= Number(item.max_quantity))} onClick={() => setQuantity(item, quantity + 1)} className="flex h-11 w-11 items-center justify-center rounded-lg bg-amber-500 text-white shadow-sm disabled:opacity-40"><Plus className="h-5 w-5" /></button></div></article>; })}</div>}
          <div className="mt-5 flex flex-col gap-3 border-t border-slate-200 pt-5 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-slate-600"><strong className="text-slate-900">${money(total)}</strong> estimated Pie Day charge. The final amount is shown after confirmation.</p><button type="button" disabled={!selectedItems.length || !orderingOpen} onClick={reviewOrder} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-amber-600 px-6 font-bold text-white hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-50">Review Pie Day order <ChevronRight className="h-5 w-5" /></button></div>
        </section>

        <section className="mt-5 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="flex items-center gap-3"><ShoppingBag className="h-6 w-6 text-slate-700" /><div><h2 className="text-xl font-bold text-slate-900">Current Pie Day orders</h2><p className="text-sm text-slate-600">Shared-laptop view for orders already entered today.</p></div></div>
          {currentOrders.length === 0 ? <p className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">No other Pie Day orders have been entered yet.</p> : <div className="mt-4 space-y-2">{currentOrders.map((order, index) => { const employeeName = order.employee_name || order.employee?.display_name || order.name || "Employee"; const orderTotal = order.total_amount ?? order.total ?? order.amount; const isMine = String(order.employee_id || order.employee?.id) === String(currentEmployee.id); const needsAttention = pieDayOrderNeedsAttention(order); return <div key={order.id || order.order_id || `${employeeName}-${index}`} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-bold text-slate-900">{employeeName}{isMine ? " (this card)" : ""}</p><p className="text-sm text-slate-600">{order.status || "Submitted"} · ${money(orderTotal)}</p>{needsAttention && <p className="mt-1 text-xs font-bold text-amber-800">{pieDayOrderAttentionLabel(order)} after bakery changes</p>}</div>{isMine && orderingOpen && <button type="button" onClick={() => { setConfirmedOrder(null); setQuantities(orderQuantities(order)); setExistingOrder(order); scrollContainerRef.current?.scrollTo({ top: 0, behavior: "smooth" }); }} className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-blue-300 bg-white px-4 font-bold text-blue-800 hover:bg-blue-50"><Pencil className="h-4 w-4" /> Edit this order</button>}</div>; })}</div>}
        </section>
      </div>

      {reviewOpen && <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-4"><div role="dialog" aria-modal="true" aria-label="Review Pie Day order" className="max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-xl sm:rounded-3xl sm:p-6"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold uppercase tracking-[0.14em] text-amber-700">Final check</p><h2 className="text-2xl font-bold text-slate-900">Review Pie Day order</h2></div><button type="button" onClick={() => setReviewOpen(false)} aria-label="Close Pie Day review" className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"><X /></button></div>{duplicateWarning && <div className="mt-4 flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950"><CircleAlert className="mt-0.5 h-5 w-5 shrink-0" /><p><strong>This card already has a Pie Day order.</strong><br />Confirming replaces the previous quantities. The balance adjustment will use the new exact total.</p></div>}<div className="mt-4 space-y-2">{selectedItems.map((item) => <div key={item.id} className="flex justify-between gap-3 rounded-xl bg-slate-50 p-3"><span><strong>{quantities[item.id]}×</strong> {bakeryItemName(item)}</span><strong>${money(bakeryItemPrice(item) * quantities[item.id])}</strong></div>)}</div><div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-4 text-xl font-bold"><span>Exact Pie Day charge</span><span className="text-amber-700">${money(total)}</span></div><p className="mt-3 text-sm leading-5 text-slate-600">This amount will be added to the employee&apos;s balance and included in pending Pie Day billing. You can still edit quantities.</p><div className="mt-5 grid gap-3 sm:grid-cols-2"><button type="button" onClick={() => setReviewOpen(false)} className="min-h-14 rounded-2xl border-2 border-slate-300 font-bold text-slate-700">Edit quantities</button><button type="button" disabled={saving} onClick={submitOrder} className="min-h-14 rounded-2xl bg-amber-600 font-bold text-white disabled:opacity-50">{saving ? "Saving…" : hasExistingOrder ? "Replace and confirm" : "Confirm Pie Day order"}</button></div></div></div>}
    </main>
  );
};

export default PieDay;
