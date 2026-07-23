import {
  canAddBeerShoutItem,
  getUnusuallyLargeCartItems,
  requiresLargeOrderConfirmation,
  getBeerShoutBannerText,
  getBeerShoutCartTotal,
} from "./beerShoutUi";

describe("Beer Shout UI helpers", () => {
  it("summarises one active shout with its remaining balance and time", () => {
    expect(
      getBeerShoutBannerText([
        {
          shouter_name: "Jason",
          remaining_amount: 18.5,
          expires_at: "2026-07-23T10:42:00.000Z",
        },
      ], new Date("2026-07-23T10:00:00.000Z")),
    ).toBe("Jason's shout is active — $18.50 left · 42 min remaining");
  });

  it("summarises several active shouts without exposing internal statuses", () => {
    expect(
      getBeerShoutBannerText([
        { remaining_amount: 18.5, expires_at: "2026-07-23T10:42:00.000Z" },
        { remaining_amount: 22, expires_at: "2026-07-23T10:18:00.000Z" },
        { remaining_amount: 31.5, expires_at: "2026-07-23T11:20:00.000Z" },
      ], new Date("2026-07-23T10:00:00.000Z")),
    ).toBe("3 beer shouts are active — $72.00 available · next one ends in 18 min");
  });

  it("shows a zero recipient total when a shout has been selected", () => {
    expect(getBeerShoutCartTotal(14.5, { id: "shout-1" })).toBe(0);
    expect(getBeerShoutCartTotal(14.5, null)).toBe(14.5);
  });

  it("blocks an item when its normal price would exceed the selected shout balance", () => {
    const selectedShout = { remaining_amount: 2.5 };
    const corona = { id: "corona", price: 3.5 };

    expect(canAddBeerShoutItem([], corona, selectedShout)).toBe(false);
    expect(canAddBeerShoutItem([{ id: "corona", price: 2.5, quantity: 1 }], { id: "corona", price: 2.5 }, { remaining_amount: 5 })).toBe(true);
    expect(canAddBeerShoutItem([{ id: "corona", price: 2.5, quantity: 1 }], { id: "corona", price: 2.5 }, { remaining_amount: 4.99 })).toBe(false);
  });

  it("flags every cart line with two or more of the same item for confirmation", () => {
    expect(getUnusuallyLargeCartItems([
      { id: "soda", name: "Soda", quantity: 10 },
      { id: "chips", name: "Chips", quantity: 1 },
      { id: "coke", name: "Coke", quantity: 2 },
    ])).toEqual([
      { id: "soda", name: "Soda", quantity: 10 },
      { id: "coke", name: "Coke", quantity: 2 },
    ]);
  });

  it("requires explicit true confirmation so a click event cannot bypass the warning", () => {
    const cart = [{ id: "soda", name: "Soda", quantity: 2 }];

    expect(requiresLargeOrderConfirmation(cart, { type: "click" })).toBe(true);
    expect(requiresLargeOrderConfirmation(cart, true)).toBe(false);
  });
});
