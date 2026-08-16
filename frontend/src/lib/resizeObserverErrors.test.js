import { installResizeObserverErrorFilter } from "./resizeObserverErrors";

const RESIZE_OBSERVER_MESSAGES = [
  "ResizeObserver loop limit exceeded",
  "ResizeObserver loop completed with undelivered notifications.",
];

test.each(RESIZE_OBSERVER_MESSAGES)("suppresses the benign browser notification: %s", (message) => {
  const downstreamErrorHandler = jest.fn();
  window.addEventListener("error", downstreamErrorHandler);
  const removeFilter = installResizeObserverErrorFilter(window);

  const handled = window.dispatchEvent(new ErrorEvent("error", {
    message,
    cancelable: true,
  }));

  expect(handled).toBe(false);
  expect(downstreamErrorHandler).not.toHaveBeenCalled();

  removeFilter();
  window.removeEventListener("error", downstreamErrorHandler);
});
test("allows unrelated runtime errors through unchanged", () => {
  const downstreamErrorHandler = jest.fn();
  window.addEventListener("error", downstreamErrorHandler);
  const removeFilter = installResizeObserverErrorFilter(window);
  const runtimeError = new Error("Something actually failed");

  const handled = window.dispatchEvent(new ErrorEvent("error", {
    message: runtimeError.message,
    error: runtimeError,
    cancelable: true,
  }));

  expect(handled).toBe(true);
  expect(downstreamErrorHandler).toHaveBeenCalledTimes(1);

  removeFilter();
  window.removeEventListener("error", downstreamErrorHandler);
});
