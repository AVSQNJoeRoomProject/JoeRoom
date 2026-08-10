import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, CircleAlert, Edit, Plus, RefreshCw, Save, Trash2, X, Download, History, Phone, Archive, FileSpreadsheet, Upload, Search } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  cancelPieDayReview,
  createPieDayMenuItem,
  createPieDayReview,
  deletePieDayMenuItem,
  permanentlyDeletePieDayMenuItem,
  finalizePieDay,
  getPieDayMenu,
  getPieDayOrders,
  getPieDayStatus,
  startPieDay,
  updatePieDayConfig,
  updatePieDayMenuItem,
  archivePieDayBakery,
  permanentlyDeletePieDayBakery,
  createPieDayBakery,
  createPieDayRefund,
  createPieDayOrderAdjustment,
  getPieDayBakeries,
  getPieDayHistory,
  importPieDayBakeries,
  previewPieDayBakeryImport,
  restartPieDay,
  updatePieDayBakery,
} from "../features/pieDay/pieDayApi";
import { bakeryItemName, bakeryItemPrice, normalisePieDayItems, money, pieDayOrderNeedsAttention, pieDayOrderAttentionLabel } from "../features/pieDay/pieDayUi";

const blankMenuItem = () => ({ name: "", description: "", price: "", available: true });
const blankNextEventDraft = () => ({ bakeryProfile: null, bakeryName: "", menu: [] });

// The old workbook JSX is retained behind an unreachable compatibility guard
// for already-open browser bundles. New reviews and finalizations never create
// or download a workbook; these no-op values keep that dead branch harmless.
const draftWorkbook = null;
const downloadDraft = () => null;
const downloadFinal = () => null;

const listFrom = (value, key) => (Array.isArray(value) ? value : value?.[key] || value?.orders || value?.items || []);
const firstNonEmptyArray = (...values) => values.find((value) => Array.isArray(value) && value.length > 0) || values.find((value) => Array.isArray(value)) || [];

const pieDayOrderItems = (order) => {
  if (Array.isArray(order?.items)) return order.items;
  if (Array.isArray(order?.order_items)) return order.order_items;
  return [];
};

const pieDayOrderItemName = (item) => item?.menu_item_name || item?.item_name || item?.name || "Pie Day item";

const pieDayOrderItemTotal = (item) => {
  if (item?.line_total != null) return item.line_total;
  if (item?.total != null) return item.total;
  return Number(item?.price || 0) * Number(item?.quantity || 0);
};

const pieDayEffectiveItems = (order) => Array.isArray(order?.current_lines) ? order.current_lines : pieDayOrderItems(order);

