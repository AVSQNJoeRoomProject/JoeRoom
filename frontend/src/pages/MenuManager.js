import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import {
  Archive,
  ArrowLeft,
  Edit,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../components/ui/alert-dialog";
import { Button } from "../components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import SegmentedControl from "../components/ui/SegmentedControl";
import StatePanel from "../components/ui/StatePanel";
import StatusBadge from "../components/ui/StatusBadge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import TouchNumberInput from "../components/ui/TouchNumberInput";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "http://127.0.0.1:8000";
const API = `${BACKEND_URL}/api`;

const CATEGORIES = [
  "Chocolate",
  "Muesli Bars, Nuts, Chips, Noodles, Soup and Rice",
  "Biscuits and Cookies",
  "Misc",
  "Drinks (Non Alcoholic)",
  "Drinks (Alcoholic)",
  "Freezer Items",
];
const PRICE_GROUPS = ["$0.50", "$1.00", "$1.50", "$2.00", "$2.50", "$3.00", "$3.50", "$4.00", "$4.50", "$5.00"];

const normaliseDiscountPrice = (value) => {
  if (value == null || value === "") return "";
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric.toFixed(2) : "";
};

const emptyForm = () => ({
  name: "",
  category: CATEGORIES[0],
  price_group: PRICE_GROUPS[0],
  current_stock: "",
  storage_stock: "0",
  reorder_level: "",
  reorder_trigger_level: "",
  active: true,
  discount_active: false,
  discount_price: "",
  cost_price: "",
});

const MenuConfirmation = ({
  open,
  title,
  description,
  actionLabel,
  busy,
  onOpenChange,
  onConfirm,
  destructive = false,
}) => (
  <AlertDialog open={open} onOpenChange={onOpenChange}>
    <AlertDialogContent className="max-w-xl">
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
        <AlertDialogAction
          onClick={onConfirm}
          disabled={busy}
          className={destructive ? "bg-overdue text-overdue-foreground hover:bg-overdue/90" : ""}
        >
          {busy ? "Working…" : actionLabel}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);

const MenuManager = () => {
  const [menuItems, setMenuItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [formData, setFormData] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [mutationKey, setMutationKey] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [permanentTarget, setPermanentTarget] = useState(null);
  const [permanentFinalTarget, setPermanentFinalTarget] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [priceFilter, setPriceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("active");
  const navigate = useNavigate();

  useEffect(() => {
    loadMenuItems(true);
  }, []);

  const loadMenuItems = async (showInitialLoading = false) => {
    if (showInitialLoading) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    setLoadError("");

    try {
      const response = await axios.get(`${API}/menu-items`);
      setMenuItems(response.data);
    } catch (error) {
      setLoadError("Failed to load menu items");
      toast.error("Failed to load menu items");
    } finally {
      if (showInitialLoading) {
        setLoading(false);
      } else {
        setRefreshing(false);
      }
    }
  };

  const menuCounts = useMemo(() => ({
    all: menuItems.length,
    active: menuItems.filter((item) => item.active).length,
    archived: menuItems.filter((item) => !item.active).length,
    lowStock: menuItems.filter((item) => item.active && item.current_stock <= (item.reorder_trigger_level ?? item.reorder_level)).length,
  }), [menuItems]);

  const visibleItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return menuItems
      .filter((item) => {
        if (statusFilter === "active" && !item.active) return false;
        if (statusFilter === "archived" && item.active) return false;
        if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
        if (priceFilter !== "all" && (item.price_group || `$${item.price.toFixed(2)}`) !== priceFilter) return false;
        if (!query) return true;
        return `${item.name} ${item.category} ${item.price_group || ""}`.toLowerCase().includes(query);
      })
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  }, [categoryFilter, menuItems, priceFilter, searchQuery, statusFilter]);

  const resetForm = () => setFormData(emptyForm());

  const closeForm = () => {
    if (saving) return;
    setShowModal(false);
    setEditingItem(null);
    resetForm();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);

    try {
      const restockTarget = parseInt(formData.reorder_level, 10);
      const triggerInput = formData.reorder_trigger_level.trim();
      const data = {
        ...formData,
        price: parseFloat(formData.price_group.replace("$", "")),
        current_stock: parseInt(formData.current_stock, 10),
        storage_stock: parseInt(formData.storage_stock || "0", 10) || 0,
        reorder_level: restockTarget,
        reorder_trigger_level: triggerInput === "" ? restockTarget : parseInt(triggerInput, 10),
        discount_price: formData.discount_price === "" ? null : parseFloat(formData.discount_price),
        cost_price: formData.cost_price === "" ? null : parseFloat(formData.cost_price),
      };
      if (editingItem) {
        await axios.put(`${API}/menu-items/${editingItem.id}`, data);
        toast.success("Menu item updated");
        setSuccessMessage("Menu item updated");
      } else {
        await axios.post(`${API}/menu-items`, data);
        toast.success("Menu item created");
        setSuccessMessage("Menu item created");
      }
      setShowModal(false);
      setEditingItem(null);
      resetForm();
      await loadMenuItems(false);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not save this menu item");
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (item) => {
    setEditingItem(item);
    setFormData({
      name: item.name,
      category: item.category,
      price_group: item.price_group || `$${item.price.toFixed(2)}`,
      current_stock: String(item.current_stock),
      storage_stock: String(item.storage_stock || 0),
      reorder_level: String(item.reorder_level),
      reorder_trigger_level: String(item.reorder_trigger_level ?? item.reorder_level),
      active: item.active,
      discount_active: Boolean(item.discount_active),
      // Select option values use fixed two-decimal $0.50 increments. Keep
      // edited records in that exact format so the saved discount is selected.
      discount_price: normaliseDiscountPrice(item.discount_price),
      cost_price: item.cost_price == null ? "" : String(item.cost_price),
    });
    setShowModal(true);
  };

  const handleArchive = (item) => {
    if (mutationKey) return;
    setArchiveTarget(item);
  };

  const confirmArchive = async () => {
    if (!archiveTarget || mutationKey) return;
    const item = archiveTarget;
    setMutationKey(`archive-${item.id}`);
    try {
      const response = await axios.delete(`${API}/menu-items/${item.id}`);
      toast.success(response.data.message);
      setSuccessMessage(`${item.name} archived`);
      await loadMenuItems(false);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not archive this menu item");
    } finally {
      setMutationKey("");
      setArchiveTarget(null);
    }
  };

  const handleRestore = async (item) => {
    if (mutationKey) return;
    setMutationKey(`restore-${item.id}`);
    try {
      await axios.put(`${API}/menu-items/${item.id}`, { active: true });
      toast.success(`${item.name} restored to ordering`);
      setSuccessMessage(`${item.name} restored`);
      await loadMenuItems(false);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not restore this menu item");
    } finally {
      setMutationKey("");
    }
  };

  const handlePermanentDelete = (item) => {
    if (mutationKey) return;
    setPermanentTarget(item);
  };

  const continuePermanentDelete = () => {
    if (!permanentTarget || mutationKey) return;
    setPermanentFinalTarget(permanentTarget);
    setPermanentTarget(null);
  };

  const confirmPermanentDelete = async () => {
    if (!permanentFinalTarget || mutationKey) return;
    const item = permanentFinalTarget;
    setMutationKey(`permanent-delete-${item.id}`);
    try {
      const response = await axios.delete(`${API}/menu-items/${item.id}/permanent`);
      toast.success(response.data.message);
      setSuccessMessage(`${item.name} permanently removed`);
      await loadMenuItems(false);
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not permanently remove menu item");
    } finally {
      setMutationKey("");
      setPermanentFinalTarget(null);
    }
  };

  const openNewItem = () => {
    setEditingItem(null);
    resetForm();
    setShowModal(true);
  };

  return (
    <div className="page-scroll-root">
      <main className="mx-auto w-full max-w-[var(--surface-width)] px-4 pb-8 pt-4 sm:px-6 lg:px-8">
        <header className="mb-5 flex flex-col gap-4 border-b border-border pb-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <Button variant="ghost" size="sm" onClick={() => navigate("/committee-dashboard")} className="-ml-3 mb-4 text-muted-foreground">
              <ArrowLeft aria-hidden="true" />
              Back to Dashboard
            </Button>
            <p className="mb-1 text-xs font-bold uppercase tracking-[0.16em] text-primary">Committee catalog</p>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-app-h1 font-heading font-bold tracking-tight text-ink">Menu Manager</h1>
              {successMessage ? <StatusBadge variant="success">{successMessage}</StatusBadge> : null}
              {refreshing ? <StatusBadge variant="primary">Refreshing catalog</StatusBadge> : null}
            </div>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">
              Keep ordering stock, price groups, and committee discounts ready for the counter.
              Archived items stay available for review and can be removed only from the archive view.
            </p>
          </div>
          <Button data-testid="add-menu-item-btn" onClick={openNewItem} className="shrink-0">
            <Plus aria-hidden="true" />
            Add menu item
          </Button>
        </header>

        <section className="sticky top-0 z-sticky -mx-4 mb-5 border-b border-border bg-canvas/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8" aria-label="Catalog filters">
          <div className="rounded-panel border border-border bg-surface p-4 shadow-panel">
            <div className="grid gap-3 lg:grid-cols-[minmax(18rem,1fr)_13rem_13rem] lg:items-end">
              <label className="block">
                <span className="mb-2 block text-sm font-semibold text-ink">Find in catalog</span>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input
                    id="menu-search"
                    type="search"
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Name, category, or price group"
                    className="pl-12 pr-14"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      aria-label="Clear menu search"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-1 top-1/2 inline-flex min-h-14 min-w-14 -translate-y-1/2 items-center justify-center rounded-control text-muted-foreground motion-color hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2"
                    >
                      <X className="h-5 w-5" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-semibold text-ink">Category</span>
                <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                  <SelectTrigger id="menu-category-filter" aria-label="Filter by category">
                    <SelectValue placeholder="All categories" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All categories</SelectItem>
                    {CATEGORIES.map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}
                  </SelectContent>
                </Select>
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-semibold text-ink">Price group</span>
                <Select value={priceFilter} onValueChange={setPriceFilter}>
                  <SelectTrigger id="menu-price-filter" aria-label="Filter by price group">
                    <SelectValue placeholder="All price groups" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All price groups</SelectItem>
                    {PRICE_GROUPS.map((price) => <SelectItem key={price} value={price}>{price}</SelectItem>)}
                  </SelectContent>
                </Select>
              </label>
            </div>

            <div className="mt-4 grid gap-3 border-t border-border pt-4 lg:grid-cols-[auto_minmax(0,1fr)] lg:items-center">
              <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
                <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                Show
              </div>
              <SegmentedControl
                ariaLabel="Catalog status"
                value={statusFilter}
                onValueChange={setStatusFilter}
                options={[
                  { value: "all", label: `All ${menuCounts.all}` },
                  { value: "active", label: `Active ${menuCounts.active}` },
                  { value: "archived", label: `Archived ${menuCounts.archived}` },
                ]}
              />
            </div>
          </div>
        </section>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>Showing {visibleItems.length} of {menuCounts.all} items</span>
          <StatusBadge variant={menuCounts.lowStock ? "danger" : "neutral"}>
            {menuCounts.lowStock} low-stock active item{menuCounts.lowStock === 1 ? "" : "s"}
          </StatusBadge>
        </div>

        {loadError && menuItems.length > 0 ? (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-panel border border-overdue/25 bg-overdue/5 p-4" role="alert">
            <p className="text-sm font-semibold text-overdue">{loadError}. The list below may be stale.</p>
            <Button variant="outline" size="sm" onClick={() => loadMenuItems(false)}>Try again</Button>
          </div>
        ) : null}

        {loading ? (
          <StatePanel variant="loading" title="Loading catalog" description="Fetching menu items and current stock levels." />
        ) : loadError && menuItems.length === 0 ? (
          <StatePanel variant="error" title="Catalog unavailable" description="Menu items could not be loaded from the local committee service." actionLabel="Try again" onAction={() => loadMenuItems(true)} />
        ) : visibleItems.length === 0 ? (
          <StatePanel variant="empty" title="No menu items match" description="Try a different search, category, price group, or status view." />
        ) : (
          <section className="grid grid-cols-1 gap-3 pb-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" aria-label="Menu items">
            {visibleItems.map((item) => {
              const lowStock = item.active && item.current_stock <= (item.reorder_trigger_level ?? item.reorder_level);
              return (
                <article key={item.id} className={`flex min-h-[20rem] flex-col rounded-panel border bg-surface p-4 shadow-panel motion-standard hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-floating ${item.active ? "border-border" : "border-input bg-muted/40"}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="mb-1 truncate text-xs font-bold uppercase tracking-[0.12em] text-primary">{item.category}</p>
                      <h2 className="truncate text-app-h3 font-heading font-bold text-ink">{item.name}</h2>
                    </div>
                    <StatusBadge variant={item.active ? "success" : "neutral"}>{item.active ? "Active" : "Archived"}</StatusBadge>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-control border border-border bg-border text-center text-sm">
                    <div className="bg-muted/60 p-3">
                      <div className="text-muted-foreground">{item.discount_active ? "Sale price" : "Price"}</div>
                      <div className="money mt-1 text-xl font-bold text-primary">${item.price.toFixed(2)}</div>
                      {item.discount_active ? <div className="money text-xs text-muted-foreground line-through">${item.regular_price.toFixed(2)}</div> : null}
                    </div>
                    <div className="bg-muted/60 p-3">
                      <div className="text-muted-foreground">Ready to sell</div>
                      <div className={`money mt-1 text-xl font-bold ${lowStock ? "text-overdue" : "text-ink"}`}>{item.current_stock}</div>
                    </div>
                    <div className="bg-surface p-3">
                      <div className="text-muted-foreground">Storage</div>
                      <div className="money mt-1 font-bold text-credit">{item.storage_stock || 0}</div>
                    </div>
                    <div className="bg-surface p-3">
                      <div className="text-muted-foreground">Low-stock at</div>
                      <div className="money mt-1 font-bold text-warning">{item.reorder_trigger_level ?? item.reorder_level}</div>
                    </div>
                    <div className="col-span-2 bg-surface p-3 text-left">
                      <div className="text-muted-foreground">Restock target</div>
                      <div className="money mt-1 font-bold text-ink">{item.reorder_level}</div>
                    </div>
                  </div>

                  <div className="mt-auto flex flex-wrap justify-end gap-2 border-t border-border pt-3">
                    <Button
                      data-testid={`edit-menu-item-${item.id}`}
                      variant="ghost"
                      size="sm"
                      disabled={Boolean(mutationKey)}
                      onClick={() => handleEdit(item)}
                      className="text-primary"
                    >
                      <Edit aria-hidden="true" />
                      Edit
                    </Button>
                    {item.active ? (
                      <Button
                        data-testid={`archive-menu-item-${item.id}`}
                        variant="ghost"
                        size="sm"
                        disabled={Boolean(mutationKey)}
                        onClick={() => handleArchive(item)}
                        className="text-warning"
                      >
                        <Archive aria-hidden="true" />
                        Archive
                      </Button>
                    ) : (
                      <>
                        <Button
                          data-testid={`restore-menu-item-${item.id}`}
                          variant="ghost"
                          size="sm"
                          disabled={Boolean(mutationKey)}
                          loading={mutationKey === `restore-${item.id}`}
                          loadingLabel="Restoring…"
                          onClick={() => handleRestore(item)}
                          className="text-success"
                        >
                          <RotateCcw aria-hidden="true" />
                          Restore
                        </Button>
                        <Button
                          data-testid={`permanent-delete-menu-item-${item.id}`}
                          variant="ghost"
                          size="sm"
                          disabled={Boolean(mutationKey)}
                          onClick={() => handlePermanentDelete(item)}
                          className="text-overdue"
                        >
                          <Trash2 aria-hidden="true" />
                          Remove
                        </Button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </main>

      <Dialog open={showModal} onOpenChange={(open) => { if (!open) closeForm(); }}>
        <DialogContent className="max-w-3xl overflow-hidden p-0" onInteractOutside={(event) => { if (saving) event.preventDefault(); }}>
          <div className="max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain">
            <DialogHeader className="border-b border-border px-6 pb-4 pt-6 pr-20 sm:px-8">
              <DialogTitle>{editingItem ? "Edit menu item" : "Add menu item"}</DialogTitle>
              <DialogDescription>
                Set the counter price, stock thresholds, and ordering status. Every $5.00 item remains represented by two $2.50 ticks in the ordering workflow.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleSubmit} className="space-y-6 px-6 py-6 sm:px-8">
              <label className="block">
                <span className="mb-2 block text-sm font-semibold text-ink">Name</span>
                <Input data-testid="menu-item-name-input" type="text" required value={formData.name} onChange={(event) => setFormData({ ...formData, name: event.target.value })} />
              </label>

              <label className="block">
                <span className="mb-2 block text-sm font-semibold text-ink">Category</span>
                <Select value={formData.category} onValueChange={(category) => setFormData({ ...formData, category })}>
                  <SelectTrigger data-testid="menu-item-category-select" aria-label="Category">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((category) => <SelectItem key={category} value={category}>{category}</SelectItem>)}
                  </SelectContent>
                </Select>
              </label>

              <div className="grid gap-5 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-ink">Price group</span>
                  <Select value={formData.price_group} onValueChange={(price_group) => setFormData({ ...formData, price_group })}>
                    <SelectTrigger data-testid="menu-item-price-group-select" aria-label="Price group">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRICE_GROUPS.map((price) => <SelectItem key={price} value={price}>{price}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </label>

                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-ink">Ready to sell</span>
                  <TouchNumberInput data-testid="menu-item-stock-input" min={0} required value={formData.current_stock} onChange={(current_stock) => setFormData({ ...formData, current_stock })} ariaLabel="Ready to sell stock" />
                </label>

                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-ink">Storage</span>
                  <TouchNumberInput data-testid="menu-item-storage-input" min={0} required value={formData.storage_stock} onChange={(storage_stock) => setFormData({ ...formData, storage_stock })} ariaLabel="Storage stock" />
                </label>

                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-ink">Restock target</span>
                  <TouchNumberInput data-testid="menu-item-reorder-input" min={0} required value={formData.reorder_level} onChange={(reorder_level) => setFormData({ ...formData, reorder_level })} ariaLabel="Restock target" />
                </label>

                <label className="block sm:col-span-2">
                  <span className="mb-2 block text-sm font-semibold text-ink">Low-stock trigger <span className="font-normal text-muted-foreground">(flag the item at or below this amount)</span></span>
                  <TouchNumberInput data-testid="menu-item-reorder-trigger-input" min={0} placeholder="Same as restock target if blank" value={formData.reorder_trigger_level} onChange={(reorder_trigger_level) => setFormData({ ...formData, reorder_trigger_level })} ariaLabel="Low-stock trigger" />
                </label>
              </div>

              <section className="rounded-panel border border-warning/25 bg-warning/5 p-4" aria-labelledby="discount-heading">
                <h3 id="discount-heading" className="text-app-h3 font-heading font-bold text-ink">Committee discount</h3>
                <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">Discounts end automatically when ready-to-sell stock reaches zero. The regular price remains visible to staff.</p>
                <div className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-end">
                  <label className="flex min-h-14 items-center gap-3 rounded-control border border-border bg-surface px-4">
                    <Input data-testid="menu-item-discount-checkbox" type="checkbox" checked={formData.discount_active} onChange={(event) => setFormData({ ...formData, discount_active: event.target.checked })} className="h-6 w-6" />
                    <span className="text-sm font-semibold text-ink">Discount active</span>
                  </label>
                  <label className="block">
                    <span className="mb-2 block text-sm font-semibold text-ink">Discounted sale price</span>
                    <Select disabled={!formData.discount_active} value={formData.discount_price} onValueChange={(discount_price) => setFormData({ ...formData, discount_price })}>
                      <SelectTrigger aria-label="Discounted sale price">
                        <SelectValue placeholder="Choose price" />
                      </SelectTrigger>
                      <SelectContent>
                        {PRICE_GROUPS.filter((price) => parseFloat(price.replace("$", "")) < parseFloat(formData.price_group.replace("$", ""))).map((price) => <SelectItem key={price} value={price.replace("$", "")}>{price}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </label>
                </div>
              </section>

              <label className="block">
                <span className="mb-2 block text-sm font-semibold text-ink">Cost price <span className="font-normal text-muted-foreground">(optional, for estimated profit)</span></span>
                <div className="relative">
                  <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg font-semibold text-muted-foreground">$</span>
                  <Input data-testid="menu-item-cost-price-input" type="text" inputMode="decimal" placeholder="0.00" value={formData.cost_price} onChange={(event) => setFormData({ ...formData, cost_price: event.target.value })} className="pl-9 text-lg font-semibold" />
                </div>
                <p className="mt-2 text-sm text-muted-foreground">Enter the actual supplier cost, for example $3.69 or $2.79.</p>
              </label>

              <label className="flex min-h-14 items-center gap-3 rounded-control border border-border bg-muted/40 px-4">
                <Input data-testid="menu-item-active-checkbox" type="checkbox" checked={formData.active} onChange={(event) => setFormData({ ...formData, active: event.target.checked })} className="h-6 w-6" />
                <span className="text-sm font-semibold text-ink">Available for ordering</span>
              </label>

              <DialogFooter className="sticky bottom-0 -mx-6 border-t border-border bg-surface/95 px-6 pb-1 pt-4 backdrop-blur sm:-mx-8 sm:px-8">
                <Button type="button" variant="outline" onClick={closeForm} disabled={saving}>Cancel</Button>
                <Button data-testid="save-menu-item-btn" type="submit" loading={saving} loadingLabel={editingItem ? "Updating…" : "Creating…"}>
                  {editingItem ? "Update" : "Create"}
                </Button>
              </DialogFooter>
            </form>
          </div>
        </DialogContent>
      </Dialog>

      <MenuConfirmation
        open={Boolean(archiveTarget)}
        title={archiveTarget ? `Archive ${archiveTarget.name}?` : "Archive menu item"}
        description="It will disappear from ordering but can be restored later."
        actionLabel="Archive item"
        busy={Boolean(mutationKey)}
        onOpenChange={(open) => { if (!open && !mutationKey) setArchiveTarget(null); }}
        onConfirm={confirmArchive}
      />
      <MenuConfirmation
        open={Boolean(permanentTarget)}
        title={permanentTarget ? `Permanently remove ${permanentTarget.name}?` : "Remove menu item"}
        description="This cannot be undone."
        actionLabel="Continue"
        busy={Boolean(mutationKey)}
        onOpenChange={(open) => { if (!open && !mutationKey) setPermanentTarget(null); }}
        onConfirm={continuePermanentDelete}
        destructive
      />
      <MenuConfirmation
        open={Boolean(permanentFinalTarget)}
        title={permanentFinalTarget ? `Final check: remove ${permanentFinalTarget.name} from JoeRoom permanently?` : "Remove menu item permanently"}
        description="This removes the archived item permanently and cannot be reversed."
        actionLabel="Remove permanently"
        busy={Boolean(mutationKey)}
        onOpenChange={(open) => { if (!open && !mutationKey) setPermanentFinalTarget(null); }}
        onConfirm={confirmPermanentDelete}
        destructive
      />
    </div>
  );
};

export default MenuManager;
