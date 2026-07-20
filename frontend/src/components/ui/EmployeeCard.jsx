import React from "react";

const getAvatarColor = (name) => {
  const palettes = [
    "from-emerald-400 to-emerald-600",
    "from-blue-400 to-blue-600",
    "from-purple-400 to-purple-600",
    "from-pink-400 to-pink-600",
    "from-orange-400 to-orange-600",
    "from-cyan-400 to-cyan-600",
    "from-indigo-400 to-indigo-600",
    "from-teal-400 to-teal-600",
  ];
  const hash = name.split("").reduce((total, character) => total + character.charCodeAt(0), 0);
  return palettes[Math.abs(hash) % palettes.length];
};

const getBalanceColor = (balance) => {
  if (balance > 100) return "text-red-600";
  if (balance > 20) return "text-amber-500";
  return "text-emerald-600";
};

const getBalanceStatus = (balance) => {
  if (balance < 0) return { label: "In Credit", className: "bg-blue-100 text-blue-700" };
  if (balance === 0) return { label: "Clear", className: "bg-emerald-100 text-emerald-700" };
  if (balance > 100) return { label: "Overdue", className: "bg-red-100 text-red-700" };
  return { label: "Owes", className: "bg-amber-100 text-amber-700" };
};

const EmployeeCard = ({ employee, onClick, recent = false }) => {
  const initials = `${employee.first_name?.[0] || ""}${employee.last_name?.[0] || ""}`.toUpperCase() || "?";
  const balanceStatus = getBalanceStatus(employee.balance);

  return (
    <button
      type="button"
      onClick={onClick}
      className={`group w-full rounded-2xl border bg-gradient-to-br from-white via-white to-slate-50 p-3 text-left shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md active:scale-95 sm:p-4 ${
        employee.blacklisted
          ? "border-red-300 bg-red-50 opacity-80"
          : "border-slate-200 hover:border-emerald-400 hover:from-emerald-50 hover:via-white hover:to-white"
      }`}
    >
      <div className="flex h-full flex-col justify-between">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <div className="relative shrink-0">
              <div className={`absolute inset-0 rounded-full bg-gradient-to-br ${getAvatarColor(employee.display_name)} opacity-30 blur-md transition-all duration-300 group-hover:scale-125 group-hover:opacity-60`} />
              {employee.photo ? (
                <img src={employee.photo} alt={employee.display_name} className="relative h-12 w-12 rounded-full object-cover ring-2 ring-white transition-all duration-300 group-hover:scale-110" />
              ) : (
                <div className={`relative flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br ${getAvatarColor(employee.display_name)} text-lg font-bold text-white ring-2 ring-white transition-all duration-300 group-hover:scale-110`}>
                  {initials}
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1">
              <h2 className="truncate text-lg font-bold text-slate-900 sm:text-xl" style={{ fontFamily: "Outfit" }}>{employee.display_name}</h2>
              <p className="truncate text-sm text-slate-500">{employee.blacklisted ? "Account suspended — contact the committee" : "Tap to start an order"}</p>
              {employee.blacklisted && <span className="mt-2 inline-flex rounded-full bg-red-100 px-2.5 py-1 text-xs font-semibold uppercase tracking-wide text-red-700">Suspended</span>}
            </div>
          </div>

          <div className="flex w-24 shrink-0 flex-col items-end gap-1 text-right">
            {recent && !employee.blacklisted && <span className="rounded-full bg-indigo-100 px-2.5 py-1 text-xs font-semibold text-indigo-700">Recent</span>}
            <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${balanceStatus.className}`}>{balanceStatus.label}</span>
            <p className={`text-lg font-bold sm:text-xl ${getBalanceColor(employee.balance)}`}>${Math.abs(employee.balance).toFixed(2)}</p>
          </div>
        </div>

        {!employee.blacklisted && <div className="mt-4 rounded-full bg-emerald-100 px-3 py-1 text-center text-sm font-semibold text-emerald-700 transition-all duration-300 group-hover:translate-x-1 group-hover:bg-emerald-600 group-hover:text-white">Select</div>}
      </div>
    </button>
  );
};

export default EmployeeCard;
