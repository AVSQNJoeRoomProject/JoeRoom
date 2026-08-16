import * as React from "react";
import { AlertTriangle, Inbox, LoaderCircle } from "lucide-react";

import { cn } from "../../lib/utils";
import { Button } from "./button";

const variantConfig = Object.freeze({
  loading: {
    icon: LoaderCircle,
    iconClassName: "bg-primary/10 text-primary",
    iconProps: { className: "h-7 w-7 animate-spin" },
  },
  error: {
    icon: AlertTriangle,
    iconClassName: "bg-overdue/10 text-overdue",
    iconProps: { className: "h-7 w-7" },
  },
  empty: {
    icon: Inbox,
    iconClassName: "bg-muted text-muted-foreground",
    iconProps: { className: "h-7 w-7" },
  },
});

const StatePanel = React.forwardRef(
  (
    {
      variant = "empty",
      title,
      description,
      action,
      actionLabel,
      onAction,
      className,
      ...props
    },
    ref,
  ) => {
    const presentation = variantConfig[variant] || variantConfig.empty;
    const Icon = presentation.icon;
    const resolvedAction = action || (
      actionLabel && onAction ? (
        <Button type="button" variant="outline" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null
    );

    return (
      <section
        ref={ref}
        role={variant === "error" ? "alert" : "status"}
        aria-busy={variant === "loading" || undefined}
        data-state={variant}
        className={cn(
          "flex min-h-52 flex-col items-center justify-center rounded-panel border border-border bg-surface p-6 text-center shadow-panel",
          className,
        )}
        {...props}
      >
        <span
          className={cn(
            "flex h-14 w-14 items-center justify-center rounded-control",
            presentation.iconClassName,
          )}
        >
          <Icon aria-hidden="true" {...presentation.iconProps} />
        </span>
        {title ? <h2 className="mt-4 text-app-h3 font-semibold text-ink">{title}</h2> : null}
        {description ? <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">{description}</p> : null}
        {resolvedAction ? <div className="mt-5">{resolvedAction}</div> : null}
      </section>
    );
  },
);

StatePanel.displayName = "StatePanel";

export { StatePanel, variantConfig as statePanelVariantConfig };
export default StatePanel;
