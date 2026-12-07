import {
  type AnimationSpeed,
  type DownloadBackend,
  type Settings,
  type SoundCloudRipsFormat,
  type ToolName,
  type TransitionSettings,
} from '@/types/Settings';
import { createTauriStore } from '@tauri-store/zustand';
import { create } from 'zustand';
import { isTauri } from '@/utils/isTauri';

type SettingsState = Settings & {
  hydrated: boolean;
  lyricaInstalled: boolean;
  geniusConfigured: boolean;
  disabledTools: ToolName[];
  setHydrated: (hydrated: boolean) => void;
  setTheme: (theme: Settings['theme']) => void;
  setAnimationSpeed: (speed: AnimationSpeed) => void;
  setDownloadBackend: (backend: DownloadBackend) => void;
  setSoundCloudRipsFormat: (format: SoundCloudRipsFormat) => void;
  setOnboardingCompleted: (completed: boolean) => void;
  setShowAudioInfo: (enabled: boolean) => void;
  setSeparateVideoLyrics: (enabled: boolean) => void;
  setSuspendHiddenVideo: (enabled: boolean) => void;
  setLyricaEnabled: (enabled: boolean) => void;
  setResolver: (config: Pick<Settings, 'resolverMode' | 'resolverUrl' | 'resolverSources'>) => void;
  addMusicFolder: (path: string) => void;
  removeMusicFolder: (path: string) => void;
  setMusicFolders: (folders: string[]) => void;
  setVolumeNormLevel: (level: Settings['volumeNormLevel']) => void;
  setVolumeNormEnabled: (enabled: Settings['volumeNormEnabled']) => void;
  setVolumeGesture: (binding: Settings['volumeGesture']) => void;
  setVolumeGestureEnabled: (enabled: boolean) => void;
  setRestartOnPrevious: (enabled: boolean) => void;
  setPauseOnDisconnect: (enabled: boolean) => void;
  setTransitions: (settings: Partial<TransitionSettings>) => void;
};

const normalizeFolder = (path: string) => path.trim();

const normalizeFolders = (folders: string[]) => {
  const unique = new Set<string>();

  for (const folder of folders) {
    const normalized = normalizeFolder(folder);

    if (normalized) {
      unique.add(normalized);
    }
  }

  return [...unique];
};

const readOnboardingFlag = () => {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('yap-onboarding-done') === '1';
  } catch {
    return false;
  }
};

const readThemePreference = (): Settings['theme'] => {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('yap-theme-mode') : null;
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // ignore storage errors
  }
  return 'system';
};

const readAnimationSpeedPreference = (): AnimationSpeed => {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('yap-anim-speed') : null;
    if (saved === 'off' || saved === 'fast' || saved === 'normal' || saved === 'slow') return saved;
  } catch {
    // ignore storage errors
  }
  return 'normal';
};

