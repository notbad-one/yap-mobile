import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { CollapsibleHeader } from '@/components/CollapsibleHeader';
import {
  IconArrowDown,
  IconArrowUp,
  IconChevronLeft,
  IconMore,
  IconPlay,
  IconPlusCircle,
  IconQueue,
  IconShuffle,
  IconX,
} from '@/components/Icons';
import { SearchBar } from '@/components/SearchBar';
import { Switch } from '@/components/Switch';
import { TrackArtwork } from '@/components/TrackArtwork';
import { TrackRow } from '@/components/TrackRow';
import { VirtualList } from '@/components/VirtualList';
import { useAnimatedSheet } from '@/hooks/useAnimatedSheet';
import { useCollectionTracks, useCollections, useTrackPages } from '@/hooks/useLibrary';
import { addTrackToQueue, playPlaylist, usePlayerStore } from '@/stores/playerStore';
import { usePlaylistActionsStore } from '@/stores/playlistActionsStore';
import { changePlaylists, usePlaylistStore } from '@/stores/playlistStore';
import { formatTrackCount } from '@/utils/collections';
import { isTauri } from '@/utils/isTauri';
import { spotifyShuffle } from '@/utils/shuffle';
import { toast } from '@/utils/toast';

export const Route = createFileRoute('/playlists/$playlistId')({
  component: PlaylistDetailPage,
});

