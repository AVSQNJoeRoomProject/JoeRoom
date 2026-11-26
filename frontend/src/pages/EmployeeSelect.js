import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  Beer,
  Bug,
  Clock3,
  Info,
  Lightbulb,
  MessageSquareText,
  Newspaper,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShoppingBag,
  Tag,
  UserPlus,
  Utensils,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { useSession } from "../contexts/SessionContext";
import AppHeader from "../components/layout/AppHeader";
import PageContainer from "../components/layout/PageContainer";
import SurfaceUpdateNotesDialog from "../components/SurfaceUpdateNotesDialog";
import { Button } from "../components/ui/button";
import EmployeeCard from "../components/ui/EmployeeCard";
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
import { Input } from "../components/ui/input";
import StatePanel from "../components/ui/StatePanel";
import StatusBadge from "../components/ui/StatusBadge";
import { getBeerShoutBannerText, formatBeerShoutExpiry } from "../features/beerShout/beerShoutUi";
import { pieDayIsActive, pieDaySetupIsAvailable } from "../features/pieDay/pieDayUi";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "http://127.0.0.1:8000";
const API = `${BACKEND_URL}/api`;
const RECENT_EMPLOYEE_IDS_KEY = "joeroom-recent-employee-ids";
const MAX_RECENT_EMPLOYEES = 6;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
const FEEDBACK_CATEGORIES = [
  { value: "suggestion", label: "Suggestion", description: "A new idea", Icon: Lightbulb },
  { value: "improvement", label: "Improve something", description: "Make JoeRoom better", Icon: MessageSquareText },
  { value: "bug", label: "Problem or bug", description: "Something is not working", Icon: Bug },
];

