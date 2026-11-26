import {
  clearMerchSession,
  getMerchSession,
  MERCH_SESSION_STORAGE_KEY,
  saveMerchSession,
} from './merchSessionStorage';

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  sessionStorage.clear();
});

test('stores only the short-lived Merch token and expiry', () => {
  expect(saveMerchSession('merch-token', '2099-01-01T00:00:00.000Z')).toBe(true);

  const stored = JSON.parse(sessionStorage.getItem(MERCH_SESSION_STORAGE_KEY));
  expect(stored).toEqual({
    session_token: 'merch-token',
    expires_at: '2099-01-01T00:00:00.000Z',
  });
  expect(stored).not.toHaveProperty('pin');
  expect(getMerchSession()).toEqual(stored);
});

test('removes an expired or malformed stored session', () => {
  sessionStorage.setItem(
    MERCH_SESSION_STORAGE_KEY,
    JSON.stringify({ session_token: 'expired-token', expires_at: '2020-01-01T00:00:00.000Z', pin: '2468' }),
  );

  expect(getMerchSession()).toBeNull();
  expect(sessionStorage.getItem(MERCH_SESSION_STORAGE_KEY)).toBeNull();
});

test('clears the stored session explicitly', () => {
  saveMerchSession('merch-token', '2099-01-01T00:00:00.000Z');

  clearMerchSession();

  expect(getMerchSession()).toBeNull();
  expect(sessionStorage.getItem(MERCH_SESSION_STORAGE_KEY)).toBeNull();
});
