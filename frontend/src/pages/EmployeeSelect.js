import EmployeeCard from "../components/ui/EmployeeCard";
import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { Search, Settings, AlertTriangle, Users } from "lucide-react";
import { useSession } from "../contexts/SessionContext";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const EmployeeSelect = () => {
  const navigate = useNavigate();
  const { selectEmployee } = useSession();

  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState("");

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

    selectEmployee(employee);
    navigate("/ordering");
  };

  const proceedWithWarning = () => {
    if (!pendingEmployee) return;

    selectEmployee(pendingEmployee);
    navigate("/ordering");
  };

  const filteredEmployees = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();

    if (!query) return employees;

    return employees.filter((employee) => {
      return (
        employee.display_name.toLowerCase().includes(query) ||
        employee.first_name.toLowerCase().includes(query) ||
        employee.last_name.toLowerCase().includes(query)
      );
    });
  }, [employees, searchQuery]);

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
    <div className="min-h-screen bg-slate-100">
      <div className="mx-auto flex min-h-screen max-w-screen-2xl flex-col px-6 py-6 lg:px-10">
        {/* Header */}

        <header className="mb-8 flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-emerald-600">
              JoeRoom
            </p>

            <h1
              className="mt-2 text-5xl font-bold text-slate-900"
              style={{ fontFamily: "Outfit" }}
            >
              Welcome!
            </h1>

            <p
              className="mt-2 text-xl text-slate-500"
              style={{ fontFamily: "DM Sans" }}
            >
              Who are you ordering as today?
            </p>
          </div>

          <button
            data-testid="committee-login-btn"
            onClick={() => navigate("/committee-login")}
            className="flex h-12 items-center gap-2 rounded-2xl border border-slate-300 bg-white px-5 font-medium text-slate-700 transition hover:bg-slate-50 active:scale-95"
          >
            <Settings size={18} />
            Committee
          </button>
        </header>

        {/* Search */}

        <div className="sticky top-0 z-30 mb-8 rounded-3xl bg-slate-100 pb-5">
          <div className="relative">
            <Search
              className="absolute left-6 top-1/2 -translate-y-1/2 text-slate-400"
              size={24}
            />

            <input
              data-testid="employee-search-input"
              type="text"
              placeholder="Search your name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-16 w-full rounded-3xl border border-slate-300 bg-white pl-16 pr-6 text-lg shadow-sm transition focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-100"
            />
          </div>

          <div className="mt-4 flex items-center">
            <div className="inline-flex items-center gap-3 rounded-full border border-slate-200 bg-white px-4 py-2 shadow-sm">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100">
                <Users size={18} className="text-emerald-700" />
              </div>

              <div>
                <p className="text-sm font-semibold text-slate-800">
                  {filteredEmployees.length} Employees
                </p>

                <p className="text-xs text-slate-500">Tap your card to begin</p>
              </div>
            </div>
          </div>
        </div>

        {/* Employee Grid */}

        <div
          className="grid gap-5 pb-8"
          style={{
            gridTemplateColumns: "repeat(auto-fit,minmax(220px,1fr))",
          }}
        >
          {loading ? (
            Array.from({ length: 8 }).map((_, index) => (
              <LoadingCard key={index} />
            ))
          ) : filteredEmployees.length === 0 ? (
            <div className="col-span-full">
              <EmptyState />
            </div>
          ) : (
            filteredEmployees.map((employee) => (
              <EmployeeCard
                key={employee.id}
                employee={employee}
                onClick={() => handleEmployeeSelect(employee)}
              />
            ))
          )}
        </div>
      </div>

      {/* Blacklisted Modal */}
      {blacklistedEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6">
          <div className="w-full max-w-lg rounded-3xl bg-white p-8 shadow-2xl">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6">
          <div className="w-full max-w-lg rounded-3xl bg-white p-8 shadow-2xl">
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
    </div>
  );
};

export default EmployeeSelect;
