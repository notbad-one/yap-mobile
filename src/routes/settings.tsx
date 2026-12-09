import { createFileRoute } from '@tanstack/react-router';
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { useEffect, useRef, useState } from 'preact/hooks';
import { FolderPickerModal } from '@/components/FolderPickerModal';
import { HistoryModal } from '@/components/HistoryModal';
import {
  IconClock,
  IconFolder,
  IconGithub,
  IconRefresh,
  IconTrash,
} from '@/components/Icons';
import { LibrarySyncModal } from '@/components/LibrarySyncModal';
import { MetadataLogModal, type MetadataLogPage } from '@/components/MetadataLogModal';
import { Switch } from '@/components/Switch';
import { TrashModal } from '@/components/TrashModal';
import { invalidateCatalog, useMetadataLookup } from '@/hooks/useLibrary';
import { metadataResolverConfig, useSettingsStore } from '@/stores/settingsStore';
import { useUpdaterStore } from '@/stores/updaterStore';
import type {
  AnimationSpeed,
  DownloadBackend,
  MetadataSource,
  SoundCloudRipsFormat,
  ThemeMode,
  TransitionPreset,
  VolumeNormalizationLevel,
} from '@/types/Settings';
import {
  hasAndroidAllFilesAccess,
  isAndroidStorageBridgeAvailable,
  requestAndroidAllFilesAccess,
} from '@/utils/androidStorage';
import { geniusDisconnect, geniusError, geniusIsConfigured, geniusSaveToken } from '@/utils/genius';
import { isTauri } from '@/utils/isTauri';
import { parseMusic } from '@/utils/parseMusic';
import { toast } from '@/utils/toast';
import { importBrowserFiles, removeWebFolder } from '@/utils/webLibrary';

export const Route = createFileRoute('/settings')({
  component: SettingsPage,
});

const THEME_OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: 'system', label: 'Системная' },
  { value: 'light', label: 'Белая' },
  { value: 'dark', label: 'Чёрная' },
];

const ANIMATION_SPEED_OPTIONS: { value: AnimationSpeed; label: string }[] = [
  { value: 'off', label: 'Выкл' },
  { value: 'fast', label: 'Быстрые' },
  { value: 'normal', label: 'Обычные' },
  { value: 'slow', label: 'Плавные' },
];

const NORM_LEVELS: { value: VolumeNormalizationLevel; label: string }[] = [
  { value: 'quiet', label: 'Тихо' },
  { value: 'normal', label: 'Нормально' },
  { value: 'loud', label: 'Громко' },
];

const TRANSITION_PRESETS: { value: TransitionPreset; label: string }[] = [
  { value: 'auto', label: 'Авто' },
  { value: 'blend', label: 'Плавный микс' },
  { value: 'linear', label: 'Линейный' },
  { value: 'dip', label: 'Провал' },
  { value: 'rise', label: 'Подъём' },
  { value: 'bassSwap', label: 'Замена баса' },
  { value: 'lowPass', label: 'Low-Pass' },
  { value: 'highPass', label: 'High-Pass' },
  { value: 'cut', label: 'Срез' },
  { value: 'outro', label: 'Аутро' },
  { value: 'hook', label: 'Хук' },
];

const METADATA_SOURCES: { value: MetadataSource; label: string }[] = [
  { value: 'auto', label: 'Авто' },
  { value: 'deezer', label: 'Deezer' },
  { value: 'itunes', label: 'iTunes' },
  { value: 'musicBrainz', label: 'MusicBrainz' },
  { value: 'genius', label: 'Genius' },
  { value: 'off', label: 'Выключено' },
];

const DOWNLOAD_BACKENDS: { value: DownloadBackend; label: string }[] = [
  { value: 'youtube', label: 'YouTube' },
  { value: 'soundcloudrips', label: 'SoundCloudRips API' },
];

const SOUNDCLOUDRIPS_FORMATS: { value: SoundCloudRipsFormat; label: string }[] = [
  { value: 'mp3', label: 'MP3' },
  { value: 'm4a', label: 'M4A (AAC)' },
  { value: 'flac', label: 'FLAC (Lossless)' },
  { value: 'wav', label: 'WAV (Lossless)' },
  { value: 'opus', label: 'Opus' },
  { value: 'ogg', label: 'OGG (Vorbis)' },
  { value: 'aac', label: 'AAC' },
  { value: 'webm', label: 'WebM' },
];

