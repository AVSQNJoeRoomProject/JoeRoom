import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  ArrowLeft,
  CheckCircle2,
  CircleAlert,
  Edit,
  History,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { SearchableSelect } from "../components/ui/SearchableSelect";
import { StatePanel } from "../components/ui/StatePanel";
import { StatusBadge } from "../components/ui/StatusBadge";
import { Skeleton } from "../components/ui/skeleton";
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "../components/ui/table";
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
  savePieDayBakeryMenu,
  savePieDayMenuToBakery,
  updatePieDayBakery,
} from "../features/pieDay/pieDayApi";
import {
  bakeryItemName,
  bakeryItemPrice,
  normalisePieDayItems,
  money,
  pieDayOrderNeedsAttention,
  pieDayOrderAttentionLabel,
} from "../features/pieDay/pieDayUi";

const blankMenuItem = () => ({ name: "", description: "", price: "", available: true });
const blankNextEventDraft = () => ({ bakeryProfile: null, bakeryName: "", menu: [] });

const listFrom = (value, key) => (Array.isArray(value) ? value : value?.[key] || value?.orders || value?.items || []);
const firstNonEmptyArray = (...values) => values.find((value) => Array.isArray(value) && value.length > 0) || values.find((value) => Array.isArray(value)) || [];

const pieDayMenuSignature = (items) => JSON.stringify((Array.isArray(items) ? items : [])
  .map((item) => [
    String(bakeryItemName(item)).trim().toLowerCase(),
    String(item?.description || "").trim(),
    Number(bakeryItemPrice(item)).toFixed(2),
    item?.available !== false && item?.active !== false,
  ])
  .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))));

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

const lifecycleStatusOf = (status) => {
  const value = status?.status || status?.event_status || status?.event?.status || "not_started";
  return ["not_started", "setup", "active", "final_review", "finalized"].includes(String(value).toLowerCase())
    ? String(value).toLowerCase()
    : "not_started";
};

const lifecyclePresentation = (status, finalized) => {
  const lifecycle = finalized ? "finalized" : lifecycleStatusOf(status);
  const presentations = {
    not_started: {
      label: "Not started",
      variant: "warning",
      message: "Choose a bakery and menu to open the next Pie Day event.",
      index: 0,
    },
    setup: {
      label: "Setup",
      variant: "warning",
      message: "Choose the bakery and menu before employees can order.",
      index: 1,
    },
    active: {
      label: "Ordering open",
      variant: "success",
      message: "Employees can submit or update orders until the committee generates a review.",
      index: 2,
    },
    final_review: {
      label: "Final review",
      variant: "primary",
      message: "Ordering and setup edits are paused while the committee checks the generated review.",
      index: 3,
    },
    finalized: {
      label: "Finalized",
      variant: "success",
      message: "This event is complete and immutable. Use Start next Pie Day to create the next event.",
      index: 4,
    },
  };
  return presentations[lifecycle] || presentations.not_started;
};

