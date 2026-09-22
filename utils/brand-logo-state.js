export function normalizeBrandLogoSource(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function createBrandLogoState(source = '') {
  return {
    source: normalizeBrandLogoSource(source),
    loadedSource: '',
    failedSource: '',
  };
}

export function syncBrandLogoSource(state, source) {
  const nextSource = normalizeBrandLogoSource(source);
  if (state.source !== nextSource) {
    state.source = nextSource;
    state.loadedSource = '';
    state.failedSource = '';
  }
  return state;
}

export function brandLogoEventSource(event) {
  const currentDataset = event && event.currentTarget && event.currentTarget.dataset;
  const targetDataset = event && event.target && event.target.dataset;
  return normalizeBrandLogoSource(
    (currentDataset && (currentDataset.logoSource || currentDataset.logosource)) ||
      (targetDataset && (targetDataset.logoSource || targetDataset.logosource)) ||
      ''
  );
}

export function markBrandLogoLoaded(state, event) {
  const source = brandLogoEventSource(event);
  if (!source || source !== state.source) return false;
  state.loadedSource = source;
  state.failedSource = '';
  return true;
}

export function markBrandLogoFailed(state, event) {
  const source = brandLogoEventSource(event);
  if (!source || source !== state.source) return false;
  state.loadedSource = '';
  state.failedSource = source;
  return true;
}

export function getBrandLogoVisibility(state) {
  const hasSource = Boolean(state.source);
  const failed = hasSource && state.failedSource === state.source;
  const ready = hasSource && !failed && state.loadedSource === state.source;
  return {
    showFallback: !ready,
    showImage: hasSource && !failed,
    imageReady: ready,
  };
}
