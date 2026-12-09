import { invoke } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type { EnrichTrackResult, TagWriteOutcome } from '@/components/TrackEditModal';
import { invalidateCatalog, tracksByPaths } from '@/hooks/useLibrary';
import { usePlayerStore } from '@/stores/playerStore';
import { metadataResolverConfig, useSettingsStore } from '@/stores/settingsStore';
import type { Track } from '@/types/Track';
import { rescanAndroidMediaFile } from '@/utils/androidStorage';
import { logError } from '@/utils/appLogs';
import { isTauri } from '@/utils/isTauri';
import { toast } from '@/utils/toast';
import {
  cancelYtDlpDownload,
  type MusicDownloadProgress,
  type MusicSearchResult,
  runYtDlpDownload,
  runYtDlpSearch,
  YtDlpError,
} from '@/utils/ytDlp';

export type CatalogProvider = 'deezer' | 'itunes' | 'musicBrainz' | 'jioSaavn';

export type ReleaseRef = {
  provider: CatalogProvider;
  id: string;
};

export type ExternalAlbumSearchResult = {
  type: 'album';
  reference: ReleaseRef;
  alternates: ReleaseRef[];
  title: string;
  kind: 'album' | 'single' | 'ep' | 'other';
  date: string | null;
  artwork: string | null;
  artist: string;
  trackCount?: number | null;
};

export type ExternalReleaseTrack = {
  title: string;
  artist: string;
  disc: number | null;
  position: number | null;
  durationMs: number | null;
};

export type ExternalRelease = {
  title: string;
  artist: string;
  date: string | null;
  artwork: string | null;
  genres: string[];
  tracks: ExternalReleaseTrack[];
  complete: boolean;
};

export type AlbumDownloadState = {
  releaseKey: string;
  title: string;
  total: number;
  completed: number;
  failed: number;
  currentTrackTitle: string | null;
  currentTrackKey: string | null;
  phase: 'searching' | 'downloading' | 'tagging';
  progressPercent: number | null;
  cancelled: boolean;
  trackErrors: Record<string, string>;
};

export const albumReleaseKey = (ref: ReleaseRef) => `${ref.provider}:${ref.id}`;

export const normalizeAlbumLookupText = (value: string) =>
  value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const albumTrackKey = (track: ExternalReleaseTrack, index: number) =>
  `${track.disc ?? 1}:${track.position ?? index + 1}:${normalizeAlbumLookupText(track.title)}`;

type DownloadState = {
  id: string;
  videoId: string;
  progress: MusicDownloadProgress;
};

export const useMusicDownload = create<{ active: DownloadState | null }>(() => ({ active: null }));

export const useAlbumDownload = create<{ active: AlbumDownloadState | null }>(() => ({
  active: null,
}));

export const cancelMusicDownload = async () => {
  const active = useMusicDownload.getState().active;
  if (!active) return;
  try {
    await cancelYtDlpDownload(active.id);
  } catch {
    // Ignore errors when the download has already finished or exited.
  }
};

export const cancelAlbumDownload = async () => {
  const active = useAlbumDownload.getState().active;
  if (!active) return;
  useAlbumDownload.setState({ active: { ...active, cancelled: true } });
  await cancelMusicDownload();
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

export const searchExternalAlbums = async (query: string): Promise<ExternalAlbumSearchResult[]> => {
  if (!isTauri()) return [];
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];
  return invoke<ExternalAlbumSearchResult[]>('library_search_catalog', {
    query: trimmed,
    category: 'albums',
  });
};

export const loadExternalRelease = async (
  reference: ReleaseRef,
  alternates: ReleaseRef[] = [],
): Promise<ExternalRelease | null> => {
  if (!isTauri()) return null;
  return invoke<ExternalRelease | null>('library_release_details', {
    reference,
    alternates,
    config: metadataResolverConfig(),
  });
};

