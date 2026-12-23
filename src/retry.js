// Grow the delay after consecutive failures and spread requests across clients.
export function nextRetry(previous, error, {
  now = Date.now(), initialDelay = 5 * 60000, maxDelay = 60 * 60000, random = Math.random
} = {}) {
  const failureCount = Math.min((previous?.failureCount || 0) + 1, 32);
  const delay = Math.min(maxDelay, initialDelay * 2 ** (failureCount - 1) * (1 + .2 * random()));
  const retryAt = Math.max(now + delay, Number.isFinite(error?.retryAt) ? error.retryAt : 0);
  return { failureCount, retryAt };
}

export function httpError(response) {
  const error = new Error("HTTP " + response.status);
  const value = response.headers.get("Retry-After");
  if (value !== null && value.trim()) {
    const seconds = Number(value);
    const retryAt = Number.isFinite(seconds) && seconds >= 0 ? Date.now() + seconds * 1000 : Date.parse(value);
    if (Number.isFinite(retryAt)) error.retryAt = retryAt;
  }
  return error;
}
