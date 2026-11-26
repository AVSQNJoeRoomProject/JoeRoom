import * as React from "react";

import { cn } from "../../lib/utils";

const variantClasses = Object.freeze({
  primary: "border-primary/20 bg-primary/10 text-primary",
  success: "border-success/20 bg-success/10 text-success",
  warning: "border-warning/20 bg-warning/10 text-warning",
  danger: "border-overdue/20 bg-overdue/10 text-overdue",
  overdue: "border-overdue/20 bg-overdue/10 text-overdue",
  neutral: "border-border bg-muted text-muted-foreground",
  credit: "border-credit/20 bg-credit/10 text-credit",
  shout: "border-shout/20 bg-shout/10 text-shout",
  pieDay: "border-pie-day/20 bg-pie-day/10 text-pie-day",
});

const StatusBadge = React.forwardRef(
  ({ className, variant = "neutral", icon, children, ...props }, ref) => (
    <span
      ref={ref}
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-status border px-3 py-1 text-app-xs font-semibold [&_svg]:size-3.5 [&_svg]:shrink-0",
        variantClasses[variant] || variantClasses.neutral,
        className,
      )}
      data-status={variant}
      {...props}
    >
      {icon}
      {children}
    </span>
  ),
);

StatusBadge.displayName = "StatusBadge";

export { StatusBadge, variantClasses as statusBadgeVariantClasses };
export default StatusBadge;
