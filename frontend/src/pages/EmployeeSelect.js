import EmployeeCard from "../components/ui/EmployeeCard";
import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { Search, Settings, AlertTriangle, Users, Clock3 } from "lucide-react";
import { useSession } from "../contexts/SessionContext";
import AppHeader from "../components/layout/AppHeader";
import PageContainer from "../components/layout/PageContainer";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API = `${BACKEND_URL}/api`;
const RECENT_EMPLOYEE_IDS_KEY = "joeroom-recent-employee-ids";
const MAX_RECENT_EMPLOYEES = 6;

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

  const [searchQuery, setSearchQuery] = useState("");
  const [recentEmployeeIds, setRecentEmployeeIds] = useState(loadRecentEmployeeIds);

  const [blacklistedEmployee, setBlacklistedEmployee] = useState(null);

  const [warningData, setWarningData] = useState(null);

  const [pendingEmployee, setPendingEmployee] = useState(null);

  useEffect(() => {
    loadEmployees();
  }, []);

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

  const handleEmployeeSelect = async (employee) => {
    if (employee.blacklisted) {
      setBlacklistedEmployee(employee);
      return;
    }

    try {
      const response = await axios.get(
        `${API}/employees/${employee.id}/warning-status`,
      );

      if (response.data.show_warning) {
        setWarningData(response.data);
        setPendingEmployee(employee);
        return;
      }
    } catch (error) {
      console.error("Failed to check warning status");
    }

    startOrdering(employee);
  };

  const startOrdering = (employee) => {
    setRecentEmployeeIds((previousIds) => {
      const nextIds = [employee.id, ...previousIds.filter((id) => id !== employee.id)].slice(0, MAX_RECENT_EMPLOYEES);
      window.localStorage.setItem(RECENT_EMPLOYEE_IDS_KEY, JSON.stringify(nextIds));
      return nextIds;
    });
    selectEmployee(employee);
    navigate("/ordering");
  };

  const proceedWithWarning = () => {
    if (!pendingEmployee) return;

    startOrdering(pendingEmployee);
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
  const recentEmployeeIdSet = useMemo(() => new Set(recentEmployees.map((employee) => employee.id)), [recentEmployees]);
  const isSearching = Boolean(searchQuery.trim());
  const alphabeticalEmployees = isSearching
    ? filteredEmployees
    : filteredEmployees.filter((employee) => !recentEmployeeIdSet.has(employee.id));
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
          title="Employee Selection"
          actions={
            <button
              data-testid="committee-login-btn"
              onClick={() => navigate("/committee-login")}
              className="flex h-12 items-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 font-medium text-slate-700 transition hover:bg-slate-50 active:scale-95"
            >
              <Settings size={18} />
              Committee
            </button>
          }
        />

        <div className="mb-6 sm:mb-8">
          <h1
            className="text-3xl font-bold text-slate-900 sm:text-4xl lg:text-5xl"
            style={{ fontFamily: "Outfit" }}
          >
            Welcome!
          </h1>

          <p
            className="mt-2 text-base text-slate-500 sm:text-xl"
            style={{ fontFamily: "DM Sans" }}
          >
            Who are you ordering as today?
          </p>
        </div>

        {/* Search */}

        <div className="sticky top-0 z-30 mb-6 rounded-3xl bg-slate-100 pb-4 sm:mb-8 sm:pb-5">
          <div className="relative">
            <Search
              className="absolute left-6 top-1/2 -translate-y-1/2 text-slate-400"
              size={24}
            />

            <input
              data-testid="employee-search-input"
              type="text"
              placeholder="Search name or rank..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-14 w-full rounded-3xl border border-slate-300 bg-white pl-14 pr-4 text-base shadow-sm transition focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-100 sm:h-16 sm:pl-16 sm:pr-6 sm:text-lg"
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-3 rounded-full border border-slate-200 bg-white px-4 py-2 shadow-sm">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100">
                <Users size={18} className="text-emerald-700" />
              </div>

              <div>
                <p className="text-sm font-semibold text-slate-800">
                  {isSearching ? filteredEmployees.length : sortedEmployees.length} Employees
                </p>

                <p className="text-xs text-slate-500">Tap your card to begin</p>
              </div>
            </div>

            {!isSearching && employeeGroups.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5" aria-label="Jump to surname initial">
                <span className="mr-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Jump to</span>
                {employeeGroups.map(({ initial }) => (
                  <button
                    key={initial}
                    type="button"
                    onClick={() => jumpToInitial(initial)}
                    className="flex h-9 min-w-9 items-center justify-center rounded-full border border-slate-200 bg-white px-2 text-sm font-bold text-slate-700 shadow-sm transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-700 active:scale-95"
                    aria-label={`Jump to ${initial}`}
                  >
                    {initial}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-3 pb-6 sm:grid-cols-2 sm:gap-4 sm:pb-8 xl:grid-cols-3">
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
                  <h2 className="text-lg font-bold text-slate-900">Recently used</h2>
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
                <h2 className="text-lg font-bold text-slate-900">{isSearching ? "Search results" : "Employee directory"}</h2>
                {!isSearching && <span className="text-sm text-slate-500">Alphabetical by surname</span>}
              </div>
              {isSearching ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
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
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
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
    </>
  );
};

export default EmployeeSelect;
