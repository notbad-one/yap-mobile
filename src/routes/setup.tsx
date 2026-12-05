import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { open } from '@tauri-apps/plugin-dialog';
import { useRef, useState } from 'preact/hooks';
import { FolderPickerModal } from '@/components/FolderPickerModal';
import {
  IconFolder,
  IconLyrics,
  IconPlaylist,
  IconQueue,
  IconX,
} from '@/components/Icons';
import { invalidateCatalog } from '@/hooks/useLibrary';
import { useSettingsStore } from '@/stores/settingsStore';
import { isTauri } from '@/utils/isTauri';
import { cancelMusicScan, createScanId, parseMusic, type TrackScanProgress } from '@/utils/parseMusic';
import { toast } from '@/utils/toast';
import { importBrowserFiles } from '@/utils/webLibrary';

export const Route = createFileRoute('/setup')({
  component: SetupPage,
});

const FEATURES = [
  {
    title: 'Локально',
    description: 'Вся библиотека хранится прямо на устройстве',
    Icon: IconFolder,
  },
  {
    title: 'Плейлисты',
    description: 'Удобные подборки и гибкая сортировка',
    Icon: IconPlaylist,
  },
  {
    title: 'Текст треков',
    description: 'Поддержка синхронных .lrc и тегов',
    Icon: IconLyrics,
  },
  {
    title: 'Очередь',
    description: 'Полный контроль над порядком треков',
    Icon: IconQueue,
  },
] as const;

