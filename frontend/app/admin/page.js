'use client';

import AdminAlertsCard from '../../components/AdminAlertsCard';
import AdminShell from '../../components/AdminShell';
import DashboardPanel from '../../components/DashboardPanel';
import ProtectedRoute from '../../components/ProtectedRoute';

export default function AdminDashboardPage() {
  return (
    <ProtectedRoute role="admin">
      {(user) => (
        <AdminShell user={user}>
          <div className="page-head page-head--row">
            <div>
              <span className="eyebrow">OPD control panel</span>
              <h1>Good to see you, {user.name.split(' ')[0]}.</h1>
              <p>
                Hospital-wide queue load, completion rates and a per-doctor breakdown for the
                selected day.
              </p>
            </div>
          </div>
          <AdminAlertsCard />
          <DashboardPanel />
        </AdminShell>
      )}
    </ProtectedRoute>
  );
}
