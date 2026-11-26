'use client';

import Link from 'next/link';

import AdminShell from '../../../components/AdminShell';
import NotificationPanel from '../../../components/NotificationPanel';
import ProtectedRoute from '../../../components/ProtectedRoute';

export default function AdminNotificationsPage() {
  return (
    <ProtectedRoute role="admin">
      {(user) => (
        <AdminShell user={user}>
          <div className="page-head">
            <span className="eyebrow">Staff inbox</span>
            <h1>Queue alerts</h1>
            <p>
              A running log of queue activity — patients called, emergency priorities and closed
              consultations. Updates arrive live from the OPD floor.
            </p>
          </div>

          <NotificationPanel
            emptyTitle="No staff alerts yet"
            emptyMessage="Alerts appear here when a patient is called, marked as an emergency or a consultation is closed."
            emptyAction={
              <Link href="/admin/queue" className="btn btn--secondary">
                Open live queue
              </Link>
            }
          />
        </AdminShell>
      )}
    </ProtectedRoute>
  );
}
