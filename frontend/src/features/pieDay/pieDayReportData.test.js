import {
  buildPieDayReport,
  filterPieDayHistory,
  getPieDayItemRows,
  normalisePieDayHistory,
} from "./pieDayReportData";

const history = [{
  id: "event-1",
  event_date: "2026-08-11",
  bakery_name: "Central Bakery",
  ledger: [
    { id: "charge-1", entry_type: "charge", amount: 19 },
    { id: "adjustment-1", entry_type: "adjustment", amount: -8 },
    { id: "adjustment-2", entry_type: "adjustment", amount: 1 },
    { id: "refund-1", entry_type: "refund", amount: -2 },
  ],
  individual_snapshot: [{
    id: "order-1",
    employee_name: "A. Tester",
    total_amount: 19,
    items: [
      { menu_item_id: "steak", menu_item_name: "Steak pie", quantity: 2, price_at_time: 8 },
      { menu_item_id: "donut", menu_item_name: "Donut", quantity: 1, price_at_time: 3 },
    ],
    current_lines: [
      { menu_item_id: "steak", menu_item_name: "Steak pie", quantity: 1, unit_price: 8 },
      { menu_item_id: "donut", menu_item_name: "Donut", quantity: 1, unit_price: 4 },
    ],
  }],
  aggregate_snapshot: {
    item_totals: [{ menu_item_id: "steak", item_name: "Steak pie", quantity: 2, total: 16 }],
  },
}];

test("normalizes effective lines and derives item value from corrected snapshots", () => {
  const [entry] = normalisePieDayHistory(history);
  expect(entry.orders[0].current_lines[0].quantity).toBe(1);
  expect(entry.orders[0].current_lines[1].value).toBe(4);
  expect(entry.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ item_name: "Steak pie", quantity: 1, value: 8 }),
    expect.objectContaining({ item_name: "Donut", quantity: 1, value: 4 }),
  ]));
});

test("uses signed ledger totals and keeps generic refund records available", () => {
  const [entry] = normalisePieDayHistory([{ ...history[0], ledger: [], refunds: [{ id: "manual", amount: 3, reason: "Not supplied" }], gross_sales: 10 }]);
  expect(entry.refund_records[0]).toEqual(expect.objectContaining({ amount: 3, reason: "Not supplied" }));
  expect(entry.refunds).toBe(3);
  expect(entry.net_sales).toBe(7);

  const [signed] = normalisePieDayHistory(history);
  expect(signed.signed_ledger_total).toBe(10);
  expect(signed.net_sales).toBe(10);
  expect(signed.refunds).toBe(10); // refund plus the negative adjustment credit

  const backendHistory = normalisePieDayHistory([{ ...history[0], ledger: history[0].ledger.filter((entry) => entry.entry_type !== "refund"), refunds: 8, net_sales: 12 }])[0];
  expect(backendHistory.refunds).toBe(8); // API refunds already includes its adjustment credit
  expect(backendHistory.net_sales).toBe(12);

  const legacy = normalisePieDayHistory([{ ...history[0], ledger: [{ entry_type: "charge", amount: 10 }], refunds: 3, individual_snapshot: [] }])[0];
  expect(legacy.net_sales).toBe(7);

  const mixed = normalisePieDayHistory([{ ...history[0], ledger: [{ entry_type: "charge", amount: 10 }, { entry_type: "adjustment", amount: -1 }], refund_records: [{ id: "manual", amount: 2 }], individual_snapshot: [] }])[0];
  expect(mixed.net_sales).toBe(7);

  expect(normalisePieDayHistory([{ event_date: "2026-08-11", net_sales: 4.5 }])[0].net_sales).toBe(4.5);
});

test("date filtering includes both event-date boundaries", () => {
  const records = [
    ...history,
    { ...history[0], id: "event-2", event_date: "2026-08-12" },
    { ...history[0], id: "event-3", event_date: "2026-08-13" },
  ];
  expect(filterPieDayHistory(records, { start_date: "2026-08-11", end_date: "2026-08-12" }).map((row) => row.id)).toEqual(["event-1", "event-2"]);
});

test("builds inventory item rows from filtered events", () => {
  const report = buildPieDayReport(history, { start_date: "2026-08-11", end_date: "2026-08-11" });
  expect(report.items).toEqual(expect.arrayContaining([
    expect.objectContaining({ item_name: "Steak pie", quantity: 1, value: 8 }),
  ]));
  expect(getPieDayItemRows(report.events)[0]).toHaveProperty("event_count", 1);
});