const enrichDownloadedTrack = async (track: Track, options?: { silent?: boolean }) => {
  const { metadataSource } = useSettingsStore.getState();
  if (metadataSource === 'off') return;
  try {
    const result = await invoke<EnrichTrackResult>('library_enrich_download', {
      trackId: track.id,
      resolver: metadataResolverConfig(),
    });
    if (result.updated) {
      invalidateCatalog();
    }
    if (result.wroteFile) {
      rescanAndroidMediaFile(result.path ?? track.path);
      if (!options?.silent) {
        toast.info('Теги и обложка записаны в файл');
      }
    } else if (result.permissionDenied && !options?.silent) {
      toast.error(
        'Теги сохранены только в приложении: нет доступа к записи в файл',
        'Разрешите доступ ко всем файлам в Настройках → «Метаданные и тексты»',
      );
    } else if (result.updated && !options?.silent) {
      toast.info('Метаданные и обложка обновлены в медиатеке', {
        description: result.writeError ?? undefined,
      });
    }
  } catch (error) {
    logError('Automatic metadata lookup for downloaded track failed', error);
    if (!options?.silent) {
      toast.error('Не удалось подтянуть теги трека', error);
    }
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

const PENALIZED_VARIANT_WORDS = [
  'slowed',
  'reverb',
  'nightcore',
  '8d',
  'karaoke',
  'instrumental',
  'acapella',
  'sped up',
  'speed up',
  'cover',
  'кавер',
  'live',
  'лайв',
];

const scoreYouTubeCandidate = (
  candidate: MusicSearchResult,
  track: ExternalReleaseTrack,
  albumArtist: string,
) => {
  const targetTitle = normalizeAlbumLookupText(track.title);
  const targetArtist = normalizeAlbumLookupText(track.artist || albumArtist);
  const candTitle = normalizeAlbumLookupText(candidate.title);
  const candArtist = normalizeAlbumLookupText(candidate.artist ?? '');
  const candCombined = `${candTitle} ${candArtist}`.trim();

  let score = 0;

  if (targetTitle && candTitle.includes(targetTitle)) {
    score += 45;
  } else if (targetTitle) {
    const titleWords = targetTitle.split(' ').filter((w) => w.length > 1);
    const matchedWords = titleWords.filter((w) => candTitle.includes(w));
    if (titleWords.length > 0) {
      score += Math.round((matchedWords.length / titleWords.length) * 35);
    }
  }

  if (targetArtist) {
    const artistTokens = targetArtist.split(' ').filter((w) => w.length > 1);
    if (candCombined.includes(targetArtist)) {
      score += 30;
    } else if (artistTokens.some((token) => candCombined.includes(token))) {
      score += 18;
    }
  }

  if (candArtist.includes('topic')) {
    score += 14;
  }
  if (candCombined.includes('official audio')) {
    score += 8;
  }

  for (const variant of PENALIZED_VARIANT_WORDS) {
    if (!targetTitle.includes(variant) && candTitle.includes(variant)) {
      score -= 30;
    }
  }

  if (track.durationMs && candidate.duration) {
    const targetSec = track.durationMs / 1000;
    const diff = Math.abs(candidate.duration - targetSec);
    if (diff <= 3) score += 25;
    else if (diff <= 8) score += 15;
    else if (diff <= 15) score += 5;
    else if (diff > 35) score -= 25;
  }

  return score;
};

export const findBestYouTubeMatch = async (
  track: ExternalReleaseTrack,
  album: Pick<ExternalRelease, 'title' | 'artist'>,
): Promise<MusicSearchResult | null> => {
  const artist = track.artist.trim() || album.artist.trim();
  const primaryQuery = artist ? `${artist} - ${track.title}` : track.title;
  let candidates = await runYtDlpSearch(primaryQuery);

  if (candidates.length === 0 && album.artist.trim() && normalizeAlbumLookupText(album.artist) !== normalizeAlbumLookupText(artist)) {
    candidates = await runYtDlpSearch(`${album.artist.trim()} - ${track.title}`);
  }

  if (candidates.length === 0) return null;

  let best = candidates[0];
  let bestScore = scoreYouTubeCandidate(best, track, album.artist);
  for (let i = 1; i < candidates.length; i++) {
    const candidate = candidates[i];
    const score = scoreYouTubeCandidate(candidate, track, album.artist);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
};

const parseReleaseArtists = (trackArtist: string, albumArtist: string) => {
  const source = trackArtist.trim() || albumArtist.trim();
  if (!source) return [];
  return source
    .split(/\s*,\s*|\s+feat\.?\s+|\s+ft\.?\s+/i)
    .map((item) => item.trim())
    .filter(Boolean);
};

async function applyAlbumTrackMetadata(
  downloadedTrack: Track,
  release: ExternalRelease,
  releaseTrack: ExternalReleaseTrack,
  trackIndex: number,
  options?: { silent?: boolean },
): Promise<Track> {
  const artists = parseReleaseArtists(releaseTrack.artist, release.artist);
  const albumArtist = release.artist.trim() || artists[0] || null;
  const genres = release.genres.map((g) => g.trim()).filter(Boolean);

  try {
    const editResult = await invoke<TagWriteOutcome>('library_edit_track', {
      id: downloadedTrack.id,
      fields: {
        name: releaseTrack.title.trim() || downloadedTrack.name,
        artists,
        album: release.title.trim() || null,
        albumArtist,
        releaseDate: release.date?.trim() || null,
        genres,
        trackNumber: releaseTrack.position ?? trackIndex + 1,
        discNumber: releaseTrack.disc ?? 1,
      },
      changed: [
        'name',
        'artists',
        'album',
        'albumArtist',
        'releaseDate',
        'genres',
        'trackNumber',
        'discNumber',
      ],
      offsetMs: downloadedTrack.lyricsOffsetMs ?? null,
      clipOffsetMs: downloadedTrack.clipLyricsOffsetMs ?? null,
    });
    if (editResult.wroteFile) {
      rescanAndroidMediaFile(editResult.path ?? downloadedTrack.path);
    }
  } catch (error) {
    logError('Failed to apply album tags to downloaded track', error);
  }

  await enrichDownloadedTrack(downloadedTrack, options);
  invalidateCatalog();

  try {
    const [refreshed] = await tracksByPaths([downloadedTrack.path]);
    if (refreshed) return refreshed;
  } catch {
    // Fall back to optimistic merged metadata if query fails.
  }

  return {
    ...downloadedTrack,
    name: releaseTrack.title.trim() || downloadedTrack.name,
    artists: artists.length > 0 ? artists : downloadedTrack.artists,
    album: release.title.trim() || downloadedTrack.album,
    albumArtist: albumArtist ?? downloadedTrack.albumArtist,
    releaseDate: release.date?.trim() || downloadedTrack.releaseDate,
    genres: genres.length > 0 ? genres : downloadedTrack.genres,
    trackNumber: releaseTrack.position ?? trackIndex + 1,
    discNumber: releaseTrack.disc ?? 1,
  };
}

async function downloadSingleReleaseTrack(
  release: ExternalRelease,
  releaseKey: string,
  track: ExternalReleaseTrack,
  trackIndex: number,
  options?: { silentEnrich?: boolean },
): Promise<Track> {
  const trackKey = albumTrackKey(track, trackIndex);
  const { downloadBackend = 'youtube', soundcloudRipsFormat = 'mp3' } = useSettingsStore.getState();

  const curAlbum = useAlbumDownload.getState().active;
  if (curAlbum?.releaseKey === releaseKey) {
    useAlbumDownload.setState({
      active: {
        ...curAlbum,
        currentTrackTitle: track.title,
        currentTrackKey: trackKey,
        phase: 'searching',
        progressPercent: null,
      },
    });
  }

  const match = await findBestYouTubeMatch(track, release);
  if (!match) {
    throw new Error('Источник для трека не найден');
  }

  if (useAlbumDownload.getState().active?.cancelled) {
    throw new YtDlpError('downloadCancelled');
  }

  const downloadId = crypto.randomUUID();
  useMusicDownload.setState({
    active: { id: downloadId, videoId: match.id, progress: { phase: 'preparing' } },
  });

  const beforeDownloadAlbum = useAlbumDownload.getState().active;
  if (beforeDownloadAlbum?.releaseKey === releaseKey) {
    useAlbumDownload.setState({
      active: {
        ...beforeDownloadAlbum,
        phase: 'downloading',
        progressPercent: 0,
      },
    });
  }

  try {
    const downloaded = await runYtDlpDownload(
      downloadId,
      match.id,
      0,
      (progress) => {
        const musicActive = useMusicDownload.getState().active;
        if (musicActive?.id === downloadId) {
          useMusicDownload.setState({ active: { id: downloadId, videoId: match.id, progress } });
        }
        const albumActive = useAlbumDownload.getState().active;
        if (albumActive?.releaseKey === releaseKey) {
          useAlbumDownload.setState({
            active: {
              ...albumActive,
              phase: progress.phase === 'downloading' ? 'downloading' : 'tagging',
              progressPercent: progress.phase === 'downloading' ? progress.percent : 100,
            },
          });
        }
      },
      false,
      downloadBackend,
      downloadBackend === 'soundcloudrips' ? soundcloudRipsFormat : undefined,
    );

    const taggingAlbum = useAlbumDownload.getState().active;
    if (taggingAlbum?.releaseKey === releaseKey) {
      useAlbumDownload.setState({
        active: {
          ...taggingAlbum,
          phase: 'tagging',
          progressPercent: 100,
        },
      });
    }

    return await applyAlbumTrackMetadata(downloaded.track, release, track, trackIndex, {
      silent: options?.silentEnrich,
    });
  } finally {
    if (useMusicDownload.getState().active?.id === downloadId) {
      useMusicDownload.setState({ active: null });
    }
  }
}

export const downloadAlbumTrack = async (
  release: ExternalRelease,
  releaseKey: string,
  track: ExternalReleaseTrack,
  trackIndex: number,
): Promise<Track | null> => {
  if (useMusicDownload.getState().active || useAlbumDownload.getState().active) {
    toast.error('Другая загрузка уже выполняется');
    return null;
  }

  const trackKey = albumTrackKey(track, trackIndex);
  useAlbumDownload.setState({
    active: {
      releaseKey,
      title: release.title,
      total: 1,
      completed: 0,
      failed: 0,
      currentTrackTitle: track.title,
      currentTrackKey: trackKey,
      phase: 'searching',
      progressPercent: null,
      cancelled: false,
      trackErrors: {},
    },
  });

  try {
    const saved = await downloadSingleReleaseTrack(release, releaseKey, track, trackIndex, {
      silentEnrich: false,
    });
    toast.info(`Трек «${saved.name}» добавлен в альбом «${release.title}»`);
    return saved;
  } catch (error) {
    if (error instanceof YtDlpError && error.state === 'downloadCancelled') {
      toast.info('Загрузка отменена');
      return null;
    }
    toast.error(error instanceof Error ? error.message : 'Не удалось скачать трек');
    return null;
  } finally {
    if (useAlbumDownload.getState().active?.releaseKey === releaseKey) {
      useAlbumDownload.setState({ active: null });
    }
  }
};

export const downloadFullAlbum = async (
  release: ExternalRelease,
  releaseKey: string,
  items: { track: ExternalReleaseTrack; index: number }[],
): Promise<{ completed: number; failed: number; cancelled: boolean }> => {
  if (useMusicDownload.getState().active || useAlbumDownload.getState().active) {
    toast.error('Другая загрузка уже выполняется');
    return { completed: 0, failed: 0, cancelled: false };
  }
  if (items.length === 0) {
    toast.info('Все треки альбома уже в медиатеке');
    return { completed: 0, failed: 0, cancelled: false };
  }

  useAlbumDownload.setState({
    active: {
      releaseKey,
      title: release.title,
      total: items.length,
      completed: 0,
      failed: 0,
      currentTrackTitle: items[0].track.title,
      currentTrackKey: albumTrackKey(items[0].track, items[0].index),
      phase: 'searching',
      progressPercent: null,
      cancelled: false,
      trackErrors: {},
    },
  });

  let completed = 0;
  let failed = 0;
  let cancelled = false;
  const trackErrors: Record<string, string> = {};

  try {
    for (const item of items) {
      if (useAlbumDownload.getState().active?.cancelled) {
        cancelled = true;
        break;
      }

      const key = albumTrackKey(item.track, item.index);
      try {
        await downloadSingleReleaseTrack(release, releaseKey, item.track, item.index, {
          silentEnrich: true,
        });
        completed += 1;
      } catch (error) {
        if (
          (error instanceof YtDlpError && error.state === 'downloadCancelled') ||
          useAlbumDownload.getState().active?.cancelled
        ) {
          cancelled = true;
          break;
        }
        failed += 1;
        trackErrors[key] = error instanceof Error ? error.message : 'Ошибка загрузки';
        logError(`Album track download failed: ${item.track.title}`, error);
      }

      const current = useAlbumDownload.getState().active;
      if (current?.releaseKey === releaseKey) {
        useAlbumDownload.setState({
          active: {
            ...current,
            completed,
            failed,
            trackErrors: { ...trackErrors },
          },
        });
      }
    }

    invalidateCatalog();
    if (cancelled) {
      toast.info(`Загрузка альбома «${release.title}» отменена (${completed} из ${items.length})`);
    } else if (failed === 0) {
      toast.info(`Альбом «${release.title}» скачан (${completed} треков)`);
    } else {
      toast.error(
        `Скачано ${completed} из ${items.length} треков альбома «${release.title}»`,
        `Не удалось скачать: ${failed}`,
      );
    }

    return { completed, failed, cancelled };
  } finally {
    if (useAlbumDownload.getState().active?.releaseKey === releaseKey) {
      useAlbumDownload.setState({ active: null });
    }
  }
};
