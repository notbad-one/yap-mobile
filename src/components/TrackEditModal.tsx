import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import { IconRefresh, IconX } from '@/components/Icons';
import { useAnimatedSheet } from '@/hooks/useAnimatedSheet';
import { invalidateCatalog, tracksByPaths } from '@/hooks/useLibrary';
import { metadataResolverConfig, useSettingsStore } from '@/stores/settingsStore';
import { useTrackActionsStore } from '@/stores/trackActionsStore';
import type { Track } from '@/types/Track';
import {
  hasAndroidAllFilesAccess,
  isAndroidStorageBridgeAvailable,
  requestAndroidAllFilesAccess,
  rescanAndroidMediaFile,
} from '@/utils/androidStorage';
import { isTauri } from '@/utils/isTauri';
import { toast } from '@/utils/toast';

export type TagWriteOutcome = {
  wroteFile: boolean;
  permissionDenied: boolean;
  writeError: string | null;
  path?: string | null;
};

export type EnrichTrackResult = TagWriteOutcome & {
  updated: boolean;
  searchError?: string | null;
  searchedQuery?: string | null;
};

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
  const [autoTagging, setAutoTagging] = useState(false);
  const [storageBridgeAvailable] = useState(() => isAndroidStorageBridgeAvailable());
  const [allFilesAccess, setAllFilesAccess] = useState(() => hasAndroidAllFilesAccess());

  const applyTrackToForm = (t: Track) => {
    setName(t.name);
    setArtists(t.artists.join(', '));
    setAlbum(t.album ?? '');
    setAlbumArtist(t.albumArtist ?? '');
    setReleaseDate(t.releaseDate ?? (t.year ? String(t.year) : ''));
    setGenres(t.genres.length > 0 ? t.genres.join(', ') : (t.genre ?? ''));
    setTrackNumber(t.trackNumber ? String(t.trackNumber) : '');
    setDiscNumber(t.discNumber ? String(t.discNumber) : '');
  };

  useEffect(() => {
    if (!track) return;
    applyTrackToForm(track);
    setAllFilesAccess(hasAndroidAllFilesAccess());
  }, [track]);

  useEffect(() => {
    if (!rendered || !storageBridgeAvailable) return;
    const syncAccess = () => setAllFilesAccess(hasAndroidAllFilesAccess());
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncAccess();
    };
    window.addEventListener('focus', syncAccess);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', syncAccess);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [rendered, storageBridgeAvailable]);

  const activeTrack = track ?? lastTrackRef.current;
  if (!rendered || !activeTrack) return null;

  const handleRequestStorageAccess = () => {
    const status = requestAndroidAllFilesAccess();
    if (status === 'granted') {
      setAllFilesAccess(true);
      toast.info('Доступ к файлам уже разрешён');
    } else if (status.startsWith('error:')) {
      toast.error(status.slice(6));
    } else {
      toast.info('Разрешите «Доступ ко всем файлам» в открывшемся окне Android');
    }
  };

  const handleAutoTag = async () => {
    if (autoTagging || saving) return;
    if (!isTauri()) {
      toast.info('Автоподбор тегов доступен в нативном приложении');
      return;
    }
    const { metadataSource } = useSettingsStore.getState();
    if (metadataSource === 'off') {
      toast.error('Поиск метаданных отключён в настройках');
      return;
    }
    setAutoTagging(true);
    try {
      const result = await invoke<EnrichTrackResult>('library_enrich_track', {
        trackId: activeTrack.id,
        resolver: metadataResolverConfig(),
        force: true,
      });
      if (result.updated) {
        const [refreshed] = await tracksByPaths([activeTrack.path]);
        if (refreshed) {
          applyTrackToForm(refreshed);
        }
        invalidateCatalog();
      }
      if (result.wroteFile) {
        rescanAndroidMediaFile(result.path ?? activeTrack.path);
        toast.info('Теги и обложка записаны в файл');
      } else if (result.permissionDenied) {
        setAllFilesAccess(false);
        toast.error(
          'Теги сохранены только в приложении: нет доступа к записи в файл',
          'Нажмите «Разрешить» выше, чтобы выдавать доступ к аудиофайлам',
        );
      } else if (result.updated) {
        toast.info('Теги обновлены только в медиатеке', {
          description: result.writeError ?? 'Формат или права файла не позволили перезаписать аудиофайл',
        });
      } else if (result.searchError) {
        toast.error('Ошибка поиска тегов', result.searchError);
      } else {
        toast.info('Новые теги для этого трека не найдены', {
          description: result.searchedQuery ? `Искали: ${result.searchedQuery}` : undefined,
        });
      }
    } catch (error) {
      toast.error('Не удалось подобрать теги', error);
    } finally {
      setAutoTagging(false);
    }
  };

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
      const result = await invoke<TagWriteOutcome>('library_edit_track', {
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
      if (result.wroteFile) {
        rescanAndroidMediaFile(result.path ?? activeTrack.path);
        toast.info('Теги сохранены в файл и медиатеку');
        requestClose();
      } else if (result.permissionDenied) {
        setAllFilesAccess(false);
        toast.error(
          'Теги сохранены только в приложении: нет доступа к файлу',
          'Нажмите «Разрешить» выше, чтобы записывать изменения в сам аудиофайл',
        );
      } else {
        toast.info('Теги сохранены только в медиатеке', {
          description: result.writeError ?? 'Формат файла не поддерживает запись тегов',
        });
        requestClose();
      }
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
          {storageBridgeAvailable && !allFilesAccess && (
            <div className="flex items-center justify-between gap-[10px] rounded-[12px] border border-yap-accent/40 bg-yap-active-row px-[12px] py-[10px]">
              <div className="min-w-0 flex-1">
                <p className="m-0 text-[13px] font-medium text-yap-text">Нет доступа к записи в файл</p>
                <p className="m-0 text-[11px] text-yap-muted">
                  Разрешите доступ ко всем файлам Android, чтобы сохранять теги прямо в аудиофайл
                </p>
              </div>
              <button
                type="button"
                onClick={handleRequestStorageAccess}
                className="h-[32px] flex-none rounded-[8px] bg-yap-accent px-[10px] text-[12px] font-medium text-white hover:bg-yap-accent-hover"
              >
                Разрешить
              </button>
            </div>
          )}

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

        <div className="flex flex-none gap-[8px]">
          <button
            type="button"
            disabled={saving || autoTagging}
            onClick={() => void handleAutoTag()}
            className="flex h-[48px] flex-none items-center justify-center gap-[6px] rounded-[12px] border border-yap-accent/50 bg-yap-active-row px-[14px] text-[14px] font-medium text-yap-accent-light hover:bg-yap-hover disabled:opacity-60"
          >
            {autoTagging ? <span className="kit-spinner text-[14px]" /> : <IconRefresh size={16} />}
            <span>Автотеги</span>
          </button>
          <button
            type="submit"
            disabled={saving || autoTagging}
            className="flex h-[48px] flex-1 items-center justify-center gap-[8px] rounded-[12px] bg-yap-accent text-[15px] font-medium text-white hover:bg-yap-accent-hover disabled:opacity-60"
          >
            {saving && <span className="kit-spinner" />}
            <span>Сохранить теги</span>
          </button>
        </div>
      </form>
    </div>
  );
}
