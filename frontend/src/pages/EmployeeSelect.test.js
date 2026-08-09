import { act } from "react";
import { createRoot } from "react-dom/client";
import axios from "axios";
import EmployeeSelect from "./EmployeeSelect";

const mockNavigate = jest.fn();
const mockSelectEmployee = jest.fn();

jest.mock("axios", () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}), { virtual: true });

jest.mock("../contexts/SessionContext", () => ({
  useSession: () => ({ selectEmployee: mockSelectEmployee }),
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const employee = {
  id: "employee-1",
  first_name: "Alex",
  last_name: "Tester",
  display_name: "Tester, Alex",
  balance: 0,
  blacklisted: false,
};

const setGetResponses = ({ menuItems = [], menuFailure = false, pieDayStatus = null, pieDayOrders = [] } = {}) => {
  axios.get.mockImplementation((url) => {
    if (url.includes("/employees?active_only=true")) {
      return Promise.resolve({ data: [employee] });
    }
    if (url.includes("/beer-shouts/active")) {
      return Promise.resolve({ data: [] });
    }
    if (url.includes("/menu-items?active_only=true")) {
      return menuFailure
        ? Promise.reject(new Error("menu unavailable"))
        : Promise.resolve({ data: menuItems });
    }
    if (url.includes("/employees/employee-1/warning-status")) {
      return Promise.resolve({ data: { blacklisted: false, show_warning: false } });
    }
    if (url.includes("/pie-day/status")) {
      return pieDayStatus
        ? Promise.resolve({ data: pieDayStatus })
        : Promise.reject(new Error("Pie Day unavailable"));
    }
    if (url.includes("/pie-day/event-1/orders")) {
      return Promise.resolve({ data: pieDayOrders });
    }
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
};

const renderEmployeeSelect = () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<EmployeeSelect />));
  return { container, root };
};

const settleEffects = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

beforeEach(() => {
  axios.get.mockReset();
  axios.post.mockReset();
  mockNavigate.mockReset();
  mockSelectEmployee.mockReset();
  window.localStorage.clear();
});

afterEach(() => {
  jest.useRealTimers();
  document.body.innerHTML = "";
});

test("shows the active-discounts banner with a useful count", async () => {
  setGetResponses({
    menuItems: [
      { id: "item-1", discount_active: true },
      { id: "item-2", discount_active: true },
      { id: "item-3", discount_active: false },
    ],
  });
  const { container, root } = renderEmployeeSelect();

  await settleEffects();

  const banner = container.querySelector('[data-testid="active-discounts-banner"]');
  expect(banner).toBeTruthy();
  expect(banner.getAttribute("role")).toBe("status");
  expect(banner.textContent).toContain("2 menu items");
  act(() => root.unmount());
});

test("hides the active-discounts banner when no active item is discounted", async () => {
  setGetResponses({ menuItems: [{ id: "item-1", discount_active: false }] });
  const { container, root } = renderEmployeeSelect();

  await settleEffects();

  expect(container.querySelector('[data-testid="active-discounts-banner"]')).toBeNull();
  act(() => root.unmount());
});

test("keeps Pie Day setup available while closed without showing order options", async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 7, 11, 12));
  setGetResponses({ pieDayStatus: { status: "not_started", event: null } });
  const { container, root } = renderEmployeeSelect();

  await settleEffects();

  const topButton = container.querySelector('[data-testid="pie-day-top-btn"]');
  expect(topButton).toBeTruthy();
  expect(topButton.textContent).toContain("Set up Pie Day");
  expect(container.querySelector('[data-testid="pie-day-banner"]')).toBeNull();

  act(() => topButton.click());
  expect(container.textContent).toContain("Use Manage Pie Day to choose a bakery and open the event for everyone.");
  expect(container.textContent).toContain("Manage Pie Day");
  expect(container.textContent).not.toContain("View or edit an existing order");
  expect(container.textContent).not.toContain("View existing Pie Day orders");

  const manageButton = [...container.querySelectorAll("button")].find((button) => button.textContent.includes("Manage Pie Day"));
  act(() => manageButton.click());
  expect(mockNavigate).toHaveBeenCalledWith("/pie-day-admin?return=employee-select");
  act(() => root.unmount());
});

