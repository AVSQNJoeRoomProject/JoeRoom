const ALL_SURFACE_UPDATE_NOTES = [
  {
    releasedOn: "2026-07-22",
    title: "A clearer cart while ordering",
    bullets: [
      "Your cart remains easy to find while you choose food and drinks.",
      "The cart shows the number of items and current total.",
    ],
  },
  {
    releasedOn: "2026-07-22",
    title: "Safer card and menu clean-up for the committee",
    bullets: [
      "The committee can remove unused archived test or duplicate cards and menu items.",
      "Records that are needed for orders or billing stay protected.",
    ],
  },
  {
    releasedOn: "2026-07-22",
    title: "More flexible billing dates",
    bullets: [
      "The committee can label a billing cycle with its real start and end dates.",
      "Purchases remain protected while a billing cycle is prepared.",
    ],
  },
  {
    releasedOn: "2026-07-22",
    title: "Easier ordering on the Surface Go",
    bullets: [
      "The ordering screen is arranged to be easier to use on the Surface Go.",
      "Food and drink categories are easier to reach while keeping your order visible.",
    ],
  },
];

export const SURFACE_UPDATE_NOTES = [...ALL_SURFACE_UPDATE_NOTES]
  .sort((left, right) => right.releasedOn.localeCompare(left.releasedOn))
  .slice(0, 4);
