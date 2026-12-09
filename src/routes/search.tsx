import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { CollapsibleHeader } from '@/components/CollapsibleHeader';
import { ExternalAlbumSheet } from '@/components/ExternalAlbumSheet';
import { ExternalResultRow } from '@/components/ExternalResultRow';
import {
  IconAlbum,
  IconCalendar,
  IconChevronRight,
  IconClock,
  IconFolder,
  IconRefresh,
  IconTrack,
  IconX,
} from '@/components/Icons';
import { SearchBar } from '@/components/SearchBar';
import { TrackArtwork } from '@/components/TrackArtwork';
import { TrackRow } from '@/components/TrackRow';
import { useCollections, useExternalTracks, useTrackPages } from '@/hooks/useLibrary';
import { seekPreview, usePlayerStore } from '@/stores/playerStore';
import { addSearchHistory, useSearchHistory } from '@/stores/searchHistory';
import { useSettingsStore } from '@/stores/settingsStore';
import { formatTrackCount } from '@/utils/collections';
import { isTauri } from '@/utils/isTauri';
import {
  albumReleaseKey,
  cancelMusicDownload,
  downloadAndPlayMusic,
  type ExternalAlbumSearchResult,
  searchExternalAlbums,
  useAlbumDownload,
  useMusicDownload,
} from '@/utils/musicDownload';
import { toggleExternalPreview, useMusicPreview } from '@/utils/musicPreview';
import { type MusicSearchResult, runYtDlpSearch } from '@/utils/ytDlp';

export const Route = createFileRoute('/search')({
  component: SearchPage,
});

type FilterTab = 'all' | 'tracks' | 'youtube' | 'albums' | 'artists' | 'playlists';

const FILTER_TABS: { id: FilterTab; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'tracks', label: 'Треки' },
  { id: 'youtube', label: 'В сети' },
  { id: 'albums', label: 'Альбомы' },
  { id: 'artists', label: 'Исполнители' },
  { id: 'playlists', label: 'Плейлисты' },
];

