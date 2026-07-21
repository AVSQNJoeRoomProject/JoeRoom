import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { Archive, ArrowLeft, Edit, Plus, RotateCcw, Search, SlidersHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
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

const emptyForm = () => ({
  name: "",
  category: CATEGORIES[0],
  price_group: PRICE_GROUPS[0],
  current_stock: "",
  storage_stock: "0",
  reorder_level: "",
  reorder_trigger_level: "",
  active: true,
});

const MenuManager = () => {
  const [menuItems, setMenuItems] = useState([]);
  const [showModal, setShowModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [formData, setFormData] = useState(emptyForm);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [priceFilter, setPriceFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("active");
  const navigate = useNavigate();

  useEffect(() => {
    loadMenuItems();
  }, []);

  const loadMenuItems = async () => {
    try {
      const response = await axios.get(`${API}/menu-items`);
      setMenuItems(response.data);
    } catch (error) {
      toast.error("Failed to load menu items");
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

  const handleSubmit = async (event) => {
    event.preventDefault();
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
      };
      if (editingItem) {
        await axios.put(`${API}/menu-items/${editingItem.id}`, data);
        toast.success("Menu item updated");
      } else {
        await axios.post(`${API}/menu-items`, data);
        toast.success("Menu item created");
      }
      setShowModal(false);
      setEditingItem(null);
      resetForm();
      await loadMenuItems();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not save this menu item");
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
    });
    setShowModal(true);
  };

  const handleArchive = async (item) => {
    if (!window.confirm(`Archive ${item.name}? It will disappear from ordering but can be restored later.`)) return;
    try {
      const response = await axios.delete(`${API}/menu-items/${item.id}`);
      toast.success(response.data.message);
      await loadMenuItems();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not archive this menu item");
    }
  };

  const handleRestore = async (item) => {
    try {
      await axios.put(`${API}/menu-items/${item.id}`, { active: true });
      toast.success(`${item.name} restored to ordering`);
      await loadMenuItems();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not restore this menu item");
    }
  };

  const handlePermanentDelete = async (item) => {
    if (!window.confirm(`Permanently remove ${item.name}? This cannot be undone.`)) return;
    if (!window.confirm(`Final check: remove ${item.name} from JoeRoom permanently?`)) return;
    try {
      const response = await axios.delete(`${API}/menu-items/${item.id}/permanent`);
      toast.success(response.data.message);
      await loadMenuItems();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not permanently remove menu item");
    }
  };

  const openNewItem = () => {
    setEditingItem(null);
    resetForm();
    setShowModal(true);
  };

  return (
    <div className="h-dvh overflow-y-auto bg-slate-50 p-4 sm:p-8">
      <div className="mx-auto max-w-7xl">
        <button onClick={() => navigate("/committee-dashboard")} className="mb-6 flex items-center gap-2 text-lg font-semibold text-slate-600 hover:text-slate-900">
          <ArrowLeft className="h-6 w-6" /> Back to Dashboard
        </button>

        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold text-slate-900 sm:text-5xl" style={{ fontFamily: "Outfit" }}>Menu Manager</h1>
            <p className="mt-2 text-slate-600">Find items by name, category, or price group. In the Archived view, unused test items can be removed permanently.</p>
          </div>
          <button data-testid="add-menu-item-btn" onClick={openNewItem} className="flex h-12 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 font-semibold text-white transition hover:bg-emerald-700 active:scale-95 sm:h-14">
            <Plus className="h-5 w-5" /> Add menu item
          </button>
        </div>

        <section className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <div className="relative min-w-0 flex-1 xl:max-w-md"><Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" /><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Search menu items" className="h-12 w-full rounded-xl border border-slate-300 bg-white pl-11 pr-4 outline-none transition focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100" /></div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <label className="sr-only" htmlFor="menu-category-filter">Category</label>
              <select id="menu-category-filter" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className="h-12 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 outline-none focus:border-emerald-500"><option value="all">All categories</option>{CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}</select>
              <label className="sr-only" htmlFor="menu-price-filter">Price group</label>
              <select id="menu-price-filter" value={priceFilter} onChange={(event) => setPriceFilter(event.target.value)} className="h-12 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 outline-none focus:border-emerald-500"><option value="all">All price groups</option>{PRICE_GROUPS.map((price) => <option key={price} value={price}>{price}</option>)}</select>
            </div>
          </div>
          <div className="mt-4 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-600"><SlidersHorizontal className="h-4 w-4" /> Show</div>
            <div className="flex flex-wrap gap-2">{[["all", `All ${menuCounts.all}`], ["active", `Active ${menuCounts.active}`], ["archived", `Archived ${menuCounts.archived}`]].map(([filter, label]) => <button key={filter} type="button" onClick={() => setStatusFilter(filter)} className={`rounded-full px-3 py-2 text-sm font-semibold transition ${statusFilter === filter ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}>{label}</button>)}</div>
          </div>
        </section>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600"><span>Showing {visibleItems.length} of {menuCounts.all} items</span><span className={menuCounts.lowStock ? "font-semibold text-red-700" : "font-semibold text-slate-600"}>{menuCounts.lowStock} low-stock active item{menuCounts.lowStock === 1 ? "" : "s"}</span></div>

        {visibleItems.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white py-20 text-center text-slate-500">No menu items match these filters.</div>
        ) : (
          <div className="grid grid-cols-1 gap-3 pb-8 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {visibleItems.map((item) => {
              const lowStock = item.active && item.current_stock <= (item.reorder_trigger_level ?? item.reorder_level);
              return (
                <article key={item.id} className={`rounded-2xl border bg-white p-4 shadow-sm ${item.active ? "border-slate-200" : "border-slate-300 bg-slate-50"}`}>
                  <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h2 className="truncate font-bold text-slate-900">{item.name}</h2><p className="mt-1 line-clamp-2 text-sm text-slate-500">{item.category}</p></div><span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${item.active ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-700"}`}>{item.active ? "Active" : "Archived"}</span></div>
                  <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 text-center text-sm"><div><div className="text-slate-500">Price</div><div className="mt-1 font-bold text-emerald-700">{item.price_group || `$${item.price.toFixed(2)}`}</div></div><div><div className="text-slate-500">Ready to sell</div><div className={`mt-1 font-bold ${lowStock ? "text-red-600" : "text-slate-900"}`}>{item.current_stock}</div></div><div><div className="text-slate-500">Storage</div><div className="mt-1 font-bold text-sky-700">{item.storage_stock || 0}</div></div><div><div className="text-slate-500">Low-stock at</div><div className="mt-1 font-bold text-amber-700">{item.reorder_trigger_level ?? item.reorder_level}</div></div><div className="col-span-2"><div className="text-slate-500">Restock target</div><div className="mt-1 font-bold text-slate-900">{item.reorder_level}</div></div></div>
                  <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3"><button data-testid={`edit-menu-item-${item.id}`} onClick={() => handleEdit(item)} className="flex h-10 items-center gap-2 rounded-lg px-3 text-blue-700 transition hover:bg-blue-100"><Edit className="h-5 w-5" />Edit</button>{item.active ? <button data-testid={`archive-menu-item-${item.id}`} onClick={() => handleArchive(item)} className="flex h-10 items-center gap-2 rounded-lg px-3 text-amber-700 transition hover:bg-amber-100"><Archive className="h-5 w-5" />Archive</button> : <><button data-testid={`restore-menu-item-${item.id}`} onClick={() => handleRestore(item)} className="flex h-10 items-center gap-2 rounded-lg px-3 text-emerald-700 transition hover:bg-emerald-100"><RotateCcw className="h-5 w-5" />Restore</button><button data-testid={`permanent-delete-menu-item-${item.id}`} onClick={() => handlePermanentDelete(item)} className="flex h-10 items-center gap-2 rounded-lg px-3 text-red-700 transition hover:bg-red-100"><Trash2 className="h-5 w-5" />Remove</button></>}</div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 sm:p-8">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <h2 className="mb-6 text-3xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>{editingItem ? "Edit Menu Item" : "Add Menu Item"}</h2>
            <form onSubmit={handleSubmit} className="space-y-6">
              <div><label className="mb-2 block text-lg font-semibold text-slate-700">Name</label><input data-testid="menu-item-name-input" type="text" required value={formData.name} onChange={(event) => setFormData({ ...formData, name: event.target.value })} className="h-14 w-full rounded-xl border-2 border-slate-300 px-4 outline-none focus:border-emerald-500" /></div>
              <div><label className="mb-2 block text-lg font-semibold text-slate-700">Category</label><select data-testid="menu-item-category-select" value={formData.category} onChange={(event) => setFormData({ ...formData, category: event.target.value })} className="h-14 w-full rounded-xl border-2 border-slate-300 px-4 outline-none focus:border-emerald-500">{CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}</select></div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><div><label className="mb-2 block text-lg font-semibold text-slate-700">Price group</label><select data-testid="menu-item-price-group-select" value={formData.price_group} onChange={(event) => setFormData({ ...formData, price_group: event.target.value })} className="h-14 w-full rounded-xl border-2 border-slate-300 px-4 outline-none focus:border-emerald-500">{PRICE_GROUPS.map((price) => <option key={price} value={price}>{price}</option>)}</select></div><div><label className="mb-2 block text-lg font-semibold text-slate-700">Ready to sell</label><input data-testid="menu-item-stock-input" type="number" min="0" required value={formData.current_stock} onChange={(event) => setFormData({ ...formData, current_stock: event.target.value })} className="h-14 w-full rounded-xl border-2 border-slate-300 px-4 outline-none focus:border-emerald-500" /></div><div><label className="mb-2 block text-lg font-semibold text-slate-700">Storage</label><input data-testid="menu-item-storage-input" type="number" min="0" required value={formData.storage_stock} onChange={(event) => setFormData({ ...formData, storage_stock: event.target.value })} className="h-14 w-full rounded-xl border-2 border-slate-300 px-4 outline-none focus:border-emerald-500" /></div><div><label className="mb-2 block text-lg font-semibold text-slate-700">Restock target</label><input data-testid="menu-item-reorder-input" type="number" min="0" required value={formData.reorder_level} onChange={(event) => setFormData({ ...formData, reorder_level: event.target.value })} className="h-14 w-full rounded-xl border-2 border-slate-300 px-4 outline-none focus:border-emerald-500" /></div><div className="sm:col-span-2"><label className="mb-2 block text-lg font-semibold text-slate-700">Low-stock trigger <span className="text-sm font-normal text-slate-500">(flag the item at or below this amount)</span></label><input data-testid="menu-item-reorder-trigger-input" type="number" min="0" placeholder="Same as restock target if blank" value={formData.reorder_trigger_level} onChange={(event) => setFormData({ ...formData, reorder_trigger_level: event.target.value })} className="h-14 w-full rounded-xl border-2 border-slate-300 px-4 outline-none focus:border-emerald-500" /></div></div>
              <label className="flex items-center gap-3"><input data-testid="menu-item-active-checkbox" type="checkbox" checked={formData.active} onChange={(event) => setFormData({ ...formData, active: event.target.checked })} className="h-6 w-6 rounded border-2 border-slate-300" /><span className="text-lg font-semibold text-slate-700">Available for ordering</span></label>
              <div className="flex items-center gap-4 pt-4"><button type="button" onClick={() => { setShowModal(false); setEditingItem(null); resetForm(); }} className="h-14 flex-1 rounded-xl border-2 border-slate-300 font-semibold text-slate-700 active:scale-95">Cancel</button><button data-testid="save-menu-item-btn" type="submit" className="h-14 flex-1 rounded-xl bg-emerald-600 font-semibold text-white transition hover:bg-emerald-700 active:scale-95">{editingItem ? "Update" : "Create"}</button></div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default MenuManager;
