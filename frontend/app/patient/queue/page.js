'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { CalendarPlus, Check, Clock, ListOrdered, Radio } from 'lucide-react';

import PatientShell from '../../../components/PatientShell';
import ProtectedRoute from '../../../components/ProtectedRoute';
import StatusBadge from '../../../components/StatusBadge';
import EmptyState from '../../../components/EmptyState';
import { SkeletonCards } from '../../../components/Skeletons';
import useQueueSocket from '../../../hooks/useQueueSocket';
import { apiFetch } from '../../../lib/api';
import { getToken } from '../../../lib/auth';
import { formatClockTime, formatDate } from '../../../lib/format';

const JOURNEY = [
  { key: 'booked', label: 'Booked' },
  { key: 'waiting', label: 'In queue' },
  { key: 'turn', label: 'Your turn' },
  { key: 'done', label: 'Completed' }
];

function journeyIndex(entry) {
  if (entry.status === 'in_consultation') return 2;
  if (entry.status === 'completed') return 3;
  if (entry.status === 'waiting') return 1;
  return 0;
}

export default function PatientQueuePage() {
  return (
    <ProtectedRoute role="patient">
      {(user) => <QueueView user={user} />}
    </ProtectedRoute>
  );
}

function QueueView({ user }) {
  const [queueData, setQueueData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const refreshTimer = useRef(null);

  const loadStatus = useCallback(async () => {
    setError('');
    try {
      const data = await apiFetch('/queue/my-status', { token: getToken() });
      setQueueData(data);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(
    () => () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    },
    []
  );

  const scheduleRefresh = useCallback(() => {
    if (refreshTimer.current) return;
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = null;
      loadStatus();
    }, 400);
  }, [loadStatus]);

  const entries = queueData ? queueData.entries : [];

  // One room per doctor whose queue this patient is still part of.
  const subscriptions = useMemo(() => {
    const seen = new Set();
    const rooms = [];
    for (const entry of entries) {
      if (!entry.is_active) continue;
      const key = `${entry.doctor_id}:${entry.queue_date}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rooms.push({ doctorId: String(entry.doctor_id), date: entry.queue_date });
    }
    return rooms;
  }, [entries]);

  const { connected, socketError } = useQueueSocket({
    subscriptions,
    enabled: entries.some((entry) => entry.is_active),
    onQueue: scheduleRefresh,
    onPosition: (payload) => {
      if (!payload || !payload.entry) return;
      setQueueData((current) => {
        if (!current) return current;
        return {
          ...current,
          entries: current.entries.map((entry) =>
            entry.id === payload.entry.id ? { ...entry, ...payload.entry } : entry
          )
        };
      });
      if (payload.entry.status !== 'waiting' && payload.entry.status !== 'in_consultation') {
        scheduleRefresh();
      }
    }
  });

  const hasActive = entries.some((entry) => entry.is_active);

  return (
    <PatientShell user={user}>
      <div className="page-head page-head--row">
        <div>
          <h1>My queue</h1>
          <p>
            Live position for today{queueData ? `, ${formatDate(queueData.date)}` : ''}. It updates
            by itself as the doctor calls patients.
          </p>
        </div>
        {queueData && hasActive ? (
          <span className={`live-pill${connected ? ' live-pill--on' : ''}`}>
            <span className="live-dot" aria-hidden="true" />
            {connected ? 'Live' : 'Connecting…'}
          </span>
        ) : null}
      </div>

      {socketError ? (
        <p className="alert alert--warning" role="status">
          {socketError}
        </p>
      ) : null}

      {loading ? (
        <SkeletonCards count={2} />
      ) : error ? (
        <EmptyState
          icon={Radio}
          title="Could not load your queue"
          actions={
            <button type="button" className="btn btn--secondary" onClick={loadStatus}>
              Try again
            </button>
          }
        >
          {error}
        </EmptyState>
      ) : entries.length === 0 ? (
        <EmptyState
          icon={ListOrdered}
          title="No queue for today"
          actions={
            <>
              <Link href="/patient/appointments" className="btn btn--secondary">
                View my appointments
              </Link>
              <Link href="/patient/book" className="btn btn--primary">
                <CalendarPlus aria-hidden="true" />
                Book an appointment
              </Link>
            </>
          }
        >
          You have no OPD queue for today. Book a slot and your token will appear here with a live
          position.
        </EmptyState>
      ) : (
        <div className="patient-queue-grid">
          {entries.map((entry) => {
            const isInConsultation = entry.status === 'in_consultation';
            const stepIndex = journeyIndex(entry);

            return (
              <section className="queue-card" key={entry.id}>
                <div className="queue-card__head">
                  <div>
                    <h2 className="queue-card__doctor">{entry.doctor_name}</h2>
                    <p className="queue-card__dept">{entry.department}</p>
                  </div>
                  <StatusBadge status={entry.status} />
                </div>

                <div className="queue-card__body">
                  <div className="queue-token">
                    <span className="queue-token__label">Token</span>
                    <span className="queue-token__value">{entry.token_no}</span>
                  </div>

                  {entry.is_active ? (
                    <div className="queue-position">
                      {isInConsultation ? (
                        <p className="queue-callout queue-callout--go">
                          It&apos;s your turn — please go to the doctor now.
                        </p>
                      ) : (
                        <>
                          <p className="queue-position__value">
                            You are <strong>#{entry.position}</strong> in line
                          </p>
                          <p className="queue-position__meta">
                            {entry.patients_ahead === 0
                              ? 'You are next'
                              : `${entry.patients_ahead} ${
                                  entry.patients_ahead === 1 ? 'patient' : 'patients'
                                } ahead`}{' '}
                            · about {entry.estimated_wait_minutes} min
                          </p>
                          <p className="queue-position__meta" style={{ marginTop: 6 }}>
                            <Clock size={13} aria-hidden="true" style={{ verticalAlign: '-2px', marginRight: 4 }} />
                            Please stay near the waiting area.
                          </p>
                        </>
                      )}
                    </div>
                  ) : (
                    <p className="queue-position__meta">
                      {entry.status === 'completed'
                        ? 'Consultation completed. Get well soon.'
                        : entry.status === 'no_show'
                          ? 'You were marked as not present.'
                          : 'This queue entry is no longer active.'}
                    </p>
                  )}
                </div>

                <ol className="journey" aria-label="Queue progress">
                  {JOURNEY.map((phase, index) => {
                    const reached = index <= stepIndex;
                    const current = index === stepIndex;
                    return (
                      <li
                        key={phase.key}
                        className={`journey__step${reached ? ' journey__step--reached' : ''}${
                          current ? ' journey__step--current' : ''
                        }`}
                      >
                        <span className="journey__dot" aria-hidden="true">
                          {reached ? <Check size={11} /> : null}
                        </span>
                        <span className="journey__label">{phase.label}</span>
                      </li>
                    );
                  })}
                </ol>

                {entry.is_emergency ? (
                  <p className="queue-card__emergency">
                    <span className="badge badge--emergency">Priority</span>
                    Hospital staff marked your case as an emergency, so you are seen sooner.
                  </p>
                ) : null}

                <p className="queue-card__foot">
                  Appointment slot: {formatDate(entry.slot_time)},{' '}
                  {formatClockTime(String(entry.slot_time).split(' ')[1])}
                  {hasActive ? ' · updates live while this page is open' : null}
                </p>
              </section>
            );
          })}
        </div>
      )}
    </PatientShell>
  );
}
