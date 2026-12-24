import { act } from "react";
import { createRoot } from "react-dom/client";
import axios from "axios";
import EmployeeManagement from "./EmployeeManagement";

const mockNavigate = jest.fn();
const mountedRoots = [];

jest.mock("axios", () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock("react-router-dom", () => ({
  useNavigate: () => mockNavigate,
}), { virtual: true });

jest.mock("sonner", () => ({
  toast: {
    error: jest.fn(),
    success: jest.fn(),
  },
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const activeEmployee = {
  id: "survivor-card",
  service_number: "SURV-1",
  first_name: "Alex",
  last_name: "Taylor",
  display_name: "Taylor, Alex",
  balance: 10.5,
  active: true,
  temporary: false,
  blacklisted: false,
  committee_blacklisted: false,
  photo: null,
};

const archivedEmployee = {
  id: "source-card",
  service_number: "SRC-9",
  first_name: "Alex",
  last_name: "Taylor",
  display_name: "Taylor, Alex",
  balance: -4.25,
  active: false,
  temporary: true,
  blacklisted: false,
  committee_blacklisted: false,
  photo: null,
};

const mergedEmployee = {
  ...archivedEmployee,
  id: "merged-card",
  service_number: "MERGED-4",
  merged_into_employee_id: activeEmployee.id,
};

const renderEmployees = () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  act(() => root.render(<EmployeeManagement />));
  return { container, root };
};

const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
});

const chooseArchivedFilter = (container) => {
  const filter = [...container.querySelectorAll('[role="radio"]')].find((button) => button.textContent.includes("Archived"));
  act(() => filter.click());
};

const clickButtonWithText = (root, text) => {
  const button = [...root.querySelectorAll("button")].find((candidate) => candidate.textContent.trim() === text);
  if (!button) throw new Error(`Could not find button: ${text}`);
  act(() => button.click());
  return button;
};

const openPermanentDeleteConfirmation = (container, employeeId) => {
  act(() => container.querySelector(`[data-testid="delete-card-${employeeId}"]`).click());
  const firstAlert = document.body.querySelector('[role="alertdialog"]');
  expect(firstAlert).not.toBeNull();
  clickButtonWithText(firstAlert, "Continue");
  return document.body.querySelector('[role="alertdialog"]');
};

beforeEach(() => {
  axios.get.mockResolvedValue({ data: [activeEmployee, archivedEmployee] });
  axios.post.mockResolvedValue({ data: { message: "Duplicate cards resolved" } });
  axios.put.mockResolvedValue({ data: {} });
  axios.delete.mockResolvedValue({ data: { message: "Archived card permanently removed" } });
  mockNavigate.mockReset();
});

afterEach(() => {
  mountedRoots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = "";
  jest.clearAllMocks();
});

test("uses an Archived filter and keeps labeled card actions reachable", async () => {
  const { container } = renderEmployees();
  await flush();

  expect(container.textContent).toContain("Archived 1");
  chooseArchivedFilter(container);

  const archivedCard = container.querySelector('[data-testid="archived-employee-card-source-card"]');
  expect(archivedCard).not.toBeNull();
  expect(archivedCard.textContent).toContain("Archived");
  expect(archivedCard.querySelector('[data-testid="restore-employee-source-card"]').textContent).toContain("Restore");
  expect(archivedCard.querySelector('[data-testid="transfer-ticks-source-card"]').textContent).toContain("Transfer ticks");
  expect(archivedCard.querySelector('[data-testid="delete-card-source-card"]').textContent).toContain("Delete card");
  expect(container.querySelector('[data-testid="archived-employee-card-survivor-card"]')).toBeNull();
});

test("cancelled permanent deletion makes no request", async () => {
  const { container } = renderEmployees();
  await flush();
  chooseArchivedFilter(container);

  const alert = openPermanentDeleteConfirmation(container, archivedEmployee.id);
  expect(alert.textContent).toContain("SRC-9");
  expect(alert.textContent).toContain("cannot be restored");
  clickButtonWithText(alert, "Cancel");
  await flush();

  expect(axios.delete).not.toHaveBeenCalled();
});

test("confirms permanent deletion once and refreshes the roster", async () => {
  let roster = [activeEmployee, archivedEmployee];
  axios.get.mockImplementation(() => Promise.resolve({ data: roster }));
  axios.delete.mockImplementation(async () => {
    roster = [activeEmployee];
    return { data: { message: "Archived card permanently removed" } };
  });

  const { container } = renderEmployees();
  await flush();
  chooseArchivedFilter(container);

  const alert = openPermanentDeleteConfirmation(container, archivedEmployee.id);
  const confirm = [...alert.querySelectorAll("button")].find((button) => button.textContent.includes("Delete card permanently"));
  act(() => {
    confirm.click();
    confirm.click();
  });
  await flush();

  expect(axios.delete).toHaveBeenCalledTimes(1);
  expect(axios.delete).toHaveBeenCalledWith(expect.stringMatching(/\/api\/employees\/source-card\/permanent$/));
  expect(container.textContent).toContain("permanently removed");
  expect(container.querySelector('[data-testid="archived-employee-card-source-card"]')).toBeNull();
});

test("keeps a protected deletion reason visible after the API refuses", async () => {
  const protectedReason = "This employee appears in a billing cycle, so their card must stay archived.";
  axios.delete.mockRejectedValue({ response: { data: { detail: protectedReason } } });

  const { container } = renderEmployees();
  await flush();
  chooseArchivedFilter(container);
  const alert = openPermanentDeleteConfirmation(container, archivedEmployee.id);
  clickButtonWithText(alert, "Delete card permanently");
  await flush();

  expect(axios.delete).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[role="alert"]').textContent).toContain(protectedReason);
  expect(document.body.querySelector('[role="alertdialog"]').textContent).toContain(protectedReason);

  const openAlert = document.body.querySelector('[role="alertdialog"]');
  clickButtonWithText(openAlert, "Cancel");
  expect(container.querySelector('[role="alert"]').textContent).toContain(protectedReason);
});

test("prefills manual transfer from an archived source and transfers only after confirmation", async () => {
  let roster = [activeEmployee, archivedEmployee];
  axios.get.mockImplementation((url) => {
    if (url.includes("duplicate-preview")) {
      return Promise.resolve({
        data: {
          survivor: activeEmployee,
          duplicate: archivedEmployee,
          survivor_summary: { orders: 1 },
          duplicate_summary: { orders: 2, unexported_order_total: 3.5 },
          warning: "old API warning text is not used as the transfer instruction",
        },
      });
    }
    return Promise.resolve({ data: roster });
  });
  axios.post.mockImplementation(async (url) => {
    if (url.includes("resolve-duplicate")) {
      roster = [{ ...activeEmployee, balance: 6.25, active: true }];
      return { data: { message: "Ticks transferred and source merged" } };
    }
    return { data: {} };
  });

  const { container } = renderEmployees();
  await flush();
  chooseArchivedFilter(container);
  act(() => container.querySelector('[data-testid="transfer-ticks-source-card"]').click());

  expect(container.querySelector('[data-testid="duplicate-source-select"]').value).toBe("source-card");
  expect(container.querySelector('[data-testid="duplicate-survivor-select"]').value).toBe("");
  expect(container.textContent).toContain("Transfer source preselected");
  expect(axios.post).not.toHaveBeenCalled();

  const survivorSelect = container.querySelector('[data-testid="duplicate-survivor-select"]');
  act(() => {
    survivorSelect.value = "survivor-card";
    survivorSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await flush();
  clickButtonWithText(container, "Compare cards");
  await flush();

  expect(axios.get).toHaveBeenCalledWith(expect.stringMatching(/\/api\/employees\/duplicate-preview$/), {
    params: { survivor_id: "survivor-card", duplicate_id: "source-card" },
  });
  expect(container.textContent).toContain("Service no. SURV-1");
  expect(container.textContent).toContain("Service no. SRC-9");
  expect(container.textContent).toContain("open ticks $3.50");
  expect(container.textContent).toContain("Resulting survivor balance: $6.25");

  act(() => container.querySelector('[data-testid="same-person-confirmation"]').click());
  clickButtonWithText(container, "Review transfer and merge");
  const transferAlert = document.body.querySelector('[role="alertdialog"]');
  expect(transferAlert.textContent).toContain("transfers open ticks, other live charges");
  expect(transferAlert.textContent).toContain("Frozen bills remain unchanged");
  clickButtonWithText(transferAlert, "Cancel");
  expect(axios.post).not.toHaveBeenCalled();

  clickButtonWithText(container, "Review transfer and merge");
  const confirmedAlert = document.body.querySelector('[role="alertdialog"]');
  clickButtonWithText(confirmedAlert, "Transfer ticks and merge");
  await flush();

  expect(axios.post).toHaveBeenCalledTimes(1);
  expect(axios.post).toHaveBeenCalledWith(expect.stringMatching(/\/api\/employees\/resolve-duplicate$/), {
    survivor_id: "survivor-card",
    duplicate_id: "source-card",
    reason: "Joe Bill roster identity is authoritative",
  });
  expect(container.textContent).toContain("Duplicate cards resolved");
  expect(container.querySelector('[data-testid="archived-employee-card-source-card"]')).toBeNull();
});

test("does not treat different display names as an automatic transfer", async () => {
  const differentlyNamedSource = {
    ...archivedEmployee,
    first_name: "Jordan",
    last_name: "Morgan",
    display_name: "Morgan, Jordan",
  };
  axios.get.mockImplementation((url) => {
    if (url.includes("duplicate-preview")) {
      return Promise.resolve({
        data: {
          survivor: activeEmployee,
          duplicate: differentlyNamedSource,
          survivor_summary: {},
          duplicate_summary: { unexported_order_total: 0 },
        },
      });
    }
    return Promise.resolve({ data: [activeEmployee, differentlyNamedSource] });
  });

  const { container } = renderEmployees();
  await flush();
  chooseArchivedFilter(container);
  act(() => container.querySelector('[data-testid="transfer-ticks-source-card"]').click());

  const survivorSelect = container.querySelector('[data-testid="duplicate-survivor-select"]');
  act(() => {
    survivorSelect.value = "survivor-card";
    survivorSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  clickButtonWithText(container, "Compare cards");
  await flush();

  expect(container.textContent).toContain("These display names differ");
  const review = [...container.querySelectorAll("button")].find((button) => button.textContent.trim() === "Review transfer and merge");
  expect(review.disabled).toBe(true);
  expect(axios.post).not.toHaveBeenCalled();
});

test("invalidates a transfer preview when either card changes", async () => {
  const survivor = { ...activeEmployee };
  const source = { ...archivedEmployee };
  axios.get.mockImplementation((url) => {
    if (url.includes("duplicate-preview")) {
      return Promise.resolve({
        data: {
          survivor,
          duplicate: source,
          survivor_summary: {},
          duplicate_summary: { unexported_order_total: 1.5 },
        },
      });
    }
    return Promise.resolve({ data: [survivor, source] });
  });

  const { container } = renderEmployees();
  await flush();
  chooseArchivedFilter(container);
  act(() => container.querySelector('[data-testid="transfer-ticks-source-card"]').click());

  const survivorSelect = container.querySelector('[data-testid="duplicate-survivor-select"]');
  act(() => {
    survivorSelect.value = "survivor-card";
    survivorSelect.dispatchEvent(new Event("change", { bubbles: true }));
  });
  clickButtonWithText(container, "Compare cards");
  await flush();

  source.balance = -2.75;
  chooseArchivedFilter(container);

  expect(container.textContent).toContain("These cards changed or the selection is stale");
  const review = [...container.querySelectorAll("button")].find((button) => button.textContent.trim() === "Review transfer and merge");
  expect(review.disabled).toBe(true);
  expect(axios.post).not.toHaveBeenCalled();
});

test("keeps ambiguous Master rows ineligible for import", async () => {
  axios.post.mockImplementation((url) => {
    if (url.includes("import-master-preview")) {
      return Promise.resolve({
        data: {
          source_sheet: "Print BILLS",
          employees: [{
            display_name: "Taylor, Alex",
            first_name: "Alex",
            last_name: "Taylor",
            status: "ambiguous_duplicate",
          }],
          new_count: 0,
          already_exists_count: 0,
          potential_duplicate_count: 1,
          duplicate_names: [],
        },
      });
    }
    return Promise.resolve({ data: { message: "Should not import" } });
  });

  const { container } = renderEmployees();
  await flush();
  act(() => container.querySelector('[data-testid="import-master-workbook-btn"]').click());
  const input = document.body.querySelector('[data-testid="master-workbook-file-input"]');
  const file = new File(["synthetic workbook placeholder"], "Master.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  act(() => input.dispatchEvent(new Event("change", { bubbles: true })));
  await flush();

  const commit = document.body.querySelector('[data-testid="commit-master-workbook-import-btn"]');
  expect(document.body.textContent).toContain("Ambiguous rows are not eligible");
  expect(commit.disabled).toBe(true);
  act(() => commit.click());
  await flush();
  expect(axios.post).toHaveBeenCalledTimes(1);
  expect(axios.post.mock.calls[0][0]).toEqual(expect.stringMatching(/\/api\/employees\/import-master-preview$/));
});

test("keeps merged archived cards read-only and labels the surviving card", async () => {
  axios.get.mockResolvedValue({ data: [activeEmployee, mergedEmployee] });
  const { container } = renderEmployees();
  await flush();
  chooseArchivedFilter(container);

  const mergedCard = container.querySelector('[data-testid="archived-employee-card-merged-card"]');
  expect(mergedCard.textContent).toContain("Merged card");
  expect(mergedCard.textContent).toContain(activeEmployee.display_name);
  expect(mergedCard.querySelector('[data-testid="restore-employee-merged-card"]')).toBeNull();
  expect(mergedCard.querySelector('[data-testid="transfer-ticks-merged-card"]')).toBeNull();
  expect(mergedCard.querySelector('[data-testid="delete-card-merged-card"]')).toBeNull();
});