function SearchPage() {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterTab>('all');
  const [quickFilter, setQuickFilter] = useState<'none' | 'lossless' | 'recent'>('none');

  const historyEntries = useSearchHistory((s) => s.entries);
  const musicFolders = useSettingsStore((s) => s.musicFolders);
  const downloadBackend = useSettingsStore((s) => s.downloadBackend ?? 'youtube');
  const soundcloudRipsFormat = useSettingsStore((s) => s.soundcloudRipsFormat ?? 'mp3');
  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const preview = usePlayerStore((s) => s.preview);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const activeDownload = useMusicDownload((s) => s.active);
  const activeAlbumDownload = useAlbumDownload((s) => s.active);
  const previewVideoId = useMusicPreview((s) => s.videoId);

  const [externalResults, setExternalResults] = useState<MusicSearchResult[]>([]);
  const [externalLoading, setExternalLoading] = useState(false);
  const [externalError, setExternalError] = useState<string | null>(null);
  const [externalAlbums, setExternalAlbums] = useState<ExternalAlbumSearchResult[]>([]);
  const [externalAlbumsLoading, setExternalAlbumsLoading] = useState(false);
  const [externalAlbumsError, setExternalAlbumsError] = useState<string | null>(null);
  const [selectedExternalAlbum, setSelectedExternalAlbum] = useState<ExternalAlbumSearchResult | null>(
    null,
  );
  const [externalAttempt, setExternalAttempt] = useState(0);
  const searchSeq = useRef(0);
  const albumSearchSeq = useRef(0);

  const trimmed = query.trim();
  const searching = trimmed.length > 0 || quickFilter !== 'none';
  const showExternal =
    isTauri() && trimmed.length >= 2 && (filter === 'all' || filter === 'youtube' || filter === 'tracks');
  const showExternalAlbums =
    isTauri() && trimmed.length >= 2 && (filter === 'all' || filter === 'albums');

  useEffect(() => {
    const seq = ++searchSeq.current;
    if (!showExternal) {
      setExternalLoading(false);
      if (trimmed.length < 2) {
        setExternalResults([]);
        setExternalError(null);
      }
      return;
    }

    setExternalLoading(true);
    setExternalError(null);
    const delay = externalAttempt > 0 ? 0 : 350;
    const timer = window.setTimeout(() => {
      void runYtDlpSearch(trimmed)
        .then((results) => {
          if (searchSeq.current !== seq) return;
          setExternalResults(results);
          setExternalError(null);
        })
        .catch((error) => {
          if (searchSeq.current !== seq) return;
          setExternalResults([]);
          setExternalError(
            error instanceof Error ? error.message : 'Не удалось выполнить поиск в сети',
          );
        })
        .finally(() => {
          if (searchSeq.current === seq) {
            setExternalLoading(false);
          }
        });
    }, delay);

    return () => window.clearTimeout(timer);
  }, [trimmed, showExternal, externalAttempt]);

  useEffect(() => {
    const seq = ++albumSearchSeq.current;
    if (!showExternalAlbums) {
      setExternalAlbumsLoading(false);
      if (trimmed.length < 2) {
        setExternalAlbums([]);
        setExternalAlbumsError(null);
      }
      return;
    }

    setExternalAlbumsLoading(true);
    setExternalAlbumsError(null);
    const delay = externalAttempt > 0 ? 0 : 350;
    const timer = window.setTimeout(() => {
      void searchExternalAlbums(trimmed)
        .then((results) => {
          if (albumSearchSeq.current !== seq) return;
          setExternalAlbums(results);
          setExternalAlbumsError(null);
        })
        .catch((error) => {
          if (albumSearchSeq.current !== seq) return;
          setExternalAlbums([]);
          setExternalAlbumsError(
            error instanceof Error ? error.message : 'Не удалось найти альбомы в сети',
          );
        })
        .finally(() => {
          if (albumSearchSeq.current === seq) {
            setExternalAlbumsLoading(false);
          }
        });
    }, delay);

    return () => window.clearTimeout(timer);
  }, [trimmed, showExternalAlbums, externalAttempt]);

  const externalIds = useMemo(
    () => (showExternal ? externalResults.map((item) => item.id) : []),
    [showExternal, externalResults],
  );
  const externalTracks = useExternalTracks(externalIds)?.data;

  const { tracks } = useTrackPages(
    { sort: quickFilter === 'recent' ? 'added' : 'name', text: trimmed },
    searching && (filter === 'all' || filter === 'tracks'),
  );
  const albums = useCollections('album', trimmed, searching && (filter === 'all' || filter === 'albums'))?.data ?? [];
  const artists = useCollections('artist', trimmed, searching && (filter === 'all' || filter === 'artists'))?.data ?? [];
  const playlists = useCollections('playlist', trimmed, searching && (filter === 'all' || filter === 'playlists'))?.data ?? [];

  const filteredTracks =
    quickFilter === 'lossless'
      ? tracks.filter((t) => /\.(flac|wav|alac|aiff)$/i.test(t.path))
      : tracks;

  const commitQuery = (q: string) => {
    const clean = q.trim();
    if (clean) addSearchHistory({ query: clean });
  };

  const removeHistoryItem = (idx: number) => {
    useSearchHistory.setState((state) => ({
      entries: state.entries.filter((_, i) => i !== idx),
    }));
  };

  const clearHistory = () => {
    useSearchHistory.setState({ entries: [] });
  };

  return (
    <div className="flex flex-col gap-[12px] px-[12px] pb-[16px]">
      <CollapsibleHeader>
        <SearchBar
          value={query}
          onChange={(v) => {
            setQuery(v);
            setExternalAttempt(0);
            if (!v.trim()) setQuickFilter('none');
          }}
          placeholder="Поиск треков, альбомов и YouTube..."
          autoFocus
          onSubmit={() => {
            commitQuery(query);
            if (trimmed.length >= 2) {
              setExternalAttempt((n) => n + 1);
            }
          }}
        />
      </CollapsibleHeader>

      {!searching ? (
        <>
          {historyEntries.length > 0 && (
            <section className="flex flex-col gap-[8px]">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium text-yap-muted">Недавние запросы</span>
                <button
                  type="button"
                  onClick={clearHistory}
                  className="text-[12px] font-medium text-yap-accent-light hover:text-yap-focus"
                >
                  Очистить
                </button>
              </div>
              <div className="flex flex-col gap-[2px] rounded-[14px] border border-yap-border bg-yap-surface p-[4px]">
                {historyEntries.map((entry, idx) => (
                  <div
                    key={`${entry.query}-${idx}`}
                    className="flex h-[42px] items-center justify-between gap-[10px] rounded-[10px] px-[10px] hover:bg-yap-hover"
                  >
                    <button
                      type="button"
                      onClick={() => setQuery(entry.query)}
                      className="flex min-w-0 flex-1 items-center gap-[10px] text-left"
                    >
                      <IconClock size={16} className="flex-none text-yap-muted" />
                      <span className="truncate text-[14px] text-yap-text">{entry.query}</span>
                    </button>
                    <button
                      type="button"
                      aria-label="Удалить запрос"
                      onClick={() => removeHistoryItem(idx)}
                      className="flex h-[26px] w-[26px] flex-none items-center justify-center rounded-full text-yap-muted hover:bg-yap-elevated hover:text-yap-text"
                    >
                      <IconX size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="flex flex-col gap-[8px]">
            <span className="text-[13px] font-medium text-yap-muted">Быстрые фильтры</span>

            <button
              type="button"
              onClick={() => setQuickFilter('lossless')}
              className="flex items-center gap-[12px] rounded-[14px] border border-yap-border bg-yap-surface p-[12px] text-left transition-colors hover:bg-yap-hover"
            >
              <div className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[10px] bg-yap-active-row text-yap-accent-light">
                <IconTrack size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[14px] font-medium text-yap-text">
                  Только Lossless (FLAC / WAV)
                </p>
                <p className="m-0 text-[12px] text-yap-muted">
                  Фильтр аудиофильских файлов в медиатеке
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setQuickFilter('recent')}
              className="flex items-center gap-[12px] rounded-[14px] border border-yap-border bg-yap-surface p-[12px] text-left transition-colors hover:bg-yap-hover"
            >
              <div className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[10px] bg-yap-active-row text-yap-accent-light">
                <IconCalendar size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[14px] font-medium text-yap-text">Недавно добавленные</p>
                <p className="m-0 text-[12px] text-yap-muted">Последние треки в вашей библиотеке</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => void navigate({ to: '/settings' })}
              className="flex items-center gap-[12px] rounded-[14px] border border-yap-border bg-yap-surface p-[12px] text-left transition-colors hover:bg-yap-hover"
            >
              <div className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-[10px] bg-yap-active-row text-yap-accent-light">
                <IconFolder size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[14px] font-medium text-yap-text">Просмотр по папкам</p>
                <p className="m-0 text-[12px] text-yap-muted">
                  Подключено папок: {musicFolders.length}
                </p>
              </div>
            </button>
          </section>
        </>
      ) : (
        <>
          <div className="flex gap-[6px] overflow-x-auto pb-[2px] [scrollbar-width:none]">
            {FILTER_TABS.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`h-[32px] flex-none rounded-full px-[14px] text-[13px] font-medium transition-colors ${
                    active
                      ? 'bg-yap-accent text-white'
                      : 'border border-yap-border bg-yap-surface text-yap-muted hover:text-yap-text'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {(filter === 'all' || filter === 'artists') && artists.length > 0 && (
            <section className="flex flex-col gap-[6px]">
              <span className="text-[13px] font-medium text-yap-muted">Исполнители</span>
              {artists.slice(0, filter === 'all' ? 3 : 30).map((artist) => (
                <button
                  key={artist.id}
                  type="button"
                  onClick={() =>
                    void navigate({ to: '/artists/$artistId', params: { artistId: artist.id } })
                  }
                  className="flex h-[56px] items-center gap-[12px] rounded-[12px] bg-yap-surface px-[10px] text-left hover:bg-yap-hover"
                >
                  <TrackArtwork
                    path={artist.coverPath}
                    kind="artist"
                    active
                    size={40}
                    iconSize={20}
                    rounded="rounded-full"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[14px] font-medium text-yap-text">
                      {artist.name}
                    </p>
                    <p className="m-0 truncate text-[12px] text-yap-muted">
                      Исполнитель · {formatTrackCount(artist.trackCount)}
                    </p>
                  </div>
                </button>
              ))}
            </section>
          )}

          {(filter === 'all' || filter === 'tracks') && filteredTracks.length > 0 && (
            <section className="flex flex-col gap-[6px]">
              <span className="text-[13px] font-medium text-yap-muted">Треки в медиатеке</span>
              <div className="flex flex-col gap-[4px]">
                {filteredTracks.slice(0, filter === 'all' ? 6 : 50).map((track) => (
                  <TrackRow
                    key={track.path}
                    track={track}
                    active={currentTrackPath === track.path}
                    onClick={() => {
                      commitQuery(query);
                      playTrack(track, filteredTracks);
                    }}
                  />
                ))}
              </div>
            </section>
          )}

          {(filter === 'all' || filter === 'albums') && albums.length > 0 && (
            <section className="flex flex-col gap-[6px]">
              <span className="text-[13px] font-medium text-yap-muted">Альбомы</span>
              {albums.slice(0, filter === 'all' ? 4 : 30).map((album) => (
                <button
                  key={album.id}
                  type="button"
                  onClick={() =>
                    void navigate({ to: '/albums/$albumId', params: { albumId: album.id } })
                  }
                  className="flex h-[54px] items-center gap-[10px] rounded-[12px] bg-yap-surface px-[10px] text-left hover:bg-yap-hover"
                >
                  <TrackArtwork path={album.coverPath} kind="album" size={38} iconSize={18} />
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[14px] font-normal text-yap-text">
                      {album.name}
                    </p>
                    <p className="m-0 truncate text-[12px] text-yap-muted">
                      {[album.subtitle, album.year, formatTrackCount(album.trackCount)]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </button>
              ))}
            </section>
          )}

          {showExternalAlbums && (
            <section className="flex flex-col gap-[6px]">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium text-yap-muted">Альбомы в сети</span>
                {externalAlbumsLoading && <span className="kit-spinner !h-[14px] !w-[14px]" />}
              </div>
              {externalAlbumsError ? (
                <div className="flex items-center justify-between gap-[10px] rounded-[12px] border border-yap-border bg-yap-surface px-[12px] py-[10px]">
                  <span className="text-[12px] text-yap-muted">{externalAlbumsError}</span>
                  <button
                    type="button"
                    onClick={() => setExternalAttempt((n) => n + 1)}
                    className="flex h-[30px] flex-none items-center gap-[5px] rounded-[8px] border border-yap-border bg-yap-surface-alt px-[10px] text-[12px] text-yap-text"
                  >
                    <IconRefresh size={13} />
                    <span>Повторить</span>
                  </button>
                </div>
              ) : externalAlbums.length > 0 ? (
                <div className="flex flex-col gap-[6px]">
                  {externalAlbums.slice(0, filter === 'all' ? 6 : 24).map((album) => {
                    const key = albumReleaseKey(album.reference);
                    const isDownloading = activeAlbumDownload?.releaseKey === key;
                    const kindText = album.kind === 'ep' ? 'EP' : album.kind === 'single' ? 'Сингл' : null;
                    const yearText = album.date?.slice(0, 4) ?? null;
                    const countText =
                      album.trackCount && album.trackCount > 0
                        ? formatTrackCount(album.trackCount)
                        : null;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSelectedExternalAlbum(album)}
                        className="flex items-center gap-[10px] rounded-[12px] border border-yap-border bg-yap-surface px-[10px] py-[8px] text-left hover:bg-yap-hover"
                      >
                        <div className="flex h-[44px] w-[44px] flex-none items-center justify-center overflow-hidden rounded-[8px] bg-yap-surface-alt text-yap-muted">
                          {album.artwork ? (
                            <img
                              src={album.artwork}
                              alt={album.title}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <IconAlbum size={20} />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="m-0 truncate text-[14px] font-medium text-yap-text">
                            {album.title}
                          </p>
                          <p className="m-0 truncate text-[12px] text-yap-muted">
                            {[album.artist, kindText, yearText, countText]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                        {isDownloading ? (
                          <div className="flex flex-none items-center gap-[6px] text-[11px] font-medium text-yap-accent">
                            <span className="kit-spinner !h-[14px] !w-[14px]" />
                            <span>
                              {activeAlbumDownload.completed}/{activeAlbumDownload.total}
                            </span>
                          </div>
                        ) : (
                          <IconChevronRight size={16} className="flex-none text-yap-muted" />
                        )}
                      </button>
                    );
                  })}
                </div>
              ) : !externalAlbumsLoading && filter === 'albums' && albums.length === 0 ? (
                <div className="rounded-[14px] border border-yap-border bg-yap-surface p-[20px] text-center">
                  <p className="m-0 text-[13px] text-yap-muted">Альбомы не найдены</p>
                </div>
              ) : null}
            </section>
          )}

          {(filter === 'all' || filter === 'playlists') && playlists.length > 0 && (
            <section className="flex flex-col gap-[6px]">
              <span className="text-[13px] font-medium text-yap-muted">Плейлисты</span>
              {playlists.slice(0, filter === 'all' ? 4 : 30).map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() =>
                    void navigate({ to: '/playlists/$playlistId', params: { playlistId: pl.id } })
                  }
                  className="flex h-[54px] items-center gap-[10px] rounded-[12px] bg-yap-surface px-[10px] text-left hover:bg-yap-hover"
                >
                  <TrackArtwork path={pl.coverPath} kind="playlist" size={38} iconSize={18} />
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[14px] font-normal text-yap-text">{pl.name}</p>
                    <p className="m-0 truncate text-[12px] text-yap-muted">
                      {formatTrackCount(pl.trackCount)}
                    </p>
                  </div>
                </button>
              ))}
            </section>
          )}

          {showExternal && (
            <section className="flex flex-col gap-[6px]">
              <div className="flex items-center justify-between gap-[8px]">
                <span className="text-[13px] font-medium text-yap-muted">
                  YouTube ·{' '}
                  {downloadBackend === 'soundcloudrips'
                    ? `SoundCloudRips (${soundcloudRipsFormat.toUpperCase()})`
                    : 'Прямое аудио'}
                </span>
                {externalLoading && (
                  <span
                    aria-label="Поиск в сети"
                    className="h-[14px] w-[14px] animate-spin rounded-full border-2 border-yap-border-strong border-t-yap-accent"
                  />
                )}
              </div>

              {externalError ? (
                <div className="flex items-center justify-between gap-[10px] rounded-[12px] border border-yap-border bg-yap-surface p-[12px]">
                  <p className="m-0 min-w-0 flex-1 text-[13px] text-yap-muted">{externalError}</p>
                  <button
                    type="button"
                    onClick={() => setExternalAttempt((n) => n + 1)}
                    className="flex h-[32px] flex-none items-center gap-[5px] rounded-[8px] bg-yap-surface-alt px-[10px] text-[12px] font-medium text-yap-text"
                  >
                    <IconRefresh size={14} />
                    <span>Повтор</span>
                  </button>
                </div>
              ) : externalResults.length > 0 ? (
                <div className="flex flex-col gap-[6px]">
                  {externalResults
                    .slice(0, filter === 'all' ? 8 : externalResults.length)
                    .map((item) => {
                      const existing = externalTracks?.[item.id];
                      const downloading =
                        activeDownload?.videoId === item.id ? activeDownload.progress : undefined;
                      return (
                        <ExternalResultRow
                          key={item.id}
                          result={item}
                          existing={existing}
                          downloading={downloading}
                          preview={preview}
                          isPreviewTarget={previewVideoId === item.id}
                          busy={activeDownload !== null}
                          onSelect={() => {
                            commitQuery(query);
                            if (existing) {
                              playTrack(existing, [existing]);
                            } else {
                              void downloadAndPlayMusic(item);
                            }
                          }}
                          onCancel={() => void cancelMusicDownload()}
                          onPreview={() => {
                            commitQuery(query);
                            void toggleExternalPreview(item);
                          }}
                          onPreviewSeek={(pos) => {
                            if (preview) seekPreview(preview.id, pos);
                          }}
                        />
                      );
                    })}
                </div>
              ) : !externalLoading ? (
                filter === 'youtube' ? (
                  <div className="rounded-[14px] border border-yap-border bg-yap-surface p-[20px] text-center">
                    <p className="m-0 text-[13px] text-yap-muted">В сети ничего не найдено</p>
                  </div>
                ) : null
              ) : null}
            </section>
          )}

          {filteredTracks.length === 0 &&
            albums.length === 0 &&
            artists.length === 0 &&
            playlists.length === 0 &&
            !showExternal &&
            !showExternalAlbums && (
              <div className="rounded-[14px] border border-yap-border bg-yap-surface p-[24px] text-center">
                <p className="m-0 text-[14px] text-yap-muted">Ничего не найдено</p>
              </div>
            )}
        </>
      )}

      <ExternalAlbumSheet
        album={selectedExternalAlbum}
        onClose={() => setSelectedExternalAlbum(null)}
      />
    </div>
  );
}
