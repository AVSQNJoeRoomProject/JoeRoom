import * as React from "react";

import { cn } from "../../lib/utils";

const optionValue = (option) => (typeof option === "object" && option !== null ? option.value : option);
const optionLabel = (option) => (typeof option === "object" && option !== null ? option.label : option);

const SegmentedControl = React.forwardRef(
  ({ options = [], value, onValueChange, ariaLabel = "Choose an option", name, className, ...props }, ref) => {
    const buttonRefs = React.useRef([]);
    const selectedIndex = options.findIndex((option) => String(optionValue(option)) === String(value));
    const firstEnabledIndex = options.findIndex((option) => !(typeof option === "object" && option?.disabled));

    const choose = (index) => {
      const option = options[index];
      if (option == null || (typeof option === "object" && option.disabled)) return;
      onValueChange?.(optionValue(option));
    };

    const move = (event, currentIndex) => {
      let nextIndex;
      if (event.key === "Home") nextIndex = firstEnabledIndex;
      else if (event.key === "End") {
        nextIndex = [...options].reverse().findIndex((option) => !(typeof option === "object" && option?.disabled));
        nextIndex = nextIndex < 0 ? -1 : options.length - 1 - nextIndex;
      } else if (["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(event.key)) {
        const direction = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
        nextIndex = currentIndex;
        for (let step = 0; step < options.length; step += 1) {
          nextIndex = (nextIndex + direction + options.length) % options.length;
          if (!(typeof options[nextIndex] === "object" && options[nextIndex]?.disabled)) break;
        }
      } else return;

      if (nextIndex < 0) return;
      event.preventDefault();
      buttonRefs.current[nextIndex]?.focus();
      choose(nextIndex);
    };

    return (
      <div
        ref={ref}
        role="radiogroup"
        aria-label={ariaLabel}
        data-name={name || undefined}
        className={cn(
          "flex min-w-0 gap-1 rounded-control border border-border bg-muted/70 p-1",
          className,
        )}
        {...props}
      >
        {options.map((option, index) => {
          const optionData = typeof option === "object" && option !== null ? option : {};
          const resolvedValue = optionValue(option);
          const selected = String(resolvedValue) === String(value);
          const disabled = Boolean(optionData.disabled);

          return (
            <button
              key={`${String(resolvedValue)}-${index}`}
              ref={(node) => { buttonRefs.current[index] = node; }}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected || (selectedIndex < 0 && index === firstEnabledIndex) ? 0 : -1}
              disabled={disabled}
              data-value={resolvedValue}
              data-testid={optionData.testId || optionData["data-testid"]}
              onClick={() => choose(index)}
              onKeyDown={(event) => move(event, index)}
              className={cn(
                "min-h-14 min-w-0 flex-1 rounded-control px-3 py-2 text-sm font-semibold motion-standard focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
                selected
                  ? "bg-surface text-primary shadow-control"
                  : "text-muted-foreground hover:bg-surface/70 hover:text-ink",
                optionData.className,
              )}
            >
              {optionLabel(option)}
            </button>
          );
        })}
      </div>
    );
  },
);

SegmentedControl.displayName = "SegmentedControl";

export { SegmentedControl };
export default SegmentedControl;
