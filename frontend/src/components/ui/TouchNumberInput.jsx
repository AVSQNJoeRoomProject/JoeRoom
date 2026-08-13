const clamp = (value, min, max) => {
  if (typeof min === "number" && value < min) return min;
  if (typeof max === "number" && value > max) return max;
  return value;
};

const stepValue = (value, direction, step, min, max) => {
  const current = Number.parseFloat(value);
  const startingValue = Number.isFinite(current) ? current : (min ?? 0);
  const next = clamp(startingValue + direction * step, min, max);
  return String(Math.round(next * 100000) / 100000);
};

const TouchNumberInput = ({
  value,
  onChange,
  step = 1,
  min,
  max,
  allowDecimal = false,
  ariaLabel,
  className = "",
  disabled = false,
  onKeyDown,
  ...inputProps
}) => {
  const handleStep = (direction) => {
    if (disabled) return;
    onChange(stepValue(value, direction, step, min, max));
  };

  const handleKeyDown = (event) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;

    if (event.key === "ArrowUp") {
      event.preventDefault();
      handleStep(1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      handleStep(-1);
    }
  };

  return (
    <div className={`flex items-stretch gap-2 ${className}`}>
      <button
        type="button"
        aria-label={`Decrease ${ariaLabel}`}
        disabled={disabled}
        onClick={() => handleStep(-1)}
        className="min-h-14 w-14 shrink-0 rounded-control border border-input bg-surface text-2xl font-bold text-ink shadow-control motion-standard active:scale-[0.985] hover:border-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
      >
        −
      </button>
      <input
        {...inputProps}
        aria-label={ariaLabel}
        disabled={disabled}
        type="text"
        inputMode={allowDecimal ? "decimal" : "numeric"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={handleKeyDown}
        className="min-h-14 min-w-0 flex-1 select-text rounded-control border border-input bg-surface px-4 text-xl font-semibold text-ink shadow-control motion-color focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:opacity-70"
      />
      <button
        type="button"
        aria-label={`Increase ${ariaLabel}`}
        disabled={disabled}
        onClick={() => handleStep(1)}
        className="min-h-14 w-14 shrink-0 rounded-control border border-input bg-surface text-2xl font-bold text-ink shadow-control motion-standard active:scale-[0.985] hover:border-primary hover:bg-accent focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/40 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
      >
        +
      </button>
    </div>
  );
};

export default TouchNumberInput;
