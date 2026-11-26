const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

/**
 * Thin wrapper around fetch so every page talks to the Express API in the same
 * way and receives the same error shape.
 *
 * Returns the `data` payload of a successful API response and throws an Error
 * carrying `code`, `status` and `details` when the API answers with success:false.
 */
export async function apiFetch(path, options = {}) {
  const { method = 'GET', body, token, headers, ...rest } = options;

  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      ...rest,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  } catch (networkError) {
    const error = new Error(
      'Cannot reach the server. Please check that the API is running.'
    );
    error.code = 'NETWORK_ERROR';
    error.cause = networkError;
    throw error;
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch (parseError) {
    payload = null;
  }

  if (!response.ok || !payload || payload.success === false) {
    const apiError = payload && payload.error ? payload.error : {};
    const error = new Error(apiError.message || `Request failed (${response.status})`);
    error.code = apiError.code || 'REQUEST_FAILED';
    error.status = response.status;
    error.details = apiError.details;
    throw error;
  }

  return payload.data;
}

export function getHealth() {
  return apiFetch('/health');
}