function PlaylistDetailPage() {
  const { playlistId } = Route.useParams();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addSearch, setAddSearch] = useState('');
  const {
    rendered: addSheetRendered,
    requestClose: closeAddSheet,
    backdropClass: addBackdropClass,
    backdropStyle: addBackdropStyle,
    sheetEnterClass: addSheetEnterClass,
    sheetProps: addSheetProps,
    sheetStyle: addSheetStyle,
  } = useAnimatedSheet({ open: addModalOpen, onClose: () => setAddModalOpen(false) });
  const openDetailMenu = usePlaylistActionsStore((s) => s.openDetailMenu);

  const numericId = Number(playlistId);
  const playlists = useCollections('playlist')?.data ?? [];
  const playlist = playlists.find((p) => p.id === playlistId);
  const storePlaylist = usePlaylistStore((s) => s.playlists.find((p) => p.id === numericId));
  const tracksResult = useCollectionTracks('playlist', playlistId);
  const tracks = tracksResult?.data ?? [];

  const { tracks: addableTracks } = useTrackPages(
    { sort: 'name', text: addSearch, excludePlaylist: Number.isNaN(numericId) ? undefined : numericId },
    addModalOpen,
  );

  useEffect(() => {
    void changePlaylists({ type: 'list' }).catch(() => undefined);
  }, [playlistId]);

  const filteredTracks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tracks;
    return tracks.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.artists.some((a) => a.toLowerCase().includes(q)),
    );
  }, [tracks, search]);

  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const playTrack = usePlayerStore((s) => s.playTrack);

  const totalMinutes = Math.round(tracks.reduce((sum, t) => sum + (t.duration ?? 0), 0) / 60);
  const playlistName = storePlaylist?.name ?? playlist?.name ?? 'Плейлист';
  const mixEnabled = storePlaylist?.mixEnabled ?? false;
  const metaText = [formatTrackCount(tracks.length), totalMinutes > 0 ? `${totalMinutes} мин` : null]
    .filter(Boolean)
    .join(' · ');

  const startTrack = (trackId: number, fallbackIndex = 0) => {
    if (isTauri() && !Number.isNaN(numericId)) {
      playPlaylist(numericId, trackId);
    } else if (tracks[fallbackIndex]) {
      playTrack(tracks[fallbackIndex], tracks);
    }
  };

  const handleToggleMix = (enabled: boolean) => {
    if (Number.isNaN(numericId)) return;
    void changePlaylists({ type: 'setMix', id: numericId, enabled }).catch((e) =>
      toast.error('Не удалось изменить режим микса', e),
    );
  };

  return (
    <div className="flex flex-col gap-[12px] px-[16px] pb-[16px]">
      <CollapsibleHeader bleedPx={16}>
        <div className="flex items-center justify-between">
          <button
            type="button"
            aria-label="Назад"
            onClick={() => router.history.back()}
            className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-yap-surface text-yap-text hover:bg-yap-hover"
          >
            <IconChevronLeft size={20} />
          </button>

          <div className="flex items-center gap-[8px]">
            {editMode && (
              <button
                type="button"
                onClick={() => setEditMode(false)}
                className="h-[34px] rounded-full bg-yap-accent px-[14px] text-[13px] font-medium text-white"
              >
                Готово
              </button>
            )}
            <button
              type="button"
              aria-label="Меню плейлиста"
              onClick={() =>
                openDetailMenu({
                  playlist: playlist ?? {
                    id: playlistId,
                    name: playlistName,
                    subtitle: null,
                    coverPath: tracks[0]?.path ?? null,
                    duration: tracks.reduce((sum, t) => sum + (t.duration ?? 0), 0),
                    trackCount: tracks.length,
                    year: null,
                    addedAt: null,
                    firstTrackId: tracks[0]?.id ?? null,
                  },
                  tracks,
                  onAddTracks: () => setAddModalOpen(true),
                  onEditTracks: () => setEditMode((prev) => !prev),
                  onDeleted: () => router.history.back(),
                })
              }
              className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-yap-surface/65 text-yap-text hover:bg-yap-hover"
            >
              <IconMore size={18} />
            </button>
          </div>
        </div>

        <SearchBar value={search} onChange={setSearch} placeholder="Поиск в плейлисте" />
      </CollapsibleHeader>

      <div className="flex flex-col items-center gap-[12px] pt-[4px]">
        <TrackArtwork
          path={playlist?.coverPath ?? tracks[0]?.path}
          kind="playlist"
          active
          size={168}
          iconSize={48}
          rounded="rounded-[18px]"
        />
      </div>

      <div className="flex flex-col gap-[8px]">
        <h1 className="m-0 text-[22px] font-semibold leading-[1.2] text-yap-text">
          {playlistName}
        </h1>
        <p className="m-0 text-[13px] text-yap-muted">{metaText}</p>

        <div className="flex items-center justify-between rounded-[12px] border border-yap-border bg-yap-surface px-[12px] py-[10px]">
          <div>
            <p className="m-0 text-[14px] font-medium text-yap-text">Режим микса</p>
            <p className="m-0 text-[12px] text-yap-muted">Плавные переходы между треками плейлиста</p>
          </div>
          <Switch checked={mixEnabled} onChange={handleToggleMix} ariaLabel="Режим микса" />
        </div>

        <div className="flex items-center justify-between pt-[4px]">
          <div className="flex items-center gap-[8px]">
            <button
              type="button"
              onClick={() => {
                tracks.forEach((t) => void addTrackToQueue(t));
                toast.info('Плейлист добавлен в очередь');
              }}
              className="flex h-[36px] items-center gap-[6px] rounded-full border border-yap-border bg-yap-surface px-[12px] text-[13px] font-medium text-yap-text hover:bg-yap-hover"
            >
              <IconQueue size={15} />
              <span>В очередь</span>
            </button>

            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="flex h-[36px] items-center gap-[6px] rounded-full border border-yap-border bg-yap-surface px-[12px] text-[13px] font-medium text-yap-text hover:bg-yap-hover"
            >
              <IconPlusCircle size={15} />
              <span>Треки</span>
            </button>
          </div>

          <div className="flex items-center gap-[10px]">
            <button
              type="button"
              aria-label="Перемешать"
              onClick={() => {
                if (tracks.length === 0) return;
                const shuffled = spotifyShuffle(tracks);
                playTrack(shuffled[0], shuffled);
              }}
              className="flex h-[40px] w-[40px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-hover hover:text-yap-text"
            >
              <IconShuffle size={20} />
            </button>
            <button
              type="button"
              aria-label="Воспроизвести плейлист"
              onClick={() => {
                if (tracks.length > 0) startTrack(tracks[0].id, 0);
              }}
              className="flex h-[46px] w-[46px] items-center justify-center rounded-full bg-yap-accent text-white hover:bg-yap-accent-hover"
            >
              <IconPlay size={20} className="ml-[2px]" />
            </button>
          </div>
        </div>
      </div>

      {!tracksResult ? (
        <div className="flex justify-center py-[32px] text-yap-muted">
          <span className="kit-spinner" />
        </div>
      ) : filteredTracks.length === 0 ? (
        <div className="rounded-[14px] border border-yap-border bg-yap-surface p-[20px] text-center">
          <p className="m-0 text-[14px] text-yap-muted">В плейлисте пока нет треков</p>
        </div>
      ) : (
        <VirtualList
          items={filteredTracks}
          rowHeight={80}
          gap={6}
          listClassName="flex flex-col gap-[6px]"
          getKey={(track) => track.path}
          renderItem={(track, idx) => (
            <TrackRow
              track={track}
              active={currentTrackPath === track.path}
              lazyCover={false}
              onClick={() => startTrack(track.id, idx)}
              rightSlot={
                editMode ? (
                  <div className="flex items-center gap-[4px]">
                    <button
                      type="button"
                      aria-label="Выше"
                      onClick={(e) => {
                        e.stopPropagation();
                        void changePlaylists({ type: 'move', id: numericId, trackId: track.id, later: false });
                      }}
                      className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] bg-yap-hover text-yap-text"
                    >
                      <IconArrowUp size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label="Ниже"
                      onClick={(e) => {
                        e.stopPropagation();
                        void changePlaylists({ type: 'move', id: numericId, trackId: track.id, later: true });
                      }}
                      className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] bg-yap-hover text-yap-text"
                    >
                      <IconArrowDown size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label="Убрать из плейлиста"
                      onClick={(e) => {
                        e.stopPropagation();
                        void changePlaylists({ type: 'remove', id: numericId, trackId: track.id });
                      }}
                      className="flex h-[32px] w-[32px] items-center justify-center rounded-[8px] bg-yap-danger-soft text-yap-danger-text"
                    >
                      <IconX size={15} />
                    </button>
                  </div>
                ) : undefined
              }
            />
          )}
        />
      )}

      {addSheetRendered && (
        <div
          style={addBackdropStyle}
          className={`${addBackdropClass} fixed inset-0 z-50 flex items-end justify-center bg-black/70`}
          onClick={() => closeAddSheet()}
        >
          <div
            {...addSheetProps}
            style={addSheetStyle}
            onClick={(e) => e.stopPropagation()}
            className={`${addSheetEnterClass} flex max-h-[82dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[10px]`}
          >
            <div className="mx-auto mb-[10px] h-[4px] w-[38px] flex-none rounded-full bg-yap-pill" />
            <div className="mb-[10px] flex items-center justify-between">
              <h2 className="m-0 text-[16px] font-medium text-yap-text">Добавить треки</h2>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => closeAddSheet()}
                className="flex h-[32px] w-[32px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-elevated"
              >
                <IconX size={18} />
              </button>
            </div>

            <div className="mb-[10px]">
              <SearchBar value={addSearch} onChange={setAddSearch} placeholder="Поиск треков..." />
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-[4px] overflow-y-auto [scrollbar-width:none]">
              {addableTracks.length === 0 ? (
                <p className="py-[20px] text-center text-[13px] text-yap-muted">
                  Нет доступных треков для добавления
                </p>
              ) : (
                addableTracks.slice(0, 60).map((t) => (
                  <TrackRow
                    key={t.path}
                    track={t}
                    hideMenu
                    onClick={() => {
                      void changePlaylists({ type: 'add', id: numericId, trackId: t.id })
                        .then(() => toast.info(`Добавлен: ${t.name}`))
                        .catch((e) => toast.error('Не удалось добавить трек', e));
                    }}
                    rightSlot={
                      <span className="rounded-full bg-yap-accent px-[10px] py-[4px] text-[12px] font-medium text-white">
                        +
                      </span>
                    }
                  />
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
