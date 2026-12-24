import React, { useEffect, useRef, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import {
  ArrowUpDown,
  Beer,
  ChevronRight,
  Gift,
  LayoutGrid,
  Minus,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
  Utensils,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { useSession } from "../contexts/SessionContext";
import AppHeader from "../components/layout/AppHeader";
import PageContainer from "../components/layout/PageContainer";
import TouchNumberInput from "../components/ui/TouchNumberInput";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import { Input } from "../components/ui/input";
import SegmentedControl from "../components/ui/SegmentedControl";
import StatePanel from "../components/ui/StatePanel";
import StatusBadge from "../components/ui/StatusBadge";
import {
  canAddBeerShoutItem,
  formatBeerShoutExpiry,
  getBeerShoutCartBreakdown,
  getBeerShoutCartTotal,
  getBeerShoutExpiry,
  getUnusuallyLargeCartItems,
  requiresLargeOrderConfirmation,
  shouldOfferBeerShout,
} from "../features/beerShout/beerShoutUi";
import { pieDayOrderingIsOpen } from "../features/pieDay/pieDayUi";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "http://127.0.0.1:8000";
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

const SORT_OPTIONS = [
  { value: "name", label: "Name" },
  { value: "price-asc", label: "Price low" },
  { value: "price-desc", label: "Price high" },
];

const formatMoney = (value) => `$${Number(value || 0).toFixed(2)}`;

const normalisePieDayOrder = (value) => {
  const order = Array.isArray(value) ? value[0] : value?.order || value?.current_order || value;
  if (!order || String(order.status || "").toLowerCase() === "cancelled") return null;
  return order.id || order.order_id || order.items?.length || order.lines?.length ? order : null;
};

const getEmployeeBalanceStatus = (balance) => {
  const numericBalance = Number(balance || 0);
  if (numericBalance < 0) return { variant: "credit", label: `${formatMoney(numericBalance)} credit` };
  if (numericBalance > 100) return { variant: "overdue", label: `${formatMoney(numericBalance)} overdue` };
  if (numericBalance > 0) return { variant: "warning", label: `${formatMoney(numericBalance)} owing` };
  return { variant: "success", label: "$0.00 clear" };
};

const POSDialog = ({ open, onOpenChange, title, description, children, returnFocusRef, className = "" }) => {
  const handleCloseAutoFocus = (event) => {
    const target = returnFocusRef?.current;
    if (target && typeof target.focus === "function" && document.contains(target)) {
      event.preventDefault();
      target.focus();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={`max-w-xl ${className}`} onCloseAutoFocus={handleCloseAutoFocus}>
        <DialogHeader className="pr-12">
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
};

const CartPanel = ({
  cart,
  cartItemCount,
  displayCartTotal,
  selectedShout,
  shoutCartBreakdown,
  increaseQuantity,
  removeFromCart,
  updateQuantity,
  clearCart,
  canAddItemToSelectedShout,
  isSubmitting,
  handleSubmitOrder,
}) => (
  <div className="ordering-cart-panel flex min-h-0 flex-1 flex-col bg-surface">
    <div className="shrink-0 border-b border-border px-4 py-4 sm:px-5">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-control bg-primary text-primary-foreground"><ShoppingCart className="h-5 w-5" aria-hidden="true" /></span>
        <div className="min-w-0">
          <h2 className="text-app-h2 font-bold text-ink">Your order</h2>
          <p className="text-sm text-muted-foreground">{cartItemCount} item{cartItemCount === 1 ? "" : "s"}</p>
        </div>
      </div>
    </div>

    <div className="ordering-cart-items min-h-0 flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
      {cart.length === 0 ? (
        <div className="flex min-h-64 flex-col items-center justify-center text-center">
          <ShoppingCart className="h-14 w-14 text-muted-foreground/40" aria-hidden="true" />
          <h3 className="mt-4 text-app-h3 font-bold text-ink">Your cart is empty</h3>
          <p className="mt-2 max-w-[220px] text-sm leading-6 text-muted-foreground">Add items from the menu to begin your order.</p>
        </div>
      ) : (
        cart.map((item) => (
          <article key={item.id} data-testid={`cart-item-${item.id}`} className="rounded-control border border-border bg-muted p-3 shadow-control">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate text-app-h3 font-semibold text-ink">{item.name}</h3>
                <p className="mt-1 text-sm font-bold text-primary">
                  {selectedShout && item.category === ALCOHOLIC_DRINKS_CATEGORY ? "$0.00 with Beer Shout" : <>{item.discount_active ? <span className="mr-2 text-muted-foreground line-through">{formatMoney(item.regular_price)}</span> : null}{formatMoney(item.price)} paid by you</>}
                </p>
              </div>
              <Button type="button" data-testid={`remove-cart-item-${item.id}`} variant="ghost" size="icon" aria-label={`Remove ${item.name} from cart`} onClick={() => removeFromCart(item.id)} className="h-14 w-14 shrink-0 text-overdue hover:bg-overdue/10">
                <X className="h-5 w-5" aria-hidden="true" />
              </Button>
            </div>
            <div className="mt-3 flex items-center gap-2">
              <Button type="button" data-testid={`decrease-qty-${item.id}`} variant="secondary" size="icon" aria-label={`Decrease ${item.name} quantity`} onClick={() => updateQuantity(item.id, item.quantity - 1)}>
                <Minus className="h-5 w-5" aria-hidden="true" />
              </Button>
              <div className="flex min-h-14 flex-1 items-center justify-center rounded-control border border-border bg-surface text-lg font-bold text-ink" aria-label={`${item.quantity} ${item.name}`}>
                {item.quantity}
              </div>
              <Button type="button" data-testid={`increase-qty-${item.id}`} variant="primary" size="icon" aria-label={`Increase ${item.name} quantity`} onClick={() => increaseQuantity(item)} disabled={!canAddItemToSelectedShout(item)}>
                <Plus className="h-5 w-5" aria-hidden="true" />
              </Button>
            </div>
          </article>
        ))
      )}
    </div>

    <div className="ordering-cart-footer shrink-0 space-y-3 border-t border-border bg-muted p-4 sm:p-5">
      {cart.length > 0 ? (
        <Button type="button" data-testid="clear-cart-btn" variant="outline" onClick={clearCart} className="w-full border-overdue/30 text-overdue hover:border-overdue hover:bg-overdue/10">
          <Trash2 className="h-4 w-4" aria-hidden="true" />
          Clear cart
        </Button>
      ) : null}
      {selectedShout ? (
        <div className="rounded-control border border-shout/25 bg-shout/10 p-3 text-sm text-ink shadow-[0_4px_14px_rgb(var(--shout)_/_0.08)]">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-shout/15 text-shout"><Gift className="h-4 w-4" aria-hidden="true" /></span>
            <p className="font-semibold">Only Alcoholic drinks are free with this shout.</p>
          </div>
          <div className="mt-2 flex justify-between gap-3"><span>Covered by shout</span><span className="font-bold">{formatMoney(shoutCartBreakdown.shoutTotal)}</span></div>
          <div className="mt-1 flex justify-between gap-3"><span>Paid by you</span><span className="font-bold">{formatMoney(shoutCartBreakdown.paidTotal)}</span></div>
        </div>
      ) : null}
      <div className="flex items-end justify-between gap-3">
        <span className="text-lg font-bold text-ink">Total</span>
        <span className="money text-3xl font-bold text-primary">{formatMoney(displayCartTotal)}</span>
      </div>
      <Button
        type="button"
        data-testid="submit-order-btn"
        onClick={() => handleSubmitOrder()}
        disabled={cart.length === 0}
        loading={isSubmitting}
        loadingLabel="Submitting..."
        size="lg"
        className="w-full"
      >
        Submit order
      </Button>
    </div>
  </div>
);

const MenuItemCard = ({ item, selectedCategory, getCartQuantity, increaseQuantity, decreaseQuantity, canAddItemToSelectedShout }) => {
  const quantity = getCartQuantity(item.id);
  const unavailable = item.current_stock === 0;
  const shoutBlocked = !canAddItemToSelectedShout(item);

  return (
    <article className={`flex min-h-48 flex-col rounded-panel border bg-surface p-3 shadow-panel motion-standard sm:p-4 ${unavailable ? "border-border opacity-60" : "border-border hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-floating"}`}>
      <button
        type="button"
        data-testid={`menu-item-${item.id}`}
        onClick={() => increaseQuantity(item)}
        disabled={unavailable || shoutBlocked}
        aria-label={`Add ${item.name} to cart`}
        className="flex min-h-24 flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2"
      >
        <span className="text-app-h3 font-semibold text-ink">{item.name}</span>
        {selectedCategory === ALL_ITEMS_KEY ? <span className="mt-2 truncate text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{item.category}</span> : null}
        <span className="mt-3 flex flex-wrap items-center gap-2">
          {item.discount_active ? <StatusBadge variant="warning">Discount</StatusBadge> : null}
          <span className="money text-2xl font-bold text-primary">{item.discount_active ? <span className="mr-2 text-sm font-medium text-muted-foreground line-through">{formatMoney(item.regular_price)}</span> : null}{formatMoney(item.price)}</span>
        </span>
        <span className="mt-2 text-sm text-muted-foreground">
          {unavailable ? (item.storage_stock > 0 ? "In storage. Not ready for sale" : "Out of stock") : `${item.current_stock} in stock`}
        </span>
      </button>

      <div className="mt-3">
        {unavailable ? null : quantity === 0 ? (
          <Button type="button" variant="primary" onClick={() => increaseQuantity(item)} disabled={shoutBlocked} className="w-full">+ Add</Button>
        ) : (
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="icon" aria-label={`Decrease ${item.name} quantity`} onClick={() => decreaseQuantity(item)}><Minus className="h-5 w-5" aria-hidden="true" /></Button>
            <div className="flex min-h-14 flex-1 items-center justify-center rounded-control border border-border bg-muted text-lg font-bold text-ink" aria-label={`${quantity} ${item.name} in cart`}>{quantity}</div>
            <Button type="button" variant="primary" size="icon" aria-label={`Increase ${item.name} quantity`} onClick={() => increaseQuantity(item)} disabled={shoutBlocked}><Plus className="h-5 w-5" aria-hidden="true" /></Button>
          </div>
        )}
      </div>
    </article>
  );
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
  const navigate = useNavigate();
  const dialogReturnFocusRef = useRef(null);
  const submitLockRef = useRef(false);

  const [menuItems, setMenuItems] = useState([]);
  const [quickPickItems, setQuickPickItems] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState(ALL_ITEMS_KEY);
  const [browseMode, setBrowseMode] = useState("category");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("name");
  const [loading, setLoading] = useState(true);
  const [menuError, setMenuError] = useState("");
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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pieDayStatus, setPieDayStatus] = useState(null);
  const [pieDayOrder, setPieDayOrder] = useState(null);

  const rememberDialogTrigger = () => {
    dialogReturnFocusRef.current = document.activeElement;
  };

  const restoreDialogFocus = (event) => {
    const target = dialogReturnFocusRef.current;
    if (target && typeof target.focus === "function" && document.contains(target)) {
      event.preventDefault();
      target.focus();
    }
  };

  const loadMenuItems = async () => {
    setLoading(true);
    setMenuError("");
    try {
      const response = await axios.get(`${API}/menu-items?active_only=true`);
      setMenuItems(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error("Failed to load menu items:", error);
      setMenuError("We could not load the menu. Check the connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  const loadActiveShouts = async () => {
    try {
      const response = await axios.get(`${API}/beer-shouts/active`);
      setActiveShouts(Array.isArray(response.data) ? response.data : []);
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

  const loadQuickPicks = async () => {
    try {
      const response = await axios.get(`${API}/menu-items/popular`);
      setQuickPickItems(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error("Failed to load quick picks", error);
    }
  };

  useEffect(() => {
    if (!currentEmployee) {
      navigate("/employee-select");
      return;
    }

    const loadData = async () => {
      await Promise.all([loadMenuItems(), loadQuickPicks(), loadActiveShouts(), loadPieDayStatus()]);
    };

    loadData();
  // The local load helpers intentionally share this employee-change refresh.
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
  // Install one focus/interval refresh listener for Pie Day state.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredItems = menuItems
    .filter((item) => {
      const matchesCategory = selectedCategory === ALL_ITEMS_KEY || (browseMode === "category" ? item.category === selectedCategory : item.price_group === selectedCategory);
      const matchesSearch = searchQuery === "" || item.name.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCategory && matchesSearch;
    })
    .sort((a, b) => {
      if (sortBy === "price-asc") return a.price - b.price;
      if (sortBy === "price-desc") return b.price - a.price;
      return a.name.localeCompare(b.name);
    });
  const cartItemCount = cart.reduce((total, item) => total + item.quantity, 0);

  const handleSubmitOrder = async (confirmedLargeOrder = false) => {
    if (submitLockRef.current || isSubmitting) return;
    if (cart.length === 0) {
      toast.error("Your cart is empty");
      return;
    }
    if (requiresLargeOrderConfirmation(cart, confirmedLargeOrder)) {
      rememberDialogTrigger();
      setShowLargeOrderConfirm(true);
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    try {
      const orderData = {
        employee_id: currentEmployee.id,
        items: cart.map((item) => ({
          menu_item_id: item.id,
          quantity: item.quantity,
        })),
      };

      const hasShoutedItems = selectedShout && cart.some((item) => item.category === ALCOHOLIC_DRINKS_CATEGORY);
      if (hasShoutedItems) {
        const checkoutId = shoutCheckoutId || crypto.randomUUID();
        setShoutCheckoutId(checkoutId);
        await axios.post(`${API}/beer-shouts/${selectedShout.id}/checkout`, { ...orderData, checkout_id: checkoutId });
      } else {
        await axios.post(`${API}/orders`, orderData);
      }
      clearCart();
      navigate("/order-confirmation", {
        state: {
          submittedEmployeeName: currentEmployee.display_name || `${currentEmployee.first_name || ""} ${currentEmployee.last_name || ""}`.trim(),
        },
      });
    } catch (error) {
      console.error("Failed to submit order:", error);
      toast.error(error.response?.data?.detail || "Failed to submit order");
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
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
    if (qty <= 1) removeFromCart(item.id);
    else updateQuantity(item.id, qty - 1);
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
      rememberDialogTrigger();
      setAlcoholChoiceOpen(true);
    }
  };

  const handleBrowseModeChange = (mode) => {
    setBrowseMode(mode);
    setSelectedCategory(ALL_ITEMS_KEY);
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
    } finally {
      setShoutBusy(false);
    }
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
    } finally {
      setShoutBusy(false);
    }
  };

  const shoutCartBreakdown = getBeerShoutCartBreakdown(cart, selectedShout);
  const displayCartTotal = getBeerShoutCartTotal(cartTotal, selectedShout, cart);
  const canAddItemToSelectedShout = (item) => canAddBeerShoutItem(cart, item, selectedShout);
  const pieDayVisible = pieDayOrderingIsOpen(pieDayStatus);
  const pieDayActionLabel = pieDayOrder ? "View/edit Pie Day" : "Order Pie Day";
  const pieDayBakeryName = pieDayStatus?.bakery_name || pieDayStatus?.bakery || pieDayStatus?.event?.bakery_name || "the Tuesday bakery";
  const displayedGroups = browseMode === "category" ? CATEGORIES : PRICE_GROUPS;
  const balanceStatus = getEmployeeBalanceStatus(currentEmployee.balance);

  const openCart = () => {
    rememberDialogTrigger();
    setIsCartOpen(true);
  };

  const menuSearch = (testId, id) => (
    <div className="min-w-0 flex-1">
      <label htmlFor={id} className="mb-2 block whitespace-nowrap text-sm font-bold text-ink">Search menu</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input id={id} data-testid={testId} type="search" value={searchQuery} onChange={(event) => handleSearchChange(event.target.value)} placeholder="Search menu items" aria-label="Search menu items" className="pr-14 pl-12" />
        {searchQuery ? <Button type="button" variant="ghost" size="icon" aria-label="Clear menu search" onClick={() => handleSearchChange("")} className="absolute right-1 top-1/2 h-12 w-12 min-h-12 -translate-y-1/2"><X className="h-5 w-5" aria-hidden="true" /></Button> : null}
      </div>
    </div>
  );

  const menuSort = (testId) => (
    <div data-testid={testId} className="min-w-0 lg:w-[min(100%,360px)]">
      <span className="mb-2 block whitespace-nowrap text-sm font-bold text-ink">Sort menu items</span>
      <SegmentedControl options={SORT_OPTIONS} value={sortBy} onValueChange={setSortBy} ariaLabel="Sort menu items" />
    </div>
  );

  return (
    <>
      <PageContainer as="main" className="ordering-screen-root" contentClassName="ordering-screen-container">
        <div className="ordering-screen-shell flex h-full min-h-0 flex-col bg-canvas" onTouchStart={updateActivity} onClick={updateActivity}>
          <div className="ordering-screen-header shrink-0 border-b border-border px-3 pt-3 sm:px-4">
            <AppHeader
              title="Order"
              showClock={false}
              className="!mb-3"
              actions={<Button type="button" data-testid="cancel-order-btn" variant="outline" onClick={resetSession}>Change employee</Button>}
            />
          </div>

          <div className="ordering-screen-body flex min-h-0 flex-1 overflow-hidden">
            {isBrowseOpen ? <button type="button" aria-label="Close browse menu" onClick={() => setIsBrowseOpen(false)} className="fixed inset-0 z-overlay bg-ink/40 xl:hidden" /> : null}

            <aside className={`h-full overflow-y-auto border-r border-border bg-surface p-3 xl:block xl:w-60 xl:shrink-0 ${isBrowseOpen ? "fixed inset-y-0 left-0 z-modal w-[min(86vw,340px)] shadow-floating xl:static xl:inset-auto xl:z-auto xl:w-60 xl:shadow-none" : "hidden"}`} role={isBrowseOpen ? "dialog" : undefined} aria-modal={isBrowseOpen ? "true" : undefined} aria-label="Browse menu categories">
              <div className="mb-3 flex items-center justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-[0.12em] text-primary">Browse</p><h2 className="mt-1 text-app-h2 font-bold text-ink">Items by</h2></div>
                <Button type="button" variant="ghost" size="icon" onClick={() => setIsBrowseOpen(false)} className="xl:hidden" aria-label="Close browse menu"><X className="h-5 w-5" aria-hidden="true" /></Button>
              </div>
              <SegmentedControl options={[{ value: "category", label: "Item type" }, { value: "price", label: "Price group" }]} value={browseMode} onValueChange={handleBrowseModeChange} ariaLabel="Browse menu by" className="mb-3" />
              <div className="space-y-2">
                <button type="button" data-testid="category-btn-all-items" onClick={() => { setSelectedCategory(ALL_ITEMS_KEY); setSearchQuery(""); setIsBrowseOpen(false); }} className={`flex min-h-14 w-full items-center gap-3 rounded-control border px-3 text-left text-base font-bold motion-standard active:scale-[0.985] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 ${selectedCategory === ALL_ITEMS_KEY ? "border-primary bg-primary/10 text-primary" : "border-transparent bg-muted text-ink hover:border-border hover:bg-accent"}`}><LayoutGrid className="h-5 w-5 shrink-0" aria-hidden="true" />All items</button>
                {displayedGroups.map((category) => (
                  <button key={category} type="button" data-testid={`category-btn-${category.toLowerCase().replace(/[^a-z0-9]/g, "-")}`} onClick={() => handleCategorySelect(category)} className={`flex min-h-14 w-full items-center rounded-control border px-3 text-left text-sm font-semibold leading-5 motion-standard active:scale-[0.985] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 ${selectedCategory === category ? "border-primary bg-primary/10 text-primary" : "border-transparent bg-muted text-ink hover:border-border hover:bg-accent"}`}>{category}</button>
                ))}
              </div>
            </aside>

            <section className="ordering-screen-menu flex min-w-0 flex-1 flex-col bg-canvas">
              <div className="ordering-screen-menu-content">
                <div className="ordering-screen-toolbar shrink-0 border-b border-border bg-surface px-3 py-3 shadow-panel sm:px-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" variant="outline" onClick={() => setIsBrowseOpen(true)} className="xl:hidden"><LayoutGrid className="h-4 w-4" aria-hidden="true" />Categories</Button>
                  <div className="ordering-screen-employee flex min-w-0 flex-1 flex-wrap items-center gap-3 rounded-control border border-border bg-surface px-3 py-2 shadow-control">
                    {currentEmployee.photo ? <img src={currentEmployee.photo} alt={`${currentEmployee.display_name} profile`} className="h-10 w-10 shrink-0 rounded-control object-cover" /> : <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-primary/10 text-sm font-bold text-primary" aria-hidden="true">{currentEmployee.first_name?.charAt(0)}{currentEmployee.last_name?.charAt(0)}</div>}
                    <div className="ordering-screen-employee-name flex-1"><span className="block truncate font-bold text-ink">{currentEmployee.display_name}</span><span className="block truncate text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">Your balance</span></div>
                    <StatusBadge variant={balanceStatus.variant} className="shrink-0">{balanceStatus.label}</StatusBadge>
                    {ownActiveShout ? <Button type="button" variant="shout" onClick={() => { rememberDialogTrigger(); setEndShoutConfirmOpen(true); }} className="shrink-0"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-status bg-white/15"><Beer className="h-4 w-4" aria-hidden="true" /></span>My shout {formatMoney(ownActiveShout.remaining_amount)}</Button> : <Button type="button" data-testid="start-beer-shout-btn" variant="shout" onClick={() => { rememberDialogTrigger(); setStartShoutOpen(true); }} className="shrink-0"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-status bg-white/15"><Beer className="h-4 w-4" aria-hidden="true" /></span>Start Beer Shout</Button>}
                    {pieDayVisible ? <Button type="button" data-testid="open-pie-day-btn" variant="pieDay" onClick={() => navigate("/pie-day")} aria-label={pieDayActionLabel} className="shrink-0"><span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-status bg-white/15"><Utensils className="h-4 w-4" aria-hidden="true" /></span>{pieDayActionLabel}</Button> : null}
                  </div>
                </div>

                {pieDayVisible ? <div data-testid="pie-day-active-banner" className="mt-3 flex items-start gap-3 rounded-control border border-pie-day/25 bg-pie-day/10 px-3 py-3 text-sm text-ink shadow-[0_4px_14px_rgb(var(--pie-day)_/_0.08)]"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-pie-day/15 text-pie-day"><Utensils className="h-4 w-4" aria-hidden="true" /></span><p><strong>Pie Day is open at {pieDayBakeryName}.</strong> {pieDayOrder ? "Use View/edit Pie Day to check or replace this card's order." : "Use Order Pie Day to choose bakery items."}</p></div> : null}

                <div className="ordering-screen-filter-row ordering-screen-filter-row--desktop mt-3 hidden items-end gap-3 lg:flex">
                  {menuSearch("menu-search-input-desktop", "menu-search-desktop")}
                  {menuSort("menu-sort-select-desktop")}
                </div>
                <div className="ordering-screen-filter-row ordering-screen-filter-row--mobile mt-3 grid gap-3 lg:hidden">
                  {menuSearch("menu-search-input", "menu-search")}
                  {menuSort("menu-sort-select")}
                </div>
                <div className="mt-2 flex items-center justify-between gap-3 px-1 text-xs font-semibold text-muted-foreground">
                  <span className="truncate">{selectedCategory === ALL_ITEMS_KEY ? "All menu items" : selectedCategory}</span>
                  <span className="shrink-0" aria-live="polite">{filteredItems.length} shown</span>
                </div>
                </div>

                <div className="ordering-screen-menu-scroll min-h-0 flex-1 overflow-y-auto p-3 sm:p-4 lg:p-5">
                {selectedShout ? <div data-testid="selected-beer-shout-banner" className="mb-4 flex items-center justify-between gap-3 rounded-control border border-shout/25 bg-shout/10 px-4 py-3 text-sm text-ink shadow-[0_4px_14px_rgb(var(--shout)_/_0.08)]"><span className="flex min-w-0 items-center gap-2 font-semibold"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-shout/15 text-shout"><Gift className="h-4 w-4" aria-hidden="true" /></span><span>Using {selectedShout.shouter_name}&apos;s shout. Only Alcoholic drinks are free.</span></span><Button type="button" variant="link" onClick={() => { setSelectedShout(null); setShoutCheckoutId(null); }}>Buy normally</Button></div> : null}

                {quickPickItems.length > 0 && selectedCategory === ALL_ITEMS_KEY && !searchQuery && !loading && !menuError ? (
                  <section className="mb-5" aria-labelledby="quick-picks-title">
                    <div className="mb-3 flex items-center justify-between gap-3"><div className="flex items-center gap-2"><span className="flex h-9 w-9 items-center justify-center rounded-control bg-primary/10 text-primary"><Sparkles className="h-5 w-5" aria-hidden="true" /></span><h2 id="quick-picks-title" className="text-app-h2 font-bold text-ink">Quick picks</h2></div><span className="text-sm font-semibold text-muted-foreground">Tap to add</span></div>
                    <div className="flex gap-3 overflow-x-auto pb-1">
                      {quickPickItems.map((item) => <Button key={item.id} type="button" variant="outline" onClick={() => increaseQuantity(item)} disabled={item.current_stock === 0 || !canAddItemToSelectedShout(item)} className="h-auto min-h-24 w-40 shrink-0 flex-col items-start justify-start p-3 text-left"><span className="line-clamp-2 font-semibold text-ink">{item.name}</span><span className={`mt-2 text-lg font-bold ${item.current_stock === 0 ? "text-muted-foreground" : "text-primary"}`}>{item.current_stock === 0 ? (item.storage_stock > 0 ? "Not ready for sale" : "Out of stock") : <>{item.discount_active ? <span className="mr-2 text-sm font-medium text-muted-foreground line-through">{formatMoney(item.regular_price)}</span> : null}{formatMoney(item.price)}</>}</span></Button>)}
                    </div>
                  </section>
                ) : null}

                {loading ? <StatePanel variant="loading" title="Loading menu" description="Preparing the current menu and stock levels." className="min-h-64 shadow-none" /> : menuError ? <StatePanel variant="error" title="Menu unavailable" description={menuError} action={<Button type="button" onClick={loadMenuItems}><RefreshCw className="h-4 w-4" aria-hidden="true" />Retry menu</Button>} className="min-h-64 shadow-none" /> : filteredItems.length === 0 ? <StatePanel variant="empty" title={searchQuery ? "No menu items match" : "No menu items available"} description={searchQuery ? "Try another search or clear the current filter." : "The menu is currently empty."} action={searchQuery ? <Button type="button" variant="outline" onClick={() => handleSearchChange("")}>Clear search</Button> : null} className="min-h-64 shadow-none" /> : <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">{filteredItems.map((item) => <MenuItemCard key={item.id} item={item} selectedCategory={selectedCategory} getCartQuantity={getCartQuantity} increaseQuantity={increaseQuantity} decreaseQuantity={decreaseQuantity} canAddItemToSelectedShout={canAddItemToSelectedShout} />)}</div>}
                </div>
              </div>

              <div className="ordering-screen-mobile-cart shrink-0 border-t border-border bg-surface p-3 shadow-panel lg:hidden">
                <Button type="button" data-testid="open-cart-btn" onClick={openCart} className="h-auto min-h-16 w-full justify-between px-4 text-left" aria-label={`Open cart with ${cartItemCount} item${cartItemCount === 1 ? "" : "s"}`}>
                  <span className="flex min-w-0 items-center gap-3"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-primary/20"><ShoppingCart className="h-5 w-5" aria-hidden="true" /></span><span className="min-w-0"><span className="block font-bold">{cartItemCount ? "View cart" : "Your cart"}</span><span className="block text-sm text-primary-foreground/75">{cartItemCount ? `${cartItemCount} item${cartItemCount === 1 ? "" : "s"} ready to order` : "Add menu items to begin"}</span></span></span><span className="flex shrink-0 items-center gap-2"><span className="text-right"><span className="block text-xs font-medium text-primary-foreground/75">Total</span><span className="money block text-xl font-bold">{formatMoney(displayCartTotal)}</span></span><ChevronRight className="h-5 w-5" aria-hidden="true" /></span>
                </Button>
              </div>
            </section>

            <aside className="ordering-screen-cart hidden h-full w-[22rem] shrink-0 border-l border-border bg-surface lg:flex">
              <CartPanel cart={cart} cartItemCount={cartItemCount} displayCartTotal={displayCartTotal} selectedShout={selectedShout} shoutCartBreakdown={shoutCartBreakdown} increaseQuantity={increaseQuantity} removeFromCart={removeFromCart} updateQuantity={updateQuantity} clearCart={clearCart} canAddItemToSelectedShout={canAddItemToSelectedShout} isSubmitting={isSubmitting} handleSubmitOrder={handleSubmitOrder} />
            </aside>
          </div>
        </div>
      </PageContainer>

      <Dialog open={isCartOpen} onOpenChange={setIsCartOpen}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] max-w-md flex-col overflow-hidden p-0" onCloseAutoFocus={restoreDialogFocus}>
          <DialogHeader className="sr-only"><DialogTitle>Your order</DialogTitle><DialogDescription>Review your cart and submit your order.</DialogDescription></DialogHeader>
          <CartPanel cart={cart} cartItemCount={cartItemCount} displayCartTotal={displayCartTotal} selectedShout={selectedShout} shoutCartBreakdown={shoutCartBreakdown} increaseQuantity={increaseQuantity} removeFromCart={removeFromCart} updateQuantity={updateQuantity} clearCart={clearCart} canAddItemToSelectedShout={canAddItemToSelectedShout} isSubmitting={isSubmitting} handleSubmitOrder={handleSubmitOrder} />
        </DialogContent>
      </Dialog>

      <POSDialog open={alcoholChoiceOpen} onOpenChange={(open) => { setAlcoholChoiceOpen(open); if (!open) setSelectedCategory(ALL_ITEMS_KEY); }} title="Alcoholic drinks" description="Choose whether to use an active Beer Shout or buy drinks normally." returnFocusRef={dialogReturnFocusRef}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Button type="button" data-testid="use-beer-shout-choice" variant="shout" onClick={() => { setAlcoholChoiceOpen(false); setShoutChooserOpen(true); }} className="h-auto min-h-28 flex-col items-start justify-start p-4 text-left"><span className="mb-2 flex h-9 w-9 items-center justify-center rounded-control bg-white/15"><Gift className="h-5 w-5" aria-hidden="true" /></span><span className="font-bold">Use a shout</span><span className="mt-1 text-sm font-medium opacity-80">Choose an active shout for a free drink.</span></Button>
          <Button type="button" data-testid="buy-normally-choice" variant="outline" onClick={() => setAlcoholChoiceOpen(false)} className="h-auto min-h-28 flex-col items-start justify-start p-4 text-left"><ShoppingCart className="mb-2 h-6 w-6" aria-hidden="true" /><span className="font-bold">Buy normally</span><span className="mt-1 text-sm font-medium text-muted-foreground">Add the drinks to your own balance.</span></Button>
        </div>
      </POSDialog>

      <POSDialog open={shoutChooserOpen} onOpenChange={setShoutChooserOpen} title="Choose a Beer Shout" description="Select the shared tab you want to use for Alcoholic drinks." returnFocusRef={dialogReturnFocusRef}>
        {activeShouts.length === 0 ? <p className="text-muted-foreground">There are no active Beer Shouts right now. You can still buy normally.</p> : <div className="space-y-3">{activeShouts.map((shout) => <button key={shout.id} type="button" onClick={() => { setSelectedShout(shout); setShoutCheckoutId(null); setShoutChooserOpen(false); }} className="flex min-h-16 w-full items-center justify-between gap-3 rounded-control border border-shout/25 bg-shout/5 p-4 text-left shadow-[0_3px_10px_rgb(var(--shout)_/_0.06)] motion-standard hover:border-shout hover:bg-shout/10 hover:shadow-[0_5px_14px_rgb(var(--shout)_/_0.12)] active:scale-[0.985] active:shadow-none focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-shout/40 focus-visible:ring-offset-2"><span><span className="block font-bold text-ink">{shout.shouter_name}</span><span className="mt-1 block text-sm text-muted-foreground">{formatMoney(shout.remaining_amount)} left. Ends {formatBeerShoutExpiry(shout.expires_at)}</span></span><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-shout/10 text-shout"><ChevronRight className="h-5 w-5" aria-hidden="true" /></span></button>)}</div>}
        <Button type="button" variant="outline" onClick={() => { setShoutChooserOpen(false); setAlcoholChoiceOpen(false); }} className="mt-4 w-full">Buy normally</Button>
      </POSDialog>

      <POSDialog open={startShoutOpen} onOpenChange={setStartShoutOpen} title="Start Beer Shout" description="Share a tab for Alcoholic drinks. You are charged only for drinks actually used." returnFocusRef={dialogReturnFocusRef}>
        <label className="block font-semibold text-ink">Maximum amount<TouchNumberInput data-testid="beer-shout-amount" min={0.01} step={0.5} allowDecimal value={shoutAmount} onChange={setShoutAmount} ariaLabel="Beer Shout maximum amount" className="mt-2" /></label>
        <div className="mt-5"><span className="mb-2 block font-semibold text-ink">How long should it run?</span><SegmentedControl options={[{ value: "1", label: "1 hour" }, { value: "2", label: "2 hours" }, { value: "end-of-day", label: "End today" }]} value={shoutDuration} onValueChange={setShoutDuration} ariaLabel="Beer Shout duration" /></div>
        <Button type="button" variant="shout" disabled={!Number(shoutAmount) || Number(shoutAmount) <= 0} onClick={() => { setStartShoutOpen(false); dialogReturnFocusRef.current = document.querySelector('[data-testid="start-beer-shout-btn"]'); setStartShoutConfirmOpen(true); }} className="mt-5 w-full">Review Beer Shout</Button>
      </POSDialog>

      <POSDialog open={startShoutConfirmOpen} onOpenChange={setStartShoutConfirmOpen} title="Start this Beer Shout?" description={`You are opening a shared tab for up to ${formatMoney(shoutAmount)}. It ends ${formatBeerShoutExpiry(getBeerShoutExpiry(shoutDuration))}.`} returnFocusRef={dialogReturnFocusRef}>
        <Button type="button" variant="shout" disabled={shoutBusy} loading={shoutBusy} loadingLabel="Starting..." onClick={submitStartShout} className="w-full">Yes, start Beer Shout</Button>
      </POSDialog>

      <POSDialog open={endShoutConfirmOpen} onOpenChange={setEndShoutConfirmOpen} title="End your Beer Shout?" description="No more drinks can be added. You will only be charged for drinks already used." returnFocusRef={dialogReturnFocusRef}>
        <Button type="button" variant="destructive" disabled={shoutBusy} loading={shoutBusy} loadingLabel="Ending..." onClick={endOwnShout} className="w-full">Yes, end my shout</Button>
      </POSDialog>

      <POSDialog open={showLargeOrderConfirm} onOpenChange={setShowLargeOrderConfirm} title="Check your order" description={`You selected more than one of the following item${getUnusuallyLargeCartItems(cart).length === 1 ? "" : "s"}. Is this correct?`} returnFocusRef={dialogReturnFocusRef}>
        <ul className="space-y-2 rounded-control border border-warning/25 bg-warning/10 p-4 text-ink">{getUnusuallyLargeCartItems(cart).map((item) => <li key={item.id} className="flex justify-between gap-3"><span className="font-semibold">{item.name}</span><span className="font-bold">x {item.quantity}</span></li>)}</ul>
        <div className="mt-5 grid gap-3 sm:grid-cols-2"><Button type="button" variant="outline" onClick={() => setShowLargeOrderConfirm(false)}>Go back</Button><Button type="button" variant="primary" loading={isSubmitting} loadingLabel="Submitting..." onClick={() => { setShowLargeOrderConfirm(false); handleSubmitOrder(true); }}>Yes, submit order</Button></div>
      </POSDialog>
    </>
  );
};

export default OrderingScreen;