export const useSettingsStore = create<SettingsState>((set, get) => ({
  hydrated: !isTauri(),
  setHydrated: (hydrated) => set({ hydrated }),
  theme: readThemePreference(),
  setTheme: (theme) => {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem('yap-theme-mode', theme);
    } catch {
      // ignore storage errors
    }
    set({ theme });
  },
  animationSpeed: readAnimationSpeedPreference(),
  setAnimationSpeed: (animationSpeed) => {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem('yap-anim-speed', animationSpeed);
    } catch {
      // ignore storage errors
    }
    set({ animationSpeed });
  },
  onboardingCompleted: readOnboardingFlag(),
  setOnboardingCompleted: (onboardingCompleted) => {
    try {
      if (onboardingCompleted) localStorage.setItem('yap-onboarding-done', '1');
      else localStorage.removeItem('yap-onboarding-done');
    } catch {
      // ignore storage errors
    }
    set({ onboardingCompleted });
  },
  showAudioInfo: true,
  setShowAudioInfo: (showAudioInfo) => set({ showAudioInfo }),
  separateVideoLyrics: false,
  setSeparateVideoLyrics: (separateVideoLyrics) => set({ separateVideoLyrics }),
  suspendHiddenVideo: true,
  setSuspendHiddenVideo: (suspendHiddenVideo) => set({ suspendHiddenVideo }),
  musicFolders: [],
  downloadBackend: 'youtube',
  setDownloadBackend: (downloadBackend) => set({ downloadBackend }),
  soundcloudRipsFormat: 'mp3',
  setSoundCloudRipsFormat: (soundcloudRipsFormat) => set({ soundcloudRipsFormat }),
  lyricaEnabled: false,
  lyricaInstalled: false,
  geniusConfigured: false,
  disabledTools: [],
  metadataSource: 'auto',
  showExternalAlbumTracks: true,
  lyricsSource: 'auto',
  setLyricaEnabled: (lyricaEnabled) => set({ lyricaEnabled }),
  resolverUrl: '',
  resolverSources: [],
  setResolver: (config) => set({ ...config, resolverUrl: config.resolverUrl.trim() }),
  volumeNormEnabled: false,
  volumeNormLevel: 'normal',
  volumeGesture: null,
  setVolumeGesture: (volumeGesture) => set((state) => ({
    volumeGesture,
    volumeGestureEnabled: volumeGesture && !state.volumeGesture ? true : state.volumeGestureEnabled,
  })),
  setVolumeGestureEnabled: (volumeGestureEnabled) => set({ volumeGestureEnabled }),
  restartOnPrevious: true,
  setRestartOnPrevious: (restartOnPrevious) => set({ restartOnPrevious }),
  pauseOnDisconnect: true,
  setPauseOnDisconnect: (pauseOnDisconnect) => set({ pauseOnDisconnect }),
  transitions: {
    enabled: false,
    mode: 'smooth',
    seconds: 5,
    maxSeconds: 8,
    preset: 'auto',
    intensity: 0.7,
    trimSilence: true,
    alignBeats: true,
  },
  setTransitions: (settings) => set((state) => ({ transitions: { ...state.transitions, ...settings } })),
  addMusicFolder: (path) => {
    const normalized = normalizeFolder(path);

    if (!normalized) {
      return;
    }

    try {
      localStorage.setItem('yap-onboarding-done', '1');
    } catch {
      // ignore
    }
    set({
      musicFolders: normalizeFolders([...get().musicFolders, normalized]),
      onboardingCompleted: true,
    });
  },
  removeMusicFolder: (path) => {
    const normalized = normalizeFolder(path);
    set({ musicFolders: get().musicFolders.filter((folder) => folder !== normalized) });
  },
  setMusicFolders: (folders) => {
    set({ musicFolders: normalizeFolders(folders) });
  },
  setVolumeNormEnabled: (enabled) => set({ volumeNormEnabled: enabled }),
  setVolumeNormLevel: (volumeNormLevel) => set({ volumeNormLevel }),
}));

export const lyricaReady = (settings: SettingsState) => settings.lyricaInstalled && settings.lyricaEnabled && !settings.disabledTools.includes('lyrica');

export const geniusReady = (settings: SettingsState) => settings.geniusConfigured && !settings.disabledTools.includes('genius');

export const settingsStoreHandler = isTauri()
  ? createTauriStore('settings', useSettingsStore, {
      saveOnChange: true,
      filterKeys: ['theme', 'downloadBackend', 'soundcloudRipsFormat', 'showAudioInfo', 'separateVideoLyrics', 'suspendHiddenVideo', 'lyricaEnabled', 'musicFolders', 'volumeNormLevel', 'volumeNormEnabled', 'volumeGesture', 'volumeGestureEnabled', 'restartOnPrevious', 'pauseOnDisconnect', 'onboardingCompleted', 'resolverUrl', 'resolverMode', 'resolverSources', 'metadataSource', 'showExternalAlbumTracks', 'lyricsSource', 'transitions'],
      filterKeysStrategy: 'pick',
    })
  : { start: async () => undefined };

export const metadataResolverConfig = () => {
  const { resolverMode, resolverUrl, resolverSources, metadataSource, disabledTools } = useSettingsStore.getState();
  return {
    mode: disabledTools.includes('ommr') ? 'off' : resolverMode ?? (resolverUrl ? 'remote' : 'off'),
    url: resolverUrl || null,
    sources: resolverSources,
    primary: metadataSource,
  };
};
