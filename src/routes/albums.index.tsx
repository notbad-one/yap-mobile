import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMemo, useState } from 'preact/hooks';
import { SearchBar } from '@/components/SearchBar';
import { SortDropdown, type SortOption } from '@/components/SortDropdown';
import { TrackArtwork } from '@/components/TrackArtwork';
import { useCollections } from '@/hooks/useLibrary';
import { useTrackViewStore } from '@/stores/trackViewStore';
import { catalogNames, formatTrackCount } from '@/utils/collections';

export const Route = createFileRoute('/albums/')({
  component: AlbumsPage,
});

type AlbumSort = 'added' | 'name' | 'artist' | 'releaseYear';

const ALBUM_SORT_OPTIONS: SortOption<AlbumSort>[] = [
  { value: 'added', label: 'По дате добавления' },
  { value: 'name', label: 'По названию' },
  { value: 'artist', label: 'По исполнителю' },
  { value: 'releaseYear', label: 'По году' },
];

function formatAlbumCount(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} альбом`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} альбома`;
  return `${count} альбомов`;
}

function AlbumsPage() {
  const navigate = useNavigate();
  const layout = useTrackViewStore((s) => s.layout);
  const setLayout = useTrackViewStore((s) => s.setLayout);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<AlbumSort>('added');
  const [descending, setDescending] = useState(true);

  const result = useCollections('album', search);
  const albums = result?.data ?? [];

  const sorted = useMemo(() => {
    const items = [...albums];
    items.sort((a, b) => {
      let cmp = 0;
      if (sort === 'name') cmp = catalogNames.compare(a.name, b.name);
      else if (sort === 'artist') cmp = catalogNames.compare(a.subtitle ?? '', b.subtitle ?? '');
      else if (sort === 'releaseYear') cmp = (a.year ?? 0) - (b.year ?? 0);
      else cmp = (a.addedAt ?? 0) - (b.addedAt ?? 0);
      return descending ? -cmp : cmp;
    });
    return items;
  }, [albums, sort, descending]);

  return (
    <div className="flex flex-col gap-[8px] px-[12px] pb-[12px] pt-[4px]">
      <SearchBar
        value={search}
        onChange={setSearch}
        placeholder="Поиск по альбомам..."
        layout={layout}
        onToggleLayout={() => setLayout(layout === 'list' ? 'grid' : 'list')}
      />

      <SortDropdown
        countLabel={formatAlbumCount(sorted.length)}
        value={sort}
        options={ALBUM_SORT_OPTIONS}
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
          <p className="m-0 text-[14px] text-[#a1a1aa]">Альбомы не найдены</p>
        </div>
      ) : layout === 'grid' ? (
        <div className="grid grid-cols-2 gap-[8px]">
          {sorted.map((album, index) => (
            <button
              key={album.id}
              type="button"
              onClick={() => void navigate({ to: '/albums/$albumId', params: { albumId: album.id } })}
              className="yap-grid-card flex flex-col overflow-hidden rounded-[14px] bg-[#101012] text-left hover:bg-[#1c1c1f] active:scale-[0.985]"
            >
              <div className="aspect-square w-full">
                <TrackArtwork
                  path={album.coverPath}
                  kind="album"
                  active={index === 0}
                  size={175}
                  iconSize={40}
                  rounded="rounded-none"
                  className={`!h-full !w-full ${index === 0 ? '!bg-[#14182b]' : '!bg-[#18181d]'}`}
                />
              </div>
              <div className="flex flex-col gap-[2px] px-[12px] py-[10px]">
                <p className="m-0 truncate text-[15px] font-medium leading-[1.21] text-[#fafafa]">
                  {album.name}
                </p>
                <p className="m-0 truncate text-[12px] font-normal leading-[1.21] text-[#a1a1aa]">
                  {[album.subtitle, album.year].filter(Boolean).join(' · ') ||
                    formatTrackCount(album.trackCount)}
                </p>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-[4px]">
          {sorted.map((album, index) => (
            <button
              key={album.id}
              type="button"
              onClick={() => void navigate({ to: '/albums/$albumId', params: { albumId: album.id } })}
              className="yap-list-item flex h-[56px] w-full items-center gap-[12px] rounded-[12px] bg-[#101012] px-[10px] py-[8px] text-left hover:bg-[#1c1c1f] active:scale-[0.985]"
            >
              <TrackArtwork
                path={album.coverPath}
                kind="album"
                active={index === 0}
                size={40}
                iconSize={20}
                rounded="rounded-[8px]"
                className={index === 0 ? '!bg-[#14182b]' : '!bg-[#18181d]'}
              />
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[15px] font-medium leading-[1.21] text-[#fafafa]">
                  {album.name}
                </p>
                <p className="m-0 mt-[2px] truncate text-[12px] leading-[1.21] text-[#a1a1aa]">
                  {[album.subtitle, album.year].filter(Boolean).join(' · ')}
                </p>
              </div>
              <span className="flex-none text-[12px] text-[#a1a1aa]">
                {formatTrackCount(album.trackCount)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
