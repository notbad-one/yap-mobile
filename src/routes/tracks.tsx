import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import { CollapsibleHeader } from '@/components/CollapsibleHeader';
import { SearchBar } from '@/components/SearchBar';
import { SortDropdown, type SortOption } from '@/components/SortDropdown';
import { TrackRow } from '@/components/TrackRow';
import { VirtualList } from '@/components/VirtualList';
import { useCatalogRevision, useTrackPages } from '@/hooks/useLibrary';
import { usePlayerStore } from '@/stores/playerStore';
import { useTrackViewStore, type TrackSort } from '@/stores/trackViewStore';
import { isTauri } from '@/utils/isTauri';

export const Route = createFileRoute('/tracks')({
  component: TracksPage,
});

const TRACK_SORT_OPTIONS: SortOption<TrackSort>[] = [
  { value: 'added', label: 'По дате добавления' },
  { value: 'name', label: 'По названию' },
  { value: 'artist', label: 'По исполнителю' },
  { value: 'duration', label: 'По длительности' },
];

function formatTrackCount(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} трек`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} трека`;
  return `${count} треков`;
}

function TracksPage() {
  const navigate = useNavigate();
  const sort = useTrackViewStore((s) => s.sort);
  const setSort = useTrackViewStore((s) => s.setSort);
  const descending = useTrackViewStore((s) => s.tracksDescending);
  const toggleDescending = useTrackViewStore((s) => s.toggleTracksDescending);
  const revision = useCatalogRevision((s) => s.revision);
  const [searchText, setSearchText] = useState('');
  const [totalCatalogTracks, setTotalCatalogTracks] = useState<number | null>(null);

  const activeSort: TrackSort =
    sort === 'name' || sort === 'artist' || sort === 'duration' || sort === 'added'
      ? sort
      : 'added';

  const { tracks, hasMore, loading, loadingMore, loadMore } = useTrackPages({
    sort: activeSort,
    text: searchText,
  });

  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const playTrack = usePlayerStore((s) => s.playTrack);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadMoreRef = useRef(loadMore);
  loadMoreRef.current = loadMore;

  useEffect(() => {
    if (!isTauri() || searchText.trim()) {
      setTotalCatalogTracks(null);
      return;
    }
    let active = true;
    void invoke<{ trackCount: number }>('library_catalog_status')
      .then((status) => {
        if (active) setTotalCatalogTracks(status.trackCount);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [revision, searchText]);

  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || !hasMore || loadingMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMoreRef.current();
        }
      },
      { rootMargin: '600px' },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loadingMore, tracks.length]);

  const displayTracks = descending ? tracks : [...tracks].reverse();
  const countToShow =
    !searchText.trim() && totalCatalogTracks !== null
      ? Math.max(totalCatalogTracks, displayTracks.length)
      : displayTracks.length;

  return (
    <div className="flex flex-col gap-[8px] px-[12px] pb-[10px]">
      <CollapsibleHeader>
        <SearchBar
          value={searchText}
          onChange={setSearchText}
          placeholder="Поиск по скачанным трекам..."
          onFocus={() => {
            if (!searchText) void navigate({ to: '/search' });
          }}
        />

        <SortDropdown
          countLabel={formatTrackCount(countToShow)}
          value={activeSort}
          options={TRACK_SORT_OPTIONS}
          onChange={(next) => setSort(next)}
          descending={descending}
          onToggleDirection={toggleDescending}
        />
      </CollapsibleHeader>

      {loading && displayTracks.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-[8px] py-[48px] text-yap-muted">
          <span className="kit-spinner text-[22px]" />
          <span className="text-[13px]">Загрузка треков...</span>
        </div>
      ) : displayTracks.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-[10px] rounded-[14px] border border-yap-border bg-yap-surface p-[24px] text-center">
          <p className="m-0 text-[15px] font-medium text-yap-text">Треки не найдены</p>
          <p className="m-0 text-[13px] text-yap-muted">
            Добавьте папку с музыкой в настройках, чтобы увидеть свою медиатеку
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-[4px]">
          <VirtualList
            items={displayTracks}
            rowHeight={80}
            gap={6}
            getKey={(track) => track.path}
            renderItem={(track) => (
              <TrackRow
                track={track}
                active={currentTrackPath === track.path}
                lazyCover={false}
                onClick={() => playTrack(track, displayTracks)}
              />
            )}
          />
          {hasMore && <div ref={sentinelRef} className="h-[24px]" />}
          {loadingMore && (
            <div className="flex items-center justify-center gap-[8px] py-[10px] text-[12px] text-yap-muted">
              <span className="kit-spinner" />
              <span>Загружаем ещё треки...</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
