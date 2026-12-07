export function getPushUiState({
  supported,
  permission,
  publicKeyConfigured,
  serviceReady,
  hasSavedSubscription,
}) {
  if (!supported) return 'unsupported'
  if (permission === 'denied') return 'blocked'
  if (!publicKeyConfigured || serviceReady !== true) return 'setup-incomplete'
  if (permission === 'granted' && hasSavedSubscription) return 'enabled'
  return 'available'
}
