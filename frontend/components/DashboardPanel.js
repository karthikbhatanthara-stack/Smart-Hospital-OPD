'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Gauge,
  RefreshCw,
  Stethoscope,
  Timer,
  UserX
} from 'lucide-react';

import Loading from './Loading';
import useQueueSocket from '../hooks/useQueueSocket';
import { apiFetch } from '../lib/api';
import { getToken } from '../lib/auth';

function pad(value) {
  return String(value).padStart(2, '0');
}

function todayString() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function dayLabel(dateString) {
  const date = new Date(`${dateString}T00:00:00`);
  if (Number.isNaN(date.getTime())) return dateString;
  return date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
}

function minutesLabel(value) {
  return value === null || value === undefined ? '—' : `${value} min`;
}

/**
 * Hospital-wide OPD dashboard.
 *
 * Reads one aggregate snapshot from the API, then refreshes quietly whenever the
 * live OPD load changes for the day being viewed — the numbers always come from
 * the database, never from socket payloads.
 */
export default function DashboardPanel() {
  const [date, setDate] = useState(todayString());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const dateRef = useRef(date);
  dateRef.current = date;

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');

      try {
        const payload = await apiFetch(`/analytics/overview?date=${date}`, {
          token: getToken()
        });
        setData(payload);
      } catch (loadError) {
        setError(loadError.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [date]
  );

  useEffect(() => {
    load();
  }, [load]);

  const { connected, socketError } = useQueueSocket({
    subscriptions: [],
    enabled: true,
    onLoad: (loadEvent) => {
      // load:updated only describes today, so only refresh when it applies.
      if (loadEvent && loadEvent.date === dateRef.current) load({ silent: true });
    }
  });

  const maxTrend = data ? Math.max(...data.trend.map((day) => day.total), 1) : 1;
  const summary = data ? data.summary : null;

  const kpis = summary
    ? [
        {
          key: 'total',
          label: 'Appointments',
          value: summary.total,
          hint: `of ${summary.capacity} slots opened`,
          icon: CalendarDays
        },
        {
          key: 'waiting',
          label: 'Waiting now',
          value: summary.waiting,
          hint: `${summary.active} active in queue`,
          icon: Clock3,
          tone: 'amber'
        },
        {
          key: 'in_consultation',
          label: 'In consultation',
          value: summary.in_consultation,
          hint: `${summary.active_doctors} active doctors`,
          icon: Stethoscope,
          tone: 'blue'
        },
        {
          key: 'completed',
          label: 'Completed',
          value: summary.completed,
          hint: `${summary.completion_rate}% completion rate`,
          icon: CheckCircle2
        },
        {
          key: 'no_show',
          label: 'No-show',
          value: summary.no_show,
          hint: `${summary.no_show_rate}% of bookings`,
          icon: UserX
        },
        {
          key: 'emergency',
          label: 'Emergency',
          value: summary.emergency,
          hint: 'active priority patients',
          icon: AlertTriangle,
          tone: 'red'
        },
        {
          key: 'utilisation',
          label: 'Capacity used',
          value: `${summary.utilisation}%`,
          hint: `${summary.capacity} slots opened`,
          icon: Gauge
        },
        {
          key: 'wait',
          label: 'Average wait',
          value: minutesLabel(summary.avg_wait_minutes),
          hint: `consultation ${minutesLabel(summary.avg_consult_minutes)}`,
          icon: Timer
        }
      ]
    : [];

  return (
    <div>
      <div className="dashboard-toolbar">
        <div>
          <label className="field__label" htmlFor="dashboard-date">
            Queue date
          </label>
          <input
            id="dashboard-date"
            type="date"
            className="input"
            value={date}
            max="2999-12-31"
            onChange={(event) => setDate(event.target.value || todayString())}
          />
        </div>
        <div className="notification-toolbar__actions">
          <span className={`live-pill${connected ? ' live-pill--on' : ''}`}>
            <span className="live-dot" aria-hidden="true" />
            {connected ? 'Live' : 'Connecting…'}
          </span>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => load()}
            disabled={loading || refreshing}
          >
            <RefreshCw aria-hidden="true" />
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {socketError ? (
        <p className="alert alert--warning" role="status">
          {socketError}
        </p>
      ) : null}

      {error ? (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      ) : null}

      {loading && !data ? (
        <Loading label="Loading OPD statistics…" />
      ) : summary ? (
        <>
          <div className="kpi-grid">
            {kpis.map((kpi) => {
              const Icon = kpi.icon;
              return (
                <div className={`stat-card lift${kpi.tone ? ` stat-card--${kpi.tone}` : ''}`} key={kpi.key}>
                  <span className="stat-card__icon">
                    <Icon aria-hidden="true" />
                  </span>
                  <div className="stat-card__body">
                    <p className="stat-card__label">{kpi.label}</p>
                    <p className="stat-card__value">{kpi.value}</p>
                    <p className="stat-card__hint">{kpi.hint}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {summary.total === 0 ? (
            <p className="dashboard-note">
              No appointments are booked for this date yet. Pick another date or open OPD sessions
              under <strong>Schedules</strong>.
            </p>
          ) : null}

          <section className="card dashboard-section">
            <div className="card__head-row">
              <div>
                <h2 className="card__title">Last 7 days</h2>
                <p className="muted">Bookings per day, with the completed part filled in</p>
              </div>
              <span className="badge badge--active">
                <CalendarCheck2 size={12} aria-hidden="true" />
                {data.trend.reduce((total, day) => total + day.total, 0)} bookings
              </span>
            </div>
            <div className="trend-chart">
              {data.trend.map((day) => {
                const height = Math.max(4, Math.round((day.total / maxTrend) * 100));
                const completedPart = day.total
                  ? Math.round((day.completed / day.total) * 100)
                  : 0;

                return (
                  <div className="trend-column" key={day.date}>
                    <div className="trend-plot">
                      <div
                        className="trend-bar"
                        style={{ height: `${height}%` }}
                        title={`${day.date}: ${day.total} booked, ${day.completed} completed`}
                      >
                        <span
                          className="trend-bar__completed"
                          style={{ height: `${completedPart}%` }}
                        />
                      </div>
                    </div>
                    <span className="trend-column__value">{day.total}</span>
                    <span className="trend-column__label">{dayLabel(day.date)}</span>
                  </div>
                );
              })}
            </div>
            <div className="trend-legend">
              <span>
                <span className="trend-legend__key trend-legend__key--total" />
                Booked
              </span>
              <span>
                <span className="trend-legend__key trend-legend__key--completed" />
                Completed
              </span>
            </div>
          </section>

          <section className="card dashboard-section">
            <div className="card__head-row">
              <div>
                <h2 className="card__title">Queue load by doctor</h2>
                <p className="muted">Bookings against the slots each doctor opened</p>
              </div>
              <span className="badge badge--live">Live data</span>
            </div>
            <div className="dashboard-table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Doctor</th>
                    <th scope="col">Booked</th>
                    <th scope="col">Waiting</th>
                    <th scope="col">In consult</th>
                    <th scope="col">Completed</th>
                    <th scope="col">No-show</th>
                    <th scope="col">Emergency</th>
                    <th scope="col">Average wait</th>
                    <th scope="col">Load</th>
                  </tr>
                </thead>
                <tbody>
                  {data.doctors.map((doctor) => (
                    <tr key={doctor.id}>
                      <td>
                        <span className="doctor-name">{doctor.name}</span>
                        <span className="doctor-dept">{doctor.department}</span>
                        {doctor.is_active ? null : (
                          <span className="badge badge--inactive">Inactive</span>
                        )}
                      </td>
                      <td>{doctor.total}</td>
                      <td>{doctor.waiting}</td>
                      <td>{doctor.in_consultation}</td>
                      <td>{doctor.completed}</td>
                      <td>{doctor.no_show}</td>
                      <td>{doctor.emergency}</td>
                      <td>{minutesLabel(doctor.avg_wait_minutes)}</td>
                      <td>
                        <div className="load-cell">
                          <span className="load-meter">
                            <span style={{ width: `${Math.min(100, doctor.utilisation)}%` }} />
                          </span>
                          <span className="load-cell__text">
                            {doctor.total} / {doctor.capacity}
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