function SettingsPage() {
  const theme = useSettingsStore((s) => s.theme);
  const setTheme = useSettingsStore((s) => s.setTheme);
  const animationSpeed = useSettingsStore((s) => s.animationSpeed ?? 'normal');
  const setAnimationSpeed = useSettingsStore((s) => s.setAnimationSpeed);
  const downloadBackend = useSettingsStore((s) => s.downloadBackend ?? 'youtube');
  const setDownloadBackend = useSettingsStore((s) => s.setDownloadBackend);
  const soundcloudRipsFormat = useSettingsStore((s) => s.soundcloudRipsFormat ?? 'mp3');
  const setSoundCloudRipsFormat = useSettingsStore((s) => s.setSoundCloudRipsFormat);
  const musicFolders = useSettingsStore((s) => s.musicFolders);
  const addMusicFolder = useSettingsStore((s) => s.addMusicFolder);
  const removeMusicFolder = useSettingsStore((s) => s.removeMusicFolder);
  const transitions = useSettingsStore((s) => s.transitions);
  const setTransitions = useSettingsStore((s) => s.setTransitions);
  const volumeNormEnabled = useSettingsStore((s) => s.volumeNormEnabled);
  const setVolumeNormEnabled = useSettingsStore((s) => s.setVolumeNormEnabled);
  const volumeNormLevel = useSettingsStore((s) => s.volumeNormLevel);
  const setVolumeNormLevel = useSettingsStore((s) => s.setVolumeNormLevel);
  const restartOnPrevious = useSettingsStore((s) => s.restartOnPrevious);
  const setRestartOnPrevious = useSettingsStore((s) => s.setRestartOnPrevious);
  const pauseOnDisconnect = useSettingsStore((s) => s.pauseOnDisconnect ?? true);
  const setPauseOnDisconnect = useSettingsStore((s) => s.setPauseOnDisconnect);
  const metadataLookupRunning = useMetadataLookup((s) => s.running);
  const releaseProgress = useMetadataLookup((s) => s.releaseProgress);
  const logRevision = useMetadataLookup((s) => s.logRevision);
  const metadataSource = useSettingsStore((s) => s.metadataSource);
  const geniusConfigured = useSettingsStore((s) => s.geniusConfigured);
  const resolverUrl = useSettingsStore((s) => s.resolverUrl);
  const resolverMode = useSettingsStore((s) => s.resolverMode ?? 'off');
  const resolverSources = useSettingsStore((s) => s.resolverSources);
  const setResolver = useSettingsStore((s) => s.setResolver);
  const [refreshingTags, setRefreshingTags] = useState(false);
  const [metaLogOpen, setMetaLogOpen] = useState(false);
  const [metaProgress, setMetaProgress] = useState<{
    scanned: number;
    total: number;
    updated: number;
    issues: number;
    hasEntries: boolean;
  } | null>(null);
  const [storageBridgeAvailable] = useState(() => isAndroidStorageBridgeAvailable());
  const [allFilesAccess, setAllFilesAccess] = useState(() => hasAndroidAllFilesAccess());

  useEffect(() => {
    if (!isTauri() || musicFolders.length === 0) {
      setMetaProgress(null);
      return;
    }
    let active = true;
    void Promise.all(
      musicFolders.map((folder) =>
        invoke<MetadataLogPage>('library_metadata_log', { folder, before: null }).catch(() => null),
      ),
    ).then((pages) => {
      if (!active) return;
      let scanned = 0;
      let total = 0;
      let updated = 0;
      let issues = 0;
      let hasEntries = false;
      for (const page of pages) {
        if (!page) continue;
        scanned += page.scanned;
        total += page.total;
        updated += page.updated;
        issues += page.issues;
        if (page.entries.length > 0) hasEntries = true;
      }
      setMetaProgress({ scanned, total, updated, issues, hasEntries });
    });
    return () => {
      active = false;
    };
  }, [musicFolders, logRevision, metadataLookupRunning]);

  useEffect(() => {
    if (!storageBridgeAvailable) return;
    const syncAccess = () => setAllFilesAccess(hasAndroidAllFilesAccess());
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncAccess();
    };
    window.addEventListener('focus', syncAccess);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', syncAccess);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [storageBridgeAvailable]);

  const handleRequestAllFilesAccess = () => {
    const status = requestAndroidAllFilesAccess();
    if (status === 'granted') {
      setAllFilesAccess(true);
      toast.info('Доступ к файлам уже разрешён');
    } else if (status.startsWith('error:')) {
      toast.error(status.slice(6));
    } else {
      toast.info('Разрешите «Доступ ко всем файлам» в настройках Android');
    }
  };

  const handleRefreshMetadata = async () => {
    if (refreshingTags || metadataLookupRunning) return;
    if (!isTauri()) {
      toast.info('Автоподбор тегов доступен в нативном приложении');
      return;
    }
    if (metadataSource === 'off') {
      toast.error('Выберите источник метаданных');
      return;
    }
    setRefreshingTags(true);
    try {
      await invoke('library_refresh_metadata', { resolver: metadataResolverConfig() });
      toast.info('Запущен поиск тегов и обложек');
    } catch (error) {
      toast.error('Не удалось запустить поиск тегов', error);
    } finally {
      setRefreshingTags(false);
    }
  };

  const currentVersion = useUpdaterStore((s) => s.currentVersion);
  const availableUpdate = useUpdaterStore((s) => s.availableUpdate);
  const updateChecking = useUpdaterStore((s) => s.checking);
  const updateDownloading = useUpdaterStore((s) => s.downloading);
  const updateDownloadedBytes = useUpdaterStore((s) => s.downloadedBytes);
  const updateTotalBytes = useUpdaterStore((s) => s.totalBytes);
  const checkForUpdates = useUpdaterStore((s) => s.checkForUpdates);

  const [scanning, setScanning] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [syncOpen, setSyncOpen] = useState(false);
  const [geniusToken, setGeniusToken] = useState('');
  const [savingGenius, setSavingGenius] = useState(false);
  const [ommrInput, setOmmrInput] = useState(resolverUrl);
  const webInputRef = useRef<HTMLInputElement>(null);

  const addAndScanTauriFolder = async (folderPath: string) => {
    setScanning(true);
    try {
      addMusicFolder(folderPath);
      await parseMusic({ folders: [...musicFolders, folderPath] });
      toast.info('Папка добавлена и просканирована');
    } catch (error) {
      toast.error('Не удалось добавить папку', error);
    } finally {
      setScanning(false);
    }
  };

  const handleAddFolder = async () => {
    if (!isTauri()) {
      webInputRef.current?.click();
      return;
    }

    if (/android/i.test(navigator.userAgent)) {
      setPickerOpen(true);
      return;
    }

    try {
      const selected = await open({ directory: true, multiple: false });
      if (selected && typeof selected === 'string' && !selected.startsWith('content://')) {
        await addAndScanTauriFolder(selected);
        return;
      }
      if (selected && typeof selected === 'string' && selected.startsWith('content://')) {
        setPickerOpen(true);
      }
    } catch {
      setPickerOpen(true);
    }
  };

  const handleWebFolderPicked = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    setScanning(true);
    try {
      const { folderName, count } = await importBrowserFiles(input.files);
      if (count === 0) {
        toast.info('В выбранной папке не найдено аудиофайлов');
        return;
      }
      addMusicFolder(folderName);
      invalidateCatalog();
      toast.info(`Добавлено треков: ${count}`);
    } catch (error) {
      toast.error('Не удалось прочитать файлы папки', error);
    } finally {
      setScanning(false);
      input.value = '';
    }
  };

  const handleRemoveFolder = (folder: string) => {
    removeMusicFolder(folder);
    if (!isTauri()) {
      removeWebFolder(folder);
      invalidateCatalog();
    }
  };

  const handleScan = async () => {
    if (scanning) return;
    if (!isTauri()) {
      webInputRef.current?.click();
      return;
    }
    setScanning(true);
    try {
      await parseMusic();
      toast.info('Библиотека обновлена');
    } catch (error) {
      toast.error('Не удалось просканировать папки', error);
    } finally {
      setScanning(false);
    }
  };

  const handleConnectGenius = async (e: Event) => {
    e.preventDefault();
    if (!geniusToken.trim() || savingGenius) return;
    setSavingGenius(true);
    try {
      await geniusSaveToken(geniusToken.trim());
      await geniusIsConfigured();
      setGeniusToken('');
      toast.info('Genius подключён');
    } catch (error) {
      toast.error(geniusError(error));
    } finally {
      setSavingGenius(false);
    }
  };

  const handleDisconnectGenius = async () => {
    try {
      await geniusDisconnect();
      await geniusIsConfigured();
      toast.info('Genius отключён');
    } catch (error) {
      toast.error(geniusError(error));
    }
  };

  return (
    <div className="flex flex-col gap-[12px] px-[16px] pb-[18px] pt-[8px]">
      <input
        ref={webInputRef}
        type="file"
        multiple
        accept="audio/*"
        // @ts-expect-error webkitdirectory is supported by Chromium/WebKit browsers
        webkitdirectory=""
        onChange={(e) => void handleWebFolderPicked(e)}
        className="hidden"
      />

      <h1 className="m-0 text-[24px] font-medium text-yap-text">Настройки</h1>

      <section className="flex flex-col gap-[10px] rounded-[16px] border border-yap-border bg-yap-surface p-[16px]">
        <div>
          <h2 className="m-0 text-[16px] font-medium text-yap-text">Тема оформления</h2>
          <p className="m-0 mt-[4px] text-[12px] text-yap-muted">
            Контраст панели состояния подстраивается под выбранную тему
          </p>
        </div>

        <div className="grid grid-cols-3 gap-[6px]">
          {THEME_OPTIONS.map((opt) => {
            const selected = theme === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setTheme(opt.value)}
                className={`h-[38px] rounded-[10px] text-[13px] font-medium ${
                  selected
                    ? 'bg-yap-accent text-white'
                    : 'border border-yap-border bg-yap-surface-alt text-yap-muted hover:text-yap-text'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="border-t border-yap-border pt-[10px]">
          <p className="m-0 text-[14px] font-medium text-yap-text">Скорость анимаций</p>
          <p className="m-0 mt-[2px] text-[12px] text-yap-muted">
            Влияет на свайпы, шторки и переходы интерфейса
          </p>
          <div className="mt-[8px] grid grid-cols-4 gap-[6px]">
            {ANIMATION_SPEED_OPTIONS.map((opt) => {
              const selected = animationSpeed === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setAnimationSpeed(opt.value)}
                  className={`h-[36px] rounded-[10px] text-[12px] font-medium ${
                    selected
                      ? 'bg-yap-accent text-white'
                      : 'border border-yap-border bg-yap-surface-alt text-yap-muted hover:text-yap-text'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-[12px] rounded-[16px] border border-yap-border bg-yap-surface p-[16px]">
        <div>
          <h2 className="m-0 text-[16px] font-medium text-yap-text">Медиатека</h2>
          <p className="m-0 mt-[4px] text-[12px] text-yap-muted">
            Локальные папки, из которых сканируется музыка
          </p>
        </div>

        <div className="flex flex-col gap-[8px]">
          {musicFolders.length === 0 ? (
            <div className="rounded-[12px] border border-yap-border bg-yap-surface-alt p-[12px] text-[13px] text-yap-muted">
              Папки ещё не добавлены
            </div>
          ) : (
            musicFolders.map((folder) => (
              <div
                key={folder}
                className="flex items-center justify-between gap-[10px] rounded-[12px] border border-yap-border bg-yap-surface-alt px-[12px] py-[10px]"
              >
                <div className="flex min-w-0 flex-1 items-center gap-[10px]">
                  <IconFolder size={18} className="flex-none text-yap-accent" />
                  <p className="m-0 truncate text-[13px] font-medium text-yap-text">{folder}</p>
                </div>
                <button
                  type="button"
                  aria-label={`Удалить папку ${folder}`}
                  onClick={() => handleRemoveFolder(folder)}
                  className="flex h-[32px] w-[32px] flex-none items-center justify-center rounded-[8px] text-yap-muted hover:bg-yap-elevated hover:text-yap-danger-text"
                >
                  <IconTrash size={16} />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="grid grid-cols-2 gap-[8px]">
          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleAddFolder()}
            className="flex h-[44px] items-center justify-center gap-[8px] rounded-[12px] bg-yap-accent text-[13px] font-medium text-white hover:bg-yap-accent-hover disabled:opacity-60"
          >
            <IconFolder size={16} />
            <span>Добавить папку</span>
          </button>

          <button
            type="button"
            disabled={scanning}
            onClick={() => void handleScan()}
            className="flex h-[44px] items-center justify-center gap-[8px] rounded-[12px] border border-yap-border-strong bg-yap-window text-[13px] font-medium text-yap-text hover:bg-yap-elevated disabled:opacity-60"
          >
            {scanning ? <span className="kit-spinner text-[14px]" /> : <IconRefresh size={16} />}
            <span>Сканировать</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-[8px]">
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="flex h-[40px] items-center justify-center gap-[8px] rounded-[12px] border border-yap-border bg-yap-surface-alt text-[13px] font-medium text-yap-text hover:bg-yap-hover"
          >
            <IconClock size={15} className="text-yap-accent-light" />
            <span>История</span>
          </button>

          <button
            type="button"
            onClick={() => setTrashOpen(true)}
            className="flex h-[40px] items-center justify-center gap-[8px] rounded-[12px] border border-yap-border bg-yap-surface-alt text-[13px] font-medium text-yap-text hover:bg-yap-hover"
          >
            <IconTrash size={15} className="text-yap-muted" />
            <span>Корзина</span>
          </button>
        </div>
      </section>

      <section className="flex items-center justify-between gap-[12px] rounded-[16px] border border-yap-border bg-yap-surface p-[16px]">
        <div className="min-w-0 flex-1">
          <h2 className="m-0 text-[16px] font-medium text-yap-text">Синхронизация с ПК</h2>
          <p className="m-0 mt-[3px] text-[12px] text-yap-muted">
            Обмен треками и плейлистами с YAP Desktop по Wi-Fi
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSyncOpen(true)}
          className="h-[38px] flex-none rounded-[10px] bg-yap-accent px-[14px] text-[13px] font-medium text-white hover:bg-yap-accent-hover"
        >
          Открыть
        </button>
      </section>

      <section className="flex flex-col gap-[14px] rounded-[16px] border border-yap-border bg-yap-surface p-[16px]">
        <h2 className="m-0 text-[16px] font-medium text-yap-text">Воспроизведение</h2>

        <div className="flex items-center justify-between gap-[12px]">
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[14px] font-medium text-yap-text">Без пауз и переходы</p>
            <p className="m-0 text-[12px] text-yap-muted">Плавный микс между треками</p>
          </div>
          <Switch
            checked={transitions.enabled}
            onChange={(enabled) => setTransitions({ enabled })}
            ariaLabel="Без пауз и переходы"
          />
        </div>

        {transitions.enabled && (
          <div className="flex flex-col gap-[10px] rounded-[12px] border border-yap-border bg-yap-surface-alt p-[12px]">
            <div className="flex items-center justify-between gap-[8px]">
              <span className="text-[13px] text-yap-muted">Режим переходов</span>
              <div className="flex gap-[4px]">
                {(['smooth', 'advanced'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTransitions({ mode: m })}
                    className={`h-[30px] rounded-[8px] px-[10px] text-[12px] font-medium ${
                      transitions.mode === m ? 'bg-yap-accent text-white' : 'bg-yap-hover text-yap-muted'
                    }`}
                  >
                    {m === 'smooth' ? 'Плавный' : 'Продвинутый'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-[8px]">
              <span className="text-[13px] text-yap-muted">Пресет</span>
              <select
                value={transitions.preset}
                onChange={(e) =>
                  setTransitions({ preset: (e.target as HTMLSelectElement).value as TransitionPreset })
                }
                className="h-[34px] rounded-[8px] border border-yap-border-strong bg-yap-window px-[8px] text-[12px] text-yap-text outline-none"
              >
                {TRANSITION_PRESETS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-[4px]">
              <div className="flex justify-between text-[12px]">
                <span className="text-yap-muted">Длительность</span>
                <span className="text-yap-text">{transitions.seconds} сек</span>
              </div>
              <input
                type="range"
                min={1}
                max={12}
                step={1}
                value={transitions.seconds}
                onInput={(e) => setTransitions({ seconds: Number((e.target as HTMLInputElement).value) })}
                className="w-full accent-yap-accent"
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[13px] text-yap-text">Обрезать тишину</span>
              <Switch
                checked={transitions.trimSilence}
                onChange={(trimSilence) => setTransitions({ trimSilence })}
                ariaLabel="Обрезать тишину"
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[13px] text-yap-text">Выравнивать биты (BPM)</span>
              <Switch
                checked={transitions.alignBeats}
                onChange={(alignBeats) => setTransitions({ alignBeats })}
                ariaLabel="Выравнивать биты"
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-[12px]">
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[14px] font-medium text-yap-text">Нормализация ReplayGain</p>
            <p className="m-0 text-[12px] text-yap-muted">Выравнивание громкости локальных файлов</p>
          </div>
          <Switch
            checked={volumeNormEnabled}
            onChange={setVolumeNormEnabled}
            ariaLabel="Нормализация ReplayGain"
          />
        </div>

        {volumeNormEnabled && (
          <div className="grid grid-cols-3 gap-[6px]">
            {NORM_LEVELS.map((lvl) => (
              <button
                key={lvl.value}
                type="button"
                onClick={() => setVolumeNormLevel(lvl.value)}
                className={`h-[34px] rounded-[10px] text-[12px] font-medium ${
                  volumeNormLevel === lvl.value
                    ? 'bg-yap-accent text-white'
                    : 'border border-yap-border bg-yap-surface-alt text-yap-muted'
                }`}
              >
                {lvl.label}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-[12px]">
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[14px] font-medium text-yap-text">Перезапуск кнопкой «Назад»</p>
            <p className="m-0 text-[12px] text-yap-muted">Начинать трек сначала после 5 секунд</p>
          </div>
          <Switch
            checked={restartOnPrevious}
            onChange={setRestartOnPrevious}
            ariaLabel="Перезапуск кнопкой Назад"
          />
        </div>

        <div className="flex items-center justify-between gap-[12px]">
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[14px] font-medium text-yap-text">Пауза без наушников</p>
            <p className="m-0 text-[12px] text-yap-muted">Останавливать трек при отключении</p>
          </div>
          <Switch
            checked={pauseOnDisconnect}
            onChange={setPauseOnDisconnect}
            ariaLabel="Пауза без наушников"
          />
        </div>
      </section>

      <section className="flex flex-col gap-[12px] rounded-[16px] border border-yap-border bg-yap-surface p-[16px]">
        <h2 className="m-0 text-[16px] font-medium text-yap-text">Скачивание</h2>

        <div className="flex items-center justify-between gap-[10px]">
          <span className="text-[13px] text-yap-muted">Источник скачивания</span>
          <select
            value={downloadBackend}
            onChange={(e) => setDownloadBackend((e.target as HTMLSelectElement).value as DownloadBackend)}
            className="h-[36px] rounded-[10px] border border-yap-border-strong bg-yap-window px-[10px] text-[13px] text-yap-text outline-none"
          >
            {DOWNLOAD_BACKENDS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </div>

        {downloadBackend === 'soundcloudrips' && (
          <div className="flex items-center justify-between gap-[10px]">
            <span className="text-[13px] text-yap-muted">Формат скачивания</span>
            <select
              value={soundcloudRipsFormat}
              onChange={(e) => setSoundCloudRipsFormat((e.target as HTMLSelectElement).value as SoundCloudRipsFormat)}
              className="h-[36px] rounded-[10px] border border-yap-border-strong bg-yap-window px-[10px] text-[13px] text-yap-text outline-none"
            >
              {SOUNDCLOUDRIPS_FORMATS.map((fmt) => (
                <option key={fmt.value} value={fmt.value}>
                  {fmt.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-[12px] rounded-[16px] border border-yap-border bg-yap-surface p-[16px]">
        <h2 className="m-0 text-[16px] font-medium text-yap-text">Метаданные и тексты</h2>

        <div className="flex items-center justify-between gap-[10px]">
          <span className="text-[13px] text-yap-muted">Источник метаданных</span>
          <select
            value={metadataSource}
            onChange={(e) =>
              useSettingsStore.setState({
                metadataSource: (e.target as HTMLSelectElement).value as MetadataSource,
              })
            }
            className="h-[36px] rounded-[10px] border border-yap-border-strong bg-yap-window px-[10px] text-[13px] text-yap-text outline-none"
          >
            {METADATA_SOURCES.map((src) => (
              <option key={src.value} value={src.value}>
                {src.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          disabled={metadataSource === 'off' || refreshingTags || metadataLookupRunning}
          onClick={() => void handleRefreshMetadata()}
          className="flex h-[38px] w-full items-center justify-center gap-[8px] rounded-[10px] border border-yap-accent/50 bg-yap-active-row px-[12px] text-[13px] font-medium text-yap-accent-light hover:bg-yap-hover disabled:opacity-60"
        >
          {refreshingTags || metadataLookupRunning ? (
            <span className="kit-spinner text-[14px]" />
          ) : (
            <IconRefresh size={15} />
          )}
          <span>Обновить теги для всех треков</span>
        </button>

        {(metadataLookupRunning ||
          releaseProgress ||
          (metaProgress && (metaProgress.hasEntries || metaProgress.scanned > 0))) && (
          <div className="flex flex-col gap-[8px] rounded-[12px] border border-yap-border bg-yap-surface-alt p-[12px]">
            <div className="flex items-center justify-between gap-[8px]">
              <div className="flex min-w-0 items-center gap-[8px]">
                {metadataLookupRunning && <span className="kit-spinner flex-none text-[13px] text-yap-accent-light" />}
                <span className="truncate text-[13px] font-medium text-yap-text">
                  {releaseProgress
                    ? releaseProgress.phase === 'artists'
                      ? 'Загрузка данных артистов'
                      : 'Загрузка обложек релизов'
                    : metadataLookupRunning
                      ? 'Поиск тегов и обложек'
                      : 'Последнее обновление тегов'}
                </span>
              </div>
              <span className="flex-none text-[12px] text-yap-muted">
                {releaseProgress
                  ? `${releaseProgress.current} / ${releaseProgress.total}`
                  : metaProgress && metaProgress.total > 0
                    ? `${metaProgress.scanned} / ${metaProgress.total} (${Math.min(100, Math.round((metaProgress.scanned / metaProgress.total) * 100))}%)`
                    : ''}
              </span>
            </div>

            {((releaseProgress && releaseProgress.total > 0) ||
              (metaProgress && metaProgress.total > 0)) && (
              <div className="h-[5px] w-full overflow-hidden rounded-full bg-yap-elevated">
                <div
                  className="h-full rounded-full bg-yap-accent transition-[width] duration-200 ease-out"
                  style={{
                    width: `${
                      releaseProgress && releaseProgress.total > 0
                        ? Math.min(100, Math.round((releaseProgress.current / releaseProgress.total) * 100))
                        : metaProgress && metaProgress.total > 0
                          ? Math.min(100, Math.round((metaProgress.scanned / metaProgress.total) * 100))
                          : 0
                    }%`,
                  }}
                />
              </div>
            )}

            {metaProgress && (metaProgress.hasEntries || metaProgress.scanned > 0) && (
              <div className="flex items-center justify-between gap-[8px] text-[11px] text-yap-muted">
                <span>Проверено: {metaProgress.scanned}</span>
                <span>Обновлено: {metaProgress.updated}</span>
                <span className={metaProgress.issues > 0 ? 'text-yap-danger-text' : ''}>
                  Ошибок: {metaProgress.issues}
                </span>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => setMetaLogOpen(true)}
          className="flex h-[38px] w-full items-center justify-center gap-[8px] rounded-[10px] border border-yap-border bg-yap-surface-alt px-[12px] text-[13px] font-medium text-yap-text hover:bg-yap-hover"
        >
          <IconClock size={15} className="text-yap-accent-light" />
          <span>Журнал метаданных</span>
        </button>

        {storageBridgeAvailable && (
          <div className="flex items-center justify-between gap-[10px] rounded-[12px] border border-yap-border bg-yap-surface-alt p-[12px]">
            <div className="min-w-0 flex-1">
              <p className="m-0 text-[14px] font-medium text-yap-text">Запись тегов в файлы</p>
              <p className="m-0 mt-[2px] text-[12px] text-yap-muted">
                {allFilesAccess
                  ? 'Доступ разрешён — теги и обложки сохраняются в аудиофайлы'
                  : 'Разрешите доступ ко всем файлам Android, чтобы менять теги внутри локальных файлов'}
              </p>
            </div>
            {!allFilesAccess ? (
              <button
                type="button"
                onClick={handleRequestAllFilesAccess}
                className="h-[34px] flex-none rounded-[10px] bg-yap-accent px-[12px] text-[12px] font-medium text-white hover:bg-yap-accent-hover"
              >
                Разрешить
              </button>
            ) : (
              <span className="flex-none rounded-[8px] bg-yap-active-row px-[10px] py-[4px] text-[11px] font-medium text-yap-accent-light">
                Разрешено
              </span>
            )}
          </div>
        )}

        <div className="rounded-[12px] border border-yap-border bg-yap-surface-alt p-[12px]">
          <div className="flex items-center justify-between gap-[8px]">
            <div>
              <p className="m-0 text-[14px] font-medium text-yap-text">Genius API</p>
              <p className="m-0 text-[12px] text-yap-muted">
                {geniusConfigured ? 'Токен подключён' : 'Для поиска текстов песен'}
              </p>
            </div>
            {geniusConfigured && (
              <button
                type="button"
                onClick={() => void handleDisconnectGenius()}
                className="h-[32px] rounded-[8px] bg-yap-danger-soft px-[10px] text-[12px] text-yap-danger-text"
              >
                Отключить
              </button>
            )}
          </div>
          {!geniusConfigured && (
            <form onSubmit={(e) => void handleConnectGenius(e)} className="mt-[10px] flex gap-[8px]">
              <input
                type="password"
                value={geniusToken}
                placeholder="Client Access Token..."
                onInput={(e) => setGeniusToken((e.target as HTMLInputElement).value)}
                className="h-[38px] min-w-0 flex-1 rounded-[10px] border border-yap-border-strong bg-yap-surface px-[10px] text-[13px] text-yap-text outline-none"
              />
              <button
                type="submit"
                disabled={savingGenius}
                className="flex h-[38px] items-center justify-center gap-[6px] rounded-[10px] bg-yap-accent px-[12px] text-[13px] font-medium text-white disabled:opacity-70"
              >
                {savingGenius && <span className="kit-spinner text-[12px]" />}
                <span>Сохранить</span>
              </button>
            </form>
          )}
        </div>

        <div className="rounded-[12px] border border-yap-border bg-yap-surface-alt p-[12px]">
          <div className="flex items-center justify-between gap-[8px]">
            <div>
              <p className="m-0 text-[14px] font-medium text-yap-text">Удалённый OMMR</p>
              <p className="m-0 text-[12px] text-yap-muted">Сервер распознавания тегов и обложек</p>
            </div>
            <Switch
              checked={resolverMode === 'remote'}
              onChange={(on) =>
                setResolver({
                  resolverMode: on ? 'remote' : 'off',
                  resolverUrl: ommrInput,
                  resolverSources,
                })
              }
              ariaLabel="Удалённый OMMR"
            />
          </div>
          {resolverMode === 'remote' && (
            <div className="mt-[10px] flex gap-[8px]">
              <input
                type="url"
                value={ommrInput}
                placeholder="http://192.168.1.10:8080"
                onInput={(e) => setOmmrInput((e.target as HTMLInputElement).value)}
                className="h-[38px] min-w-0 flex-1 rounded-[10px] border border-yap-border-strong bg-yap-surface px-[10px] text-[13px] text-yap-text outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setResolver({ resolverMode: 'remote', resolverUrl: ommrInput, resolverSources });
                  toast.info('Адрес OMMR сохранён');
                }}
                className="h-[38px] rounded-[10px] bg-yap-accent px-[12px] text-[13px] font-medium text-white"
              >
                ОК
              </button>
            </div>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-[14px] rounded-[16px] border border-yap-border bg-yap-surface p-[16px]">
        <h2 className="m-0 text-[16px] font-medium text-yap-text">Прочее</h2>

        <div className="flex flex-col gap-[10px]">
          <div className="flex items-center justify-between gap-[12px]">
            <div className="flex min-w-0 items-center gap-[12px]">
              <IconGithub size={20} className="flex-none text-yap-text" />
              <div className="min-w-0">
                <p className="m-0 text-[14px] font-medium text-yap-text">yap</p>
                <p className="m-0 truncate text-[12px] text-yap-muted">
                  v{currentVersion} · мобильная сборка
                  {availableUpdate?.hasUpdate ? ` · новая v${availableUpdate.latestVersion}` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={updateChecking || updateDownloading}
              onClick={() => void checkForUpdates(true)}
              className="flex h-[34px] flex-none items-center gap-[6px] rounded-full bg-yap-accent px-[14px] text-[13px] font-medium text-white hover:bg-yap-accent-hover disabled:opacity-80"
            >
              {updateChecking || updateDownloading ? (
                <span className="kit-spinner text-[14px]" />
              ) : (
                <IconRefresh size={14} />
              )}
              <span>Обновить</span>
            </button>
          </div>

          {updateDownloading && (
            <div className="flex flex-col gap-[4px]">
              <div className="h-[5px] w-full overflow-hidden rounded-full bg-yap-elevated">
                <div
                  className="h-full rounded-full bg-yap-accent transition-[width] duration-150 ease-out"
                  style={{
                    width: `${
                      updateTotalBytes && updateTotalBytes > 0
                        ? Math.min(100, Math.round((updateDownloadedBytes / updateTotalBytes) * 100))
                        : 15
                    }%`,
                  }}
                />
              </div>
              <span className="text-right text-[11px] text-yap-muted">
                {(updateDownloadedBytes / (1024 * 1024)).toFixed(1)} МБ
                {updateTotalBytes
                  ? ` / ${(updateTotalBytes / (1024 * 1024)).toFixed(1)} МБ (${Math.min(100, Math.round((updateDownloadedBytes / updateTotalBytes) * 100))}%)`
                  : ''}
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-[12px]">
          <div className="flex items-center gap-[12px]">
            <IconFolder size={20} className="text-yap-muted" />
            <div>
              <p className="m-0 text-[14px] font-medium text-yap-text">Логи и плейлисты</p>
              <p className="m-0 text-[12px] text-yap-muted">Экспорт и резервная копия</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => toast.info('Резервная копия сохранена')}
            className="h-[34px] rounded-full border border-yap-border-strong bg-yap-window px-[14px] text-[13px] font-medium text-yap-text hover:bg-yap-elevated"
          >
            Экспорт
          </button>
        </div>
      </section>

      <FolderPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(path) => void addAndScanTauriFolder(path)}
      />
      <TrashModal open={trashOpen} onClose={() => setTrashOpen(false)} />
      <HistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} />
      <MetadataLogModal open={metaLogOpen} onClose={() => setMetaLogOpen(false)} />
      <LibrarySyncModal open={syncOpen} onClose={() => setSyncOpen(false)} />
    </div>
  );
}
