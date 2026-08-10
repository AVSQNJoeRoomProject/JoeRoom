import { act } from "react";
import { createRoot } from "react-dom/client";
import axios from "axios";
import * as pieDayApi from "../features/pieDay/pieDayApi";
import SalesReports from "./SalesReports";

const mockNavigate = jest.fn();

jest.mock("axios", () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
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
  act(() => root.render(<SalesReports />));
  return { container, root };
};

const settle = async () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
});

beforeEach(() => {
  axios.get.mockReset();
  axios.post.mockReset();
  pieDayApi.getPieDayHistory.mockReset();
  mockNavigate.mockReset();
  axios.get.mockImplementation((url) => {
    if (url.includes("/reports/sales/analysis")) return Promise.resolve({ data: { overview: { sales_revenue: 0, order_count: 0 }, items: [], slow_sale_items: [], zero_sale_items: [] } });
    if (url.includes("/reports/sales/logs")) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: {} });
  });
  pieDayApi.getPieDayHistory.mockResolvedValue([{
    id: "event-1",
    event_date: "2026-08-11",
    bakery_name: "Central Bakery",
    ledger: [{ entry_type: "charge", amount: 5 }],
    individual_snapshot: [],
  }]);
});

afterEach(() => {
  document.body.innerHTML = "";
});

test("loads Pie Day history only after selecting its tab and hides ordinary exports", async () => {
  const { container, root } = renderReports();
  await settle();
  expect(pieDayApi.getPieDayHistory).not.toHaveBeenCalled();

  act(() => container.querySelector('[data-testid="sales-reports-pie-day-tab"]').click());
  await settle();
  expect(pieDayApi.getPieDayHistory).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain("Central Bakery");
  expect(container.textContent).not.toContain("Download PDF");
  expect(container.textContent).not.toContain("Email report");
  act(() => root.unmount());
});
