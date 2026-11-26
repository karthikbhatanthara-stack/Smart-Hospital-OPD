'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CalendarDays,
  CheckCircle2,
  Info,
  ListOrdered
} from 'lucide-react';

import Loading from './Loading';
import useQueueSocket from '../hooks/useQueueSocket';
import { apiFetch } from '../lib/api';
import { getToken } from '../lib/auth';
import { formatDateTime } from '../lib/format';

const TYPE_ICONS = {
  queue: ListOrdered,
  emergency: AlertTriangle,
  appointment: CalendarDays,
  system: CheckCircle2,
  info: Info
};

/**
 * The last few staff alerts, newest first.
 * The list is the persisted notification inbox, so it survives a refresh; new
 * rows arrive over the shared socket and are prepended without a sounding
 * alarm.
 */
export default function AdminAlertsCard({ limit = 4 }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const payload = await apiFetch('/notifications', { token: getToken() });
      setData(payload);
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useQueueSocket({
    subscriptions: [],
    enabled: true,
    onNotification: (notification) => {
      setData((current) => {
        if (!current) return { notifications: [notification], unreadCount: notification.is_read ? 0 : 1 };
        if (current.notifications.some((item) => item.id === notification.id)) return current;

        return {
          notifications: [notification, ...current.notifications],
          unreadCount: current.unreadCount + (notification.is_read ? 0 : 1)
        };
      });
    }
  });

  const notifications = data ? data.notifications.slice(0, limit) : [];
  const unreadCount = data ? data.unreadCount : 0;

  return (
    <section className="card admin-alerts" aria-labelledby="admin-alerts-title">
      <div className="card__head-row">
        <div className="admin-alerts__heading">
          <span className="admin-alerts__icon" aria-hidden="true">
            <BellRing />
          </span>
          <div>
            <h2 className="card__title" id="admin-alerts-title">
              Queue alerts
              {unreadCount > 0 ? <span className="admin-alerts__count">{unreadCount} new</span> : null}
            </h2>
            <p className="muted">What changed in the OPD queue, as it happens.</p>
          </div>
        </div>
        <Link href="/admin/notifications" className="admin-alerts__all">
          View all
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>

      {error ? (
        <p className="alert alert--error" role="alert">
          {error}
        </p>
      ) : !data ? (
        <Loading label="Loading queue alerts…" />
      ) : notifications.length === 0 ? (
        <p className="admin-alerts__empty">
          No queue alerts yet. They appear here when a patient is called, marked as an emergency
          or completed.
        </p>
      ) : (
        <ul className="admin-alerts__list">
          {notifications.map((notification) => {
            const Icon = TYPE_ICONS[notification.type] || Info;
            return (
              <li
                key={notification.id}
                className={`admin-alert${notification.is_read ? '' : ' admin-alert--unread'}`}
              >
                <span className={`admin-alert__icon admin-alert__icon--${notification.type}`} aria-hidden="true">
                  <Icon />
                </span>
                <div className="admin-alert__body">
                  <p className="admin-alert__message">{notification.message}</p>
                  <span className="admin-alert__time">{formatDateTime(notification.created_at)}</span>
                </div>
                {notification.is_read ? null : <span className="admin-alert__dot" aria-hidden="true" />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
