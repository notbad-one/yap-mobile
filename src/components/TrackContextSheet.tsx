import { useNavigate } from '@tanstack/react-router';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  IconAlbum,
  IconChevronLeft,
  IconChevronRight,
  IconEdit,
  IconPlaylist,
  IconQueue,
  IconTrack,
  IconTrash,
  IconUser,
} from '@/components/Icons';
import { TrackArtwork } from '@/components/TrackArtwork';
import { useAnimatedSheet } from '@/hooks/useAnimatedSheet';
import { invalidateCatalog } from '@/hooks/useLibrary';
import { addTrackToQueue } from '@/stores/playerStore';
import { useTrackActionsStore } from '@/stores/trackActionsStore';
import type { Track } from '@/types/Track';
import { isTauri } from '@/utils/isTauri';
import { toast } from '@/utils/toast';

export function TrackContextSheet() {
  const navigate = useNavigate();
  const track = useTrackActionsStore((s) => s.menuTrack);
  const openEdit = useTrackActionsStore((s) => s.openEdit);
  const openAddToPlaylist = useTrackActionsStore((s) => s.openAddToPlaylist);
  const closeAll = useTrackActionsStore((s) => s.closeAll);
  const [artistPickerOpen, setArtistPickerOpen] = useState(false);

  const lastTrackRef = useRef<Track | null>(track);
  if (track) lastTrackRef.current = track;

  const {
    rendered,
    requestClose,
    backdropClass,
    backdropStyle,
    sheetEnterClass,
    sheetProps,
    sheetStyle,
  } = useAnimatedSheet({
    open: Boolean(track),
    onClose: () => {
      setArtistPickerOpen(false);
      closeAll();
    },
  });

  useEffect(() => {
    if (track) setArtistPickerOpen(false);
  }, [track?.path]);

  const activeTrack = track ?? lastTrackRef.current;
  if (!rendered || !activeTrack) return null;

  const artistText =
    activeTrack.artists.length > 0 ? activeTrack.artists.join(', ') : 'Неизвестный исполнитель';
  const hasMultipleArtists = activeTrack.artists.length > 1;

  const openArtist = (name: string) => {
    requestClose(() => {
      void navigate({
        to: '/artists/$artistId',
        params: { artistId: name },
      });
    });
  };

  const handleTrash = async () => {
    if (!isTauri()) {
      toast.info('Корзина доступна в нативном приложении');
      requestClose();
      return;
    }
    try {
      await invoke('library_trash_track', { path: activeTrack.path });
      invalidateCatalog();
      toast.info(`«${activeTrack.name}» перемещён в корзину`);
    } catch (error) {
      toast.error('Не удалось удалить трек в корзину', error);
    } finally {
      requestClose();
    }
  };

  return (
    <div
      style={backdropStyle}
      className={`${backdropClass} fixed inset-0 z-50 flex items-end justify-center bg-black/70`}
      onClick={() => requestClose()}
    >
      <div
        {...sheetProps}
        style={sheetStyle}
        onClick={(e) => e.stopPropagation()}
        className={`${sheetEnterClass} w-full max-w-[480px] rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[10px]`}
      >
        <div className="mx-auto mb-[14px] h-[4px] w-[38px] rounded-full bg-yap-pill" />

        {artistPickerOpen && hasMultipleArtists ? (
          <div className="flex flex-col gap-[6px]">
            <div className="mb-[8px] flex items-center gap-[10px] border-b border-yap-border pb-[12px]">
              <button
                type="button"
                aria-label="Назад"
                onClick={() => setArtistPickerOpen(false)}
                className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-full bg-yap-hover text-yap-text hover:bg-yap-elevated"
              >
                <IconChevronLeft size={18} />
              </button>
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[16px] font-medium text-yap-text">Выберите исполнителя</p>
                <p className="m-0 truncate text-[12px] text-yap-muted">{activeTrack.name}</p>
              </div>
            </div>

            <div className="flex max-h-[50dvh] flex-col gap-[2px] overflow-y-auto [scrollbar-width:none]">
              {activeTrack.artists.map((artistName, idx) => (
                <button
                  key={`${artistName}-${idx}`}
                  type="button"
                  onClick={() => openArtist(artistName)}
                  className="flex h-[48px] w-full flex-none items-center justify-between gap-[12px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
                >
                  <div className="flex min-w-0 items-center gap-[12px]">
                    <IconUser size={19} className="flex-none text-yap-muted" />
                    <span className="truncate">{artistName}</span>
                  </div>
                  <IconChevronRight size={17} className="flex-none text-yap-muted" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="mb-[12px] flex items-center gap-[12px] border-b border-yap-border pb-[14px]">
              <TrackArtwork path={activeTrack.path} active size={46} iconSize={20} rounded="rounded-[10px]" />
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[16px] font-medium text-yap-text">{activeTrack.name}</p>
                <p className="m-0 truncate text-[13px] text-yap-muted">{artistText}</p>
              </div>
            </div>

            <div className="flex flex-col gap-[2px]">
              <button
                type="button"
                onClick={() => {
                  void addTrackToQueue(activeTrack);
                  toast.info('Добавлено в очередь');
                  requestClose();
                }}
                className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
              >
                <IconQueue size={20} className="text-yap-muted" />
                <span>Добавить в очередь</span>
              </button>

              <button
                type="button"
                onClick={() => openAddToPlaylist(activeTrack)}
                className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
              >
                <IconPlaylist size={20} className="text-yap-muted" />
                <span>Добавить в плейлист</span>
              </button>

              {activeTrack.albumId && (
                <button
                  type="button"
                  onClick={() => {
                    const albumId = activeTrack.albumId;
                    requestClose(() => {
                      void navigate({ to: '/albums/$albumId', params: { albumId } });
                    });
                  }}
                  className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
                >
                  <IconAlbum size={20} className="text-yap-muted" />
                  <span>Перейти к альбому</span>
                </button>
              )}

              {activeTrack.artists[0] && (
                <button
                  type="button"
                  onClick={() => {
                    if (hasMultipleArtists) {
                      setArtistPickerOpen(true);
                    } else {
                      openArtist(activeTrack.artists[0]);
                    }
                  }}
                  className="flex h-[48px] w-full items-center justify-between gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
                >
                  <div className="flex items-center gap-[14px]">
                    <IconUser size={20} className="text-yap-muted" />
                    <span>Перейти к исполнителю</span>
                  </div>
                  {hasMultipleArtists && (
                    <div className="flex items-center gap-[4px] text-[12px] text-yap-muted">
                      <span>{activeTrack.artists.length}</span>
                      <IconChevronRight size={16} />
                    </div>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => openEdit(activeTrack)}
                className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
              >
                <IconEdit size={20} className="text-yap-muted" />
                <span>Редактировать теги</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  requestClose(() => {
                    void navigate({ to: '/file-info' });
                  });
                }}
                className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
              >
                <IconTrack size={20} className="text-yap-muted" />
                <span>О файле</span>
              </button>

              <button
                type="button"
                onClick={() => void handleTrash()}
                className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-danger-text hover:bg-yap-hover"
              >
                <IconTrash size={20} className="text-yap-danger-text" />
                <span>В корзину</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