const loadRecentEmployeeIds = () => {
  try {
    const stored = JSON.parse(window.localStorage.getItem(RECENT_EMPLOYEE_IDS_KEY) || "[]");
    return Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
};

const EmployeeSelect = () => {
  const navigate = useNavigate();
  const { selectEmployee } = useSession();
  const dialogReturnFocusRef = useRef(null);

  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [employeeError, setEmployeeError] = useState("");
  const [activeShouts, setActiveShouts] = useState([]);
  const [activeDiscountCount, setActiveDiscountCount] = useState(0);
  const [pieDayStatus, setPieDayStatus] = useState(null);
  const [pieDayOrders, setPieDayOrders] = useState([]);
  const [pieDayOrdersLoading, setPieDayOrdersLoading] = useState(false);
  const [pieDayOrdersError, setPieDayOrdersError] = useState("");
  const [pieDayMode, setPieDayMode] = useState(false);
  const [showPieDayDialog, setShowPieDayDialog] = useState(false);
  const [showExistingPieDayOrders, setShowExistingPieDayOrders] = useState(false);
  const [showBeerShoutDetails, setShowBeerShoutDetails] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [recentEmployeeIds, setRecentEmployeeIds] = useState(loadRecentEmployeeIds);
  const [blacklistedEmployee, setBlacklistedEmployee] = useState(null);
  const [warningData, setWarningData] = useState(null);
  const [pendingEmployee, setPendingEmployee] = useState(null);
  const [pendingDestination, setPendingDestination] = useState("/ordering");
  const [showNewEmployeeModal, setShowNewEmployeeModal] = useState(false);
  const [registeringEmployee, setRegisteringEmployee] = useState(false);
  const [newEmployee, setNewEmployee] = useState({
    first_name: "",
    last_name: "",
    service_number: "",
    temporary: true,
  });
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [showUpdateNotes, setShowUpdateNotes] = useState(false);
  const [sendingFeedback, setSendingFeedback] = useState(false);
  const [feedback, setFeedback] = useState({
    category: "suggestion",
    message: "",
    contact_details: "",
  });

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

  const loadEmployees = async () => {
    setLoading(true);
    setEmployeeError("");
    try {
      const response = await axios.get(`${API}/employees?active_only=true`);
      setEmployees(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error("Failed to load employees", error);
      setEmployeeError("We could not load the employee directory. Check the connection and try again.");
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

  const loadActiveDiscounts = async () => {
    try {
      const response = await axios.get(`${API}/menu-items?active_only=true`);
      const discountedItems = Array.isArray(response.data)
        ? response.data.filter((item) => item?.discount_active)
        : [];
      setActiveDiscountCount(discountedItems.length);
    } catch (error) {
      console.error("Failed to load active menu discounts", error);
      setActiveDiscountCount(0);
    }
  };

  const loadPieDayOrders = useCallback(async (eventId, { showLoading = true } = {}) => {
    if (!eventId) {
      setPieDayOrders([]);
      setPieDayOrdersError("");
      return [];
    }

    if (showLoading) setPieDayOrdersLoading(true);
    try {
      const ordersResponse = await axios.get(`${API}/pie-day/${eventId}/orders`);
      const orders = Array.isArray(ordersResponse.data)
        ? ordersResponse.data
        : ordersResponse.data?.orders || ordersResponse.data?.items || [];
      const currentOrders = orders.filter(
        (order) => String(order?.status || "").toLowerCase() !== "cancelled",
      );
      setPieDayOrders(currentOrders);
      setPieDayOrdersError("");
      return currentOrders;
    } catch (error) {
      setPieDayOrders([]);
      setPieDayOrdersError("We could not load the current Pie Day orders. Try again.");
      return [];
    } finally {
      if (showLoading) setPieDayOrdersLoading(false);
    }
  }, []);

  const loadPieDayStatus = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/pie-day/status`);
      const status = response.data;
      setPieDayStatus(status);
      const eventId = status?.event?.id || status?.id || status?.event_id;
      if (!eventId) {
        setPieDayOrders([]);
        setPieDayOrdersError("");
        return;
      }
      await loadPieDayOrders(eventId, { showLoading: false });
    } catch (error) {
      // Pie Day is optional. A missing or unavailable endpoint must not block
      // normal employee card selection.
      setPieDayStatus(null);
      setPieDayOrders([]);
      setPieDayOrdersError("");
    }
  }, [loadPieDayOrders]);

  useEffect(() => {
    loadEmployees();
    loadActiveShouts();
    loadActiveDiscounts();
    loadPieDayStatus();
  // These helpers are stable for the mount-only refresh sequence.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const refresh = () => loadPieDayStatus();
    window.addEventListener("focus", refresh);
    const timer = window.setInterval(refresh, 30000);
    return () => {
      window.removeEventListener("focus", refresh);
      window.clearInterval(timer);
    };
  // Install one focus/interval refresh listener for the optional Tuesday flow.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openPieDayOptions = () => {
    rememberDialogTrigger();
    setShowPieDayDialog(true);
  };

  const openExistingPieDayOrders = async () => {
    rememberDialogTrigger();
    setShowPieDayDialog(false);
    setShowExistingPieDayOrders(true);
    const eventId = pieDayStatus?.event?.id || pieDayStatus?.id || pieDayStatus?.event_id;
    await loadPieDayOrders(eventId);
  };

  const handleEmployeeSelect = async (employee, destinationOverride = null) => {
    rememberDialogTrigger();

    if (employee.blacklisted) {
      setBlacklistedEmployee(employee);
      return;
    }

    try {
      const response = await axios.get(`${API}/employees/${employee.id}/warning-status`);

      if (response.data.blacklisted) {
        setBlacklistedEmployee({ ...employee, blacklisted: true });
        loadEmployees();
        return;
      }

      if (response.data.show_warning) {
        setWarningData(response.data);
        setPendingEmployee(employee);
        setPendingDestination(destinationOverride || (pieDayMode ? "/pie-day" : "/ordering"));
        return;
      }
    } catch (error) {
      console.error("Failed to check warning status", error);
    }

    startOrdering(employee, destinationOverride || (pieDayMode ? "/pie-day" : "/ordering"));
  };

  const selectExistingPieDayEmployee = (employee) => {
    setShowExistingPieDayOrders(false);
    handleEmployeeSelect(employee, "/pie-day");
  };

  const startOrdering = (employee, destination = "/ordering") => {
    setRecentEmployeeIds((previousIds) => {
      const nextIds = [employee.id, ...previousIds.filter((id) => id !== employee.id)].slice(0, MAX_RECENT_EMPLOYEES);
      window.localStorage.setItem(RECENT_EMPLOYEE_IDS_KEY, JSON.stringify(nextIds));
      return nextIds;
    });
    setPieDayMode(false);
    selectEmployee(employee);
    navigate(destination);
  };

  const proceedWithWarning = () => {
    if (!pendingEmployee) return;
    const employee = pendingEmployee;
    const destination = pendingDestination;
    setWarningData(null);
    setPendingEmployee(null);
    startOrdering(employee, destination);
  };

  const closeNewEmployeeModal = () => {
    if (registeringEmployee) return;
    setShowNewEmployeeModal(false);
    setNewEmployee({ first_name: "", last_name: "", service_number: "", temporary: true });
  };

  const registerNewEmployee = async (event) => {
    event.preventDefault();
    setRegisteringEmployee(true);
    try {
      const response = await axios.post(`${API}/employees/self-register`, newEmployee);
      const { employee, notification } = response.data;
      setEmployees((current) => [...current, employee]);
      setShowNewEmployeeModal(false);
      setNewEmployee({ first_name: "", last_name: "", service_number: "", temporary: true });
      if (notification?.sent) {
        toast.success("Your card is ready. The committee has been emailed.");
      } else {
        toast.success("Your card is ready. Please let the committee know you added it.");
      }
      startOrdering(employee, pieDayMode ? "/pie-day" : "/ordering");
    } catch (error) {
      toast.error(error.response?.data?.detail || "We could not create your card. Please ask the committee for help.");
    } finally {
      setRegisteringEmployee(false);
    }
  };

  const closeFeedbackModal = () => {
    if (sendingFeedback) return;
    setShowFeedbackModal(false);
    setFeedback({ category: "suggestion", message: "", contact_details: "" });
  };

  const submitFeedback = async (event) => {
    event.preventDefault();
    setSendingFeedback(true);
    try {
      const response = await axios.post(`${API}/feedback`, feedback);
      toast.success(response.data.message);
      setShowFeedbackModal(false);
      setFeedback({ category: "suggestion", message: "", contact_details: "" });
    } catch (error) {
      toast.error(error.response?.data?.detail || "Your feedback could not be emailed. Please try again or tell a committee member.");
    } finally {
      setSendingFeedback(false);
    }
  };

  const sortedEmployees = useMemo(
    () => [...employees].sort((a, b) => String(a.display_name || "").localeCompare(String(b.display_name || ""), undefined, { sensitivity: "base" })),
    [employees],
  );

  const filteredEmployees = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return sortedEmployees;

    // Search intentionally matches the visible employee name only. The copy
    // below must not suggest rank, service number, or any other field.
    return sortedEmployees.filter((employee) => String(employee.display_name || "").toLowerCase().includes(query));
  }, [sortedEmployees, searchQuery]);

  const recentEmployees = useMemo(
    () => recentEmployeeIds
      .map((id) => employees.find((employee) => employee.id === id))
      .filter(Boolean),
    [employees, recentEmployeeIds],
  );
  const isSearching = Boolean(searchQuery.trim());
  const employeeGroups = useMemo(() => {
    const groups = new Map();

    filteredEmployees.forEach((employee) => {
      const firstCharacter = String(employee.display_name || "").trim().charAt(0).toUpperCase();
      const initial = /^[A-Z]$/.test(firstCharacter) ? firstCharacter : "#";

      if (!groups.has(initial)) groups.set(initial, []);
      groups.get(initial).push(employee);
    });

    return [...groups.entries()].map(([initial, groupEmployees]) => ({ initial, employees: groupEmployees }));
  }, [filteredEmployees]);

  const pieDayLifecycle = String(pieDayStatus?.status || pieDayStatus?.event_status || pieDayStatus?.event?.status || "").toLowerCase();
  const pieDaySetupVisible = pieDaySetupIsAvailable(pieDayStatus);
  const pieDayEventVisible = pieDayIsActive(pieDayStatus) || pieDayLifecycle === "final_review";
  const pieDayReadOnly = pieDayLifecycle === "final_review";
  const pieDayTopLabel = pieDayEventVisible ? "Pie Day" : "Set up Pie Day";
  const pieDayManageDescription = pieDayEventVisible
    ? "Choose the bakery, maintain its menu, and review or finalize the shared Pie Day sheet."
    : "Choose a bakery and open Pie Day for everyone, then maintain the menu and review the shared sheet.";
  const pieDayOrderEmployees = useMemo(() => {
    const seen = new Set();
    return pieDayOrders.reduce((result, order) => {
      if (String(order?.status || "").toLowerCase() === "cancelled") return result;
      const employeeId = order?.employee_id || order?.employee?.id;
      const key = employeeId == null ? "" : String(employeeId);
      if (!key || seen.has(key)) return result;
      seen.add(key);
      const knownEmployee = employees.find((employee) => String(employee.id) === key);
      const displayName = knownEmployee?.display_name || order?.employee_name || "Employee";
      const [firstName = "", ...lastNameParts] = displayName.split(/\s+/);
      result.push({
        employee: knownEmployee || {
          id: employeeId,
          first_name: firstName,
          last_name: lastNameParts.join(" "),
          display_name: displayName,
          balance: 0,
          blacklisted: false,
        },
        order,
      });
      return result;
    }, []);
  }, [employees, pieDayOrders]);

  const jumpToInitial = (initial) => {
    document.getElementById(`employee-initial-${initial}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const LoadingCard = () => (
    <div className="flex min-h-40 flex-col rounded-panel border border-border bg-surface p-5 shadow-panel" aria-hidden="true">
      <div className="flex items-center gap-4">
        <div className="h-14 w-14 animate-pulse rounded-control bg-muted" />
        <div className="flex-1 space-y-3">
          <div className="h-5 w-36 animate-pulse rounded bg-muted" />
          <div className="h-4 w-24 animate-pulse rounded bg-muted" />
        </div>
      </div>
      <div className="mt-5 border-t border-border pt-4">
        <div className="h-5 w-32 animate-pulse rounded bg-muted" />
      </div>
    </div>
  );

  return (
    <>
      <PageContainer as="main" contentClassName="!max-w-[1280px]">
        <AppHeader
          title="EMPLOYEE SELECTION"
          className="!mb-3"
          actions={(
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                data-testid="merch-top-btn"
                variant="outline"
                onClick={() => navigate("/merch")}
                className="border-pie-day/40 bg-pie-day/10 text-pie-day hover:bg-pie-day/20"
              >
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />
                Merch
              </Button>
              {pieDaySetupVisible || pieDayEventVisible ? (
                <Button
                  type="button"
                  data-testid="pie-day-top-btn"
                  variant="outline"
                  onClick={openPieDayOptions}
                  className="border-pie-day/40 bg-pie-day/10 text-pie-day hover:bg-pie-day/20"
                >
                  <Utensils className="h-4 w-4" aria-hidden="true" />
                  {pieDayTopLabel}
                </Button>
              ) : null}
              <Button
                type="button"
                data-testid="committee-login-btn"
                variant="outline"
                onClick={() => navigate("/committee-login")}
              >
                <Settings className="h-4 w-4" aria-hidden="true" />
                Committee
              </Button>
            </div>
          )}
        />

        <div className="mb-4 flex flex-col gap-3 border-b border-border pb-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-primary">Staff ordering</p>
            <h2 className="mt-1 text-app-h1 font-bold text-ink">Welcome back</h2>
            <p className="mt-1 text-base text-muted-foreground">Choose your card to start an order.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              data-testid="open-update-notes-btn"
              variant="outline"
              size="sm"
              onClick={() => {
                rememberDialogTrigger();
                setShowUpdateNotes(true);
              }}
            >
              <Newspaper className="h-4 w-4" aria-hidden="true" />
              What&apos;s changed
            </Button>
            <Button
              type="button"
              data-testid="open-feedback-btn"
              variant="outline"
              size="sm"
              onClick={() => {
                rememberDialogTrigger();
                setShowFeedbackModal(true);
              }}
            >
              <MessageSquareText className="h-4 w-4" aria-hidden="true" />
              Share feedback
            </Button>
            <Button
              type="button"
              data-testid="new-employee-card-btn"
              variant="primary"
              onClick={() => {
                rememberDialogTrigger();
                setShowNewEmployeeModal(true);
              }}
            >
              <UserPlus className="h-5 w-5" aria-hidden="true" />
              New here? Add your card
            </Button>
          </div>
        </div>

        {(activeDiscountCount > 0 || pieDayEventVisible || activeShouts.length > 0) ? (
          <div className="mb-4 grid gap-3 lg:grid-cols-[1.2fr_1fr_1fr]">
            {activeDiscountCount > 0 ? (
              <div
                data-testid="active-discounts-banner"
                role="status"
                aria-live="polite"
                className="flex min-h-16 items-center gap-3 rounded-panel border border-primary/25 bg-primary/10 px-4 py-3 shadow-panel"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-primary text-primary-foreground">
                  <Tag className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <StatusBadge variant="primary">Discounts active</StatusBadge>
                  <p className="mt-1 text-sm font-semibold text-ink">
                    {activeDiscountCount} menu item{activeDiscountCount === 1 ? "" : "s"} {activeDiscountCount === 1 ? "has" : "have"} reduced prices.
                  </p>
                </div>
              </div>
            ) : null}

            {pieDayEventVisible ? (
              <button
                type="button"
                data-testid="pie-day-banner"
                onClick={openPieDayOptions}
                aria-live="polite"
                className={`flex min-h-16 items-center gap-3 rounded-panel border px-4 py-3 text-left shadow-panel motion-standard focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-pie-day/40 focus-visible:ring-offset-2 ${pieDayMode ? "border-pie-day bg-pie-day/20" : "border-pie-day/30 bg-pie-day/10 hover:border-pie-day/60 hover:bg-pie-day/20"}`}
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-pie-day text-pie-day-foreground">
                  <Utensils className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-ink">
                    {pieDayLifecycle === "finalized" ? "Pie Day is finalized" : pieDayLifecycle === "final_review" ? "Pie Day sheet is under review" : "Pie Day orders are open"}
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                    {pieDayLifecycle === "finalized" ? "Existing orders are read-only. Choose a card below to view one." : pieDayLifecycle === "final_review" ? "Ordering is paused while the committee checks the totals." : pieDayMode ? "Pie Day mode selected. Choose a card below." : "Tap here to view or edit an existing bakery order."}
                  </span>
                </span>
                <ArrowRight className="h-5 w-5 shrink-0 text-pie-day" aria-hidden="true" />
              </button>
            ) : null}

            {activeShouts.length > 0 ? (
              <button
                type="button"
                data-testid="active-beer-shouts-banner"
                onClick={() => {
                  rememberDialogTrigger();
                  setShowBeerShoutDetails(true);
                }}
                className="flex min-h-16 items-center gap-3 rounded-panel border border-shout/30 bg-shout/10 px-4 py-3 text-left shadow-panel motion-standard hover:border-shout/60 hover:bg-shout/20 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-shout/40 focus-visible:ring-offset-2"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-shout text-shout-foreground">
                  <Beer className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <StatusBadge variant="shout">Beer Shout</StatusBadge>
                  <span className="mt-1 block truncate text-sm font-semibold text-ink">{getBeerShoutBannerText(activeShouts)}</span>
                </span>
                <ArrowRight className="h-5 w-5 shrink-0 text-shout" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}

        <section className="mb-4 flex items-start gap-3 rounded-control border border-border bg-muted px-4 py-3 text-sm text-muted-foreground" aria-labelledby="beer-shout-help-title">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div>
            <p id="beer-shout-help-title" className="font-semibold text-ink">Beer Shouts share Alcoholic drinks.</p>
            <p className="mt-1">Start one from your order. To use one, choose Alcoholic drinks after selecting your card.</p>
          </div>
        </section>

        <section className="sticky top-0 z-sticky mb-4 rounded-panel border border-border bg-canvas/95 p-3 shadow-panel backdrop-blur-sm sm:p-4" aria-labelledby="employee-search-title">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex items-center justify-between gap-3">
                <label id="employee-search-title" htmlFor="employee-search" className="text-sm font-bold text-ink">Find your card</label>
                <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Name search only</span>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  id="employee-search"
                  data-testid="employee-search-input"
                  type="search"
                  placeholder="Search by employee name"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  aria-labelledby="employee-search-title"
                  className="pr-16 pl-12"
                />
                {searchQuery ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Clear employee search"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-1 top-1/2 h-12 w-12 min-h-12 -translate-y-1/2"
                  >
                    <X className="h-5 w-5" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            </div>
            <p className="shrink-0 text-sm font-semibold text-muted-foreground" aria-live="polite">
              {isSearching ? `${filteredEmployees.length} matching ${filteredEmployees.length === 1 ? "card" : "cards"}` : `${sortedEmployees.length} active ${sortedEmployees.length === 1 ? "card" : "cards"}`}
            </p>
          </div>

          {!isSearching && sortedEmployees.length > 1 ? (
            <div className="mt-3 border-t border-border pt-3" aria-label="Jump to employee surname initial">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="text-sm font-bold text-ink">A-Z directory</span>
                <span className="text-xs text-muted-foreground">Jump to a surname initial</span>
              </div>
              <div className="grid grid-cols-7 gap-2 sm:grid-cols-[repeat(13,minmax(0,1fr))]">
                {ALPHABET.map((initial) => {
                  const available = employeeGroups.some((group) => group.initial === initial);
                  return (
                    <button
                      key={initial}
                      type="button"
                      disabled={!available}
                      onClick={() => jumpToInitial(initial)}
                      aria-label={`Jump to ${initial} employees`}
                      className="flex min-h-14 items-center justify-center rounded-control border border-input bg-surface px-2 text-base font-bold text-ink shadow-control motion-standard hover:border-primary hover:bg-accent hover:text-primary active:scale-[0.985] disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground/50 disabled:shadow-none focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2"
                    >
                      {initial}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </section>

        {loading ? (
          <div className="grid grid-cols-1 gap-3 pb-6 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3" aria-busy="true" aria-label="Loading employee cards">
            {Array.from({ length: 6 }).map((_, index) => <LoadingCard key={index} />)}
          </div>
        ) : employeeError ? (
          <StatePanel
            variant="error"
            title="Employee directory unavailable"
            description={employeeError}
            action={(
              <Button type="button" onClick={loadEmployees}>
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Retry directory
              </Button>
            )}
          />
        ) : filteredEmployees.length === 0 ? (
          <StatePanel
            variant="empty"
            title={isSearching ? "No employee names match" : "No active employee cards"}
            description={isSearching ? "Try another part of the employee name or clear the search." : "Ask the committee to add an active card before ordering."}
            action={isSearching ? <Button type="button" variant="outline" onClick={() => setSearchQuery("")}>Clear search</Button> : null}
          />
        ) : (
          <div className="space-y-6 pb-8">
            {!isSearching && recentEmployees.length > 0 ? (
              <section aria-labelledby="recent-employees-title">
                <div className="mb-3 flex items-end justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.12em] text-primary">Quick access</p>
                    <h2 id="recent-employees-title" className="mt-1 text-app-h2 font-bold text-ink">Recently used</h2>
                  </div>
                  <Clock3 className="h-5 w-5 text-primary" aria-hidden="true" />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {recentEmployees.map((employee) => (
                    <EmployeeCard key={employee.id} employee={employee} recent onClick={() => handleEmployeeSelect(employee)} />
                  ))}
                </div>
              </section>
            ) : null}

            <section aria-labelledby="employee-directory-title">
              <div className="mb-3 flex items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.12em] text-primary">Directory</p>
                  <h2 id="employee-directory-title" className="mt-1 text-app-h2 font-bold text-ink">{isSearching ? "Search results" : "Employee directory"}</h2>
                </div>
                {!isSearching ? <span className="text-sm text-muted-foreground">Alphabetical by surname</span> : null}
              </div>

              {isSearching ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {filteredEmployees.map((employee) => (
                    <EmployeeCard key={employee.id} employee={employee} onClick={() => handleEmployeeSelect(employee)} />
                  ))}
                </div>
              ) : (
                <div className="space-y-6">
                  {employeeGroups.map(({ initial, employees: employeesForInitial }) => (
                    <div key={initial} id={`employee-initial-${initial}`} className="scroll-mt-56">
                      <div className="mb-3 flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-control bg-ink text-base font-bold text-surface">{initial}</span>
                        <span className="text-sm font-semibold text-muted-foreground">{employeesForInitial.length} {employeesForInitial.length === 1 ? "employee" : "employees"}</span>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {employeesForInitial.map((employee) => (
                          <EmployeeCard key={employee.id} employee={employee} onClick={() => handleEmployeeSelect(employee)} />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </PageContainer>

      <SurfaceUpdateNotesDialog open={showUpdateNotes} onClose={() => setShowUpdateNotes(false)} />

      <Dialog open={showPieDayDialog} onOpenChange={(open) => { setShowPieDayDialog(open); if (!open) setPieDayMode(false); }}>
        <DialogContent className="max-w-2xl" onCloseAutoFocus={restoreDialogFocus}>
          <DialogHeader className="pr-12">
            <DialogTitle className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-control bg-pie-day text-pie-day-foreground"><Utensils className="h-6 w-6" aria-hidden="true" /></span>
              {pieDayLifecycle === "final_review" ? "Pie Day sheet is under review" : pieDayEventVisible ? "Pie Day is on" : "Set up Pie Day"}
            </DialogTitle>
            <DialogDescription>
              {pieDayLifecycle === "final_review" ? "The committee is checking the order. New edits are paused for now." : pieDayEventVisible ? (pieDayStatus?.bakery_name ? `${pieDayStatus.bakery_name} orders are open.` : "Choose your card to order bakery food.") : "Use Manage Pie Day to choose a bakery and open Pie Day for everyone."}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-3">
            {pieDayEventVisible ? (
              <Button type="button" variant="outline" className="h-auto min-h-16 justify-start border-pie-day/30 bg-pie-day/5 px-5 py-3 text-left hover:border-pie-day/60 hover:bg-pie-day/10" onClick={openExistingPieDayOrders}>
                <span className="min-w-0">
                  <span className="block font-bold">{pieDayReadOnly ? "View existing Pie Day orders" : "View or edit an existing order"}</span>
                  <span className="mt-1 block text-sm font-normal text-muted-foreground">{pieDayOrdersLoading ? "Loading current orders..." : pieDayOrderEmployees.length > 0 ? `${pieDayOrderEmployees.length} card${pieDayOrderEmployees.length === 1 ? "" : "s"} have a current order.` : "Only cards with a current Pie Day order will be listed."}</span>
                </span>
              </Button>
            ) : null}
            <Button type="button" variant="outline" className="h-auto min-h-16 justify-start border-pie-day/30 bg-pie-day/5 px-5 py-3 text-left hover:border-pie-day/60 hover:bg-pie-day/10" onClick={() => navigate("/pie-day-admin?return=employee-select")}>
              <span className="min-w-0">
                <span className="block font-bold">Manage Pie Day</span>
                <span className="mt-1 block text-sm font-normal text-muted-foreground">{pieDayManageDescription}</span>
              </span>
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showExistingPieDayOrders} onOpenChange={setShowExistingPieDayOrders}>
        <DialogContent className="max-w-2xl" onCloseAutoFocus={restoreDialogFocus}>
          <DialogHeader className="pr-12">
            <DialogTitle className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-control bg-pie-day text-pie-day-foreground"><Utensils className="h-6 w-6" aria-hidden="true" /></span>
              Existing Pie Day orders
            </DialogTitle>
            <DialogDescription>Choose a card to view its current order{pieDayReadOnly ? " (read-only while the event is closed)." : "."}</DialogDescription>
          </DialogHeader>

          <div className="grid gap-3">
            {pieDayOrdersLoading ? <p role="status" className="rounded-control border border-pie-day/25 bg-pie-day/10 p-4 text-sm font-semibold text-ink">Loading the current Pie Day orders...</p> : null}
            {!pieDayOrdersLoading && pieDayOrdersError ? (
              <div role="alert" className="rounded-control border border-overdue/25 bg-overdue/10 p-4 text-sm text-overdue">
                <p className="font-semibold">{pieDayOrdersError}</p>
                <Button type="button" variant="destructive" size="sm" className="mt-3" onClick={() => { const eventId = pieDayStatus?.event?.id || pieDayStatus?.id || pieDayStatus?.event_id; loadPieDayOrders(eventId); }}>Try again</Button>
              </div>
            ) : null}
            {!pieDayOrdersLoading && !pieDayOrdersError && pieDayOrderEmployees.length === 0 ? <StatePanel variant="empty" title="No current Pie Day orders" description="No current Pie Day orders have been placed." className="min-h-36 shadow-none" /> : null}
            {!pieDayOrdersLoading && !pieDayOrdersError ? pieDayOrderEmployees.map(({ employee, order }) => (
              <button
                key={employee.id}
                type="button"
                data-testid={`pie-day-existing-order-${employee.id}`}
                onClick={() => selectExistingPieDayEmployee(employee)}
                className="flex min-h-16 items-center justify-between gap-4 rounded-control border border-border bg-surface px-4 py-3 text-left shadow-control motion-standard hover:border-pie-day hover:bg-pie-day/10 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-pie-day/40 focus-visible:ring-offset-2"
              >
                <span className="min-w-0"><strong className="block truncate text-lg text-ink">{employee.display_name}</strong><span className="mt-1 block text-sm text-muted-foreground">{order.status || "Submitted"} · ${Number(order.total_amount ?? order.total ?? order.amount ?? 0).toFixed(2)}</span></span>
                <ArrowRight className="h-5 w-5 shrink-0 text-pie-day" aria-hidden="true" />
              </button>
            )) : null}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showBeerShoutDetails} onOpenChange={setShowBeerShoutDetails}>
        <DialogContent className="max-w-xl" onCloseAutoFocus={restoreDialogFocus}>
          <DialogHeader className="pr-12">
            <DialogTitle className="flex items-center gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-control bg-shout text-shout-foreground"><Beer className="h-6 w-6" aria-hidden="true" /></span>Active Beer Shouts</DialogTitle>
            <DialogDescription>Choose your card and Alcoholic drinks to use an active shout.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {activeShouts.map((shout) => (
              <div key={shout.id} className="rounded-control border border-border bg-muted p-4">
                <div className="font-bold text-ink">{shout.shouter_name}</div>
                <div className="mt-1 text-sm text-muted-foreground">${Number(shout.remaining_amount).toFixed(2)} left. Ends {formatBeerShoutExpiry(shout.expires_at)}</div>
              </div>
            ))}
          </div>
          <DialogFooter><Button type="button" variant="outline" onClick={() => setShowBeerShoutDetails(false)}>Close</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(blacklistedEmployee)} onOpenChange={(open) => { if (!open) setBlacklistedEmployee(null); }}>
        <AlertDialogContent className="max-w-xl" onCloseAutoFocus={restoreDialogFocus}>
          <AlertDialogHeader className="items-center text-center sm:items-start sm:text-left">
            <div className="flex h-16 w-16 items-center justify-center rounded-panel bg-overdue text-overdue-foreground"><AlertTriangle className="h-8 w-8" aria-hidden="true" /></div>
            <AlertDialogTitle>Account suspended</AlertDialogTitle>
            <AlertDialogDescription className="text-base leading-7">Your outstanding balance has exceeded the allowed threshold. Contact the committee once payment has been made so they can restore your card.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction type="button" data-testid="close-blacklist-modal-btn" onClick={() => setBlacklistedEmployee(null)}>OK</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(warningData && pendingEmployee)} onOpenChange={(open) => { if (!open) { setWarningData(null); setPendingEmployee(null); } }}>
        <AlertDialogContent className="max-w-xl" onCloseAutoFocus={restoreDialogFocus}>
          <AlertDialogHeader className="items-center text-center sm:items-start sm:text-left">
            <div className="flex h-16 w-16 items-center justify-center rounded-panel bg-warning text-warning-foreground"><AlertTriangle className="h-8 w-8" aria-hidden="true" /></div>
            <AlertDialogTitle>Balance warning</AlertDialogTitle>
            <AlertDialogDescription className="text-base leading-7">
              Hi <strong className="text-ink">{pendingEmployee?.first_name}</strong>. Your outstanding balance is <strong className="text-warning">${Number(warningData?.balance || 0).toFixed(2)}</strong>. It has remained above ${Number(warningData?.threshold || 0).toFixed(0)} for {warningData?.days_over_threshold || 0} days.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel type="button" data-testid="cancel-warning-btn" onClick={() => { setWarningData(null); setPendingEmployee(null); }}>Cancel</AlertDialogCancel>
            <AlertDialogAction type="button" data-testid="acknowledge-warning-btn" onClick={proceedWithWarning}>Continue to order</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={showFeedbackModal} onOpenChange={(open) => { if (!open) closeFeedbackModal(); }}>
        <DialogContent className="max-w-2xl" onCloseAutoFocus={restoreDialogFocus}>
          <DialogHeader className="pr-12">
            <DialogTitle className="flex items-center gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-control bg-primary text-primary-foreground"><MessageSquareText className="h-6 w-6" aria-hidden="true" /></span>Help us improve JoeRoom</DialogTitle>
            <DialogDescription>Send an idea, improvement, or problem directly to the committee.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitFeedback} className="space-y-5">
            <fieldset>
              <legend className="mb-2 block font-semibold text-ink">What would you like to share?</legend>
              <div className="grid gap-2 sm:grid-cols-3">
                {FEEDBACK_CATEGORIES.map(({ value, label, description, Icon }) => {
                  const selected = feedback.category === value;
                  return (
                    <button
                      key={value}
                      data-testid={`feedback-category-${value}`}
                      type="button"
                      onClick={() => setFeedback({ ...feedback, category: value })}
                      className={`min-h-28 rounded-control border p-4 text-left motion-standard active:scale-[0.985] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 ${selected ? "border-primary bg-primary/10 text-primary" : "border-border bg-surface text-ink hover:border-primary/40 hover:bg-accent"}`}
                    >
                      <Icon className="mb-3 h-5 w-5" aria-hidden="true" />
                      <span className="block font-bold">{label}</span>
                      <span className="mt-1 block text-sm leading-5 text-muted-foreground">{description}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <label className="block">
              <span className="mb-2 block font-semibold text-ink">Your feedback</span>
              <textarea
                data-testid="feedback-message"
                required
                maxLength={2000}
                value={feedback.message}
                onChange={(event) => setFeedback({ ...feedback, message: event.target.value })}
                placeholder="Tell us what happened or what you would like to see..."
                className="min-h-32 w-full resize-y rounded-control border border-input bg-surface px-4 py-3 text-base text-ink outline-none motion-color placeholder:text-muted-foreground focus:border-primary focus:ring-[3px] focus:ring-primary/25"
              />
            </label>
            <label className="block">
              <span className="mb-2 block font-semibold text-ink">Your name or contact <span className="font-normal text-muted-foreground">(optional)</span></span>
              <Input
                data-testid="feedback-contact"
                maxLength={160}
                value={feedback.contact_details}
                onChange={(event) => setFeedback({ ...feedback, contact_details: event.target.value })}
                placeholder="Only if you would like a reply"
              />
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={closeFeedbackModal} disabled={sendingFeedback}>Cancel</Button>
              <Button data-testid="submit-feedback" type="submit" loading={sendingFeedback} loadingLabel="Sending..." disabled={!feedback.message.trim()}>
                <Send className="h-4 w-4" aria-hidden="true" />
                Send to committee
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={showNewEmployeeModal} onOpenChange={(open) => { if (!open) closeNewEmployeeModal(); }}>
        <DialogContent className="max-w-xl" onCloseAutoFocus={restoreDialogFocus}>
          <DialogHeader className="pr-12">
            <DialogTitle className="flex items-center gap-3"><span className="flex h-12 w-12 items-center justify-center rounded-control bg-success text-success-foreground"><UserPlus className="h-6 w-6" aria-hidden="true" /></span>Add your JoeRoom card</DialogTitle>
            <DialogDescription>Create a card to order now. The committee will be notified by email.</DialogDescription>
          </DialogHeader>
          <form onSubmit={registerNewEmployee} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block"><span className="mb-2 block font-semibold text-ink">First name</span><Input data-testid="new-employee-first-name" required maxLength={80} value={newEmployee.first_name} onChange={(event) => setNewEmployee({ ...newEmployee, first_name: event.target.value })} autoComplete="given-name" /></label>
              <label className="block"><span className="mb-2 block font-semibold text-ink">Last name</span><Input data-testid="new-employee-last-name" required maxLength={80} value={newEmployee.last_name} onChange={(event) => setNewEmployee({ ...newEmployee, last_name: event.target.value })} autoComplete="family-name" /></label>
            </div>
            <label className="block"><span className="mb-2 block font-semibold text-ink">Service number <span className="font-normal text-muted-foreground">(optional)</span></span><Input data-testid="new-employee-service-number" maxLength={80} value={newEmployee.service_number} onChange={(event) => setNewEmployee({ ...newEmployee, service_number: event.target.value })} /></label>
            <label className="flex cursor-pointer items-start gap-3 rounded-control border border-warning/30 bg-warning/10 p-4 motion-standard hover:bg-warning/20">
              <Input data-testid="new-employee-temporary" type="checkbox" checked={newEmployee.temporary} onChange={(event) => setNewEmployee({ ...newEmployee, temporary: event.target.checked })} className="mt-1 h-5 w-5" />
              <span><span className="block font-bold text-ink">Temporary visitor card</span><span className="mt-1 block text-sm leading-5 text-muted-foreground">Leave this selected for a card needed today. It will be hidden automatically at midnight.</span></span>
            </label>
            <Button data-testid="submit-new-employee-card" type="submit" loading={registeringEmployee} loadingLabel="Creating your card..." className="w-full" size="lg"><UserPlus className="h-5 w-5" aria-hidden="true" />Create card and start ordering</Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default EmployeeSelect;
