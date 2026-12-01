import { act } from "react";
import { createRoot } from "react-dom/client";
import * as pieDayApi from "../features/pieDay/pieDayApi";
import PieDayAdmin from "./PieDayAdmin";

const mockNavigate = jest.fn();
const mockLocation = { search: "" };

jest.mock("react-router-dom", () => ({
  useLocation: () => mockLocation,
  useNavigate: () => mockNavigate,
}), { virtual: true });

jest.mock("../features/pieDay/pieDayApi", () => ({
  cancelPieDayReview: jest.fn(),
  createPieDayMenuItem: jest.fn(),
  createPieDayReview: jest.fn(),
  deletePieDayMenuItem: jest.fn(),
  permanentlyDeletePieDayMenuItem: jest.fn(),
  downloadPieDayFinal: jest.fn(),
  finalizePieDay: jest.fn(),
  getPieDayMenu: jest.fn(),
  getPieDayOrders: jest.fn(),
  getPieDayStatus: jest.fn(),
  startPieDay: jest.fn(),
  updatePieDayConfig: jest.fn(),
  updatePieDayMenuItem: jest.fn(),
  archivePieDayBakery: jest.fn(),
  permanentlyDeletePieDayBakery: jest.fn(),
  createPieDayBakery: jest.fn(),
  createPieDayRefund: jest.fn(),
  createPieDayOrderAdjustment: jest.fn(),
  getPieDayBakeries: jest.fn(),
  getPieDayHistory: jest.fn(),
  importPieDayBakeries: jest.fn(),
  previewPieDayBakeryImport: jest.fn(),
  restartPieDay: jest.fn(),
  savePieDayMenuToBakery: jest.fn(),
  updatePieDayBakery: jest.fn(),
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const renderAdmin = () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(<PieDayAdmin />));
  return { container, root };
};

const settleLoad = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

beforeEach(() => {
  Object.values(pieDayApi).forEach((apiFunction) => {
    if (typeof apiFunction !== "function") return;
    apiFunction.mockReset();
    apiFunction.mockResolvedValue([]);
  });
  pieDayApi.getPieDayStatus.mockResolvedValue({ id: "event-1", status: "active", bakery_name: "Central Bakery" });
  mockNavigate.mockReset();
  mockLocation.search = "";
});

afterEach(() => {
  document.body.innerHTML = "";
});

test("returns to employee selection for the employee-screen entry path", async () => {
  mockLocation.search = "?return=employee-select";
  const { container, root } = renderAdmin();

  await settleLoad();

  const backButton = container.querySelector('[data-testid="pie-day-admin-back-btn"]');
  expect(backButton.textContent).toContain("Back to Employee selection");
  act(() => backButton.click());
  expect(mockNavigate).toHaveBeenCalledWith("/employee-select");
  act(() => root.unmount());
});

test("keeps the committee centre as the safe default return", async () => {
  mockLocation.search = "?return=unrecognised";
  const { container, root } = renderAdmin();

  await settleLoad();

  const backButton = container.querySelector('[data-testid="pie-day-admin-back-btn"]');
  expect(backButton.textContent).toContain("Back to Committee centre");
  act(() => backButton.click());
  expect(mockNavigate).toHaveBeenCalledWith("/committee-dashboard");
  act(() => root.unmount());
});

test("shows JSON aggregate and individual review tabs without workbook downloads", async () => {
  pieDayApi.getPieDayStatus.mockResolvedValue({
    id: "event-1",
    status: "final_review",
    bakery_name: "Central Bakery",
    bakery_phone: "09 555 0100",
    review: {
      gross_total: 12,
      order_count: 1,
      item_totals: [{ item_name: "Apple pie", quantity: 2, total: 12 }],
      employee_totals: [{ employee_id: "employee-1", employee_name: "Pat Tester", total: 12 }],
      individual_snapshot: [],
      orders: [{ id: "order-1", employee_name: "Pat Tester", status: "submitted", total_amount: 12, items: [{ menu_item_name: "Apple pie", quantity: 2, line_total: 12 }] }],
    },
  });
  pieDayApi.getPieDayOrders.mockResolvedValue([{ id: "order-1", employee_name: "Pat Tester", status: "submitted", total_amount: 12 }]);
  const { container, root } = renderAdmin();

  await settleLoad();

  expect(container.querySelector('[data-testid="pie-day-review-aggregate-tab"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="pie-day-review-individual-tab"]')).not.toBeNull();
  expect(container.textContent).not.toContain("Download final workbook");
  expect(container.textContent).not.toContain("Draft sheet");
  expect(container.textContent).toContain("Apple pie");
  expect(container.textContent).toContain("Pie Day order review");
  expect(container.textContent).toContain("Confirm the bakery order");
  expect(container.textContent).toContain("Check the combined item quantities and prices above.");
  expect(container.textContent).toContain("09 555 0100");
  const aggregateSnapshot = container.querySelector('[data-testid="pie-day-review-aggregate"]');
  expect(aggregateSnapshot).not.toBeNull();
  expect(aggregateSnapshot.textContent).toContain("Combined total");
  expect(aggregateSnapshot.textContent).not.toContain("Employees");
  expect(aggregateSnapshot.textContent).not.toContain("Orders");
  expect(container.querySelector('[data-testid="pie-day-review-individual"]')).toBeNull();
  await act(async () => {
    container.querySelector('[data-testid="pie-day-review-individual-tab"]').click();
    await Promise.resolve();
  });
  const individualSnapshot = container.querySelector('[data-testid="pie-day-review-individual"]');
  expect(container.querySelector('[data-testid="pie-day-review-aggregate"]')).toBeNull();
  expect(individualSnapshot).not.toBeNull();
  expect(individualSnapshot.textContent).toContain("Pat Tester");
  expect(individualSnapshot.textContent).toContain("2 × Apple pie");
  expect(individualSnapshot.textContent).toContain("$12.00");
  act(() => root.unmount());
});

test("expands finalized history with immutable aggregate and individual snapshots", async () => {
  pieDayApi.getPieDayStatus.mockResolvedValue({ id: "event-2", status: "finalized", bakery_name: "Central Bakery", employee_totals_snapshot: [{ employee_id: "employee-1", employee_name: "Pat Tester", total: 12 }] });
  pieDayApi.getPieDayHistory.mockResolvedValue([{
    id: "event-2",
    event_date: "2026-08-11",
    bakery_name: "Central Bakery",
    gross_sales: 12,
    refunds: 0,
    net_sales: 12,
    aggregate_snapshot: { item_totals: [{ item_name: "Apple pie", quantity: 2, total: 12 }], employee_totals: [{ employee_name: "Pat Tester", total: 12 }] },
    individual_snapshot: [{ id: "order-1", employee_name: "Pat Tester", total_amount: 12, items: [{ menu_item_name: "Apple pie", quantity: 2, line_total: 12 }] }],
  }]);
  const { container, root } = renderAdmin();

  await settleLoad();

  const historyButton = Array.from(container.querySelectorAll("nav button")).find((button) => button.textContent.includes("History"));
  act(() => historyButton.click());
  expect(container.textContent).toContain("Aggregate snapshot");
  expect(container.textContent).toContain("Individual order snapshot");
  expect(container.textContent).toContain("Apple pie");
  const aggregateSnapshot = container.querySelector('[data-testid="pie-day-history-aggregate-event-2"]');
  const individualSnapshot = container.querySelector('[data-testid="pie-day-history-individual-event-2"]');
  expect(aggregateSnapshot.textContent).not.toContain("Pat Tester");
  expect(individualSnapshot.textContent).toContain("Pat Tester");
  expect(individualSnapshot.textContent).toContain("2 × Apple pie");
  expect(container.textContent).not.toContain("Finalized JSON snapshots are read-only.");
  act(() => root.unmount());
});

test("opens the item-level correction panel for the newest finalized order", async () => {
  pieDayApi.getPieDayStatus.mockResolvedValue({ id: "event-3", status: "finalized", bakery_name: "Central Bakery" });
  pieDayApi.getPieDayHistory.mockResolvedValue([{
    id: "event-3",
    event_date: "2026-08-11",
    bakery_name: "Central Bakery",
    gross_sales: 12,
    refunds: 0,
    net_sales: 12,
    aggregate_snapshot: { item_totals: [{ menu_item_id: "item-1", item_name: "Apple pie", quantity: 2, total: 12 }] },
    individual_snapshot: [{ id: "order-3", employee_name: "Pat Tester", total_amount: 12, items: [{ menu_item_id: "item-1", menu_item_name: "Apple pie", quantity: 2, price_at_time: 6, line_total: 12 }] }],
  }]);
  const { container, root } = renderAdmin();

  await settleLoad();
  const historyButton = Array.from(container.querySelectorAll("nav button")).find((button) => button.textContent.includes("History"));
  act(() => historyButton.click());
  const adjustButton = Array.from(container.querySelectorAll("button")).find((button) => button.textContent.includes("Refund or adjust this order"));
  act(() => adjustButton.click());
  expect(document.body.textContent).toContain("Refund or adjust Pat Tester");
  expect(document.body.textContent).toContain("Quantity supplied");
  expect(document.body.textContent).toContain("Price each");
  expect(document.body.querySelector('input[inputmode="numeric"]')).not.toBeNull();
  expect(document.body.querySelector('input[inputmode="decimal"]')).not.toBeNull();
  act(() => root.unmount());
});

test("requires confirmation before cancelling an in-progress review", async () => {
  pieDayApi.getPieDayStatus.mockResolvedValue({
    id: "event-4",
    status: "final_review",
    bakery_name: "Central Bakery",
    review: { gross_total: 12, order_count: 1, item_totals: [], employee_totals: [], orders: [] },
  });
  pieDayApi.cancelPieDayReview.mockResolvedValue({});
  const { container, root } = renderAdmin();

  await settleLoad();

  const cancelButton = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Cancel review");
  act(() => cancelButton.click());
  expect(pieDayApi.cancelPieDayReview).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("Cancel the current Pie Day review?");

  const confirmButton = Array.from(document.body.querySelectorAll('[role="alertdialog"] button')).find((button) => button.textContent === "Cancel review");
  act(() => confirmButton.click());
  await settleLoad();
  expect(pieDayApi.cancelPieDayReview).toHaveBeenCalledWith("event-4");

  act(() => root.unmount());
});

test("shows a reload-derived dirty menu save and confirms before replacing the saved profile", async () => {
  const eventMenu = [{ id: "event-item", name: "Apple pie", description: "", price: 7, available: true }];
  const changedProfile = { id: "bakery-1", name: "Central Bakery", active: true, menu_items: [{ id: "saved-item", name: "Apple pie", description: "", price: 6, available: true }] };
  const matchingProfile = { ...changedProfile, menu_items: [{ id: "new-profile-item", name: "Apple pie", description: "", price: 7, available: true }] };
  pieDayApi.getPieDayStatus.mockResolvedValue({ id: "event-1", status: "active", bakery_id: "bakery-1", bakery_name: "Central Bakery" });
  pieDayApi.getPieDayMenu.mockResolvedValue(eventMenu);
  pieDayApi.getPieDayBakeries.mockResolvedValueOnce([changedProfile]).mockResolvedValue([matchingProfile]);
  pieDayApi.savePieDayMenuToBakery.mockResolvedValue({});
  const { container, root } = renderAdmin();

  await settleLoad();

  expect(container.querySelector('[data-testid="pie-day-menu-save-notice"]')).not.toBeNull();
  const saveButton = container.querySelector('[data-testid="save-pie-day-menu-btn"]');
  act(() => saveButton.click());
  expect(pieDayApi.savePieDayMenuToBakery).not.toHaveBeenCalled();
  const alert = document.body.querySelector('[role="alertdialog"]');
  expect(alert.textContent).toContain("replaces Central Bakery's saved menu for future Pie Days");

  const confirmButton = Array.from(alert.querySelectorAll("button")).find((button) => button.textContent === "Save menu");
  act(() => confirmButton.click());
  await settleLoad();
  expect(pieDayApi.savePieDayMenuToBakery).toHaveBeenCalledWith("event-1");
  expect(container.querySelector('[data-testid="pie-day-menu-save-notice"]')).toBeNull();

  act(() => root.unmount());
});

test("edits a saved bakery menu before Pie Day is started", async () => {
  const profile = {
    id: "bakery-1",
    name: "Central Bakery",
    phone: "09 555 0100",
    address: "1 Main Street",
    active: true,
    menu_items: [{ id: "saved-item", name: "Apple pie", description: "Classic", price: 6, available: true }],
  };
  pieDayApi.getPieDayStatus.mockResolvedValue({ status: "not_started" });
  pieDayApi.getPieDayBakeries.mockResolvedValue([profile]);
  pieDayApi.updatePieDayBakery.mockResolvedValue({ ...profile, menu_items: [{ ...profile.menu_items[0], price: 7 }] });
  const { container, root } = renderAdmin();

  await settleLoad();

  const bakeryButton = Array.from(container.querySelectorAll("nav button")).find((button) => button.textContent.includes("Bakery & menu"));
  act(() => bakeryButton.click());
  const bakerySelect = container.querySelector('button[aria-haspopup="dialog"]');
  act(() => bakerySelect.click());
  const bakeryOption = Array.from(document.body.querySelectorAll("[cmdk-item]")).find((option) => option.textContent.includes("Central Bakery"));
  act(() => bakeryOption.click());

  const editButton = Array.from(container.querySelectorAll("button")).find((button) => button.textContent.trim() === "Edit");
  act(() => editButton.click());
  const saveButton = Array.from(document.body.querySelectorAll("button")).find((button) => button.textContent.trim() === "Save item");
  act(() => saveButton.click());
  await settleLoad();

  expect(pieDayApi.updatePieDayBakery).toHaveBeenCalledWith("bakery-1", expect.objectContaining({
    name: "Central Bakery",
    menu_items: [expect.objectContaining({ id: "saved-item", price: 6 })],
  }));
  expect(container.textContent).toContain("Editing Central Bakery's saved menu here does not start Pie Day.");
  expect(container.textContent).toContain("$7.00");
  act(() => root.unmount());
});
