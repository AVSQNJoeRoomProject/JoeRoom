const clamp = (value, min, max) => {
  if (typeof min === "number" && value < min) return min;
  if (typeof max === "number" && value > max) return max;
  return value;
};

const stepValue = (value, direction, step, min, max) => {
  const current = Number.parseFloat(value);
  const startingValue = Number.isFinite(current) ? current : (min ?? 0);
  const next = clamp(startingValue + (direction * step), min, max);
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
  ...inputProps
}) => (
  <div className={`flex items-stretch gap-2 ${className}`}>
    <button
      type="button"
      aria-label={`Decrease ${ariaLabel}`}
      onClick={() => onChange(stepValue(value, -1, step, min, max))}
      className="h-12 w-12 shrink-0 rounded-xl border-2 border-slate-300 text-2xl font-bold text-slate-700 transition hover:border-emerald-500 hover:bg-emerald-50 active:scale-95"
    >
      −
    </button>
    <input
      {...inputProps}
      aria-label={ariaLabel}
      type="text"
      inputMode={allowDecimal ? "decimal" : "numeric"}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="min-w-0 flex-1 rounded-xl border-2 border-slate-300 px-4 text-xl font-semibold outline-none transition focus:border-emerald-500"
    />
    <button
      type="button"
      aria-label={`Increase ${ariaLabel}`}
      onClick={() => onChange(stepValue(value, 1, step, min, max))}
      className="h-12 w-12 shrink-0 rounded-xl border-2 border-slate-300 text-2xl font-bold text-slate-700 transition hover:border-emerald-500 hover:bg-emerald-50 active:scale-95"
    >
      +
    </button>
  </div>
);

export default TouchNumberInput;
