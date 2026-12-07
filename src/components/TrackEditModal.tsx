import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import { IconX } from '@/components/Icons';
import { useAnimatedSheet } from '@/hooks/useAnimatedSheet';
import { invalidateCatalog } from '@/hooks/useLibrary';
import { useTrackActionsStore } from '@/stores/trackActionsStore';
import type { Track } from '@/types/Track';
import { toast } from '@/utils/toast';

export function TrackEditModal() {
  const track = useTrackActionsStore((s) => s.editTrack);
  const closeAll = useTrackActionsStore((s) => s.closeAll);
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

  const activeTrack = track ?? lastTrackRef.current;
  if (!rendered || !activeTrack) return null;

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
      const wroteFile = await invoke<boolean>('library_edit_track', {
        id: activeTrack.id,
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
        offsetMs: activeTrack.lyricsOffsetMs ?? null,
        clipOffsetMs: activeTrack.clipLyricsOffsetMs ?? null,
      });
      invalidateCatalog();
      toast.info(
        wroteFile
          ? 'Теги сохранены в файл и медиатеку'
          : 'Теги сохранены в медиатеке (файл защищён от записи или формат без тегов)',
      );
      requestClose();
    } catch (error) {
      toast.error('Не удалось сохранить теги', error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      style={backdropStyle}
      className={`${backdropClass} fixed inset-0 z-50 flex items-end justify-center bg-black/70`}
      onClick={() => requestClose()}
    >
      <form
        {...sheetProps}
        style={sheetStyle}
        onSubmit={(e) => void handleSave(e)}
        onClick={(e) => e.stopPropagation()}
        className={`${sheetEnterClass} flex max-h-[88dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[10px]`}
      >
        <div className="mx-auto mb-[10px] h-[4px] w-[38px] flex-none rounded-full bg-yap-pill" />
        <div className="mb-[12px] flex flex-none items-center justify-between">
          <h2 className="m-0 text-[17px] font-medium text-yap-text">Редактирование тегов</h2>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={() => requestClose()}
            className="flex h-[34px] w-[34px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-elevated hover:text-yap-text"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="mb-[14px] flex min-h-0 flex-1 flex-col gap-[10px] overflow-y-auto [scrollbar-width:none]">
          <label className="flex flex-col gap-[4px]">
            <span className="text-[12px] text-yap-muted">Название</span>
            <input
              type="text"
              value={name}
              onInput={(e) => setName((e.target as HTMLInputElement).value)}
              className="h-[44px] rounded-[10px] border border-yap-border-strong bg-yap-surface px-[12px] text-[14px] text-yap-text outline-none focus:border-yap-accent"
            />
          </label>

          <label className="flex flex-col gap-[4px]">
            <span className="text-[12px] text-yap-muted">Исполнители (через запятую)</span>
            <input
              type="text"
              value={artists}
              onInput={(e) => setArtists((e.target as HTMLInputElement).value)}
              className="h-[44px] rounded-[10px] border border-yap-border-strong bg-yap-surface px-[12px] text-[14px] text-yap-text outline-none focus:border-yap-accent"
            />
          </label>

          <label className="flex flex-col gap-[4px]">
            <span className="text-[12px] text-yap-muted">Альбом</span>
            <input
              type="text"
              value={album}
              onInput={(e) => setAlbum((e.target as HTMLInputElement).value)}
              className="h-[44px] rounded-[10px] border border-yap-border-strong bg-yap-surface px-[12px] text-[14px] text-yap-text outline-none focus:border-yap-accent"
            />
          </label>

          <label className="flex flex-col gap-[4px]">
            <span className="text-[12px] text-yap-muted">Исполнитель альбома</span>
            <input
              type="text"
              value={albumArtist}
              onInput={(e) => setAlbumArtist((e.target as HTMLInputElement).value)}
              className="h-[44px] rounded-[10px] border border-yap-border-strong bg-yap-surface px-[12px] text-[14px] text-yap-text outline-none focus:border-yap-accent"
            />
          </label>

          <div className="grid grid-cols-2 gap-[8px]">
            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] text-yap-muted">Дата / год (YYYY)</span>
              <input
                type="text"
                value={releaseDate}
                onInput={(e) => setReleaseDate((e.target as HTMLInputElement).value)}
                placeholder="2024"
                className="h-[44px] rounded-[10px] border border-yap-border-strong bg-yap-surface px-[12px] text-[14px] text-yap-text outline-none focus:border-yap-accent"
              />
            </label>
            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] text-yap-muted">Жанры (через запятую)</span>
              <input
                type="text"
                value={genres}
                onInput={(e) => setGenres((e.target as HTMLInputElement).value)}
                className="h-[44px] rounded-[10px] border border-yap-border-strong bg-yap-surface px-[12px] text-[14px] text-yap-text outline-none focus:border-yap-accent"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-[8px]">
            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] text-yap-muted">Номер трека</span>
              <input
                type="number"
                min={1}
                value={trackNumber}
                onInput={(e) => setTrackNumber((e.target as HTMLInputElement).value)}
                className="h-[44px] rounded-[10px] border border-yap-border-strong bg-yap-surface px-[12px] text-[14px] text-yap-text outline-none focus:border-yap-accent"
              />
            </label>
            <label className="flex flex-col gap-[4px]">
              <span className="text-[12px] text-yap-muted">Номер диска</span>
              <input
                type="number"
                min={1}
                value={discNumber}
                onInput={(e) => setDiscNumber((e.target as HTMLInputElement).value)}
                className="h-[44px] rounded-[10px] border border-yap-border-strong bg-yap-surface px-[12px] text-[14px] text-yap-text outline-none focus:border-yap-accent"
              />
            </label>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="flex h-[48px] w-full flex-none items-center justify-center gap-[8px] rounded-[12px] bg-yap-accent text-[15px] font-medium text-white hover:bg-yap-accent-hover disabled:opacity-60"
        >
          {saving && <span className="kit-spinner" />}
          <span>Сохранить теги</span>
        </button>
      </form>
    </div>
  );
}
