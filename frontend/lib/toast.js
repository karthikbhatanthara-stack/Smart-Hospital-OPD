'use client';

/**
 * Minimal toast bus. Pages call toast.success(...) / toast.error(...) and the
 * Toaster mounted in the root layout renders the message. No context provider
 * or extra dependency needed.
 */
const EVENT = 'sh-opd:toast';

function publish(message, tone) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { message, tone } }));
}

export const TOAST_EVENT = EVENT;

export const toast = {
  success(message) {
    publish(message, 'success');
  },
  error(message) {
    publish(message, 'error');
  }
};

export default toast;
