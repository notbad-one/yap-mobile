import { useEffect, useRef, useState } from 'preact/hooks';
import { IconPlaylist, IconPlusCircle, IconX } from '@/components/Icons';
import { useAnimatedSheet } from '@/hooks/useAnimatedSheet';
import { changePlaylists, usePlaylistStore } from '@/stores/playlistStore';
import { useTrackActionsStore } from '@/stores/trackActionsStore';
import type { Track } from '@/types/Track';
import { formatTrackCount } from '@/utils/collections';
import { toast } from '@/utils/toast';

export function AddToPlaylistSheet() {
  const track = useTrackActionsStore((s) => s.playlistTrack);
  const closeAll = useTrackActionsStore((s) => s.closeAll);
  const playlists = usePlaylistStore((s) => s.playlists);
  const [newName, setNewName] = useState('');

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
  } = useAnimatedSheet({ open: Boolean(track), onClose: closeAll });

  useEffect(() => {
    if (track) {
      void changePlaylists({ type: 'list' }).catch(() => undefined);
    }
  }, [track]);

  const activeTrack = track ?? lastTrackRef.current;
  if (!rendered || !activeTrack) return null;

  const handleAdd = async (playlistId: number, playlistName: string) => {
    try {
      await changePlaylists({ type: 'add', id: playlistId, trackId: activeTrack.id });
      toast.info(`Добавлено в «${playlistName}»`);
      requestClose();
    } catch (error) {
      toast.error('Не удалось добавить в плейлист', error);
    }
  };

  const handleCreateAndAdd = async (e: Event) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    try {
      const updated = await changePlaylists({ type: 'create', name, mixEnabled: false });
      const created = updated.find((p) => p.name === name) ?? updated[updated.length - 1];
      if (created) {
        await changePlaylists({ type: 'add', id: created.id, trackId: activeTrack.id });
      }
      setNewName('');
      toast.info(`Трек добавлен в новый плейлист «${name}»`);
      requestClose();
    } catch (error) {
      toast.error('Не удалось создать плейлист', error);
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
        className={`${sheetEnterClass} flex max-h-[80dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[10px]`}
      >
        <div className="mx-auto mb-[10px] h-[4px] w-[38px] flex-none rounded-full bg-yap-pill" />
        <div className="mb-[12px] flex items-center justify-between">
          <h2 className="m-0 text-[16px] font-medium text-yap-text">Добавить в плейлист</h2>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={() => requestClose()}
            className="flex h-[32px] w-[32px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-elevated"
          >
            <IconX size={18} />
          </button>
        </div>

        <form onSubmit={(e) => void handleCreateAndAdd(e)} className="mb-[12px] flex gap-[8px]">
          <input
            type="text"
            value={newName}
            onInput={(e) => setNewName((e.target as HTMLInputElement).value)}
            placeholder="Новый плейлист..."
            className="h-[42px] min-w-0 flex-1 rounded-[10px] border border-yap-border-strong bg-yap-surface px-[12px] text-[14px] text-yap-text outline-none focus:border-yap-accent"
          />
          <button
            type="submit"
            className="flex h-[42px] items-center gap-[6px] rounded-[10px] bg-yap-accent px-[14px] text-[13px] font-medium text-white"
          >
            <IconPlusCircle size={16} />
            <span>Создать</span>
          </button>
        </form>

        <div className="flex min-h-0 flex-1 flex-col gap-[4px] overflow-y-auto [scrollbar-width:none]">
          {playlists.length === 0 ? (
            <p className="py-[20px] text-center text-[13px] text-yap-muted">
              Пока нет плейлистов — создайте первый выше
            </p>
          ) : (
            playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => void handleAdd(pl.id, pl.name)}
                className="flex h-[52px] w-full items-center gap-[12px] rounded-[12px] bg-yap-surface px-[12px] text-left hover:bg-yap-hover"
              >
                <IconPlaylist size={20} className="flex-none text-yap-accent" />
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[14px] font-medium text-yap-text">{pl.name}</p>
                  <p className="m-0 text-[12px] text-yap-muted">
                    {formatTrackCount(pl.trackIds.length)}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
