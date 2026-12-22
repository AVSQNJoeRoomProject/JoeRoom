import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import BillingExport from './BillingExport';

const mockNavigate = jest.fn();
const mountedRoots = [];

jest.mock('axios', () => ({
  __esModule: true,
  default: { get: jest.fn(), post: jest.fn() },
}));

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}), { virtual: true });

global.IS_REACT_ACT_ENVIRONMENT = true;

const openCycle = {
  can_freeze: true,
  start_date: '2026-08-01',
  end_date: '2026-08-11',
  orders_waiting: 3,
  total_amount: 12.5,
  pending_frozen_cycle: null,
  freeze_blocker: null,
};

const frozenCycle = {
  ...openCycle,
  can_freeze: false,
  pending_frozen_cycle: {
    id: 7,
    cycle_name: 'August cycle',
    frozen_at: '2026-08-11T10:00:00Z',
    transfer_filename: 'ticks.xlsx',
  },
};

const blobError = (detail, status = 422) => {
  const error = new Error('Request failed');
  error.response = {
    status,
    data: new Blob([JSON.stringify({ detail })], { type: 'application/json' }),
  };
  return error;
};

const renderPage = () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  act(() => root.render(<BillingExport />));
  return container;
};

const settle = async () => act(async () => {
  for (let index = 0; index < 5; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
});

const buttonByText = (container, text) => [...container.querySelectorAll('button')]
  .find((button) => button.textContent.trim() === text);

const setInputValue = (input, value) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
};

beforeEach(() => {
  axios.get.mockImplementation((url) => {
    if (url.includes('/billing/cycles/current')) return Promise.resolve({ data: openCycle });
    if (url.endsWith('/billing/cycles')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: new Blob(['workbook']) });
  });
  axios.post.mockResolvedValue({ data: new Blob(['workbook']), headers: {} });
  mockNavigate.mockReset();
  window.URL.createObjectURL = jest.fn(() => 'blob:joeroom-test');
  window.URL.revokeObjectURL = jest.fn();
  jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
});

afterEach(() => {
  mountedRoots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

test('shows JSON validation detail from a blob and keeps the selected fields when the cycle stays open', async () => {
  let currentCalls = 0;
  axios.get.mockImplementation((url) => {
    if (url.includes('/billing/cycles/current')) {
      currentCalls += 1;
      return Promise.resolve({ data: openCycle });
    }
    if (url.endsWith('/billing/cycles')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: new Blob(['workbook']) });
  });
  axios.post.mockRejectedValue(blobError([
    { loc: ['body', 'start_date'], msg: 'The billing period is not available for transfer.', type: 'value_error' },
  ]));

  const container = renderPage();
  await settle();
  setInputValue(container.querySelector('[data-testid="billing-start-date"]'), '2026-08-03');
  setInputValue(container.querySelector('[data-testid="billing-end-date"]'), '2026-08-12');
  setInputValue(container.querySelector('input[placeholder="For example, August cycle"]'), 'August selected');

  act(() => buttonByText(container, 'Freeze and download ticks').click());
  act(() => buttonByText(document, 'Freeze and download').click());
  await settle();

  expect(container.textContent).toContain('start_date: The billing period is not available for transfer.');
  expect(container.textContent).toContain('The cycle is still open.');
  expect(container.querySelector('[data-testid="billing-start-date"]').value).toBe('2026-08-03');
  expect(container.querySelector('[data-testid="billing-end-date"]').value).toBe('2026-08-12');
  expect(container.querySelector('input[placeholder="For example, August cycle"]').value).toBe('August selected');
  expect(currentCalls).toBe(2);
  expect(axios.post).toHaveBeenCalledTimes(1);
  expect(axios.get.mock.calls[0][1]).toEqual({ params: { check_transfer: true } });
});

test('recovers the existing frozen-copy controls after a failed freeze response', async () => {
  let currentCalls = 0;
  axios.get.mockImplementation((url) => {
    if (url.includes('/billing/cycles/current')) {
      currentCalls += 1;
      return Promise.resolve({ data: currentCalls === 1 ? openCycle : frozenCycle });
    }
    if (url.endsWith('/billing/cycles')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: new Blob(['workbook']) });
  });
  axios.post.mockRejectedValue(blobError('The response ended before the workbook was returned.'));

  const container = renderPage();
  await settle();
  act(() => buttonByText(container, 'Freeze and download ticks').click());
  act(() => buttonByText(document, 'Freeze and download').click());
  await settle();

  expect(container.textContent).toContain('Freeze outcome needs confirmation');
  expect(container.textContent).toContain('A pending frozen cycle is present.');
  expect(buttonByText(container, 'Download frozen copy')).toBeTruthy();
  expect(buttonByText(container, 'Freeze and download ticks')).toBeUndefined();
  expect(currentCalls).toBe(2);
  expect(axios.post).toHaveBeenCalledTimes(1);
});

