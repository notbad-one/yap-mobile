import { useNavigate } from '@tanstack/react-router';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'preact/hooks';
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
import { invalidateCatalog } from '@/hooks/useLibrary';
import { useSwipeDown } from '@/hooks/useSwipeDown';
import { addTrackToQueue } from '@/stores/playerStore';
import { useTrackActionsStore } from '@/stores/trackActionsStore';
import { isTauri } from '@/utils/isTauri';
import { toast } from '@/utils/toast';

export function TrackContextSheet() {
  const navigate = useNavigate();
  const track = useTrackActionsStore((s) => s.menuTrack);
  const openEdit = useTrackActionsStore((s) => s.openEdit);
  const openAddToPlaylist = useTrackActionsStore((s) => s.openAddToPlaylist);
  const closeAll = useTrackActionsStore((s) => s.closeAll);
  const [artistPickerOpen, setArtistPickerOpen] = useState(false);

  const dismiss = () => {
    setArtistPickerOpen(false);
    closeAll();
  };
  const { swipeProps, swipeStyle } = useSwipeDown({ onDismiss: dismiss });

  useEffect(() => {
    setArtistPickerOpen(false);
  }, [track?.path]);

  if (!track) return null;

  const artistText = track.artists.length > 0 ? track.artists.join(', ') : 'Неизвестный исполнитель';
  const hasMultipleArtists = track.artists.length > 1;

  const openArtist = (name: string) => {
    dismiss();
    void navigate({
      to: '/artists/$artistId',
      params: { artistId: name },
    });
  };

  const handleTrash = async () => {
    if (!isTauri()) {
      toast.info('Корзина доступна в нативном приложении');
      dismiss();
      return;
    }
    try {
      await invoke('library_trash_track', { path: track.path });
      invalidateCatalog();
      toast.info(`«${track.name}» перемещён в корзину`);
    } catch (error) {
      toast.error('Не удалось удалить трек в корзину', error);
    } finally {
      dismiss();
    }
  };

  return (
    <div
      className="yap-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-black/70"
      onClick={dismiss}
    >
      <div
        {...swipeProps}
        style={swipeStyle}
        onClick={(e) => e.stopPropagation()}
        className="yap-sheet-enter w-full max-w-[480px] rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[10px]"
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
                <p className="m-0 truncate text-[12px] text-yap-muted">{track.name}</p>
              </div>
            </div>

            <div className="flex max-h-[50dvh] flex-col gap-[2px] overflow-y-auto [scrollbar-width:none]">
              {track.artists.map((artistName, idx) => (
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
              <TrackArtwork path={track.path} active size={46} iconSize={20} rounded="rounded-[10px]" />
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[16px] font-medium text-yap-text">{track.name}</p>
                <p className="m-0 truncate text-[13px] text-yap-muted">{artistText}</p>
              </div>
            </div>

            <div className="flex flex-col gap-[2px]">
              <button
                type="button"
                onClick={() => {
                  void addTrackToQueue(track);
                  toast.info('Добавлено в очередь');
                  dismiss();
                }}
                className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
              >
                <IconQueue size={20} className="text-yap-muted" />
                <span>Добавить в очередь</span>
              </button>

              <button
                type="button"
                onClick={() => openAddToPlaylist(track)}
                className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
              >
                <IconPlaylist size={20} className="text-yap-muted" />
                <span>Добавить в плейлист</span>
              </button>

              {track.albumId && (
                <button
                  type="button"
                  onClick={() => {
                    dismiss();
                    void navigate({ to: '/albums/$albumId', params: { albumId: track.albumId } });
                  }}
                  className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
                >
                  <IconAlbum size={20} className="text-yap-muted" />
                  <span>Перейти к альбому</span>
                </button>
              )}

              {track.artists[0] && (
                <button
                  type="button"
                  onClick={() => {
                    if (hasMultipleArtists) {
                      setArtistPickerOpen(true);
                    } else {
                      openArtist(track.artists[0]);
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
                      <span>{track.artists.length}</span>
                      <IconChevronRight size={16} />
                    </div>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => openEdit(track)}
                className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
              >
                <IconEdit size={20} className="text-yap-muted" />
                <span>Редактировать теги</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  dismiss();
                  void navigate({ to: '/file-info' });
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
