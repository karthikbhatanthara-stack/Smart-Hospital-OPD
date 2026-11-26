import { io } from 'socket.io-client';

import { getToken } from './auth';

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:4000';

let socket = null;

/**
 * One shared Socket.IO connection for the whole browser session.
 * `auth` is a function so every (re)connection sends the current JWT — a token
 * refreshed in another tab is picked up instead of the stale one.
 */
export function getSocket() {
  if (socket) return socket;

  socket = io(SOCKET_URL, {
    autoConnect: false,
    transports: ['websocket', 'polling'],
    auth: (callback) => callback({ token: getToken() })
  });

  return socket;
}

export function closeSocket() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
}
