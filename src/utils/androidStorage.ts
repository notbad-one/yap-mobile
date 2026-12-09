type AndroidSystemStorageBridge = {
  hasAllFilesAccess?: () => boolean;
  requestAllFilesAccess?: () => string;
  rescanMediaFile?: (path: string) => void;
};

function systemBridge(): AndroidSystemStorageBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { YapAndroidSystem?: AndroidSystemStorageBridge }).YapAndroidSystem;
}

export function isAndroidStorageBridgeAvailable(): boolean {
  return typeof systemBridge()?.hasAllFilesAccess === 'function';
}

export function hasAndroidAllFilesAccess(): boolean {
  const bridge = systemBridge();
  if (typeof bridge?.hasAllFilesAccess !== 'function') return true;
  try {
    return Boolean(bridge.hasAllFilesAccess());
  } catch {
    return false;
  }
}

export function requestAndroidAllFilesAccess(): string {
  const bridge = systemBridge();
  if (typeof bridge?.requestAllFilesAccess !== 'function') return 'unavailable';
  try {
    return bridge.requestAllFilesAccess();
  } catch {
    return 'error';
  }
}

export function rescanAndroidMediaFile(path: string | null | undefined): void {
  if (!path) return;
  try {
    systemBridge()?.rescanMediaFile?.(path);
  } catch {
    // ignore scanner errors
  }
}
