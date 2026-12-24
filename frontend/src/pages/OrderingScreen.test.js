import { act } from "react";
import { createRoot } from "react-dom/client";
import axios from "axios";
import EscapeNavigation from "../components/EscapeNavigation";
import OrderingScreen from "./OrderingScreen";

const mockNavigate = jest.fn();
const mockSession = {
  currentEmployee: {
    id: "employee-1",
    first_name: "Alex",
    last_name: "Tester",
    display_name: "Tester, Alex",
    balance: 12.5,
    blacklisted: false,
  },
  cart: [],
  addToCart: jest.fn(),
  removeFromCart: jest.fn(),
  updateQuantity: jest.fn(),
  clearCart: jest.fn(),
  cartTotal: 0,
  updateActivity: jest.fn(),
  resetSession: jest.fn(),
};

jest.mock("axios", () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
  useLocation: () => ({ pathname: "/ordering", search: "" }),
}), { virtual: true });

jest.mock("../contexts/SessionContext", () => ({
  useSession: () => mockSession,
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const setGetResponses = ({ pieDayStatus = null, pieDayOrder = null, activeShouts = [] } = {}) => {
  axios.get.mockImplementation((url) => {
    if (url.includes("/menu-items?active_only=true")) {
      return Promise.resolve({ data: [{ id: "item-1", name: "Chips", category: "Misc", price: 2.5, current_stock: 5 }] });
    }
    if (url.includes("/menu-items/popular")) return Promise.resolve({ data: [] });
    if (url.includes("/beer-shouts/active")) return Promise.resolve({ data: activeShouts });
    if (url.includes("/pie-day/status")) return Promise.resolve({ data: pieDayStatus });
    if (url.includes("/pie-day/event-1/orders/employee-1")) return Promise.resolve({ data: pieDayOrder });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
};

const renderOrderingScreen = ({ withEscapeNavigation = false } = {}) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(withEscapeNavigation ? <><EscapeNavigation /><OrderingScreen /></> : <OrderingScreen />));
  return { container, root };
};

const settleEffects = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

beforeEach(() => {
  axios.get.mockReset();
  axios.post.mockReset();
  mockNavigate.mockReset();
  mockSession.cart = [];
  mockSession.cartTotal = 0;
  Object.values(mockSession).forEach((value) => {
    if (typeof value?.mockReset === "function") value.mockReset();
  });
});

afterEach(() => {
  document.body.innerHTML = "";
});

test("removes the Pie Day sidebar category and exposes the compact active action", async () => {
  setGetResponses({ pieDayStatus: { id: "event-1", status: "active", bakery_name: "Central Bakery" } });
  const { container, root } = renderOrderingScreen();

  await settleEffects();

  expect(container.querySelector('[data-testid="category-btn-pie-day"]')).toBeNull();
  const action = container.querySelector('[data-testid="open-pie-day-btn"]');
  expect(action).toBeTruthy();
  expect(action.className).toContain("bg-pie-day");
  expect(action.textContent).toContain("Order Pie Day");
  const banner = container.querySelector('[data-testid="pie-day-active-banner"]');
  expect(banner.className).toContain("bg-pie-day/10");
  expect(banner.textContent).toContain("Central Bakery");
  expect(container.querySelector('[data-testid="start-beer-shout-btn"]').className).toContain("bg-shout");
  act(() => action.click());
  expect(mockNavigate).toHaveBeenCalledWith("/pie-day");

  act(() => root.unmount());
});

test("uses View/edit wording when the selected employee already has a Pie Day order", async () => {
  setGetResponses({
    pieDayStatus: { id: "event-1", status: "active", bakery_name: "Central Bakery" },
    pieDayOrder: { id: "order-1", items: [{ menu_item_id: "pie-1", quantity: 1 }] },
  });
  const { container, root } = renderOrderingScreen();

  await settleEffects();

  expect(container.querySelector('[data-testid="open-pie-day-btn"]').textContent).toContain("View/edit Pie Day");
  expect(container.querySelector('[data-testid="pie-day-active-banner"]').textContent).toContain("View/edit Pie Day");

  act(() => root.unmount());
});

test("uses labelled menu controls and a segmented sort control", async () => {
  setGetResponses();
  const { container, root } = renderOrderingScreen();

  await settleEffects();

  const search = container.querySelector('[data-testid="menu-search-input-desktop"]');
  expect(search.getAttribute("aria-label")).toBe("Search menu items");
  expect(container.querySelector('[data-testid="menu-sort-select-desktop"] [role="radiogroup"]')).toBeTruthy();
  expect(container.querySelector('select[data-testid="menu-sort-select-desktop"]')).toBeNull();

  act(() => root.unmount());
});

test("Escape closes the open Browse drawer before route-level navigation", async () => {
  setGetResponses();
  const { container, root } = renderOrderingScreen({ withEscapeNavigation: true });

  await settleEffects();

  act(() => Array.from(container.querySelectorAll("button")).find((button) => button.textContent.includes("Categories")).click());

  const browseDrawer = container.querySelector('aside[role="dialog"]');
  expect(browseDrawer).toBeTruthy();
  expect(browseDrawer.getAttribute("aria-modal")).toBe("true");

  act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })));

  expect(browseDrawer.getAttribute("aria-modal")).toBeNull();
  expect(mockNavigate).not.toHaveBeenCalled();

  act(() => root.unmount());
});

