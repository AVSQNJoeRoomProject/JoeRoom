import { cn } from "../../lib/utils";

const SKELETON_VARIANTS = {
  block: "min-h-14 rounded-control",
  text: "h-4 rounded-md",
  title: "h-7 rounded-md",
  avatar: "h-14 w-14 rounded-full",
};

function Skeleton({ className, variant = "block", ...props }) {
  return (
    <div
      aria-hidden="true"
      data-slot="skeleton"
      className={cn(
        "animate-pulse bg-primary/10 motion-opacity",
        SKELETON_VARIANTS[variant] || SKELETON_VARIANTS.block,
        className,
      )}
      {...props}
    />
  );
}

export { Skeleton, SKELETON_VARIANTS };
