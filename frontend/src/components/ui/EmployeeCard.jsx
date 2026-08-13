import React from "react";
import { ArrowRight, CreditCard, LockKeyhole } from "lucide-react";

import StatusBadge from "./StatusBadge";

const AVATAR_PALETTES = [
  "bg-emerald-600",
  "bg-sky-600",
  "bg-violet-600",
  "bg-rose-600",
  "bg-orange-600",
  "bg-cyan-600",
  "bg-indigo-600",
  "bg-teal-600",
];

const getAvatarColor = (name) => {
  const hash = name.split("").reduce((total, character) => total + character.charCodeAt(0), 0);
  return AVATAR_PALETTES[Math.abs(hash) % AVATAR_PALETTES.length];
};

const formatAmount = (balance) => `$${Math.abs(balance).toFixed(2)}`;

const getBalanceStatus = (balance) => {
  if (balance < 0) {
    return {
      label: "In credit",
      variant: "credit",
      amountLabel: `${formatAmount(balance)} credit`,
      icon: CreditCard,
    };
  }

  if (balance === 0) {
    return {
      label: "Clear",
      variant: "success",
      amountLabel: "$0.00 clear",
    };
  }

  if (balance > 100) {
    return {
      label: "Overdue",
      variant: "overdue",
      amountLabel: `${formatAmount(balance)} overdue`,
    };
  }

  return {
    label: "Balance owing",
    variant: "warning",
    amountLabel: `${formatAmount(balance)} owing`,
  };
};

const EmployeeCard = ({ employee, onClick, recent = false }) => {
  const displayName = employee.display_name || `${employee.first_name || ""} ${employee.last_name || ""}`.trim() || "Employee";
  const initials = `${employee.first_name?.[0] || ""}${employee.last_name?.[0] || ""}`.toUpperCase() || "?";
  const balance = Number(employee.balance || 0);
  const balanceStatus = getBalanceStatus(balance);
  const isSuspended = Boolean(employee.blacklisted);
  const accessibleLabel = isSuspended
    ? `View account message for ${displayName}. Account suspended.`
    : `Start an order for ${displayName}. ${balanceStatus.amountLabel}.`;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={accessibleLabel}
      className={`group flex min-h-40 w-full flex-col rounded-panel border bg-surface p-4 text-left shadow-panel motion-standard hover:-translate-y-0.5 hover:shadow-floating active:scale-[0.985] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 sm:p-5 ${
        isSuspended
          ? "border-overdue/45 bg-overdue/5 hover:border-overdue"
          : "border-border hover:border-primary/60"
      }`}
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {employee.photo ? (
            <img
              src={employee.photo}
              alt={`${displayName} profile`}
              className="h-14 w-14 shrink-0 rounded-control object-cover ring-2 ring-surface shadow-control"
            />
          ) : (
            <div
              className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-control text-lg font-bold text-white shadow-control ${getAvatarColor(displayName)}`}
              aria-hidden="true"
            >
              {initials}
            </div>
          )}

          <div className="min-w-0">
            <h2 className="truncate text-app-h3 font-bold text-ink">
              {displayName}
            </h2>
            <p className={`mt-1 truncate text-sm font-medium sm:text-base ${isSuspended ? "text-overdue" : "text-muted-foreground"}`}>
              {isSuspended ? "Account suspended. Contact the committee." : "Ready to order"}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-2 text-right">
          {recent && !isSuspended ? <StatusBadge variant="primary">Recent</StatusBadge> : null}
          <StatusBadge variant={isSuspended ? "danger" : balanceStatus.variant}>
            {isSuspended ? "Suspended" : balanceStatus.label}
          </StatusBadge>
        </div>
      </div>

      <div className="mt-4 flex items-end justify-between gap-3 border-t border-border pt-3">
        <div>
          <span className="block text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            {isSuspended ? "Account status" : "Current balance"}
          </span>
          <span className={`money mt-1 block text-xl font-bold sm:text-2xl ${isSuspended ? "text-overdue" : balance < 0 ? "text-credit" : balance > 100 ? "text-overdue" : "text-ink"}`}>
            {isSuspended ? "Suspended" : balanceStatus.amountLabel}
          </span>
        </div>

        <span className={`flex min-h-12 items-center gap-2 rounded-control px-3 text-sm font-bold motion-color ${isSuspended ? "bg-overdue text-overdue-foreground" : "bg-primary text-primary-foreground"}`}>
          {isSuspended ? <LockKeyhole className="h-4 w-4" aria-hidden="true" /> : <ArrowRight className="h-4 w-4 motion-transform group-hover:translate-x-0.5" aria-hidden="true" />}
          <span>{isSuspended ? "View message" : "Start order"}</span>
        </span>
      </div>
    </button>
  );
};

export default EmployeeCard;
