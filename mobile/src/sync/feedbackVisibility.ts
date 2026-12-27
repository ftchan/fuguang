export function syncFeedbackVisibility(runtime: { running: boolean; originPath?: string; pull?: boolean }, pathname: string) {
  const initiatedHere = runtime.originPath === pathname;
  return {
    refreshing: runtime.running && runtime.pull === true && initiatedHere,
    showProgress: runtime.running && !!runtime.originPath && !initiatedHere,
  };
}
