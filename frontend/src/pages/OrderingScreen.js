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
  Beer,
  Gift,
  Utensils,
} from "lucide-react";
import { toast } from "sonner";
import AppHeader from "../components/layout/AppHeader";
import TouchNumberInput from "../components/ui/TouchNumberInput";
import { canAddBeerShoutItem, formatBeerShoutExpiry, getBeerShoutCartBreakdown, getBeerShoutCartTotal, getBeerShoutExpiry, getUnusuallyLargeCartItems, requiresLargeOrderConfirmation, shouldOfferBeerShout } from "../features/beerShout/beerShoutUi";
import { pieDayOrderingIsOpen } from "../features/pieDay/pieDayUi";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;

const ALL_ITEMS_KEY = "__all__";
const ALCOHOLIC_DRINKS_CATEGORY = "Drinks (Alcoholic)";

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

const normalisePieDayOrder = (value) => {
  const order = Array.isArray(value) ? value[0] : value?.order || value?.current_order || value;
  if (!order || String(order.status || "").toLowerCase() === "cancelled") return null;
  return order.id || order.order_id || order.items?.length || order.lines?.length ? order : null;
};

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
  const [activeShouts, setActiveShouts] = useState([]);
  const [selectedShout, setSelectedShout] = useState(null);
  const [alcoholChoiceOpen, setAlcoholChoiceOpen] = useState(false);
  const [shoutChooserOpen, setShoutChooserOpen] = useState(false);
  const [startShoutOpen, setStartShoutOpen] = useState(false);
  const [startShoutConfirmOpen, setStartShoutConfirmOpen] = useState(false);
  const [endShoutConfirmOpen, setEndShoutConfirmOpen] = useState(false);
  const [shoutAmount, setShoutAmount] = useState(20);
  const [shoutDuration, setShoutDuration] = useState("1");
  const [shoutBusy, setShoutBusy] = useState(false);
  const [shoutCheckoutId, setShoutCheckoutId] = useState(null);
  const [showLargeOrderConfirm, setShowLargeOrderConfirm] = useState(false);
  const [pieDayStatus, setPieDayStatus] = useState(null);
  const [pieDayOrder, setPieDayOrder] = useState(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!currentEmployee) {
      navigate("/employee-select");
      return;
    }

    const loadData = async () => {
      await Promise.all([loadMenuItems(), loadQuickPicks(), loadActiveShouts(), loadPieDayStatus()]);
    };

    loadData();
  // The local load helpers intentionally stay outside this effect so the
  // initial load and employee-change load share the same refresh behavior.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentEmployee, navigate]);

  useEffect(() => {
    const refresh = () => loadPieDayStatus();
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => {
      window.removeEventListener("focus", refresh);
      window.clearInterval(timer);
    };
  // Install one focus/interval refresh listener; the helper reads the current
  // employee from this render and the next employee change runs the main load.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
  const loadActiveShouts = async () => {
    try {
      const response = await axios.get(`${API}/beer-shouts/active`);
      setActiveShouts(response.data);
    } catch (error) {
      console.error("Failed to load active beer shouts", error);
    }
  };
  const loadPieDayStatus = async () => {
    try {
      const response = await axios.get(`${API}/pie-day/status`);
      const status = response.data;
      setPieDayStatus(status);
      const eventId = status?.event?.id || status?.id || status?.event_id;
      if (!eventId || !currentEmployee?.id || !pieDayOrderingIsOpen(status)) {
        setPieDayOrder(null);
        return;
      }
      try {
        const orderResponse = await axios.get(`${API}/pie-day/${eventId}/orders/${currentEmployee.id}`);
        setPieDayOrder(normalisePieDayOrder(orderResponse.data));
      } catch {
        setPieDayOrder(null);
      }
    } catch {
      setPieDayStatus(null);
      setPieDayOrder(null);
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

  const handleSubmitOrder = async (confirmedLargeOrder = false) => {
    if (cart.length === 0) {
      toast.error("Your cart is empty");
      return;
    }
    if (requiresLargeOrderConfirmation(cart, confirmedLargeOrder)) {
      setShowLargeOrderConfirm(true);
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

      const hasShoutedItems = selectedShout && cart.some(
        (item) => item.category === ALCOHOLIC_DRINKS_CATEGORY,
      );
      if (hasShoutedItems) {
        const checkoutId = shoutCheckoutId || crypto.randomUUID();
        setShoutCheckoutId(checkoutId);
        await axios.post(`${API}/beer-shouts/${selectedShout.id}/checkout`, { ...orderData, checkout_id: checkoutId });
      } else {
        await axios.post(`${API}/orders`, orderData);
      }
      // Keep the submitted name immutable for the confirmation screen. The
      // session can be refreshed or cleared before that screen renders.
      navigate("/order-confirmation", {
        state: {
          submittedEmployeeName: currentEmployee.display_name || `${currentEmployee.first_name || ""} ${currentEmployee.last_name || ""}`.trim(),
        },
      });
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
    if (!canAddBeerShoutItem(cart, item, selectedShout)) {
      toast.error("This Beer Shout does not have enough remaining funds for that drink.");
      return;
    }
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
  const handleCategorySelect = (category) => {
    setSelectedCategory(category);
    setSearchQuery("");
    setIsBrowseOpen(false);
    if (shouldOfferBeerShout({ browseMode, category, selectedShout, activeShouts })) {
      setAlcoholChoiceOpen(true);
    }
  };
  const ownActiveShout = activeShouts.find((shout) => shout.shouter_employee_id === currentEmployee?.id);
  const submitStartShout = async () => {
    setShoutBusy(true);
    try {
      const response = await axios.post(`${API}/beer-shouts`, {
        shouter_employee_id: currentEmployee.id,
        maximum_amount: Number(shoutAmount),
        expires_at: getBeerShoutExpiry(shoutDuration),
      });
      setActiveShouts((current) => [...current, response.data]);
      setStartShoutConfirmOpen(false);
      setStartShoutOpen(false);
      toast.success("Your Beer Shout is active.");
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not start your Beer Shout");
    } finally { setShoutBusy(false); }
  };
  const endOwnShout = async () => {
    if (!ownActiveShout) return;
    setShoutBusy(true);
    try {
      await axios.post(`${API}/beer-shouts/${ownActiveShout.id}/end`);
      setActiveShouts((current) => current.filter((shout) => shout.id !== ownActiveShout.id));
      if (selectedShout?.id === ownActiveShout.id) setSelectedShout(null);
      setEndShoutConfirmOpen(false);
      toast.success("Your Beer Shout has ended.");
    } catch (error) {
      toast.error(error.response?.data?.detail || "Could not end your Beer Shout");
    } finally { setShoutBusy(false); }
  };
  const shoutCartBreakdown = getBeerShoutCartBreakdown(cart, selectedShout);
  const displayCartTotal = getBeerShoutCartTotal(cartTotal, selectedShout, cart);
  const canAddItemToSelectedShout = (item) => canAddBeerShoutItem(cart, item, selectedShout);
  const pieDayVisible = pieDayOrderingIsOpen(pieDayStatus);
  const pieDayActionLabel = pieDayOrder ? "View/edit Pie Day" : "Order Pie Day";
  const pieDayBakeryName = pieDayStatus?.bakery_name || pieDayStatus?.bakery || pieDayStatus?.event?.bakery_name || "the Tuesday bakery";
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
              className="fixed inset-0 z-30 bg-slate-900/35 lg:hidden"
            />
          )}
          {isCartOpen && (
            <button
              aria-label="Close cart"
              onClick={() => setIsCartOpen(false)}
              className="fixed inset-0 z-40 bg-slate-900/35 lg:hidden"
            />
          )}
          {/* Categories Pane */}
          <div
            className={`h-full overflow-y-auto border-r border-slate-200 bg-white p-4 space-y-4 lg:static lg:z-auto lg:block lg:w-[240px] lg:flex-shrink-0 lg:space-y-2 lg:p-3 lg:shadow-none ${
              isBrowseOpen
                ? "fixed inset-y-0 left-0 z-40 w-[min(86vw,340px)] shadow-2xl"
                : "hidden"
            }`}
          >
            <div className="mb-6 lg:mb-3">
              <div className="mb-2 flex items-center justify-between">
                <h2
                  className="text-2xl font-bold text-slate-900 lg:text-xl"
                  style={{ fontFamily: "Outfit" }}
                >
                  Browse Items By
                </h2>
                <button
                  onClick={() => setIsBrowseOpen(false)}
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 lg:hidden"
                  aria-label="Close browse menu"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="mt-4 flex rounded-xl bg-slate-100 p-1 lg:mt-2">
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
              className={`min-h-[56px] w-full flex items-center justify-start px-5 py-3 rounded-xl font-semibold text-lg border-2 transition-all active:scale-95 lg:px-3 lg:text-base ${browseMode === "price" ? "lg:min-h-10 lg:py-1.5" : "lg:min-h-12 lg:py-2"} ${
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
                onClick={() => handleCategorySelect(category)}
                className={`w-full min-h-[56px] px-5 py-3 rounded-xl font-medium text-lg border-2 transition-all active:scale-95 text-left leading-tight lg:px-3 lg:text-base ${browseMode === "price" ? "lg:min-h-10 lg:py-1.5" : "lg:min-h-12 lg:py-2"} ${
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
            <div className="z-20 border-b border-slate-200 bg-white px-3 py-3 shadow-sm sm:px-4 lg:hidden">
              <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 sm:gap-3">
                <button
                  onClick={() => setIsBrowseOpen(true)}
                  className="flex h-14 shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 active:scale-95 sm:px-4"
                  aria-label="Browse menu categories"
                >
                  <LayoutGrid className="h-5 w-5" />
                  <span className="hidden sm:inline">Categories</span>
                </button>
                <div className="flex h-auto min-h-14 min-w-0 flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 sm:gap-3 sm:px-3">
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
                  {ownActiveShout ? (
                    <button type="button" onClick={() => setEndShoutConfirmOpen(true)} className="h-9 shrink-0 rounded-lg bg-amber-500 px-2.5 text-xs font-bold text-white shadow-sm hover:bg-amber-600">My shout · ${Number(ownActiveShout.remaining_amount).toFixed(2)}</button>
                  ) : (
                    <button type="button" data-testid="start-beer-shout-btn" onClick={() => setStartShoutOpen(true)} className="flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-2.5 text-xs font-bold text-white shadow-sm hover:bg-amber-600"><Beer className="h-3.5 w-3.5" />Start Beer Shout</button>
                  )}
                  {pieDayVisible && <button type="button" data-testid="open-pie-day-btn" onClick={() => navigate("/pie-day")} aria-label={pieDayActionLabel} className="flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-bold text-amber-900 shadow-sm hover:bg-amber-100"><Utensils className="h-3.5 w-3.5" />{pieDayActionLabel}</button>}
                </div>
              </div>
              {pieDayVisible && <div data-testid="pie-day-active-banner" className="mt-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950"><Utensils className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" /><p><strong>Pie Day is open at {pieDayBakeryName}.</strong> {pieDayOrder ? "Use View/edit Pie Day to check or replace this card’s order." : "Use Order Pie Day to choose bakery items."}</p></div>}
              <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:gap-3">
                <label className="relative min-w-0">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
                  <input
                    data-testid="menu-search-input"
                    type="text"
                    placeholder="Search the menu"
                    value={searchQuery}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    className="h-12 w-full rounded-xl border-2 border-slate-300 bg-white py-0 pl-10 pr-14 text-base outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100"
                  />
                  {searchQuery && <button type="button" aria-label="Clear menu search" onClick={() => handleSearchChange("")} className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"><X className="h-5 w-5" /></button>}
                </label>
                <div className="relative shrink-0">
                    <select
                      data-testid="menu-sort-select"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="touch-select h-12 max-w-[146px] appearance-none rounded-xl border-2 border-slate-300 bg-white py-0 pl-10 pr-7 text-sm font-medium outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-100 sm:max-w-none sm:pl-11 sm:pr-8"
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
              <div className="mb-5 hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:block">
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
                      className="text-xl font-bold text-slate-900 lg:text-2xl"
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
                  {ownActiveShout ? (
                    <button type="button" onClick={() => setEndShoutConfirmOpen(true)} className="h-10 rounded-lg bg-amber-500 px-3 text-sm font-bold text-white shadow-sm hover:bg-amber-600">My shout · ${Number(ownActiveShout.remaining_amount).toFixed(2)}</button>
                  ) : (
                    <button type="button" onClick={() => setStartShoutOpen(true)} className="flex h-10 items-center justify-center gap-2 rounded-lg bg-amber-500 px-3 text-sm font-bold text-white shadow-sm hover:bg-amber-600"><Beer className="h-4 w-4" />Start Beer Shout</button>
                  )}
                  {pieDayVisible && <button type="button" onClick={() => navigate("/pie-day")} aria-label={pieDayActionLabel} className="flex h-10 items-center justify-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 text-sm font-bold text-amber-900 shadow-sm hover:bg-amber-100"><Utensils className="h-4 w-4" />{pieDayActionLabel}</button>}
                </div>
                {pieDayVisible && <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950"><Utensils className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" /><p><strong>Pie Day is open at {pieDayBakeryName}.</strong> {pieDayOrder ? "Use View/edit Pie Day to check or replace this card’s order." : "Use Order Pie Day to choose bakery items."}</p></div>}
              </div>

              {selectedShout && <div className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-indigo-950"><span className="flex items-center gap-2 font-semibold"><Gift className="h-5 w-5" />Using {selectedShout.shouter_name}&apos;s shout — only Alcoholic drinks are free.</span><button type="button" onClick={() => { setSelectedShout(null); setShoutCheckoutId(null); }} className="text-sm font-bold underline">Buy normally</button></div>}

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
                      disabled={item.current_stock === 0 || !canAddItemToSelectedShout(item)}
                      className={`min-h-24 w-36 shrink-0 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-sm transition-[border-color,box-shadow] hover:border-emerald-400 hover:shadow-md active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 sm:w-40 sm:p-4`}
                    >
                      <div className="font-semibold text-slate-900">
                        {item.name}
                      </div>

                      <div className={`mt-1 text-lg font-bold ${item.current_stock === 0 ? "text-slate-500" : "text-emerald-600"}`}>
                        {item.current_stock === 0 ? (item.storage_stock > 0 ? "Not ready for sale" : "Out of stock") : <>{item.discount_active && <span className="mr-2 text-sm text-slate-400 line-through">${item.regular_price.toFixed(2)}</span>}${item.price.toFixed(2)}</>}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
              )}

              <div className="mb-5 hidden flex-col gap-3 lg:flex lg:flex-row">
                <div className="relative min-w-0 flex-1"><input
                  data-testid="menu-search-input-desktop"
                  type="text"
                  placeholder="Search menu items..."
                  value={searchQuery}
                  onChange={(e) => handleSearchChange(e.target.value)}
                  className="h-14 w-full rounded-xl border-2 border-slate-300 px-4 pr-14 text-base focus:border-emerald-500 focus:outline-none sm:h-16 sm:px-6 sm:pr-16 sm:text-lg"
                />{searchQuery && <button type="button" aria-label="Clear menu search" onClick={() => handleSearchChange("")} className="absolute right-1 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800"><X className="h-5 w-5" /></button>}</div>
                <div className="relative">
                  <select
                    data-testid="menu-sort-select-desktop"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                  className="touch-select h-14 w-full appearance-none rounded-xl border-2 border-slate-300 bg-white py-0 pl-12 pr-8 text-base font-medium cursor-pointer focus:border-emerald-500 focus:outline-none sm:h-16 sm:w-auto sm:text-lg"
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
              <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3 xl:gap-5">
                {filteredItems.map((item) => (
                  <div
                    key={item.id}
                    className={`flex min-h-40 flex-col rounded-2xl border bg-white p-3 transition-[border-color,box-shadow,transform] duration-200 sm:min-h-44 sm:p-4 lg:min-h-[210px] lg:p-4 ${
                      item.current_stock === 0
                        ? "border-slate-200 opacity-50"
                        : "border-slate-200 shadow-sm hover:-translate-y-1 hover:border-emerald-400 hover:shadow-xl"
                    }`}
                  >
                    <button
                      data-testid={`menu-item-${item.id}`}
                      onClick={() => increaseQuantity(item)}
                      disabled={item.current_stock === 0 || !canAddItemToSelectedShout(item)}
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

                      <div className="mt-3 text-2xl font-extrabold tracking-tight text-emerald-600 sm:text-3xl">
                        {item.discount_active && <span className="mr-2 text-sm text-slate-400 line-through">${item.regular_price.toFixed(2)}</span>}${item.price.toFixed(2)}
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
                            disabled={!canAddItemToSelectedShout(item)}
                            className="h-14 w-full rounded-xl bg-emerald-600 font-bold tracking-wide text-white transition-colors hover:bg-emerald-700 active:scale-95 disabled:cursor-not-allowed disabled:bg-slate-300"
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
                              disabled={!canAddItemToSelectedShout(item)}
                              className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition-all active:scale-95 disabled:cursor-not-allowed disabled:bg-slate-300"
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

            <div className="border-t border-slate-200 bg-white p-3 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] sm:px-4 lg:hidden">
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
                  <span className="block text-xl font-extrabold">${displayCartTotal.toFixed(2)}</span>
                </span>
                <ChevronRight className="h-6 w-6" />
              </span>
            </button>
            </div>
          </div>

          {/* Cart Pane */}
          <div
            className={`h-full flex-col bg-white border-l border-slate-100 lg:relative lg:z-auto lg:flex lg:w-[320px] lg:flex-shrink-0 ${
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
                  className="ml-auto flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 lg:hidden"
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
                          {selectedShout && item.category === ALCOHOLIC_DRINKS_CATEGORY ? "$0.00 with Beer Shout" : <>{item.discount_active && <span className="mr-2 text-sm text-slate-400 line-through">${item.regular_price.toFixed(2)}</span>}${item.price.toFixed(2)} paid by you</>}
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
                        disabled={!canAddItemToSelectedShout(item)}
                        className="w-10 h-10 flex items-center justify-center bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg active:scale-95 transition-all disabled:cursor-not-allowed disabled:bg-slate-300"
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
              {selectedShout && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-950">
                  <p className="font-semibold">Only Alcoholic drinks are free with this shout.</p>
                  <div className="mt-2 flex justify-between gap-3"><span>Covered by shout</span><span className="font-bold">${shoutCartBreakdown.shoutTotal.toFixed(2)}</span></div>
                  <div className="mt-1 flex justify-between gap-3"><span>Paid by you</span><span className="font-bold">${shoutCartBreakdown.paidTotal.toFixed(2)}</span></div>
                </div>
              )}
              <div className="flex items-center justify-between text-xl font-bold text-slate-900 mb-4">
                <span>Total:</span>
                <span className="text-3xl text-emerald-600">
                  ${displayCartTotal.toFixed(2)}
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

      {alcoholChoiceOpen && (
        <BeerShoutModal title="Alcoholic drinks" onClose={() => { setAlcoholChoiceOpen(false); setSelectedCategory(ALL_ITEMS_KEY); }}>
          <p className="text-slate-600">Would you like to use an active Beer Shout, or buy your drinks normally?</p>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <button type="button" data-testid="use-beer-shout-choice" onClick={() => { setAlcoholChoiceOpen(false); setShoutChooserOpen(true); }} className="min-h-28 rounded-2xl bg-amber-600 p-4 text-left font-bold text-white hover:bg-amber-700"><Gift className="mb-2 h-6 w-6" />Use a shout<span className="mt-1 block text-sm font-medium text-amber-100">Choose an active shout for a free drink.</span></button>
            <button type="button" data-testid="buy-normally-choice" onClick={() => setAlcoholChoiceOpen(false)} className="min-h-28 rounded-2xl border-2 border-slate-300 bg-white p-4 text-left font-bold text-slate-900 hover:bg-slate-50"><ShoppingCart className="mb-2 h-6 w-6 text-slate-600" />Buy normally<span className="mt-1 block text-sm font-medium text-slate-500">Add the drinks to your own balance.</span></button>
          </div>
        </BeerShoutModal>
      )}

      {shoutChooserOpen && (
        <BeerShoutModal title="Choose a Beer Shout" onClose={() => setShoutChooserOpen(false)}>
          {activeShouts.length === 0 ? <p className="text-slate-600">There are no active Beer Shouts right now. You can still buy normally.</p> : <div className="space-y-3">{activeShouts.map((shout) => <button key={shout.id} type="button" onClick={() => { setSelectedShout(shout); setShoutCheckoutId(null); setShoutChooserOpen(false); }} className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left hover:border-amber-400 hover:bg-amber-50"><span className="block text-lg font-bold text-slate-900">{shout.shouter_name}</span><span className="mt-1 block text-slate-600">${Number(shout.remaining_amount).toFixed(2)} left · ends {formatBeerShoutExpiry(shout.expires_at)}</span></button>)}</div>}
          <button type="button" onClick={() => { setShoutChooserOpen(false); setAlcoholChoiceOpen(false); }} className="mt-5 h-12 w-full rounded-xl border border-slate-300 font-bold text-slate-700">Buy normally</button>
        </BeerShoutModal>
      )}

      {startShoutOpen && (
        <BeerShoutModal title="Start Beer Shout" onClose={() => setStartShoutOpen(false)}>
          <label className="block font-semibold text-slate-700">Maximum amount<TouchNumberInput data-testid="beer-shout-amount" min={0.01} step={0.5} allowDecimal value={shoutAmount} onChange={setShoutAmount} ariaLabel="Beer Shout maximum amount" className="mt-2" /></label>
          <p className="mt-5 font-semibold text-slate-700">How long should it run?</p><div className="mt-2 grid grid-cols-3 gap-2">{[["1", "1 hour"], ["2", "2 hours"], ["end-of-day", "End today"]].map(([value, label]) => <button key={value} type="button" onClick={() => setShoutDuration(value)} className={`h-14 rounded-xl font-bold ${shoutDuration === value ? "bg-amber-600 text-white" : "border border-slate-300 bg-white text-slate-700"}`}>{label}</button>)}</div>
          <button type="button" disabled={!Number(shoutAmount) || Number(shoutAmount) <= 0} onClick={() => setStartShoutConfirmOpen(true)} className="mt-6 h-14 w-full rounded-2xl bg-amber-600 font-bold text-white disabled:opacity-50">Review Beer Shout</button>
        </BeerShoutModal>
      )}

      {startShoutConfirmOpen && <BeerShoutModal title="Start this Beer Shout?" onClose={() => setStartShoutConfirmOpen(false)}><p className="text-slate-600">You are opening a shared tab for up to <strong>${Number(shoutAmount).toFixed(2)}</strong>. You are charged only for drinks actually used. It ends {formatBeerShoutExpiry(getBeerShoutExpiry(shoutDuration))}.</p><button type="button" disabled={shoutBusy} onClick={submitStartShout} className="mt-6 h-14 w-full rounded-2xl bg-amber-600 font-bold text-white disabled:opacity-50">{shoutBusy ? "Starting..." : "Yes, start Beer Shout"}</button></BeerShoutModal>}

      {endShoutConfirmOpen && <BeerShoutModal title="End your Beer Shout?" onClose={() => setEndShoutConfirmOpen(false)}><p className="text-slate-600">No more drinks can be added. You will only be charged for drinks already used.</p><button type="button" disabled={shoutBusy} onClick={endOwnShout} className="mt-6 h-14 w-full rounded-2xl bg-slate-800 font-bold text-white disabled:opacity-50">{shoutBusy ? "Ending..." : "Yes, end my shout"}</button></BeerShoutModal>}

      {showLargeOrderConfirm && <BeerShoutModal title="Check your order" onClose={() => setShowLargeOrderConfirm(false)}><p className="text-slate-600">You have selected more than one of the following item{getUnusuallyLargeCartItems(cart).length === 1 ? "" : "s"}. Is this correct?</p><ul className="mt-4 space-y-2 rounded-2xl bg-amber-50 p-4 text-slate-900">{getUnusuallyLargeCartItems(cart).map((item) => <li key={item.id} className="flex justify-between gap-3"><span className="font-semibold">{item.name}</span><span className="font-bold">× {item.quantity}</span></li>)}</ul><div className="mt-6 grid gap-3 sm:grid-cols-2"><button type="button" onClick={() => setShowLargeOrderConfirm(false)} className="h-14 rounded-2xl border-2 border-slate-300 font-bold text-slate-700">Go back</button><button type="button" onClick={() => { setShowLargeOrderConfirm(false); handleSubmitOrder(true); }} className="h-14 rounded-2xl bg-emerald-600 font-bold text-white hover:bg-emerald-700">Yes, submit order</button></div></BeerShoutModal>}
    </>
  );
};

const BeerShoutModal = ({ title, children, onClose }) => (
  <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/55 p-4">
    <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-7">
      <div className="flex items-start justify-between gap-4"><h2 className="text-2xl font-bold text-slate-900">{title}</h2><button type="button" onClick={onClose} aria-label={`Close ${title}`} className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"><X /></button></div>
      <div className="mt-4">{children}</div>
    </div>
  </div>
);

export default OrderingScreen;
