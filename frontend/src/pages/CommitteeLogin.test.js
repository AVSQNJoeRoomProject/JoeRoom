import { act } from "react";
import { createRoot } from "react-dom/client";
import axios from "axios";
import CommitteeLogin from "./CommitteeLogin";

const mockNavigate = jest.fn();

jest.mock("axios", () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
  },
}));

jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}), { virtual: true });

global.IS_REACT_ACT_ENVIRONMENT = true;

const renderCommitteeLogin = () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<CommitteeLogin />));
  return { container, root };
};

const enterPin = async (container) => {
  for (const digit of ["1", "2", "3"]) {
    act(() => container.querySelector(`[data-testid="numpad-btn-${digit}"]`).click());
  }
  await act(async () => {
    container.querySelector('[data-testid="numpad-btn-4"]').click();
    await Promise.resolve();
    await Promise.resolve();
  });
};

beforeEach(() => {
  axios.post.mockReset();
  mockNavigate.mockReset();
  axios.post.mockResolvedValue({ data: { success: true } });
});

afterEach(() => {
  document.body.innerHTML = "";
});

test("routes a successful committee login to the dashboard", async () => {
  const { container, root } = renderCommitteeLogin();

  await enterPin(container);

  const backendUrl = process.env.REACT_APP_BACKEND_URL || "http://127.0.0.1:8000";
  expect(axios.post).toHaveBeenCalledWith(`${backendUrl}/api/committee/login`, { pin: "1234" });
  expect(mockNavigate).toHaveBeenCalledWith("/committee-dashboard");
  act(() => root.unmount());
});
