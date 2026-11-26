import { act } from 'react';
import { createRoot } from 'react-dom/client';
import axios from 'axios';
import Merch from './Merch';
import { MERCH_SESSION_STORAGE_KEY } from '../lib/merchSessionStorage';

const mockNavigate = jest.fn();
const mountedRoots = [];

jest.mock('axios', () => ({
  __esModule: true,
  default: {
    delete: jest.fn(),
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
  },
}));

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}), { virtual: true });

jest.mock('sonner', () => ({
  toast: {
    error: jest.fn(),
    success: jest.fn(),
  },
}));

global.IS_REACT_ACT_ENVIRONMENT = true;

const renderMerch = () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  act(() => root.render(<Merch />));
  return { container, root };
};

const flush = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

beforeEach(() => {
  axios.delete.mockReset();
  axios.get.mockReset();
  axios.post.mockReset();
  axios.put.mockReset();
  mockNavigate.mockReset();
  sessionStorage.clear();
  axios.get.mockImplementation((url) => {
    if (url.includes('/merch/items')) return Promise.resolve({ data: [] });
    if (url.includes('/employees?active_only=true')) return Promise.resolve({ data: [] });
    if (url.includes('/merch/purchases')) return Promise.resolve({ data: [] });
    return Promise.reject(new Error(`Unexpected GET ${url}`));
  });
  axios.post.mockResolvedValue({
    data: {
      session_token: 'new-merch-token',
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

test('hydrates a valid committee-provided Merch session without prompting again', async () => {
  sessionStorage.setItem(
    MERCH_SESSION_STORAGE_KEY,
    JSON.stringify({ session_token: 'stored-merch-token', expires_at: '2099-01-01T00:00:00.000Z' }),
  );

  const { container } = renderMerch();
  await flush();

  expect(container.textContent).not.toContain('Committee PIN');
  expect(axios.post).not.toHaveBeenCalled();
  expect(axios.get).toHaveBeenCalledWith(
    expect.stringContaining('/api/merch/items'),
    { headers: { 'x-merch-session': 'stored-merch-token' } },
  );
});

test('Lock clears the stored session and returns to the committee PIN prompt', async () => {
  sessionStorage.setItem(
    MERCH_SESSION_STORAGE_KEY,
    JSON.stringify({ session_token: 'stored-merch-token', expires_at: '2099-01-01T00:00:00.000Z' }),
  );

  const { container } = renderMerch();
  await flush();

  const lockButton = [...container.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Lock');
  act(() => lockButton.click());

  expect(sessionStorage.getItem(MERCH_SESSION_STORAGE_KEY)).toBeNull();
  expect(container.textContent).toContain('Committee PIN');
});

test('direct Merch access validates the committee PIN endpoint', async () => {
  const { container } = renderMerch();
  const input = container.querySelector('input[type="password"]');

  act(() => {
    input.value = '2468';
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => {
    [...container.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Open Merch').click();
  });
  await flush();

  expect(axios.post).toHaveBeenCalledWith(
    expect.stringContaining('/api/committee/login'),
    { pin: '2468' },
  );
});
