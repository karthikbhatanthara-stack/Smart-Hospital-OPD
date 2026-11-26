'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';

import Loading from './Loading';
import {
  clearSession,
  fetchCurrentUser,
  getToken,
  homePathForRole
} from '../lib/auth';

/**
 * Client-side guard for patient and admin pages.
 *
 * 1. No token → send the user to /login with a `next` parameter.
 * 2. Token present → ask GET /api/auth/me (the server decides if it is valid).
 * 3. Role mismatch → send the user to their own home page.
 * 4. Server unreachable → show an error with retry instead of a silent redirect.
 *
 * `children` may be a function: it receives the verified user object so a page
 * does not have to fetch the profile a second time.
 */
export default function ProtectedRoute({ role, children }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const loginUrl = `/login?next=${encodeURIComponent(pathname)}`;

    if (!getToken()) {
      router.replace(loginUrl);
      return () => {
        active = false;
      };
    }

    fetchCurrentUser()
      .then((currentUser) => {
        if (!active) return;
        if (role && currentUser.role !== role) {
          router.replace(homePathForRole(currentUser.role));
          return;
        }
        setUser(currentUser);
        setChecking(false);
      })
      .catch((requestError) => {
        if (!active) return;
        if (requestError.status === 401) {
          clearSession();
          router.replace(loginUrl);
          return;
        }
        setError(requestError.message);
        setChecking(false);
      });

    return () => {
      active = false;
    };
  }, [pathname, role, router]);

  function handleLogout() {
    clearSession();
    router.replace('/login');
  }

  if (checking) {
    return <Loading label="Checking your session…" />;
  }

  if (error) {
    return (
      <div className="loading">
        <p className="alert alert--error" role="alert">
          {error}
        </p>
        <div className="loading__actions">
          <button type="button" className="btn btn--secondary" onClick={() => window.location.reload()}>
            Try again
          </button>
          <button type="button" className="btn btn--primary" onClick={handleLogout}>
            Log in again
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Loading label="Redirecting…" />;
  }

  return typeof children === 'function' ? children(user) : children;
}
