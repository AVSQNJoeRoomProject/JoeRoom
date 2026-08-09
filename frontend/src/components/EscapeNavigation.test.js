import { act } from "react";
import { createRoot } from "react-dom/client";
import EscapeNavigation from "./EscapeNavigation";

const mockNavigate = jest.fn();
const mockLocation = { pathname: "/pie-day-admin", search: "?return=employee-select" };

jest.mock("react-router-dom", () => ({
  useLocation: () => mockLocation,
  useNavigate: () => mockNavigate,
}), { virtual: true });

global.IS_REACT_ACT_ENVIRONMENT = true;

const renderEscapeNavigation = () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<EscapeNavigation />));
  return { container, root };
};

beforeEach(() => {
  mockNavigate.mockReset();
  mockLocation.pathname = "/pie-day-admin";
  mockLocation.search = "?return=employee-select";
});

afterEach(() => {
  document.body.innerHTML = "";
});

test("Escape returns to employee selection for the safe Pie Day return target", () => {
  const { root } = renderEscapeNavigation();

  act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })));

  expect(mockNavigate).toHaveBeenCalledWith("/employee-select");
  act(() => root.unmount());
});

test("Escape keeps the normal committee fallback without the return target", () => {
  mockLocation.search = "";
  const { root } = renderEscapeNavigation();

  act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })));

  expect(mockNavigate).toHaveBeenCalledWith("/committee-dashboard");
  act(() => root.unmount());
});
