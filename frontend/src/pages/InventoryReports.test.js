import { act } from "react";
import { createRoot } from "react-dom/client";
import axios from "axios";
import * as pieDayApi from "../features/pieDay/pieDayApi";
import InventoryReports from "./InventoryReports";

const mockNavigate = jest.fn();

jest.mock("axios", () => ({
  __esModule: true,
  default: { get: jest.fn() },
}));

jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}), { virtual: true });

jest.mock("../features/pieDay/pieDayApi", () => ({
  getPieDayHistory: jest.fn(),
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const renderReports = () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<InventoryReports />));
  return { container, root };
};

const settle = async () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
});

beforeEach(() => {
  axios.get.mockReset();
  pieDayApi.getPieDayHistory.mockReset();
  mockNavigate.mockReset();
  axios.get.mockResolvedValue({ data: [] });
  pieDayApi.getPieDayHistory.mockResolvedValue([{
    id: "event-1",
    event_date: "2026-08-11",
    bakery_name: "Central Bakery",
    ledger: [{ entry_type: "charge", amount: 5 }],
    aggregate_snapshot: { item_totals: [{ menu_item_id: "item-1", item_name: "Apple pie", quantity: 1, total: 5 }] },
    individual_snapshot: [],
  }]);
});

afterEach(() => {
  document.body.innerHTML = "";
});

test("loads read-only external bakery quantities only after selecting Pie Day items", async () => {
  const { container, root } = renderReports();
  await settle();
  expect(pieDayApi.getPieDayHistory).not.toHaveBeenCalled();

  act(() => container.querySelector('[data-testid="pie-day-items-tab"]').click());
  await settle();
  expect(pieDayApi.getPieDayHistory).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain("External bakery quantities");
  expect(container.textContent).toContain("Apple pie");
  expect(container.textContent).not.toContain("Print");
  expect(container.textContent).not.toContain("Export Excel");
  act(() => root.unmount());
});
