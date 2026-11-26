import { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import CommitteeLogin from './CommitteeLogin';
import { MERCH_SESSION_STORAGE_KEY } from '../lib/merchSessionStorage';

const mockNavigate = jest.fn();
const mockToastError = jest.fn();
const mountedRoots = [];

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    post: jest.fn(),
  },
}));

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}), { virtual: true });

jest.mock('sonner', () => ({
  toast: {
    error: (...args) => mockToastError(...args),
  },
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const renderCommitteeLogin = () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  act(() => root.render(<CommitteeLogin />));
  return { container, root };
};

const clickPin = (container, digit) => {
  act(() => {
    container.querySelector(`[data-testid="numpad-btn-${digit}"]`).click();
  });
};

const enterPinWithKeypad = (container) => {
  ['1', '2', '3', '4'].forEach((digit) => clickPin(container, digit));
};

const pressHardwareKey = (key) => {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
};

const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

beforeEach(() => {
  axios.post.mockReset();
  mockNavigate.mockReset();
  mockToastError.mockReset();
  sessionStorage.clear();
  axios.post.mockResolvedValue({
    data: {
      success: true,
      session_token: 'committee-merch-token',
      expires_at: '2099-01-01T00:00:00.000Z',
    },
  });
});

afterEach(() => {
  mountedRoots.splice(0).forEach((root) => {
    act(() => root.unmount());
  });
  document.body.innerHTML = '';
  sessionStorage.clear();
});

test('routes a successful committee login to the dashboard', async () => {
  const { container } = renderCommitteeLogin();

  enterPinWithKeypad(container);
  await flush();

  const backendUrl = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
  expect(axios.post).toHaveBeenCalledWith(`${backendUrl}/api/committee/login`, { pin: '1234' });
  expect(mockNavigate).toHaveBeenCalledWith('/committee-dashboard');
});

test('stores the returned Merch session before navigating to the dashboard', async () => {
  const { container } = renderCommitteeLogin();

  enterPinWithKeypad(container);
  await flush();

  expect(JSON.parse(sessionStorage.getItem(MERCH_SESSION_STORAGE_KEY))).toEqual({
    session_token: 'committee-merch-token',
    expires_at: '2099-01-01T00:00:00.000Z',
  });
  expect(JSON.parse(sessionStorage.getItem(MERCH_SESSION_STORAGE_KEY))).not.toHaveProperty('pin');
  expect(mockNavigate).toHaveBeenCalledWith('/committee-dashboard');
});

test('accepts hardware number keys and backspace before logging in', async () => {
  const { container } = renderCommitteeLogin();

  ['1', '2', '3'].forEach(pressHardwareKey);
  pressHardwareKey('Backspace');
  expect(container.querySelector('[data-testid="committee-pin-input"]').value).toBe('12');
  pressHardwareKey('4');
  pressHardwareKey('5');
  await flush();

  expect(axios.post).toHaveBeenCalledWith(expect.stringContaining('/api/committee/login'), { pin: '1245' });
  expect(mockNavigate).toHaveBeenCalledWith('/committee-dashboard');
});

test('uses Enter to validate an incomplete hardware PIN and submit a complete one', async () => {
  const { container } = renderCommitteeLogin();

  ['1', '2', '3'].forEach(pressHardwareKey);
  pressHardwareKey('Enter');

  expect(container.querySelector('[role="alert"]').textContent).toContain('Enter a 4-digit PIN');
  expect(axios.post).not.toHaveBeenCalled();

  pressHardwareKey('4');
  await flush();

  expect(axios.post).toHaveBeenCalledWith(expect.stringContaining('/api/committee/login'), { pin: '1234' });
});

test('submits exactly once when Enter is pressed on the focused PIN input', async () => {
  const { container } = renderCommitteeLogin();
  const input = container.querySelector('[data-testid="committee-pin-input"]');

  act(() => input.focus());
  ['1', '2', '3', '4'].forEach((key) => {
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
  });
  await flush();

  expect(document.activeElement).toBe(input);
  axios.post.mockClear();

  act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  });
  await flush();

  expect(axios.post).toHaveBeenCalledTimes(1);
  expect(axios.post).toHaveBeenCalledWith(expect.stringContaining('/api/committee/login'), { pin: '1234' });
});

test('shows a loading state while login is pending', async () => {
  let resolveLogin;
  axios.post.mockImplementation(() => new Promise((resolve) => {
    resolveLogin = resolve;
  }));
  const { container } = renderCommitteeLogin();

  enterPinWithKeypad(container);

  expect(container.querySelector('form').getAttribute('aria-busy')).toBe('true');
  expect(container.querySelector('[data-testid="numpad-btn-1"]').disabled).toBe(true);
  expect(container.textContent).toContain('Checking your committee access');

  await act(async () => {
    resolveLogin({ data: { success: true } });
    await Promise.resolve();
  });
  expect(mockNavigate).toHaveBeenCalledWith('/committee-dashboard');
});

test('shows an inline error and clears the PIN after a failed login', async () => {
  axios.post.mockRejectedValue({ response: { data: { detail: 'Invalid PIN' } } });
  const { container } = renderCommitteeLogin();

  enterPinWithKeypad(container);
  await flush();

  expect(container.querySelector('[role="alert"]').textContent).toContain('Invalid PIN');
  expect(container.querySelector('[data-testid="committee-pin-input"]').value).toBe('');
  expect(mockToastError).toHaveBeenCalledWith('Invalid PIN');
  expect(mockNavigate).not.toHaveBeenCalled();
});