const PieDayIndividualOrder = ({ order, index, showAttention = false, onAdjust }) => {
  const items = pieDayEffectiveItems(order);
  const hasAdjustments = Array.isArray(order?.adjustments) && order.adjustments.length > 0;
  const total = order?.net_total ?? order?.current_total ?? order?.total_amount ?? order?.total ?? order?.amount;
  return (
    <details key={order?.id || order?.order_id || index} className="rounded-control border border-border bg-surface shadow-control">
      <summary className="flex min-h-16 cursor-pointer list-none flex-col justify-center gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-semibold text-ink">{order?.employee_name || order?.employee?.display_name || "Employee"}</p>
          <p className="mt-1 text-sm text-muted-foreground">{order?.status || "Submitted"} · <span className="tabular-nums">${money(total)}</span>{hasAdjustments ? " · corrected" : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {showAttention ? (
            pieDayOrderNeedsAttention(order)
              ? <StatusBadge variant="warning">{pieDayOrderAttentionLabel(order)}</StatusBadge>
              : <StatusBadge variant="success">No changes</StatusBadge>
          ) : null}
          <span className="text-xs font-semibold text-muted-foreground">Tap to view</span>
        </div>
      </summary>
      <div className="border-t border-border p-4">
        {hasAdjustments ? <p className="mb-3 rounded-control bg-warning/10 px-3 py-2 text-xs font-semibold leading-5 text-ink">This order has an append-only correction. The original charge remains in the audit trail.</p> : null}
        {items.length ? (
          <div className="space-y-2 text-sm text-muted-foreground">
            {items.map((item, itemIndex) => (
              <div key={item?.menu_item_id || item?.item_id || `${pieDayOrderItemName(item)}-${itemIndex}`} className="flex justify-between gap-3">
                <span>{item?.quantity || 0} × {pieDayOrderItemName(item)}</span>
                <strong className="shrink-0 tabular-nums text-ink">${money(pieDayOrderItemTotal(item))}</strong>
              </div>
            ))}
          </div>
        ) : <p className="text-sm text-muted-foreground">No item details recorded.</p>}
        {onAdjust ? (
          <Button type="button" variant="outline" className="mt-4 w-full" onClick={(event) => { event.preventDefault(); onAdjust(order); }}>
            Refund or adjust this order
          </Button>
        ) : null}
      </div>
    </details>
  );
};

const ConfirmationDialog = ({ confirmation, onClose, onConfirm }) => {
  if (!confirmation) return null;
  return (
    <AlertDialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{confirmation.title}</AlertDialogTitle>
          <AlertDialogDescription>{confirmation.description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{confirmation.cancelLabel || "Cancel"}</AlertDialogCancel>
          <AlertDialogAction className={confirmation.danger ? "bg-overdue text-overdue-foreground hover:bg-overdue/90" : ""} onClick={onConfirm}>
            {confirmation.confirmLabel || "Continue"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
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
  const [error, setError] = useState("");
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
  const [preStartMode, setPreStartMode] = useState(null);
  const [menuQuery, setMenuQuery] = useState("");
  const [menuVisibility, setMenuVisibility] = useState("active");
  const [confirmation, setConfirmation] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      let statusResult = null;
      try {
        statusResult = await getPieDayStatus();
      } catch (statusError) {
        setError(statusError.response?.data?.detail || "Pie Day status could not be loaded. Refresh to try again.");
      }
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
      if (statusResult?.status !== "not_started") setPreStartMode(null);
      return true;
    } catch (loadError) {
      const message = loadError.response?.data?.detail || "Could not load Pie Day administration";
      setError(message);
      toast.error(message);
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const lifecycleStatus = lifecycleStatusOf(status);
  const finalized = review?.status === "finalized" || review?.finalized || lifecycleStatus === "finalized";
  const reviewLocked = lifecycleStatus === "final_review";
  const lifecycleReadOnly = finalized || reviewLocked;
  const historyOnly = finalized;
  const lifecycle = lifecyclePresentation(status, finalized);
  const activeItems = useMemo(() => menu.filter((item) => item.available), [menu]);
  const visibleMenu = useMemo(() => {
    const query = menuQuery.trim().toLowerCase();
    return menu.filter((item) => {
      const matchesVisibility = menuVisibility === "all" || (menuVisibility === "active" ? item.available : !item.available);
      const matchesQuery = !query || bakeryItemName(item).toLowerCase().includes(query) || String(item.description || "").toLowerCase().includes(query);
      return matchesVisibility && matchesQuery;
    });
  }, [menu, menuQuery, menuVisibility]);
  const affectedOrders = useMemo(() => orders.filter((order) => pieDayOrderNeedsAttention(order)), [orders]);
  const activeBakeries = bakeries.filter((profile) => profile.active !== false);
  const archivedBakeries = bakeries.filter((profile) => profile.active === false);
  const linkedBakeryProfile = status?.bakery_id
    ? bakeries.find((profile) => String(profile.id) === String(status.bakery_id)) || null
    : null;
  const preStartSelectedBakery = lifecycleStatus === "not_started"
    ? bakeryProfile || linkedBakeryProfile
    : null;
  const savedMenuDraftMode = lifecycleStatus === "not_started" && preStartMode === "edit" && Boolean(bakeryProfile?.id);
  const savedMenuDirty = Boolean(
    savedMenuDraftMode
      && pieDayMenuSignature(menu) !== pieDayMenuSignature(bakeryProfile?.menu_items),
  );
  const selectedBakeryProfile = finalized
    ? nextEventDraft.bakeryProfile
    : bakeryProfile || linkedBakeryProfile;
  const eventMenuDirty = Boolean(
    eventId
      && linkedBakeryProfile
      && linkedBakeryProfile.active !== false
      && lifecycleStatus === "active"
      && !lifecycleReadOnly
      && (!bakeryProfile || String(bakeryProfile.id) === String(linkedBakeryProfile.id))
      && pieDayMenuSignature(menu) !== pieDayMenuSignature(linkedBakeryProfile.menu_items),
  );
  const aggregateSnapshot = review?.aggregate_snapshot || status?.aggregate_snapshot || {
    item_totals: review?.item_totals || status?.item_totals_snapshot || [],
    employee_totals: review?.employee_totals || status?.employee_totals_snapshot || [],
    gross_total: review?.gross_total ?? status?.gross_total ?? 0,
    order_count: review?.order_count ?? orders.length,
  };
  const snapshotOrders = firstNonEmptyArray(review?.individual_snapshot, review?.orders, status?.individual_snapshot, status?.order_snapshot, orders);
  const employeeRows = status?.employee_totals_snapshot || status?.employee_totals || aggregateSnapshot.employee_totals || [];
  const bakeryPhone = status?.bakery_phone || selectedBakeryProfile?.phone || "";
  const bakeryAddress = status?.bakery_address || selectedBakeryProfile?.address || "";

  const requestConfirmation = (nextConfirmation) => setConfirmation(nextConfirmation);
  const closeConfirmation = () => setConfirmation(null);
  const confirmPendingAction = () => {
    const action = confirmation?.onConfirm;
    setConfirmation(null);
    if (action) void action();
  };

  const saveConfig = async (event) => {
    event.preventDefault();
    if (reviewLocked) {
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
      if (lifecycleStatus === "not_started" || finalized) await startPieDay(payload);
      else if (!status?.id) await startPieDay(payload);
      else await updatePieDayConfig(payload);
      toast.success(finalized ? "Next Pie Day started" : "Pie Day bakery settings saved");
      await load();
    } catch (saveError) {
      toast.error(saveError.response?.data?.detail || "Could not save bakery settings");
    } finally { setBusy(""); }
  };

  const chooseBakeryProfile = (profile) => {
    if (savedMenuDirty) {
      toast.error("Save menu before switching bakeries.");
      return;
    }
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
    if (lifecycleStatus === "not_started") setPreStartMode(null);
  };

  const startSelectedPieDay = async () => {
    const profile = preStartSelectedBakery;
    if (!profile?.id) {
      toast.error("Choose a saved bakery before starting Pie Day.");
      return;
    }
    if (savedMenuDirty) {
      toast.error("Save menu before starting Pie Day.");
      return;
    }
    setBusy("prestart-start");
    try {
      await startPieDay({ bakery_id: profile.id });
      setPreStartMode(null);
      setActivePanel("bakery");
      toast.success("Pie Day started");
      await load();
    } catch (startError) {
      toast.error(startError.response?.data?.detail || "Could not start Pie Day");
    } finally { setBusy(""); }
  };

  const openSavedBakeryMenu = () => {
    const profile = preStartSelectedBakery;
    if (!profile?.id) {
      toast.error("Choose a saved bakery before viewing its menu.");
      return;
    }
    setBakeryProfile(profile);
    setBakeryName(profile.name || "");
    setMenu(normalisePieDayItems(profile.menu_items || []));
    setPreStartMode("edit");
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
    } catch (saveError) {
      toast.error(saveError.response?.data?.detail || "Could not save bakery profile");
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
    } catch (previewError) {
      setCataloguePreview(null);
      toast.error(previewError.response?.data?.detail || "Could not read the bakery workbook");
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
    } catch (importError) {
      toast.error(importError.response?.data?.detail || "Could not import the bakery workbook");
    } finally { setBusy(""); }
  };

  const archiveBakeryNow = async (profile) => {
    setBusy(`archive-${profile.id}`);
    try {
      await archivePieDayBakery(profile.id);
      setBakeries((current) => current.filter((item) => item.id !== profile.id));
      if (bakeryProfile?.id === profile.id) setBakeryProfile(null);
      toast.success("Bakery archived");
    } catch (archiveError) { toast.error(archiveError.response?.data?.detail || "Could not archive bakery"); }
    finally { setBusy(""); }
  };

  const archiveBakery = (profile) => requestConfirmation({
    title: `Archive ${profile.name}?`,
    description: "It will remain in history but cannot be selected for a new Pie Day.",
    confirmLabel: "Archive bakery",
    danger: true,
    onConfirm: () => archiveBakeryNow(profile),
  });

  const restoreBakeryNow = async (profile) => {
    setBusy(`restore-${profile.id}`);
    try {
      const restored = await updatePieDayBakery(profile.id, { active: true });
      setBakeries((current) => [...current.filter((item) => item.id !== restored.id), restored].sort((a, b) => a.name.localeCompare(b.name)));
      toast.success("Bakery restored and ready to use");
    } catch (restoreError) {
      toast.error(restoreError.response?.data?.detail || "Could not restore bakery");
    } finally { setBusy(""); }
  };

  const restoreBakery = (profile) => requestConfirmation({
    title: `Restore ${profile.name}?`,
    description: "It will be available for a future Pie Day.",
    confirmLabel: "Restore bakery",
    onConfirm: () => restoreBakeryNow(profile),
  });

  const permanentlyRemoveBakeryNow = async (profile) => {
    setBusy(`remove-bakery-${profile.id}`);
    try {
      await permanentlyDeletePieDayBakery(profile.id);
      setBakeries((current) => current.filter((item) => item.id !== profile.id));
      if (bakeryProfile?.id === profile.id) setBakeryProfile(null);
      toast.success("Bakery permanently removed");
    } catch (removeError) {
      toast.error(removeError.response?.data?.detail || "Could not permanently remove bakery");
    } finally { setBusy(""); }
  };

  const permanentlyRemoveBakery = (profile) => {
    if (profile.active !== false) {
      toast.error("Archive the bakery before permanently removing it.");
      return;
    }
    requestConfirmation({
      title: `Permanently remove ${profile.name}?`,
      description: "This cannot be undone. Continue only if this saved bakery profile should be removed permanently.",
      confirmLabel: "Continue",
      danger: true,
      onConfirm: () => requestConfirmation({
        title: `Final check: remove ${profile.name}?`,
        description: "The bakery will be removed from the saved bakeries list.",
        confirmLabel: "Remove permanently",
        danger: true,
        onConfirm: () => permanentlyRemoveBakeryNow(profile),
      }),
    });
  };

  const recordRefund = async (event) => {
    event.preventDefault();
    if (!eventId || !refund.employee_id || !refund.amount || !refund.reason.trim()) return;
    setBusy("refund");
    let response;
    try {
      response = await createPieDayRefund(eventId, { employee_id: refund.employee_id, amount: Number(refund.amount), reason: refund.reason.trim() });
    } catch (refundError) {
      toast.error(refundError.response?.data?.detail || "Could not record the refund");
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
    } catch (adjustmentError) {
      toast.error(adjustmentError.response?.data?.detail || "Could not correct this Pie Day order");
    } finally { setBusy(""); }
  };

  const restartEventNow = async () => {
    setBusy("restart");
    try {
      await restartPieDay(eventId);
      toast.success("Replacement Pie Day event created. Choose the new bakery to reopen ordering.");
      await load();
    } catch (restartError) { toast.error(restartError.response?.data?.detail || "Could not restart Pie Day"); }
    finally { setBusy(""); }
  };

  const restartEvent = () => requestConfirmation({
    title: "Cancel this Pie Day event and start a replacement?",
    description: "Existing orders will be cancelled and their reserved balance amounts released.",
    confirmLabel: "Start replacement",
    danger: true,
    onConfirm: restartEventNow,
  });

  const saveEventMenuToBakeryNow = async () => {
    setBusy("save-menu-to-bakery");
    try {
      await savePieDayMenuToBakery(eventId);
      toast.success("Menu saved for future Pie Days");
      await load();
    } catch (saveError) {
      toast.error(saveError.response?.data?.detail || "Could not save the menu to the bakery profile");
    } finally { setBusy(""); }
  };

  const saveEventMenuToBakery = () => requestConfirmation({
    title: "Save this menu to the bakery profile?",
    description: `This replaces ${linkedBakeryProfile?.name || "the saved bakery"}'s saved menu for future Pie Days. The current event menu will remain unchanged.`,
    confirmLabel: "Save menu",
    onConfirm: saveEventMenuToBakeryNow,
  });

  const saveSavedBakeryMenu = async (items) => {
    if (!bakeryProfile?.id) {
      toast.error("Choose a saved bakery before editing its menu.");
      return null;
    }
    const menuItems = (Array.isArray(items) ? items : []).map((item) => ({
      id: item.id,
      name: bakeryItemName(item).trim(),
      description: item.description || "",
      price: Number(bakeryItemPrice(item)),
      available: item.available !== false && item.active !== false,
    }));
    const saved = await savePieDayBakeryMenu(bakeryProfile.id, menuItems);
    const savedProfile = saved?.id
      ? saved
      : { ...bakeryProfile, menu_items: menuItems };
    setBakeries((current) => [...current.filter((item) => item.id !== savedProfile.id), savedProfile].sort((a, b) => a.name.localeCompare(b.name)));
    setBakeryProfile(savedProfile);
    setBakeryName(savedProfile.name || "");
    setMenu(normalisePieDayItems(savedProfile.menu_items || menuItems));
    return savedProfile;
  };

  const saveSavedBakeryMenuNow = async () => {
    if (!savedMenuDraftMode || !savedMenuDirty) return;
    setBusy("saved-menu");
    try {
      await saveSavedBakeryMenu(menu);
      toast.success("Saved bakery menu updated");
    } catch (saveError) {
      toast.error(saveError.response?.data?.detail || "Could not save the bakery menu");
    } finally { setBusy(""); }
  };

  const saveMenuItem = async (event) => {
    event.preventDefault();
    if (reviewLocked || finalized) {
      toast.error("Cancel the current review before changing the menu.");
      return;
    }
    if (!menuItem?.name.trim() || !menuItem?.price) return;
    setBusy("menu");
    const payload = { id: menuItem.id, name: menuItem.name.trim(), description: menuItem.description || "", price: Number(menuItem.price), available: menuItem.available !== false && menuItem.active !== false };
    try {
      if (savedMenuDraftMode) {
        const nextMenu = menuItem.id
          ? menu.map((item) => item.id === menuItem.id ? { ...item, ...payload } : item)
          : [...menu, payload];
        setMenu(nextMenu);
        toast.success(menuItem.id ? "Saved bakery item updated in draft" : "Saved bakery item added to draft");
        setMenuItem(null);
        return;
      }
      if (!eventId) {
        if (!bakeryProfile?.id) {
          toast.error("Choose a saved bakery before editing its menu.");
          return;
        }
        const nextMenu = menuItem.id
          ? menu.map((item) => item.id === menuItem.id ? { ...item, ...payload } : item)
          : [...menu, payload];
        await saveSavedBakeryMenu(nextMenu);
        toast.success(menuItem.id ? "Saved bakery item updated" : "Saved bakery item added");
        setMenuItem(null);
        return;
      }
      if (menuItem.id) await updatePieDayMenuItem(eventId, menuItem.id, payload);
      else await createPieDayMenuItem(eventId, payload);
      toast.success(menuItem.id ? "Bakery item updated" : "Bakery item added");
      setMenuItem(null);
      await load();
    } catch (menuError) {
      toast.error(menuError.response?.data?.detail || "Could not save bakery item");
    } finally { setBusy(""); }
  };

  const removeMenuItemNow = async (item) => {
    setBusy(`delete-${item.id}`);
    try {
      if (savedMenuDraftMode) {
        setMenu((current) => current.map((menuItemToUpdate) => menuItemToUpdate.id === item.id
          ? { ...menuItemToUpdate, available: false, active: false }
          : menuItemToUpdate));
        toast.success("Saved bakery item archived in draft");
        return;
      }
      if (!eventId) {
        await saveSavedBakeryMenu(menu.map((menuItemToUpdate) => menuItemToUpdate.id === item.id
          ? { ...menuItemToUpdate, available: false, active: false }
          : menuItemToUpdate));
        toast.success("Saved bakery item archived");
        return;
      }
      await deletePieDayMenuItem(eventId, item.id);
      toast.success("Bakery item archived");
      await load();
    } catch (archiveError) {
      toast.error(archiveError.response?.data?.detail || "Could not archive bakery item");
    } finally { setBusy(""); }
  };

  const removeMenuItem = (item) => {
    if (reviewLocked || finalized) {
      toast.error("Cancel the current review before changing the menu.");
      return;
    }
    requestConfirmation({
      title: `Archive ${bakeryItemName(item)}?`,
      description: "The item will stay in the menu history but will no longer be available to employees.",
      confirmLabel: "Archive item",
      danger: true,
      onConfirm: () => removeMenuItemNow(item),
    });
  };

  const permanentlyRemoveMenuItemNow = async (item) => {
    setBusy(`remove-menu-${item.id}`);
    try {
      if (savedMenuDraftMode) {
        setMenu((current) => current.filter((menuItemToRemove) => menuItemToRemove.id !== item.id));
        toast.success("Saved bakery item removed from draft");
        return;
      }
      if (!eventId) {
        await saveSavedBakeryMenu(menu.filter((menuItemToRemove) => menuItemToRemove.id !== item.id));
        toast.success("Saved bakery item permanently removed");
        return;
      }
      await permanentlyDeletePieDayMenuItem(eventId, item.id);
      toast.success("Pie Day item permanently removed");
      await load();
    } catch (removeError) {
      toast.error(removeError.response?.data?.detail || "Could not permanently remove Pie Day item");
    } finally { setBusy(""); }
  };

  const permanentlyRemoveMenuItem = (item) => {
    if (item.available) {
      toast.error("Archive the Pie Day item before permanently removing it.");
      return;
    }
    requestConfirmation({
      title: `Permanently remove ${bakeryItemName(item)}?`,
      description: "This cannot be undone. Continue only if this archived item should be removed permanently.",
      confirmLabel: "Continue",
      danger: true,
      onConfirm: () => requestConfirmation({
        title: `Final check: remove ${bakeryItemName(item)}?`,
        description: "The item will be removed from this Pie Day menu.",
        confirmLabel: "Remove permanently",
        danger: true,
        onConfirm: () => permanentlyRemoveMenuItemNow(item),
      }),
    });
  };

  const canEditMenu = !lifecycleReadOnly && (savedMenuDraftMode || (Boolean(eventId) && lifecycleStatus !== "not_started"));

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
    } catch (reviewError) {
      toast.error(reviewError.response?.data?.detail || "Could not generate Pie Day review");
    } finally { setBusy(""); }
  };

  const cancelReviewNow = async () => {
    setBusy("cancel");
    try {
      await cancelPieDayReview(eventId);
      setReview(null);
      toast.success("Pie Day review cancelled");
      await load();
    } catch (cancelError) {
      toast.error(cancelError.response?.data?.detail || "Could not cancel the review");
    } finally { setBusy(""); }
  };

  const cancelReview = () => requestConfirmation({
    title: "Cancel the current Pie Day review?",
    description: "Orders will remain saved and can be reviewed again. Ordering and setup will reopen after the review is cancelled.",
    confirmLabel: "Cancel review",
    danger: true,
    onConfirm: cancelReviewNow,
  });

  const finalizeNow = async () => {
    setBusy("finalize");
    try {
      const response = await finalizePieDay(eventId);
      toast.success("Pie Day finalized");
      await load();
      setReview(response?.review ? { ...response.review, status: response.status } : { ...(response || {}), status: "finalized", finalized: true });
    } catch (finalizeError) {
      toast.error(finalizeError.response?.data?.detail || "Could not finalize Pie Day");
    } finally { setBusy(""); }
  };

  const finalize = () => {
    if (!review) return;
    const affectedMessage = affectedOrders.length
      ? `${affectedOrders.length} order${affectedOrders.length === 1 ? " needs" : "s need"} reconfirmation. Finalize only after the affected employees have confirmed. `
      : "";
    requestConfirmation({
      title: "Finalize this Pie Day review?",
      description: `${affectedMessage}Final totals and balance adjustments will be recorded.`,
      confirmLabel: "Finalize Pie Day",
      onConfirm: finalizeNow,
    });
  };

  const refreshPieDayAdmin = () => {
    if (savedMenuDirty) {
      toast.error("Save menu before refreshing so your saved-menu edits are not lost.");
      return;
    }
    void load();
  };

  const leavePieDayAdmin = () => {
    if (savedMenuDirty) {
      toast.error("Save menu before leaving so your saved-menu edits are not lost.");
      return;
    }
    navigate(returnRoute);
  };

  if (loading) {
    return (
      <main className="page-scroll-root bg-canvas p-4 sm:p-6" aria-busy="true">
        <div className="mx-auto max-w-7xl space-y-5">
          <Skeleton variant="text" className="w-64" />
          <div className="grid gap-4 rounded-panel border border-border bg-surface p-5 shadow-panel lg:grid-cols-[1fr_18rem]">
            <div className="space-y-3"><Skeleton variant="title" className="w-56" /><Skeleton variant="text" className="w-4/5" /><Skeleton variant="text" className="w-2/3" /></div>
            <Skeleton className="min-h-28" />
          </div>
          <StatePanel variant="loading" title="Loading Pie Day administration" description="Preparing the lifecycle workspace and saved bakery data." />
        </div>
      </main>
    );
  }

  return (
    <main className="page-scroll-root bg-canvas p-4 sm:p-6 touch-auto">
      <div className="mx-auto max-w-7xl pb-10">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Button type="button" data-testid="pie-day-admin-back-btn" variant="ghost" size="sm" onClick={leavePieDayAdmin}>
            <ArrowLeft aria-hidden="true" className="h-5 w-5" />
            {returnRoute === "/employee-select" ? "Back to Employee selection" : "Back to Committee centre"}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={savedMenuDirty} loading={loading} loadingLabel="Refreshing" onClick={refreshPieDayAdmin}>
            <RefreshCw aria-hidden="true" className="h-4 w-4" />
            Refresh
          </Button>
        </div>

        <header className="grid gap-4 rounded-panel border border-primary/20 bg-primary/5 p-5 shadow-panel lg:grid-cols-[minmax(0,1fr)_18rem] lg:p-6">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge variant={lifecycle.variant}>{lifecycle.label}</StatusBadge>
              <span className="text-sm font-semibold text-muted-foreground">Committee workflow</span>
            </div>
            <h1 className="mt-3 text-app-h1 font-semibold text-ink">Pie Day bakery</h1>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Set the bakery and menu, review Pie Day orders, then finalize the exact charges. Affected orders are highlighted for employee reconfirmation.</p>
          </div>
          <aside className="rounded-control border border-primary/15 bg-surface p-4 shadow-control">
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Current event</p>
            <p className="mt-2 text-app-h3 font-semibold text-ink">{status?.bakery_name || selectedBakeryProfile?.name || "No bakery selected"}</p>
            <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div><span className="block text-muted-foreground">Orders</span><strong className="mt-1 block text-app-h3 tabular-nums text-ink">{orders.length}</strong></div>
              <div><span className="block text-muted-foreground">Menu items</span><strong className="mt-1 block text-app-h3 tabular-nums text-ink">{activeItems.length}</strong></div>
            </div>
          </aside>
        </header>

        <section data-testid="pie-day-lifecycle" className="mt-4 rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-5" aria-labelledby="pie-day-lifecycle-title">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-primary/10 text-primary"><CircleAlert aria-hidden="true" className="h-5 w-5" /></div>
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Current lifecycle</p>
                <h2 id="pie-day-lifecycle-title" className="mt-1 text-app-h2 font-semibold text-ink">{lifecycle.label}</h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{lifecycle.message}</p>
              </div>
            </div>
            <div className="grid grid-cols-5 gap-1.5 sm:gap-2" aria-label="Pie Day lifecycle">
              {["Not started", "Setup", "Ordering", "Review", "Finalized"].map((label, index) => (
                <div key={label} className={`min-w-0 rounded-control px-1.5 py-2 text-center text-[11px] font-semibold leading-4 sm:px-2 ${index <= lifecycle.index ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>
                  <span className="block tabular-nums">{index + 1}</span>
                  <span className="mt-0.5 block truncate">{label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {error ? <StatePanel className="mt-4" variant="error" title="Pie Day needs attention" description={error} action={<Button type="button" variant="outline" disabled={savedMenuDirty} onClick={refreshPieDayAdmin}>Try again</Button>} /> : null}

        {eventMenuDirty ? (
          <section data-testid="pie-day-menu-save-notice" className="mt-4 flex flex-col gap-4 rounded-panel border-2 border-warning/40 bg-warning/10 p-4 shadow-panel sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.14em] text-warning">Saved bakery menu differs</p>
              <p className="mt-1 font-semibold text-ink">The current event menu has unsaved changes for {linkedBakeryProfile.name}.</p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">Save it explicitly if this should become the menu used by future Pie Days.</p>
            </div>
            <Button type="button" variant="primary" data-testid="save-pie-day-menu-btn" loading={busy === "save-menu-to-bakery"} loadingLabel="Saving menu" onClick={saveEventMenuToBakery}>Save menu</Button>
          </section>
        ) : null}

        {lifecycleStatus !== "not_started" ? (
          <nav aria-label="Pie Day admin sections" className="sticky top-0 z-sticky mt-5 rounded-panel border border-border bg-surface/95 p-1.5 shadow-panel backdrop-blur">
            <SegmentedControl
              ariaLabel="Pie Day admin sections"
              value={activePanel}
              onValueChange={setActivePanel}
              options={[
                { value: "orders", label: `Orders ${orders.length}` },
                { value: "bakery", label: `Bakery & menu ${activeItems.length}` },
                { value: "history", label: `History & refunds ${history.length}` },
              ]}
            />
          </nav>
        ) : null}

        {activePanel === "orders" && lifecycleStatus !== "not_started" ? (
          <section className="mt-5 rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-6" aria-labelledby="pie-day-order-review-title">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Pie Day order review</p>
                <h2 id="pie-day-order-review-title" className="mt-1 text-app-h2 font-semibold text-ink">{orders.length} current order{orders.length === 1 ? "" : "s"}</h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{finalized ? "Finalized totals are read-only." : reviewLocked ? "Review is open; ordering and setup edits are paused." : "Review every card before generating the final Pie Day review."}</p>
              </div>
              {affectedOrders.length > 0 ? <StatusBadge variant="warning">{affectedOrders.length} need attention</StatusBadge> : null}
            </div>

            {(review || finalized) ? (
              <div className="mt-5 rounded-panel border border-border bg-muted/60 p-3">
                <Tabs value={reviewTab} onValueChange={setReviewTab}>
                  <TabsList aria-label="Pie Day review views" className="w-full">
                    <TabsTrigger data-testid="pie-day-review-aggregate-tab" value="aggregate" onClick={() => setReviewTab("aggregate")} className="flex-1">Aggregate review</TabsTrigger>
                    <TabsTrigger data-testid="pie-day-review-individual-tab" value="individual" onClick={() => setReviewTab("individual")} className="flex-1">Individual orders</TabsTrigger>
                  </TabsList>
                  {reviewTab === "aggregate" ? (
                    <TabsContent value="aggregate" data-testid="pie-day-review-aggregate" className="mt-4">
                    <div className="rounded-panel border border-border bg-surface p-4">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div><h3 className="text-app-h3 font-semibold text-ink">Items to order</h3><p className="mt-1 text-sm text-muted-foreground">Combined quantities and prices for the bakery phone order.</p></div>
                        <div className="text-left sm:text-right"><span className="block text-xs font-bold uppercase tracking-wide text-muted-foreground">Combined total</span><strong className="mt-1 block text-app-h2 tabular-nums text-ink">${money(aggregateSnapshot.gross_total)}</strong></div>
                      </div>
                      {(aggregateSnapshot.item_totals || []).length ? (
                        <Table className="mt-4">
                          <TableHeader><TableRow><TableHead>Item</TableHead><TableHead className="text-right">Qty</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
                          <TableBody>{(aggregateSnapshot.item_totals || []).map((row) => <TableRow key={row.menu_item_id || row.item_name}><TableCell className="font-medium">{row.item_name}</TableCell><TableCell className="text-right tabular-nums">{row.quantity}</TableCell><TableCell className="text-right tabular-nums">${money(row.total)}</TableCell></TableRow>)}</TableBody>
                          <TableFooter><TableRow><TableCell colSpan="2" className="font-semibold">Combined total</TableCell><TableCell className="text-right font-bold tabular-nums">${money(aggregateSnapshot.gross_total)}</TableCell></TableRow></TableFooter>
                        </Table>
                      ) : <p className="mt-4 rounded-control bg-muted p-3 text-sm text-muted-foreground">No items to order.</p>}
                    </div>
                    </TabsContent>
                  ) : null}
                  {reviewTab === "individual" ? (
                    <TabsContent value="individual" data-testid="pie-day-review-individual" className="mt-4 space-y-2">
                    {snapshotOrders.length ? snapshotOrders.map((order, index) => <PieDayIndividualOrder key={order.id || order.order_id || index} order={order} index={index} showAttention />) : <p className="rounded-control bg-surface p-4 text-sm text-muted-foreground">No individual Pie Day orders.</p>}
                    </TabsContent>
                  ) : null}
                </Tabs>
              </div>
            ) : (
              <div className="mt-5 space-y-2">
                {orders.length ? orders.map((order, index) => (
                  <div key={order.id || order.order_id || index} className="flex flex-col gap-3 rounded-control border border-border bg-muted/50 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div><p className="font-semibold text-ink">{order.employee_name || order.employee?.display_name || "Employee"}</p><p className="mt-1 text-sm text-muted-foreground">{order.status || "Submitted"} · <span className="tabular-nums">${money(order.total_amount ?? order.total ?? order.amount)}</span></p></div>
                    {pieDayOrderNeedsAttention(order) ? <StatusBadge variant="warning">{pieDayOrderAttentionLabel(order)}</StatusBadge> : <StatusBadge variant="success">No changes</StatusBadge>}
                  </div>
                )) : <p className="rounded-control bg-muted p-5 text-sm text-muted-foreground">No current Pie Day orders.</p>}
              </div>
            )}

            {review ? <div className={`mt-5 flex gap-3 rounded-panel border p-4 ${finalized ? "border-success/25 bg-success/10" : "border-primary/20 bg-primary/5"}`}><div className="mt-0.5">{finalized ? <CheckCircle2 aria-hidden="true" className="h-5 w-5 text-success" /> : <CircleAlert aria-hidden="true" className="h-5 w-5 text-primary" />}</div><div><p className="font-semibold text-ink">{finalized ? "Pie Day finalized" : "Pie Day review ready"}</p><p className="mt-1 text-sm leading-6 text-muted-foreground">{review.message || `${review.order_count ?? orders.length} order${(review.order_count ?? orders.length) === 1 ? "" : "s"} reviewed.`}</p>{affectedOrders.length > 0 && !finalized ? <p className="mt-2 text-sm font-semibold text-warning">{affectedOrders.length} affected order{affectedOrders.length === 1 ? "" : "s"} need reconfirmation.</p> : null}</div></div> : null}

            {review && !finalized ? (
              <section data-testid="pie-day-review-instructions" className="mt-5 rounded-panel border border-warning/25 bg-warning/10 p-4 sm:p-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-warning">Before you finalize</p>
                    <h3 className="mt-1 text-app-h3 font-semibold text-ink">Confirm the bakery order</h3>
                    <ol className="mt-3 space-y-2 text-sm leading-6 text-muted-foreground">
                      <li><span className="font-bold text-warning">1.</span> Check the combined item quantities and prices above.</li>
                      <li><span className="font-bold text-warning">2.</span> Call the bakery to confirm availability, prices, and pickup time.</li>
                      <li><span className="font-bold text-warning">3.</span> If anything changed, choose <strong className="text-ink">Cancel review</strong>, amend the orders or menu, and generate a new review.</li>
                      <li><span className="font-bold text-warning">4.</span> Once the bakery confirms, arrange pickup and choose <strong className="text-ink">Finalize Pie Day</strong>.</li>
                    </ol>
                  </div>
                  <div className="min-w-0 rounded-control border border-warning/25 bg-surface p-4 lg:w-64">
                    <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Bakery contact</p>
                    <p className="mt-1 font-semibold text-ink">{status?.bakery_name || selectedBakeryProfile?.name || "Selected bakery"}</p>
                      {bakeryPhone ? <a className="mt-2 inline-flex min-h-14 items-center gap-2 font-semibold text-primary underline decoration-2 underline-offset-2" href={`tel:${bakeryPhone}`}><Phone aria-hidden="true" className="h-4 w-4" />{bakeryPhone}</a> : <p className="mt-1 text-sm text-muted-foreground">No phone recorded in the bakery profile.</p>}
                    {bakeryAddress ? <p className="mt-2 flex items-start gap-2 text-sm leading-5 text-muted-foreground"><MapPin aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />{bakeryAddress}</p> : null}
                  </div>
                </div>
              </section>
            ) : null}

            <div className="sticky bottom-3 z-sticky mt-6 flex flex-wrap gap-2 rounded-panel border border-border bg-surface/95 p-3 shadow-floating backdrop-blur">
              {finalized ? (
                <StatusBadge variant="success">Finalized totals are read-only</StatusBadge>
              ) : review ? (
                <>
                  <Button type="button" variant="outline" loading={busy === "cancel"} loadingLabel="Cancelling" onClick={cancelReview}>Cancel review</Button>
                  <Button type="button" className="flex-1 bg-success text-success-foreground hover:bg-success/90" loading={busy === "finalize"} loadingLabel="Finalizing" onClick={finalize}>Finalize Pie Day</Button>
                </>
              ) : (
                <Button type="button" variant="primary" className="w-full" disabled={busy === "review" || !eventId} loading={busy === "review"} loadingLabel="Generating review" onClick={generateReview}>Generate Pie Day sheet</Button>
              )}
            </div>
          </section>
        ) : null}

        {(activePanel === "bakery" || lifecycleStatus === "not_started") ? (
          <div className="mt-5 space-y-5">
            {lifecycleStatus === "not_started" ? (
              <section data-testid="pie-day-prestart-chooser" className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-6">
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-warning/10 text-warning"><Phone aria-hidden="true" className="h-5 w-5" /></div>
                  <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Bakery & menu</p><h2 className="mt-1 text-app-h2 font-semibold text-ink">Choose a saved bakery</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">Choose the bakery for this Pie Day, then decide whether to start ordering or review its reusable menu first.</p></div>
                </div>

                <div className="mt-5">
                  <SearchableSelect
                    label="Choose bakery"
                    options={activeBakeries}
                    value={preStartSelectedBakery?.id || ""}
                    onValueChange={(value) => {
                      const profile = activeBakeries.find((item) => String(item.id) === String(value));
                      if (profile) chooseBakeryProfile(profile);
                    }}
                    getOptionValue={(profile) => profile.id}
                    getOptionLabel={(profile) => `${profile.name} · ${(profile.menu_items || []).length} items`}
                    getOptionKeywords={(profile) => `${profile.name} ${profile.phone || ""} ${profile.address || ""}`}
                    placeholder="Choose a saved bakery"
                    searchPlaceholder="Search saved bakeries"
                    emptyMessage="No saved active bakeries match."
                    disabled={savedMenuDirty}
                  />
                </div>

                {preStartSelectedBakery ? (
                  <div className="mt-4 rounded-panel border border-border bg-muted/50 p-4">
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Selected bakery</p>
                    <p className="mt-1 text-app-h3 font-semibold text-ink">{preStartSelectedBakery.name}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{preStartSelectedBakery.phone || "No phone"} · {preStartSelectedBakery.address || "No address"}</p>
                    {preStartMode === "edit" ? (
                      <div data-testid="pie-day-saved-menu-actions" className="mt-4 grid gap-3 sm:grid-cols-2">
                        <Button type="button" data-testid="pie-day-start-btn" variant="primary" disabled={savedMenuDirty || busy === "prestart-start"} loading={busy === "prestart-start"} loadingLabel="Starting Pie Day" onClick={startSelectedPieDay}>Start Pie Day</Button>
                        <Button type="button" data-testid="save-pie-day-saved-menu-btn" variant="outline" disabled={!savedMenuDirty || busy === "saved-menu"} loading={busy === "saved-menu"} loadingLabel="Saving menu" onClick={saveSavedBakeryMenuNow}><Save aria-hidden="true" className="h-5 w-5" /> Save menu</Button>
                      </div>
                    ) : (
                      <div data-testid="pie-day-prestart-actions" className="mt-4 grid gap-3 sm:grid-cols-2">
                        <Button type="button" data-testid="pie-day-start-btn" variant="primary" disabled={busy === "prestart-start"} loading={busy === "prestart-start"} loadingLabel="Starting Pie Day" onClick={startSelectedPieDay}>Start Pie Day</Button>
                        <Button type="button" data-testid="pie-day-edit-menu-btn" variant="outline" onClick={openSavedBakeryMenu}><Edit aria-hidden="true" className="h-5 w-5" /> Edit/View Menu</Button>
                      </div>
                    )}
                    {preStartMode === "edit" ? (
                      <p role="status" className={`mt-3 rounded-control px-3 py-2 text-sm leading-5 ${savedMenuDirty ? "bg-warning/15 font-semibold text-ink" : "bg-primary/5 text-muted-foreground"}`}>
                        {savedMenuDirty ? "Save menu before starting Pie Day or switching bakeries." : "Menu edits stay local until you choose Save menu."}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </section>
            ) : null}

            {lifecycleStatus !== "not_started" ? (
              <>
            <section className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-6">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-warning/10 text-warning"><Phone aria-hidden="true" className="h-5 w-5" /></div>
                <div><p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Bakery profile</p><h2 className="mt-1 text-app-h2 font-semibold text-ink">Choose the bakery</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">Selecting a saved profile loads its reusable menu into this event draft.</p></div>
              </div>

              <div className="mt-5">
                <SearchableSelect
                  label="Saved active bakeries"
                  options={activeBakeries}
                  value={selectedBakeryProfile?.id || ""}
                  onValueChange={(value) => {
                    const profile = activeBakeries.find((item) => String(item.id) === String(value));
                    if (profile) chooseBakeryProfile(profile);
                  }}
                  getOptionValue={(profile) => profile.id}
                  getOptionLabel={(profile) => `${profile.name} · ${(profile.menu_items || []).length} items`}
                  getOptionKeywords={(profile) => `${profile.name} ${profile.phone || ""} ${profile.address || ""}`}
                  placeholder="Choose a saved bakery"
                  searchPlaceholder="Search saved bakeries"
                  emptyMessage="No saved active bakeries match."
                  disabled={reviewLocked}
                />
              </div>

              {(selectedBakeryProfile || status?.bakery_name) ? (
                <div className="mt-4 grid gap-4 rounded-panel border border-border bg-muted/50 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <div>
                    <p className="font-semibold text-ink">{selectedBakeryProfile?.name || status?.bakery_name}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{selectedBakeryProfile?.phone || status?.bakery_phone || "No phone"} · {selectedBakeryProfile?.address || status?.bakery_address || "No address"}</p>
                    <p className="mt-1 text-xs font-semibold text-muted-foreground">{(selectedBakeryProfile?.menu_items || menu).length} saved menu items</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {selectedBakeryProfile ? <Button type="button" variant="outline" size="sm" disabled={lifecycleReadOnly} onClick={() => setBakeryProfile({ ...selectedBakeryProfile, menu_items: [...(selectedBakeryProfile.menu_items || [])] })}><Edit aria-hidden="true" className="h-4 w-4" /> Edit profile</Button> : null}
                    {selectedBakeryProfile && selectedBakeryProfile.active !== false ? <Button type="button" variant="destructive" size="sm" disabled={lifecycleReadOnly} onClick={() => archiveBakery(selectedBakeryProfile)}><Archive aria-hidden="true" className="h-4 w-4" /> Archive</Button> : null}
                  </div>
                </div>
              ) : null}

              {archivedBakeries.length > 0 ? (
                <details className="mt-4 rounded-panel border border-border">
                  <summary className="cursor-pointer list-none px-4 py-4 font-semibold text-ink">Archived bakery profiles ({archivedBakeries.length})</summary>
                  <div className="space-y-2 border-t border-border p-4">
                    {archivedBakeries.map((profile) => (
                      <div key={profile.id} className="flex flex-wrap items-center justify-between gap-3 rounded-control bg-muted p-3">
                        <span className="font-semibold text-ink">{profile.name}</span>
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" variant="outline" size="sm" disabled={lifecycleReadOnly || busy === `restore-${profile.id}`} loading={busy === `restore-${profile.id}`} loadingLabel="Restoring" onClick={() => restoreBakery(profile)}>Restore</Button>
                          <Button type="button" variant="destructive" size="sm" disabled={lifecycleReadOnly || busy === `remove-bakery-${profile.id}`} onClick={() => permanentlyRemoveBakery(profile)}>Remove</Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}

              {!lifecycleReadOnly && !bakeryProfile ? <Button type="button" variant="outline" className="mt-4" onClick={() => setBakeryProfile({ name: "", phone: "", address: "", active: true, menu_items: [] })}><Plus aria-hidden="true" className="h-5 w-5" /> Add bakery profile</Button> : null}
              {!lifecycleReadOnly && bakeryProfile ? (
                <form onSubmit={(event) => { event.preventDefault(); saveBakeryProfile(); }} className="mt-4 rounded-panel border border-warning/25 bg-warning/10 p-4">
                  <div className="flex items-center justify-between gap-3"><h3 className="text-app-h3 font-semibold text-ink">{bakeryProfile.id ? "Edit bakery profile" : "Add bakery profile"}</h3><Button type="button" variant="ghost" size="sm" onClick={() => setBakeryProfile(null)}>Cancel</Button></div>
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Name</span><Input required value={bakeryProfile.name || ""} onChange={(event) => setBakeryProfile((current) => ({ ...current, name: event.target.value }))} /></label>
                    <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Phone</span><Input value={bakeryProfile.phone || ""} onChange={(event) => setBakeryProfile((current) => ({ ...current, phone: event.target.value }))} /></label>
                    <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Address</span><Input value={bakeryProfile.address || ""} onChange={(event) => setBakeryProfile((current) => ({ ...current, address: event.target.value }))} /></label>
                  </div>
                  <Button type="submit" variant="primary" className="mt-4" loading={busy === "bakery"} loadingLabel="Saving profile">Save bakery profile</Button>
                </form>
              ) : null}
            </section>

            {!lifecycleReadOnly ? (
              <form onSubmit={saveConfig} className="rounded-panel border border-primary/20 bg-primary/5 p-4 shadow-panel sm:p-6">
                <div className="flex items-start gap-3"><Save aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-primary" /><div><h2 className="text-app-h3 font-semibold text-ink">{lifecycleStatus === "active" ? "Update this Pie Day" : "Open this Pie Day"}</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">Choose a saved bakery above or enter a one-off name, then save the menu below.</p></div></div>
                <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                  <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Bakery name</span><Input required value={bakeryName} onChange={(event) => { setBakeryName(event.target.value); setBakeryProfile(null); }} placeholder="e.g. Central Bakery" /></label>
                  <Button type="submit" variant="primary" loading={busy === "config"} loadingLabel="Saving settings">{lifecycleStatus === "active" ? "Save bakery settings" : "Open Pie Day"}</Button>
                </div>
                {status?.id && lifecycleStatus !== "finalized" ? <Button type="button" variant="destructive" className="mt-3" loading={busy === "restart"} loadingLabel="Restarting" onClick={restartEvent}>Cancel and choose a different bakery</Button> : null}
              </form>
            ) : null}

            {finalized ? (
              <form onSubmit={saveConfig} className="rounded-panel border border-primary/20 bg-primary/5 p-4 shadow-panel sm:p-6">
                <div className="flex items-start gap-3"><Plus aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-primary" /><div><h2 className="text-app-h3 font-semibold text-ink">Start the next Pie Day</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">The finalized event stays read-only. Choose an active saved bakery above to load its menu into the next-event draft.</p></div></div>
                <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"><label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Next bakery name</span><Input required value={nextEventDraft.bakeryName} onChange={(event) => setNextEventDraft((current) => ({ ...current, bakeryName: event.target.value, bakeryProfile: null }))} placeholder="Choose a saved bakery" /></label><Button type="submit" variant="primary" disabled={busy === "config" || !nextEventDraft.menu.length} loading={busy === "config"} loadingLabel="Starting next event">Start next Pie Day</Button></div>
                <p className="mt-3 text-sm font-semibold text-primary">{nextEventDraft.bakeryProfile ? `${nextEventDraft.menu.length} menu item${nextEventDraft.menu.length === 1 ? "" : "s"} loaded from ${nextEventDraft.bakeryProfile.name}.` : "Select an active saved bakery above to load its menu."}</p>
              </form>
            ) : null}
              </>
            ) : null}

            {(lifecycleStatus !== "not_started" || savedMenuDraftMode) ? (
            <section data-testid={savedMenuDraftMode ? "pie-day-saved-menu-editor" : "pie-day-event-menu-editor"} className="rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Bakery menu</p><h2 className="mt-1 text-app-h2 font-semibold text-ink">{menu.length} menu item{menu.length === 1 ? "" : "s"}</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">{savedMenuDraftMode ? `Editing ${bakeryProfile.name}'s saved menu here does not start Pie Day.` : eventId ? "Active items appear in the Pie Day category. Existing orders keep their recorded prices." : bakeryProfile?.id ? `Editing ${bakeryProfile.name}'s saved menu here does not start Pie Day.` : "Choose a saved bakery above to edit its reusable menu without starting Pie Day."}</p></div><Button type="button" data-testid="pie-day-add-menu-item-btn" variant="primary" disabled={!canEditMenu} onClick={() => setMenuItem(blankMenuItem())}><Plus aria-hidden="true" className="h-5 w-5" /> Add item</Button></div>
              <div className="mt-5 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto]"><label className="relative block"><span className="sr-only">Search menu</span><Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" /><Input type="search" value={menuQuery} onChange={(event) => setMenuQuery(event.target.value)} placeholder="Search menu" className="pl-12" /></label><SegmentedControl ariaLabel="Menu visibility" value={menuVisibility} onValueChange={setMenuVisibility} options={[{ value: "active", label: "Active" }, { value: "all", label: "All" }, { value: "archived", label: "Archived" }]} className="lg:w-[20rem]" /></div>
              {visibleMenu.length ? (
                <div className="mt-4 divide-y divide-border rounded-panel border border-border">
                  {visibleMenu.map((item) => (
                    <div key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0"><p className="truncate font-semibold text-ink">{bakeryItemName(item)}</p><p className="mt-1 text-sm text-muted-foreground tabular-nums">${money(bakeryItemPrice(item))}{item.description ? ` · ${item.description}` : ""}</p></div>
                      <div className="flex flex-wrap items-center gap-2"><StatusBadge variant={item.available ? "success" : "neutral"}>{item.available ? "Active" : "Archived"}</StatusBadge><Button type="button" variant="outline" size="sm" disabled={!canEditMenu} onClick={() => setMenuItem({ ...item, price: String(item.price), max_quantity: item.max_quantity == null ? "" : String(item.max_quantity) })}><Edit aria-hidden="true" className="h-4 w-4" /> Edit</Button>{item.available ? <Button type="button" variant="destructive" size="sm" disabled={!canEditMenu || busy === `delete-${item.id}`} onClick={() => removeMenuItem(item)}><Archive aria-hidden="true" className="h-4 w-4" /> Archive</Button> : <Button type="button" variant="destructive" size="sm" disabled={!canEditMenu || busy === `remove-menu-${item.id}`} onClick={() => permanentlyRemoveMenuItem(item)}><Trash2 aria-hidden="true" className="h-4 w-4" /> Remove</Button>}</div>
                    </div>
                  ))}
                </div>
              ) : <StatePanel className="mt-4" variant="empty" title="No matching menu items" description="Try a different filter or add a new bakery item." />}
            </section>
            ) : null}

            {!lifecycleReadOnly && lifecycleStatus !== "not_started" ? (
              <details className="rounded-panel border border-border bg-surface shadow-panel">
                <summary className="cursor-pointer list-none px-4 py-4 font-semibold text-ink sm:px-6">Advanced tools · Import bakery workbook</summary>
                <div className="border-t border-border p-4 sm:p-6"><p className="text-sm leading-6 text-muted-foreground">Import reusable bakery profiles from the workbook Database tab. Preview first; this does not change an active event.</p><div className="mt-4 flex flex-wrap items-center gap-3"><label className="flex min-h-14 cursor-pointer items-center gap-2 rounded-control border border-primary/30 bg-primary/5 px-4 font-semibold text-primary focus-within:ring-[3px] focus-within:ring-primary/40"><Upload aria-hidden="true" className="h-5 w-5" /> Choose workbook<input key={catalogueInputKey} type="file" accept=".xlsx,.xlsm" onChange={previewCatalogue} className="sr-only" /></label>{catalogueFile ? <span className="text-sm font-semibold text-ink">{catalogueFile.name}</span> : null}{busy === "catalogue-preview" ? <span className="text-sm text-primary" role="status">Reading workbook...</span> : null}</div>{cataloguePreview ? <div className="mt-4 rounded-panel border border-primary/20 bg-primary/5 p-4"><p className="font-semibold text-ink">{cataloguePreview.bakeries?.length || 0} profiles ready to import</p><p className="mt-1 text-sm text-muted-foreground">{cataloguePreview.bakeries?.reduce((total, bakery) => total + (bakery.menu_items?.length || 0), 0) || 0} priced items found.</p><Button type="button" variant="primary" className="mt-3" loading={busy === "catalogue-import"} loadingLabel="Importing" onClick={importCatalogue}>Import profiles</Button>{cataloguePreview.warnings?.length > 0 ? <p className="mt-3 text-sm text-warning">{cataloguePreview.warnings.length} warning{cataloguePreview.warnings.length === 1 ? "" : "s"} to review before importing.</p> : null}</div> : null}</div>
              </details>
            ) : null}
          </div>
        ) : null}

        {activePanel === "history" && lifecycleStatus !== "not_started" ? (
          <section className="mt-5 rounded-panel border border-border bg-surface p-4 shadow-panel sm:p-6">
            <div className="flex items-start gap-3"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-muted text-muted-foreground"><History aria-hidden="true" className="h-6 w-6" /></div><div><p className="text-xs font-bold uppercase tracking-[0.14em] text-muted-foreground">Audit trail</p><h2 className="mt-1 text-app-h2 font-semibold text-ink">History & order corrections</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">Choose the latest finalized Pie Day order to refund missing items, correct quantities, or record a changed price. Every correction is append-only.</p></div></div>

            {finalized ? (
              <form onSubmit={recordRefund} className="mt-6 rounded-panel border border-border bg-muted/50 p-4">
                <h3 className="text-app-h3 font-semibold text-ink">Record a refund</h3>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">Refunds remain separate append-only records against the finalized event.</p>
                <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_10rem_minmax(0,1fr)_auto] lg:items-end">
                  <SearchableSelect label="Employee" options={employeeRows} value={refund.employee_id} onValueChange={(value) => setRefund((current) => ({ ...current, employee_id: value }))} getOptionValue={(row) => row.employee_id} getOptionLabel={(row) => row.employee_name} getOptionKeywords={(row) => `${row.employee_name} ${row.employee_id}`} placeholder="Choose employee" searchPlaceholder="Search employees" emptyMessage="No employee matches." />
                  <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Refund $</span><Input required min="0.01" step="0.01" inputMode="decimal" value={refund.amount} onChange={(event) => setRefund((current) => ({ ...current, amount: event.target.value }))} /></label>
                  <label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Reason</span><Input required minLength="3" value={refund.reason} onChange={(event) => setRefund((current) => ({ ...current, reason: event.target.value }))} /></label>
                  <Button type="submit" variant="primary" loading={busy === "refund"} loadingLabel="Saving refund">Record refund</Button>
                </div>
              </form>
            ) : null}
            {refundReceipt ? <div data-testid="pie-day-refund-receipt" role="status" className="mt-4 rounded-control border border-success/25 bg-success/10 p-4 text-sm text-ink"><strong>{refundReceipt.label || "Pie Day adjustment"} committed</strong><span className="ml-2 tabular-nums">${money(refundReceipt.amount)} · balance ${money(refundReceipt.balance_before ?? refundReceipt.committed_balance_before)} to ${money(refundReceipt.balance_after ?? refundReceipt.committed_balance_after)}</span></div> : null}

            {history.length ? (
              <div className="mt-5 space-y-3">
                {history.map((entry, entryIndex) => {
                  const aggregate = entry.aggregate_snapshot || { item_totals: entry.item_totals || [] };
                  const individual = entry.individual_snapshot || entry.order_snapshot || [];
                  const canCorrect = entry.can_correct ?? entryIndex === 0;
                  const correctionLabel = (entry.is_latest ?? (entryIndex === 0)) ? "Latest order" : canCorrect ? "Unfrozen order" : "Historical record";
                  return (
                    <details key={entry.id} className="rounded-panel border border-border bg-muted/50 p-4">
                      <summary className="cursor-pointer list-none"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-ink">{entry.event_date} · {entry.bakery_name}</strong><strong className="tabular-nums text-ink">${money(entry.net_sales)} net</strong></div><p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">Original ${money(entry.gross_sales)} · refunds ${money(entry.refunds)}{entry.adjustment_charges ? ` · added charges $${money(entry.adjustment_charges)}` : ""}<StatusBadge variant={canCorrect ? "primary" : "neutral"}>{correctionLabel}</StatusBadge></p></summary>
                      <div className="mt-4 grid gap-4 border-t border-border pt-4 lg:grid-cols-2">
                        <div data-testid={`pie-day-history-aggregate-${entry.id}`} className="rounded-control border border-border bg-surface p-4"><h3 className="font-semibold text-ink">Aggregate snapshot</h3><p className="mt-1 text-xs text-muted-foreground">Original bakery quantities</p><div className="mt-3 space-y-2 text-sm">{(aggregate.item_totals || []).map((row) => <div key={row.menu_item_id || row.item_name} className="flex justify-between gap-3"><span>{row.quantity} × {row.item_name}</span><strong className="tabular-nums text-ink">${money(row.total)}</strong></div>)}</div></div>
                        <div data-testid={`pie-day-history-individual-${entry.id}`} className="rounded-control border border-border bg-surface p-4"><h3 className="font-semibold text-ink">Individual order snapshot</h3><p className="mt-1 text-xs text-muted-foreground">Tap a person to expand their items.</p><div className="mt-3 space-y-2">{individual.length ? individual.map((order, index) => <PieDayIndividualOrder key={order.id || order.order_id || index} order={order} index={index} onAdjust={canCorrect ? (selectedOrder) => openOrderAdjustment(entry.id, selectedOrder) : undefined} />) : <span className="text-sm text-muted-foreground">No individual orders.</span>}</div></div>
                      </div>
                    </details>
                  );
                })}
              </div>
            ) : <StatePanel className="mt-5" variant="empty" title="No finalized Pie Day history" description="Finalized events and their immutable snapshots will appear here." />}
          </section>
        ) : null}
      </div>

      <Dialog open={Boolean(orderAdjustment)} onOpenChange={(open) => { if (!open) setOrderAdjustment(null); }}>
        <DialogContent className="max-w-2xl overflow-hidden p-0">
          {orderAdjustment ? (
            <form onSubmit={submitOrderAdjustment} className="flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col">
              <DialogHeader className="border-b border-border px-6 pb-4 pt-6 pr-20 text-left"><StatusBadge variant="warning" className="w-fit">Pie Day order correction</StatusBadge><DialogTitle className="mt-2">Refund or adjust {orderAdjustment.employeeName}</DialogTitle><DialogDescription>Set what was actually supplied. A lower total creates a refund credit; a higher total creates an additional Pie Day charge. The original order remains unchanged.</DialogDescription></DialogHeader>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-6">
                <div className="space-y-3">{orderAdjustment.lines.map((line, index) => <div key={line.menu_item_id} className="rounded-panel border border-border bg-muted/50 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-ink">{line.menu_item_name}</strong><span className="text-xs font-semibold text-muted-foreground">Originally up to {line.original_quantity} unit{line.original_quantity === 1 ? "" : "s"}</span></div><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Quantity supplied</span><Input required min="0" max={line.original_quantity} step="1" inputMode="numeric" value={line.quantity} onChange={(event) => setOrderAdjustment((current) => ({ ...current, lines: current.lines.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: event.target.value } : item) }))} /></label><label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Price each</span><Input required min="0" step="0.01" inputMode="decimal" value={line.unit_price} onChange={(event) => setOrderAdjustment((current) => ({ ...current, lines: current.lines.map((item, itemIndex) => itemIndex === index ? { ...item, unit_price: event.target.value } : item) }))} /></label></div></div>)}</div>
                <div className="mt-4 grid gap-3 rounded-panel bg-muted p-4 sm:grid-cols-3"><div><span className="block text-xs font-bold uppercase tracking-wide text-muted-foreground">Current total</span><strong className="mt-1 block text-app-h3 tabular-nums text-ink">${money(orderAdjustment.currentTotal)}</strong></div><div><span className="block text-xs font-bold uppercase tracking-wide text-muted-foreground">Corrected total</span><strong className="mt-1 block text-app-h3 tabular-nums text-ink">${money(orderAdjustmentTotal)}</strong></div><div><span className="block text-xs font-bold uppercase tracking-wide text-muted-foreground">Balance change</span><strong className={orderAdjustmentDelta < 0 ? "mt-1 block text-app-h3 text-success" : "mt-1 block text-app-h3 text-warning"}>{orderAdjustmentDelta < 0 ? "Refund credit" : "Additional charge"} {orderAdjustmentDelta === 0 ? "not changed" : `$${money(Math.abs(orderAdjustmentDelta))}`}</strong></div></div>
                <label className="mt-4 block"><span className="mb-2 block text-sm font-semibold text-ink">Reason</span><Input required minLength="3" value={orderAdjustmentReason} onChange={(event) => setOrderAdjustmentReason(event.target.value)} placeholder="e.g. 1 steak pie unavailable" /></label>
              </div>
              <DialogFooter className="border-t border-border p-6 sm:flex-row"><Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => setOrderAdjustment(null)}>Cancel</Button><Button type="submit" variant="primary" className="w-full sm:flex-1" disabled={orderAdjustmentDelta === 0 || orderAdjustmentReason.trim().length < 3} loading={busy === "order-adjustment"} loadingLabel="Saving correction">{orderAdjustmentDelta < 0 ? "Record refund" : "Record additional charge"}</Button></DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(menuItem)} onOpenChange={(open) => { if (!open) setMenuItem(null); }}>
        <DialogContent className="max-w-xl overflow-hidden p-0">
          {menuItem ? (
            <form onSubmit={saveMenuItem} className="flex max-h-[calc(100dvh-2rem)] min-h-0 flex-col">
              <DialogHeader className="border-b border-border px-6 pb-4 pt-6 pr-20 text-left"><StatusBadge variant="success" className="w-fit">Bakery menu</StatusBadge><DialogTitle className="mt-2">{menuItem.id ? "Edit item" : "Add item"}</DialogTitle><DialogDescription>Keep the employee-facing item name, description, price, and availability current.</DialogDescription></DialogHeader>
              <div className="min-h-0 flex-1 overflow-y-auto space-y-4 p-6"><label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Name</span><Input required value={menuItem.name} onChange={(event) => setMenuItem((current) => ({ ...current, name: event.target.value }))} /></label><label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Description (optional)</span><Textarea value={menuItem.description || ""} onChange={(event) => setMenuItem((current) => ({ ...current, description: event.target.value }))} /></label><label className="block"><span className="mb-2 block text-sm font-semibold text-ink">Price</span><Input required inputMode="decimal" value={menuItem.price} onChange={(event) => setMenuItem((current) => ({ ...current, price: event.target.value }))} /></label><label className="flex min-h-14 items-center gap-3 font-semibold text-ink"><Input type="checkbox" checked={menuItem.available !== false && menuItem.active !== false} onChange={(event) => setMenuItem((current) => ({ ...current, available: event.target.checked, active: event.target.checked }))} className="h-6 w-6 min-h-0 w-auto" /> Available to employees</label></div>
              <DialogFooter className="border-t border-border p-6 sm:flex-row"><Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => setMenuItem(null)}>Cancel</Button><Button type="submit" variant="primary" className="w-full sm:flex-1" loading={busy === "menu"} loadingLabel="Saving item">Save item</Button></DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>

      <ConfirmationDialog confirmation={confirmation} onClose={closeConfirmation} onConfirm={confirmPendingAction} />
    </main>
  );
};

export default PieDayAdmin;
