'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bell,
  CalendarDays,
  ChevronsLeft,
  ChevronsRight,
  LayoutDashboard,
  ListOrdered,
  Stethoscope
} from 'lucide-react';

import Brand from './Brand';

const NAV_ITEMS = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/doctors', label: 'Doctors', icon: Stethoscope },
  { href: '/admin/schedules', label: 'Schedules', icon: CalendarDays },
  { href: '/admin/queue', label: 'Live queue', icon: ListOrdered },
  { href: '/admin/notifications', label: 'Queue alerts', icon: Bell }
];

export default function Sidebar({ collapsed = false, onToggle }) {
  const pathname = usePathname();

  return (
    <aside className="sidebar" aria-label="Admin navigation">
      <div className="sidebar__brand">
        <Brand href="/admin" subtitle="Hospital admin" />
      </div>

      <nav aria-label="Admin sections">
        <p className="sidebar__section-label">Administration</p>
        <div className="sidebar__nav">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive =
              item.href === '/admin'
                ? pathname === '/admin'
                : pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`sidebar__link${isActive ? ' sidebar__link--active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                title={item.label}
              >
                <Icon aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <div style={{ marginTop: 'auto', display: 'grid', gap: 10 }}>
        <p className="sidebar__foot" style={{ margin: 0 }}>
          OPD administration
          <br />
          Emergency-first queue
        </p>
        <button
          type="button"
          className="sidebar__collapse"
          onClick={onToggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <ChevronsRight aria-hidden="true" /> : <ChevronsLeft aria-hidden="true" />}
          <span>{collapsed ? 'Expand' : 'Collapse'}</span>
        </button>
      </div>
    </aside>
  );
}
