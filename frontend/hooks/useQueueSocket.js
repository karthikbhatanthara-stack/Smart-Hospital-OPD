'use client';

import { useEffect, useRef, useState } from 'react';

import { getSocket } from '../lib/socket';

const AUTH_ERRORS = ['AUTH_REQUIRED', 'INVALID_TOKEN', 'TOKEN_EXPIRED'];

/**
 * Subscribes the shared socket to one or more doctor/day queues.
 *
 * Handles connect, disconnect, reconnection (socket.io retries automatically),
 * authentication failures, room authorisation errors and cleanup. Listeners are
 * removed on every effect cleanup, so re-renders never duplicate handlers.
 *
 * @param {Object} options
 * @param {Array<{doctorId: string|number, date: string}>} options.subscriptions
 * @param {boolean} options.enabled
 * @param {(queue: object) => void} options.onQueue     queue:updated
 * @param {(position: object) => void} options.onPosition queue:position (own entry)
 * @param {(load: object) => void} options.onLoad        load:updated (admins)
 * @param {(notification: object) => void} options.onNotification notification:new
 * @returns {{connected: boolean, socketError: string}}
 */
export default function useQueueSocket({
  subscriptions = [],
  enabled = true,
  onQueue,
  onPosition,
  onLoad,
  onNotification
}) {
  const [connected, setConnected] = useState(false);
  const [socketError, setSocketError] = useState('');

  // Keep the latest callbacks without re-running the effect (and re-subscribing).
  const callbacks = useRef({ onQueue, onPosition, onLoad, onNotification });
  callbacks.current = { onQueue, onPosition, onLoad, onNotification };

  // Stable key: a new array with the same rooms must not trigger a resubscribe.
  const subscriptionKey = JSON.stringify(subscriptions);

  useEffect(() => {
    if (!enabled) return undefined;

    const rooms = JSON.parse(subscriptionKey);
    const socket = getSocket();
    let active = true;

    function subscribe() {
      rooms.forEach((room) => {
        socket.emit('queue:subscribe', { doctorId: room.doctorId, date: room.date });
      });
    }

    function handleConnect() {
      if (!active) return;
      setConnected(true);
      setSocketError('');
      subscribe();
    }

    function handleDisconnect() {
      if (active) setConnected(false);
    }

    function handleConnectError(error) {
      if (!active) return;
      setConnected(false);
      const message = String(error && error.message ? error.message : '');
      if (AUTH_ERRORS.includes(message)) {
        setSocketError('Live updates need a valid session. Please log in again.');
        // Do not retry with a token the server already rejected.
        socket.disconnect();
        return;
      }
      setSocketError('Live updates are unavailable. Retrying in the background…');
    }

    function handleQueue(payload) {
      if (active && callbacks.current.onQueue) callbacks.current.onQueue(payload);
    }

    function handlePosition(payload) {
      if (active && callbacks.current.onPosition) callbacks.current.onPosition(payload);
    }

    function handleLoad(payload) {
      if (active && callbacks.current.onLoad) callbacks.current.onLoad(payload);
    }

    function handleQueueError(payload) {
      if (!active) return;
      setSocketError(payload && payload.message ? payload.message : 'Live updates are limited.');
    }

    function handleNotification(notification) {
      if (active && callbacks.current.onNotification) {
        callbacks.current.onNotification(notification);
      }
    }

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.on('queue:updated', handleQueue);
    socket.on('queue:position', handlePosition);
    socket.on('load:updated', handleLoad);
    socket.on('notification:new', handleNotification);
    socket.on('queue:error', handleQueueError);

    if (socket.connected) handleConnect();
    else socket.connect();

    return () => {
      active = false;
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleConnectError);
      socket.off('queue:updated', handleQueue);
      socket.off('queue:position', handlePosition);
      socket.off('load:updated', handleLoad);
      socket.off('notification:new', handleNotification);
      socket.off('queue:error', handleQueueError);

      rooms.forEach((room) => {
        socket.emit('queue:unsubscribe', { doctorId: room.doctorId, date: room.date });
      });

      setConnected(false);
    };
  }, [enabled, subscriptionKey]);

  return { connected, socketError };
}
