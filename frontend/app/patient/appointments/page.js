'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CalendarDays, CalendarPlus, CalendarX2, Clock, Stethoscope, Ticket } from 'lucide-react';

import PatientShell from '../../../components/PatientShell';
import ProtectedRoute from '../../../components/ProtectedRoute';
import StatusBadge from '../../../components/StatusBadge';
import EmptyState from '../../../components/EmptyState';
import { SkeletonCards } from '../../../components/Skeletons';
import { apiFetch } from '../../../lib/api';
import { getToken } from '../../../lib/auth';
import { toast } from '../../../lib/toast';
import { formatDate, formatClockTime } from '../../../lib/format';

function initials(name) {
  return String(name || '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

export default function MyAppointmentsPage() {
  return (
    <ProtectedRoute role="patient">
      {(user) => <AppointmentsView user={user} />}
    </ProtectedRoute>
  );
}

function AppointmentsView({ user }) {
  const [appointments, setAppointments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [confirmingId, setConfirmingId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);

  const loadAppointments = useCallback(async () => {
    setLoadError('');
    try {
      const data = await apiFetch('/appointments/mine', { token: getToken() });
      setAppointments(data.appointments);
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAppointments();
  }, [loadAppointments]);

  async function cancelAppointment(appointment) {
    setCancellingId(appointment.id);
    setActionError('');
    setNotice('');
    try {
      await apiFetch(`/appointments/${appointment.id}/cancel`, {
        method: 'PATCH',
        token: getToken()
      });
      setNotice(`Appointment with ${appointment.doctor_name} cancelled.`);
      toast.success('Appointment cancelled.');
      setConfirmingId(null);
      await loadAppointments();
    } catch (error) {
      setActionError(error.message);
      setConfirmingId(null);
    } finally {
      setCancellingId(null);
    }
  }

  const upcomingCount = appointments.filter((item) => item.can_cancel).length;

  return (
    <PatientShell user={user}>
      <div className="page-head page-head--row">
        <div>
          <h1>My appointments</h1>
          <p>
            {loading
              ? 'Loading your OPD bookings…'
              : `${appointments.length} booking${appointments.length === 1 ? '' : 's'} · ${upcomingCount} you can still cancel.`}
          </p>
        </div>
        <Link href="/patient/book" className="btn btn--primary">
          <CalendarPlus aria-hidden="true" />
          Book appointment
        </Link>
      </div>

      {notice ? (
        <p className="alert alert--success" role="status">
          {notice}
        </p>
      ) : null}

      {actionError ? (
        <p className="alert alert--error" role="alert">
          {actionError}
        </p>
      ) : null}

      {loading ? (
        <SkeletonCards count={3} />
      ) : loadError ? (
        <EmptyState
          icon={CalendarX2}
          title="Could not load your appointments"
          actions={
            <button type="button" className="btn btn--secondary" onClick={loadAppointments}>
              Try again
            </button>
          }
        >
          {loadError}
        </EmptyState>
      ) : appointments.length === 0 ? (
        <EmptyState
          icon={CalendarDays}
          title="No appointments yet"
          actions={
            <Link href="/patient/book" className="btn btn--primary">
              Book an appointment
            </Link>
          }
        >
          Your appointments will appear here once you book one. You will receive a queue token at
          the same time.
        </EmptyState>
      ) : (
        <div style={{ display: 'grid', gap: 14 }}>
          {appointments.map((appointment) => (
            <article
              key={appointment.id}
              className="card appointment-card lift"
              style={appointment.is_past ? { opacity: 0.72 } : undefined}
            >
              <div className="appointment-card__top">
                <span className="doctor-avatar" aria-hidden="true">
                  {initials(appointment.doctor_name)}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p className="appointment-card__doctor">{appointment.doctor_name}</p>
                  <p className="appointment-card__dept">
                    <Stethoscope
                      size={13}
                      aria-hidden="true"
                      style={{ verticalAlign: '-2px', marginRight: 5 }}
                    />
                    {appointment.department}
                  </p>
                </div>
                <StatusBadge status={appointment.status} />
              </div>

              <div className="appointment-facts">
                <div>
                  <p className="appointment-fact__label">Date</p>
                  <p className="appointment-fact__value">{formatDate(appointment.slot_time)}</p>
                </div>
                <div>
                  <p className="appointment-fact__label">Time</p>
                  <p className="appointment-fact__value">
                    <Clock size={13} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 4 }} />
                    {formatClockTime(String(appointment.slot_time).split(' ')[1])}
                  </p>
                </div>
                <div>
                  <p className="appointment-fact__label">Token</p>
                  <p className="appointment-fact__value">
                    <Ticket size={13} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 4 }} />
                    {appointment.token_no === null ? '—' : `#${appointment.token_no}`}
                    {appointment.queue_status ? (
                      <span className="table__meta block" style={{ fontWeight: 400 }}>
                        Queue: {appointment.queue_status}
                      </span>
                    ) : null}
                  </p>
                </div>
              </div>

              <div className="appointment-card__actions">
                {appointment.can_cancel ? (
                  confirmingId === appointment.id ? (
                    <div className="inline-confirm">
                      <span>Cancel this appointment?</span>
                      <button
                        type="button"
                        className="btn btn--danger btn--sm"
                        onClick={() => cancelAppointment(appointment)}
                        disabled={cancellingId === appointment.id}
                      >
                        {cancellingId === appointment.id ? 'Cancelling…' : 'Yes, cancel'}
                      </button>
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        onClick={() => setConfirmingId(null)}
                        disabled={cancellingId === appointment.id}
                      >
                        Keep
                      </button>
                    </div>
                  ) : (
                    <>
                      <Link href="/patient/queue" className="btn btn--secondary btn--sm">
                        View live queue
                      </Link>
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => {
                          setConfirmingId(appointment.id);
                          setActionError('');
                          setNotice('');
                        }}
                      >
                        Cancel appointment
                      </button>
                    </>
                  )
                ) : (
                  <span className="muted">
                    {appointment.is_past
                      ? 'This visit is in the past.'
                      : 'This booking can no longer be cancelled online.'}
                  </span>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </PatientShell>
  );
}
