/*
 * Read-only Pie Day report adapter.
 *
 * `/api/pie-day/history` deliberately keeps compatibility aliases because
 * finalized records created by older JoeRoom versions used different names
 * for snapshots and line totals.  Reports should consume this pure adapter so
 * those aliases are handled in one place and no report mutates API data.
 */

const firstDefined = (...values) => values.find((value) => value !== undefined && value !== null && value !== "");

const numberOr = (value, fallback = 0) => {
  if (value === undefined || value === null || value === "") return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const moneyNumber = (value, fallback = 0) => {
  const number = numberOr(value, fallback);
  return Math.round((number + Number.EPSILON) * 100) / 100;
};

const dateOnly = (value) => {
  if (!value) return "";
  if (typeof value === "string") {
    const isoMatch = value.match(/\d{4}-\d{2}-\d{2}/);
    if (isoMatch) return isoMatch[0];
  }
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toISOString().slice(0, 10);
};

const itemId = (line) => firstDefined(
  line?.menu_item_id,
  line?.bakery_item_id,
  line?.item_id,
  line?.id,
);

const itemName = (line) => firstDefined(
  line?.menu_item_name,
  line?.item_name,
  line?.product_name,
  line?.label,
  line?.title,
  line?.name,
  "Pie Day item",
);

const lineQuantity = (line) => numberOr(firstDefined(line?.quantity, line?.qty, line?.count, line?.units, line?.quantity_ordered), 0);

const lineUnitPrice = (line, quantity = lineQuantity(line)) => {
  const explicit = firstDefined(line?.unit_price, line?.price_at_time, line?.sale_price, line?.price);
  if (explicit !== undefined) return moneyNumber(explicit);
  const value = firstDefined(line?.line_total, line?.line_value, line?.total, line?.value);
  return quantity ? moneyNumber(numberOr(value) / quantity) : 0;
};

const lineValue = (line, quantity = lineQuantity(line), unitPrice = lineUnitPrice(line, quantity)) => {
  const explicit = firstDefined(line?.line_total, line?.line_value, line?.total, line?.value);
  return moneyNumber(explicit === undefined ? quantity * unitPrice : explicit);
};

/** Normalize one order line while retaining the original fields for callers. */
export const normalisePieDayLine = (line = {}) => {
  const quantity = lineQuantity(line);
  const unitPrice = lineUnitPrice(line, quantity);
  const value = lineValue(line, quantity, unitPrice);
  const id = itemId(line);
  const name = itemName(line);
  return {
    ...line,
    ...(id !== undefined ? { menu_item_id: id, item_id: id } : {}),
    menu_item_name: name,
    item_name: name,
    quantity,
    unit_price: unitPrice,
    price_at_time: moneyNumber(firstDefined(line?.price_at_time, unitPrice)),
    line_total: value,
    value,
    total: value,
  };
};

const sourceLines = (order = {}) => {
  if (Array.isArray(order.current_lines)) return order.current_lines;
  if (Array.isArray(order.currentLines)) return order.currentLines;
  if (Array.isArray(order.effective_lines)) return order.effective_lines;
  if (Array.isArray(order.effectiveLines)) return order.effectiveLines;
  if (Array.isArray(order.lines)) return order.lines;
  if (Array.isArray(order.items)) return order.items;
  if (Array.isArray(order.order_items)) return order.order_items;
  if (Array.isArray(order.orderLines)) return order.orderLines;
  return [];
};

/** Return corrected lines when present, falling back to legacy item arrays. */
export const effectivePieDayLines = (order = {}) => {
  const direct = sourceLines(order);
  if (Array.isArray(order.current_lines) || Array.isArray(order.currentLines) || Array.isArray(order.effective_lines) || Array.isArray(order.effectiveLines)) {
    return direct.map(normalisePieDayLine);
  }
  const adjustments = [
    ...(Array.isArray(order.adjustments) ? order.adjustments : []),
    ...(Array.isArray(order.ledger) ? order.ledger : []),
  ].filter((entry) => String(entry?.entry_type || entry?.type || "").toLowerCase() === "adjustment" && Array.isArray(entry.lines));
  const latest = adjustments[adjustments.length - 1];
  return (latest?.lines || direct).map(normalisePieDayLine);
};

const originalLines = (order = {}) => {
  const source = Array.isArray(order.original_lines)
    ? order.original_lines
    : (Array.isArray(order.items) ? order.items : (Array.isArray(order.order_items) ? order.order_items : sourceLines(order)));
  return source.map(normalisePieDayLine);
};

/** Normalize an individual snapshot, including the effective corrected total. */
export const normalisePieDayOrder = (order = {}) => {
  const currentLines = effectivePieDayLines(order);
  const frozenLines = originalLines(order);
  const calculatedCurrent = moneyNumber(currentLines.reduce((sum, line) => sum + line.value, 0));
  const calculatedOriginal = moneyNumber(frozenLines.reduce((sum, line) => sum + line.value, 0));
  const hasExplicitEffectiveLines = [order.current_lines, order.currentLines, order.effective_lines, order.effectiveLines]
    .some((lines) => Array.isArray(lines))
    || (Array.isArray(order.adjustments) && order.adjustments.some((entry) => Array.isArray(entry?.lines)))
    || (Array.isArray(order.ledger) && order.ledger.some((entry) => Array.isArray(entry?.lines)));
  const originalTotal = moneyNumber(firstDefined(
    order.original_total,
    order.total_amount,
    order.total,
    order.amount,
    calculatedOriginal,
  ));
  const currentTotal = moneyNumber(firstDefined(
    order.net_total,
    order.current_total,
    order.effective_total,
    hasExplicitEffectiveLines ? calculatedCurrent : firstDefined(order.total_amount, order.total, order.amount, calculatedCurrent),
  ));
  const employeeName = firstDefined(
    order.employee_name,
    order.employee?.display_name,
    order.display_name,
    "Employee",
  );
  return {
    ...order,
    employee_name: employeeName,
    original_lines: frozenLines,
    current_lines: currentLines,
    // `lines` and `items` are report-facing aliases.  Both point at the
    // effective state so old consumers cannot accidentally show a stale line.
    lines: currentLines,
    items: currentLines,
    original_total: originalTotal,
    current_total: currentTotal,
    net_total: currentTotal,
    total_value: currentTotal,
    value: currentTotal,
  };
};

const normaliseItemTotal = (row = {}) => {
  const quantity = lineQuantity(row);
  const unitPrice = lineUnitPrice(row, quantity);
  const value = lineValue(row, quantity, unitPrice);
  const id = itemId(row);
  const name = itemName(row);
  return {
    ...row,
    ...(id !== undefined ? { item_id: id, menu_item_id: id } : {}),
    item_name: name,
    menu_item_name: name,
    quantity,
    unit_price: unitPrice,
    value,
    total: value,
    line_total: value,
  };
};

const aggregateEffectiveItems = (orders, fallbackRows = []) => {
  const rows = new Map();
  const keyFor = (line) => String(itemId(line) ?? itemName(line));
  const add = (line) => {
    const key = keyFor(line);
    const current = rows.get(key) || {
      item_id: itemId(line),
      menu_item_id: itemId(line),
      item_name: itemName(line),
      menu_item_name: itemName(line),
      quantity: 0,
      value: 0,
      total: 0,
    };
    current.quantity += lineQuantity(line);
    current.value = moneyNumber(current.value + lineValue(line));
    current.total = current.value;
    rows.set(key, current);
  };
  orders.forEach((order) => effectivePieDayLines(order).forEach(add));
  if (!rows.size) fallbackRows.map(normaliseItemTotal).forEach((row) => {
    const key = keyFor(row);
    rows.set(key, {
      ...row,
      value: moneyNumber(row.value),
      total: moneyNumber(row.value),
    });
  });
  return [...rows.values()].map((row) => ({
    ...row,
    unit_price: row.quantity ? moneyNumber(row.value / row.quantity) : 0,
    line_total: row.value,
  }));
};

const normaliseEmployeeTotal = (row = {}) => {
  const total = moneyNumber(firstDefined(row.total, row.amount, row.value, row.employee_total));
  return {
    ...row,
    employee_name: firstDefined(row.employee_name, row.display_name, row.name, "Employee"),
    total,
    value: total,
  };
};

const aggregateEmployees = (orders, fallbackRows = []) => {
  if (!orders.length) return fallbackRows.map(normaliseEmployeeTotal);
  const rows = new Map();
  orders.forEach((order) => {
    const key = String(firstDefined(order.employee_id, order.employee_name, order.display_name, "employee"));
    const existing = rows.get(key) || {
      employee_id: order.employee_id,
      employee_name: order.employee_name,
      total: 0,
      value: 0,
    };
    existing.total = moneyNumber(existing.total + numberOr(order.current_total));
    existing.value = existing.total;
    rows.set(key, existing);
  });
  return [...rows.values()];
};

const ledgerType = (entry) => String(entry?.entry_type || entry?.type || entry?.kind || "").toLowerCase();

const normaliseLedger = (entries) => (Array.isArray(entries) ? entries : []).map((entry = {}) => {
  const entryType = ledgerType(entry);
  let amount = moneyNumber(entry.amount);
  // Some pre-snapshot records stored refund/credit amounts as positive
  // values.  Normalize those legacy rows to the signed ledger convention.
  if ((entryType.includes("refund") || entryType === "credit") && amount > 0) amount = -amount;
  return { ...entry, entry_type: entryType, amount };
});

const genericRefundRecords = (record, ledger) => {
  const values = [];
  [record?.refund_records, record?.refund_history, record?.refund_entries].forEach((collection) => {
    if (Array.isArray(collection)) values.push(...collection);
    else if (collection && typeof collection === "object") values.push(collection);
  });
  if (Array.isArray(record?.refunds)) values.push(...record.refunds);
  else if (record?.refunds && typeof record.refunds === "object") values.push(record.refunds);
  if (record?.refund && typeof record.refund === "object") values.push(record.refund);
  const seen = new Set();
  const normalized = values.map((refund = {}, index) => {
    const id = firstDefined(refund.id, refund.ledger_entry_id, refund.original_ledger_entry_id, `${index}`);
    if (seen.has(String(id))) return null;
    seen.add(String(id));
    return {
      ...refund,
      id,
      amount: Math.abs(moneyNumber(firstDefined(refund.amount, refund.value, refund.total))),
      reason: firstDefined(refund.reason, refund.note, ""),
      created_at: firstDefined(refund.created_at, refund.date, ""),
    };
  }).filter(Boolean).filter((refund) => refund.amount > 0);
  if (normalized.length) return normalized;
  // A legacy record may only retain signed refund ledger rows.  Keep them as
  // generic refund records for the report without changing the ledger itself.
  return ledger.filter((entry) => ledgerType(entry).includes("refund") || ledgerType(entry) === "credit").map((entry) => ({
    ...entry,
    amount: Math.abs(moneyNumber(entry.amount)),
    reason: entry.reason || "",
  }));
};

const sum = (rows) => moneyNumber(rows.reduce((total, row) => total + numberOr(row), 0));

const calculateLedgerTotals = (record, ledger, refundRecords) => {
  const charges = ledger.filter((entry) => ledgerType(entry) === "charge");
  const refunds = ledger.filter((entry) => ledgerType(entry).includes("refund") || ledgerType(entry) === "credit");
  const adjustments = ledger.filter((entry) => ledgerType(entry) === "adjustment");
  const hasLedger = ledger.length > 0;
  const grossSales = hasLedger && charges.length
    ? sum(charges.map((entry) => Math.abs(entry.amount)))
    : moneyNumber(firstDefined(record?.gross_sales, record?.gross_total, record?.aggregate_snapshot?.gross_total, record?.total, 0));
  const adjustmentCharges = hasLedger
    ? sum(adjustments.filter((entry) => entry.amount > 0).map((entry) => entry.amount))
    : moneyNumber(firstDefined(record?.adjustment_charges, 0));
  const adjustmentCredits = hasLedger
    ? sum(adjustments.filter((entry) => entry.amount < 0).map((entry) => Math.abs(entry.amount)))
    : moneyNumber(firstDefined(record?.adjustment_credits, 0));
  const numericRefund = Math.abs(moneyNumber(record?.refunds));
  const refundAmount = hasLedger && refunds.length
    ? sum(refunds.map((entry) => Math.abs(entry.amount)))
    : (hasLedger && adjustments.length
      ? (refundRecords.length ? sum(refundRecords.map((refund) => refund.amount)) : Math.max(0, moneyNumber(numericRefund - adjustmentCredits)))
      : (Array.isArray(record?.refunds) || refundRecords.length
        ? sum(refundRecords.map((refund) => refund.amount))
        : numericRefund));
  const hasLegacyRefundSignal = (
    (!Array.isArray(record?.refunds) && record?.refunds !== undefined && record?.refunds !== null && record?.refunds !== "")
    || refundRecords.length > 0
  );
  const signedLedgerTotal = hasLedger && (refunds.length > 0 || !hasLegacyRefundSignal)
    ? sum(ledger.map((entry) => entry.amount))
    : moneyNumber(firstDefined(
      record?.net_sales,
      record?.net_total,
      grossSales - refundAmount - adjustmentCredits + adjustmentCharges,
    ));
  return {
    gross_sales: grossSales,
    refunds: moneyNumber(refundAmount + adjustmentCredits),
    adjustment_charges: adjustmentCharges,
    adjustment_credits: adjustmentCredits,
    net_sales: signedLedgerTotal,
    signed_ledger_total: signedLedgerTotal,
    ledger_total: signedLedgerTotal,
  };
};

/** Normalize one `/history` event while preserving a copy of its raw snapshots. */
export const normalisePieDayHistoryEntry = (record = {}) => {
  const aggregate = record.aggregate_snapshot || record.aggregate || {};
  const orderContainer = record.individual_snapshot || record.order_snapshot || record.orders || [];
  const rawOrders = Array.isArray(orderContainer)
    ? orderContainer
    : (orderContainer?.orders || orderContainer?.items || []);
  const orders = (Array.isArray(rawOrders) ? rawOrders : []).map(normalisePieDayOrder);
  const rawItemContainer = aggregate.item_totals || aggregate.items || record.item_totals || record.items || record.menu_items || [];
  const rawItemTotals = Array.isArray(rawItemContainer) ? rawItemContainer : (rawItemContainer?.items || []);
  const rawEmployeeContainer = aggregate.employee_totals || record.employee_totals || [];
  const rawEmployeeTotals = Array.isArray(rawEmployeeContainer) ? rawEmployeeContainer : (rawEmployeeContainer?.employees || []);
  const ledgerContainer = record.ledger || record.ledger_entries || record.ledgerEntries || [];
  const ledger = normaliseLedger(Array.isArray(ledgerContainer) ? ledgerContainer : ledgerContainer?.entries);
  const refundRecords = genericRefundRecords(record, ledger);
  const totals = calculateLedgerTotals(record, ledger, refundRecords);
  const items = aggregateEffectiveItems(orders, rawItemTotals);
  const employees = aggregateEmployees(orders, rawEmployeeTotals);
  const eventDate = dateOnly(firstDefined(record.event_date, record.eventDate, record.date, record.finalized_at));
  const originalAggregate = {
    ...aggregate,
    item_totals: rawItemTotals.map(normaliseItemTotal),
    employee_totals: rawEmployeeTotals.map(normaliseEmployeeTotal),
  };
  const normalizedAggregate = {
    ...aggregate,
    item_totals: items,
    employee_totals: employees,
    gross_total: moneyNumber(firstDefined(aggregate.gross_total, totals.gross_sales)),
    order_count: numberOr(firstDefined(aggregate.order_count, orders.length)),
  };
  return {
    ...record,
    event_date: eventDate,
    aggregate_snapshot: normalizedAggregate,
    original_aggregate_snapshot: originalAggregate,
    individual_snapshot: orders,
    order_snapshot: orders,
    orders,
    items,
    item_totals: items,
    employee_totals: employees,
    ledger,
    refund_records: refundRecords,
    ...totals,
  };
};

export const normalizePieDayHistoryEntry = normalisePieDayHistoryEntry;
export const adaptPieDayHistoryEntry = normalisePieDayHistoryEntry;

/** Normalize an array (or `{history: [...]}` response) from the history API. */
export const normalisePieDayHistory = (records) => {
  const source = Array.isArray(records)
    ? records
    : (records?.history || records?.events || records?.items || []);
  return (Array.isArray(source) ? source : []).map(normalisePieDayHistoryEntry);
};

export const normalizePieDayHistory = normalisePieDayHistory;
export const adaptPieDayHistory = normalisePieDayHistory;

/**
 * Filter by event date using date-only strings.  Both endpoints are inclusive:
 * an event on the start or end date remains in the result.
 */
export const filterPieDayHistory = (records, filters = {}, inclusiveEnd) => {
  const normalized = normalisePieDayHistory(records);
  if (typeof filters === "string") filters = { start_date: filters, end_date: inclusiveEnd };
  filters = filters || {};
  const start = dateOnly(firstDefined(filters.start_date, filters.startDate, filters.from));
  const end = dateOnly(firstDefined(filters.end_date, filters.endDate, filters.to));
  return normalized.filter((entry) => {
    if (!start && !end) return true;
    if (!entry.event_date) return false;
    return (!start || entry.event_date >= start) && (!end || entry.event_date <= end);
  });
};

export const filterPieDayByDate = filterPieDayHistory;

/** Aggregate normalized event item quantities/value for the Inventory report. */
export const getPieDayItemRows = (records) => {
  const normalized = normalisePieDayHistory(records);
  const rows = new Map();
  normalized.forEach((event) => event.items.forEach((item) => {
    const key = String(itemId(item) ?? itemName(item));
    const current = rows.get(key) || {
      item_id: itemId(item),
      menu_item_id: itemId(item),
      item_name: itemName(item),
      menu_item_name: itemName(item),
      quantity: 0,
      value: 0,
      total: 0,
      event_count: 0,
      last_event_date: "",
    };
    current.quantity += lineQuantity(item);
    current.value = moneyNumber(current.value + lineValue(item));
    current.total = current.value;
    current.event_count += 1;
    if (!current.last_event_date || event.event_date > current.last_event_date) current.last_event_date = event.event_date;
    rows.set(key, current);
  }));
  return [...rows.values()].map((row) => ({
    ...row,
    unit_price: row.quantity ? moneyNumber(row.value / row.quantity) : 0,
    line_total: row.value,
  })).sort((left, right) => left.item_name.localeCompare(right.item_name));
};

export const pieDayItemRows = getPieDayItemRows;

/** Build a compact report model for pages that need both events and item rows. */
export const buildPieDayReport = (records, filters = {}) => {
  const events = filterPieDayHistory(records, filters);
  return {
    events,
    items: getPieDayItemRows(events),
    totals: {
      gross_sales: sum(events.map((event) => event.gross_sales)),
      refunds: sum(events.map((event) => event.refunds)),
      net_sales: sum(events.map((event) => event.net_sales)),
      order_count: events.reduce((count, event) => count + event.orders.length, 0),
    },
  };
};

export default {
  normalisePieDayLine,
  effectivePieDayLines,
  normalisePieDayOrder,
  normalisePieDayHistoryEntry,
  adaptPieDayHistoryEntry,
  normalisePieDayHistory,
  normalizePieDayHistory,
  adaptPieDayHistory,
  filterPieDayHistory,
  filterPieDayByDate,
  getPieDayItemRows,
  pieDayItemRows,
  buildPieDayReport,
};
