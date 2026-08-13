import * as React from "react";

import { cn } from "../../lib/utils";

const Input = React.forwardRef(({ className, type, ...props }, ref) => {
  const compactType = ["checkbox", "radio", "range"].includes(type);

  return (
    <input
      type={type}
      className={cn(
        compactType
          ? "select-text rounded-control border border-input accent-primary focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
          : "flex min-h-14 w-full select-text rounded-control border border-input bg-surface px-4 py-2 text-base text-ink shadow-control motion-standard placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:opacity-70 file:border-0 file:bg-transparent file:font-medium file:text-foreground",
        className,
      )}
      ref={ref}
      {...props}
    />
  );
});
Input.displayName = "Input";

export { Input };
