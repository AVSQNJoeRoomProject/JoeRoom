import * as React from "react";
import { Check, ChevronsUpDown } from "lucide-react";

import { cn } from "../../lib/utils";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "./command";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

const defaultOptionValue = (option) => (
  typeof option === "object" && option !== null && "value" in option ? option.value : option
);
const defaultOptionLabel = (option) => (
  typeof option === "object" && option !== null && "label" in option ? option.label : String(defaultOptionValue(option) ?? "")
);
const defaultOptionKeywords = (option) => `${defaultOptionLabel(option)} ${defaultOptionValue(option) ?? ""}`;

const SearchableSelect = React.forwardRef(
  (
    {
      options = [],
      value,
      onValueChange,
      label,
      ariaLabel,
      placeholder = "Choose an option",
      searchPlaceholder = "Search options",
      emptyMessage = "No matching options.",
      getOptionValue = defaultOptionValue,
      getOptionLabel = defaultOptionLabel,
      getOptionKeywords = defaultOptionKeywords,
      open: controlledOpen,
      onOpenChange,
      disabled = false,
      triggerClassName,
      className,
      id,
      ...props
    },
    ref,
  ) => {
    const generatedId = React.useId();
    const triggerId = id || `${generatedId}-trigger`;
    const labelId = `${generatedId}-label`;
    const [internalOpen, setInternalOpen] = React.useState(false);
    const [query, setQuery] = React.useState("");
    const isControlled = controlledOpen !== undefined;
    const isOpen = isControlled ? controlledOpen : internalOpen;

    const setOpen = (nextOpen) => {
      if (!isControlled) setInternalOpen(nextOpen);
      onOpenChange?.(nextOpen);
      if (!nextOpen) setQuery("");
    };

    React.useEffect(() => {
      if (!isOpen) setQuery("");
    }, [isOpen]);

    const normalizedOptions = options.map((option, index) => ({
      option,
      index,
      value: getOptionValue(option),
      label: getOptionLabel(option),
      keywords: String(getOptionKeywords(option) ?? ""),
      disabled: Boolean(typeof option === "object" && option?.disabled),
    }));
    const selectedOption = normalizedOptions.find((option) => String(option.value) === String(value));
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const visibleOptions = normalizedQuery
      ? normalizedOptions.filter((option) => `${option.keywords} ${String(option.label)}`.toLocaleLowerCase().includes(normalizedQuery))
      : normalizedOptions;

    const selectOption = (option) => {
      if (option.disabled) return;
      onValueChange?.(option.value);
      setOpen(false);
    };

    return (
      <div ref={ref} className={cn("min-w-0", className)} {...props}>
        {label ? (
          <label id={labelId} htmlFor={triggerId} className="mb-2 block text-app-sm font-semibold text-muted-foreground">
            {label}
          </label>
        ) : null}
        <Popover open={isOpen} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              id={triggerId}
              type="button"
              aria-haspopup="dialog"
              aria-label={ariaLabel || (typeof label === "string" ? label : undefined)}
              aria-labelledby={!ariaLabel && label ? labelId : undefined}
              aria-expanded={isOpen}
              disabled={disabled}
              className={cn(
                "flex min-h-14 w-full items-center justify-between gap-3 rounded-control border border-input bg-surface px-4 text-left text-base text-ink shadow-control motion-standard active:scale-[0.985] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60",
                triggerClassName,
              )}
            >
              <span className={cn("min-w-0 flex-1 truncate", !selectedOption && "text-muted-foreground")}>
                {selectedOption ? selectedOption.label : placeholder}
              </span>
              <ChevronsUpDown className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          </PopoverTrigger>
          <PopoverContent
            align="start"
            sideOffset={6}
            data-overlay="true"
            className="z-dropdown w-[var(--radix-popover-trigger-width)] min-w-[16rem] overflow-hidden rounded-panel border-border p-0 shadow-floating"
          >
            <Command shouldFilter={false}>
              <CommandInput
                autoFocus
                value={query}
                onValueChange={setQuery}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="h-14 text-base"
              />
              <CommandList className="max-h-[min(22rem,55dvh)] p-1">
                <CommandEmpty>{emptyMessage}</CommandEmpty>
                {visibleOptions.map((option) => {
                  const selected = String(option.value) === String(value);
                  return (
                    <CommandItem
                      key={`${String(option.value)}-${option.index}`}
                      value={`${option.keywords} ${String(option.value)} ${option.index}`}
                      disabled={option.disabled}
                      onSelect={() => selectOption(option)}
                      className="min-h-14 rounded-control px-3 py-3 text-base"
                    >
                      <Check
                        className={cn("h-5 w-5 shrink-0 text-primary", selected ? "opacity-100" : "opacity-0")}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">{option.label}</span>
                    </CommandItem>
                  );
                })}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
      </div>
    );
  },
);

SearchableSelect.displayName = "SearchableSelect";

export { SearchableSelect };
export default SearchableSelect;
