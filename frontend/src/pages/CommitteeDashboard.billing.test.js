import { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import CommitteeDashboard from './CommitteeDashboard';

const mockNavigate = jest.fn();
const mountedRoots = [];

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    get: jest.fn(),
  },
}));

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}), { virtual: true });

global.IS_REACT_ACT_ENVIRONMENT = true;

const dashboardStats = {
  orders_waiting: 0,
  total_sales: 999.99,
  low_stock_items: 0,
  blacklisted_employees: 0,
  active_employees: 4,
};

const billingCycle = {
  can_freeze: true,
  pending_frozen_cycle: null,
  orders_waiting: 0,
  merch_purchases_waiting: 2,
  beer_shout_settlements_waiting: 1,
  pie_day_ledger_entries_waiting: 3,
  total_amount: 42.75,
};

const renderDashboard = () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  act(() => root.render(<CommitteeDashboard />));
  return { container, root };
};

const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

beforeEach(() => {
  axios.get.mockImplementation((url) => (
    url.includes('/reports/dashboard')
      ? Promise.resolve({ data: dashboardStats })
      : Promise.resolve({ data: billingCycle })
  ));
  mockNavigate.mockReset();
});

afterEach(() => {
  mountedRoots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  jest.clearAllMocks();
});

test('uses all current billing entry counts and total instead of dashboard sales', async () => {
  const { container } = renderDashboard();
  await flush();

  expect(axios.get).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain('6 billing entries waiting to freeze');
  expect(container.textContent).toContain('2 Merch purchases');
  expect(container.textContent).toContain('1 Beer Shout settlement');
  expect(container.textContent).toContain('3 Pie Day ledger entries');
  expect(container.textContent).toContain('$42.75 is ready for the tick-transfer workbook.');

  const ordersSummary = container.querySelector('[data-testid="summary-orders-btn"]');
  expect(ordersSummary.textContent).toContain('Orders waiting');
  expect(ordersSummary.textContent).toContain('$42.75 total across current billing entries');
  expect(ordersSummary.querySelector('.tabular-nums').textContent).toBe('0');
  expect(container.textContent).not.toContain('No billing entries are waiting to freeze');
});
