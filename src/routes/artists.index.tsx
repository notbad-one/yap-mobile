import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMemo, useState } from 'preact/hooks';
import { SearchBar } from '@/components/SearchBar';
import { SortDropdown, type SortOption } from '@/components/SortDropdown';
import { TrackArtwork } from '@/components/TrackArtwork';
import { VirtualList } from '@/components/VirtualList';
import { useCollections } from '@/hooks/useLibrary';
import { useTrackViewStore } from '@/stores/trackViewStore';
import { catalogNames, formatTrackCount } from '@/utils/collections';

export const Route = createFileRoute('/artists/')({
  component: ArtistsPage,
});

type ArtistSort = 'name' | 'tracks';

const ARTIST_SORT_OPTIONS: SortOption<ArtistSort>[] = [
  { value: 'name', label: 'По имени' },
  { value: 'tracks', label: 'По числу треков' },
];

function formatArtistCount(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} исполнитель`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} исполнителя`;
  return `${count} исполнителей`;
}

function formatAlbumCount(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} альбом`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} альбома`;
  return `${count} альбомов`;
}

function ArtistsPage() {
  const navigate = useNavigate();
  const layout = useTrackViewStore((s) => s.layout);
  const setLayout = useTrackViewStore((s) => s.setLayout);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<ArtistSort>('name');
  const [descending, setDescending] = useState(false);

  const result = useCollections('artist', search);
  const albumsResult = useCollections('album');
  const artists = result?.data ?? [];

  const albumCountByArtist = useMemo(() => {
    const counts = new Map<string, number>();
    for (const album of albumsResult?.data ?? []) {
      const names = new Set<string>();
      if (album.subtitle) names.add(album.subtitle.trim().toLowerCase());
      for (const a of album.artists ?? []) {
        if (a.trim()) names.add(a.trim().toLowerCase());
      }
      for (const key of names) {
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return counts;
  }, [albumsResult?.data]);

  const artistSubtitle = (name: string, trackCount: number) => {
    const albumCount = albumCountByArtist.get(name.trim().toLowerCase()) ?? 0;
    return albumCount > 0
      ? `${formatAlbumCount(albumCount)} · ${formatTrackCount(trackCount)}`
      : formatTrackCount(trackCount);
  };

  const sorted = useMemo(() => {
    const items = [...artists];
    items.sort((a, b) => {
      const cmp =
        sort === 'tracks'
          ? a.trackCount - b.trackCount
          : catalogNames.compare(a.name, b.name);
      return descending ? -cmp : cmp;
    });
    return items;
  }, [artists, sort, descending]);

  return (
    <div className="flex flex-col gap-[8px] px-[12px] pb-[12px] pt-[4px]">
      <SearchBar
        value={search}
        onChange={setSearch}
        placeholder="Поиск по исполнителям..."
        layout={layout}
        onToggleLayout={() => setLayout(layout === 'list' ? 'grid' : 'list')}
      />

      <SortDropdown
        countLabel={formatArtistCount(sorted.length)}
        value={sort}
        options={ARTIST_SORT_OPTIONS}
        onChange={setSort}
        descending={descending}
        onToggleDirection={() => setDescending((prev) => !prev)}
      />

      {!result ? (
        <div className="flex justify-center py-[48px] text-[#a1a1aa]">
          <span className="kit-spinner text-[22px]" />
        </div>
      ) : sorted.length === 0 ? (
        <div className="rounded-[14px] border border-[#1c1c1f] bg-[#101012] p-[24px] text-center">
          <p className="m-0 text-[14px] text-[#a1a1aa]">Исполнители не найдены</p>
        </div>
      ) : layout === 'grid' ? (
        <VirtualList
          items={sorted}
          columns={2}
          gap={8}
          rowHeight={(w) => 30 + 10 + Math.min(136, Math.max(60, Math.floor((w - 8) / 2) - 28)) + 38}
          listClassName="grid grid-cols-2 gap-[8px]"
          getKey={(artist) => artist.id}
          renderItem={(artist, index) => {
            const active = index === 0;
            return (
              <button
                type="button"
                onClick={() =>
                  void navigate({ to: '/artists/$artistId', params: { artistId: artist.id } })
                }
                className="yap-grid-card flex w-full flex-col items-center justify-center gap-[10px] rounded-[14px] border border-[#1c1c20] bg-[#101012] px-[14px] pb-[14px] pt-[16px] text-center hover:bg-[#1c1c1f] active:opacity-80"
              >
                <div
                  className={`flex aspect-square w-full max-w-[136px] items-center justify-center overflow-hidden rounded-full border ${
                    active
                      ? 'border-[#2f4bbe]/45 bg-[#14182b]'
                      : 'border-[#27272c] bg-[#1c1c20]'
                  }`}
                >
                  <TrackArtwork
                    path={artist.coverPath}
                    kind="artist"
                    active={active}
                    size={136}
                    iconSize={46}
                    rounded="rounded-full"
                    lazy={false}
                    className={`!h-full !w-full ${active ? '!bg-[#14182b]' : '!bg-[#1c1c20]'}`}
                  />
                </div>
                <div className="flex h-[38px] w-full min-w-0 flex-col justify-center gap-[3px]">
                  <p className="m-0 truncate text-[14px] font-medium leading-[1.21] text-[#fafafa]">
                    {artist.name}
                  </p>
                  <p className="m-0 truncate text-[11px] font-normal leading-[1.21] text-[#a1a1aa]">
                    {artistSubtitle(artist.name, artist.trackCount)}
                  </p>
                </div>
              </button>
            );
          }}
        />
      ) : (
        <VirtualList
          items={sorted}
          rowHeight={58}
          gap={4}
          getKey={(artist) => artist.id}
          renderItem={(artist, index) => {
            const active = index === 0;
            return (
              <button
                type="button"
                onClick={() =>
                  void navigate({ to: '/artists/$artistId', params: { artistId: artist.id } })
                }
                className="yap-list-item flex h-[58px] w-full items-center gap-[12px] rounded-[12px] bg-[#101012] px-[10px] py-[8px] text-left hover:bg-[#1c1c1f] active:opacity-80"
              >
                <div
                  className={`flex h-[40px] w-[40px] flex-none items-center justify-center overflow-hidden rounded-full border ${
                    active
                      ? 'border-[#2f4bbe]/45 bg-[#14182b]'
                      : 'border-[#27272c] bg-[#1c1c20]'
                  }`}
                >
                  <TrackArtwork
                    path={artist.coverPath}
                    kind="artist"
                    active={active}
                    size={40}
                    iconSize={18}
                    rounded="rounded-full"
                    lazy={false}
                    className={`!h-full !w-full ${active ? '!bg-[#14182b]' : '!bg-[#1c1c20]'}`}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[15px] font-medium leading-[1.21] text-[#fafafa]">
                    {artist.name}
                  </p>
                  <p className="m-0 mt-[2px] truncate text-[12px] leading-[1.21] text-[#a1a1aa]">
                    {artistSubtitle(artist.name, artist.trackCount)}
                  </p>
                </div>
                <span className="flex-none text-[12px] text-[#a1a1aa]">
                  {artist.trackCount} тр.
                </span>
              </button>
            );
          }}
        />
      )}
    </div>
  );
}
