const MERCH_SESSION_STORAGE_KEY = 'joeroom-merch-session';

const getSessionStorage = () => {
  if (typeof window === 'undefined') return null;

  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
};

const clearStoredMerchSession = (storage) => {
  try {
    storage?.removeItem(MERCH_SESSION_STORAGE_KEY);
  } catch {
    // Session storage is optional; the in-memory session remains authoritative.
  }
};

const normalizeSession = (sessionToken, expiresAt) => {
  const token = typeof sessionToken === 'string' ? sessionToken.trim() : '';
  const expiry = typeof expiresAt === 'string' ? expiresAt.trim() : '';
  const expiryTime = Date.parse(expiry);

  if (!token || !expiry || !Number.isFinite(expiryTime) || expiryTime <= Date.now()) {
    return null;
  }

  return {
    session_token: token,
    expires_at: expiry,
  };
};

export const getMerchSession = () => {
  const storage = getSessionStorage();
  if (!storage) return null;

  try {
    const rawSession = storage.getItem(MERCH_SESSION_STORAGE_KEY);
    if (!rawSession) return null;

    const parsedSession = JSON.parse(rawSession);
    const session = normalizeSession(parsedSession?.session_token, parsedSession?.expires_at);
    if (!session) clearStoredMerchSession(storage);
    return session;
  } catch {
    clearStoredMerchSession(storage);
    return null;
  }
};

export const saveMerchSession = (sessionToken, expiresAt) => {
  const storage = getSessionStorage();
  const session = normalizeSession(sessionToken, expiresAt);
  if (!storage || !session) {
    if (storage) clearStoredMerchSession(storage);
    return false;
  }

  try {
    storage.setItem(MERCH_SESSION_STORAGE_KEY, JSON.stringify(session));
    return true;
  } catch {
    return false;
  }
};

export const clearMerchSession = () => {
  clearStoredMerchSession(getSessionStorage());
};

export { MERCH_SESSION_STORAGE_KEY };
