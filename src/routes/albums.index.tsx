import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { useMemo, useState } from 'preact/hooks';
import { CollapsibleHeader } from '@/components/CollapsibleHeader';
import { IconChevronLeft } from '@/components/Icons';
import { SearchBar } from '@/components/SearchBar';
import { SortDropdown, type SortOption } from '@/components/SortDropdown';
import { TrackArtwork } from '@/components/TrackArtwork';
import { VirtualList } from '@/components/VirtualList';
import { useCollections } from '@/hooks/useLibrary';
import { useTrackViewStore } from '@/stores/trackViewStore';
import { catalogNames, formatTrackCount } from '@/utils/collections';

export const Route = createFileRoute('/albums/')({
  validateSearch: (search: Record<string, unknown>): { artist?: string } => ({
    artist: typeof search.artist === 'string' && search.artist.trim() ? search.artist : undefined,
  }),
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
  const { artist: artistFilter } = Route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const layout = useTrackViewStore((s) => s.layout);
  const setLayout = useTrackViewStore((s) => s.setLayout);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<AlbumSort>('added');
  const [descending, setDescending] = useState(true);

  const result = useCollections('album', search);
  const albums = result?.data ?? [];

  const sorted = useMemo(() => {
    const artistLower = artistFilter?.trim().toLowerCase();
    const filtered = artistLower
      ? albums.filter(
          (a) =>
            a.subtitle?.toLowerCase() === artistLower ||
            a.artists?.some((name) => name.toLowerCase() === artistLower),
        )
      : albums;
    const items = [...filtered];
    items.sort((a, b) => {
      let cmp = 0;
      if (sort === 'name') cmp = catalogNames.compare(a.name, b.name);
      else if (sort === 'artist') cmp = catalogNames.compare(a.subtitle ?? '', b.subtitle ?? '');
      else if (sort === 'releaseYear') cmp = (a.year ?? 0) - (b.year ?? 0);
      else cmp = (a.addedAt ?? 0) - (b.addedAt ?? 0);
      return descending ? -cmp : cmp;
    });
    return items;
  }, [albums, artistFilter, sort, descending]);

  return (
    <div className="flex flex-col gap-[8px] px-[12px] pb-[12px]">
      <CollapsibleHeader>
        {artistFilter && (
          <div className="flex items-center justify-between gap-[8px] pb-[2px]">
            <div className="flex min-w-0 items-center gap-[8px]">
              <button
                type="button"
                aria-label="Назад"
                onClick={() => router.history.back()}
                className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-full bg-yap-surface text-yap-text hover:bg-yap-hover"
              >
                <IconChevronLeft size={18} />
              </button>
              <p className="m-0 truncate text-[16px] font-medium text-yap-text">
                Альбомы · {artistFilter}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void navigate({ to: '/albums', search: {} })}
              className="flex-none rounded-full bg-yap-window px-[10px] py-[6px] text-[12px] text-yap-muted hover:text-yap-text"
            >
              Все в каталоге
            </button>
          </div>
        )}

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
      </CollapsibleHeader>

      {!result ? (
        <div className="flex justify-center py-[48px] text-yap-muted">
          <span className="kit-spinner text-[22px]" />
        </div>
      ) : sorted.length === 0 ? (
        <div className="rounded-[14px] border border-yap-border bg-yap-surface p-[24px] text-center">
          <p className="m-0 text-[14px] text-yap-muted">Альбомы не найдены</p>
        </div>
      ) : layout === 'grid' ? (
        <VirtualList
          items={sorted}
          columns={2}
          gap={8}
          rowHeight={(w) => Math.floor((w - 8) / 2) + 55}
          listClassName="grid grid-cols-2 gap-[8px]"
          getKey={(album) => album.id}
          renderItem={(album, index) => (
            <button
              type="button"
              onClick={() => void navigate({ to: '/albums/$albumId', params: { albumId: album.id } })}
              className="yap-grid-card flex w-full flex-col overflow-hidden rounded-[14px] bg-yap-surface text-left hover:bg-yap-hover active:opacity-80"
            >
              <div className="aspect-square w-full">
                <TrackArtwork
                  path={album.coverPath}
                  kind="album"
                  active={index === 0}
                  size={175}
                  iconSize={40}
                  rounded="rounded-none"
                  lazy={false}
                  className={`!h-full !w-full ${index === 0 ? '!bg-yap-artwork-active' : '!bg-yap-artwork'}`}
                />
              </div>
              <div className="flex h-[55px] flex-col justify-center gap-[2px] px-[12px] py-[8px]">
                <p className="m-0 truncate text-[15px] font-medium leading-[1.21] text-yap-text">
                  {album.name}
                </p>
                <p className="m-0 truncate text-[12px] font-normal leading-[1.21] text-yap-muted">
                  {[album.subtitle, album.year].filter(Boolean).join(' · ') ||
                    formatTrackCount(album.trackCount)}
                </p>
              </div>
            </button>
          )}
        />
      ) : (
        <VirtualList
          items={sorted}
          rowHeight={56}
          gap={4}
          getKey={(album) => album.id}
          renderItem={(album, index) => (
            <button
              type="button"
              onClick={() => void navigate({ to: '/albums/$albumId', params: { albumId: album.id } })}
              className="yap-list-item flex h-[56px] w-full items-center gap-[12px] rounded-[12px] bg-yap-surface px-[10px] py-[8px] text-left hover:bg-yap-hover active:opacity-80"
            >
              <TrackArtwork
                path={album.coverPath}
                kind="album"
                active={index === 0}
                size={40}
                iconSize={20}
                rounded="rounded-[8px]"
                lazy={false}
                className={index === 0 ? '!bg-yap-artwork-active' : '!bg-yap-artwork'}
              />
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[15px] font-medium leading-[1.21] text-yap-text">
                  {album.name}
                </p>
                <p className="m-0 mt-[2px] truncate text-[12px] leading-[1.21] text-yap-muted">
                  {[album.subtitle, album.year].filter(Boolean).join(' · ')}
                </p>
              </div>
              <span className="flex-none text-[12px] text-yap-muted">
                {formatTrackCount(album.trackCount)}
              </span>
            </button>
          )}
        />
      )}
    </div>
  );
}
