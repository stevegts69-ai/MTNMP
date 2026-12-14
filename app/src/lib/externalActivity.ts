export const EXTERNAL_ACTIVITY_MAX_MS = 60_000;

interface ExternalActivity {
  reason: string;
  startedAt: number;
}

let externalActivity: ExternalActivity | null = null;
let expiryTimer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<(expired: boolean) => void>();

function notifyListeners(expired = false) {
  listeners.forEach((listener) => listener(expired));
}

export function begin(reason: string) {
  if (externalActivity) return;

  externalActivity = { reason, startedAt: Date.now() };
  expiryTimer = setTimeout(() => finish(true), EXTERNAL_ACTIVITY_MAX_MS);
  notifyListeners();
}

function finish(expired: boolean) {
  if (!externalActivity) return;

  externalActivity = null;
  if (expiryTimer) clearTimeout(expiryTimer);
  expiryTimer = null;
  notifyListeners(expired);
}

export function end() {
  finish(
    externalActivity !== null &&
      Date.now() - externalActivity.startedAt >= EXTERNAL_ACTIVITY_MAX_MS
  );
}

export function isInProgress() {
  if (
    externalActivity &&
    Date.now() - externalActivity.startedAt >= EXTERNAL_ACTIVITY_MAX_MS
  ) {
    finish(true);
  }
  return externalActivity !== null;
}

export function subscribeToExternalActivity(listener: (expired: boolean) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
