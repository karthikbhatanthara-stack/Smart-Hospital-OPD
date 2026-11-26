import { apiFetch } from './api';

/**
 * Client-side session helpers.
 *
 * The JWT is kept in localStorage and sent as `Authorization: Bearer <token>`.
 * Route protection here is only a UX convenience — every protected API
 * endpoint independently verifies the token and the user's role on the server.
 */

const TOKEN_KEY = 'sh-opd.token';
const USER_KEY = 'sh-opd.user';

export function getToken() {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

export function saveSession({ token, user }) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(TOKEN_KEY, token);
  window.localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(USER_KEY);
}

export function homePathForRole(role) {
  return role === 'admin' ? '/admin' : '/patient';
}

export async function login(credentials) {
  const data = await apiFetch('/auth/login', { method: 'POST', body: credentials });
  saveSession(data);
  return data;
}

export async function register(payload) {
  const data = await apiFetch('/auth/register', { method: 'POST', body: payload });
  saveSession(data);
  return data;
}

export async function fetchCurrentUser() {
  const token = getToken();
  if (!token) {
    const error = new Error('Please log in to continue.');
    error.status = 401;
    error.code = 'AUTH_REQUIRED';
    throw error;
  }

  const data = await apiFetch('/auth/me', { token });

  if (typeof window !== 'undefined') {
    window.localStorage.setItem(USER_KEY, JSON.stringify(data.user));
  }

  return data.user;
}

export function logout() {
  clearSession();
}
