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

const calculateGregorianEasterSunday = (year) => {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;

  return new Date(year, month - 1, day);
};

const isEasterLongWeekend = (date) => {
  const year = date.getFullYear();
  const easterSunday = calculateGregorianEasterSunday(year);
  const goodFriday = new Date(
    year,
    easterSunday.getMonth(),
    easterSunday.getDate() - 2,
  );
  const easterMonday = new Date(
    year,
    easterSunday.getMonth(),
    easterSunday.getDate() + 1,
  );
  const localDate = new Date(year, date.getMonth(), date.getDate());

  return localDate >= goodFriday && localDate <= easterMonday;
};

export const resolveSeasonalTheme = (mode, date = new Date()) => {
  if (mode && mode !== "auto") return mode;
  if (isEasterLongWeekend(date)) return "easter";
  return AUTO_THEME_BY_MONTH[date.getMonth() + 1] || "standard";
};
