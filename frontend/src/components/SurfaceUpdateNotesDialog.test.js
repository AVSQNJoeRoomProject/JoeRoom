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
  expect(openContainer.textContent).toContain("A clearer cart while ordering");

  act(() => openRoot.unmount());

  const { container: closedContainer, root: closedRoot } = renderDialog({ open: false, onClose });
  expect(closedContainer.firstChild).toBeNull();
  act(() => closedRoot.unmount());
});
