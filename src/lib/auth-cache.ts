import type { User } from '../types';

const AUTH_CACHE_TTL_MS = 30_000;
const AUTH_CACHE_MAX = 500;
const _authUserCache = new Map<string, { user: User; expiresAt: number }>();

function getJwtExpMs(token: string): number | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded));
    return typeof payload?.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function getCachedAuthUser(accessToken: string): User | null {
  const entry = _authUserCache.get(accessToken);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    _authUserCache.delete(accessToken);
    return null;
  }
  return entry.user;
}

export function setCachedAuthUser(accessToken: string, user: User): void {
  const now = Date.now();
  const expMs = getJwtExpMs(accessToken);
  const expiresAt = Math.min(now + AUTH_CACHE_TTL_MS, expMs ? expMs - 10_000 : now + AUTH_CACHE_TTL_MS);
  if (expiresAt <= now) return;
  if (_authUserCache.size >= AUTH_CACHE_MAX && !_authUserCache.has(accessToken)) {
    const oldestKey = _authUserCache.keys().next().value;
    if (oldestKey !== undefined) _authUserCache.delete(oldestKey);
  }
  _authUserCache.set(accessToken, { user, expiresAt });
}

export function deleteCachedAuthUser(accessToken: string | undefined): void {
  if (accessToken) _authUserCache.delete(accessToken);
}
