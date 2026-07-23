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

test("shows the update title and dated staff note only when open", () => {
  const onClose = jest.fn();
  const { container: openContainer, root: openRoot } = renderDialog({ open: true, onClose });

  expect(openContainer.querySelector('[role="dialog"]')).toBeTruthy();
  expect(openContainer.textContent).toContain("What's new");
  expect(openContainer.textContent).toContain("22 July 2026");
  expect(openContainer.textContent.match(/22 July 2026/g)).toHaveLength(1);
  expect(openContainer.textContent).toContain("A clearer cart while ordering");
  expect(openContainer.textContent).toContain("Safer card and menu clean-up for the committee");
  expect(openContainer.textContent).toContain("More flexible billing dates");
  expect(openContainer.textContent).toContain("Easier ordering on the Surface Go");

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
