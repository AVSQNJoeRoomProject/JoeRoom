export const PIE_DAY_CATEGORY = "Pie Day";

/**
 * Pie Day is normally available on Tuesdays.  The server may override this
 * (for a committee preview or a delayed bake), so callers should prefer the
 * server's `active`/`enabled` value when it is present.
 */
export const isPieDayTuesday = (date = new Date()) => date.getDay() === 2;

const localCalendarDate = (value) => {
  if (value instanceof Date) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  if (typeof value === "string") {
    const isoDate = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoDate) return new Date(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3]));
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }
  return null;
};

const nextTuesdayAfter = (value) => {
  const date = localCalendarDate(value);
  if (!date) return null;
  const daysUntilTuesday = ((2 - date.getDay() + 7) % 7) || 7;
  date.setDate(date.getDate() + daysUntilTuesday);
  return date;
};

/**
 * The employee-screen setup entry is a Tuesday-only action when no event is
 * open. A finalized event suppresses setup until the following local Tuesday;
 * active and final-review events remain visible even when the laptop date is
 * outside Tuesday.
 */
export const pieDaySetupIsAvailable = (status, date = new Date()) => {
  // A failed/unknown status must never look like an empty Tuesday event: that
  // could invite a second setup while the completed event is still on record.
  if (status == null) return false;
  const lifecycle = String(status?.status || status?.event_status || status?.event?.status || "").toLowerCase();
  if (["active", "final_review"].includes(lifecycle)) return true;
  if (lifecycle === "finalized") {
    // Older status payloads may omit event_date but still include the UTC
    // completion timestamp.  Use it only as a calendar-date fallback so the
    // completed Tuesday never re-opens its setup action on the same day.
    const finalizedDate = status?.event_date
      || status?.event?.event_date
      || status?.date
      || status?.event?.date
      || status?.finalized_at
      || status?.event?.finalized_at;
    const nextTuesday = nextTuesdayAfter(finalizedDate);
    const today = localCalendarDate(date);
    return Boolean(nextTuesday && today && today >= nextTuesday);
  }
  return isPieDayTuesday(date);
};

export const pieDayIsActive = (status, date = new Date()) => {
  if (status == null) return false;
  if (typeof status === "boolean") return status;
  const lifecycle = status.status || status.event_status || status.event?.status;
  if (lifecycle) {
    const value = String(lifecycle).toLowerCase();
    if (["finalized", "cancelled", "not_started"].includes(value)) return false;
  }
  if (status.active != null) return Boolean(status.active);
  if (status.enabled != null) return Boolean(status.enabled);
  if (status.is_pie_day != null) return Boolean(status.is_pie_day);
  if (status.ordering_open != null) return Boolean(status.ordering_open);
  if (status.open != null) return Boolean(status.open);
  if (lifecycle) {
    const value = String(lifecycle).toLowerCase();
    return value === "not_started" ? false : ["started", "open", "ordering", "review", "review_ready", "active", "final_review"].includes(value);
  }
  return false;
};

/** The event can remain visible during committee review, but employees may
 * only submit or change an order while the lifecycle is exactly active. */
export const pieDayOrderingIsOpen = (status, date = new Date()) => {
  if (status == null) return false;
  if (typeof status === "boolean") return status;
  const lifecycle = String(status.status || status.event_status || status.event?.status || "").toLowerCase();
  if (lifecycle) return lifecycle === "active";
  if (status.ordering_open != null) return Boolean(status.ordering_open);
  if (status.open != null) return Boolean(status.open);
  return false;
};

export const money = (value) => Number(value || 0).toFixed(2);

export const bakeryItemId = (item) => item?.id || item?.bakery_item_id || item?.menu_item_id;

export const bakeryItemPrice = (item) => Number(
  item?.price ?? item?.sale_price ?? item?.unit_price ?? item?.price_at_time ?? 0,
);

export const bakeryItemName = (item) => item?.name || item?.item_name || item?.product_name || "Bakery item";

export const normalisePieDayItems = (items) => (Array.isArray(items) ? items : []).map((item) => ({
  ...item,
  id: bakeryItemId(item),
  name: bakeryItemName(item),
  price: bakeryItemPrice(item),
  available: item?.available !== false && item?.active !== false,
  active: item?.available !== false && item?.active !== false,
  max_quantity: null,
})).filter((item) => item.id != null);

export const pieDayOrderItems = (items, quantities) => Object.entries(quantities || {})
  .map(([id, quantity]) => ({
    bakery_item_id: id,
    menu_item_id: id,
    item_id: id,
    quantity: Number(quantity),
  }))
  .filter((item) => item.quantity > 0);

export const pieDayTotal = (items, quantities) => items.reduce(
  (total, item) => total + bakeryItemPrice(item) * Number(quantities?.[item.id] || 0),
  0,
);

export const orderQuantities = (order) => {
  const source = order?.items || order?.lines || order?.order_items || [];
  return source.reduce((result, line) => {
    const id = bakeryItemId(line) || line?.item_id;
    if (id != null) result[id] = Number(line.quantity || 0);
    return result;
  }, {});
};

/**
 * Bakery/menu edits are persisted by the API on the order status itself.
 * Older payloads sometimes omitted transient `affected` flags, so badges must
 * rely only on these durable lifecycle statuses.
 */
export const pieDayOrderNeedsAttention = (order) => ["needs_reconfirmation", "needs_update"]
  .includes(String(order?.status || "").toLowerCase());

export const pieDayOrderAttentionLabel = (order) => {
  const status = String(order?.status || "").toLowerCase();
  if (status === "needs_update") return "Update required";
  if (status === "needs_reconfirmation") return "Reconfirm";
  return "No changes";
};
