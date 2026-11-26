const LABELS = {
  active: 'Active',
  inactive: 'Inactive',
  booked: 'Booked',
  waiting: 'Waiting',
  in_consultation: 'In consultation',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No show',
  emergency: 'Emergency'
};

/**
 * Consistent status colours across the app. The status string maps directly
 * to a `badge--<status>` CSS class.
 */
export default function StatusBadge({ status, label }) {
  const key = String(status || '').toLowerCase();
  return <span className={`badge badge--${key}`}>{label || LABELS[key] || status}</span>;
}
