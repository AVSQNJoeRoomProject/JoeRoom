import { act } from "react";
import { createRoot } from "react-dom/client";
import TouchNumberInput from "./TouchNumberInput";

global.IS_REACT_ACT_ENVIRONMENT = true;

const renderInput = (props) => {
  const container = document.createElement("div");
  const root = createRoot(container);
  act(() => {
    root.render(<TouchNumberInput {...props} />);
  });
  return { container, root };
};

test("provides large step buttons and allows exact keyboard entry", () => {
  const onChange = jest.fn();
  const { container, root } = renderInput({
    value: "22.5",
    onChange,
    step: 1,
    min: 0,
    allowDecimal: true,
    ariaLabel: "Balance",
  });

  const input = container.querySelector('input[aria-label="Balance"]');
  expect(input.inputMode).toBe("decimal");

  act(() => container.querySelector('[aria-label="Increase Balance"]').click());
  expect(onChange).toHaveBeenLastCalledWith("23.5");

  act(() => {
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
    valueSetter.call(input, "23.75");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(onChange).toHaveBeenLastCalledWith("23.75");

  expect(container.querySelector('[aria-label="Decrease Balance"]').className).toContain("min-h-14");
  expect(container.querySelector('[aria-label="Decrease Balance"]').className).not.toContain("h-12");

  act(() => {
    input.focus();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  expect(onChange).toHaveBeenLastCalledWith("21.5");

  act(() => root.unmount());
});
