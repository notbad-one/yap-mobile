import { useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { IconAlbum, IconDownload, IconPlay, IconRefresh, IconX } from '@/components/Icons';
import { useAnimatedSheet } from '@/hooks/useAnimatedSheet';
import { useCollectionTracks, useCollections, useTrackPages } from '@/hooks/useLibrary';
import { usePlayerStore } from '@/stores/playerStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { type Track } from '@/types/Track';
import { formatTrackCount } from '@/utils/collections';
import { formatPlaybackTime } from '@/utils/formatPlaybackTime';
import {
  albumReleaseKey,
  albumTrackKey,
  cancelAlbumDownload,
  downloadAlbumTrack,
  downloadFullAlbum,
  type ExternalAlbumSearchResult,
  type ExternalRelease,
  type ExternalReleaseTrack,
  loadExternalRelease,
  normalizeAlbumLookupText,
  useAlbumDownload,
  useMusicDownload,
} from '@/utils/musicDownload';
import { toast } from '@/utils/toast';

type Props = {
  album: ExternalAlbumSearchResult | null;
  onClose: () => void;
};

const releaseKindLabel = (kind: ExternalAlbumSearchResult['kind']) => {
  switch (kind) {
    case 'single':
      return 'Сингл';
    case 'ep':
      return 'EP';
    case 'album':
      return 'Альбом';
    default:
      return 'Релиз';
  }
};

const phaseDescription = (phase: 'searching' | 'downloading' | 'tagging', percent: number | null) => {
  switch (phase) {
    case 'searching':
      return 'Поиск источника...';
    case 'downloading':
      return percent !== null ? `Скачивание ${Math.round(percent)}%` : 'Скачивание...';
    case 'tagging':
      return 'Запись тегов и обложки...';
  }
};

export function ExternalAlbumSheet({ album, onClose }: Props) {
  const navigate = useNavigate();
  const lastAlbumRef = useRef<ExternalAlbumSearchResult | null>(album);
  if (album) lastAlbumRef.current = album;

  const {
    rendered,
    requestClose,
    backdropClass,
    backdropStyle,
    sheetEnterClass,
    sheetProps,
    sheetStyle,
  } = useAnimatedSheet({ open: Boolean(album), onClose });

  const activeAlbum = album ?? lastAlbumRef.current;
  const releaseKey = activeAlbum ? albumReleaseKey(activeAlbum.reference) : '';

  const [release, setRelease] = useState<ExternalRelease | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [downloadedTracks, setDownloadedTracks] = useState<Record<string, Track>>({});

  const musicFolders = useSettingsStore((s) => s.musicFolders);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const activeAlbumDownload = useAlbumDownload((s) => s.active);
  const activeMusicDownload = useMusicDownload((s) => s.active);

  useEffect(() => {
    if (!album) return;
    setRelease(null);
    setError(null);
    setLoading(true);
    setDownloadedTracks({});

    let active = true;
    void loadExternalRelease(album.reference, album.alternates)
      .then((data) => {
        if (!active) return;
        if (!data) {
          setError('Не удалось загрузить треклист альбома');
        } else {
          setRelease(data);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Ошибка загрузки альбома');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [album ? albumReleaseKey(album.reference) : '', attempt]);

  const displayTitle = release?.title ?? activeAlbum?.title ?? '';
  const displayArtist = release?.artist ?? activeAlbum?.artist ?? '';
  const displayArtwork = release?.artwork ?? activeAlbum?.artwork ?? null;
  const displayDate = release?.date ?? activeAlbum?.date ?? null;
  const displayYear = displayDate?.slice(0, 4) ?? null;

  const localAlbums = useCollections('album', '', rendered)?.data ?? [];
  const matchedLocalAlbum = useMemo(() => {
    const normTitle = normalizeAlbumLookupText(displayTitle);
    const normArtist = normalizeAlbumLookupText(displayArtist);
    if (!normTitle) return undefined;
    return localAlbums.find((item) => {
      if (normalizeAlbumLookupText(item.name) !== normTitle) return false;
      if (!normArtist || !item.subtitle) return true;
      const normSub = normalizeAlbumLookupText(item.subtitle);
      return normSub.includes(normArtist) || normArtist.includes(normSub);
    });
  }, [localAlbums, displayTitle, displayArtist]);

  const localAlbumTracks = useCollectionTracks('album', matchedLocalAlbum?.id)?.data ?? [];
  const { tracks: fallbackLocalTracks } = useTrackPages(
    { sort: 'name', text: displayTitle },
    Boolean(rendered && displayTitle),
  );

  const localTrackPool = useMemo(() => {
    const map = new Map<string, Track>();
    for (const track of [...localAlbumTracks, ...fallbackLocalTracks, ...Object.values(downloadedTracks)]) {
      map.set(track.path, track);
    }
    return Array.from(map.values());
  }, [localAlbumTracks, fallbackLocalTracks, downloadedTracks]);

  const releaseTracks = release?.tracks ?? [];
  const trackMatches = useMemo(() => {
    const normAlbumTitle = normalizeAlbumLookupText(displayTitle);
    return releaseTracks.map((rt, idx) => {
      const key = albumTrackKey(rt, idx);
      const sessionMatch = downloadedTracks[key];
      if (sessionMatch) return { track: rt, index: idx, key, localTrack: sessionMatch };

      const normTitle = normalizeAlbumLookupText(rt.title);
      const normArtist = normalizeAlbumLookupText(rt.artist || displayArtist);
      const localTrack = localTrackPool.find((lt) => {
        if (normalizeAlbumLookupText(lt.name) !== normTitle) return false;
        const ltAlbum = normalizeAlbumLookupText(lt.album ?? '');
        if (normAlbumTitle && ltAlbum === normAlbumTitle) return true;
        const ltArtist = normalizeAlbumLookupText(lt.artists.join(' '));
        return Boolean(normArtist && (ltArtist.includes(normArtist) || normArtist.includes(ltArtist)));
      });
      return { track: rt, index: idx, key, localTrack };
    });
  }, [releaseTracks, downloadedTracks, localTrackPool, displayTitle, displayArtist]);

  const missingItems = useMemo(
    () => trackMatches.filter((item) => !item.localTrack).map(({ track, index }) => ({ track, index })),
    [trackMatches],
  );
  const availableLocalTracks = useMemo(
    () => trackMatches.map((m) => m.localTrack).filter((t): t is Track => Boolean(t)),
    [trackMatches],
  );

  if (!rendered || !activeAlbum) return null;

  const isThisAlbumDownloading = activeAlbumDownload?.releaseKey === releaseKey;
  const isOtherDownloadBusy = Boolean(
    !isThisAlbumDownloading && (activeAlbumDownload || activeMusicDownload),
  );
  const noFolders = musicFolders.length === 0;

  const progressRatio = isThisAlbumDownloading && activeAlbumDownload.total > 0
    ? Math.min(
        1,
        (activeAlbumDownload.completed +
          (activeAlbumDownload.progressPercent !== null
            ? activeAlbumDownload.progressPercent / 100
            : 0)) /
          activeAlbumDownload.total,
      )
    : 0;

  const handleDownloadAll = () => {
    if (!release) return;
    if (noFolders) {
      toast.error('Сначала выберите папку загрузки в Настройках');
      return;
    }
    if (isThisAlbumDownloading || isOtherDownloadBusy) return;
    void downloadFullAlbum(release, releaseKey, missingItems);
  };

  const handleDownloadSingle = async (item: {
    track: ExternalReleaseTrack;
    index: number;
    key: string;
  }) => {
    if (!release) return;
    if (noFolders) {
      toast.error('Сначала выберите папку загрузки в Настройках');
      return;
    }
    if (isThisAlbumDownloading || isOtherDownloadBusy) return;
    const saved = await downloadAlbumTrack(release, releaseKey, item.track, item.index);
    if (saved) {
      setDownloadedTracks((prev) => ({ ...prev, [item.key]: saved }));
    }
  };

  const handlePlayAllLocal = () => {
    if (availableLocalTracks.length === 0) return;
    playTrack(availableLocalTracks[0], availableLocalTracks);
  };

  const mainButtonLabel =
    missingItems.length === 0 && releaseTracks.length > 0
      ? 'Слушать альбом'
      : availableLocalTracks.length > 0
        ? `Скачать оставшиеся (${missingItems.length})`
        : 'Скачать альбом';

  return (
    <div
      style={backdropStyle}
      className={`${backdropClass} fixed inset-0 z-50 flex items-end justify-center bg-black/75`}
      onClick={() => requestClose()}
    >
      <div
        {...sheetProps}
        style={sheetStyle}
        onClick={(e) => e.stopPropagation()}
        className={`${sheetEnterClass} flex max-h-[88dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(18px,env(safe-area-inset-bottom))] pt-[10px]`}
      >
        <div className="mx-auto mb-[10px] h-[4px] w-[36px] flex-none rounded-full bg-yap-elevated" />

        <div className="flex items-start gap-[12px]">
          <div className="flex h-[76px] w-[76px] flex-none items-center justify-center overflow-hidden rounded-[14px] border border-yap-border bg-yap-surface text-yap-muted">
            {displayArtwork ? (
              <img
                src={displayArtwork}
                alt={displayTitle}
                className="h-full w-full object-cover"
              />
            ) : (
              <IconAlbum size={30} />
            )}
          </div>

          <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
            <div className="flex items-center justify-between gap-[8px]">
              <span className="rounded-full bg-yap-surface px-[8px] py-[2px] text-[11px] font-medium text-yap-accent">
                {releaseKindLabel(activeAlbum.kind)}
              </span>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => requestClose()}
                className="flex h-[32px] w-[32px] flex-none items-center justify-center rounded-full bg-yap-surface text-yap-muted hover:text-yap-text"
              >
                <IconX size={16} />
              </button>
            </div>
            <h2 className="m-0 line-clamp-2 text-[17px] font-semibold leading-[1.25] text-yap-text">
              {displayTitle}
            </h2>
            <p className="m-0 truncate text-[13px] text-yap-muted">
              {[displayArtist, displayYear, releaseTracks.length > 0 ? formatTrackCount(releaseTracks.length) : activeAlbum.trackCount ? formatTrackCount(activeAlbum.trackCount) : null]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {release?.genres && release.genres.length > 0 && (
              <div className="mt-[2px] flex flex-wrap gap-[4px]">
                {release.genres.slice(0, 3).map((genre) => (
                  <span
                    key={genre}
                    className="rounded-full border border-yap-border bg-yap-surface px-[7px] py-[1px] text-[10px] text-yap-muted"
                  >
                    {genre}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {noFolders && (
          <p className="m-0 mt-[10px] rounded-[10px] border border-yap-border bg-yap-surface px-[12px] py-[8px] text-[12px] text-yap-muted">
            Выберите папку для музыки в Настройках, чтобы скачивать треки альбома.
          </p>
        )}

        {release && (
          <div className="mt-[12px] flex flex-col gap-[8px]">
            <div className="flex items-center gap-[8px]">
              {missingItems.length === 0 && releaseTracks.length > 0 ? (
                <button
                  type="button"
                  onClick={handlePlayAllLocal}
                  className="flex h-[42px] flex-1 items-center justify-center gap-[8px] rounded-[12px] bg-yap-accent px-[14px] text-[14px] font-semibold text-white active:scale-[0.99]"
                >
                  <IconPlay size={16} />
                  <span>{mainButtonLabel}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isThisAlbumDownloading || isOtherDownloadBusy || noFolders || releaseTracks.length === 0}
                  onClick={handleDownloadAll}
                  className="flex h-[42px] flex-1 items-center justify-center gap-[8px] rounded-[12px] bg-yap-accent px-[14px] text-[14px] font-semibold text-white disabled:opacity-60 active:scale-[0.99]"
                >
                  {isThisAlbumDownloading ? (
                    <span className="kit-spinner !h-[15px] !w-[15px] !border-white/35 !border-t-white" />
                  ) : (
                    <IconDownload size={16} />
                  )}
                  <span>{mainButtonLabel}</span>
                </button>
              )}

              {isThisAlbumDownloading && (
                <button
                  type="button"
                  onClick={() => void cancelAlbumDownload()}
                  className="flex h-[42px] items-center justify-center gap-[6px] rounded-[12px] border border-yap-border bg-yap-surface px-[12px] text-[13px] font-medium text-yap-text hover:bg-yap-hover"
                >
                  <IconX size={15} />
                  <span>Отменить</span>
                </button>
              )}

              {!isThisAlbumDownloading && matchedLocalAlbum && (
                <button
                  type="button"
                  onClick={() => {
                    const targetId = matchedLocalAlbum.id;
                    requestClose(() => {
                      void navigate({ to: '/albums/$albumId', params: { albumId: targetId } });
                    });
                  }}
                  className="flex h-[42px] items-center justify-center rounded-[12px] border border-yap-border bg-yap-surface px-[12px] text-[13px] font-medium text-yap-text hover:bg-yap-hover"
                >
                  Открыть
                </button>
              )}
            </div>

            {isThisAlbumDownloading && (
              <div className="flex flex-col gap-[4px] rounded-[10px] border border-yap-border bg-yap-surface px-[10px] py-[8px]">
                <div className="flex items-center justify-between gap-[8px] text-[12px]">
                  <span className="min-w-0 flex-1 truncate font-medium text-yap-text">
                    {activeAlbumDownload.currentTrackTitle ?? 'Подготовка...'}
                  </span>
                  <span className="flex-none text-yap-muted">
                    {activeAlbumDownload.completed}/{activeAlbumDownload.total} ·{' '}
                    {phaseDescription(activeAlbumDownload.phase, activeAlbumDownload.progressPercent)}
                  </span>
                </div>
                <div className="h-[4px] w-full overflow-hidden rounded-full bg-yap-elevated">
                  <div
                    className="h-full rounded-full bg-yap-accent transition-all duration-200"
                    style={{ width: `${Math.max(4, Math.round(progressRatio * 100))}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        <div className="mt-[12px] min-h-0 flex-1 overflow-y-auto pr-[2px]">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-[8px] py-[28px]">
              <span className="kit-spinner" />
              <span className="text-[12px] text-yap-muted">Загрузка треклиста...</span>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center gap-[10px] rounded-[14px] border border-yap-border bg-yap-surface p-[16px] text-center">
              <p className="m-0 text-[13px] text-yap-muted">{error}</p>
              <button
                type="button"
                onClick={() => setAttempt((n) => n + 1)}
                className="flex h-[34px] items-center gap-[6px] rounded-[10px] border border-yap-border bg-yap-surface-alt px-[12px] text-[12px] text-yap-text"
              >
                <IconRefresh size={14} />
                <span>Повторить</span>
              </button>
            </div>
          ) : releaseTracks.length === 0 ? (
            <div className="rounded-[14px] border border-yap-border bg-yap-surface p-[18px] text-center">
              <p className="m-0 text-[13px] text-yap-muted">Треклист релиза пуст</p>
            </div>
          ) : (
            <div className="flex flex-col gap-[6px] pb-[4px]">
              {trackMatches.map((item) => {
                const { track, index, key, localTrack } = item;
                const isTrackDownloading =
                  isThisAlbumDownloading && activeAlbumDownload.currentTrackKey === key;
                const trackErr = isThisAlbumDownloading ? activeAlbumDownload.trackErrors[key] : undefined;
                const durationLabel =
                  track.durationMs && track.durationMs > 0
                    ? formatPlaybackTime(track.durationMs / 1000)
                    : null;

                return (
                  <div
                    key={key}
                    className="flex items-center gap-[10px] rounded-[12px] border border-yap-border bg-yap-surface px-[10px] py-[8px]"
                  >
                    <span className="w-[22px] flex-none text-center text-[12px] font-medium tabular-nums text-yap-muted">
                      {track.position ?? index + 1}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="m-0 truncate text-[14px] font-medium text-yap-text">
                        {track.title}
                      </p>
                      <p className="m-0 truncate text-[12px] text-yap-muted">
                        {[track.artist || displayArtist, durationLabel, trackErr]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>

                    {isTrackDownloading ? (
                      <div className="flex flex-none items-center gap-[6px]">
                        <span className="kit-spinner !h-[15px] !w-[15px]" />
                        <button
                          type="button"
                          aria-label="Отменить загрузку"
                          onClick={() => void cancelAlbumDownload()}
                          className="flex h-[32px] w-[32px] items-center justify-center rounded-full bg-yap-surface-alt text-yap-text"
                        >
                          <IconX size={14} />
                        </button>
                      </div>
                    ) : localTrack ? (
                      <button
                        type="button"
                        onClick={() => playTrack(localTrack, availableLocalTracks)}
                        className="flex h-[32px] flex-none items-center gap-[5px] rounded-full bg-yap-accent/15 px-[10px] text-[12px] font-medium text-yap-accent"
                      >
                        <IconPlay size={13} />
                        <span>Играть</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Скачать ${track.title}`}
                        disabled={isThisAlbumDownloading || isOtherDownloadBusy || noFolders}
                        onClick={() => void handleDownloadSingle(item)}
                        className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-full bg-yap-surface-alt text-yap-text disabled:opacity-45 hover:bg-yap-hover"
                      >
                        <IconDownload size={16} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
