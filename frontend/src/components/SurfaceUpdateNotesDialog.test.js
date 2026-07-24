import { act } from "react";
import { createRoot } from "react-dom/client";
import SurfaceUpdateNotesDialog from "./SurfaceUpdateNotesDialog";

global.IS_REACT_ACT_ENVIRONMENT = true;

const renderDialog = (props) => {
  const container = document.createElement("div");
  const root = createRoot(container);

  act(() => {
    root.render(<SurfaceUpdateNotesDialog {...props} />);
  });

  return { container, root };
};

afterEach(() => {
  document.body.innerHTML = "";
});

test("shows current major and minor Joe Room Update notes only when open", () => {
  const onClose = jest.fn();
  const { container: openContainer, root: openRoot } = renderDialog({ open: true, onClose });

  expect(openContainer.querySelector('[role="dialog"]')).toBeTruthy();
  expect(openContainer.textContent).toContain("What's changed");
  expect(openContainer.textContent).toContain("1.0.1-beta.3");
  expect(openContainer.textContent).toContain("Beer Shout");
  expect(openContainer.textContent).toContain("Other changes");
  expect(openContainer.textContent).toContain("Ordering and card selection are easier to use on the Surface.");
  expect(openContainer.querySelector('[data-testid="joe-room-update-minor-notes"]')).toBeTruthy();
  expect(openContainer.textContent).not.toContain("What's new");

  act(() => openRoot.unmount());

  const { container: closedContainer, root: closedRoot } = renderDialog({ open: false, onClose });
  expect(closedContainer.firstChild).toBeNull();
  act(() => closedRoot.unmount());

  const { container: xContainer, root: xRoot } = renderDialog({ open: true, onClose });
  act(() => xContainer.querySelector('[aria-label="Close update notes"]').click());
  expect(onClose).toHaveBeenCalledTimes(1);
  act(() => xRoot.unmount());

  const { container: closeContainer, root: closeRoot } = renderDialog({ open: true, onClose });
  const closeButton = [...closeContainer.querySelectorAll("button")].find((button) => button.textContent === "Close");
  act(() => closeButton.click());
  expect(onClose).toHaveBeenCalledTimes(2);
  act(() => closeRoot.unmount());
});
