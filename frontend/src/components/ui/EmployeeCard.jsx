import React from "react";
import { ArrowRight } from "lucide-react";

const getAvatarColor = (name) => {
  const palettes = [
    "bg-emerald-600",
    "bg-sky-600",
    "bg-violet-600",
    "bg-rose-600",
    "bg-orange-600",
    "bg-cyan-600",
    "bg-indigo-600",
    "bg-teal-600",
  ];
  const hash = name.split("").reduce((total, character) => total + character.charCodeAt(0), 0);
  return palettes[Math.abs(hash) % palettes.length];
};

const getBalanceColor = (balance) => {
  if (balance < 0) return "text-blue-700";
  if (balance > 100) return "text-red-600";
  if (balance > 20) return "text-amber-600";
  return "text-emerald-700";
};

const getBalanceStatus = (balance) => {
  if (balance < 0) return { label: "In credit", className: "bg-blue-100 text-blue-700" };
  if (balance === 0) return { label: "Clear", className: "bg-emerald-100 text-emerald-700" };
  if (balance > 100) return { label: "Overdue", className: "bg-red-100 text-red-700" };
  return { label: "Balance owing", className: "bg-amber-100 text-amber-700" };
};

const EmployeeCard = ({ employee, onClick, recent = false }) => {
  const initials = `${employee.first_name?.[0] || ""}${employee.last_name?.[0] || ""}`.toUpperCase() || "?";
  const balanceStatus = getBalanceStatus(employee.balance);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group min-h-40 w-full rounded-2xl border bg-white p-4 text-left shadow-sm transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:shadow-md active:scale-[0.98] ${
        employee.blacklisted
          ? "border-red-300 bg-red-50"
          : "border-slate-200 hover:border-emerald-400"
      }`}
    >
      <div className="flex h-full flex-col">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {employee.photo ? (
              <img
                src={employee.photo}
                alt={employee.display_name}
                className="h-12 w-12 shrink-0 rounded-2xl object-cover ring-2 ring-white shadow-sm"
              />
            ) : (
              <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-base font-bold text-white ${getAvatarColor(employee.display_name)}`}>
                {initials}
              </div>
            )}

            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold text-slate-900 sm:text-xl" style={{ fontFamily: "Outfit" }}>
                {employee.display_name}
              </h2>
              <p className={`mt-1 truncate text-sm ${employee.blacklisted ? "font-medium text-red-700" : "text-slate-500"}`}>
                {employee.blacklisted ? "Account suspended - contact the committee" : "Tap to start an order"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end gap-1.5 text-right">
            {recent && !employee.blacklisted && <span className="rounded-full bg-indigo-100 px-2.5 py-1 text-xs font-semibold text-indigo-700">Recent</span>}
            <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${balanceStatus.className}`}>
              {employee.blacklisted ? "Suspended" : balanceStatus.label}
            </span>
            <p className={`text-lg font-bold sm:text-xl ${getBalanceColor(employee.balance)}`}>
              ${Math.abs(employee.balance).toFixed(2)}
            </p>
          </div>
        </div>

        <div className={`mt-auto flex items-center justify-between border-t pt-3 text-sm font-bold ${employee.blacklisted ? "border-red-200 text-red-700" : "border-slate-100 text-emerald-700"}`}>
          <span>{employee.blacklisted ? "View account message" : "Start order"}</span>
          <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-0.5" />
        </div>
      </div>
    </button>
  );
};

export default EmployeeCard;
