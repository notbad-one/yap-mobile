import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { openUrl } from '@tauri-apps/plugin-opener';
import { create } from 'zustand';
import { isTauri } from '@/utils/isTauri';
import { toast } from '@/utils/toast';

export type UpdateInfo = {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  downloadUrl: string | null;
  assetName: string | null;
  assetSize: number | null;
  releaseUrl: string;
  notes: string;
};

type AndroidSystemInstaller = {
  installApk?: (apkPath: string) => string;
};

type UpdaterState = {
  currentVersion: string;
  checking: boolean;
  downloading: boolean;
  downloadedBytes: number;
  totalBytes: number | null;
  availableUpdate: UpdateInfo | null;
  promptOpen: boolean;
  dismissedVersion: string | null;
  initVersion: () => void;
  checkForUpdates: (manual?: boolean) => Promise<void>;
  installUpdate: () => Promise<void>;
  dismissPrompt: () => void;
};

let versionLoaded = false;

export const useUpdaterStore = create<UpdaterState>((set, get) => ({
  currentVersion: '0.0.10',
  checking: false,
  downloading: false,
  downloadedBytes: 0,
  totalBytes: null,
  availableUpdate: null,
  promptOpen: false,
  dismissedVersion: null,

  initVersion: () => {
    if (versionLoaded || !isTauri()) return;
    versionLoaded = true;
    void getVersion()
      .then((version) => set({ currentVersion: version }))
      .catch(() => undefined);
  },

  dismissPrompt: () => {
    const ver = get().availableUpdate?.latestVersion ?? null;
    set({ promptOpen: false, dismissedVersion: ver });
  },

  checkForUpdates: async (manual = false) => {
    const state = get();
    if (state.checking || state.downloading) return;
    state.initVersion();

    if (!isTauri()) {
      if (manual) {
        toast.info('Автообновление APK доступно в Android-приложении');
      }
      return;
    }

    set({ checking: true });
    try {
      const info = await invoke<UpdateInfo>('check_app_update');
      set({
        currentVersion: info.currentVersion,
        availableUpdate: info,
      });

      if (!info.hasUpdate) {
        if (manual) {
          toast.info(`Установлена актуальная версия (v${info.currentVersion})`);
        }
        return;
      }

      if (manual) {
        set({ checking: false });
        await get().installUpdate();
        return;
      }

      if (get().dismissedVersion !== info.latestVersion) {
        set({ promptOpen: true });
      }
    } catch (error) {
      if (manual) {
        toast.error('Не удалось проверить обновления', error);
      }
    } finally {
      set({ checking: false });
    }
  },

  installUpdate: async () => {
    const { availableUpdate, downloading } = get();
    if (downloading) return;

    if (!availableUpdate || !availableUpdate.hasUpdate) {
      await get().checkForUpdates(true);
      return;
    }

    if (!availableUpdate.downloadUrl) {
      try {
        await openUrl(availableUpdate.releaseUrl);
      } catch {
        window.open(availableUpdate.releaseUrl, '_blank', 'noopener,noreferrer');
      }
      return;
    }

    set({
      downloading: true,
      downloadedBytes: 0,
      totalBytes: availableUpdate.assetSize ?? null,
    });

    let unlisten: UnlistenFn | undefined;
    try {
      unlisten = await listen<{ downloaded: number; total: number | null }>(
        'app:update-progress',
        ({ payload }) => {
          set({
            downloadedBytes: payload.downloaded,
            totalBytes: payload.total ?? get().totalBytes,
          });
        },
      );

      const apkPath = await invoke<string>('download_app_update', {
        url: availableUpdate.downloadUrl,
      });

      const installer = (window as unknown as { YapAndroidSystem?: AndroidSystemInstaller })
        .YapAndroidSystem;

      if (installer?.installApk) {
        const result = installer.installApk(apkPath);
        if (result === 'permission_required') {
          toast.info(
            'Разрешите установку из этого источника — после возврата установка продолжится',
          );
          return;
        }
        if (result.startsWith('error:')) {
          toast.error('Не удалось запустить установщик', result.slice(6));
          return;
        }
        set({ promptOpen: false });
        toast.info('Запущен установщик обновления');
      } else {
        await openUrl(availableUpdate.releaseUrl);
      }
    } catch (error) {
      toast.error('Не удалось загрузить обновление', error);
    } finally {
      unlisten?.();
      set({ downloading: false });
    }
  },
}));
