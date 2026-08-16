const BENIGN_RESIZE_OBSERVER_MESSAGES = new Set([
  "ResizeObserver loop limit exceeded",
  "ResizeObserver loop completed with undelivered notifications.",
]);

export const isBenignResizeObserverError = (message) => (
  typeof message === "string" && BENIGN_RESIZE_OBSERVER_MESSAGES.has(message)
);

const suppressBenignResizeObserverError = (event) => {
  if (!isBenignResizeObserverError(event?.message)) return;

  event.preventDefault();
  event.stopImmediatePropagation();
};

export const installResizeObserverErrorFilter = (target = window) => {
  target.addEventListener("error", suppressBenignResizeObserverError, true);
  return () => target.removeEventListener("error", suppressBenignResizeObserverError, true);
};