function SetupPage() {
  const navigate = useNavigate();
  const addMusicFolder = useSettingsStore((s) => s.addMusicFolder);
  const setOnboardingCompleted = useSettingsStore((s) => s.setOnboardingCompleted);
  const [scanningFolder, setScanningFolder] = useState<string | null>(null);
  const [progress, setProgress] = useState<TrackScanProgress>({ current: 0, total: null });
  const [pickerOpen, setPickerOpen] = useState(false);
  const scanIdRef = useRef<string | null>(null);
  const webInputRef = useRef<HTMLInputElement>(null);

  const scanTauriFolder = async (folderPath: string) => {
    try {
      const scanId = createScanId();
      scanIdRef.current = scanId;
      setScanningFolder(folderPath);
      setProgress({ current: 0, total: null });

      const result = await parseMusic({
        id: scanId,
        folders: [folderPath],
        onProgress: (p) => setProgress(p),
      });

      if (!result.cancelled) {
        addMusicFolder(folderPath);
        void navigate({ to: '/tracks', replace: true });
      }
    } catch (error) {
      toast.error('Не удалось просканировать папку', error);
    } finally {
      setScanningFolder(null);
      scanIdRef.current = null;
    }
  };

  const handleSelectFolder = async () => {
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
        await scanTauriFolder(selected);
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

    setScanningFolder('Выбранная папка');
    setProgress({ current: 0, total: input.files.length });
    try {
      const { folderName, count } = await importBrowserFiles(input.files, (current, total) => {
        setProgress({ current, total });
      });
      if (count === 0) {
        toast.info('В выбранной папке не найдено аудиофайлов (MP3, FLAC, WAV, OGG, M4A)');
        return;
      }
      addMusicFolder(folderName);
      invalidateCatalog();
      toast.info(`Добавлено треков: ${count}`);
      void navigate({ to: '/tracks', replace: true });
    } catch (error) {
      toast.error('Не удалось прочитать файлы папки', error);
    } finally {
      setScanningFolder(null);
      input.value = '';
    }
  };

  const handleCancel = () => {
    if (scanIdRef.current) {
      void cancelMusicScan(scanIdRef.current).catch(() => undefined);
    }
    setScanningFolder(null);
  };

  const progressPercent =
    progress.total && progress.total > 0
      ? Math.min(100, Math.round((progress.current / progress.total) * 100))
      : 0;

  if (scanningFolder) {
    return (
      <main className="flex min-h-full flex-col items-center justify-between px-[16px] pb-[28px] pt-[24px]">
        <div className="flex flex-col items-center gap-[12px]">
          <img src="/assets/img-36f2d850.svg" alt="YAP" className="h-[75px] w-[200px] object-contain" />
          <h1 className="m-0 text-center text-[24px] font-medium leading-[1.21] text-yap-text">
            Сканирование папки
          </h1>
          <p className="m-0 max-w-[300px] text-center text-[13px] text-yap-muted">
            Индексируем локальные треки, обложки и теги FLAC / MP3
          </p>
        </div>

        <div className="w-full rounded-[16px] border border-yap-border bg-yap-surface p-[18px_16px]">
          <div className="mb-[14px] flex items-center gap-[8px]">
            <IconFolder size={20} className="flex-none text-yap-accent" />
            <p className="m-0 truncate text-[13px] font-medium text-yap-text">
              {scanningFolder}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-[8px]">
            <div className="flex h-[66px] flex-col items-center justify-center rounded-[12px] border border-yap-border bg-yap-surface-alt p-[8px]">
              <span className="text-[20px] font-medium text-yap-accent-light">{progress.current}</span>
              <span className="text-[11px] text-yap-muted">Треков</span>
            </div>
            <div className="flex h-[66px] flex-col items-center justify-center rounded-[12px] border border-yap-border bg-yap-surface-alt p-[8px]">
              <span className="text-[20px] font-medium text-yap-accent-light">
                {progress.total ?? '—'}
              </span>
              <span className="text-[11px] text-yap-muted">Всего</span>
            </div>
            <div className="flex h-[66px] flex-col items-center justify-center rounded-[12px] border border-yap-border bg-yap-surface-alt p-[8px]">
              <span className="text-[20px] font-medium text-yap-accent-light">
                {progress.total ? `${progressPercent}%` : '...'}
              </span>
              <span className="text-[11px] text-yap-muted">Готово</span>
            </div>
          </div>
        </div>

        <div className="w-full rounded-[16px] border border-yap-border-strong bg-yap-surface p-[18px_16px]">
          <p className="m-0 mb-[14px] text-center text-[13px] text-yap-text">
            Поиск музыки в выбранной папке...
          </p>

          <div className="mb-[14px] flex items-center gap-[10px]">
            <span className="text-[12px] text-yap-muted">{progress.current}</span>
            <div className="h-[6px] flex-1 overflow-hidden rounded-full bg-yap-elevated">
              <div
                className="h-full rounded-full bg-yap-text transition-[width] duration-200"
                style={{ width: `${progress.total ? progressPercent : 35}%` }}
              />
            </div>
            <span className="text-[12px] text-yap-muted">{progress.total ?? '...'}</span>
          </div>

          <button
            type="button"
            onClick={handleCancel}
            className="flex h-[52px] w-full items-center justify-center gap-[8px] rounded-[14px] bg-yap-danger text-[15px] font-medium text-white transition-opacity hover:opacity-90"
          >
            <IconX size={20} />
            <span>Отмена</span>
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-full flex-col items-center justify-between px-[16px] pb-[28px] pt-[24px]">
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

      <div className="flex flex-col items-center gap-[10px]">
        <img src="/assets/img-36f2d850.svg" alt="YAP" className="h-[75px] w-[200px] object-contain" />
        <div className="text-center">
          <h1 className="m-0 text-[26px] font-semibold leading-[1.2] text-yap-text">
            Слушай музыку.
          </h1>
          <p className="m-0 text-[26px] font-semibold leading-[1.2] text-yap-accent">
            Свободно.
          </p>
        </div>
        <p className="m-0 max-w-[290px] text-center text-[13px] leading-[1.35] text-yap-muted">
          Локальный аудиоплеер без трекеров, рекламы и подписок
        </p>
      </div>

      <div className="grid w-full grid-cols-2 gap-[10px]">
        {FEATURES.map(({ title, description, Icon }) => (
          <div
            key={title}
            className="flex flex-col gap-[8px] rounded-[14px] border border-yap-border bg-yap-surface p-[14px]"
          >
            <div className="flex items-center gap-[8px]">
              <Icon size={18} className="flex-none text-yap-accent" />
              <span className="text-[14px] font-medium text-yap-text">{title}</span>
            </div>
            <p className="m-0 text-[12px] leading-[1.35] text-yap-muted">{description}</p>
          </div>
        ))}
      </div>

      <div className="flex w-full flex-col gap-[14px] rounded-[16px] border border-yap-border bg-yap-surface p-[16px]">
        <p className="m-0 text-center text-[13px] leading-[1.35] text-yap-muted">
          Выберите папку с вашей локальной музыкой, чтобы собрать библиотеку
        </p>
        <button
          type="button"
          onClick={() => void handleSelectFolder()}
          className="flex h-[50px] w-full items-center justify-center gap-[8px] rounded-[14px] bg-yap-accent text-[15px] font-medium text-white transition-colors hover:bg-yap-accent-hover"
        >
          <IconFolder size={20} />
          <span>Выбрать папку</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setOnboardingCompleted(true);
            void navigate({ to: '/tracks', replace: true });
          }}
          className="text-center text-[12px] text-yap-muted hover:text-yap-text"
        >
          Пропустить и перейти к плееру
        </button>
      </div>

      <FolderPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(path) => void scanTauriFolder(path)}
      />
    </main>
  );
}
