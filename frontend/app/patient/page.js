'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Bell,
  CalendarDays,
  CalendarPlus,
  ClipboardList,
  Clock,
  ListOrdered,
  Radio,
  Sparkles,
  Stethoscope
} from 'lucide-react';

import PatientShell from '../../components/PatientShell';
import ProtectedRoute from '../../components/ProtectedRoute';
import StatusBadge from '../../components/StatusBadge';
import { SkeletonCards } from '../../components/Skeletons';
import EmptyState from '../../components/EmptyState';
import useQueueSocket from '../../hooks/useQueueSocket';
import { apiFetch } from '../../lib/api';
import { getToken } from '../../lib/auth';
import { formatClockTime, formatDate } from '../../lib/format';

function initials(name) {
  return String(name || '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function upcomingOf(appointments) {
  return (appointments || [])
    .filter((item) => !item.is_past && item.status === 'booked')
    .sort((a, b) => String(a.slot_time).localeCompare(String(b.slot_time)))[0];
}

const QUICK_ACTIONS = [
  {
    href: '/patient/book',
    icon: CalendarPlus,
    title: 'Book appointment',
    text: 'Choose a doctor, date and an open OPD slot.'
  },
  {
    href: '/patient/appointments',
    icon: CalendarDays,
    title: 'My appointments',
    text: 'Tokens, past visits and cancellations in one list.'
  },
  {
    href: '/patient/queue',
    icon: ListOrdered,
    title: 'Live queue',
    text: 'See your position and estimated wait right now.'
  },
  {
    href: '/patient/notifications',
    icon: Bell,
    title: 'Notifications',
    text: 'Alerts for your turn and appointment updates.'
  }
];

export default function PatientHomePage() {
  return (
    <ProtectedRoute role="patient">
      {(user) => <PatientHome user={user} />}
    </ProtectedRoute>
  );
}

function PatientHome({ user }) {
  const [appointments, setAppointments] = useState(null);
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError('');
    const [appointmentResult, queueResult] = await Promise.allSettled([
      apiFetch('/appointments/mine', { token: getToken() }),
      apiFetch('/queue/my-status', { token: getToken() })
    ]);

    if (appointmentResult.status === 'fulfilled') {
      setAppointments(appointmentResult.value.appointments);
    } else {
      setAppointments([]);
      setError(appointmentResult.reason.message);
    }

    if (queueResult.status === 'fulfilled') {
      setEntries(queueResult.value.entries);
    } else {
      setEntries([]);
    }

    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const activeEntry = useMemo(
    () => (entries || []).find((entry) => entry.is_active) || null,
    [entries]
  );

  const { connected } = useQueueSocket({
    subscriptions: [],
    enabled: true,
    onPosition: (payload) => {
      if (!payload || !payload.entry) return;
      setEntries((current) =>
        current
          ? current.map((entry) =>
              entry.id === payload.entry.id ? { ...entry, ...payload.entry } : entry
            )
          : current
      );
    }
  });

  const upcoming = upcomingOf(appointments);
  const completedCount = (appointments || []).filter((item) => item.status === 'completed').length;
  const firstName = user.name.split(' ')[0];
  const today = new Date().toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  });

  return (
    <PatientShell user={user}>
      <section className="welcome">
        <div className="welcome__text">
          <span className="welcome__eyebrow">
            <Sparkles size={14} aria-hidden="true" />
            {greeting()}, {firstName}
          </span>
          <h1>Your OPD visit, without the waiting-room guesswork.</h1>
          <p>
            {activeEntry
              ? 'Your queue is live right now — keep this page open and we will move it along with the doctor.'
              : 'Book a slot, get a token and follow your position from anywhere on the hospital campus.'}
          </p>
        </div>
        <div className="welcome__actions">
          <Link href="/patient/book" className="btn btn--primary">
            <CalendarPlus aria-hidden="true" />
            Book appointment
          </Link>
          <Link href="/patient/queue" className="btn btn--secondary">
            <Radio aria-hidden="true" />
            Live queue
          </Link>
        </div>
      </section>

      {error ? (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="quick-grid">
        {QUICK_ACTIONS.map((action) => {
          const Icon = action.icon;
          return (
            <Link key={action.href} href={action.href} className="quick-link lift">
              <span className="quick-link__icon">
                <Icon aria-hidden="true" />
              </span>
              <span className="quick-link__arrow" aria-hidden="true">
                <ArrowRight />
              </span>
              <strong>{action.title}</strong>
              <span>{action.text}</span>
            </Link>
          );
        })}
      </div>

      <div className="section-heading">
        <h2>Your next visit</h2>
        <Link href="/patient/appointments">
          All appointments
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>

      {loading ? (
        <SkeletonCards count={2} />
      ) : (
        <div className="dashboard-two-col">
          <div>
            {upcoming ? (
              <article className="card appointment-card lift">
                <div className="appointment-card__top">
                  <span className="doctor-avatar" aria-hidden="true">
                    {initials(upcoming.doctor_name)}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p className="appointment-card__doctor">{upcoming.doctor_name}</p>
                    <p className="appointment-card__dept">{upcoming.department}</p>
                  </div>
                  <StatusBadge status={upcoming.status} />
                </div>

                <div className="appointment-facts">
                  <div>
                    <p className="appointment-fact__label">Date</p>
                    <p className="appointment-fact__value">{formatDate(upcoming.slot_time)}</p>
                  </div>
                  <div>
                    <p className="appointment-fact__label">Time</p>
                    <p className="appointment-fact__value">
                      {formatClockTime(String(upcoming.slot_time).split(' ')[1])}
                    </p>
                  </div>
                  <div>
                    <p className="appointment-fact__label">Token</p>
                    <p className="appointment-fact__value">
                      {upcoming.token_no === null ? '—' : `#${upcoming.token_no}`}
                    </p>
                  </div>
                </div>

                <div className="appointment-card__actions">
                  <Link href="/patient/queue" className="btn btn--secondary btn--sm">
                    <Radio aria-hidden="true" />
                    Follow queue
                  </Link>
                  <Link href="/patient/appointments" className="btn btn--ghost btn--sm">
                    Manage booking
                  </Link>
                </div>
              </article>
            ) : (
              <EmptyState
                icon={CalendarPlus}
                title="No upcoming appointment"
                actions={
                  <Link href="/patient/book" className="btn btn--primary">
                    Book an appointment
                  </Link>
                }
              >
                Your appointments will appear here once you book one. It only takes a minute and
                you can cancel any time before the visit.
              </EmptyState>
            )}
          </div>

          <aside>
            {activeEntry ? (
              <section className="card mini-queue">
                <div className="mini-queue__head">
                  <span className="live-pill live-pill--on">
                    <span className="live-dot" aria-hidden="true" />
                    {connected ? 'Live' : 'Connecting…'}
                  </span>
                  <StatusBadge status={activeEntry.status} />
                </div>

                <div className="mini-queue__token">
                  <strong>{activeEntry.token_no}</strong>
                  <span>your token</span>
                </div>
                <p className="mini-queue__meta">
                  {activeEntry.status === 'in_consultation' ? (
                    "It's your turn — please go to the doctor now."
                  ) : activeEntry.patients_ahead === 0 ? (
                    'You are next in line.'
                  ) : (
                    <>
                      {activeEntry.patients_ahead}{' '}
                      {activeEntry.patients_ahead === 1 ? 'patient' : 'patients'} ahead · about{' '}
                      {activeEntry.estimated_wait_minutes} min
                    </>
                  )}
                </p>
                {activeEntry.is_emergency ? (
                  <span className="badge badge--emergency">Priority case</span>
                ) : null}
                <p className="mini-queue__doctor">
                  {activeEntry.doctor_name} · {activeEntry.department}
                </p>
                <Link
                  href="/patient/queue"
                  className="btn btn--primary btn--block"
                  style={{ marginTop: 14 }}
                >
                  Open live queue
                </Link>
              </section>
            ) : (
              <section className="card">
                <h2 className="card__title">Today at a glance</h2>
                <dl className="detail-list">
                  <div className="detail-list__row">
                    <dt>
                      <ClipboardList size={14} aria-hidden="true" /> Bookings
                    </dt>
                    <dd>{(appointments || []).length}</dd>
                  </div>
                  <div className="detail-list__row">
                    <dt>
                      <Stethoscope size={14} aria-hidden="true" /> Completed
                    </dt>
                    <dd>{completedCount}</dd>
                  </div>
                  <div className="detail-list__row">
                    <dt>
                      <Clock size={14} aria-hidden="true" /> Today
                    </dt>
                    <dd style={{ fontWeight: 500, color: 'var(--muted)' }}>{today}</dd>
                  </div>
                </dl>
                <p className="muted" style={{ marginTop: 14, marginBottom: 0 }}>
                  No queue is active for you right now. When you book a visit, your token and live
                  position show up here.
                </p>
              </section>
            )}
          </aside>
        </div>
      )}

      <div className="section-heading">
        <h2>Your account</h2>
      </div>
      <section className="card">
        <div className="profile-grid">
          <div>
            <p className="appointment-fact__label">Full name</p>
            <p className="appointment-fact__value">{user.name}</p>
          </div>
          <div>
            <p className="appointment-fact__label">Email</p>
            <p className="appointment-fact__value" style={{ wordBreak: 'break-word' }}>
              {user.email}
            </p>
          </div>
          <div>
            <p className="appointment-fact__label">Phone</p>
            <p className="appointment-fact__value">{user.phone}</p>
          </div>
          <div>
            <p className="appointment-fact__label">Account type</p>
            <p className="appointment-fact__value">Patient</p>
          </div>
        </div>
      </section>
    </PatientShell>
  );
}