const PieDayIndividualOrder = ({ order, index, showAttention = false, onAdjust }) => {
  const items = pieDayEffectiveItems(order);
  const hasAdjustments = Array.isArray(order?.adjustments) && order.adjustments.length > 0;
  const total = order?.net_total ?? order?.current_total ?? order?.total_amount ?? order?.total ?? order?.amount;
  return (
    <details key={order?.id || order?.order_id || index} className="rounded-xl border border-slate-200 bg-white">
      <summary className="flex min-h-16 cursor-pointer list-none flex-col justify-center gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-bold text-slate-900">{order?.employee_name || order?.employee?.display_name || "Employee"}</p>
          <p className="text-sm text-slate-600">{order?.status || "Submitted"} · ${money(total)}{hasAdjustments ? " · corrected" : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {showAttention && (pieDayOrderNeedsAttention(order)
            ? <span className="w-fit rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">{pieDayOrderAttentionLabel(order)}</span>
            : <span className="w-fit rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">No changes</span>)}
          <span className="text-xs font-bold text-slate-500">Tap to view</span>
        </div>
      </summary>
      <div className="border-t border-slate-100 p-3">
        {hasAdjustments && <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">This order has an append-only correction. The original charge remains in the audit trail.</p>}
        {items.length ? (
          <div className="space-y-1 text-sm text-slate-600">
            {items.map((item, itemIndex) => (
              <div key={item?.menu_item_id || item?.item_id || `${pieDayOrderItemName(item)}-${itemIndex}`} className="flex justify-between gap-3">
                <span>{item?.quantity || 0} × {pieDayOrderItemName(item)}</span>
                <strong className="shrink-0 text-slate-700">${money(pieDayOrderItemTotal(item))}</strong>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-slate-500">No item details recorded.</p>}
        {onAdjust && <button type="button" onClick={(event) => { event.preventDefault(); onAdjust(order); }} className="mt-3 min-h-11 w-full rounded-xl border border-amber-300 px-3 text-sm font-bold text-amber-900 hover:bg-amber-50">Refund or adjust this order</button>}
      </div>
    </details>
  );
};

const PieDayAdmin = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const returnTarget = new URLSearchParams(location.search).get("return");
  const returnRoute = returnTarget === "employee-select" ? "/employee-select" : "/committee-dashboard";
  const [status, setStatus] = useState(null);
  const [eventId, setEventId] = useState(null);
  const [menu, setMenu] = useState([]);
  const [orders, setOrders] = useState([]);
  const [review, setReview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [bakeryName, setBakeryName] = useState("");
  const [menuItem, setMenuItem] = useState(null);
  const [bakeries, setBakeries] = useState([]);
  const [bakeryProfile, setBakeryProfile] = useState(null);
  const [history, setHistory] = useState([]);
  const [refund, setRefund] = useState({ employee_id: "", amount: "", reason: "" });
  const [refundReceipt, setRefundReceipt] = useState(null);
  const [orderAdjustment, setOrderAdjustment] = useState(null);
  const [orderAdjustmentReason, setOrderAdjustmentReason] = useState("");
  const [reviewTab, setReviewTab] = useState("aggregate");
  const [catalogueFile, setCatalogueFile] = useState(null);
  const [cataloguePreview, setCataloguePreview] = useState(null);
  const [catalogueInputKey, setCatalogueInputKey] = useState(0);
  const [nextEventDraft, setNextEventDraft] = useState(blankNextEventDraft);
  const [activePanel, setActivePanel] = useState("orders");
  const [menuQuery, setMenuQuery] = useState("");
  const [menuVisibility, setMenuVisibility] = useState("active");
  const finalized = review?.status === "finalized" || review?.finalized || status?.status === "finalized";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const statusResult = await getPieDayStatus().catch(() => null);
      const resolvedEventId = statusResult?.event?.id || statusResult?.id || null;
      setEventId(resolvedEventId);
      const [menuResult, ordersResult, reviewResult, bakeryResult, historyResult] = await Promise.all([
        getPieDayMenu(resolvedEventId).catch(() => []),
        getPieDayOrders(resolvedEventId).catch(() => []),
        Promise.resolve(null),
        getPieDayBakeries(true).catch(() => []),
        getPieDayHistory().catch(() => []),
      ]);
      setStatus(statusResult);
      setMenu(normalisePieDayItems(menuResult));
      setOrders(listFrom(ordersResult, "orders").filter((order) => order.status !== "cancelled"));
      setReview(statusResult?.review || reviewResult?.review || reviewResult);
      setBakeries(Array.isArray(bakeryResult) ? bakeryResult : bakeryResult?.items || []);
      setHistory(Array.isArray(historyResult) ? historyResult : historyResult?.items || []);
      setBakeryProfile(null);
      setBakeryName(statusResult?.bakery_name || statusResult?.bakery || "");
      if (statusResult?.status !== "finalized") setNextEventDraft(blankNextEventDraft());
      return true;
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not load Pie Day administration");
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const activeItems = useMemo(() => menu.filter((item) => item.available), [menu]);
  const visibleMenu = useMemo(() => {
    const query = menuQuery.trim().toLowerCase();
    return menu.filter((item) => {
      const matchesVisibility = menuVisibility === "all" || (menuVisibility === "active" ? item.available : !item.available);
      const matchesQuery = !query || bakeryItemName(item).toLowerCase().includes(query) || String(item.description || "").toLowerCase().includes(query);
      return matchesVisibility && matchesQuery;
    });
  }, [menu, menuQuery, menuVisibility]);
  const affectedOrders = useMemo(() => {
    return orders.filter((order) => pieDayOrderNeedsAttention(order));
  }, [orders]);

  const saveConfig = async (event) => {
    event.preventDefault();
    if (status?.status === "final_review") {
      toast.error("Cancel the current review before changing the bakery or menu.");
      return;
    }
    setBusy("config");
    try {
      const draftProfile = finalized ? nextEventDraft.bakeryProfile : bakeryProfile;
      const draftName = finalized ? nextEventDraft.bakeryName : bakeryName;
      const draftMenu = finalized ? nextEventDraft.menu : menu;
      const sameBakery = !finalized && status?.bakery_name && status.bakery_name.trim().toLowerCase() === draftName.trim().toLowerCase();
      const payload = { bakery_id: draftProfile?.id || (sameBakery ? status?.bakery_id || null : null), bakery_name: draftName.trim(), bakery_phone: draftProfile?.phone || "", bakery_address: draftProfile?.address || "", menu_items: draftMenu.map((item) => ({ id: item.id, name: item.name, description: item.description || "", price: Number(item.price), available: item.available !== false })) };
      if (status?.status === "not_started" || finalized) await startPieDay(payload);
      else if (!status?.id) await startPieDay(payload);
      else await updatePieDayConfig(payload);
      toast.success(finalized ? "Next Pie Day started" : "Pie Day bakery settings saved");
      await load();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not save bakery settings");
    } finally { setBusy(""); }
  };

  const chooseBakeryProfile = (profile) => {
    if (profile.active === false) {
      toast.error("This bakery is archived. Restore it before selecting it.");
      return;
    }
    const profileMenu = normalisePieDayItems(profile.menu_items || []);
    if (finalized) {
      setNextEventDraft({ bakeryProfile: profile, bakeryName: profile.name, menu: profileMenu });
      return;
    }
    setBakeryProfile(profile);
    setBakeryName(profile.name);
    setMenu(profileMenu);
  };

  const saveBakeryProfile = async () => {
    if (!bakeryProfile?.name?.trim()) return;
    setBusy("bakery");
    try {
      const payload = { name: bakeryProfile.name.trim(), phone: bakeryProfile.phone || "", address: bakeryProfile.address || "", active: bakeryProfile.active !== false, menu_items: (bakeryProfile.menu_items || menu).map((item) => ({ id: item.id, name: item.name, description: item.description || "", price: Number(item.price), available: item.available !== false })) };
      const saved = bakeryProfile.id ? await updatePieDayBakery(bakeryProfile.id, payload) : await createPieDayBakery(payload);
      setBakeries((current) => [...current.filter((item) => item.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name)));
      setBakeryProfile(saved);
      toast.success("Bakery profile saved");
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not save bakery profile");
    } finally { setBusy(""); }
  };

  const previewCatalogue = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setCatalogueFile(file);
    setBusy("catalogue-preview");
    try {
      const preview = await previewPieDayBakeryImport(file);
      setCataloguePreview(preview);
      toast.success(`Found ${preview.bakeries?.length || 0} bakery profiles`);
    } catch (error) {
      setCataloguePreview(null);
      toast.error(error.response?.data?.detail || "Could not read the bakery workbook");
    } finally { setBusy(""); }
  };

  const importCatalogue = async () => {
    if (!catalogueFile) return;
    setBusy("catalogue-import");
    try {
      const result = await importPieDayBakeries(catalogueFile);
      setCataloguePreview(null);
      setCatalogueFile(null);
      setCatalogueInputKey((current) => current + 1);
      toast.success(`Imported ${result.created_count || 0} new and updated ${result.updated_count || 0} bakery profiles`);
      await load();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not import the bakery workbook");
    } finally { setBusy(""); }
  };

  const archiveBakery = async (profile) => {
    if (!window.confirm(`Archive ${profile.name}? It will remain in history but cannot be selected for a new Pie Day.`)) return;
    setBusy(`archive-${profile.id}`);
    try {
      await archivePieDayBakery(profile.id);
      setBakeries((current) => current.filter((item) => item.id !== profile.id));
      if (bakeryProfile?.id === profile.id) setBakeryProfile(null);
      toast.success("Bakery archived");
    } catch (error) { toast.error(error.response?.data?.detail || "Could not archive bakery"); }
    finally { setBusy(""); }
  };

  const restoreBakery = async (profile) => {
    if (!window.confirm(`Restore ${profile.name}? It will be available for a future Pie Day.`)) return;
    setBusy(`restore-${profile.id}`);
    try {
      const restored = await updatePieDayBakery(profile.id, { active: true });
      setBakeries((current) => [...current.filter((item) => item.id !== restored.id), restored].sort((a, b) => a.name.localeCompare(b.name)));
      toast.success("Bakery restored and ready to use");
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not restore bakery");
    } finally { setBusy(""); }
  };

  const permanentlyRemoveBakery = async (profile) => {
    if (profile.active !== false) {
      toast.error("Archive the bakery before permanently removing it.");
      return;
    }
    if (!window.confirm(`Permanently remove ${profile.name}? This cannot be undone.`)) return;
    if (!window.confirm(`Final check: remove ${profile.name} from the saved bakeries list?`)) return;
    setBusy(`remove-bakery-${profile.id}`);
    try {
      await permanentlyDeletePieDayBakery(profile.id);
      setBakeries((current) => current.filter((item) => item.id !== profile.id));
      if (bakeryProfile?.id === profile.id) setBakeryProfile(null);
      toast.success("Bakery permanently removed");
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not permanently remove bakery");
    } finally { setBusy(""); }
  };

  const recordRefund = async (event) => {
    event.preventDefault();
    if (!eventId || !refund.employee_id || !refund.amount || !refund.reason.trim()) return;
    setBusy("refund");
    let response;
    try {
      response = await createPieDayRefund(eventId, { employee_id: refund.employee_id, amount: Number(refund.amount), reason: refund.reason.trim() });
    } catch (error) {
      // A failed POST means no refund was recorded. Keep the form available so
      // staff can correct the request and retry.
      toast.error(error.response?.data?.detail || "Could not record the refund");
      setBusy("");
      return;
    }
    setRefund({ employee_id: "", amount: "", reason: "" });
    setRefundReceipt(response?.credit_preview || response || null);
    const refreshed = await load();
    if (refreshed) toast.success("Pie Day refund recorded and totals refreshed");
    else toast.warning("Pie Day refund recorded, but totals could not be refreshed. Tap Refresh to verify.");
    setBusy("");
  };

  const openOrderAdjustment = (historyEventId, order) => {
    const originalItems = pieDayOrderItems(order);
    const currentItems = pieDayEffectiveItems(order);
    const originalById = new Map(originalItems.map((item) => [String(item?.menu_item_id || item?.item_id || item?.id), item]));
    const lines = originalItems.map((originalItem) => {
      const itemId = String(originalItem?.menu_item_id || originalItem?.item_id || originalItem?.id || "");
      const currentItem = currentItems.find((item) => String(item?.menu_item_id || item?.item_id || item?.id || "") === itemId) || originalItem;
      const unitPrice = Number(currentItem?.unit_price ?? currentItem?.price_at_time ?? currentItem?.price ?? 0);
      return {
        menu_item_id: itemId,
        menu_item_name: pieDayOrderItemName(originalItem),
        original_quantity: Number(originalItem?.quantity || 0),
        quantity: Number(currentItem?.quantity || 0),
        unit_price: Number.isFinite(unitPrice) ? unitPrice : 0,
      };
    }).filter((line) => line.menu_item_id && originalById.has(line.menu_item_id));
    setOrderAdjustment({
      eventId: historyEventId,
      orderId: order?.id || order?.order_id,
      employeeName: order?.employee_name || order?.employee?.display_name || "Employee",
      currentTotal: Number(order?.net_total ?? order?.current_total ?? order?.total_amount ?? order?.total ?? order?.amount ?? 0),
      lines,
      requestId: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
    });
    setOrderAdjustmentReason("");
  };

  const orderAdjustmentTotal = orderAdjustment
    ? orderAdjustment.lines.reduce((total, line) => total + (Number(line.unit_price) || 0) * (Number(line.quantity) || 0), 0)
    : 0;
  const orderAdjustmentDelta = orderAdjustment ? Number((orderAdjustmentTotal - orderAdjustment.currentTotal).toFixed(2)) : 0;

  const submitOrderAdjustment = async (event) => {
    event.preventDefault();
    if (!orderAdjustment || !orderAdjustment.orderId || orderAdjustmentDelta === 0 || orderAdjustmentReason.trim().length < 3) return;
    setBusy("order-adjustment");
    try {
      const response = await createPieDayOrderAdjustment(orderAdjustment.eventId, orderAdjustment.orderId, {
        request_id: orderAdjustment.requestId,
        reason: orderAdjustmentReason.trim(),
        lines: orderAdjustment.lines.map((line) => ({ menu_item_id: line.menu_item_id, quantity: Number(line.quantity) || 0, unit_price: Number(line.unit_price) || 0 })),
      });
      setOrderAdjustment(null);
      setOrderAdjustmentReason("");
      setRefundReceipt(response?.credit_preview || response || null);
      const refreshed = await load();
      if (refreshed) toast.success(orderAdjustmentDelta < 0 ? "Pie Day refund recorded" : "Pie Day additional charge recorded");
      else toast.warning("Correction recorded, but totals could not be refreshed. Tap Refresh to verify.");
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not correct this Pie Day order");
    } finally { setBusy(""); }
  };

  const restartEvent = async () => {
    if (!eventId || !window.confirm("Cancel this Pie Day event and start a replacement? Existing orders will be cancelled and their reserved balance amounts released.")) return;
    setBusy("restart");
    try {
      await restartPieDay(eventId);
      toast.success("Replacement Pie Day event created. Choose the new bakery to reopen ordering.");
      await load();
    } catch (error) { toast.error(error.response?.data?.detail || "Could not restart Pie Day"); }
    finally { setBusy(""); }
  };

  const saveMenuItem = async (event) => {
    event.preventDefault();
    if (status?.status === "final_review" || status?.status === "finalized") {
      toast.error("Cancel the current review before changing the menu.");
      return;
    }
    if (!menuItem?.name.trim() || !menuItem?.price) return;
    setBusy("menu");
    const payload = { id: menuItem.id, name: menuItem.name.trim(), description: menuItem.description || "", price: Number(menuItem.price), available: menuItem.available !== false && menuItem.active !== false };
    try {
      if (!eventId) {
        toast.error("Save bakery settings first to open a Pie Day event");
        return;
      }
      if (menuItem.id) await updatePieDayMenuItem(eventId, menuItem.id, payload);
      else await createPieDayMenuItem(eventId, payload);
      toast.success(menuItem.id ? "Bakery item updated" : "Bakery item added");
      setMenuItem(null);
      await load();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not save bakery item");
    } finally { setBusy(""); }
  };

  const removeMenuItem = async (item) => {
    if (status?.status === "final_review" || status?.status === "finalized") {
      toast.error("Cancel the current review before changing the menu.");
      return;
    }
    if (!window.confirm(`Archive ${bakeryItemName(item)} from the Pie Day menu?`)) return;
    setBusy(`delete-${item.id}`);
    try {
      await deletePieDayMenuItem(eventId, item.id);
      toast.success("Bakery item archived");
      await load();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not archive bakery item");
    } finally { setBusy(""); }
  };

  const permanentlyRemoveMenuItem = async (item) => {
    if (item.available) {
      toast.error("Archive the Pie Day item before permanently removing it.");
      return;
    }
    if (!window.confirm(`Permanently remove ${bakeryItemName(item)}? This cannot be undone.`)) return;
    if (!window.confirm(`Final check: remove ${bakeryItemName(item)} from this Pie Day menu?`)) return;
    setBusy(`remove-menu-${item.id}`);
    try {
      await permanentlyDeletePieDayMenuItem(eventId, item.id);
      toast.success("Pie Day item permanently removed");
      await load();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not permanently remove Pie Day item");
    } finally { setBusy(""); }
  };

  const generateReview = async () => {
    setBusy("review");
    try {
      if (!eventId) {
        toast.error("Open a Pie Day event before generating a review");
        return;
      }
      const response = await createPieDayReview(eventId);
      toast.success("Pie Day review generated");
      await load();
      setReview(response?.review ? { ...response.review, status: response.status } : response);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not generate Pie Day review");
    } finally { setBusy(""); }
  };

  const cancelReview = async () => {
    if (!window.confirm("Cancel the current Pie Day review? Orders will remain saved and can be reviewed again.")) return;
    setBusy("cancel");
    try {
      await cancelPieDayReview(eventId);
      setReview(null);
      toast.success("Pie Day review cancelled");
      await load();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not cancel the review");
    } finally { setBusy(""); }
  };

  const finalize = async () => {
    if (!review) return;
    if (affectedOrders.length && !window.confirm(`${affectedOrders.length} order${affectedOrders.length === 1 ? " needs" : "s need"} reconfirmation. Finalize only after the affected employees have confirmed.`)) return;
    if (!window.confirm("Finalize this Pie Day review? Final totals and balance adjustments will be recorded.")) return;
    setBusy("finalize");
    try {
      const response = await finalizePieDay(eventId);
      toast.success("Pie Day finalized");
      await load();
      setReview(response?.review ? { ...response.review, status: response.status } : { ...(response || {}), status: "finalized", finalized: true });
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not finalize Pie Day");
    } finally { setBusy(""); }
  };

  if (loading) return <div className="flex h-dvh items-center justify-center bg-slate-50 text-lg font-semibold text-slate-600">Loading Pie Day administration…</div>;

  const reviewLocked = status?.status === "final_review";
  const lifecycleReadOnly = finalized || reviewLocked;
  const historyOnly = finalized;
  const lifecycleLabel = finalized ? "Finalized history" : reviewLocked ? "Final review" : status?.status === "active" ? "Ordering open" : "Ready to start";
  const lifecycleMessage = finalized
    ? "This event is complete and immutable. Use the separate Start next Pie Day form to create the next event."
    : reviewLocked
      ? "Ordering and setup edits are paused while the committee checks the generated sheet."
      : status?.status === "active"
        ? "Employees can submit or update orders until the committee generates a review."
        : "Choose a bakery and menu to open the next Pie Day event.";
  const activeBakeries = bakeries.filter((profile) => profile.active !== false);
  const archivedBakeries = bakeries.filter((profile) => profile.active === false);
  const selectedBakeryProfile = finalized
    ? nextEventDraft.bakeryProfile
    : bakeryProfile || activeBakeries.find((profile) => profile.id === status?.bakery_id) || null;
  const aggregateSnapshot = review?.aggregate_snapshot || status?.aggregate_snapshot || {
    item_totals: review?.item_totals || status?.item_totals_snapshot || [],
    employee_totals: review?.employee_totals || status?.employee_totals_snapshot || [],
    gross_total: review?.gross_total ?? status?.gross_total ?? 0,
    order_count: review?.order_count ?? orders.length,
  };
  const snapshotOrders = firstNonEmptyArray(review?.individual_snapshot, review?.orders, status?.individual_snapshot, status?.order_snapshot, orders);
  return (
    <main className="h-dvh min-h-0 overflow-y-auto overscroll-contain bg-slate-100 p-4 sm:p-6 [touch-action:pan-y]">
      <div className="mx-auto max-w-7xl pb-10">
        <button type="button" data-testid="pie-day-admin-back-btn" onClick={() => navigate(returnRoute)} className="mb-5 flex min-h-11 items-center gap-2 font-semibold text-slate-600 hover:text-slate-900"><ArrowLeft className="h-5 w-5" /> {returnRoute === "/employee-select" ? "Back to Employee selection" : "Back to Committee centre"}</button>
        <header className="mb-6 flex flex-col gap-4 rounded-3xl border border-amber-200 bg-amber-50 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6"><div><p className="text-sm font-bold uppercase tracking-[0.16em] text-amber-800">Committee workflow</p><h1 className="mt-1 text-3xl font-bold text-slate-900 sm:text-4xl" style={{ fontFamily: "Outfit" }}>Pie Day bakery</h1><p className="mt-2 max-w-3xl text-slate-700">Set the bakery and menu, review Pie Day orders, then finalize the exact charges. Affected orders are highlighted for employee reconfirmation.</p></div><button type="button" onClick={load} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-amber-300 bg-white px-4 font-bold text-amber-900 hover:bg-amber-100"><RefreshCw className="h-4 w-4" /> Refresh</button></header>

        <section data-testid="pie-day-lifecycle" className={`mb-6 rounded-2xl border p-4 shadow-sm ${finalized ? "border-emerald-300 bg-emerald-50" : reviewLocked ? "border-blue-300 bg-blue-50" : "border-slate-200 bg-white"}`}><div className="flex items-start gap-3"><span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/80 text-slate-700"><CircleAlert className="h-5 w-5" /></span><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-600">Current lifecycle</p><h2 className="mt-1 text-xl font-bold text-slate-900">{lifecycleLabel}</h2><p className="mt-1 text-sm text-slate-700">{lifecycleMessage}</p></div></div></section>

        <nav aria-label="Pie Day admin sections" className="sticky top-0 z-20 mb-6 grid grid-cols-3 gap-2 rounded-2xl border border-slate-200 bg-white/95 p-2 shadow-sm backdrop-blur">
          {[['orders', 'Orders', orders.length], ['bakery', 'Bakery & menu', activeItems.length], ['history', 'History & refunds', history.length]].map(([panel, label, count]) => <button key={panel} type="button" aria-selected={activePanel === panel} onClick={() => setActivePanel(panel)} className={`min-h-12 rounded-xl px-3 text-sm font-bold transition sm:text-base ${activePanel === panel ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}>{label}<span className={`ml-1.5 text-xs ${activePanel === panel ? 'text-slate-200' : 'text-slate-400'}`}>{count}</span></button>)}
        </nav>

        {activePanel === "orders" && false && <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Pie Day order review</p><h2 className="mt-1 text-2xl font-bold text-slate-900">{orders.length} current order{orders.length === 1 ? "" : "s"}</h2><p className="mt-1 text-sm text-slate-600">{finalized ? "Finalized totals are read-only." : reviewLocked ? "Review is open; ordering and setup edits are paused." : "Review every card before generating the final sheet."}</p></div>{affectedOrders.length > 0 && <span className="rounded-full bg-amber-100 px-3 py-2 text-xs font-bold text-amber-900">{affectedOrders.length} need attention</span>}</div>
          <div className="mt-5 space-y-2">{orders.length ? orders.map((order, index) => <div key={order.id || order.order_id || index} className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-bold text-slate-900">{order.employee_name || order.employee?.display_name || "Employee"}</p><p className="text-sm text-slate-600">{order.status || "Submitted"} · ${money(order.total_amount ?? order.total ?? order.amount)}</p></div>{pieDayOrderNeedsAttention(order) ? <span className="w-fit rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">{pieDayOrderAttentionLabel(order)}</span> : <span className="w-fit rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">No changes</span>}</div>) : <p className="rounded-2xl bg-slate-50 p-5 text-sm text-slate-600">No current Pie Day orders.</p>}</div>
          {review && <div className={`mt-5 rounded-2xl border p-4 ${finalized ? "border-emerald-300 bg-emerald-50" : "border-blue-300 bg-blue-50"}`}><div className="flex items-start gap-3">{finalized ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" /> : <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />}<div><p className="font-bold text-slate-900">{finalized ? "Pie Day finalized" : "Pie Day sheet ready"}</p><p className="mt-1 text-sm text-slate-700">{review.message || `${review.order_count ?? orders.length} order${(review.order_count ?? orders.length) === 1 ? "" : "s"} reviewed.`}</p></div></div><div className="mt-4 grid gap-2 sm:grid-cols-3"><div className="rounded-xl bg-white/80 p-3"><span className="block text-xs font-semibold uppercase text-slate-500">Gross total</span><strong className="mt-1 block text-xl text-slate-900">${money(review.gross_total)}</strong></div><div className="rounded-xl bg-white/80 p-3"><span className="block text-xs font-semibold uppercase text-slate-500">Orders</span><strong className="mt-1 block text-xl text-slate-900">{review.orders?.length ?? orders.length}</strong></div><div className="rounded-xl bg-white/80 p-3"><span className="block text-xs font-semibold uppercase text-slate-500">Employees</span><strong className="mt-1 block text-xl text-slate-900">{review.employee_totals?.length ?? 0}</strong></div></div></div>}
          <div className="sticky bottom-3 z-10 mt-6 flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur">
            {finalized ? <button type="button" onClick={downloadFinal} className="min-h-12 flex-1 rounded-xl border border-emerald-300 bg-emerald-50 px-4 font-bold text-emerald-900 hover:bg-emerald-100"><Download className="mr-2 inline h-5 w-5" /> Download final workbook</button> : review ? <><button type="button" disabled={busy === "cancel"} onClick={cancelReview} className="min-h-12 rounded-xl border border-slate-300 px-4 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{busy === "cancel" ? "Cancelling…" : "Cancel review"}</button>{draftWorkbook && <button type="button" onClick={downloadDraft} className="min-h-12 rounded-xl border border-blue-300 px-4 font-bold text-blue-900 hover:bg-blue-50"><Download className="mr-2 inline h-5 w-5" /> Draft sheet</button>}<button type="button" disabled={busy === "finalize"} onClick={finalize} className="min-h-12 flex-1 rounded-xl bg-emerald-600 px-4 font-bold text-white hover:bg-emerald-700 disabled:opacity-50">{busy === "finalize" ? "Finalizing…" : "Finalize Pie Day"}</button></> : <button type="button" disabled={busy === "review" || !eventId} onClick={generateReview} className="min-h-12 w-full rounded-xl bg-amber-600 px-4 font-bold text-white hover:bg-amber-700 disabled:opacity-50">{busy === "review" ? "Generating sheet…" : "Generate Pie Day sheet"}</button>}
          </div>
        </section>}

        {activePanel === "orders" && <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Pie Day order review</p><h2 className="mt-1 text-2xl font-bold text-slate-900">{orders.length} current order{orders.length === 1 ? "" : "s"}</h2><p className="mt-1 text-sm text-slate-600">{finalized ? "Finalized totals are read-only." : reviewLocked ? "Review is open; ordering and setup edits are paused." : "Review every card before generating the Pie Day review."}</p></div>{affectedOrders.length > 0 && <span className="rounded-full bg-amber-100 px-3 py-2 text-xs font-bold text-amber-900">{affectedOrders.length} need attention</span>}</div>
          {(review || finalized) ? (
            <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <div role="tablist" aria-label="Pie Day review views" className="grid grid-cols-2 gap-2">
                <button type="button" role="tab" data-testid="pie-day-review-aggregate-tab" aria-selected={reviewTab === "aggregate"} onClick={() => setReviewTab("aggregate")} className={`min-h-11 rounded-xl px-3 text-sm font-bold ${reviewTab === "aggregate" ? "bg-slate-800 text-white" : "bg-white text-slate-600 hover:bg-slate-100"}`}>Aggregate review</button>
                <button type="button" role="tab" data-testid="pie-day-review-individual-tab" aria-selected={reviewTab === "individual"} onClick={() => setReviewTab("individual")} className={`min-h-11 rounded-xl px-3 text-sm font-bold ${reviewTab === "individual" ? "bg-slate-800 text-white" : "bg-white text-slate-600 hover:bg-slate-100"}`}>Individual orders</button>
              </div>
              {reviewTab === "aggregate" ? (
                <div data-testid="pie-day-review-aggregate" className="mt-4">
                  <div className="rounded-2xl bg-white p-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <h3 className="font-bold text-slate-900">Items to order</h3>
                        <p className="mt-1 text-sm text-slate-600">Combined quantities and prices for the bakery phone order.</p>
                      </div>
                      <div className="text-left sm:text-right"><span className="block text-xs font-bold uppercase tracking-wide text-slate-500">Combined total</span><strong className="mt-1 block text-2xl text-slate-900">${money(aggregateSnapshot.gross_total)}</strong></div>
                    </div>
                    <div className="mt-3 space-y-2">
                      {(aggregateSnapshot.item_totals || []).length ? (aggregateSnapshot.item_totals || []).map((row) => <div key={row.menu_item_id || row.item_name} className="flex justify-between gap-3 border-b border-slate-100 py-2 text-sm"><span>{row.quantity} × {row.item_name}</span><strong className="shrink-0 text-slate-700">${money(row.total)}</strong></div>) : <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">No items to order.</p>}
                    </div>
                    <div className="mt-3 flex justify-between border-t border-slate-200 pt-3 text-base font-extrabold text-slate-900"><span>Combined total</span><span>${money(aggregateSnapshot.gross_total)}</span></div>
                  </div>
                </div>
              ) : (
                <div data-testid="pie-day-review-individual" className="mt-4 space-y-2">
                  {snapshotOrders.length ? snapshotOrders.map((order, index) => <PieDayIndividualOrder key={order.id || order.order_id || index} order={order} index={index} showAttention />) : <p className="rounded-xl bg-white p-4 text-sm text-slate-600">No individual Pie Day orders.</p>}
                </div>
              )}
            </div>
          ) : (
            <div className="mt-5 space-y-2">{orders.length ? orders.map((order, index) => <div key={order.id || order.order_id || index} className="flex flex-col gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-bold text-slate-900">{order.employee_name || order.employee?.display_name || "Employee"}</p><p className="text-sm text-slate-600">{order.status || "Submitted"} · ${money(order.total_amount ?? order.total ?? order.amount)}</p></div>{pieDayOrderNeedsAttention(order) ? <span className="w-fit rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">{pieDayOrderAttentionLabel(order)}</span> : <span className="w-fit rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">No changes</span>}</div>) : <p className="rounded-2xl bg-slate-50 p-5 text-sm text-slate-600">No current Pie Day orders.</p>}</div>
          )}
          {review && <div className={`mt-5 rounded-2xl border p-4 ${finalized ? "border-emerald-300 bg-emerald-50" : "border-blue-300 bg-blue-50"}`}><div className="flex items-start gap-3">{finalized ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" /> : <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />}<div><p className="font-bold text-slate-900">{finalized ? "Pie Day finalized" : "Pie Day review ready"}</p><p className="mt-1 text-sm text-slate-700">{review.message || `${review.order_count ?? orders.length} order${(review.order_count ?? orders.length) === 1 ? "" : "s"} reviewed.`}</p></div></div></div>}
          {review && !finalized && <section data-testid="pie-day-review-instructions" className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4"><div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-amber-800">Before you finalize</p><h3 className="mt-1 text-lg font-bold text-slate-900">Confirm the bakery order</h3><ol className="mt-3 space-y-2 text-sm text-slate-700"><li><span className="font-bold text-amber-900">1.</span> Check the combined item quantities and prices above.</li><li><span className="font-bold text-amber-900">2.</span> Call the bakery to confirm availability, prices, and pickup time.</li><li><span className="font-bold text-amber-900">3.</span> If anything changed, choose <strong>Cancel review</strong>, amend the orders or menu, and generate a new review.</li><li><span className="font-bold text-amber-900">4.</span> Once the bakery confirms, arrange pickup and choose <strong>Finalize Pie Day</strong>.</li></ol></div><div className="min-w-0 rounded-xl border border-amber-200 bg-white/80 p-3 lg:w-64"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Bakery contact</p><p className="mt-1 font-bold text-slate-900">{status?.bakery_name || selectedBakeryProfile?.name || "Selected bakery"}</p>{(status?.bakery_phone || selectedBakeryProfile?.phone) ? <a className="mt-1 inline-flex min-h-10 items-center gap-2 font-bold text-blue-700 underline decoration-2 underline-offset-2" href={`tel:${status?.bakery_phone || selectedBakeryProfile?.phone}`}><Phone className="h-4 w-4" /> {status?.bakery_phone || selectedBakeryProfile?.phone}</a> : <p className="mt-1 text-sm text-slate-600">No phone recorded in the bakery profile.</p>}</div></div></section>}
          {!finalized && <div className="sticky bottom-3 z-10 mt-6 flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-lg backdrop-blur">
            {review ? <><button type="button" disabled={busy === "cancel"} onClick={cancelReview} className="min-h-12 rounded-xl border border-slate-300 px-4 font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{busy === "cancel" ? "Cancelling…" : "Cancel review"}</button><button type="button" disabled={busy === "finalize"} onClick={finalize} className="min-h-12 flex-1 rounded-xl bg-emerald-600 px-4 font-bold text-white hover:bg-emerald-700 disabled:opacity-50">{busy === "finalize" ? "Finalizing…" : "Finalize Pie Day"}</button></> : <button type="button" disabled={busy === "review" || !eventId} onClick={generateReview} className="min-h-12 w-full rounded-xl bg-amber-600 px-4 font-bold text-white hover:bg-amber-700 disabled:opacity-50">{busy === "review" ? "Generating Pie Day Review…" : "Generate Pie Day Review"}</button>}
          </div>}
        </section>}

        {activePanel === "bakery" && <>
          <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"><div className="flex items-start gap-3"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800"><Phone className="h-5 w-5" /></div><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Bakery profile</p><h2 className="mt-1 text-2xl font-bold text-slate-900">Choose the bakery</h2><p className="mt-1 text-sm text-slate-600">Selecting a saved profile loads its reusable menu into the event draft.</p></div></div><label className="mt-5 block"><span className="text-sm font-bold text-slate-700">Saved active bakeries</span><select value={selectedBakeryProfile?.id || ""} onChange={(event) => { const profile = activeBakeries.find((item) => item.id === event.target.value); if (profile) chooseBakeryProfile(profile); }} disabled={reviewLocked} className="touch-select mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base disabled:opacity-60"><option value="">Choose a saved bakery…</option>{activeBakeries.map((profile) => <option key={profile.id} value={profile.id}>{profile.name} · {(profile.menu_items || []).length} items</option>)}</select></label>{selectedBakeryProfile && <div className="mt-3 flex flex-col gap-3 rounded-2xl bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-bold text-slate-900">{selectedBakeryProfile.name}</p><p className="text-sm text-slate-600">{selectedBakeryProfile.phone || "No phone"} · {selectedBakeryProfile.address || "No address"}</p><p className="mt-1 text-xs font-semibold text-slate-500">{(selectedBakeryProfile.menu_items || []).length} saved menu items</p></div><div className="flex flex-wrap gap-2"><button type="button" disabled={lifecycleReadOnly} onClick={() => setBakeryProfile({ ...selectedBakeryProfile, menu_items: [...(selectedBakeryProfile.menu_items || [])] })} className="min-h-11 rounded-xl border border-slate-300 px-3 text-sm font-bold text-slate-700 hover:bg-white disabled:opacity-50"><Edit className="mr-1 inline h-4 w-4" /> Edit profile</button><button type="button" disabled={lifecycleReadOnly} onClick={() => archiveBakery(selectedBakeryProfile)} className="min-h-11 rounded-xl border border-red-200 px-3 text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"><Archive className="mr-1 inline h-4 w-4" /> Archive</button></div></div>}{archivedBakeries.length > 0 && <details className="mt-4 rounded-2xl border border-slate-200"><summary className="cursor-pointer list-none px-4 py-3 text-sm font-bold text-slate-700">Archived bakery profiles ({archivedBakeries.length})</summary><div className="space-y-2 border-t border-slate-200 p-4">{archivedBakeries.map((profile) => <div key={profile.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3"><span className="font-semibold text-slate-700">{profile.name}</span><div className="flex gap-2"><button type="button" disabled={lifecycleReadOnly} onClick={() => restoreBakery(profile)} className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm font-bold text-slate-700 disabled:opacity-50">Restore</button><button type="button" disabled={lifecycleReadOnly} onClick={() => permanentlyRemoveBakery(profile)} className="min-h-10 rounded-lg border border-red-200 px-3 text-sm font-bold text-red-700 disabled:opacity-50">Remove</button></div></div>)}</div></details>}{!lifecycleReadOnly && !bakeryProfile && <button type="button" onClick={() => setBakeryProfile({ name: "", phone: "", address: "", active: true, menu_items: [] })} className="mt-4 min-h-11 rounded-xl border border-amber-300 px-4 font-bold text-amber-900 hover:bg-amber-50"><Plus className="mr-1 inline h-4 w-4" /> Add bakery profile</button>}{!lifecycleReadOnly && bakeryProfile && <form onSubmit={(event) => { event.preventDefault(); saveBakeryProfile(); }} className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4"><div className="flex items-center justify-between gap-3"><h3 className="font-bold text-slate-900">{bakeryProfile.id ? "Edit bakery profile" : "Add bakery profile"}</h3><button type="button" onClick={() => setBakeryProfile(null)} className="min-h-10 rounded-xl px-3 font-bold text-slate-600 hover:bg-white">Cancel</button></div><div className="mt-3 grid gap-3 sm:grid-cols-3"><label><span className="text-sm font-bold text-slate-700">Name</span><input required value={bakeryProfile.name || ""} onChange={(event) => setBakeryProfile((current) => ({ ...current, name: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3" /></label><label><span className="text-sm font-bold text-slate-700">Phone</span><input value={bakeryProfile.phone || ""} onChange={(event) => setBakeryProfile((current) => ({ ...current, phone: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3" /></label><label><span className="text-sm font-bold text-slate-700">Address</span><input value={bakeryProfile.address || ""} onChange={(event) => setBakeryProfile((current) => ({ ...current, address: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3" /></label></div><button type="submit" disabled={busy === "bakery"} className="mt-4 min-h-11 rounded-xl bg-amber-700 px-4 font-bold text-white disabled:opacity-50">{busy === "bakery" ? "Saving…" : "Save bakery profile"}</button></form>}</section>

          {!lifecycleReadOnly && <form onSubmit={saveConfig} className="mb-6 rounded-3xl border border-blue-200 bg-blue-50 p-4 shadow-sm sm:p-6"><div className="flex items-start gap-3"><Save className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" /><div><h2 className="text-xl font-bold text-blue-950">{status?.status === "active" ? "Update this Pie Day" : "Open this Pie Day"}</h2><p className="mt-1 text-sm text-blue-900">Choose a saved bakery above or enter a one-off name, then save the menu below.</p></div></div><div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"><label><span className="text-sm font-bold text-slate-700">Bakery name</span><input required value={bakeryName} onChange={(event) => { setBakeryName(event.target.value); setBakeryProfile(null); }} placeholder="e.g. Central Bakery" className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3" /></label><button type="submit" disabled={busy === "config"} className="min-h-12 rounded-xl bg-blue-600 px-5 font-bold text-white disabled:opacity-50">{busy === "config" ? "Saving…" : status?.status === "active" ? "Save bakery settings" : "Open Pie Day"}</button></div>{status?.id && status.status !== "finalized" && <button type="button" onClick={restartEvent} disabled={busy === "restart"} className="mt-3 min-h-11 rounded-xl border border-red-200 px-4 font-bold text-red-700 disabled:opacity-50">{busy === "restart" ? "Restarting…" : "Cancel and choose a different bakery"}</button>}</form>}

          {finalized && <form onSubmit={saveConfig} className="mb-6 rounded-3xl border border-blue-200 bg-blue-50 p-4 shadow-sm sm:p-6"><div className="flex items-start gap-3"><Plus className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" /><div><h2 className="text-xl font-bold text-blue-950">Start the next Pie Day</h2><p className="mt-1 text-sm text-blue-900">The finalized event stays read-only. Choose an active saved bakery above to load its menu into the next-event draft.</p></div></div><div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"><label><span className="text-sm font-bold text-slate-700">Next bakery name</span><input required value={nextEventDraft.bakeryName} onChange={(event) => setNextEventDraft((current) => ({ ...current, bakeryName: event.target.value, bakeryProfile: null }))} placeholder="Choose a saved bakery above" className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3" /></label><button type="submit" disabled={busy === "config" || !nextEventDraft.menu.length} className="min-h-12 rounded-xl bg-blue-600 px-5 font-bold text-white disabled:opacity-50">{busy === "config" ? "Starting…" : "Start next Pie Day"}</button></div><p className="mt-3 text-sm font-semibold text-blue-900">{nextEventDraft.bakeryProfile ? `${nextEventDraft.menu.length} menu item${nextEventDraft.menu.length === 1 ? "" : "s"} loaded from ${nextEventDraft.bakeryProfile.name}.` : "Select an active saved bakery above to load its menu."}</p></form>}

          <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Bakery menu</p><h2 className="mt-1 text-2xl font-bold text-slate-900">{menu.length} menu item{menu.length === 1 ? "" : "s"}</h2></div><button type="button" disabled={lifecycleReadOnly} onClick={() => setMenuItem(blankMenuItem())} className="min-h-11 rounded-xl bg-emerald-600 px-4 font-bold text-white disabled:opacity-50"><Plus className="mr-1 inline h-5 w-5" /> Add item</button></div><div className="mt-4 grid gap-3 sm:grid-cols-[1fr_170px]"><label className="relative"><Search className="pointer-events-none absolute left-3 top-3.5 h-5 w-5 text-slate-400" /><input value={menuQuery} onChange={(event) => setMenuQuery(event.target.value)} placeholder="Search menu" className="h-12 w-full rounded-xl border border-slate-300 pl-11 pr-3" /></label><select value={menuVisibility} onChange={(event) => setMenuVisibility(event.target.value)} className="touch-select h-12 rounded-xl border border-slate-300 px-3"><option value="active">Active items</option><option value="all">All items</option><option value="archived">Archived items</option></select></div><div className="mt-4 divide-y divide-slate-100 rounded-2xl border border-slate-200">{visibleMenu.length ? visibleMenu.map((item) => <div key={item.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="truncate font-bold text-slate-900">{bakeryItemName(item)}</p><p className="text-sm text-slate-600">${money(bakeryItemPrice(item))}{item.description ? ` · ${item.description}` : ""}</p></div><div className="flex items-center gap-2"><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${item.available ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>{item.available ? "Active" : "Archived"}</span><button type="button" disabled={lifecycleReadOnly} onClick={() => setMenuItem({ ...item, price: String(item.price), max_quantity: item.max_quantity == null ? "" : String(item.max_quantity) })} className="min-h-11 rounded-xl border border-slate-300 px-3 text-sm font-bold text-blue-700 disabled:opacity-50"><Edit className="mr-1 inline h-4 w-4" /> Edit</button>{item.available ? <button type="button" disabled={lifecycleReadOnly || busy === `delete-${item.id}`} onClick={() => removeMenuItem(item)} className="min-h-11 rounded-xl border border-red-200 px-3 text-sm font-bold text-red-700 disabled:opacity-50"><Archive className="mr-1 inline h-4 w-4" /> Archive</button> : <button type="button" disabled={lifecycleReadOnly || busy === `remove-menu-${item.id}`} onClick={() => permanentlyRemoveMenuItem(item)} className="min-h-11 rounded-xl border border-red-200 px-3 text-sm font-bold text-red-700 disabled:opacity-50"><Trash2 className="mr-1 inline h-4 w-4" /> Remove</button>}</div></div>) : <p className="p-5 text-sm text-slate-600">No menu items match this filter.</p>}</div></section>

          {!lifecycleReadOnly && <details className="mb-6 rounded-3xl border border-slate-200 bg-white shadow-sm"><summary className="cursor-pointer list-none px-4 py-4 text-base font-bold text-slate-800 sm:px-6">Advanced tools · Import bakery workbook</summary><div className="border-t border-slate-200 p-4 sm:p-6"><p className="text-sm text-slate-600">Import reusable bakery profiles from the workbook Database tab. Preview first; this does not change an active event.</p><div className="mt-4 flex flex-wrap items-center gap-3"><label className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border-2 border-sky-300 bg-sky-50 px-4 font-bold text-sky-900"><Upload className="h-5 w-5" /> Choose workbook<input key={catalogueInputKey} type="file" accept=".xlsx,.xlsm" onChange={previewCatalogue} className="sr-only" /></label>{catalogueFile && <span className="text-sm font-semibold text-slate-700">{catalogueFile.name}</span>}{busy === "catalogue-preview" && <span className="text-sm text-sky-800">Reading workbook…</span>}</div>{cataloguePreview && <div className="mt-4 rounded-2xl bg-sky-50 p-4"><p className="font-bold text-slate-900">{cataloguePreview.bakeries?.length || 0} profiles ready to import</p><p className="mt-1 text-sm text-slate-600">{cataloguePreview.bakeries?.reduce((total, bakery) => total + (bakery.menu_items?.length || 0), 0) || 0} priced items found.</p><button type="button" disabled={busy === "catalogue-import"} onClick={importCatalogue} className="mt-3 min-h-11 rounded-xl bg-sky-700 px-4 font-bold text-white disabled:opacity-50">{busy === "catalogue-import" ? "Importing…" : "Import profiles"}</button>{cataloguePreview.warnings?.length > 0 && <p className="mt-3 text-sm text-amber-800">{cataloguePreview.warnings.length} warning{cataloguePreview.warnings.length === 1 ? "" : "s"} — review before importing.</p>}</div>}</div></details>}
        </>}

        {false && <>
        {activePanel === "history" && <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="flex items-start gap-3"><History className="mt-0.5 h-6 w-6 text-slate-700" /><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Audit trail</p><h2 className="mt-1 text-2xl font-bold text-slate-900">History & refunds</h2><p className="mt-1 text-sm text-slate-600">Finalized events retain immutable aggregate totals and individual order snapshots. Historical controls are read-only.</p></div></div>
          {finalized && <form onSubmit={recordRefund} className="mt-6 border-t border-slate-200 pt-5"><h3 className="font-bold text-slate-900">Record a refund</h3><p className="mt-1 text-sm text-slate-600">Refunds remain separate append-only records against the finalized event.</p><div className="mt-4 grid gap-3 sm:grid-cols-[1fr_140px_1fr_auto] sm:items-end"><label><span className="text-sm font-bold text-slate-700">Employee</span><select value={refund.employee_id} onChange={(event) => setRefund((current) => ({ ...current, employee_id: event.target.value }))} className="touch-select mt-1 h-12 w-full rounded-xl border border-slate-300 px-3"><option value="">Choose employee</option>{(status?.employee_totals_snapshot || status?.employee_totals || []).map((row) => <option key={row.employee_id} value={row.employee_id}>{row.employee_name}</option>)}</select></label><label><span className="text-sm font-bold text-slate-700">Refund $</span><input required min="0.01" step="0.01" inputMode="decimal" value={refund.amount} onChange={(event) => setRefund((current) => ({ ...current, amount: event.target.value }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><label><span className="text-sm font-bold text-slate-700">Reason</span><input required minLength="3" value={refund.reason} onChange={(event) => setRefund((current) => ({ ...current, reason: event.target.value }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><button type="submit" disabled={busy === "refund"} className="min-h-12 rounded-xl bg-slate-800 px-4 font-bold text-white disabled:opacity-50">{busy === "refund" ? "Saving…" : "Record refund"}</button></div></form>}
          {refundReceipt && <div data-testid="pie-day-refund-receipt" role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><strong>{refundReceipt.label || "Pie Day refund credit"} committed</strong><span className="ml-2">${money(refundReceipt.amount)} · balance ${money(refundReceipt.balance_before ?? refundReceipt.committed_balance_before)} → ${money(refundReceipt.balance_after ?? refundReceipt.committed_balance_after)}</span></div>}
          <div className="mt-5 space-y-3">{history.length ? history.map((entry) => { const aggregate = entry.aggregate_snapshot || { item_totals: entry.item_totals || [], employee_totals: entry.employee_totals || [] }; const individual = entry.individual_snapshot || entry.order_snapshot || []; return <details key={entry.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4"><summary className="cursor-pointer list-none"><div className="flex flex-wrap justify-between gap-2"><strong className="text-slate-900">{entry.event_date} · {entry.bakery_name}</strong><strong className="text-slate-800">${money(entry.net_sales)} net</strong></div><p className="mt-1 text-sm text-slate-600">Gross ${money(entry.gross_sales)} · refunds ${money(entry.refunds)}</p></summary><div className="mt-4 grid gap-4 border-t border-slate-200 pt-4 lg:grid-cols-2"><div data-testid={`pie-day-history-aggregate-${entry.id}`} className="rounded-xl bg-white p-3"><h3 className="font-bold text-slate-900">Aggregate snapshot</h3><div className="mt-2 space-y-1 text-sm">{(aggregate.item_totals || []).map((row) => <div key={row.menu_item_id || row.item_name} className="flex justify-between"><span>{row.quantity} × {row.item_name}</span><strong>${money(row.total)}</strong></div>)}</div></div><div data-testid={`pie-day-history-individual-${entry.id}`} className="rounded-xl bg-white p-3"><h3 className="font-bold text-slate-900">Individual order snapshot</h3><div className="mt-2 space-y-1 text-sm">{individual.length ? individual.map((order, index) => <PieDayIndividualOrder key={order.id || order.order_id || index} order={order} index={index} />) : <span className="text-slate-500">No individual orders.</span>}</div></div></div></details>; }) : <p className="rounded-2xl bg-slate-50 p-5 text-sm text-slate-600">No finalized Pie Day history yet.</p>}</div>
        </section>}
        </>}

        {activePanel === "history" && <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="flex items-start gap-3"><History className="mt-0.5 h-6 w-6 text-slate-700" /><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Audit trail</p><h2 className="mt-1 text-2xl font-bold text-slate-900">History & order corrections</h2><p className="mt-1 text-sm text-slate-600">Choose the latest finalized Pie Day order to refund missing items, correct quantities, or record a changed price. Every correction is append-only.</p></div></div>
          {refundReceipt && <div data-testid="pie-day-refund-receipt" role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><strong>{refundReceipt.label || "Pie Day adjustment"} committed</strong><span className="ml-2">${money(refundReceipt.amount)} · balance ${money(refundReceipt.balance_before ?? refundReceipt.committed_balance_before)} → ${money(refundReceipt.balance_after ?? refundReceipt.committed_balance_after)}</span></div>}
          <div className="mt-5 space-y-3">{history.length ? history.map((entry, entryIndex) => { const aggregate = entry.aggregate_snapshot || { item_totals: entry.item_totals || [] }; const individual = entry.individual_snapshot || entry.order_snapshot || []; const canCorrect = entry.can_correct ?? entryIndex === 0; const correctionLabel = (entry.is_latest ?? (entryIndex === 0)) ? "latest order" : canCorrect ? "unfrozen order" : "historical record"; return <details key={entry.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4"><summary className="cursor-pointer list-none"><div className="flex flex-wrap justify-between gap-2"><strong className="text-slate-900">{entry.event_date} · {entry.bakery_name}</strong><strong className="text-slate-800">${money(entry.net_sales)} net</strong></div><p className="mt-1 text-sm text-slate-600">Original ${money(entry.gross_sales)} · refunds ${money(entry.refunds)}{entry.adjustment_charges ? ` · added charges $${money(entry.adjustment_charges)}` : ""}{` · ${correctionLabel}`}</p></summary><div className="mt-4 grid gap-4 border-t border-slate-200 pt-4 lg:grid-cols-2"><div data-testid={`pie-day-history-aggregate-${entry.id}`} className="rounded-xl bg-white p-3"><h3 className="font-bold text-slate-900">Aggregate snapshot</h3><p className="mt-1 text-xs text-slate-500">Original bakery quantities</p><div className="mt-2 space-y-1 text-sm">{(aggregate.item_totals || []).map((row) => <div key={row.menu_item_id || row.item_name} className="flex justify-between"><span>{row.quantity} × {row.item_name}</span><strong>${money(row.total)}</strong></div>)}</div></div><div data-testid={`pie-day-history-individual-${entry.id}`} className="rounded-xl bg-white p-3"><h3 className="font-bold text-slate-900">Individual order snapshot</h3><p className="mt-1 text-xs text-slate-500">Tap a person to expand their items.</p><div className="mt-2 space-y-2">{individual.length ? individual.map((order, index) => <PieDayIndividualOrder key={order.id || order.order_id || index} order={order} index={index} onAdjust={canCorrect ? (selectedOrder) => openOrderAdjustment(entry.id, selectedOrder) : undefined} />) : <span className="text-slate-500">No individual orders.</span>}</div></div></div></details>; }) : <p className="rounded-2xl bg-slate-50 p-5 text-sm text-slate-600">No finalized Pie Day history yet.</p>}</div>
        </section>}

        {false && <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6" />}

        {false && <>
        {activePanel === "history-expanded" && <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="flex items-start gap-3"><History className="mt-0.5 h-6 w-6 text-slate-700" /><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-slate-500">Audit trail</p><h2 className="mt-1 text-2xl font-bold text-slate-900">History & refunds</h2><p className="mt-1 text-sm text-slate-600">Finalized events retain immutable aggregate totals and individual order snapshots. Historical controls are read-only.</p></div></div>
          {finalized && <form onSubmit={recordRefund} className="mt-6 border-t border-slate-200 pt-5"><h3 className="font-bold text-slate-900">Record a refund</h3><p className="mt-1 text-sm text-slate-600">Refunds remain separate append-only records against the finalized event.</p><div className="mt-4 grid gap-3 sm:grid-cols-[1fr_140px_1fr_auto] sm:items-end"><label><span className="text-sm font-bold text-slate-700">Employee</span><select value={refund.employee_id} onChange={(event) => setRefund((current) => ({ ...current, employee_id: event.target.value }))} className="touch-select mt-1 h-12 w-full rounded-xl border border-slate-300 px-3"><option value="">Choose employee</option>{(status?.employee_totals_snapshot || status?.employee_totals || []).map((row) => <option key={row.employee_id} value={row.employee_id}>{row.employee_name}</option>)}</select></label><label><span className="text-sm font-bold text-slate-700">Refund $</span><input required min="0.01" step="0.01" inputMode="decimal" value={refund.amount} onChange={(event) => setRefund((current) => ({ ...current, amount: event.target.value }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><label><span className="text-sm font-bold text-slate-700">Reason</span><input required minLength="3" value={refund.reason} onChange={(event) => setRefund((current) => ({ ...current, reason: event.target.value }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><button type="submit" disabled={busy === "refund"} className="min-h-12 rounded-xl bg-slate-800 px-4 font-bold text-white disabled:opacity-50">{busy === "refund" ? "Saving…" : "Record refund"}</button></div></form>}
          {refundReceipt && <div data-testid="pie-day-refund-receipt" role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><strong>{refundReceipt.label || "Pie Day refund credit"} committed</strong><span className="ml-2">${money(refundReceipt.amount)} · balance ${money(refundReceipt.balance_before ?? refundReceipt.committed_balance_before)} → ${money(refundReceipt.balance_after ?? refundReceipt.committed_balance_after)}</span></div>}
          <div className="mt-5 space-y-3">{history.length ? history.map((entry) => { const aggregate = entry.aggregate_snapshot || { item_totals: entry.item_totals || [], employee_totals: entry.employee_totals || [] }; const individual = entry.individual_snapshot || entry.order_snapshot || []; return <details key={entry.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4"><summary className="cursor-pointer list-none"><div className="flex flex-wrap justify-between gap-2"><strong className="text-slate-900">{entry.event_date} · {entry.bakery_name}</strong><strong className="text-slate-800">${money(entry.net_sales)} net</strong></div><p className="mt-1 text-sm text-slate-600">Gross ${money(entry.gross_sales)} · refunds ${money(entry.refunds)}</p></summary><div className="mt-4 grid gap-4 border-t border-slate-200 pt-4 lg:grid-cols-2"><div data-testid={`pie-day-history-aggregate-${entry.id}`} className="rounded-xl bg-white p-3"><h3 className="font-bold text-slate-900">Aggregate snapshot</h3><div className="mt-2 space-y-1 text-sm">{(aggregate.item_totals || []).map((row) => <div key={row.menu_item_id || row.item_name} className="flex justify-between"><span>{row.quantity} × {row.item_name}</span><strong>${money(row.total)}</strong></div>)}</div></div><div data-testid={`pie-day-history-individual-${entry.id}`} className="rounded-xl bg-white p-3"><h3 className="font-bold text-slate-900">Individual order snapshot</h3><div className="mt-2 space-y-1 text-sm">{individual.length ? individual.map((order, index) => <div key={order.id || index} className="flex justify-between"><span>{order.employee_name || "Employee"}</span><strong>${money(order.total_amount ?? order.total)}</strong></div>) : <span className="text-slate-500">No individual orders.</span>}</div></div></div></details>; }) : <p className="rounded-2xl bg-slate-50 p-5 text-sm text-slate-600">No finalized Pie Day history yet.</p>}</div>
        </section>}


        {false && <>
        {!lifecycleReadOnly && (
        <section className="mb-6 rounded-3xl border border-sky-200 bg-sky-50 p-5 shadow-sm sm:p-6"><div className="flex items-start gap-3"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-800"><FileSpreadsheet className="h-5 w-5" /></div><div><h2 className="text-xl font-bold text-slate-900">Import bakery menu from Excel</h2><p className="mt-1 text-sm text-slate-700">Upload the Pie Day workbook&apos;s <strong>Database</strong> tab. JoeRoom will preview each bakery and its priced items before saving reusable profiles. This updates saved profiles only; an active Tuesday event is not changed.</p></div></div><div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center"><label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-sky-300 bg-white px-4 font-bold text-sky-900 hover:bg-sky-100"><Upload className="h-5 w-5" /> Choose .xlsx or .xlsm<input key={catalogueInputKey} type="file" accept=".xlsx,.xlsm" onChange={previewCatalogue} className="sr-only" /></label>{catalogueFile && <span className="text-sm font-semibold text-slate-700">{catalogueFile.name}</span>}{busy === "catalogue-preview" && <span className="text-sm font-semibold text-sky-800">Reading workbook…</span>}</div>{cataloguePreview && <div className="mt-4 rounded-2xl border border-sky-200 bg-white p-4"><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><h3 className="font-bold text-slate-900">Preview from {cataloguePreview.sheet || "workbook"}</h3><p className="mt-1 text-sm text-slate-600">{cataloguePreview.bakeries?.length || 0} bakery profiles · {cataloguePreview.bakeries?.reduce((total, bakery) => total + (bakery.menu_items?.length || 0), 0) || 0} priced items</p></div><button type="button" disabled={busy === "catalogue-import"} onClick={importCatalogue} className="min-h-11 rounded-xl bg-sky-700 px-4 font-bold text-white hover:bg-sky-800 disabled:opacity-50">{busy === "catalogue-import" ? "Importing…" : "Import these bakery profiles"}</button></div><div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{(cataloguePreview.bakeries || []).map((bakery) => <div key={bakery.name} className="rounded-xl bg-sky-50 px-3 py-2 text-sm"><strong className="text-slate-900">{bakery.name}</strong><span className="ml-2 text-slate-600">{bakery.menu_items?.length || 0} items</span></div>)}</div>{cataloguePreview.warnings?.length > 0 && <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><strong>Check before importing:</strong><ul className="mt-1 list-disc space-y-1 pl-5">{cataloguePreview.warnings.slice(0, 12).map((warning, index) => <li key={`${warning}-${index}`}>{warning}</li>)}</ul>{cataloguePreview.warnings.length > 12 && <p className="mt-1">…and {cataloguePreview.warnings.length - 12} more warnings.</p>}</div>}</div>}</section>
        )}

        <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-start gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-800"><Phone className="h-5 w-5" /></div><div><h2 className="text-xl font-bold text-slate-900">Saved bakeries</h2><p className="mt-1 text-sm text-slate-600">Keep each bakery&apos;s phone, location, and reusable menu here. Selecting one copies its menu into this Tuesday&apos;s event; active orders keep their recorded prices.</p></div></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {bakeries.map((profile) => (
              <article key={profile.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-start justify-between gap-2"><div><h3 className="font-bold text-slate-900">{profile.name}</h3><p className="mt-1 text-sm text-slate-600">{profile.phone || "No phone recorded"}</p><p className="text-sm text-slate-600">{profile.address || "No address recorded"}</p></div><span className="rounded-full bg-emerald-100 px-2 py-1 text-xs font-bold text-emerald-800">{(profile.menu_items || []).length} items</span></div>
                <div className="mt-3 flex flex-wrap gap-2">{profile.active !== false ? <button type="button" disabled={reviewLocked} onClick={() => chooseBakeryProfile(profile)} className="min-h-10 flex-1 rounded-xl bg-blue-600 px-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">{historyOnly ? "Use for next Pie Day" : "Use this bakery"}</button> : <button type="button" disabled={lifecycleReadOnly || busy === "restore-" + profile.id} onClick={() => restoreBakery(profile)} className="min-h-10 flex-1 rounded-xl bg-blue-600 px-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">{busy === "restore-" + profile.id ? "Restoring…" : "Restore to use"}</button>}<button type="button" disabled={lifecycleReadOnly} onClick={() => setBakeryProfile({ ...profile, menu_items: [...(profile.menu_items || [])] })} className="min-h-10 rounded-xl border border-slate-300 px-3 text-sm font-bold text-slate-700 hover:bg-white disabled:opacity-50"><Edit className="mr-1 inline h-4 w-4" /> Edit</button>{profile.active !== false ? <button type="button" disabled={lifecycleReadOnly || busy === "archive-" + profile.id} onClick={() => archiveBakery(profile)} className="min-h-10 rounded-xl border border-red-200 px-3 text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"><Archive className="mr-1 inline h-4 w-4" /> Archive</button> : <button type="button" disabled={lifecycleReadOnly || busy === "remove-bakery-" + profile.id} onClick={() => permanentlyRemoveBakery(profile)} className="min-h-10 rounded-xl border border-red-300 px-3 text-sm font-bold text-red-800 hover:bg-red-50 disabled:opacity-50"><Trash2 className="mr-1 inline h-4 w-4" /> Remove</button>}</div>
              </article>
            ))}
            {!bakeries.length && <p className="col-span-full rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-600">No saved bakery profiles yet. Import the workbook or add one below.</p>}
          </div>
          {!lifecycleReadOnly && bakeryProfile && (
            <form onSubmit={(event) => { event.preventDefault(); saveBakeryProfile(); }} className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-center justify-between gap-3"><h3 className="font-bold text-slate-900">{bakeryProfile.id ? "Edit bakery profile" : "Add bakery profile"}</h3><button type="button" onClick={() => setBakeryProfile(null)} className="min-h-10 rounded-xl px-3 font-bold text-slate-600 hover:bg-white">Cancel</button></div>
              <div className="mt-3 grid gap-3 sm:grid-cols-3"><label className="block"><span className="text-sm font-bold text-slate-700">Name</span><input required value={bakeryProfile.name || ""} onChange={(event) => setBakeryProfile((current) => ({ ...current, name: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3" /></label><label className="block"><span className="text-sm font-bold text-slate-700">Phone</span><input value={bakeryProfile.phone || ""} onChange={(event) => setBakeryProfile((current) => ({ ...current, phone: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3" /></label><label className="block"><span className="text-sm font-bold text-slate-700">Address</span><input value={bakeryProfile.address || ""} onChange={(event) => setBakeryProfile((current) => ({ ...current, address: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3" /></label></div>
              <button type="submit" disabled={busy === "bakery"} className="mt-4 min-h-11 rounded-xl bg-amber-700 px-4 font-bold text-white hover:bg-amber-800 disabled:opacity-50">{busy === "bakery" ? "Saving..." : "Save bakery profile"}</button>
            </form>
          )}
          {!lifecycleReadOnly && !bakeryProfile && <button type="button" onClick={() => setBakeryProfile({ name: "", phone: "", address: "", active: true, menu_items: [] })} className="mt-5 min-h-11 rounded-xl border border-amber-300 px-4 font-bold text-amber-900 hover:bg-amber-50"><Plus className="mr-1 inline h-4 w-4" /> Add bakery profile</button>}
        </section>


        {!lifecycleReadOnly && (
        <form onSubmit={saveConfig} className="mb-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex items-start gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-100 text-blue-700"><Save className="h-5 w-5" /></div><div><h2 className="text-xl font-bold text-slate-900">Start this Tuesday&apos;s Pie Day</h2><p className="mt-1 text-sm text-slate-600">Choose a saved bakery or enter a one-off name. This is the moment Pie Day starts and the menu becomes visible to employees.</p></div></div><div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end"><label className="block"><span className="text-sm font-bold text-slate-700">Bakery name</span><input required value={bakeryName} onChange={(event) => { setBakeryName(event.target.value); setBakeryProfile(null); }} placeholder="e.g. Central Bakery" className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><div className="flex h-12 items-center rounded-xl border border-amber-200 bg-amber-50 px-3 text-sm font-semibold text-amber-900">Selecting the bakery opens ordering now</div><button type="submit" disabled={busy === "config"} className="h-12 rounded-xl bg-blue-600 px-5 font-bold text-white hover:bg-blue-700 disabled:opacity-50">{busy === "config" ? "Saving…" : status?.status === "finalized" ? "Start next Pie Day" : status?.status === "not_started" || !status?.id ? "Set bakery & open Pie Day" : "Save bakery settings"}</button></div>{status?.id && status.status !== "finalized" && <button type="button" onClick={restartEvent} disabled={busy === "restart"} className="mt-3 min-h-11 rounded-xl border border-red-200 px-4 font-bold text-red-700 hover:bg-red-50 disabled:opacity-50">{busy === "restart" ? "Restarting…" : "Cancel and choose a different bakery"}</button>}</form>
        )}

        {finalized && <form onSubmit={saveConfig} className="mb-6 rounded-3xl border border-blue-200 bg-blue-50 p-5 shadow-sm sm:p-6"><div className="flex items-start gap-3"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-800"><Plus className="h-5 w-5" /></div><div><h2 className="text-xl font-bold text-blue-950">Start the next Pie Day</h2><p className="mt-1 text-sm text-blue-900">The previous Pie Day is finalized and remains read-only. Choose an active saved bakery below to load its reusable menu into the next-event draft.</p></div></div><div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"><label className="block"><span className="text-sm font-bold text-slate-700">Next bakery name</span><input required value={nextEventDraft.bakeryName} onChange={(event) => setNextEventDraft((current) => ({ ...current, bakeryName: event.target.value, bakeryProfile: null }))} placeholder="Choose a saved bakery below" className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3" /></label><button type="submit" disabled={busy === "config" || !nextEventDraft.menu.length} className="h-12 rounded-xl bg-blue-600 px-5 font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">{busy === "config" ? "Starting…" : "Start next Pie Day"}</button></div><p className="mt-3 text-sm font-semibold text-blue-900">{nextEventDraft.bakeryProfile ? `${nextEventDraft.menu.length} menu item${nextEventDraft.menu.length === 1 ? "" : "s"} loaded from ${nextEventDraft.bakeryProfile.name}.` : "Select an active saved bakery below to load its menu."}</p></form>}

        <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-xl font-bold text-slate-900">Bakery menu</h2><p className="mt-1 text-sm text-slate-600">Active items appear in the Pie Day category. Existing orders keep their recorded prices.</p></div><button type="button" disabled={lifecycleReadOnly} onClick={() => setMenuItem(blankMenuItem())} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 font-bold text-white hover:bg-emerald-700"><Plus className="h-5 w-5" /> Add bakery item</button></div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{menu.length ? menu.map((item) => <article key={item.id} className={`rounded-2xl border p-4 ${item.available ? "border-emerald-200 bg-white" : "border-slate-200 bg-slate-50"}`}><div className="flex items-start justify-between gap-2"><div><h3 className="font-bold text-slate-900">{bakeryItemName(item)}</h3><p className="mt-1 text-lg font-extrabold text-emerald-700">${money(bakeryItemPrice(item))}</p>{item.description && <p className="mt-1 text-sm text-slate-600">{item.description}</p>}</div><span className={`rounded-full px-2 py-1 text-xs font-bold ${item.available ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>{item.available ? "Active" : "Archived"}</span></div><div className="mt-3 flex items-center justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" disabled={lifecycleReadOnly} onClick={() => setMenuItem({ ...item, price: String(item.price), max_quantity: item.max_quantity == null ? "" : String(item.max_quantity) })} className="flex min-h-10 items-center gap-1 rounded-lg px-3 text-sm font-bold text-blue-700 hover:bg-blue-50"><Edit className="h-4 w-4" /> Edit</button>{item.available ? <button type="button" disabled={lifecycleReadOnly || busy === `delete-${item.id}`} onClick={() => removeMenuItem(item)} className="flex min-h-10 items-center gap-1 rounded-lg px-3 text-sm font-bold text-red-700 hover:bg-red-50"><Trash2 className="h-4 w-4" /> Archive</button> : <button type="button" disabled={lifecycleReadOnly || busy === `remove-menu-${item.id}`} onClick={() => permanentlyRemoveMenuItem(item)} className="flex min-h-10 items-center gap-1 rounded-lg px-3 text-sm font-bold text-red-800 hover:bg-red-50"><Trash2 className="h-4 w-4" /> Remove</button>}</div></article>) : <p className="col-span-full rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-600">No bakery items configured yet.</p>}</div></section>

        <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-xl font-bold text-slate-900">Orders and review</h2><p className="mt-1 text-sm text-slate-600">{orders.length} current order{orders.length === 1 ? "" : "s"}. {historyOnly ? "This is a finalized historical record; no further review actions are available." : "Generate the Pie Day sheet before finalizing totals."}</p></div><div className="flex flex-wrap gap-2">{!historyOnly && <button type="button" disabled={busy === "review"} onClick={generateReview} className="flex min-h-11 items-center gap-2 rounded-xl bg-amber-600 px-4 font-bold text-white hover:bg-amber-700 disabled:opacity-50">{busy === "review" ? "Generating…" : "Generate Pie Day sheet"}</button>}{review && !finalized && <button type="button" disabled={busy === "cancel"} onClick={cancelReview} className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 px-4 font-bold text-slate-700 hover:bg-slate-50"><X className="h-4 w-4" /> Cancel review</button>}</div></div>{review && <div className={`mt-4 rounded-2xl border p-4 ${finalized ? "border-emerald-300 bg-emerald-50" : "border-blue-300 bg-blue-50"}`}><div className="flex items-start gap-3">{finalized ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" /> : <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />}<div><p className="font-bold">{finalized ? "Pie Day finalized" : "Pie Day sheet ready"}</p><p className="mt-1 text-sm">{review.message || `${review.order_count ?? orders.length} order${(review.order_count ?? orders.length) === 1 ? "" : "s"} reviewed.`}</p>{affectedOrders.length > 0 && <p className="mt-2 text-sm font-bold text-amber-900">{affectedOrders.length} affected order{affectedOrders.length === 1 ? "" : "s"} need reconfirmation.</p>}</div></div></div>}<div className="mt-4 space-y-2">{orders.length ? orders.map((order, index) => <div key={order.id || order.order_id || index} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-bold text-slate-900">{order.employee_name || order.employee?.display_name || "Employee"}</p><p className="text-sm text-slate-600">{order.status || "Submitted"} · ${money(order.total_amount ?? order.total ?? order.amount)}</p></div><div className="flex items-center gap-2">{pieDayOrderNeedsAttention(order) ? <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">{pieDayOrderAttentionLabel(order)}</span> : <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">No changes</span>}</div></div>) : <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">No current Pie Day orders.</p>}</div>{review && !finalized && <button type="button" disabled={busy === "finalize"} onClick={finalize} className="mt-5 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 font-bold text-white hover:bg-emerald-700 disabled:opacity-50">{busy === "finalize" ? "Finalizing…" : "Finalize order & end Pie Day"}</button>}</section>
        {review && !finalized && <section className="mb-6 rounded-3xl border border-blue-200 bg-blue-50 p-5 shadow-sm sm:p-6"><div className="flex items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-blue-950">Review totals before finalizing</h2><p className="mt-1 text-sm text-blue-900">Ordering is paused while this review is open. Cancel the review to reopen Pie Day after making changes.</p></div>{draftWorkbook && <button type="button" onClick={downloadDraft} className="flex min-h-11 items-center gap-2 rounded-xl border border-blue-300 bg-white px-4 font-bold text-blue-900 hover:bg-blue-100"><Download className="h-4 w-4" /> Draft sheet</button>}</div><div className="mt-4 grid gap-3 sm:grid-cols-3"><div className="rounded-2xl bg-white p-4"><p className="text-sm font-semibold text-slate-600">Gross total</p><p className="mt-1 text-2xl font-extrabold text-blue-900">${money(review.gross_total)}</p></div><div className="rounded-2xl bg-white p-4"><p className="text-sm font-semibold text-slate-600">Orders</p><p className="mt-1 text-2xl font-extrabold text-blue-900">{review.orders?.length ?? orders.length}</p></div><div className="rounded-2xl bg-white p-4"><p className="text-sm font-semibold text-slate-600">Employees</p><p className="mt-1 text-2xl font-extrabold text-blue-900">{review.employee_totals?.length ?? 0}</p></div></div><div className="mt-4 grid gap-4 lg:grid-cols-2"><div className="rounded-2xl bg-white p-4"><h3 className="font-bold text-slate-900">Items to order</h3><div className="mt-2 space-y-2">{(review.item_totals || []).map((row) => <div key={row.menu_item_id || row.item_name} className="flex justify-between border-b border-slate-100 py-2 text-sm"><span>{row.quantity} × {row.item_name}</span><strong>${money(row.total)}</strong></div>)}</div></div><div className="rounded-2xl bg-white p-4"><h3 className="font-bold text-slate-900">Employee charges</h3><div className="mt-2 space-y-2">{(review.employee_totals || []).map((row) => <div key={row.employee_id || row.employee_name} className="flex justify-between border-b border-slate-100 py-2 text-sm"><span>{row.employee_name}</span><strong>${money(row.total)}</strong></div>)}</div></div></div></section>}

        {finalized && <section className="mb-6 rounded-3xl border border-emerald-300 bg-emerald-50 p-5 shadow-sm sm:p-6"><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" /><div><h2 className="text-xl font-bold text-emerald-950">Finalized Pie Day screen</h2><p className="mt-1 text-sm text-emerald-900">The final employee charges and bakery totals are immutable. Employee balances have been adjusted and the Pie Day ledger is ready for billing export.</p>{status?.employee_totals_snapshot?.length > 0 && <div className="mt-3 grid gap-2 sm:grid-cols-2">{status.employee_totals_snapshot.map((row) => <div key={row.employee_id || row.employee_name} className="flex justify-between rounded-xl bg-white/70 px-3 py-2 text-sm"><span className="font-semibold text-slate-800">{row.employee_name}</span><strong className="text-emerald-800">${money(row.total)}</strong></div>)}</div>}</div></div><button type="button" onClick={downloadFinal} className="min-h-11 rounded-xl border border-emerald-400 bg-white px-4 font-bold text-emerald-900 hover:bg-emerald-100">Download final workbook</button></div></section>}

        {finalized && <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex items-start gap-3"><History className="mt-1 h-6 w-6 text-slate-700" /><div><h2 className="text-xl font-bold text-slate-900">Refunds and Pie Day history</h2><p className="mt-1 text-sm text-slate-600">Refunds are rare, but stay as separate append-only records so the original charge remains auditable.</p></div></div><form onSubmit={recordRefund} className="mt-4 grid gap-3 sm:grid-cols-[1fr_140px_1fr_auto] sm:items-end"><label className="block"><span className="text-sm font-bold text-slate-700">Employee</span><select value={refund.employee_id} onChange={(event) => setRefund((current) => ({ ...current, employee_id: event.target.value }))} className="touch-select mt-1 h-11 w-full rounded-xl border border-slate-300 px-3"><option value="">Choose employee</option>{(status?.employee_totals_snapshot || []).map((row) => <option key={row.employee_id} value={row.employee_id}>{row.employee_name}</option>)}</select></label><label className="block"><span className="text-sm font-bold text-slate-700">Refund $</span><input required min="0.01" step="0.01" inputMode="decimal" value={refund.amount} onChange={(event) => setRefund((current) => ({ ...current, amount: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3" /></label><label className="block"><span className="text-sm font-bold text-slate-700">Reason</span><input required minLength="3" value={refund.reason} onChange={(event) => setRefund((current) => ({ ...current, reason: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3" /></label><button type="submit" disabled={busy === "refund"} className="h-11 rounded-xl bg-slate-800 px-4 font-bold text-white disabled:opacity-50">{busy === "refund" ? "Saving…" : "Record refund"}</button></form><div className="mt-5 space-y-2">{history.map((entry) => <div key={entry.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm"><div className="flex justify-between gap-3"><strong>{entry.event_date} · {entry.bakery_name}</strong><strong>${money(entry.net_sales)} net</strong></div><p className="mt-1 text-slate-600">Gross ${money(entry.gross_sales)} · refunds ${money(entry.refunds)}</p></div>)}</div></section>}
        </>}
        </>}
      </div>

        {orderAdjustment && <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-4"><form onSubmit={submitOrderAdjustment} className="max-h-[94dvh] w-full overflow-y-auto overscroll-contain rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-2xl sm:rounded-3xl sm:p-6"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold uppercase tracking-[0.14em] text-amber-700">Pie Day order correction</p><h2 className="text-2xl font-bold text-slate-900">Refund or adjust {orderAdjustment.employeeName}</h2></div><button type="button" onClick={() => setOrderAdjustment(null)} className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"><X /></button></div><p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">Set what was actually supplied. A lower total creates a refund credit; a higher total creates an additional Pie Day charge. The original order remains unchanged.</p><div className="mt-4 space-y-3">{orderAdjustment.lines.map((line, index) => <div key={line.menu_item_id} className="rounded-2xl border border-slate-200 bg-slate-50 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-slate-900">{line.menu_item_name}</strong><span className="text-xs font-semibold text-slate-500">Originally up to {line.original_quantity} unit{line.original_quantity === 1 ? "" : "s"}</span></div><div className="mt-3 grid gap-3 sm:grid-cols-2"><label><span className="text-sm font-bold text-slate-700">Quantity supplied</span><input required min="0" max={line.original_quantity} step="1" inputMode="numeric" value={line.quantity} onChange={(event) => setOrderAdjustment((current) => ({ ...current, lines: current.lines.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: event.target.value } : item) }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3" /></label><label><span className="text-sm font-bold text-slate-700">Price each</span><input required min="0" step="0.01" inputMode="decimal" value={line.unit_price} onChange={(event) => setOrderAdjustment((current) => ({ ...current, lines: current.lines.map((item, itemIndex) => itemIndex === index ? { ...item, unit_price: event.target.value } : item) }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3" /></label></div></div>)}</div><div className="mt-4 grid gap-3 rounded-2xl bg-slate-100 p-4 sm:grid-cols-3"><div><span className="block text-xs font-bold uppercase tracking-wide text-slate-500">Current total</span><strong className="text-lg text-slate-900">${money(orderAdjustment.currentTotal)}</strong></div><div><span className="block text-xs font-bold uppercase tracking-wide text-slate-500">Corrected total</span><strong className="text-lg text-slate-900">${money(orderAdjustmentTotal)}</strong></div><div><span className="block text-xs font-bold uppercase tracking-wide text-slate-500">Balance change</span><strong className={orderAdjustmentDelta < 0 ? "text-lg text-emerald-700" : "text-lg text-amber-700"}>{orderAdjustmentDelta < 0 ? "Refund credit" : "Additional charge"} {orderAdjustmentDelta === 0 ? "—" : `$${money(Math.abs(orderAdjustmentDelta))}`}</strong></div></div><label className="mt-4 block"><span className="text-sm font-bold text-slate-700">Reason</span><input required minLength="3" value={orderAdjustmentReason} onChange={(event) => setOrderAdjustmentReason(event.target.value)} placeholder="e.g. 1 steak pie unavailable" className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><div className="mt-5 grid grid-cols-2 gap-3"><button type="button" onClick={() => setOrderAdjustment(null)} className="min-h-12 rounded-xl border border-slate-300 font-bold text-slate-700">Cancel</button><button type="submit" disabled={busy === "order-adjustment" || orderAdjustmentDelta === 0 || orderAdjustmentReason.trim().length < 3} className="min-h-12 rounded-xl bg-amber-600 font-bold text-white disabled:opacity-50">{busy === "order-adjustment" ? "Saving…" : orderAdjustmentDelta < 0 ? "Record refund" : "Record additional charge"}</button></div></form></div>}

        {menuItem && <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-4"><form onSubmit={saveMenuItem} className="max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-xl sm:rounded-3xl sm:p-6"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold uppercase tracking-[0.14em] text-emerald-700">Bakery menu</p><h2 className="text-2xl font-bold text-slate-900">{menuItem.id ? "Edit item" : "Add item"}</h2></div><button type="button" onClick={() => setMenuItem(null)} className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"><X /></button></div><div className="mt-5 space-y-3"><label className="block"><span className="text-sm font-bold text-slate-700">Name</span><input required value={menuItem.name} onChange={(event) => setMenuItem((current) => ({ ...current, name: event.target.value }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><label className="block"><span className="text-sm font-bold text-slate-700">Description (optional)</span><textarea value={menuItem.description || ""} onChange={(event) => setMenuItem((current) => ({ ...current, description: event.target.value }))} className="mt-1 min-h-20 w-full rounded-xl border border-slate-300 p-3" /></label><label className="block"><span className="text-sm font-bold text-slate-700">Price</span><input required inputMode="decimal" value={menuItem.price} onChange={(event) => setMenuItem((current) => ({ ...current, price: event.target.value }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><label className="flex items-center gap-2 font-semibold text-slate-700"><input type="checkbox" checked={menuItem.available !== false && menuItem.active !== false} onChange={(event) => setMenuItem((current) => ({ ...current, available: event.target.checked, active: event.target.checked }))} className="h-5 w-5" /> Available to employees</label></div><div className="mt-5 grid grid-cols-2 gap-3"><button type="button" onClick={() => setMenuItem(null)} className="min-h-12 rounded-xl border border-slate-300 font-bold text-slate-700">Cancel</button><button type="submit" disabled={busy === "menu"} className="min-h-12 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-50">{busy === "menu" ? "Saving…" : "Save item"}</button></div></form></div>}
    </main>
  );
};

export default PieDayAdmin;
