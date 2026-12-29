const BACKEND_ROUTE_PREFIX_RE = /^\/(api|mgt|pf|ocb|cb)(\/|$)/i;

/**
 * Normalize VITE_API_BASE_URL for user-admin (PC admin) requests.
 *
 * All PC-admin API paths already include backend prefixes such as
 * /api/..., /mgt/..., or /pf/.... Leaving a trailing /api in baseURL causes
 * Axios to emit /api/api/v1/... (HTTP 404).
 */
export function normalizeApiBaseUrl(raw?: string | null): string {
  if (!raw) {
    return '';
  }
  const trimmed = String(raw)
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim()
    .replace(/\/+$/, '');

  if (!trimmed || /^\/api$/i.test(trimmed)) {
    return '';
  }

  return trimmed.replace(/\/api$/i, '');
}

/**
 * Guard individual Axios requests against accidental double-prefixed /api/api/... URLs.
 */
export function sanitizeRequestBaseUrl(
  baseURL?: string | null,
  requestUrl?: string | null
): string | undefined {
  if (!baseURL) {
    return baseURL ?? undefined;
  }
  const normalized = normalizeApiBaseUrl(baseURL);
  if (!requestUrl || BACKEND_ROUTE_PREFIX_RE.test(requestUrl)) {
    return normalized;
  }
  return String(baseURL)
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim()
    .replace(/\/+$/, '');
}
