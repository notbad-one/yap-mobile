import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useState } from 'preact/hooks';
import {
  IconCalendar,
  IconClock,
  IconFolder,
  IconTrack,
  IconX,
} from '@/components/Icons';
import { SearchBar } from '@/components/SearchBar';
import { TrackArtwork } from '@/components/TrackArtwork';
import { TrackRow } from '@/components/TrackRow';
import { useCollections, useTrackPages } from '@/hooks/useLibrary';
import { usePlayerStore } from '@/stores/playerStore';
import { addSearchHistory, useSearchHistory } from '@/stores/searchHistory';
import { useSettingsStore } from '@/stores/settingsStore';
import { formatTrackCount } from '@/utils/collections';

export const Route = createFileRoute('/search')({
  component: SearchPage,
});

type FilterTab = 'all' | 'tracks' | 'albums' | 'artists' | 'playlists';

const FILTER_TABS: { id: FilterTab; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'tracks', label: 'Треки' },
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
  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const playTrack = usePlayerStore((s) => s.playTrack);

  const trimmed = query.trim();
  const searching = trimmed.length > 0 || quickFilter !== 'none';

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
    <div className="flex flex-col gap-[12px] px-[12px] pb-[16px] pt-[4px]">
      <SearchBar
        value={query}
        onChange={(v) => {
          setQuery(v);
          if (!v.trim()) setQuickFilter('none');
        }}
        placeholder="Поиск по локальной медиатеке..."
        autoFocus
        onSubmit={() => commitQuery(query)}
      />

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

          {filteredTracks.length === 0 &&
            albums.length === 0 &&
            artists.length === 0 &&
            playlists.length === 0 && (
              <div className="rounded-[14px] border border-yap-border bg-yap-surface p-[24px] text-center">
                <p className="m-0 text-[14px] text-yap-muted">Ничего не найдено</p>
              </div>
            )}
        </>
      )}
    </div>
  );
}
