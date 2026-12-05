import { useSettingsStore } from '@/stores/settingsStore';
import type { ThemeMode } from '@/types/Settings';

type AndroidSystemBridge = {
  setThemeMode?: (mode: string, isDark: boolean) => void;
};

export function resolveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'dark';
}

export function applyTheme(mode: ThemeMode) {
  const resolved = resolveTheme(mode);
  const isDark = resolved === 'dark';

  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.dataset.theme = resolved;
    root.style.colorScheme = resolved;
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('yap-theme-mode', mode);
    }
  } catch {
    // ignore storage errors
  }

  const bridge = (window as unknown as { YapAndroidSystem?: AndroidSystemBridge }).YapAndroidSystem;
  try {
    bridge?.setThemeMode?.(mode, isDark);
  } catch {
    // ignore Android bridge errors
  }
}

let initialized = false;

export function initThemeSync() {
  if (initialized) return;
  initialized = true;

  applyTheme(useSettingsStore.getState().theme);

  useSettingsStore.subscribe((state, previous) => {
    if (state.theme !== previous.theme) {
      applyTheme(state.theme);
    }
  });

  if (typeof window !== 'undefined' && window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = () => {
      if (useSettingsStore.getState().theme === 'system') {
        applyTheme('system');
      }
    };
    mq.addEventListener?.('change', onSystemChange);
  }
}