test("hides finalized Pie Day until the next Tuesday, then offers setup only", async () => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(2026, 7, 11, 12));
  setGetResponses({ pieDayStatus: { id: "event-1", status: "finalized", event_date: "2026-08-11", bakery_name: "Central Bakery" } });
  const today = renderEmployeeSelect();

  await settleEffects();

  expect(today.container.querySelector('[data-testid="pie-day-top-btn"]')).toBeNull();
  expect(today.container.querySelector('[data-testid="pie-day-banner"]')).toBeNull();
  act(() => today.root.unmount());

  jest.setSystemTime(new Date(2026, 7, 18, 12));
  const nextTuesday = renderEmployeeSelect();
  await settleEffects();

  const topButton = nextTuesday.container.querySelector('[data-testid="pie-day-top-btn"]');
  expect(topButton.textContent).toContain("Set up Pie Day");
  act(() => topButton.click());
  expect(nextTuesday.container.textContent).toContain("Set up Pie Day");
  expect(nextTuesday.container.textContent).not.toContain("View existing Pie Day orders");
  expect(nextTuesday.container.textContent).toContain("Choose a bakery and open Pie Day for everyone");
  act(() => nextTuesday.root.unmount());
});

test("menu-request failure does not block employee card selection", async () => {
  const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
  setGetResponses({ menuFailure: true });
  const { container, root } = renderEmployeeSelect();

  await settleEffects();

  const card = [...container.querySelectorAll("button")].find((button) => button.textContent.includes("Tester, Alex"));
  expect(card).toBeTruthy();
  await act(async () => {
    card.click();
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mockSelectEmployee).toHaveBeenCalledWith(employee);
  expect(mockNavigate).toHaveBeenCalledWith("/ordering");
  consoleError.mockRestore();
  act(() => root.unmount());
});

test("existing Pie Day picker deduplicates employees and routes to Pie Day", async () => {
  setGetResponses({
    pieDayStatus: { id: "event-1", status: "active", bakery_name: "Central Bakery" },
    pieDayOrders: [
      { id: "order-1", employee_id: "employee-1", employee_name: "Tester, Alex", status: "submitted", total_amount: 6.5 },
      { id: "order-duplicate", employee_id: "employee-1", employee_name: "Tester, Alex", status: "submitted", total_amount: 6.5 },
      { id: "order-cancelled", employee_id: "employee-2", employee_name: "Cancelled Card", status: "cancelled", total_amount: 3 },
    ],
  });
  const { container, root } = renderEmployeeSelect();

  await settleEffects();
  act(() => container.querySelector('[data-testid="pie-day-top-btn"]').click());
  const existingOrdersButton = [...container.querySelectorAll("button")].find((button) => button.textContent.includes("View or edit an existing order"));
  expect(existingOrdersButton).toBeTruthy();
  expect([...container.querySelectorAll("button")].find((button) => button.textContent.includes("Place a new Pie Day order"))).toBeUndefined();
  const managePieDayButton = [...container.querySelectorAll("button")].find((button) => button.textContent.includes("Manage Pie Day"));
  expect(managePieDayButton).toBeTruthy();
  expect(container.textContent).not.toContain("Set bakery");
  expect(container.textContent).not.toContain("Generate Pie Day sheet");
  act(() => managePieDayButton.click());
  expect(mockNavigate).toHaveBeenCalledWith("/pie-day-admin?return=employee-select");
  act(() => existingOrdersButton.click());
  await settleEffects();

  const orderCards = container.querySelectorAll('[data-testid^="pie-day-existing-order-"]');
  expect(orderCards).toHaveLength(1);
  await act(async () => {
    orderCards[0].click();
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mockSelectEmployee).toHaveBeenCalledWith(employee);
  expect(mockNavigate).toHaveBeenCalledWith("/pie-day");
  act(() => root.unmount());
});

test("final-review Pie Day picker keeps personal editing read-only", async () => {
  setGetResponses({
    pieDayStatus: { id: "event-1", status: "final_review", bakery_name: "Central Bakery" },
    pieDayOrders: [{ id: "order-1", employee_id: "employee-1", employee_name: "Tester, Alex", status: "submitted", total_amount: 6.5 }],
  });
  const { container, root } = renderEmployeeSelect();

  await settleEffects();
  act(() => container.querySelector('[data-testid="pie-day-banner"]').click());
  await settleEffects();
  const newOrderButton = [...container.querySelectorAll("button")].find((button) => button.textContent.includes("Place a new Pie Day order"));
  expect(newOrderButton).toBeUndefined();
  expect(container.textContent).toContain("View existing Pie Day orders");
  act(() => root.unmount());
});