test('keeps Freeze disabled and asks for Refresh when the status check is unavailable', async () => {
  let currentCalls = 0;
  axios.get.mockImplementation((url) => {
    if (url.includes('/billing/cycles/current')) {
      currentCalls += 1;
      if (currentCalls === 1) return Promise.resolve({ data: openCycle });
      return Promise.reject(new Error('Status unavailable'));
    }
    if (url.endsWith('/billing/cycles')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: new Blob(['workbook']) });
  });
  axios.post.mockRejectedValue(blobError('The selected transfer is not valid.'));

  const container = renderPage();
  await settle();
  act(() => buttonByText(container, 'Freeze and download ticks').click());
  act(() => buttonByText(document, 'Freeze and download').click());
  await settle();

  expect(container.textContent).toContain('Could not confirm the billing cycle status');
  expect(container.textContent).toContain('Do not submit Freeze again');
  expect(container.textContent).toContain('Needs attention');
  expect(buttonByText(container, 'Freeze and download ticks').disabled).toBe(true);
  expect(currentCalls).toBe(2);

  axios.get.mockImplementation((url) => {
    if (url.includes('/billing/cycles/current')) return Promise.resolve({ data: openCycle });
    if (url.endsWith('/billing/cycles')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: new Blob(['workbook']) });
  });
  act(() => container.querySelector('[role="alert"] button').click());
  await settle();

  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(buttonByText(container, 'Freeze and download ticks').disabled).toBe(false);
});

test('locks Freeze with visible Refresh guidance after a stale manual refresh fails', async () => {
  let currentCalls = 0;
  axios.get.mockImplementation((url) => {
    if (url.includes('/billing/cycles/current')) {
      currentCalls += 1;
      return currentCalls === 1
        ? Promise.resolve({ data: openCycle })
        : Promise.reject(new Error('Refresh unavailable'));
    }
    if (url.endsWith('/billing/cycles')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: new Blob(['workbook']) });
  });

  const container = renderPage();
  await settle();
  act(() => buttonByText(container, 'Refresh').click());
  await settle();

  expect(container.textContent).toContain('Refresh needed before freezing');
  expect(container.textContent).toContain('Freeze is disabled until a successful status refresh.');
  expect(buttonByText(container, 'Freeze and download ticks').disabled).toBe(true);
  expect(currentCalls).toBe(2);

  axios.get.mockImplementation((url) => {
    if (url.includes('/billing/cycles/current')) return Promise.resolve({ data: openCycle });
    if (url.endsWith('/billing/cycles')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: new Blob(['workbook']) });
  });
  act(() => container.querySelector('[role="alert"] button').click());
  await settle();

  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(buttonByText(container, 'Freeze and download ticks').disabled).toBe(false);
});

test('locks Freeze when the post-freeze reload cannot confirm the new status', async () => {
  let currentCalls = 0;
  axios.get.mockImplementation((url) => {
    if (url.includes('/billing/cycles/current')) {
      currentCalls += 1;
      return currentCalls === 1
        ? Promise.resolve({ data: openCycle })
        : Promise.reject(new Error('Reload unavailable'));
    }
    if (url.endsWith('/billing/cycles')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: new Blob(['workbook']) });
  });

  const container = renderPage();
  await settle();
  act(() => buttonByText(container, 'Freeze and download ticks').click());
  act(() => buttonByText(document, 'Freeze and download').click());
  await settle();

  expect(container.textContent).toContain('Refresh needed before freezing');
  expect(buttonByText(container, 'Freeze and download ticks').disabled).toBe(true);
  expect(currentCalls).toBe(2);
  expect(axios.post).toHaveBeenCalledTimes(1);
});

