import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMemo, useRef, useState } from 'preact/hooks';
import { CollapsibleHeader } from '@/components/CollapsibleHeader';
import { IconPlusCircle } from '@/components/Icons';
import { SearchBar } from '@/components/SearchBar';
import { SortDropdown, type SortOption } from '@/components/SortDropdown';
import { TrackArtwork } from '@/components/TrackArtwork';
import { invalidateCatalog, useCollections } from '@/hooks/useLibrary';
import { usePlaylistActionsStore } from '@/stores/playlistActionsStore';
import { changePlaylists } from '@/stores/playlistStore';
import { useTrackViewStore } from '@/stores/trackViewStore';
import { catalogNames, formatTrackCount, type CollectionSummary } from '@/utils/collections';
import { toast } from '@/utils/toast';

export const Route = createFileRoute('/playlists/')({
  component: PlaylistsPage,
});

type PlaylistSort = 'added' | 'name';

const PLAYLIST_SORT_OPTIONS: SortOption<PlaylistSort>[] = [
  { value: 'added', label: 'По дате создания' },
  { value: 'name', label: 'По названию' },
];

function formatPlaylistCount(count: number) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} плейлист`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${count} плейлиста`;
  return `${count} плейлистов`;
}

function PlaylistsPage() {
  const navigate = useNavigate();
  const layout = useTrackViewStore((s) => s.layout);
  const setLayout = useTrackViewStore((s) => s.setLayout);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<PlaylistSort>('added');
  const [descending, setDescending] = useState(true);
  const [creating, setCreating] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newName, setNewName] = useState('');

  const result = useCollections('playlist', search);
  const playlists = result?.data ?? [];
  const openSettings = usePlaylistActionsStore((s) => s.openSettings);

  const holdTimerRef = useRef<number | null>(null);
  const holdOriginRef = useRef<{ x: number; y: number } | null>(null);
  const longPressedRef = useRef(false);

  const clearHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdOriginRef.current = null;
  };

  const holdHandlers = (pl: CollectionSummary) => ({
    onPointerDown: (e: PointerEvent) => {
      longPressedRef.current = false;
      clearHold();
      holdOriginRef.current = { x: e.clientX, y: e.clientY };
      holdTimerRef.current = window.setTimeout(() => {
        longPressedRef.current = true;
        holdTimerRef.current = null;
        openSettings(pl);
      }, 420);
    },
    onPointerMove: (e: PointerEvent) => {
      const origin = holdOriginRef.current;
      if (!origin) return;
      if (Math.hypot(e.clientX - origin.x, e.clientY - origin.y) > 10) {
        clearHold();
      }
    },
    onPointerUp: clearHold,
    onPointerCancel: clearHold,
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault();
      clearHold();
      longPressedRef.current = true;
      openSettings(pl);
    },
    onClick: () => {
      if (longPressedRef.current) {
        longPressedRef.current = false;
        return;
      }
      void navigate({ to: '/playlists/$playlistId', params: { playlistId: pl.id } });
    },
  });

  const sorted = useMemo(() => {
    const items = [...playlists];
    items.sort((a, b) => {
      const cmp =
        sort === 'name'
          ? catalogNames.compare(a.name, b.name)
          : Number(a.id) - Number(b.id);
      return descending ? -cmp : cmp;
    });
    return items;
  }, [playlists, sort, descending]);

  const handleCreate = async (e: Event) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name || submitting) return;
    setSubmitting(true);
    try {
      await changePlaylists({ type: 'create', name, mixEnabled: false });
      invalidateCatalog();
      setNewName('');
      setCreating(false);
      toast.info(`Плейлист «${name}» создан`);
    } catch (error) {
      toast.error('Не удалось создать плейлист', error);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-[8px] px-[12px] pb-[12px]">
      <CollapsibleHeader>
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Поиск по плейлистам..."
          layout={layout}
          onToggleLayout={() => setLayout(layout === 'list' ? 'grid' : 'list')}
        />

        <div className="flex items-center justify-between gap-[8px]">
          <div className="flex-1">
            <SortDropdown
              countLabel={formatPlaylistCount(sorted.length)}
              value={sort}
              options={PLAYLIST_SORT_OPTIONS}
              onChange={setSort}
              descending={descending}
              onToggleDirection={() => setDescending((prev) => !prev)}
            />
          </div>
          <button
            type="button"
            onClick={() => setCreating((prev) => !prev)}
            className="flex h-[32px] items-center gap-[6px] rounded-[8px] bg-yap-accent px-[10px] text-[12px] font-medium text-white hover:bg-yap-accent-hover"
          >
            <IconPlusCircle size={14} />
            <span>Создать</span>
          </button>
        </div>
      </CollapsibleHeader>

      {creating && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="flex items-center gap-[8px] rounded-[12px] border border-yap-border-strong bg-yap-surface-alt p-[8px]"
        >
          <input
            type="text"
            value={newName}
            autoFocus
            onInput={(e) => setNewName((e.target as HTMLInputElement).value)}
            placeholder="Название плейлиста..."
            className="min-w-0 flex-1 bg-transparent px-[6px] text-[14px] text-yap-text placeholder-yap-placeholder outline-none"
          />
          <button
            type="submit"
            disabled={submitting || !newName.trim()}
            className="flex h-[32px] items-center gap-[6px] rounded-[8px] bg-yap-accent px-[12px] text-[13px] font-medium text-white disabled:opacity-50"
          >
            {submitting && <span className="kit-spinner text-[12px]" />}
            <span>Создать</span>
          </button>
        </form>
      )}

      {!result ? (
        <div className="flex justify-center py-[48px] text-yap-muted">
          <span className="kit-spinner text-[22px]" />
        </div>
      ) : sorted.length === 0 ? (
        <div className="rounded-[14px] border border-yap-border bg-yap-surface p-[24px] text-center">
          <p className="m-0 text-[14px] text-yap-muted">Плейлисты не найдены</p>
        </div>
      ) : layout === 'grid' ? (
        <div className="grid grid-cols-2 gap-[8px]">
          {sorted.map((pl, index) => (
            <button
              key={pl.id}
              type="button"
              {...holdHandlers(pl)}
              className="yap-grid-card flex select-none [-webkit-touch-callout:none] flex-col overflow-hidden rounded-[14px] bg-yap-surface text-left hover:bg-yap-hover active:scale-[0.97]"
            >
              <div className="aspect-square w-full">
                <TrackArtwork
                  path={pl.coverPath}
                  kind="playlist"
                  active={index === 0}
                  size={175}
                  iconSize={40}
                  rounded="rounded-none"
                  className={`!h-full !w-full ${index === 0 ? '!bg-yap-artwork-active' : '!bg-yap-artwork'}`}
                />
              </div>
              <div className="flex flex-col gap-[2px] px-[12px] py-[10px]">
                <p className="m-0 truncate text-[15px] font-medium leading-[1.21] text-yap-text">
                  {pl.name}
                </p>
                <p className="m-0 truncate text-[12px] font-normal leading-[1.21] text-yap-muted">
                  {formatTrackCount(pl.trackCount)}
                </p>
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-[4px]">
          {sorted.map((pl, index) => (
            <button
              key={pl.id}
              type="button"
              {...holdHandlers(pl)}
              className="yap-list-item flex h-[56px] w-full select-none [-webkit-touch-callout:none] items-center gap-[12px] rounded-[12px] bg-yap-surface px-[10px] py-[8px] text-left hover:bg-yap-hover active:scale-[0.97]"
            >
              <TrackArtwork
                path={pl.coverPath}
                kind="playlist"
                active={index === 0}
                size={40}
                iconSize={20}
                rounded="rounded-[8px]"
                className={index === 0 ? '!bg-yap-artwork-active' : '!bg-yap-artwork'}
              />
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[15px] font-medium leading-[1.21] text-yap-text">
                  {pl.name}
                </p>
                <p className="m-0 mt-[2px] truncate text-[12px] leading-[1.21] text-yap-muted">
                  {formatTrackCount(pl.trackCount)}
                </p>
              </div>
              <span className="flex-none text-[12px] text-yap-muted">{pl.trackCount}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
