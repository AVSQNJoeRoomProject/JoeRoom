import { pieDaySetupIsAvailable } from "./pieDayUi";

test("allows a closed-event setup entry on a local Tuesday only", () => {
  expect(pieDaySetupIsAvailable({ status: "not_started" }, new Date(2026, 7, 11, 12))).toBe(true);
  expect(pieDaySetupIsAvailable({ status: "not_started" }, new Date(2026, 7, 12, 12))).toBe(false);
});

test("suppresses a finalized event until the following local Tuesday", () => {
  const finalized = { status: "finalized", event_date: "2026-08-11" };
  expect(pieDaySetupIsAvailable(finalized, new Date(2026, 7, 11, 12))).toBe(false);
  expect(pieDaySetupIsAvailable(finalized, new Date(2026, 7, 17, 12))).toBe(false);
  expect(pieDaySetupIsAvailable(finalized, new Date(2026, 7, 18, 12))).toBe(true);
});

test("keeps active and final-review entry points visible outside Tuesday", () => {
  const monday = new Date(2026, 7, 10, 12);
  expect(pieDaySetupIsAvailable({ status: "active" }, monday)).toBe(true);
  expect(pieDaySetupIsAvailable({ status: "final_review" }, monday)).toBe(true);
});
