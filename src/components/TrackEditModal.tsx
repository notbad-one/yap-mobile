import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'preact/hooks';
import { IconX } from '@/components/Icons';
import { invalidateCatalog } from '@/hooks/useLibrary';
import { useSwipeDown } from '@/hooks/useSwipeDown';
import { useTrackActionsStore } from '@/stores/trackActionsStore';
import { toast } from '@/utils/toast';

export function TrackEditModal() {
  const track = useTrackActionsStore((s) => s.editTrack);
  const closeAll = useTrackActionsStore((s) => s.closeAll);
  const { swipeProps, swipeStyle } = useSwipeDown({ onDismiss: closeAll });

  const [name, setName] = useState('');
  const [artists, setArtists] = useState('');
  const [album, setAlbum] = useState('');
  const [albumArtist, setAlbumArtist] = useState('');
  const [releaseDate, setReleaseDate] = useState('');
  const [genres, setGenres] = useState('');
  const [trackNumber, setTrackNumber] = useState('');
  const [discNumber, setDiscNumber] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!track) return;
    setName(track.name);
    setArtists(track.artists.join(', '));
    setAlbum(track.album ?? '');
    setAlbumArtist(track.albumArtist ?? '');
    setReleaseDate(track.releaseDate ?? (track.year ? String(track.year) : ''));
    setGenres(track.genres.length > 0 ? track.genres.join(', ') : (track.genre ?? ''));
    setTrackNumber(track.trackNumber ? String(track.trackNumber) : '');
    setDiscNumber(track.discNumber ? String(track.discNumber) : '');
  }, [track]);

  if (!track) return null;

  const handleSave = async (e: Event) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Укажите название трека');
      return;
    }

    const parsedArtists = artists
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedGenres = genres
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const parsedTrackNum = trackNumber.trim() ? Number(trackNumber.trim()) : null;
    const parsedDiscNum = discNumber.trim() ? Number(discNumber.trim()) : null;

    setSaving(true);
    try {
      await invoke('library_edit_track', {
        id: track.id,
        fields: {
          name: name.trim(),
          artists: parsedArtists,
          album: album.trim() || null,
          albumArtist: albumArtist.trim() || null,
          releaseDate: releaseDate.trim() || null,
          genres: parsedGenres,
          trackNumber: Number.isFinite(parsedTrackNum) && parsedTrackNum ? parsedTrackNum : null,
          discNumber: Number.isFinite(parsedDiscNum) && parsedDiscNum ? parsedDiscNum : null,
        },
        changed: [
          'name',
          'artists',
          'album',
          'albumArtist',
          'releaseDate',
          'genres',
          'trackNumber',
          'discNumber',
        ],
        offsetMs: track.lyricsOffsetMs ?? null,
        clipOffsetMs: track.clipLyricsOffsetMs ?? null,
      });
      invalidateCatalog();
      toast.info('Теги трека сохранены');
      closeAll();
    } catch (error) {
      toast.error('Не удалось сохранить теги', error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="yap-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-black/70"
      onClick={closeAll}
    >
      <form
        {...swipeProps}
        style={swipeStyle}
        onSubmit={(e) => void handleSave(e)}
        onClick={(e) => e.stopPropagation()}
        className="yap-sheet-enter flex max-h-[88dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-[#27272a] bg-[#141418] px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[10px]"
      >
        <div className="mx-auto mb-[10px] h-[4px] w-[38px] flex-none rounded-full bg-[#3f3f46]" />
        <div className="mb-[12px] flex flex-none items-center justify-between">
          <h2 className="m-0 text-[17px] font-medium text-[#fafafa]">Редактирование тегов</h2>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={closeAll}
            className="flex h-[34px] w-[34px] items-center justify-center rounded-full text-[#a1a1aa] hover:bg-[#27272a] hover:text-[#fafafa]"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="mb-[14px] flex min-h-0 flex-1 flex-col gap-[10px] overflow-y-auto [scrollbar-width:none]">
          <label className="flex flex-col gap-[4px]">
            <span className="text-[12px] text-[#a1a1aa]">Название</span>
            <input
              type="text"
              value={name}
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
              className="h-[44px] rounded-[10px] border border-[#27272a] bg-[#101012] px-[12px] text-[14px] text-[#fafafa] outline-none focus:border-[#2f4bbe]"
            />
          </label>

          <label className="flex flex-col gap-[4px]">
            <span className="text-[12px] text-[#a1a1aa]">Исполнители (через запятую)</span>
            <input
              type="text"
              value={artists}
              onInput={(e) => setArtists((e.target as HTMLInputElement).value)}
              className="h-[44px] rounded-[10px] border border-[#27272a] bg-[#101012] px-[12px] text-[14px] text-[#fafafa] outline-none focus:border-[#2f4bbe]"
            />
          </label>

          <label className="flex flex-col gap-[4px]">
            <span className="text-[12px] text-[#a1a1aa]">Альбом</span>
            <input
              type="text"
              value={album}
              onInput={(e) => setAlbum((e.target as HTMLInputElement).value)}
              className="h-[44px] rounded-[10px] border border-[#27272a] bg-[#101012] px-[12px] text-[14px] text-[#fafafa] outline-none focus:border-[#2f4bbe]"
            />
          </label>

          <label className="flex flex-col gap-[4px]">
            <span className="text-[12px] text-[#a1a1aa]">Исполнитель альбома</span>
            <input
              type="text"
              value={albumArtist}
              onInput={(e) => setAlbumArtist((e.target as HTMLInputElement).value)}
              className="h-[44px] rounded-[10px] border border-[#27272a] bg-[#101012] px-[12px] text-[14px] text-[#fafafa] outline-none focus:border-[#2f4bbe]"
            />
          </label>

          <div className="grid grid-cols-2 gap-[8px]">
            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] text-[#a1a1aa]">Дата / год (YYYY)</span>
              <input
                type="text"
                value={releaseDate}
                onInput={(e) => setReleaseDate((e.target as HTMLInputElement).value)}
                placeholder="2024"
                className="h-[44px] rounded-[10px] border border-[#27272a] bg-[#101012] px-[12px] text-[14px] text-[#fafafa] outline-none focus:border-[#2f4bbe]"
              />
            </label>
            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] text-[#a1a1aa]">Жанры (через запятую)</span>
              <input
                type="text"
                value={genres}
                onInput={(e) => setGenres((e.target as HTMLInputElement).value)}
                className="h-[44px] rounded-[10px] border border-[#27272a] bg-[#101012] px-[12px] text-[14px] text-[#fafafa] outline-none focus:border-[#2f4bbe]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-[8px]">
            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] text-[#a1a1aa]">Номер трека</span>
              <input
                type="number"
                min={1}
                value={trackNumber}
                onInput={(e) => setTrackNumber((e.target as HTMLInputElement).value)}
                className="h-[44px] rounded-[10px] border border-[#27272a] bg-[#101012] px-[12px] text-[14px] text-[#fafafa] outline-none focus:border-[#2f4bbe]"
              />
            </label>
            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] text-[#a1a1aa]">Номер диска</span>
              <input
                type="number"
                min={1}
                value={discNumber}
                onInput={(e) => setDiscNumber((e.target as HTMLInputElement).value)}
                className="h-[44px] rounded-[10px] border border-[#27272a] bg-[#101012] px-[12px] text-[14px] text-[#fafafa] outline-none focus:border-[#2f4bbe]"
              />
            </label>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="flex h-[48px] w-full flex-none items-center justify-center gap-[8px] rounded-[12px] bg-[#2f4bbe] text-[15px] font-medium text-[#fafafa] hover:bg-[#3d5acb] disabled:opacity-60"
        >
          {saving && <span className="kit-spinner" />}
          <span>Сохранить теги</span>
        </button>
      </form>
    </div>
  );
}
