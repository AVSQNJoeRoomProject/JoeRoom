import { act } from "react";
import { createRoot } from "react-dom/client";
import SurfaceUpdateNotesDialog from "./SurfaceUpdateNotesDialog";
import { JOE_ROOM_UPDATES } from "../data/joeRoomUpdates";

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

test("shows current Joe Room Update notes only when open", () => {
  const onClose = jest.fn();
  const { root: openRoot } = renderDialog({ open: true, onClose });
  const openDialog = document.body.querySelector('[role="dialog"]');
  const expectedVisibleNotes = JOE_ROOM_UPDATES.flatMap((release) => [
    release.version,
    ...(release.major || []).flatMap((note) => [note.title, ...note.bullets]),
    ...(release.minor || []),
  ]);

  expect(openDialog).toBeTruthy();
  expect(openDialog.textContent).toContain("What's changed");
  expect(JOE_ROOM_UPDATES.length).toBeGreaterThan(0);
  expectedVisibleNotes.forEach((visibleNote) => expect(openDialog.textContent).toContain(visibleNote));

  act(() => openRoot.unmount());

  const { container: closedContainer, root: closedRoot } = renderDialog({ open: false, onClose });
  expect(closedContainer.firstChild).toBeNull();
  expect(document.body.querySelector('[role="dialog"]')).toBeNull();
  act(() => closedRoot.unmount());

  const { root: xRoot } = renderDialog({ open: true, onClose });
  act(() => document.body.querySelector('[aria-label="Close dialog"]').click());
  expect(onClose).toHaveBeenCalledTimes(1);
  act(() => xRoot.unmount());

  const { root: closeRoot } = renderDialog({ open: true, onClose });
  const closeButton = [...document.body.querySelectorAll("button")].find((button) => button.textContent.trim() === "Close");
  act(() => closeButton.click());
  expect(onClose).toHaveBeenCalledTimes(2);
  act(() => closeRoot.unmount());
});
