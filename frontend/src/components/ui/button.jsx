import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { LoaderCircle } from "lucide-react";
import { cva } from "class-variance-authority";

import { cn } from "../../lib/utils";

const buttonVariants = cva(
  "inline-flex min-h-14 items-center justify-center gap-2 whitespace-nowrap rounded-control text-sm font-semibold motion-standard active:scale-[0.985] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-control hover:bg-primary/90",
        primary:
          "bg-primary text-primary-foreground shadow-control hover:bg-primary/90",
        destructive:
          "bg-destructive text-destructive-foreground shadow-control hover:bg-destructive/90",
        outline:
          "border border-input bg-surface text-ink shadow-control hover:border-primary hover:bg-accent hover:text-accent-foreground",
        secondary:
          "bg-secondary text-secondary-foreground shadow-control hover:bg-secondary/80",
        shout:
          "bg-shout text-shout-foreground shadow-[0_4px_10px_rgb(var(--shout)_/_0.18)] hover:bg-shout/90 hover:shadow-[0_6px_14px_rgb(var(--shout)_/_0.24)] focus-visible:ring-shout/40 active:shadow-none",
        pieDay:
          "bg-pie-day text-pie-day-foreground shadow-[0_4px_10px_rgb(var(--pie-day)_/_0.18)] hover:bg-pie-day/90 hover:shadow-[0_6px_14px_rgb(var(--pie-day)_/_0.24)] focus-visible:ring-pie-day/40 active:shadow-none",
        ghost: "text-ink hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-14 px-4",
        sm: "h-14 rounded-control px-3 text-sm",
        lg: "h-16 rounded-control px-8",
        icon: "h-14 w-14 px-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

const Button = React.forwardRef(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      loading = false,
      loadingLabel = "Loading...",
      disabled = false,
      children,
      onClick,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : "button";
    const isDisabled = disabled || loading;
    const handleClick = (event) => {
      if (isDisabled) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      onClick?.(event);
    };

    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
        aria-busy={loading || undefined}
        aria-disabled={isDisabled || undefined}
        data-loading={loading || undefined}
        disabled={asChild ? undefined : isDisabled}
        onClick={handleClick}
      >
        {loading ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : null}
        {loading ? loadingLabel : children}
      </Comp>
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
