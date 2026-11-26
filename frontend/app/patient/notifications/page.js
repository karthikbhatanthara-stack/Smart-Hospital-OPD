'use client';

import NotificationPanel from '../../../components/NotificationPanel';
import PatientShell from '../../../components/PatientShell';
import ProtectedRoute from '../../../components/ProtectedRoute';

export default function NotificationsPage() {
  return (
    <ProtectedRoute role="patient">
      {(user) => (
        <PatientShell user={user}>
          <div className="page-head">
            <h1>Notifications</h1>
            <p>Alerts for your appointments and for your turn approaching in the OPD queue.</p>
          </div>
          <NotificationPanel />
        </PatientShell>
      )}
    </ProtectedRoute>
  );
}
