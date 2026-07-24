import {
  canAddBeerShoutItem,
  getUnusuallyLargeCartItems,
  requiresLargeOrderConfirmation,
  getBeerShoutBannerText,
  getBeerShoutCartBreakdown,
  getBeerShoutCartTotal,
  shouldOfferBeerShout,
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

  it("keeps non-alcoholic items in the recipient total when a shout is selected", () => {
    const cart = [
      { id: "beer", category: "Drinks (Alcoholic)", price: 3.5, quantity: 1 },
      { id: "soda", category: "Drinks (Non Alcoholic)", price: 4, quantity: 2 },
    ];

    expect(getBeerShoutCartBreakdown(cart, { id: "shout-1" })).toEqual({
      shoutTotal: 3.5,
      paidTotal: 8,
    });
    expect(getBeerShoutCartTotal(14.5, { id: "shout-1" }, cart)).toBe(8);
    expect(getBeerShoutCartTotal(14.5, null, cart)).toBe(14.5);
  });

  it("blocks an item when its normal price would exceed the selected shout balance", () => {
    const selectedShout = { remaining_amount: 2.5 };
    const corona = { id: "corona", category: "Drinks (Alcoholic)", price: 3.5 };

    expect(canAddBeerShoutItem([], corona, selectedShout)).toBe(false);
    expect(canAddBeerShoutItem([{ id: "corona", category: "Drinks (Alcoholic)", price: 2.5, quantity: 1 }], { id: "corona", category: "Drinks (Alcoholic)", price: 2.5 }, { remaining_amount: 5 })).toBe(true);
    expect(canAddBeerShoutItem([{ id: "corona", category: "Drinks (Alcoholic)", price: 2.5, quantity: 1 }], { id: "corona", category: "Drinks (Alcoholic)", price: 2.5 }, { remaining_amount: 4.99 })).toBe(false);
    expect(canAddBeerShoutItem([], { id: "soda", category: "Drinks (Non Alcoholic)", price: 4 }, selectedShout)).toBe(true);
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

  it("offers the alcohol choice only when an active Beer Shout exists", () => {
    expect(shouldOfferBeerShout({
      browseMode: "category",
      category: "Drinks (Alcoholic)",
      selectedShout: null,
      activeShouts: [],
    })).toBe(false);

    expect(shouldOfferBeerShout({
      browseMode: "category",
      category: "Drinks (Alcoholic)",
      selectedShout: null,
      activeShouts: [{ id: "shout-1" }],
    })).toBe(true);
  });
});