test("keeps the longstanding Beer Shout choice hooks when Alcoholic drinks opens", async () => {
  setGetResponses({
    activeShouts: [{
      id: "shout-1",
      shouter_name: "Sam",
      remaining_amount: 20,
      expires_at: "2026-08-12T12:00:00.000Z",
    }],
  });
  const { container, root } = renderOrderingScreen();

  await settleEffects();

  act(() => container.querySelector('[data-testid="category-btn-drinks--alcoholic-"]').click());

  expect(document.body.querySelector('[data-testid="use-beer-shout-choice"]')).toBeTruthy();
  expect(document.body.querySelector('[data-testid="use-beer-shout-choice"]').className).toContain("bg-shout");
  expect(document.body.querySelector('[data-testid="buy-normally-choice"]')).toBeTruthy();

  act(() => root.unmount());
});

test("locks order submission while the POST is in flight and unlocks after an API error", async () => {
  setGetResponses();
  mockSession.cart = [{ id: "item-1", name: "Chips", category: "Misc", price: 2.5, quantity: 1, current_stock: 5 }];
  mockSession.cartTotal = 2.5;
  let rejectPost;
  axios.post.mockImplementation(() => new Promise((resolve, reject) => {
    rejectPost = reject;
  }));
  const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
  const { container, root } = renderOrderingScreen();

  await settleEffects();

  const submit = container.querySelector('[data-testid="submit-order-btn"]');
  act(() => {
    submit.click();
    submit.click();
  });
  expect(axios.post).toHaveBeenCalledTimes(1);
  expect(submit.disabled).toBe(true);

  await act(async () => {
    rejectPost({ response: { data: { detail: "Order unavailable" } } });
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(submit.disabled).toBe(false);
  expect(mockSession.clearCart).not.toHaveBeenCalled();
  expect(mockSession.cart).toHaveLength(1);

  consoleError.mockRestore();
  act(() => root.unmount());
});

test("clears the cart after a successful POST and preserves the confirmation name", async () => {
  setGetResponses();
  mockSession.cart = [{ id: "item-1", name: "Chips", category: "Misc", price: 2.5, quantity: 1, current_stock: 5 }];
  mockSession.cartTotal = 2.5;
  mockSession.clearCart.mockImplementation(() => {
    mockSession.cart = [];
    mockSession.cartTotal = 0;
  });
  axios.post.mockResolvedValue({ data: { id: "order-1" } });
  const { container, root } = renderOrderingScreen();

  await settleEffects();

  await act(async () => {
    container.querySelector('[data-testid="submit-order-btn"]').click();
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(mockSession.clearCart).toHaveBeenCalledTimes(1);
  expect(mockSession.cart).toHaveLength(0);
  expect(mockNavigate).toHaveBeenCalledWith("/order-confirmation", {
    state: { submittedEmployeeName: "Tester, Alex" },
  });
  expect(mockSession.clearCart.mock.invocationCallOrder[0]).toBeLessThan(mockNavigate.mock.invocationCallOrder[0]);

  act(() => root.unmount());
});
