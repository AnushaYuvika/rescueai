import { useSyncExternalStore } from 'react';

// Backend wake-up state. Render's free tier sleeps after inactivity; the first request can take
// 30-60 seconds. Every API call reports here so the whole UI can say "the server is waking up".
//   checking -> ready | waking -> ready | down
let state = { phase: 'checking', since: Date.now(), attempts: 0 };
const listeners = new Set();

function emit() {
  listeners.forEach((l) => l());
}

export function setPhase(phase) {
  if (state.phase === phase) return;
  state = { ...state, phase, since: Date.now(), attempts: phase === 'ready' ? 0 : state.attempts };
  emit();
}

export function bumpAttempt() {
  state = { ...state, attempts: state.attempts + 1 };
  emit();
}

export const getStatus = () => state;

export function useBackendStatus() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    getStatus,
  );
}
