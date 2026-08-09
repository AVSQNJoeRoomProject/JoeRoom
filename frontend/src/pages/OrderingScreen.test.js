import { act } from "react";
import { createRoot } from "react-dom/client";
import axios from "axios";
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
}), { virtual: true });

jest.mock("../contexts/SessionContext", () => ({
  useSession: () => mockSession,
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const setGetResponses = ({ pieDayStatus = null, pieDayOrder = null } = {}) => {
  axios.get.mockImplementation((url) => {
    if (url.includes("/menu-items?active_only=true")) {
      return Promise.resolve({ data: [{ id: "item-1", name: "Chips", category: "Misc", price: 2.5, current_stock: 5 }] });
    }
    if (url.includes("/menu-items/popular")) return Promise.resolve({ data: [] });
    if (url.includes("/beer-shouts/active")) return Promise.resolve({ data: [] });
    if (url.includes("/pie-day/status")) return Promise.resolve({ data: pieDayStatus });
    if (url.includes("/pie-day/event-1/orders/employee-1")) return Promise.resolve({ data: pieDayOrder });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
};

const renderOrderingScreen = () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<OrderingScreen />));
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
  expect(action.textContent).toContain("Order Pie Day");
  expect(container.querySelector('[data-testid="pie-day-active-banner"]').textContent).toContain("Central Bakery");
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
