'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import { AlertTriangle, CheckCircle2, Clock3, Stethoscope } from 'lucide-react';

import AdminShell from '../../../components/AdminShell';
import ProtectedRoute from '../../../components/ProtectedRoute';
import StatusBadge from '../../../components/StatusBadge';
import Loading from '../../../components/Loading';
import EmptyState from '../../../components/EmptyState';
import { toast } from '../../../lib/toast';
import useQueueSocket from '../../../hooks/useQueueSocket';
import { apiFetch } from '../../../lib/api';
import { getToken } from '../../../lib/auth';
import { formatClockTime, todayIso } from '../../../lib/format';

const STATUS_MESSAGES = {
  completed: 'marked completed',
  no_show: 'marked as not present',
  cancelled: 'cancelled'
};

const CONFIRM_TEXT = {
  no_show: 'as not present? They will lose their place.',
  cancelled: 'cancelled? Their appointment slot is freed.',
  emergency: 'as an emergency? They move ahead of all normal patients.'
};

export default function AdminQueuePage() {
  return (
    <ProtectedRoute role="admin">
      {(user) => <QueueView user={user} />}
    </ProtectedRoute>
  );
}

function QueueView({ user }) {
  const [doctors, setDoctors] = useState([]);
  const [doctorId, setDoctorId] = useState('');
  const [date, setDate] = useState(todayIso());
  const [queue, setQueue] = useState(null);
  const [load, setLoad] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(null);

  useEffect(() => {
    let active = true;
    apiFetch('/doctors?includeInactive=true', { token: getToken() })
      .then((data) => {
        if (!active) return;
        setDoctors(data.doctors);
        if (data.doctors.length > 0) setDoctorId(String(data.doctors[0].id));
        else setLoading(false);
      })
      .catch((requestError) => {
        if (!active) return;
        setError(requestError.message);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadQueue = useCallback(async () => {
    if (!doctorId) return;
    setError('');
    try {
      const data = await apiFetch(`/queue?doctorId=${doctorId}&date=${date}`, {
        token: getToken()
      });
      setQueue(data.queue);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [doctorId, date]);

  useEffect(() => {
    if (doctorId) loadQueue();
  }, [doctorId, date, loadQueue]);

  const subscriptions = useMemo(
    () => (doctorId ? [{ doctorId: String(doctorId), date }] : []),
    [doctorId, date]
  );

  const { connected, socketError } = useQueueSocket({
    subscriptions,
    enabled: Boolean(doctorId),
    onQueue: (payload) => {
      if (payload && payload.date === date && String(payload.doctor.id) === String(doctorId)) {
        setQueue(payload);
      }
    },
    onLoad: (nextLoad) => setLoad(nextLoad)
  });

  async function callNext() {
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      const data = await apiFetch('/queue/call-next', {
        method: 'POST',
        body: { doctor_id: Number(doctorId), date },
        token: getToken()
      });
      setNotice(`Calling token ${data.called.tokenNo}.`);
      toast.success(`Calling token ${data.called.tokenNo}.`);
      await loadQueue();
    } catch (requestError) {
      setActionError(requestError.message);
      if (
        requestError.code === 'CONSULTATION_IN_PROGRESS' ||
        requestError.code === 'QUEUE_EMPTY'
      ) {
        await loadQueue();
      }
    } finally {
      setBusy(false);
    }
  }

  async function markEmergency(entry) {
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await apiFetch(`/queue/${entry.id}/emergency`, {
        method: 'PATCH',
        token: getToken()
      });
      setNotice(`Token ${entry.token_no} moved to the front as an emergency.`);
      toast.success(`Token ${entry.token_no} is now an emergency priority.`);
      setConfirming(null);
      await loadQueue();
    } catch (requestError) {
      setActionError(requestError.message);
      setConfirming(null);
      await loadQueue();
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(entry, status) {
    setBusy(true);
    setActionError('');
    setNotice('');
    try {
      await apiFetch(`/queue/${entry.id}/status`, {
        method: 'PATCH',
        body: { status },
        token: getToken()
      });
      setNotice(`Token ${entry.token_no} ${STATUS_MESSAGES[status]}.`);
      toast.success(`Token ${entry.token_no} ${STATUS_MESSAGES[status]}.`);
      setConfirming(null);
      await loadQueue();
    } catch (requestError) {
      setActionError(requestError.message);
      setConfirming(null);
      await loadQueue();
    } finally {
      setBusy(false);
    }
  }

  const entries = queue ? queue.entries : [];
  const stats = queue ? queue.stats : null;
  const inConsultation = entries.find((entry) => entry.status === 'in_consultation') || null;
  const waitingCount = entries.filter((entry) => entry.status === 'waiting').length;
  const canCallNext = Boolean(queue) && !busy && !inConsultation && waitingCount > 0;

  return (
    <AdminShell user={user}>
      <div className="page-head page-head--row">
        <div>
          <span className="eyebrow">Queue management</span>
          <h1>Live queue</h1>
          <p>Call patients in order and keep the queue moving.</p>
        </div>
        <div className="queue-actions">
          <span className={`live-pill${connected ? ' live-pill--on' : ''}`}>
            <span className="live-dot" aria-hidden="true" />
            {connected ? 'Live' : 'Connecting…'}
          </span>
          <button
            type="button"
            className="btn btn--primary"
            onClick={callNext}
            disabled={!canCallNext}
            title={
              inConsultation
                ? 'Complete the current consultation first'
                : waitingCount === 0
                  ? 'No patients are waiting'
                  : 'Call the next patient'
            }
          >
            {busy ? 'Working…' : 'Call next patient'}
          </button>
        </div>
      </div>

      {socketError ? (
        <p className="alert alert--warning" role="status">
          {socketError}
        </p>
      ) : null}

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

      <section className="section-card" aria-label="Choose doctor and date">
        <div className="form-grid">
          <div className="form-field">
            <label className="form-label" htmlFor="queue-doctor">
              Doctor
            </label>
            <select
              id="queue-doctor"
              className="input"
              value={doctorId}
              onChange={(event) => {
                setDoctorId(event.target.value);
                setConfirming(null);
              }}
            >
              {doctors.length === 0 ? <option value="">No doctors available</option> : null}
              {doctors.map((doctor) => (
                <option key={doctor.id} value={doctor.id}>
                  {doctor.name} — {doctor.department}
                  {doctor.is_active ? '' : ' (inactive)'}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label className="form-label" htmlFor="queue-date">
              Date
            </label>
            <div className="queue-date-row">
              <input
                id="queue-date"
                type="date"
                className="input"
                value={date}
                onChange={(event) => {
                  setDate(event.target.value);
                  setConfirming(null);
                }}
              />
              <button type="button" className="btn btn--secondary" onClick={loadQueue} disabled={busy}>
                Refresh
              </button>
            </div>
          </div>
        </div>
      </section>

      {stats ? (
        <div className="kpi-grid">
          <div className="stat-card">
            <span className="stat-card__icon">
              <Clock3 aria-hidden="true" />
            </span>
            <div className="stat-card__body">
              <p className="stat-card__label">Waiting</p>
              <p className="stat-card__value">{stats.waiting}</p>
              <p className="stat-card__hint">patients in line</p>
            </div>
          </div>
          <div className="stat-card stat-card--blue">
            <span className="stat-card__icon">
              <Stethoscope aria-hidden="true" />
            </span>
            <div className="stat-card__body">
              <p className="stat-card__label">In consultation</p>
              <p className="stat-card__value">{stats.in_consultation}</p>
              <p className="stat-card__hint">with the doctor now</p>
            </div>
          </div>
          <div className="stat-card">
            <span className="stat-card__icon">
              <CheckCircle2 aria-hidden="true" />
            </span>
            <div className="stat-card__body">
              <p className="stat-card__label">Completed</p>
              <p className="stat-card__value">{stats.completed}</p>
              <p className="stat-card__hint">consultations done</p>
            </div>
          </div>
          <div className="stat-card stat-card--red">
            <span className="stat-card__icon">
              <AlertTriangle aria-hidden="true" />
            </span>
            <div className="stat-card__body">
              <p className="stat-card__label">Emergency</p>
              <p className="stat-card__value">{stats.emergency}</p>
              <p className="stat-card__hint">active priority cases</p>
            </div>
          </div>
        </div>
      ) : null}

      {load ? (
        <p className="load-strip">
          <span className="badge badge--live">Hospital-wide</span> {load.totals.waiting} waiting ·{' '}
          {load.totals.in_consultation} in consultation · {load.totals.completed} completed today
          {load.totals.emergency > 0 ? ` · ${load.totals.emergency} emergency` : ''}
        </p>
      ) : null}

      {inConsultation ? (
        <section className="current-patient" aria-label="Current consultation">
          <div>
            <p className="current-patient__label">Now in consultation</p>
            <p className="current-patient__name">
              Token {inConsultation.token_no} · {inConsultation.patient_name}
            </p>
            <p className="current-patient__meta">
              Called at {formatClockTime(String(inConsultation.called_at || '').split(' ')[1])}
              {inConsultation.is_emergency ? ' · emergency' : ''}
            </p>
          </div>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => changeStatus(inConsultation, 'completed')}
            disabled={busy}
          >
            Mark completed
          </button>
        </section>
      ) : null}

      {loading ? (
        <Loading label="Loading the queue…" />
      ) : error ? (
        <div className="empty-state">
          <p className="alert alert--error" role="alert">
            {error}
          </p>
          <button type="button" className="btn btn--secondary" onClick={loadQueue}>
            Try again
          </button>
        </div>
      ) : entries.length === 0 ? (
        <EmptyState icon={Clock3} title="No patients in this queue">
          Bookings for this doctor and date will appear here automatically as patients book.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Pos</th>
                <th scope="col">Token</th>
                <th scope="col">Patient</th>
                <th scope="col">Status</th>
                <th scope="col">Joined</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr
                  key={entry.id}
                  className={entry.is_emergency ? 'table__row--emergency' : undefined}
                >
                  <td>
                    <span className="table__primary">#{entry.position}</span>
                  </td>
                  <td>
                    <span className="table__primary">{entry.token_no}</span>
                    {entry.is_emergency ? (
                      <span className="table__meta block">
                        <span className="badge badge--emergency">Priority</span>
                      </span>
                    ) : null}
                  </td>
                  <td>
                    <span className="table__primary">{entry.patient_name}</span>
                    <span className="table__meta block">
                      Slot {formatClockTime(String(entry.slot_time).split(' ')[1])}
                    </span>
                  </td>
                  <td>
                    <StatusBadge status={entry.status} />
                    {entry.status === 'waiting' ? (
                      <span className="table__meta block">~{entry.estimated_wait_minutes} min wait</span>
                    ) : null}
                  </td>
                  <td>
                    <span className="table__meta">
                      {formatClockTime(String(entry.joined_at || '').split(' ')[1])}
                    </span>
                  </td>
                  <td>
                    {confirming && confirming.id === entry.id ? (
                      <div className="inline-confirm">
                        <span>
                          Mark token {entry.token_no} {CONFIRM_TEXT[confirming.action]}
                        </span>
                        <button
                          type="button"
                          className="btn btn--danger btn--sm"
                          onClick={() =>
                            confirming.action === 'emergency'
                              ? markEmergency(entry)
                              : changeStatus(entry, confirming.action)
                          }
                          disabled={busy}
                        >
                          Confirm
                        </button>
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() => setConfirming(null)}
                          disabled={busy}
                        >
                          Keep
                        </button>
                      </div>
                    ) : entry.status === 'waiting' ? (
                      <div className="row-actions">
                        {!entry.is_emergency ? (
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            onClick={() => setConfirming({ id: entry.id, action: 'emergency' })}
                            disabled={busy}
                          >
                            Emergency
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          onClick={() => setConfirming({ id: entry.id, action: 'no_show' })}
                          disabled={busy}
                        >
                          No-show
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => setConfirming({ id: entry.id, action: 'cancelled' })}
                          disabled={busy}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        onClick={() => changeStatus(entry, 'completed')}
                        disabled={busy}
                      >
                        Complete
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminShell>
  );
}
