'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  CalendarPlus,
  CalendarDays,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Menu
} from 'lucide-react';

import Brand from './Brand';
import useQueueSocket from '../hooks/useQueueSocket';
import { apiFetch } from '../lib/api';
import { getToken, homePathForRole, logout } from '../lib/auth';

const PATIENT_LINKS = [
  { href: '/patient', label: 'Overview' },
  { href: '/patient/book', label: 'Book appointment' },
  { href: '/patient/queue', label: 'My queue' },
  { href: '/patient/appointments', label: 'My appointments' }
];

export const PATIENT_TABS = [
  { href: '/patient', label: 'Home', icon: LayoutDashboard },
  { href: '/patient/book', label: 'Book', icon: CalendarPlus },
  { href: '/patient/queue', label: 'Queue', icon: ListOrdered },
  { href: '/patient/appointments', label: 'Visits', icon: CalendarDays },
  { href: '/patient/notifications', label: 'Alerts', icon: Bell }
];

function initials(name) {
  return String(name || '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

function isActiveHref(pathname, href) {
  return href === '/patient' || href === '/admin'
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);
}

export default function Navbar({ user, showBrand = true, onOpenNav }) {
  const router = useRouter();
  const pathname = usePathname();
  const homePath = homePathForRole(user.role);
  const links = user.role === 'patient' ? PATIENT_LINKS : [];
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let active = true;

    apiFetch('/notifications', { token: getToken() })
      .then((data) => {
        if (active) setUnread(Number(data.unreadCount) || 0);
      })
      .catch(() => {
        /* the bell is a convenience; a failure must not block navigation */
      });

    return () => {
      active = false;
    };
  }, [user.role]);

  // Keep the badge honest while the page is open, without polling.
  useQueueSocket({
    subscriptions: [],
    enabled: true,
    onNotification: (notification) => {
      if (!notification || notification.is_read) return;
      setUnread((current) => current + 1);
    }
  });

  function handleLogout() {
    logout();
    router.replace('/login');
  }

  return (
    <header className="navbar">
      <div className="container navbar__inner">
        {onOpenNav ? (
          <button
            type="button"
            className="navbar__menu"
            onClick={onOpenNav}
            aria-label="Open navigation"
          >
            <Menu size={20} aria-hidden="true" />
          </button>
        ) : null}

        {showBrand ? <Brand href={homePath} /> : (
          <span className="navbar__context">OPD administration</span>
        )}

        {links.length > 0 ? (
          <nav className="navbar__links" aria-label="Patient sections">
            {links.map((link) => {
              const isActive = isActiveHref(pathname, link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`navbar__link${isActive ? ' navbar__link--active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
        ) : null}

        <div className="navbar__right">
          <Link
            href={user.role === 'admin' ? '/admin/notifications' : '/patient/notifications'}
            className="navbar__icon-btn"
            aria-label={
              unread > 0
                ? `${user.role === 'admin' ? 'Queue alerts' : 'Notifications'}, ${unread} unread`
                : user.role === 'admin'
                  ? 'Queue alerts'
                  : 'Notifications'
            }
          >
            <Bell aria-hidden="true" />
            {unread > 0 ? <span className="navbar__badge">{unread > 9 ? '9+' : unread}</span> : null}
          </Link>

          <div className="navbar__user">
            <span className="avatar" aria-hidden="true">
              {initials(user.name)}
            </span>
            <span>
              <span className="navbar__name">{user.name}</span>
              <span className="navbar__role">
                {user.role === 'admin' ? 'Hospital staff' : 'Patient'}
              </span>
            </span>
          </div>

          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={handleLogout}
            aria-label="Log out"
          >
            <LogOut aria-hidden="true" />
            <span className="navbar__logout-text">Log out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