test('preserves custom open-period inputs on Refresh and resets them for the next period', async () => {
  const nextOpenCycle = {
    ...openCycle,
    start_date: '2026-08-12',
    end_date: '2026-08-22',
  };
  let currentCalls = 0;
  axios.get.mockImplementation((url) => {
    if (url.includes('/billing/cycles/current')) {
      currentCalls += 1;
      const response = [openCycle, openCycle, frozenCycle, nextOpenCycle][Math.min(currentCalls - 1, 3)];
      return Promise.resolve({ data: response });
    }
    if (url.endsWith('/billing/cycles')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: new Blob(['workbook']) });
  });

  const container = renderPage();
  await settle();
  setInputValue(container.querySelector('[data-testid="billing-start-date"]'), '2026-08-03');
  setInputValue(container.querySelector('[data-testid="billing-end-date"]'), '2026-08-12');
  setInputValue(container.querySelector('input[placeholder="For example, August cycle"]'), 'August selected');

  act(() => buttonByText(container, 'Refresh').click());
  await settle();
  expect(container.querySelector('[data-testid="billing-start-date"]').value).toBe('2026-08-03');
  expect(container.querySelector('[data-testid="billing-end-date"]').value).toBe('2026-08-12');
  expect(container.querySelector('input[placeholder="For example, August cycle"]').value).toBe('August selected');

  act(() => buttonByText(container, 'Refresh').click());
  await settle();
  expect(buttonByText(container, 'Download frozen copy')).toBeTruthy();

  act(() => buttonByText(container, 'Refresh').click());
  await settle();
  expect(container.querySelector('[data-testid="billing-start-date"]').value).toBe('2026-08-12');
  expect(container.querySelector('[data-testid="billing-end-date"]').value).toBe('2026-08-22');
  expect(container.querySelector('input[placeholder="For example, August cycle"]').value).toBe('');
  expect(currentCalls).toBe(4);
});

test('surfaces the initial freeze blocker and disables Freeze without labeling the period empty', async () => {
  const blockedCycle = {
    ...openCycle,
    can_freeze: false,
    freeze_blocker: 'The transfer workbook is not available for this period.',
  };
  axios.get.mockImplementation((url) => {
    if (url.includes('/billing/cycles/current')) return Promise.resolve({ data: blockedCycle });
    if (url.endsWith('/billing/cycles')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: new Blob(['workbook']) });
  });

  const container = renderPage();
  await settle();

  expect(container.textContent).toContain('Needs attention');
  expect(container.textContent).toContain('The transfer workbook is not available for this period.');
  expect(container.textContent).not.toContain('Ready for next cycle');
  expect(container.querySelectorAll('[role="alert"]')).toHaveLength(1);
  expect(buttonByText(container, 'Freeze and download ticks').disabled).toBe(true);
  expect(axios.post).not.toHaveBeenCalled();
  expect(axios.get.mock.calls[0][1]).toEqual({ params: { check_transfer: true } });
});

test('shows snapshot GET validation detail without checking a different pending cycle', async () => {
  let currentCalls = 0;
  axios.get.mockImplementation((url) => {
    if (url.includes('/billing/cycles/current')) {
      currentCalls += 1;
      return Promise.resolve({ data: frozenCycle });
    }
    if (url.includes('/billing/cycles/7/transfer')) return Promise.reject(blobError('The frozen workbook is not available yet.'));
    if (url.endsWith('/billing/cycles')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: new Blob(['workbook']) });
  });

  const container = renderPage();
  await settle();
  act(() => buttonByText(container, 'Download frozen copy').click());
  await settle();

  expect(container.textContent).toContain('The frozen workbook is not available yet.');
  expect(container.textContent).toContain('Use Refresh to confirm the current cycle state');
  expect(currentCalls).toBe(1);
  expect(axios.post).not.toHaveBeenCalled();
});

test('checks status once after a frozen-copy handoff exception', async () => {
  let currentCalls = 0;
  axios.get.mockImplementation((url) => {
    if (url.includes('/billing/cycles/current')) {
      currentCalls += 1;
      return Promise.resolve({ data: frozenCycle });
    }
    if (url.includes('/billing/cycles/7/transfer')) return Promise.resolve({ data: new Blob(['workbook']) });
    if (url.endsWith('/billing/cycles')) return Promise.resolve({ data: [] });
    return Promise.resolve({ data: new Blob(['workbook']) });
  });
  window.URL.createObjectURL.mockImplementation(() => {
    throw new Error('Download handoff failed');
  });

  const container = renderPage();
  await settle();
  act(() => buttonByText(container, 'Download frozen copy').click());
  await settle();

  expect(container.textContent).toContain('A pending frozen cycle is still present.');
  expect(container.textContent).toContain('Download frozen copy again');
  expect(currentCalls).toBe(2);
  expect(axios.post).not.toHaveBeenCalled();
});
