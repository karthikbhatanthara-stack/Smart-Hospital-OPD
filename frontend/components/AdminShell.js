'use client';

import { useEffect, useState } from 'react';

import Navbar from './Navbar';
import Sidebar from './Sidebar';

const COLLAPSE_KEY = 'sh-opd.sidebar-collapsed';

/**
 * Layout shared by every admin screen: persistent sidebar, top bar with the
 * signed-in user and logout, then the page content. The sidebar collapses on
 * desktop and becomes a drawer below 1080px.
 */
export default function AdminShell({ user, children }) {
  const [collapsed, setCollapsed] = useState(false);
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    if (window.localStorage.getItem(COLLAPSE_KEY) === '1') setCollapsed(true);
  }, []);

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current;
      window.localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
      return next;
    });
  }

  function closeNav() {
    setNavOpen(false);
  }

  return (
    <div
      className={`admin-layout${collapsed ? ' admin-layout--collapsed' : ''}${
        navOpen ? ' admin-layout--nav-open' : ''
      }`}
    >
      <Sidebar collapsed={collapsed} onToggle={toggleCollapsed} />
      <button
        type="button"
        className="sidebar-backdrop"
        aria-label="Close navigation"
        onClick={closeNav}
        tabIndex={-1}
      />
      <div className="admin-content">
        <Navbar user={user} showBrand={false} onOpenNav={() => setNavOpen(true)} />
        <main className="page__main">
          <div className="container" onClick={navOpen ? closeNav : undefined}>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
