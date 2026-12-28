/**
 * Contract-initiation authentication policy shared by file and template flows.
 * OpenPlatform globalAuthState: 1=unauthenticated, 2=authenticated, 3=pending.
 * Local auth state 3 is accepted only when the global response is absent; an
 * explicit global state always wins because a channel migration can require
 * re-authentication.
 */
function classifySubjectAuthState(state) {
  if (!state || state.__loadFailed) {
    return 'load_failed';
  }
  const globalState = Number(state.globalAuthState);
  const localState = Number(state.localAuthState);
  if (globalState === 2) {
    return 'authenticated';
  }
  if (globalState === 3 || localState === 2) {
    return 'pending';
  }
  if (globalState === 1 || localState === 1) {
    return 'unauthenticated';
  }
  if (!Number.isFinite(globalState) && localState === 3) {
    return 'authenticated';
  }
  return 'load_failed';
}

function canInitiateAsSubject(state) {
  return classifySubjectAuthState(state) === 'authenticated';
}

if (typeof module !== 'undefined') {
  module.exports = {
    classifySubjectAuthState,
    canInitiateAsSubject,
  };
}
