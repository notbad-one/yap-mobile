import { useEffect, useState } from 'preact/hooks';
import { IconPlaylist, IconPlusCircle, IconX } from '@/components/Icons';
import { changePlaylists, usePlaylistStore } from '@/stores/playlistStore';
import { useTrackActionsStore } from '@/stores/trackActionsStore';
import { formatTrackCount } from '@/utils/collections';
import { toast } from '@/utils/toast';

export function AddToPlaylistSheet() {
  const track = useTrackActionsStore((s) => s.playlistTrack);
  const closeAll = useTrackActionsStore((s) => s.closeAll);
  const playlists = usePlaylistStore((s) => s.playlists);
  const [newName, setNewName] = useState('');

  useEffect(() => {
    if (track) {
      void changePlaylists({ type: 'list' }).catch(() => undefined);
    }
  }, [track]);

  if (!track) return null;

  const handleAdd = async (playlistId: number, playlistName: string) => {
    try {
      await changePlaylists({ type: 'add', id: playlistId, trackId: track.id });
      toast.info(`Добавлено в «${playlistName}»`);
      closeAll();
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
        await changePlaylists({ type: 'add', id: created.id, trackId: track.id });
      }
      setNewName('');
      toast.info(`Трек добавлен в новый плейлист «${name}»`);
      closeAll();
    } catch (error) {
      toast.error('Не удалось создать плейлист', error);
    }
  };

  return (
    <div
      className="yap-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-black/70"
      onClick={closeAll}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="yap-sheet-enter flex max-h-[80dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-[#27272a] bg-[#141418] px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[14px]"
      >
        <div className="mb-[12px] flex items-center justify-between">
          <h2 className="m-0 text-[16px] font-medium text-[#fafafa]">Добавить в плейлист</h2>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={closeAll}
            className="flex h-[32px] w-[32px] items-center justify-center rounded-full text-[#a1a1aa] hover:bg-[#27272a]"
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
            className="h-[42px] min-w-0 flex-1 rounded-[10px] border border-[#27272a] bg-[#101012] px-[12px] text-[14px] text-[#fafafa] outline-none focus:border-[#2f4bbe]"
          />
          <button
            type="submit"
            className="flex h-[42px] items-center gap-[6px] rounded-[10px] bg-[#2f4bbe] px-[14px] text-[13px] font-medium text-[#fafafa]"
          >
            <IconPlusCircle size={16} />
            <span>Создать</span>
          </button>
        </form>

        <div className="flex min-h-0 flex-1 flex-col gap-[4px] overflow-y-auto [scrollbar-width:none]">
          {playlists.length === 0 ? (
            <p className="py-[20px] text-center text-[13px] text-[#a1a1aa]">
              Пока нет плейлистов — создайте первый выше
            </p>
          ) : (
            playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => void handleAdd(pl.id, pl.name)}
                className="flex h-[52px] w-full items-center gap-[12px] rounded-[12px] bg-[#101012] px-[12px] text-left hover:bg-[#1c1c1f]"
              >
                <IconPlaylist size={20} className="flex-none text-[#2f4bbe]" />
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[14px] font-medium text-[#fafafa]">{pl.name}</p>
                  <p className="m-0 text-[12px] text-[#a1a1aa]">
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
