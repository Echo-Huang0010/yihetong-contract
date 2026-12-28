/**
 * Server-backed personal authentication verification helpers shared by
 * Certification, authWaiting, and contract signing flows.
 *
 * Never treat client route parameters, empty launch URLs, or optimistic
 * local storage flags as proof of completed personal authentication.
 */
function isTruthyAuthFlag(value) {
  return value === true || value === 1;
}

export function isServerPersonalAuthVerified(authStateRes, userInfo) {
  if (!userInfo || typeof userInfo !== 'object' || !isTruthyAuthFlag(userInfo.authentication)) {
    return false;
  }
  if (!authStateRes || typeof authStateRes !== 'object' || authStateRes.__loadFailed) {
    return false;
  }
  return Number(authStateRes.localAuthState) === 3;
}

export function hasValidAuthLaunchUrl(url) {
  if (typeof url !== 'string') {
    return false;
  }
  const trimmed = url.trim();
  if (!trimmed) {
    return false;
  }
  const lower = trimmed.toLowerCase();
  if (lower === 'null' || lower === 'undefined') {
    return false;
  }
  return /^https?:\/\/[^\s/$.?#][^\s]*$/i.test(trimmed);
}
