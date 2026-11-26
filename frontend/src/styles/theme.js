export const COLORS = Object.freeze({
  ink: "#10213A",
  canvas: "#F6F2FA",
  surface: "#FFFCF7",
  primary: "#2255E6",
  credit: "#0077A3",
  overdue: "#BE184A",
  success: "#007A52",
  warning: "#9B4900",
  shout: "#007A80",
  pieDay: "#A6185B",
});

export const FEATURE_COLORS = Object.freeze({
  catalog: "#7341CA",
  people: "#C4377E",
  inventory: "#007E6C",
  finance: "#5B40C4",
  reports: "#0074A4",
  settings: "#566075",
});

export const CHART_COLORS = Object.freeze([
  COLORS.primary,
  FEATURE_COLORS.inventory,
  FEATURE_COLORS.catalog,
  COLORS.warning,
  COLORS.overdue,
]);

export const BRAND = Object.freeze({
  primary: "text-primary",
  credit: "text-credit",
  success: "text-success",
  warning: "text-warning",
  overdue: "text-overdue",
  danger: "text-overdue",
});

export const UI_TOKENS = Object.freeze({
  panelRadius: "18px",
  controlRadius: "14px",
  statusRadius: "999px",
  controlMinHeight: "56px",
  focusRingWidth: "3px",
  motion: Object.freeze({
    fast: "180ms",
    standard: "200ms",
    slow: "220ms",
  }),
});

const AUTO_THEME_BY_MONTH = Object.freeze({
  1: "christmas",
  6: "matariki",
  7: "matariki",
  10: "halloween",
  12: "christmas",
});

export const resolveSeasonalTheme = (mode, date = new Date()) => {
  if (mode && mode !== "auto") return mode;
  return AUTO_THEME_BY_MONTH[date.getMonth() + 1] || "standard";
};
