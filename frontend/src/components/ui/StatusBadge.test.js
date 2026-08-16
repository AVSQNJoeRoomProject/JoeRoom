import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";

import StatusBadge, { StatusBadge as NamedStatusBadge } from "./StatusBadge";

global.IS_REACT_ACT_ENVIRONMENT = true;

const renderBadge = (element) => {
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => root.render(element));
  return { container, root };
};

test("supports both default and named imports", () => {
  expect(NamedStatusBadge).toBe(StatusBadge);
});

test("applies every status variant used by JoeRoom", () => {
  const expectedClasses = {
    primary: "text-primary",
    success: "text-success",
    warning: "text-warning",
    danger: "text-overdue",
    overdue: "text-overdue",
    neutral: "text-muted-foreground",
    credit: "text-credit",
    shout: "text-shout",
  };
  const { container, root } = renderBadge(
    <>
      {Object.keys(expectedClasses).map((variant) => (
        <StatusBadge key={variant} variant={variant} data-variant={variant}>
          {variant}
        </StatusBadge>
      ))}
    </>,
  );

  Object.entries(expectedClasses).forEach(([variant, expectedClass]) => {
    expect(container.querySelector(`[data-variant="${variant}"]`).classList.contains(expectedClass)).toBe(true);
  });

  act(() => root.unmount());
});

test("renders an icon, merges caller classes, and falls back safely", () => {
  const { container, root } = renderBadge(
    <StatusBadge
      variant="not-a-status"
      icon={<svg data-testid="badge-icon" aria-hidden="true" />}
      className="mt-4"
      data-testid="badge"
    >
      Unknown state
    </StatusBadge>,
  );
  const badge = container.querySelector('[data-testid="badge"]');

  ["bg-muted", "text-muted-foreground", "mt-4"].forEach((className) => {
    expect(badge.classList.contains(className)).toBe(true);
  });
  expect(badge.querySelector('[data-testid="badge-icon"]')).toBeTruthy();
  expect(badge.textContent).toBe("Unknown state");

  act(() => root.unmount());
});
