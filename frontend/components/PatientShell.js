'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import Navbar from './Navbar';
import { PATIENT_TABS } from './Navbar';

function tabActive(pathname, href) {
  return href === '/patient' ? pathname === '/patient' : pathname === href || pathname.startsWith(`${href}/`);
}

export default function PatientShell({ user, children }) {
  const pathname = usePathname();

  return (
    <div className="page page--with-tabs">
      <Navbar user={user} />
      <main className="page__main">
        <div className="container">{children}</div>
      </main>

      <nav className="mobile-tabs" aria-label="Patient tabs">
        {PATIENT_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = tabActive(pathname, tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`mobile-tabs__link${active ? ' mobile-tabs__link--active' : ''}`}
              aria-current={active ? 'page' : undefined}
            >
              <Icon aria-hidden="true" />
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
