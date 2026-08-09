import EmployeeCard from "../components/ui/EmployeeCard";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { Search, Settings, AlertTriangle, Clock3, UserPlus, X, MessageSquareText, Lightbulb, Bug, Send, Newspaper, Beer, Info, Tag, Utensils, ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { useSession } from "../contexts/SessionContext";
import AppHeader from "../components/layout/AppHeader";
import PageContainer from "../components/layout/PageContainer";
import SurfaceUpdateNotesDialog from "../components/SurfaceUpdateNotesDialog";
import { getBeerShoutBannerText, formatBeerShoutExpiry } from "../features/beerShout/beerShoutUi";
import { pieDayIsActive, pieDaySetupIsAvailable } from "../features/pieDay/pieDayUi";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;
const RECENT_EMPLOYEE_IDS_KEY = "joeroom-recent-employee-ids";
const MAX_RECENT_EMPLOYEES = 6;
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

  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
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

  useEffect(() => {
    loadEmployees();
    loadActiveShouts();
    loadActiveDiscounts();
    loadPieDayStatus();
  // This mount-only load intentionally calls the stable refresh helper below.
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
  // This listener is installed once and reads the stable refresh helper below.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      // Pie Day is an optional Tuesday workflow; an unavailable endpoint must
      // never prevent normal employee card selection.
      // The route is optional for older local databases; keep the ordering
      // screen quiet when it has not been installed yet.
      setPieDayStatus(null);
      setPieDayOrders([]);
      setPieDayOrdersError("");
    }
  }, [loadPieDayOrders]);

  const openExistingPieDayOrders = async () => {
    setShowPieDayDialog(false);
    setShowExistingPieDayOrders(true);
    const eventId = pieDayStatus?.event?.id || pieDayStatus?.id || pieDayStatus?.event_id;
    await loadPieDayOrders(eventId);
  };

  const loadActiveShouts = async () => {
    try {
      const response = await axios.get(`${API}/beer-shouts/active`);
      setActiveShouts(response.data);
    } catch (error) {
      console.error("Failed to load active beer shouts", error);
    }
  };

  const loadEmployees = async () => {
    try {
      const response = await axios.get(`${API}/employees?active_only=true`);

      setEmployees(response.data);
    } catch (error) {
      console.error("Failed to load employees", error);
    } finally {
      setLoading(false);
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
      // Discount awareness is helpful but must never block card selection.
      console.error("Failed to load active menu discounts", error);
      setActiveDiscountCount(0);
    }
  };

  const handleEmployeeSelect = async (employee, destinationOverride = null) => {
    if (employee.blacklisted) {
      setBlacklistedEmployee(employee);
      return;
    }

    try {
      const response = await axios.get(
        `${API}/employees/${employee.id}/warning-status`,
      );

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
      console.error("Failed to check warning status");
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
    // The mode belongs to this single card-selection handoff.  Clear it now
    // so returning to the selection screen cannot silently route the next
    // employee into Pie Day.
    setPieDayMode(false);
    selectEmployee(employee);
    navigate(destination);
  };

  const proceedWithWarning = () => {
    if (!pendingEmployee) return;

    startOrdering(pendingEmployee, pendingDestination);
  };

  const closeNewEmployeeModal = () => {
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
      closeNewEmployeeModal();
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
      closeFeedbackModal();
    } catch (error) {
      toast.error(error.response?.data?.detail || "Your feedback could not be emailed. Please try again or tell a committee member.");
    } finally {
      setSendingFeedback(false);
    }
  };

  const sortedEmployees = useMemo(
    () => [...employees].sort((a, b) => a.display_name.localeCompare(b.display_name, undefined, { sensitivity: "base" })),
    [employees],
  );

  const filteredEmployees = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();

    if (!query) return sortedEmployees;

    return sortedEmployees.filter((employee) => {
      return (
        employee.display_name.toLowerCase().includes(query) ||
        employee.first_name.toLowerCase().includes(query) ||
        employee.last_name.toLowerCase().includes(query)
      );
    });
  }, [sortedEmployees, searchQuery]);

  const recentEmployees = useMemo(
    () => recentEmployeeIds
      .map((id) => employees.find((employee) => employee.id === id))
      .filter(Boolean),
    [employees, recentEmployeeIds],
  );
  const isSearching = Boolean(searchQuery.trim());
  const alphabeticalEmployees = filteredEmployees;
  const employeeGroups = useMemo(() => {
    const groups = new Map();

    alphabeticalEmployees.forEach((employee) => {
      const firstCharacter = employee.display_name.trim().charAt(0).toUpperCase();
      const initial = /^[A-Z]$/.test(firstCharacter) ? firstCharacter : "#";

      if (!groups.has(initial)) groups.set(initial, []);
      groups.get(initial).push(employee);
    });

    return [...groups.entries()].map(([initial, groupEmployees]) => ({ initial, employees: groupEmployees }));
  }, [alphabeticalEmployees]);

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
    <div className="h-44 animate-pulse rounded-3xl border border-slate-200 bg-white p-5">
      <div className="flex items-center gap-4">
        <div className="h-14 w-14 rounded-full bg-slate-200" />

        <div className="flex-1">
          <div className="h-5 w-36 rounded bg-slate-200" />
          <div className="mt-3 h-4 w-24 rounded bg-slate-100" />
        </div>
      </div>

      <div className="my-5 border-t border-slate-100" />

      <div className="h-8 w-28 rounded bg-slate-200" />
    </div>
  );

  const EmptyState = () => (
    <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-slate-300 bg-white py-24">
      <Search className="mb-6 h-12 w-12 text-slate-300" />

      <h2
        className="text-2xl font-bold text-slate-900"
        style={{ fontFamily: "Outfit" }}
      >
        No employees found
      </h2>

      <p className="mt-2 text-slate-500">
        Try searching by your first or last name.
      </p>
    </div>
  );

  return (
    <>
      <PageContainer>
        {/* Header */}

        <AppHeader
          title="USER SELECTION"
          actions={
            <div className="flex items-center gap-2">
              {pieDaySetupVisible || pieDayEventVisible ? <button type="button" data-testid="pie-day-top-btn" onClick={() => setShowPieDayDialog(true)} className="flex h-12 items-center gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-4 font-bold text-amber-900 transition hover:bg-amber-100 active:scale-95"><Utensils size={18} /> {pieDayTopLabel}</button> : null}
              <button
                data-testid="committee-login-btn"
                onClick={() => navigate("/committee-login")}
                className="flex h-12 items-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 font-medium text-slate-700 transition hover:bg-slate-50 active:scale-95"
              >
                <Settings size={18} />
                Committee
              </button>
            </div>
          }
        />

        <div className="mb-6 flex flex-col gap-4 border-b border-slate-200 pb-5 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1
              className="text-3xl font-bold text-slate-900 sm:text-4xl"
              style={{ fontFamily: "Outfit" }}
            >
              Welcome back
            </h1>

            <p
              className="mt-2 text-base text-slate-500 sm:text-xl"
              style={{ fontFamily: "DM Sans" }}
            >
              Choose your card to start an order.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              data-testid="open-update-notes-btn"
              type="button"
              onClick={() => setShowUpdateNotes(true)}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-base font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-95"
            >
              <Newspaper className="h-6 w-6" />
              What&apos;s changed
            </button>
            <button
              data-testid="open-feedback-btn"
              type="button"
              onClick={() => setShowFeedbackModal(true)}
              className="flex h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-base font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-95"
            >
              <MessageSquareText className="h-6 w-6" />
              Share feedback
            </button>
            <button
              data-testid="new-employee-card-btn"
              type="button"
              onClick={() => setShowNewEmployeeModal(true)}
              className="flex h-14 items-center justify-center gap-3 rounded-2xl bg-emerald-600 px-5 text-lg font-bold text-white shadow-sm transition hover:bg-emerald-700 active:scale-95"
            >
              <UserPlus className="h-6 w-6" />
              New here? Add your card
            </button>
          </div>
        </div>

        {activeDiscountCount > 0 && (
          <div
            data-testid="active-discounts-banner"
            role="status"
            aria-live="polite"
            className="mb-5 flex items-center gap-3 rounded-2xl border border-violet-300 bg-violet-50 px-4 py-3 text-violet-950 shadow-sm sm:mb-6"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-200 text-violet-800">
              <Tag className="h-5 w-5" aria-hidden="true" />
            </span>
            <p className="text-base font-bold sm:text-lg">
              Discounts active — {activeDiscountCount} menu item{activeDiscountCount === 1 ? "" : "s"} have reduced prices. Choose your card to see them.
            </p>
          </div>
        )}

        {pieDayEventVisible && (
          <button
            type="button"
            data-testid="pie-day-banner"
            onClick={() => setShowPieDayDialog(true)}
            aria-live="polite"
            className={`mb-5 flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left shadow-sm transition sm:mb-6 ${pieDayMode ? "border-amber-500 bg-amber-100 text-amber-950" : "border-amber-200 bg-amber-50 text-amber-950 hover:border-amber-300 hover:bg-amber-100"}`}
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-200 text-amber-800"><Utensils className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold sm:text-lg">{pieDayLifecycle === "finalized" ? "Pie Day is finalized" : pieDayLifecycle === "final_review" ? "Pie Day sheet is under review" : "Pie Day orders are open"}</span>
              <span className="mt-0.5 block text-sm text-amber-800">{pieDayLifecycle === "finalized" ? "Existing orders are read-only. Choose a card below to view one." : pieDayLifecycle === "final_review" ? "Ordering is paused while the committee checks the totals." : pieDayMode ? "Pie Day mode selected — choose a card below." : "Tap here to view or edit an existing bakery order."}</span>
            </span>
            <span className="shrink-0 text-sm font-bold text-amber-800">{pieDayReadOnly ? "View details" : "Open Pie Day"}</span>
          </button>
        )}

        {activeShouts.length > 0 && (
          <button
            type="button"
            data-testid="active-beer-shouts-banner"
            onClick={() => setShowBeerShoutDetails(true)}
            className="mb-5 flex w-full items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-amber-950 shadow-sm transition hover:border-amber-300 hover:bg-amber-100"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-200 text-amber-800"><Beer className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1 text-base font-bold sm:text-lg">{getBeerShoutBannerText(activeShouts)}</span>
            <span className="shrink-0 text-sm font-semibold text-amber-800">Details</span>
          </button>
        )}

        <section className="mb-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600 sm:mb-6" aria-labelledby="beer-shout-help-title">
          <p id="beer-shout-help-title" className="flex items-center gap-2 font-semibold text-slate-700"><Info className="h-4 w-4 text-slate-500" /> Beer Shouts let you share Alcoholic drinks.</p>
          <p className="mt-1.5 text-slate-500"><strong className="font-semibold text-slate-700">Starting one?</strong> Start one from your order. <span className="mx-1 text-slate-300">·</span> <strong className="font-semibold text-slate-700">Using one?</strong> Choose it under Alcoholic drinks.</p>
        </section>

        {/* Search */}

        <div className="sticky top-0 z-30 mb-6 rounded-3xl bg-slate-100 p-3 pb-3 sm:mb-7 sm:p-4 sm:pb-4">
          {!isSearching && employeeGroups.length > 1 && (
            <div className="mb-4 grid grid-cols-[repeat(auto-fit,minmax(3rem,1fr))] gap-2" aria-label="Jump to surname initial">
              {employeeGroups.map(({ initial }) => (
                <button
                  key={initial}
                  type="button"
                  onClick={() => jumpToInitial(initial)}
                  className="flex h-12 w-full items-center justify-center rounded-full border border-slate-300 bg-white px-2 text-lg font-bold text-slate-800 shadow-sm transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700 active:scale-95"
                  aria-label={`Jump to ${initial}`}
                >
                  {initial}
                </button>
              ))}
            </div>
          )}

          <div className="relative">
            <Search
              className="absolute left-6 top-1/2 -translate-y-1/2 text-slate-400"
              size={24}
            />

            <input
              data-testid="employee-search-input"
              type="text"
              placeholder="Can't find your card? Search by name or rank"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-16 w-full rounded-2xl border border-slate-300 bg-white pl-14 pr-16 text-lg font-medium text-slate-900 shadow-sm transition focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-100 sm:pl-16 sm:pr-16 sm:text-xl"
            />
            {searchQuery && <button type="button" aria-label="Clear employee search" onClick={() => setSearchQuery("")} className="absolute right-2 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-800"><X className="h-6 w-6" /></button>}
          </div>

          <div className="mt-3 flex items-center gap-3">
            <p className="text-sm font-medium text-slate-500">
              {isSearching
                ? `${filteredEmployees.length} matching ${filteredEmployees.length === 1 ? "card" : "cards"}`
                : "Or search by name or rank."}
            </p>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-3 pb-6 sm:grid-cols-2 sm:gap-4 sm:pb-8 2xl:grid-cols-3">
            {Array.from({ length: 8 }).map((_, index) => <LoadingCard key={index} />)}
          </div>
        ) : filteredEmployees.length === 0 ? (
          <EmptyState />
        ) : (
          <div className="space-y-7 pb-8">
            {!isSearching && recentEmployees.length > 0 && (
              <section>
                <div className="mb-3 flex items-center gap-2">
                  <Clock3 className="h-5 w-5 text-indigo-600" />
                <h2 className="text-xl font-bold text-slate-900">Recently used</h2>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {recentEmployees.map((employee) => (
                    <EmployeeCard key={employee.id} employee={employee} recent onClick={() => handleEmployeeSelect(employee)} />
                  ))}
                </div>
              </section>
            )}

            <section>
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="text-xl font-bold text-slate-900">{isSearching ? "Search results" : "Employee directory"}</h2>
                {!isSearching && <span className="text-sm text-slate-500">Alphabetical by surname</span>}
              </div>
              {isSearching ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                  {alphabeticalEmployees.map((employee) => (
                    <EmployeeCard key={employee.id} employee={employee} onClick={() => handleEmployeeSelect(employee)} />
                  ))}
                </div>
              ) : (
                <div className="space-y-7">
                  {employeeGroups.map(({ initial, employees: employeesForInitial }) => (
                    <div key={initial} id={`employee-initial-${initial}`} className="scroll-mt-48">
                      <div className="mb-3 flex items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-lg font-bold text-white">{initial}</span>
                        <span className="text-sm font-medium text-slate-500">{employeesForInitial.length} {employeesForInitial.length === 1 ? "employee" : "employees"}</span>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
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

      <SurfaceUpdateNotesDialog
        open={showUpdateNotes}
        onClose={() => setShowUpdateNotes(false)}
      />

      {showPieDayDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4">
          <div role="dialog" aria-modal="true" aria-label="Pie Day options" className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div><div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-800"><Utensils className="h-7 w-7" /></div><h2 className="text-3xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>{pieDayLifecycle === "final_review" ? "Pie Day sheet is under review" : pieDayEventVisible ? "Pie Day is on" : "Set up Pie Day"}</h2><p className="mt-2 text-slate-600">{pieDayLifecycle === "final_review" ? "The committee is checking the order. New edits are paused for now." : pieDayEventVisible ? (pieDayStatus?.bakery_name ? `${pieDayStatus.bakery_name} orders are open.` : "Choose your card to order bakery food.") : "Use Manage Pie Day to choose a bakery and open the event for everyone."}</p></div>
              <button type="button" onClick={() => { setShowPieDayDialog(false); setPieDayMode(false); }} aria-label="Close Pie Day options" className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"><X /></button>
            </div>
            <div className="mt-6 grid gap-3">
              {pieDayEventVisible && <button type="button" onClick={openExistingPieDayOrders} className="min-h-14 rounded-2xl border-2 border-amber-300 bg-white px-5 text-left font-bold text-slate-800 hover:bg-amber-50"><span className="block">{pieDayReadOnly ? "View existing Pie Day orders" : "View or edit an existing order"}</span><span className="mt-1 block text-sm font-normal text-slate-600">{pieDayOrdersLoading ? "Loading current orders…" : pieDayOrderEmployees.length > 0 ? `${pieDayOrderEmployees.length} card${pieDayOrderEmployees.length === 1 ? "" : "s"} have a current order.` : "Only cards with a current Pie Day order will be listed."}</span></button>}
              <button type="button" onClick={() => navigate("/pie-day-admin?return=employee-select")} className="min-h-14 rounded-2xl border-2 border-slate-300 px-5 text-left font-bold text-slate-800 hover:bg-slate-50"><span className="block">Manage Pie Day</span><span className="mt-1 block text-sm font-normal text-slate-600">{pieDayManageDescription}</span></button>
            </div>
          </div>
        </div>
      )}

      {showExistingPieDayOrders && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4">
          <div role="dialog" aria-modal="true" aria-label="Existing Pie Day orders" className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div><div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-800"><Utensils className="h-7 w-7" /></div><h2 className="text-3xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>Existing Pie Day orders</h2><p className="mt-2 text-slate-600">Choose a card to view its current order{pieDayReadOnly ? " (read-only while the event is closed)." : "."}</p></div>
              <button type="button" onClick={() => setShowExistingPieDayOrders(false)} aria-label="Close existing Pie Day orders" className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"><X /></button>
            </div>
            <div className="mt-6 grid gap-3">
              {pieDayOrdersLoading && <p role="status" className="rounded-2xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">Loading the current Pie Day orders…</p>}
              {!pieDayOrdersLoading && pieDayOrdersError && <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"><p className="font-semibold">{pieDayOrdersError}</p><button type="button" onClick={() => { const eventId = pieDayStatus?.event?.id || pieDayStatus?.id || pieDayStatus?.event_id; loadPieDayOrders(eventId); }} className="mt-3 min-h-11 rounded-xl bg-red-700 px-4 font-bold text-white hover:bg-red-800">Try again</button></div>}
              {!pieDayOrdersLoading && !pieDayOrdersError && pieDayOrderEmployees.length === 0 && <p className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-600">No current Pie Day orders have been placed.</p>}
              {!pieDayOrdersLoading && !pieDayOrdersError && pieDayOrderEmployees.map(({ employee, order }) => <button key={employee.id} type="button" data-testid={`pie-day-existing-order-${employee.id}`} onClick={() => selectExistingPieDayEmployee(employee)} className="flex min-h-16 items-center justify-between gap-4 rounded-2xl border-2 border-slate-200 bg-white px-4 py-3 text-left shadow-sm transition hover:border-amber-400 hover:bg-amber-50 active:scale-[0.99]"><span className="min-w-0"><strong className="block truncate text-lg text-slate-900">{employee.display_name}</strong><span className="mt-1 block text-sm text-slate-600">{order.status || "Submitted"} · ${Number(order.total_amount ?? order.total ?? order.amount ?? 0).toFixed(2)}</span></span><ArrowRight className="h-6 w-6 shrink-0 text-amber-700" /></button>)}
            </div>
          </div>
        </div>
      )}

      {showBeerShoutDetails && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div role="dialog" aria-modal="true" aria-label="Active beer shouts" className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div><h2 className="text-2xl font-bold text-slate-900">Active beer shouts</h2><p className="mt-1 text-slate-600">Choose your card and Alcoholic drinks to use one.</p></div>
              <button type="button" onClick={() => setShowBeerShoutDetails(false)} aria-label="Close active beer shouts" className="flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"><X /></button>
            </div>
            <div className="mt-5 space-y-3">
              {activeShouts.map((shout) => <div key={shout.id} className="rounded-2xl border border-slate-200 bg-slate-50 p-4"><div className="font-bold text-slate-900">{shout.shouter_name}</div><div className="mt-1 text-slate-600">${Number(shout.remaining_amount).toFixed(2)} left · ends {formatBeerShoutExpiry(shout.expires_at)}</div></div>)}
            </div>
            <button type="button" onClick={() => setShowBeerShoutDetails(false)} className="mt-6 h-13 w-full rounded-2xl bg-slate-800 font-bold text-white hover:bg-slate-900">Close</button>
          </div>
        </div>
      )}

      {/* Blacklisted Modal */}
      {blacklistedEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 sm:p-6">
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <div className="mb-6 flex justify-center">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-red-100">
                <AlertTriangle className="h-10 w-10 text-red-600" />
              </div>
            </div>

            <h2
              className="mb-4 text-center text-3xl font-bold text-slate-900"
              style={{ fontFamily: "Outfit" }}
            >
              Account Suspended
            </h2>

            <p className="mb-8 text-center text-lg text-slate-600">
              Your outstanding balance has exceeded the allowed threshold.
              Please contact the committee once payment has been made.
            </p>

            <button
              data-testid="close-blacklist-modal-btn"
              onClick={() => setBlacklistedEmployee(null)}
              className="h-14 w-full rounded-2xl bg-slate-800 font-semibold text-white transition hover:bg-slate-900 active:scale-95"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* Warning Modal */}
      {warningData && pendingEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 sm:p-6">
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <div className="mb-6 flex justify-center">
              <div className="flex h-20 w-20 items-center justify-center rounded-full bg-amber-100">
                <AlertTriangle className="h-10 w-10 text-amber-600" />
              </div>
            </div>

            <h2
              className="mb-4 text-center text-3xl font-bold text-slate-900"
              style={{ fontFamily: "Outfit" }}
            >
              Balance Warning
            </h2>

            <p className="text-center text-lg text-slate-700">
              Hi <strong>{pendingEmployee.first_name}</strong>,
            </p>

            <p className="mt-2 text-center text-lg text-slate-600">
              Your outstanding balance is
              <strong className="text-amber-600">
                {" "}
                ${warningData.balance.toFixed(2)}
              </strong>
              .
            </p>

            <p className="mt-4 text-center text-slate-500">
              It has remained above ${warningData.threshold.toFixed(0)} for{" "}
              {warningData.days_over_threshold} days.
            </p>

            <div className="mt-8 flex gap-4">
              <button
                data-testid="cancel-warning-btn"
                onClick={() => {
                  setWarningData(null);
                  setPendingEmployee(null);
                }}
                className="h-14 flex-1 rounded-2xl border border-slate-300 bg-white font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                Cancel
              </button>

              <button
                data-testid="acknowledge-warning-btn"
                onClick={proceedWithWarning}
                className="h-14 flex-1 rounded-2xl bg-emerald-600 font-semibold text-white transition hover:bg-emerald-700 active:scale-95"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}

      {showFeedbackModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 sm:p-6">
          <div className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700">
                  <MessageSquareText className="h-7 w-7" />
                </div>
                <h2 className="text-3xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>Help us improve JoeRoom</h2>
                <p className="mt-2 text-slate-600">Send an idea, improvement, or problem directly to the committee.</p>
              </div>
              <button type="button" onClick={closeFeedbackModal} disabled={sendingFeedback} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 disabled:opacity-50" aria-label="Close feedback form">
                <X className="h-6 w-6" />
              </button>
            </div>

            <form onSubmit={submitFeedback} className="space-y-5">
              <fieldset>
                <legend className="mb-2 block font-semibold text-slate-700">What would you like to share?</legend>
                <div className="grid gap-3 sm:grid-cols-3">
                  {FEEDBACK_CATEGORIES.map(({ value, label, description, Icon }) => {
                    const selected = feedback.category === value;
                    return (
                      <button
                        key={value}
                        data-testid={`feedback-category-${value}`}
                        type="button"
                        onClick={() => setFeedback({ ...feedback, category: value })}
                        className={`min-h-28 rounded-2xl border-2 p-4 text-left transition active:scale-[0.98] ${
                          selected
                            ? "border-indigo-600 bg-indigo-50 text-indigo-950"
                            : "border-slate-200 bg-white text-slate-700 hover:border-indigo-200 hover:bg-slate-50"
                        }`}
                      >
                        <Icon className={`mb-3 h-6 w-6 ${selected ? "text-indigo-700" : "text-slate-500"}`} />
                        <span className="block font-bold">{label}</span>
                        <span className="mt-1 block text-sm leading-5 opacity-75">{description}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <label className="block">
                <span className="mb-2 block font-semibold text-slate-700">Your feedback</span>
                <textarea
                  data-testid="feedback-message"
                  required
                  maxLength={2000}
                  value={feedback.message}
                  onChange={(event) => setFeedback({ ...feedback, message: event.target.value })}
                  placeholder="Tell us what happened or what you would like to see…"
                  className="min-h-32 w-full resize-y rounded-2xl border-2 border-slate-300 px-4 py-3 text-base outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
                />
              </label>

              <label className="block">
                <span className="mb-2 block font-semibold text-slate-700">Your name or contact <span className="font-normal text-slate-500">(optional)</span></span>
                <input
                  data-testid="feedback-contact"
                  maxLength={160}
                  value={feedback.contact_details}
                  onChange={(event) => setFeedback({ ...feedback, contact_details: event.target.value })}
                  placeholder="Only if you would like a reply"
                  className="h-14 w-full rounded-2xl border-2 border-slate-300 px-4 text-base outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-100"
                />
              </label>

              <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row">
                <button type="button" onClick={closeFeedbackModal} disabled={sendingFeedback} className="h-14 flex-1 rounded-2xl border-2 border-slate-300 bg-white font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                  Cancel
                </button>
                <button data-testid="submit-feedback" type="submit" disabled={sendingFeedback || !feedback.message.trim()} className="flex h-14 flex-1 items-center justify-center gap-3 rounded-2xl bg-indigo-600 font-bold text-white hover:bg-indigo-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50">
                  <Send className="h-5 w-5" />
                  {sendingFeedback ? "Sending…" : "Send to committee"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showNewEmployeeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 sm:p-6">
          <div className="max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
                  <UserPlus className="h-7 w-7" />
                </div>
                <h2 className="text-3xl font-bold text-slate-900" style={{ fontFamily: "Outfit" }}>Add your JoeRoom card</h2>
                <p className="mt-2 text-slate-600">Create a card to order now. The committee will be notified by email.</p>
              </div>
              <button type="button" onClick={closeNewEmployeeModal} disabled={registeringEmployee} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 disabled:opacity-50" aria-label="Close add card form">
                <X className="h-6 w-6" />
              </button>
            </div>

            <form onSubmit={registerNewEmployee} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block font-semibold text-slate-700">First name</span>
                  <input data-testid="new-employee-first-name" required maxLength={80} value={newEmployee.first_name} onChange={(event) => setNewEmployee({ ...newEmployee, first_name: event.target.value })} className="h-14 w-full rounded-xl border-2 border-slate-300 px-4 text-lg outline-none focus:border-emerald-500" autoComplete="given-name" />
                </label>
                <label className="block">
                  <span className="mb-2 block font-semibold text-slate-700">Last name</span>
                  <input data-testid="new-employee-last-name" required maxLength={80} value={newEmployee.last_name} onChange={(event) => setNewEmployee({ ...newEmployee, last_name: event.target.value })} className="h-14 w-full rounded-xl border-2 border-slate-300 px-4 text-lg outline-none focus:border-emerald-500" autoComplete="family-name" />
                </label>
              </div>

              <label className="block">
                <span className="mb-2 block font-semibold text-slate-700">Service number <span className="font-normal text-slate-500">(optional)</span></span>
                <input data-testid="new-employee-service-number" maxLength={80} value={newEmployee.service_number} onChange={(event) => setNewEmployee({ ...newEmployee, service_number: event.target.value })} className="h-14 w-full rounded-xl border-2 border-slate-300 px-4 text-lg outline-none focus:border-emerald-500" />
              </label>

              <label className="flex cursor-pointer items-start gap-4 rounded-2xl border-2 border-amber-200 bg-amber-50 p-4">
                <input data-testid="new-employee-temporary" type="checkbox" checked={newEmployee.temporary} onChange={(event) => setNewEmployee({ ...newEmployee, temporary: event.target.checked })} className="mt-1 h-5 w-5 accent-emerald-600" />
                <span>
                  <span className="block text-lg font-bold text-amber-950">Temporary visitor card</span>
                  <span className="mt-1 block text-sm text-amber-900">Leave this selected if you only need a card for today. It will be hidden automatically at midnight. Untick it to keep your card on the roster.</span>
                </span>
              </label>

              <button data-testid="submit-new-employee-card" type="submit" disabled={registeringEmployee} className="flex h-16 w-full items-center justify-center gap-3 rounded-2xl bg-emerald-600 text-xl font-bold text-white transition hover:bg-emerald-700 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50">
                <UserPlus className="h-6 w-6" />
                {registeringEmployee ? "Creating your card..." : "Create card and start ordering"}
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
};

export default EmployeeSelect;
