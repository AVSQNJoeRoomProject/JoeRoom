import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";

import SearchableSelect from "./SearchableSelect";
import SegmentedControl from "./SegmentedControl";
import StatePanel from "./StatePanel";

global.IS_REACT_ACT_ENVIRONMENT = true;

if (!global.ResizeObserver) {
  global.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

if (!HTMLElement.prototype.hasPointerCapture) {
  HTMLElement.prototype.hasPointerCapture = () => false;
  HTMLElement.prototype.setPointerCapture = () => {};
  HTMLElement.prototype.releasePointerCapture = () => {};
}

if (!HTMLElement.prototype.scrollIntoView) {
  HTMLElement.prototype.scrollIntoView = () => {};
}

const renderControl = (element) => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(element));
  return { container, root };
};

afterEach(() => {
  document.body.innerHTML = "";
});

test("state panels expose their state and retry action", () => {
  const retry = jest.fn();
  const { container, root } = renderControl(
    <StatePanel variant="error" title="Unavailable" actionLabel="Try again" onAction={retry} />,
  );

  expect(container.querySelector('[data-state="error"]')).toBeTruthy();
  act(() => container.querySelector("button").click());
  expect(retry).toHaveBeenCalledTimes(1);

  act(() => root.unmount());
});

test("segmented controls behave as keyboard-accessible radio groups", () => {
  const change = jest.fn();
  const { container, root } = renderControl(
    <SegmentedControl
      ariaLabel="Stock location"
      value="ready"
      onValueChange={change}
      options={[{ value: "ready", label: "Ready" }, { value: "storage", label: "Storage" }]}
    />,
  );
  const radios = container.querySelectorAll('[role="radio"]');

  expect(container.querySelector('[role="radiogroup"]').getAttribute("aria-label")).toBe("Stock location");
  expect(radios[0].getAttribute("aria-checked")).toBe("true");
  act(() => radios[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
  expect(change).toHaveBeenCalledWith("storage");

  act(() => root.unmount());
});

test("searchable selects show the current value and return the original option value", () => {
  const change = jest.fn();
  const { container, root } = renderControl(
    <SearchableSelect
      label="Employee"
      value="employee-1"
      onValueChange={change}
      options={[{ id: "employee-1", name: "Alex" }, { id: "employee-2", name: "Bailey" }]}
      getOptionValue={(option) => option.id}
      getOptionLabel={(option) => option.name}
      getOptionKeywords={(option) => `${option.name} ${option.id}`}
    />,
  );
  const trigger = container.querySelector('button[aria-haspopup="dialog"]');

  expect(trigger.textContent).toContain("Alex");
  act(() => trigger.click());
  const bailey = [...document.body.querySelectorAll("[cmdk-item]")]
    .find((option) => option.textContent.includes("Bailey"));
  expect(bailey).toBeTruthy();
  act(() => bailey.click());
  expect(change).toHaveBeenCalledWith("employee-2");

  act(() => root.unmount());
});
