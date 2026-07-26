import { act } from "react";
import { createRoot } from "react-dom/client";
import RemoteUpdateCard from "./RemoteUpdateCard";

global.IS_REACT_ACT_ENVIRONMENT = true;

const renderCard = async () => {
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () => {
    root.render(<RemoteUpdateCard />);
  });
  return { container, root };
};

afterEach(() => {
  delete window.joeRoomUpdates;
  document.body.innerHTML = "";
});

test("explains when remote updates are unavailable", async () => {
  const { container, root } = await renderCard();

  expect(container.textContent).toContain("Remote updates are available in the installed JoeRoom app.");
  expect(container.querySelector("button")).toBeNull();

  act(() => root.unmount());
});

test("offers a restart only after a release has downloaded", async () => {
  window.joeRoomUpdates = {
    getStatus: jest.fn().mockResolvedValue({ state: "downloaded", version: "1.0.2", message: "JoeRoom 1.0.2 is ready to install." }),
    check: jest.fn(),
    restartToInstall: jest.fn(),
    onStatus: jest.fn(() => () => {}),
  };
  const { container, root } = await renderCard();

  expect(container.textContent).toContain("JoeRoom 1.0.2 is ready to install.");
  expect([...container.querySelectorAll("button")].map((button) => button.textContent)).toContain("Restart to install");

  act(() => root.unmount());
});
