import { listen } from '@tauri-apps/api/event';
import { loadCatalog } from '@/utils/parseMusic';
import { startLibrarySync } from '@/stores/librarySyncStore';
import { startPlayer } from '@/stores/playerStore';
import { changePlaylists } from '@/stores/playlistStore';
import { settingsStoreHandler, useSettingsStore } from '@/stores/settingsStore';
import { useUpdaterStore } from '@/stores/updaterStore';
import { geniusIsConfigured } from '@/utils/genius';
import { isTauri } from '@/utils/isTauri';
import { registerMusicRoots } from '@/utils/musicFolders';

let started = false;

const foldersChanged = (current: string[], previous: string[]) =>
  current.length !== previous.length || current.some((folder, index) => folder !== previous[index]);

export const startStores = async () => {
  if (started) {
    return;
  }

  started = true;

  if (!isTauri()) {
    return;
  }

  try {
    await settingsStoreHandler.start();
  } catch (error) {
    console.warn('Could not start settings store', error);
  } finally {
    const state = useSettingsStore.getState();
    if (state.musicFolders.length > 0 && !state.onboardingCompleted) {
      state.setOnboardingCompleted(true);
    }
    state.setHydrated(true);
  }

  const { musicFolders, setMusicFolders } = useSettingsStore.getState();
  setMusicFolders(musicFolders);

  useSettingsStore.subscribe((state, prev) => {
    if (foldersChanged(state.musicFolders, prev.musicFolders)) {
      void registerMusicRoots(state.musicFolders).catch((error) =>
        console.warn('Could not register music folders', error),
      );
    }
  });

  await registerMusicRoots(useSettingsStore.getState().musicFolders).catch(() => undefined);
  await Promise.all([
    loadCatalog().catch(() => undefined),
    changePlaylists({ type: 'list' }).catch(() => undefined),
    geniusIsConfigured().catch(() => undefined),
  ]);
  await startPlayer().catch(() => undefined);
  startLibrarySync();
  void listen<string>('download-folder-added', ({ payload }) => {
    if (payload) {
      useSettingsStore.getState().addMusicFolder(payload);
    }
  }).catch(() => undefined);
  useUpdaterStore.getState().initVersion();
  window.setTimeout(() => {
    void useUpdaterStore.getState().checkForUpdates(false);
  }, 2500);
};

export { usePlayerStore } from '@/stores/playerStore';
export { useSettingsStore } from '@/stores/settingsStore';
