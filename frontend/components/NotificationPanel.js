'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BellOff } from 'lucide-react';

import Loading from './Loading';
import EmptyState from './EmptyState';
import useQueueSocket from '../hooks/useQueueSocket';
import { apiFetch } from '../lib/api';
import { getToken } from '../lib/auth';
import { formatDateTime } from '../lib/format';
import { toast } from '../lib/toast';

const TYPE_LABELS = {
  queue: 'Queue',
  appointment: 'Appointment',
  emergency: 'Emergency',
  system: 'System',
  info: 'Info'
};

const TYPE_CLASSES = {
  queue: 'badge--in_consultation',
  appointment: 'badge--active',
  emergency: 'badge--emergency',
  system: 'badge--cancelled',
  info: 'badge--inactive'
};

/**
 * The patient's notification inbox.
 *
 * Fetches the stored notifications, then keeps the list live through the
 * `notification:new` socket event. Only the signed-in user's user room receives
 * that event, so no filtering of other people's messages is needed.
 */
export default function NotificationPanel({
  emptyTitle = "You're all caught up",
  emptyMessage = 'You have no notifications yet. We will let you know here when your turn is approaching.',
  emptyAction = (
    <Link href="/patient/queue" className="btn btn--secondary">
      View my queue
    </Link>
  )
}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [markingAll, setMarkingAll] = useState(false);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const payload = await apiFetch('/notifications', { token: getToken() });
      setData(payload);
    } catch (error) {
      setLoadError(error.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const { connected, socketError } = useQueueSocket({
    subscriptions: [],
    enabled: true,
    onNotification: (notification) => {
      setData((current) => {
        if (!current) {
          return { notifications: [notification], unreadCount: notification.is_read ? 0 : 1 };
        }
        if (current.notifications.some((item) => item.id === notification.id)) return current;

        return {
          notifications: [notification, ...current.notifications],
          unreadCount: current.unreadCount + (notification.is_read ? 0 : 1)
        };
      });
    }
  });

  async function markRead(notification) {
    setBusyId(notification.id);
    setActionError('');
    setNotice('');
    try {
      await apiFetch(`/notifications/${notification.id}/read`, {
        method: 'PATCH',
        token: getToken()
      });
      setData((current) => {
        if (!current) return current;
        return {
          ...current,
          unreadCount: Math.max(0, current.unreadCount - (notification.is_read ? 0 : 1)),
          notifications: current.notifications.map((item) =>
            item.id === notification.id ? { ...item, is_read: true } : item
          )
        };
      });
    } catch (error) {
      setActionError(error.message);
    } finally {
      setBusyId(null);
    }
  }

  async function markAllRead() {
    if (!data) return;
    const unread = data.notifications.filter((item) => !item.is_read);
    if (unread.length === 0) return;

    setMarkingAll(true);
    setActionError('');
    setNotice('');
    try {
      for (const item of unread) {
        await apiFetch(`/notifications/${item.id}/read`, {
          method: 'PATCH',
          token: getToken()
        });
      }
      setNotice('All notifications marked as read.');
      toast.success('All notifications marked as read.');
      await load();
    } catch (error) {
      setActionError(error.message);
      await load();
    } finally {
      setMarkingAll(false);
    }
  }

  const notifications = data ? data.notifications : [];
  const unreadCount = data ? data.unreadCount : 0;

  return (
    <div>
      <div className="notification-toolbar">
        <p className="muted">
          {loading ? 'Loading…' : `${unreadCount} unread of ${notifications.length}`}
        </p>
        <div className="notification-toolbar__actions">
          <span className={`live-pill${connected ? ' live-pill--on' : ''}`}>
            <span className="live-dot" aria-hidden="true" />
            {connected ? 'Live' : 'Connecting…'}
          </span>
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={markAllRead}
            disabled={markingAll || unreadCount === 0}
          >
            {markingAll ? 'Marking…' : 'Mark all as read'}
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

      {loading ? (
        <Loading label="Loading your notifications…" />
      ) : loadError ? (
        <div className="empty-state">
          <p className="alert alert--error" role="alert">
            {loadError}
          </p>
          <button type="button" className="btn btn--secondary" onClick={load}>
            Try again
          </button>
        </div>
      ) : notifications.length === 0 ? (
        <EmptyState icon={BellOff} title={emptyTitle} actions={emptyAction}>
          {emptyMessage}
        </EmptyState>
      ) : (
        <ul className="notification-list">
          {notifications.map((notification) => (
            <li
              key={notification.id}
              className={`notification${notification.is_read ? '' : ' notification--unread'}`}
            >
              <span className="notification__dot" aria-hidden="true" />
              <div className="notification__body">
                <div className="notification__meta">
                  <span
                    className={`badge ${TYPE_CLASSES[notification.type] || 'badge--inactive'}`}
                  >
                    {TYPE_LABELS[notification.type] || notification.type}
                  </span>
                  <span className="notification__time">
                    {formatDateTime(notification.created_at)}
                  </span>
                  {notification.is_read ? null : (
                    <span className="notification__new">New</span>
                  )}
                </div>
                <p className="notification__message">{notification.message}</p>
              </div>
              <div className="notification__action">
                {notification.is_read ? (
                  <span className="muted">Read</span>
                ) : (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => markRead(notification)}
                    disabled={busyId === notification.id}
                  >
                    {busyId === notification.id ? 'Saving…' : 'Mark read'}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
