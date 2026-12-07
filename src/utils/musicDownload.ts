import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import { invalidateCatalog } from '@/hooks/useLibrary';
import { usePlayerStore } from '@/stores/playerStore';
import { metadataResolverConfig, useSettingsStore } from '@/stores/settingsStore';
import type { Track } from '@/types/Track';
import { logError } from '@/utils/appLogs';
import { toast } from '@/utils/toast';
import {
  cancelYtDlpDownload,
  type MusicDownloadProgress,
  type MusicSearchResult,
  runYtDlpDownload,
  YtDlpError,
} from '@/utils/ytDlp';

type DownloadState = {
  id: string;
  videoId: string;
  progress: MusicDownloadProgress;
};

export const useMusicDownload = create<{ active: DownloadState | null }>(() => ({ active: null }));

export const cancelMusicDownload = async () => {
  const active = useMusicDownload.getState().active;
  if (!active) return;
  try {
    await cancelYtDlpDownload(active.id);
  } catch {
    // Ignore errors when the download has already finished or exited.
  }
};

const phaseLabel = (progress: MusicDownloadProgress) => {
  switch (progress.phase) {
    case 'preparing':
      return 'Подготовка...';
    case 'downloading':
      return progress.percent !== null ? `${Math.round(progress.percent)}%` : 'Скачивание...';
    case 'processing':
      return 'Обработка...';
    case 'waitingForLibrary':
      return 'Сохранение...';
    case 'importing':
      return 'Добавление...';
  }
};

export const formatDownloadProgress = phaseLabel;

const enrichDownloadedTrack = async (track: Track) => {
  const { metadataSource } = useSettingsStore.getState();
  if (metadataSource === 'off') return;
  try {
    const updated = await invoke<boolean>('library_enrich_download', {
      trackId: track.id,
      resolver: metadataResolverConfig(),
    });
    if (updated) {
      invalidateCatalog();
      toast.info('Метаданные и обложка трека обновлены');
    }
  } catch (error) {
    logError('Automatic metadata lookup for downloaded track failed', error);
    toast.error('Не удалось подтянуть теги трека', error);
  }
};

export const downloadAndPlayMusic = async (
  result: MusicSearchResult,
  playlistTracks?: import('@/types/Track').Track[],
) => {
  if (useMusicDownload.getState().active) {
    toast.error('Другая загрузка уже выполняется');
    return;
  }

  const { downloadBackend = 'youtube', soundcloudRipsFormat = 'mp3' } = useSettingsStore.getState();
  const id = crypto.randomUUID();
  useMusicDownload.setState({
    active: { id, videoId: result.id, progress: { phase: 'preparing' } },
  });

  try {
    const downloaded = await runYtDlpDownload(
      id,
      result.id,
      0,
      (progress) => {
        const current = useMusicDownload.getState().active;
        if (current?.id === id) {
          useMusicDownload.setState({ active: { id, videoId: result.id, progress } });
        }
      },
      false,
      downloadBackend,
      downloadBackend === 'soundcloudrips' ? soundcloudRipsFormat : undefined,
    );
    invalidateCatalog();
    usePlayerStore
      .getState()
      .playTrack(downloaded.track, playlistTracks ?? [downloaded.track]);
    void enrichDownloadedTrack(downloaded.track);
    toast.info(
      downloaded.alreadyPresent ? 'Трек уже был в медиатеке' : `Трек «${downloaded.track.name}» скачан`,
    );
  } catch (error) {
    if (error instanceof YtDlpError && error.state === 'downloadCancelled') {
      toast.info('Загрузка отменена');
      return;
    }
    toast.error(error instanceof Error ? error.message : 'Не удалось скачать аудио');
  } finally {
    if (useMusicDownload.getState().active?.id === id) {
      useMusicDownload.setState({ active: null });
    }
  }
};
