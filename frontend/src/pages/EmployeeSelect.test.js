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

const setGetResponses = ({ menuItems = [], menuFailure = false } = {}) => {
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
