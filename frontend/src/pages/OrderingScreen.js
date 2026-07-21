import React, { useState, useEffect } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { useSession } from "../contexts/SessionContext";
import {
  ShoppingCart,
  Trash2,
  Plus,
  Minus,
  X,
  LayoutGrid,
  ArrowUpDown,
  Search,
  Sparkles,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import AppHeader from "../components/layout/AppHeader";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const ALL_ITEMS_KEY = "__all__";

const CATEGORIES = [
  "Chocolate",
  "Muesli Bars, Nuts, Chips, Noodles, Soup and Rice",
  "Biscuits and Cookies",
  "Misc",
  "Drinks (Non Alcoholic)",
  "Drinks (Alcoholic)",
  "Freezer Items",
];
const PRICE_GROUPS = [
  "$0.50",
  "$1.00",
  "$1.50",
  "$2.00",
  "$2.50",
  "$3.00",
  "$3.50",
  "$4.00",
  "$4.50",
  "$5.00",
];

const OrderingScreen = () => {
  const {
    currentEmployee,
    cart,
    addToCart,
    removeFromCart,
    updateQuantity,
    clearCart,
    cartTotal,
    updateActivity,
    resetSession,
  } = useSession();
  const [menuItems, setMenuItems] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState(ALL_ITEMS_KEY);
  const [browseMode, setBrowseMode] = useState("category");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("name"); // 'name', 'price-asc', 'price-desc'
  const [loading, setLoading] = useState(true);
  const [isBrowseOpen, setIsBrowseOpen] = useState(false);
  const [isCartOpen, setIsCartOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!currentEmployee) {
      navigate("/employee-select");
      return;
    }

    const loadData = async () => {
      await Promise.all([loadMenuItems(), loadQuickPicks()]);
    };

    loadData();
  }, [currentEmployee, navigate]);

  const loadMenuItems = async () => {
    try {
      const response = await axios.get(`${API}/menu-items?active_only=true`);
      setMenuItems(response.data);
    } catch (error) {
      console.error("Failed to load menu items:", error);
      toast.error("Failed to load menu items");
    } finally {
      setLoading(false);
    }
  };
  const [quickPickItems, setQuickPickItems] = useState([]);
  const loadQuickPicks = async () => {
    try {
      const response = await axios.get(`${API}/menu-items/popular`);
      setQuickPickItems(response.data);
    } catch (error) {
      console.error(error);
    }
  };
  const filteredItems = menuItems
    .filter((item) => {
      const matchesCategory =
        selectedCategory === ALL_ITEMS_KEY ||
        (browseMode === "category"
          ? item.category === selectedCategory
          : item.price_group === selectedCategory);
      const matchesSearch =
        searchQuery === "" ||
        item.name.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCategory && matchesSearch;
    })
    .sort((a, b) => {
      if (sortBy === "price-asc") return a.price - b.price;
      if (sortBy === "price-desc") return b.price - a.price;
      return a.name.localeCompare(b.name);
    });
  const cartItemCount = cart.reduce((total, item) => total + item.quantity, 0);

  const handleSubmitOrder = async () => {
    if (cart.length === 0) {
      toast.error("Your cart is empty");
      return;
    }

    try {
      const orderData = {
        employee_id: currentEmployee.id,
        items: cart.map((item) => ({
          menu_item_id: item.id,
          quantity: item.quantity,
        })),
      };

      await axios.post(`${API}/orders`, orderData);
      navigate("/order-confirmation");
    } catch (error) {
      console.error("Failed to submit order:", error);
      toast.error(error.response?.data?.detail || "Failed to submit order");
    }
  };

  if (!currentEmployee) return null;

  const getCartQuantity = (itemId) => {
    const cartItem = cart.find((item) => item.id === itemId);
    return cartItem ? cartItem.quantity : 0;
  };

  const increaseQuantity = (item) => {
    const quantityInCart = getCartQuantity(item.id);
    if (item.current_stock <= 0) {
      toast.error(item.storage_stock > 0 ? `${item.name} is in storage and not ready for sale` : `${item.name} is out of stock`);
      return;
    }
    if (quantityInCart >= item.current_stock) {
      toast.error(`Only ${item.current_stock} ${item.name} available`);
      return;
    }
    addToCart(item);
  };

  const decreaseQuantity = (item) => {
    const qty = getCartQuantity(item.id);

    if (qty <= 1) {
      removeFromCart(item.id);
    } else {
      updateQuantity(item.id, qty - 1);
    }
  };

  const handleSearchChange = (value) => {
    setSearchQuery(value);
    if (value) setSelectedCategory(ALL_ITEMS_KEY);
  };
  const displayedGroups = browseMode === "category" ? CATEGORIES : PRICE_GROUPS;
  return (
    <>
      <div
        className="flex h-dvh flex-col bg-slate-50"
        onTouchStart={updateActivity}
        onClick={updateActivity}
      >
        <div className="px-4 pt-4 sm:px-6 sm:pt-6">
          <AppHeader
            title="Order"
            showClock={false}
            actions={
              <button
                data-testid="cancel-order-btn"
                onClick={resetSession}
                className="flex h-12 items-center rounded-2xl border border-slate-300 bg-white px-5 font-medium text-slate-700 transition hover:bg-slate-50 active:scale-95"
              >
                Change Employee
              </button>
            }
          />
        </div>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          {isBrowseOpen && (
            <button
              aria-label="Close browse menu"
              onClick={() => setIsBrowseOpen(false)}
              className="fixed inset-0 z-30 bg-slate-900/35 2xl:hidden"
            />
          )}
          {isCartOpen && (
            <button
              aria-label="Close cart"
              onClick={() => setIsCartOpen(false)}
              className="fixed inset-0 z-40 bg-slate-900/35 2xl:hidden"
            />
          )}
          {/* Categories Pane */}
          <div
            className={`h-full overflow-y-auto border-r border-slate-200 bg-white p-4 space-y-4 2xl:static 2xl:z-auto 2xl:block 2xl:w-[280px] 2xl:flex-shrink-0 2xl:shadow-none ${
              isBrowseOpen
                ? "fixed inset-y-0 left-0 z-40 w-[min(86vw,340px)] shadow-2xl"
                : "hidden"
            }`}
          >
            <div className="mb-6">
              <div className="mb-2 flex items-center justify-between">
                <h2
                  className="text-2xl font-bold text-slate-900"
                  style={{ fontFamily: "Outfit" }}
                >
                  Browse Items By
                </h2>
                <button
                  onClick={() => setIsBrowseOpen(false)}
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 2xl:hidden"
                  aria-label="Close browse menu"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="mt-4 flex rounded-xl bg-slate-100 p-1">
                <button
                  onClick={() => {
                    setBrowseMode("category");
                    setSelectedCategory(ALL_ITEMS_KEY);
                  }}
                  className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
                    browseMode === "category"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  Item Type
                </button>

                <button
                  onClick={() => {
                    setBrowseMode("price");
                    setSelectedCategory(ALL_ITEMS_KEY);
                  }}
                  className={`flex-1 rounded-lg py-2 text-sm font-semibold transition ${
                    browseMode === "price"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  Price Group
                </button>
              </div>
            </div>
            <button
              data-testid="category-btn-all-items"
              onClick={() => {
                setSelectedCategory(ALL_ITEMS_KEY);
                setSearchQuery("");
                setIsBrowseOpen(false);
              }}
              className={`min-h-[56px] w-full flex items-center justify-start px-5 py-3 rounded-xl font-semibold text-lg border-2 transition-all active:scale-95 ${
                selectedCategory === ALL_ITEMS_KEY
                  ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                  : "border-transparent bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              <LayoutGrid className="w-5 h-5 mr-3 flex-shrink-0" />
              All Items
            </button>
            {displayedGroups.map((category) => (
              <button
                key={category}
                data-testid={`category-btn-${category.toLowerCase().replace(/[^a-z0-9]/g, "-")}`}
                onClick={() => {
                  setSelectedCategory(category);
                  setSearchQuery("");
                  setIsBrowseOpen(false);
                }}
                className={`w-full min-h-[56px] px-5 py-3 rounded-xl font-medium text-lg border-2 transition-all active:scale-95 text-left leading-tight ${
                  selectedCategory === category
                    ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                    : "border-transparent bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                <span className="block whitespace-normal">{category}</span>
              </button>
            ))}
          </div>

          {/* Menu Items Pane */}
          <div className="flex min-w-0 flex-1 flex-col bg-slate-50">
            {/* Keep the Surface Go controls outside the scroll area. This
                avoids menu cards showing behind a sticky overlay. */}
            <div className="z-20 border-b border-slate-200 bg-white px-3 py-3 shadow-sm sm:px-4 2xl:hidden">
              <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 sm:gap-3">
                <button
                  onClick={() => setIsBrowseOpen(true)}
                  className="flex h-14 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 active:scale-95 sm:px-4"
                  aria-label="Browse menu categories"
                >
                  <LayoutGrid className="h-5 w-5" />
                  <span className="hidden sm:inline">Categories</span>
                </button>
                <div className="flex h-14 min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 sm:gap-3 sm:px-3">
                  {currentEmployee.photo ? (
                    <img src={currentEmployee.photo} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover ring-2 ring-emerald-200" />
                  ) : (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-700">
                      {currentEmployee.first_name?.charAt(0)}{currentEmployee.last_name?.charAt(0)}
                    </div>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-slate-900">{currentEmployee.display_name}</span>
                    <span className="block text-xs font-medium text-slate-500">Your balance</span>
                  </span>
                  <span className={`shrink-0 rounded-lg px-2 py-1 text-sm font-bold ${currentEmployee.balance > 50 ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}`}>
                    ${currentEmployee.balance.toFixed(2)}
                  </span>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:gap-3">
                <label className="relative min-w-0">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                  <input
                    data-testid="menu-search-input"
                    type="text"
                    placeholder="Search the menu"
                    value={searchQuery}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    className="h-12 w-full rounded-xl border-2 border-slate-300 bg-white py-0 pl-10 pr-4 text-base outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                  />
                </label>
                <div className="relative shrink-0">
                    <select
                      data-testid="menu-sort-select"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="h-12 max-w-[146px] appearance-none rounded-xl border-2 border-slate-300 bg-white py-0 pl-10 pr-7 text-sm font-medium outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 sm:max-w-none sm:pl-11 sm:pr-8"
                    >
                      <option value="name">Sort: Name</option>
                      <option value="price-asc">Price: Low–High</option>
                      <option value="price-desc">Price: High–Low</option>
                    </select>
                    <ArrowUpDown className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500 sm:left-4 sm:h-5 sm:w-5" />
                </div>
              </div>
              <div className="mt-2 flex items-center justify-between gap-3 px-1 text-xs font-medium text-slate-500">
                <span className="truncate">{selectedCategory === ALL_ITEMS_KEY ? "All menu items" : selectedCategory}</span>
                <span className="shrink-0">{filteredItems.length} shown</span>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
            <div className="mb-6">
              <div className="mb-6 hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:rounded-3xl sm:p-6 2xl:block">
                <div className="flex items-center gap-3 sm:gap-5">
                  {currentEmployee.photo ? (
                    <img
                      src={currentEmployee.photo}
                      alt={currentEmployee.display_name}
                      className="h-12 w-12 rounded-full object-cover ring-2 ring-emerald-200 sm:h-16 sm:w-16"
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-base font-bold text-emerald-700 ring-2 ring-emerald-200 sm:h-16 sm:w-16 sm:text-xl">
                      {currentEmployee.first_name?.charAt(0)}
                      {currentEmployee.last_name?.charAt(0)}
                    </div>
                  )}

                  <div className="flex-1">
                    <div
                      className="text-xl font-bold text-slate-900 sm:text-3xl"
                      style={{ fontFamily: "Outfit" }}
                    >
                      {currentEmployee.display_name}
                    </div>

                    <div className="mt-2 flex items-center gap-2">
                      <span className="text-sm font-medium uppercase tracking-wider text-slate-500">
                        Current Balance
                      </span>

                      <span
                        className={`rounded-full px-3 py-1 text-sm font-bold ${
                          currentEmployee.balance > 50
                            ? "bg-red-100 text-red-700"
                            : "bg-emerald-100 text-emerald-700"
                        }`}
                      >
                        ${currentEmployee.balance.toFixed(2)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {quickPickItems.length > 0 && selectedCategory === ALL_ITEMS_KEY && !searchQuery && (
              <div className="mb-6">
                <h3
                  className="sr-only"
                  style={{ fontFamily: "Outfit" }}
                >
                  ⭐ Most Popular
                </h3>

                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                      <Sparkles className="h-5 w-5" />
                    </div>
                    <h3 className="text-xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>
                      Quick picks
                    </h3>
                  </div>
                  <span className="text-sm font-medium text-slate-500">Tap to add</span>
                </div>

                <div className="flex gap-3 overflow-x-auto pb-1">
                  {quickPickItems.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => increaseQuantity(item)}
                      disabled={item.current_stock === 0}
                      className={`min-h-24 w-36 shrink-0 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm transition-[border-color,box-shadow] hover:border-emerald-400 hover:shadow-md active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:w-40 sm:p-4`}
                    >
                      <div className="font-semibold text-slate-900">
                        {item.name}
                      </div>

                      <div className={`mt-1 text-lg font-bold ${item.current_stock === 0 ? "text-slate-500" : "text-emerald-600"}`}>
                        {item.current_stock === 0 ? (item.storage_stock > 0 ? "Not ready for sale" : "Out of stock") : `$${item.price.toFixed(2)}`}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
              )}

              <div className="mb-8 hidden flex-col gap-3 2xl:flex 2xl:flex-row">
                <input
                  data-testid="menu-search-input-desktop"
                  type="text"
                  placeholder="Search menu items..."
                  value={searchQuery}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  className="h-14 w-full flex-1 rounded-xl border-2 border-slate-300 px-4 text-base focus:border-emerald-500 focus:outline-none sm:h-16 sm:px-6 sm:text-lg"
                />
                <div className="relative">
                  <select
                    data-testid="menu-sort-select-desktop"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                  className="h-14 w-full appearance-none rounded-xl border-2 border-slate-300 bg-white py-0 pl-12 pr-8 text-base font-medium cursor-pointer focus:border-emerald-500 focus:outline-none sm:h-16 sm:w-auto sm:text-lg"
                  >
                    <option value="name">Sort: Name (A-Z)</option>
                    <option value="price-asc">Sort: Price (Low → High)</option>
                    <option value="price-desc">Sort: Price (High → Low)</option>
                  </select>
                  <ArrowUpDown className="w-5 h-5 text-slate-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
              </div>
            </div>

            {loading ? (
              <div className="text-center py-20 text-xl text-slate-500">
                Loading menu...
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="text-center py-20 text-xl text-slate-500">
                No items found
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:gap-4 2xl:grid-cols-3 2xl:gap-6">
                {filteredItems.map((item) => (
                  <div
                    key={item.id}
                    className={`flex min-h-40 flex-col rounded-2xl border bg-white p-3 transition-[border-color,box-shadow,transform] duration-200 sm:min-h-44 sm:p-4 2xl:min-h-64 2xl:rounded-3xl 2xl:p-5 ${
                      item.current_stock === 0
                        ? "border-slate-200 opacity-50"
                        : "border-slate-200 shadow-sm hover:-translate-y-1 hover:border-emerald-400 hover:shadow-xl"
                    }`}
                  >
                    <button
                      data-testid={`menu-item-${item.id}`}
                      onClick={() => increaseQuantity(item)}
                      disabled={item.current_stock === 0}
                      aria-label={`Add ${item.name} to cart`}
                      className="flex flex-1 flex-col text-left"
                    >
                      <div className="leading-tight text-lg font-semibold text-slate-900">
                        {item.name}
                      </div>

                      {selectedCategory === ALL_ITEMS_KEY && (
                        <div className="mb-2 truncate text-xs uppercase tracking-[0.15em] text-slate-500">
                          {item.category}
                        </div>
                      )}

                      <div className="mt-3 text-2xl font-extrabold tracking-tight text-emerald-600 sm:text-3xl 2xl:mt-4 2xl:text-4xl">
                        ${item.price.toFixed(2)}
                      </div>

                      <div className="mt-2 text-sm text-slate-500">
                        {item.current_stock === 0
                          ? (item.storage_stock > 0 ? "In storage — not ready for sale" : "Out of stock")
                          : `${item.current_stock} in stock`}
                      </div>
                    </button>

                    <div className="flex-1" />

                    {item.current_stock > 0 && (
                      <div className="mt-3 sm:mt-5">
                        {getCartQuantity(item.id) === 0 ? (
                          <button
                            onClick={() => increaseQuantity(item)}
                            className="h-14 w-full rounded-xl bg-emerald-600 font-bold tracking-wide text-white transition-colors hover:bg-emerald-700 active:scale-95"
                          >
                            + Add
                          </button>
                        ) : (
                          <div className="flex items-center justify-between">
                            <button
                              onClick={() => decreaseQuantity(item)}
                              className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-200 hover:bg-slate-300 transition-all active:scale-95"
                            >
                              <Minus className="w-5 h-5" />
                            </button>

                            <div className="text-xl font-bold text-slate-900">
                              {getCartQuantity(item.id)}
                            </div>

                            <button
                              onClick={() => increaseQuantity(item)}
                              className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition-all active:scale-95"
                            >
                              <Plus className="w-5 h-5" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            </div>

            <div className="border-t border-slate-200 bg-white p-3 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] sm:px-4 2xl:hidden">
            <button
              data-testid="open-cart-btn"
              onClick={() => setIsCartOpen(true)}
              className="flex h-16 w-full items-center justify-between gap-3 rounded-2xl bg-emerald-600 px-4 text-left text-white shadow-md transition-colors hover:bg-emerald-700 active:scale-[0.99]"
              aria-label={`Open cart with ${cartItemCount} item${cartItemCount === 1 ? "" : "s"}`}
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/15">
                  <ShoppingCart className="h-6 w-6" />
                </span>
                <span className="min-w-0">
                  <span className="block font-bold">{cartItemCount ? "View cart" : "Your cart"}</span>
                  <span className="block text-sm text-emerald-100">{cartItemCount ? `${cartItemCount} item${cartItemCount === 1 ? "" : "s"} ready to order` : "Add menu items to begin"}</span>
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-2 text-right">
                <span>
                  <span className="block text-xs font-medium text-emerald-100">Total</span>
                  <span className="block text-xl font-extrabold">${cartTotal.toFixed(2)}</span>
                </span>
                <ChevronRight className="h-6 w-6" />
              </span>
            </button>
            </div>
          </div>

          {/* Cart Pane */}
          <div
            className={`h-full flex-col bg-white border-l border-slate-100 2xl:relative 2xl:z-auto 2xl:flex 2xl:w-[320px] 2xl:flex-shrink-0 ${
              isCartOpen
                ? "fixed inset-y-0 right-0 z-50 flex w-[min(92vw,380px)] shadow-2xl"
                : "hidden"
            }`}
          >
            <div className="p-6 border-b border-slate-200">
              <div className="flex items-center gap-3 mb-2">
                <ShoppingCart
                  className="w-8 h-8 text-emerald-600"
                  strokeWidth={2.5}
                />
                <h2
                  className="text-2xl font-bold text-slate-900"
                  style={{ fontFamily: "Outfit" }}
                >
                  Your Order
                </h2>
                <button
                  onClick={() => setIsCartOpen(false)}
                  className="ml-auto flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 2xl:hidden"
                  aria-label="Close cart"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <p className="text-slate-600">{cartItemCount} item{cartItemCount === 1 ? "" : "s"}</p>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {cart.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center text-center">
                  <ShoppingCart
                    className="mb-6 h-16 w-16 text-slate-300"
                    strokeWidth={1.8}
                  />

                  <h3
                    className="text-xl font-semibold text-slate-700"
                    style={{ fontFamily: "Outfit" }}
                  >
                    Your cart is empty
                  </h3>

                  <p className="mt-2 max-w-[220px] text-sm leading-6 text-slate-500">
                    Add items from the menu to begin your order.
                  </p>
                </div>
              ) : (
                cart.map((item) => (
                  <div
                    key={item.id}
                    data-testid={`cart-item-${item.id}`}
                    className="bg-slate-50 rounded-xl p-4 border border-slate-200"
                  >
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex-1">
                        <div className="font-semibold text-slate-900">
                          {item.name}
                        </div>
                        <div className="text-emerald-600 font-bold">
                          ${item.price.toFixed(2)}
                        </div>
                      </div>
                      <button
                        data-testid={`remove-cart-item-${item.id}`}
                        onClick={() => removeFromCart(item.id)}
                        className="w-10 h-10 flex items-center justify-center rounded-lg hover:bg-red-100 text-red-600 active:scale-95 transition-all"
                      >
                        <X className="w-5 h-5" strokeWidth={2.5} />
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        data-testid={`decrease-qty-${item.id}`}
                        onClick={() =>
                          updateQuantity(item.id, item.quantity - 1)
                        }
                        className="w-10 h-10 flex items-center justify-center bg-slate-200 hover:bg-slate-300 rounded-lg active:scale-95 transition-all"
                      >
                        <Minus className="w-5 h-5" strokeWidth={2.5} />
                      </button>
                      <div className="flex-1 text-center font-bold text-lg">
                        {item.quantity}
                      </div>
                      <button
                        data-testid={`increase-qty-${item.id}`}
                        onClick={() => increaseQuantity(item)}
                        className="w-10 h-10 flex items-center justify-center bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg active:scale-95 transition-all"
                      >
                        <Plus className="w-5 h-5" strokeWidth={2.5} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="mt-auto p-6 bg-slate-50 border-t border-slate-200 space-y-4">
              {cart.length > 0 && (
                <button
                  data-testid="clear-cart-btn"
                  onClick={clearCart}
                  className="w-full h-14 border-2 border-slate-300 hover:border-red-500 text-slate-700 hover:text-red-600 font-semibold rounded-xl active:scale-95 transition-all flex items-center justify-center gap-2"
                >
                  <Trash2 className="w-5 h-5" />
                  Clear Cart
                </button>
              )}
              <div className="flex items-center justify-between text-xl font-bold text-slate-900 mb-4">
                <span>Total:</span>
                <span className="text-3xl text-emerald-600">
                  ${cartTotal.toFixed(2)}
                </span>
              </div>
              <button
                data-testid="submit-order-btn"
                onClick={handleSubmitOrder}
                disabled={cart.length === 0}
                className="w-full h-20 bg-emerald-600 hover:bg-emerald-700 text-white text-2xl font-bold rounded-2xl shadow-lg active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Submit Order
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

export default OrderingScreen;
