import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, CircleAlert, Edit, Plus, RefreshCw, Save, Trash2, X, Download, History, Phone, Archive, FileSpreadsheet, Upload } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  cancelPieDayReview,
  createPieDayMenuItem,
  createPieDayReview,
  deletePieDayMenuItem,
  permanentlyDeletePieDayMenuItem,
  downloadPieDayFinal,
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

const listFrom = (value, key) => (Array.isArray(value) ? value : value?.[key] || value?.orders || value?.items || []);

const PieDayAdmin = () => {
  const navigate = useNavigate();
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
  const [draftWorkbook, setDraftWorkbook] = useState(null);
  const [catalogueFile, setCatalogueFile] = useState(null);
  const [cataloguePreview, setCataloguePreview] = useState(null);
  const [catalogueInputKey, setCatalogueInputKey] = useState(0);
  const [nextEventDraft, setNextEventDraft] = useState(blankNextEventDraft);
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

  const downloadDraft = () => {
    if (!draftWorkbook) return;
    const binary = window.atob(draftWorkbook);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const url = window.URL.createObjectURL(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `DRAFT - Pie Day Review - ${status?.event_date || "today"}.xlsx`;
    document.body.appendChild(link); link.click(); link.remove(); window.URL.revokeObjectURL(url);
  };

  const recordRefund = async (event) => {
    event.preventDefault();
    if (!eventId || !refund.employee_id || !refund.amount || !refund.reason.trim()) return;
    setBusy("refund");
    try {
      await createPieDayRefund(eventId, { employee_id: refund.employee_id, amount: Number(refund.amount), reason: refund.reason.trim() });
    } catch (error) {
      // A failed POST means no refund was recorded. Keep the form available so
      // staff can correct the request and retry.
      toast.error(error.response?.data?.detail || "Could not record the refund");
      setBusy("");
      return;
    }
    setRefund({ employee_id: "", amount: "", reason: "" });
    const refreshed = await load();
    if (refreshed) toast.success("Pie Day refund recorded and totals refreshed");
    else toast.warning("Pie Day refund recorded, but totals could not be refreshed. Tap Refresh to verify.");
    setBusy("");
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
      setDraftWorkbook(response?.workbook_base64 || null);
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

  const downloadFinal = async () => {
    if (!eventId) return;
    try {
      const response = await downloadPieDayFinal(eventId);
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.href = url;
      link.download = `${status?.bakery_name || "Pie Day"} - final orders.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not download the final Pie Day workbook");
    }
  };

  if (loading) return <div className="flex h-dvh items-center justify-center bg-slate-50 text-lg font-semibold text-slate-600">Loading Pie Day administration…</div>;

  const historyOnly = finalized;
  return (
    <main className="h-dvh min-h-0 overflow-y-auto overscroll-contain bg-slate-100 p-4 sm:p-6 [touch-action:pan-y]">
      <div className="mx-auto max-w-7xl pb-10">
        <button type="button" onClick={() => navigate("/committee-dashboard")} className="mb-5 flex min-h-11 items-center gap-2 font-semibold text-slate-600 hover:text-slate-900"><ArrowLeft className="h-5 w-5" /> Back to Committee centre</button>
        <header className="mb-6 flex flex-col gap-4 rounded-3xl border border-amber-200 bg-amber-50 p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6"><div><p className="text-sm font-bold uppercase tracking-[0.16em] text-amber-800">Committee workflow</p><h1 className="mt-1 text-3xl font-bold text-slate-900 sm:text-4xl" style={{ fontFamily: "Outfit" }}>Pie Day bakery</h1><p className="mt-2 max-w-3xl text-slate-700">Set the bakery and menu, review shared-laptop orders, then finalize the exact charges. Affected orders are highlighted for employee reconfirmation.</p></div><button type="button" onClick={load} className="flex h-11 items-center justify-center gap-2 rounded-xl border border-amber-300 bg-white px-4 font-bold text-amber-900 hover:bg-amber-100"><RefreshCw className="h-4 w-4" /> Refresh</button></header>

        {!historyOnly && (
        <section className="mb-6 rounded-3xl border border-sky-200 bg-sky-50 p-5 shadow-sm sm:p-6"><div className="flex items-start gap-3"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-800"><FileSpreadsheet className="h-5 w-5" /></div><div><h2 className="text-xl font-bold text-slate-900">Import bakery menu from Excel</h2><p className="mt-1 text-sm text-slate-700">Upload the Pie Day workbook&apos;s <strong>Database</strong> tab. JoeRoom will preview each bakery and its priced items before saving reusable profiles. This updates saved profiles only; an active Tuesday event is not changed.</p></div></div><div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center"><label className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-sky-300 bg-white px-4 font-bold text-sky-900 hover:bg-sky-100"><Upload className="h-5 w-5" /> Choose .xlsx or .xlsm<input key={catalogueInputKey} type="file" accept=".xlsx,.xlsm" onChange={previewCatalogue} className="sr-only" /></label>{catalogueFile && <span className="text-sm font-semibold text-slate-700">{catalogueFile.name}</span>}{busy === "catalogue-preview" && <span className="text-sm font-semibold text-sky-800">Reading workbook…</span>}</div>{cataloguePreview && <div className="mt-4 rounded-2xl border border-sky-200 bg-white p-4"><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><h3 className="font-bold text-slate-900">Preview from {cataloguePreview.sheet || "workbook"}</h3><p className="mt-1 text-sm text-slate-600">{cataloguePreview.bakeries?.length || 0} bakery profiles · {cataloguePreview.bakeries?.reduce((total, bakery) => total + (bakery.menu_items?.length || 0), 0) || 0} priced items</p></div><button type="button" disabled={busy === "catalogue-import"} onClick={importCatalogue} className="min-h-11 rounded-xl bg-sky-700 px-4 font-bold text-white hover:bg-sky-800 disabled:opacity-50">{busy === "catalogue-import" ? "Importing…" : "Import these bakery profiles"}</button></div><div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{(cataloguePreview.bakeries || []).map((bakery) => <div key={bakery.name} className="rounded-xl bg-sky-50 px-3 py-2 text-sm"><strong className="text-slate-900">{bakery.name}</strong><span className="ml-2 text-slate-600">{bakery.menu_items?.length || 0} items</span></div>)}</div>{cataloguePreview.warnings?.length > 0 && <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><strong>Check before importing:</strong><ul className="mt-1 list-disc space-y-1 pl-5">{cataloguePreview.warnings.slice(0, 12).map((warning, index) => <li key={`${warning}-${index}`}>{warning}</li>)}</ul>{cataloguePreview.warnings.length > 12 && <p className="mt-1">…and {cataloguePreview.warnings.length - 12} more warnings.</p>}</div>}</div>}</section>
        )}

        <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-start gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-800"><Phone className="h-5 w-5" /></div><div><h2 className="text-xl font-bold text-slate-900">Saved bakeries</h2><p className="mt-1 text-sm text-slate-600">Keep each bakery&apos;s phone, location, and reusable menu here. Selecting one copies its menu into this Tuesday&apos;s event; active orders keep their recorded prices.</p></div></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {bakeries.map((profile) => (
              <article key={profile.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-start justify-between gap-2"><div><h3 className="font-bold text-slate-900">{profile.name}</h3><p className="mt-1 text-sm text-slate-600">{profile.phone || "No phone recorded"}</p><p className="text-sm text-slate-600">{profile.address || "No address recorded"}</p></div><span className="rounded-full bg-emerald-100 px-2 py-1 text-xs font-bold text-emerald-800">{(profile.menu_items || []).length} items</span></div>
                <div className="mt-3 flex flex-wrap gap-2">{profile.active !== false ? <button type="button" onClick={() => chooseBakeryProfile(profile)} className="min-h-10 flex-1 rounded-xl bg-blue-600 px-3 text-sm font-bold text-white hover:bg-blue-700">{historyOnly ? "Use for next Pie Day" : "Use this bakery"}</button> : <button type="button" disabled={historyOnly || busy === "restore-" + profile.id} onClick={() => restoreBakery(profile)} className="min-h-10 flex-1 rounded-xl bg-blue-600 px-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">{busy === "restore-" + profile.id ? "Restoring…" : "Restore to use"}</button>}<button type="button" disabled={historyOnly} onClick={() => setBakeryProfile({ ...profile, menu_items: [...(profile.menu_items || [])] })} className="min-h-10 rounded-xl border border-slate-300 px-3 text-sm font-bold text-slate-700 hover:bg-white disabled:opacity-50"><Edit className="mr-1 inline h-4 w-4" /> Edit</button>{profile.active !== false ? <button type="button" disabled={historyOnly || busy === "archive-" + profile.id} onClick={() => archiveBakery(profile)} className="min-h-10 rounded-xl border border-red-200 px-3 text-sm font-bold text-red-700 hover:bg-red-50 disabled:opacity-50"><Archive className="mr-1 inline h-4 w-4" /> Archive</button> : <button type="button" disabled={historyOnly || busy === "remove-bakery-" + profile.id} onClick={() => permanentlyRemoveBakery(profile)} className="min-h-10 rounded-xl border border-red-300 px-3 text-sm font-bold text-red-800 hover:bg-red-50 disabled:opacity-50"><Trash2 className="mr-1 inline h-4 w-4" /> Remove</button>}</div>
              </article>
            ))}
            {!bakeries.length && <p className="col-span-full rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-600">No saved bakery profiles yet. Import the workbook or add one below.</p>}
          </div>
          {!historyOnly && bakeryProfile && (
            <form onSubmit={(event) => { event.preventDefault(); saveBakeryProfile(); }} className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-center justify-between gap-3"><h3 className="font-bold text-slate-900">{bakeryProfile.id ? "Edit bakery profile" : "Add bakery profile"}</h3><button type="button" onClick={() => setBakeryProfile(null)} className="min-h-10 rounded-xl px-3 font-bold text-slate-600 hover:bg-white">Cancel</button></div>
              <div className="mt-3 grid gap-3 sm:grid-cols-3"><label className="block"><span className="text-sm font-bold text-slate-700">Name</span><input required value={bakeryProfile.name || ""} onChange={(event) => setBakeryProfile((current) => ({ ...current, name: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3" /></label><label className="block"><span className="text-sm font-bold text-slate-700">Phone</span><input value={bakeryProfile.phone || ""} onChange={(event) => setBakeryProfile((current) => ({ ...current, phone: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3" /></label><label className="block"><span className="text-sm font-bold text-slate-700">Address</span><input value={bakeryProfile.address || ""} onChange={(event) => setBakeryProfile((current) => ({ ...current, address: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3" /></label></div>
              <button type="submit" disabled={busy === "bakery"} className="mt-4 min-h-11 rounded-xl bg-amber-700 px-4 font-bold text-white hover:bg-amber-800 disabled:opacity-50">{busy === "bakery" ? "Saving..." : "Save bakery profile"}</button>
            </form>
          )}
          {!historyOnly && !bakeryProfile && <button type="button" onClick={() => setBakeryProfile({ name: "", phone: "", address: "", active: true, menu_items: [] })} className="mt-5 min-h-11 rounded-xl border border-amber-300 px-4 font-bold text-amber-900 hover:bg-amber-50"><Plus className="mr-1 inline h-4 w-4" /> Add bakery profile</button>}
        </section>


        {!historyOnly && (
        <form onSubmit={saveConfig} className="mb-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex items-start gap-3"><div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-100 text-blue-700"><Save className="h-5 w-5" /></div><div><h2 className="text-xl font-bold text-slate-900">Start this Tuesday&apos;s Pie Day</h2><p className="mt-1 text-sm text-slate-600">Choose a saved bakery or enter a one-off name. This is the moment Pie Day starts and the menu becomes visible to employees.</p></div></div><div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end"><label className="block"><span className="text-sm font-bold text-slate-700">Bakery name</span><input required value={bakeryName} onChange={(event) => { setBakeryName(event.target.value); setBakeryProfile(null); }} placeholder="e.g. Central Bakery" className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><div className="flex h-12 items-center rounded-xl border border-amber-200 bg-amber-50 px-3 text-sm font-semibold text-amber-900">Selecting the bakery opens ordering now</div><button type="submit" disabled={busy === "config"} className="h-12 rounded-xl bg-blue-600 px-5 font-bold text-white hover:bg-blue-700 disabled:opacity-50">{busy === "config" ? "Saving…" : status?.status === "finalized" ? "Start next Pie Day" : status?.status === "not_started" || !status?.id ? "Set bakery & open Pie Day" : "Save bakery settings"}</button></div>{status?.id && status.status !== "finalized" && <button type="button" onClick={restartEvent} disabled={busy === "restart"} className="mt-3 min-h-11 rounded-xl border border-red-200 px-4 font-bold text-red-700 hover:bg-red-50 disabled:opacity-50">{busy === "restart" ? "Restarting…" : "Cancel and choose a different bakery"}</button>}</form>
        )}

        {finalized && <form onSubmit={saveConfig} className="mb-6 rounded-3xl border border-blue-200 bg-blue-50 p-5 shadow-sm sm:p-6"><div className="flex items-start gap-3"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-800"><Plus className="h-5 w-5" /></div><div><h2 className="text-xl font-bold text-blue-950">Start the next Pie Day</h2><p className="mt-1 text-sm text-blue-900">The previous Pie Day is finalized and remains read-only. Choose an active saved bakery below to load its reusable menu into the next-event draft.</p></div></div><div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"><label className="block"><span className="text-sm font-bold text-slate-700">Next bakery name</span><input required value={nextEventDraft.bakeryName} onChange={(event) => setNextEventDraft((current) => ({ ...current, bakeryName: event.target.value, bakeryProfile: null }))} placeholder="Choose a saved bakery below" className="mt-1 h-12 w-full rounded-xl border border-slate-300 bg-white px-3" /></label><button type="submit" disabled={busy === "config" || !nextEventDraft.menu.length} className="h-12 rounded-xl bg-blue-600 px-5 font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">{busy === "config" ? "Starting…" : "Start next Pie Day"}</button></div><p className="mt-3 text-sm font-semibold text-blue-900">{nextEventDraft.bakeryProfile ? `${nextEventDraft.menu.length} menu item${nextEventDraft.menu.length === 1 ? "" : "s"} loaded from ${nextEventDraft.bakeryProfile.name}.` : "Select an active saved bakery below to load its menu."}</p></form>}

        <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-xl font-bold text-slate-900">Bakery menu</h2><p className="mt-1 text-sm text-slate-600">Active items appear in the Pie Day category. Existing orders keep their recorded prices.</p></div><button type="button" disabled={historyOnly} onClick={() => setMenuItem(blankMenuItem())} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 font-bold text-white hover:bg-emerald-700"><Plus className="h-5 w-5" /> Add bakery item</button></div><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{menu.length ? menu.map((item) => <article key={item.id} className={`rounded-2xl border p-4 ${item.available ? "border-emerald-200 bg-white" : "border-slate-200 bg-slate-50"}`}><div className="flex items-start justify-between gap-2"><div><h3 className="font-bold text-slate-900">{bakeryItemName(item)}</h3><p className="mt-1 text-lg font-extrabold text-emerald-700">${money(bakeryItemPrice(item))}</p>{item.description && <p className="mt-1 text-sm text-slate-600">{item.description}</p>}</div><span className={`rounded-full px-2 py-1 text-xs font-bold ${item.available ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-600"}`}>{item.available ? "Active" : "Archived"}</span></div><div className="mt-3 flex items-center justify-end gap-2 border-t border-slate-100 pt-3"><button type="button" disabled={historyOnly} onClick={() => setMenuItem({ ...item, price: String(item.price), max_quantity: item.max_quantity == null ? "" : String(item.max_quantity) })} className="flex min-h-10 items-center gap-1 rounded-lg px-3 text-sm font-bold text-blue-700 hover:bg-blue-50"><Edit className="h-4 w-4" /> Edit</button>{item.available ? <button type="button" disabled={historyOnly || busy === `delete-${item.id}`} onClick={() => removeMenuItem(item)} className="flex min-h-10 items-center gap-1 rounded-lg px-3 text-sm font-bold text-red-700 hover:bg-red-50"><Trash2 className="h-4 w-4" /> Archive</button> : <button type="button" disabled={historyOnly || busy === `remove-menu-${item.id}`} onClick={() => permanentlyRemoveMenuItem(item)} className="flex min-h-10 items-center gap-1 rounded-lg px-3 text-sm font-bold text-red-800 hover:bg-red-50"><Trash2 className="h-4 w-4" /> Remove</button>}</div></article>) : <p className="col-span-full rounded-2xl border border-dashed border-slate-300 p-8 text-center text-slate-600">No bakery items configured yet.</p>}</div></section>

        <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="text-xl font-bold text-slate-900">Orders and review</h2><p className="mt-1 text-sm text-slate-600">{orders.length} current order{orders.length === 1 ? "" : "s"}. {historyOnly ? "This is a finalized historical record; no further review actions are available." : "Generate the Pie Day sheet before finalizing totals."}</p></div><div className="flex flex-wrap gap-2">{!historyOnly && <button type="button" disabled={busy === "review"} onClick={generateReview} className="flex min-h-11 items-center gap-2 rounded-xl bg-amber-600 px-4 font-bold text-white hover:bg-amber-700 disabled:opacity-50">{busy === "review" ? "Generating…" : "Generate Pie Day sheet"}</button>}{review && !finalized && <button type="button" disabled={busy === "cancel"} onClick={cancelReview} className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 px-4 font-bold text-slate-700 hover:bg-slate-50"><X className="h-4 w-4" /> Cancel review</button>}</div></div>{review && <div className={`mt-4 rounded-2xl border p-4 ${finalized ? "border-emerald-300 bg-emerald-50" : "border-blue-300 bg-blue-50"}`}><div className="flex items-start gap-3">{finalized ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" /> : <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-blue-700" />}<div><p className="font-bold">{finalized ? "Pie Day finalized" : "Pie Day sheet ready"}</p><p className="mt-1 text-sm">{review.message || `${review.order_count ?? orders.length} order${(review.order_count ?? orders.length) === 1 ? "" : "s"} reviewed.`}</p>{affectedOrders.length > 0 && <p className="mt-2 text-sm font-bold text-amber-900">{affectedOrders.length} affected order{affectedOrders.length === 1 ? "" : "s"} need reconfirmation.</p>}</div></div></div>}<div className="mt-4 space-y-2">{orders.length ? orders.map((order, index) => <div key={order.id || order.order_id || index} className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="font-bold text-slate-900">{order.employee_name || order.employee?.display_name || "Employee"}</p><p className="text-sm text-slate-600">{order.status || "Submitted"} · ${money(order.total_amount ?? order.total ?? order.amount)}</p></div><div className="flex items-center gap-2">{pieDayOrderNeedsAttention(order) ? <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">{pieDayOrderAttentionLabel(order)}</span> : <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">No changes</span>}</div></div>) : <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">No current Pie Day orders.</p>}</div>{review && !finalized && <button type="button" disabled={busy === "finalize"} onClick={finalize} className="mt-5 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 font-bold text-white hover:bg-emerald-700 disabled:opacity-50">{busy === "finalize" ? "Finalizing…" : "Finalize order & end Pie Day"}</button>}</section>
        {review && !finalized && <section className="mb-6 rounded-3xl border border-blue-200 bg-blue-50 p-5 shadow-sm sm:p-6"><div className="flex items-center justify-between gap-3"><div><h2 className="text-xl font-bold text-blue-950">Review totals before finalizing</h2><p className="mt-1 text-sm text-blue-900">Ordering is paused while this review is open. Cancel the review to reopen Pie Day after making changes.</p></div>{draftWorkbook && <button type="button" onClick={downloadDraft} className="flex min-h-11 items-center gap-2 rounded-xl border border-blue-300 bg-white px-4 font-bold text-blue-900 hover:bg-blue-100"><Download className="h-4 w-4" /> Draft sheet</button>}</div><div className="mt-4 grid gap-3 sm:grid-cols-3"><div className="rounded-2xl bg-white p-4"><p className="text-sm font-semibold text-slate-600">Gross total</p><p className="mt-1 text-2xl font-extrabold text-blue-900">${money(review.gross_total)}</p></div><div className="rounded-2xl bg-white p-4"><p className="text-sm font-semibold text-slate-600">Orders</p><p className="mt-1 text-2xl font-extrabold text-blue-900">{review.orders?.length ?? orders.length}</p></div><div className="rounded-2xl bg-white p-4"><p className="text-sm font-semibold text-slate-600">Employees</p><p className="mt-1 text-2xl font-extrabold text-blue-900">{review.employee_totals?.length ?? 0}</p></div></div><div className="mt-4 grid gap-4 lg:grid-cols-2"><div className="rounded-2xl bg-white p-4"><h3 className="font-bold text-slate-900">Items to order</h3><div className="mt-2 space-y-2">{(review.item_totals || []).map((row) => <div key={row.menu_item_id || row.item_name} className="flex justify-between border-b border-slate-100 py-2 text-sm"><span>{row.quantity} × {row.item_name}</span><strong>${money(row.total)}</strong></div>)}</div></div><div className="rounded-2xl bg-white p-4"><h3 className="font-bold text-slate-900">Employee charges</h3><div className="mt-2 space-y-2">{(review.employee_totals || []).map((row) => <div key={row.employee_id || row.employee_name} className="flex justify-between border-b border-slate-100 py-2 text-sm"><span>{row.employee_name}</span><strong>${money(row.total)}</strong></div>)}</div></div></div></section>}

        {finalized && <section className="mb-6 rounded-3xl border border-emerald-300 bg-emerald-50 p-5 shadow-sm sm:p-6"><div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between"><div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" /><div><h2 className="text-xl font-bold text-emerald-950">Finalized Pie Day screen</h2><p className="mt-1 text-sm text-emerald-900">The final employee charges and bakery totals are immutable. Employee balances have been adjusted and the Pie Day ledger is ready for billing export.</p>{status?.employee_totals_snapshot?.length > 0 && <div className="mt-3 grid gap-2 sm:grid-cols-2">{status.employee_totals_snapshot.map((row) => <div key={row.employee_id || row.employee_name} className="flex justify-between rounded-xl bg-white/70 px-3 py-2 text-sm"><span className="font-semibold text-slate-800">{row.employee_name}</span><strong className="text-emerald-800">${money(row.total)}</strong></div>)}</div>}</div></div><button type="button" onClick={downloadFinal} className="min-h-11 rounded-xl border border-emerald-400 bg-white px-4 font-bold text-emerald-900 hover:bg-emerald-100">Download final workbook</button></div></section>}

        {finalized && <section className="mb-6 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex items-start gap-3"><History className="mt-1 h-6 w-6 text-slate-700" /><div><h2 className="text-xl font-bold text-slate-900">Refunds and Pie Day history</h2><p className="mt-1 text-sm text-slate-600">Refunds are rare, but stay as separate append-only records so the original charge remains auditable.</p></div></div><form onSubmit={recordRefund} className="mt-4 grid gap-3 sm:grid-cols-[1fr_140px_1fr_auto] sm:items-end"><label className="block"><span className="text-sm font-bold text-slate-700">Employee</span><select value={refund.employee_id} onChange={(event) => setRefund((current) => ({ ...current, employee_id: event.target.value }))} className="touch-select mt-1 h-11 w-full rounded-xl border border-slate-300 px-3"><option value="">Choose employee</option>{(status?.employee_totals_snapshot || []).map((row) => <option key={row.employee_id} value={row.employee_id}>{row.employee_name}</option>)}</select></label><label className="block"><span className="text-sm font-bold text-slate-700">Refund $</span><input required min="0.01" step="0.01" inputMode="decimal" value={refund.amount} onChange={(event) => setRefund((current) => ({ ...current, amount: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3" /></label><label className="block"><span className="text-sm font-bold text-slate-700">Reason</span><input required minLength="3" value={refund.reason} onChange={(event) => setRefund((current) => ({ ...current, reason: event.target.value }))} className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3" /></label><button type="submit" disabled={busy === "refund"} className="h-11 rounded-xl bg-slate-800 px-4 font-bold text-white disabled:opacity-50">{busy === "refund" ? "Saving…" : "Record refund"}</button></form><div className="mt-5 space-y-2">{history.map((entry) => <div key={entry.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm"><div className="flex justify-between gap-3"><strong>{entry.event_date} · {entry.bakery_name}</strong><strong>${money(entry.net_sales)} net</strong></div><p className="mt-1 text-slate-600">Gross ${money(entry.gross_sales)} · refunds ${money(entry.refunds)}</p></div>)}</div></section>}
      </div>

        {menuItem && <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/55 p-0 sm:items-center sm:p-4"><form onSubmit={saveMenuItem} className="max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-3xl bg-white p-5 shadow-2xl sm:max-w-xl sm:rounded-3xl sm:p-6"><div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold uppercase tracking-[0.14em] text-emerald-700">Bakery menu</p><h2 className="text-2xl font-bold text-slate-900">{menuItem.id ? "Edit item" : "Add item"}</h2></div><button type="button" onClick={() => setMenuItem(null)} className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"><X /></button></div><div className="mt-5 space-y-3"><label className="block"><span className="text-sm font-bold text-slate-700">Name</span><input required value={menuItem.name} onChange={(event) => setMenuItem((current) => ({ ...current, name: event.target.value }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><label className="block"><span className="text-sm font-bold text-slate-700">Description (optional)</span><textarea value={menuItem.description || ""} onChange={(event) => setMenuItem((current) => ({ ...current, description: event.target.value }))} className="mt-1 min-h-20 w-full rounded-xl border border-slate-300 p-3" /></label><label className="block"><span className="text-sm font-bold text-slate-700">Price</span><input required inputMode="decimal" value={menuItem.price} onChange={(event) => setMenuItem((current) => ({ ...current, price: event.target.value }))} className="mt-1 h-12 w-full rounded-xl border border-slate-300 px-3" /></label><label className="flex items-center gap-2 font-semibold text-slate-700"><input type="checkbox" checked={menuItem.available !== false && menuItem.active !== false} onChange={(event) => setMenuItem((current) => ({ ...current, available: event.target.checked, active: event.target.checked }))} className="h-5 w-5" /> Available to employees</label></div><div className="mt-5 grid grid-cols-2 gap-3"><button type="button" onClick={() => setMenuItem(null)} className="min-h-12 rounded-xl border border-slate-300 font-bold text-slate-700">Cancel</button><button type="submit" disabled={busy === "menu"} className="min-h-12 rounded-xl bg-emerald-600 font-bold text-white disabled:opacity-50">{busy === "menu" ? "Saving…" : "Save item"}</button></div></form></div>}
    </main>
  );
};

export default PieDayAdmin;
