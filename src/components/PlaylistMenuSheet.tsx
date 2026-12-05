import { useNavigate } from '@tanstack/react-router';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  IconChevronLeft,
  IconEdit,
  IconFolder,
  IconList,
  IconPlaylist,
  IconPlusCircle,
  IconQueue,
  IconTrash,
} from '@/components/Icons';
import { Switch } from '@/components/Switch';
import { TrackArtwork } from '@/components/TrackArtwork';
import { useAnimatedSheet } from '@/hooks/useAnimatedSheet';
import { invalidateCatalog, useCollections } from '@/hooks/useLibrary';
import { addTrackToQueue } from '@/stores/playerStore';
import { usePlaylistActionsStore } from '@/stores/playlistActionsStore';
import { changePlaylists, usePlaylistStore } from '@/stores/playlistStore';
import type { Track } from '@/types/Track';
import { formatTrackCount } from '@/utils/collections';
import { isTauri } from '@/utils/isTauri';
import { toast } from '@/utils/toast';

export function PlaylistMenuSheet() {
  const navigate = useNavigate();
  const active = usePlaylistActionsStore((s) => s.active);
  const close = usePlaylistActionsStore((s) => s.close);
  const storePlaylists = usePlaylistStore((s) => s.playlists);
  const collectionPlaylists = useCollections('playlist')?.data ?? [];

  const [subview, setSubview] = useState<'menu' | 'rename' | 'copyTo'>('menu');
  const [renameValue, setRenameValue] = useState('');
  const [busy, setBusy] = useState(false);

  const lastActiveRef = useRef(active);
  if (active) lastActiveRef.current = active;

  const {
    rendered,
    requestClose,
    backdropClass,
    backdropStyle,
    sheetEnterClass,
    sheetProps,
    sheetStyle,
  } = useAnimatedSheet({ open: Boolean(active), onClose: close });

  useEffect(() => {
    if (!active) return;
    setSubview('menu');
    setRenameValue(active.playlist.name);
    setBusy(false);
    void changePlaylists({ type: 'list' }).catch(() => undefined);
  }, [active]);

  const currentActive = active ?? lastActiveRef.current;
  if (!rendered || !currentActive) return null;

  const { playlist, mode, tracks: suppliedTracks, onAddTracks, onEditTracks, onDeleted } = currentActive;
  const numericId = Number(playlist.id);
  const storeItem = storePlaylists.find((p) => p.id === numericId);
  const displayName = storeItem?.name ?? playlist.name;
  const mixEnabled = storeItem?.mixEnabled ?? false;
  const metaText = formatTrackCount(playlist.trackCount);

  const loadTracks = async (): Promise<Track[]> => {
    if (suppliedTracks && suppliedTracks.length > 0) return suppliedTracks;
    if (!isTauri()) return [];
    return invoke<Track[]>('library_collection_tracks', { kind: 'playlist', id: playlist.id });
  };

  const handleToggleMix = async (enabled: boolean) => {
    if (Number.isNaN(numericId)) return;
    try {
      await changePlaylists({ type: 'setMix', id: numericId, enabled });
      toast.info(enabled ? 'Режим микса включён' : 'Режим микса выключен');
    } catch (error) {
      toast.error('Не удалось изменить режим микса', error);
    }
  };

  const handleRenameSubmit = async (e: Event) => {
    e.preventDefault();
    const next = renameValue.trim();
    if (!next || Number.isNaN(numericId) || busy) {
      setSubview('menu');
      return;
    }
    if (next === displayName) {
      requestClose();
      return;
    }
    setBusy(true);
    try {
      await changePlaylists({ type: 'rename', id: numericId, name: next });
      invalidateCatalog();
      toast.info('Плейлист переименован');
      requestClose();
    } catch (error) {
      toast.error('Не удалось переименовать плейлист', error);
      setBusy(false);
    }
  };

  const handleQueue = async () => {
    try {
      const list = await loadTracks();
      if (list.length === 0) {
        toast.info('В плейлисте нет треков');
        requestClose();
        return;
      }
      for (const track of list) {
        await addTrackToQueue(track);
      }
      toast.info('Плейлист добавлен в очередь');
      requestClose();
    } catch (error) {
      toast.error('Не удалось добавить в очередь', error);
    }
  };

  const handleDuplicate = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const list = await loadTracks();
      const copyName = `${displayName} (копия)`;
      const updated = await changePlaylists({ type: 'create', name: copyName, mixEnabled });
      const created = updated.find((p) => p.name === copyName) ?? updated[updated.length - 1];
      if (created) {
        for (const t of list) {
          await changePlaylists({ type: 'add', id: created.id, trackId: t.id });
        }
      }
      invalidateCatalog();
      toast.info('Копия плейлиста создана');
      requestClose();
    } catch (error) {
      toast.error('Не удалось создать копию', error);
      setBusy(false);
    }
  };

  const handleCopyToOther = async (targetId: number, targetName: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const list = await loadTracks();
      if (list.length === 0) {
        toast.info('В плейлисте нет треков');
        requestClose();
        return;
      }
      for (const t of list) {
        await changePlaylists({ type: 'add', id: targetId, trackId: t.id });
      }
      invalidateCatalog();
      toast.info(`Треки добавлены в «${targetName}»`);
      requestClose();
    } catch (error) {
      toast.error('Не удалось добавить треки', error);
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (Number.isNaN(numericId) || busy) return;
    setBusy(true);
    try {
      await changePlaylists({ type: 'delete', id: numericId });
      invalidateCatalog();
      toast.info('Плейлист удалён');
      requestClose(() => onDeleted?.());
    } catch (error) {
      toast.error('Не удалось удалить плейлист', error);
      setBusy(false);
    }
  };

  const otherPlaylists = storePlaylists.filter((p) => p.id !== numericId);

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
        className={`${sheetEnterClass} max-h-[85dvh] w-full max-w-[480px] overflow-y-auto rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[10px] [scrollbar-width:none]`}
      >
        <div className="mx-auto mb-[14px] h-[4px] w-[38px] rounded-full bg-yap-pill" />

        <div className="mb-[12px] flex items-center gap-[12px] border-b border-yap-border pb-[14px]">
          <TrackArtwork
            path={playlist.coverPath ?? suppliedTracks?.[0]?.path}
            kind="playlist"
            active
            size={46}
            iconSize={20}
            rounded="rounded-[10px]"
          />
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-[16px] font-medium text-yap-text">{displayName}</p>
            <p className="m-0 truncate text-[13px] text-yap-muted">
              {mode === 'settings' ? `Настройки · ${metaText}` : metaText}
            </p>
          </div>
          {subview !== 'menu' && (
            <button
              type="button"
              aria-label="Назад"
              onClick={() => setSubview('menu')}
              className="flex h-[32px] w-[32px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-elevated hover:text-yap-text"
            >
              <IconChevronLeft size={18} />
            </button>
          )}
        </div>

        {subview === 'rename' ? (
          <form onSubmit={(e) => void handleRenameSubmit(e)} className="flex flex-col gap-[12px]">
            <label className="text-[13px] font-medium text-yap-muted">Название плейлиста</label>
            <input
              type="text"
              value={renameValue}
              autoFocus
              onInput={(e) => setRenameValue((e.target as HTMLInputElement).value)}
              className="h-[46px] w-full rounded-[12px] border border-yap-border-strong bg-yap-surface px-[12px] text-[15px] text-yap-text outline-none focus:border-yap-accent"
            />
            <div className="flex gap-[8px]">
              <button
                type="button"
                onClick={() => setSubview('menu')}
                className="h-[44px] flex-1 rounded-[12px] border border-yap-border-strong bg-yap-window text-[14px] font-medium text-yap-text"
              >
                Отмена
              </button>
              <button
                type="submit"
                disabled={busy || !renameValue.trim()}
                className="flex h-[44px] flex-1 items-center justify-center gap-[8px] rounded-[12px] bg-yap-accent text-[14px] font-medium text-white disabled:opacity-50"
              >
                {busy && <span className="kit-spinner text-[14px]" />}
                <span>Сохранить</span>
              </button>
            </div>
          </form>
        ) : subview === 'copyTo' ? (
          <div className="flex flex-col gap-[4px]">
            {otherPlaylists.length === 0 ? (
              <div className="py-[18px] text-center">
                <p className="m-0 text-[13px] text-yap-muted">Нет других плейлистов</p>
              </div>
            ) : (
              otherPlaylists.map((target) => {
                const count = collectionPlaylists.find((c) => Number(c.id) === target.id)?.trackCount;
                return (
                  <button
                    key={target.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCopyToOther(target.id, target.name)}
                    className="flex h-[48px] w-full items-center gap-[12px] rounded-[12px] px-[10px] text-left hover:bg-yap-hover"
                  >
                    <IconPlaylist size={18} className="text-yap-accent-light" />
                    <span className="min-w-0 flex-1 truncate text-[15px] text-yap-text">
                      {target.name}
                    </span>
                    {count !== undefined && (
                      <span className="text-[12px] text-yap-muted">
                        {formatTrackCount(count)}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-[2px]">
            <div className="mb-[6px] flex items-center justify-between rounded-[12px] bg-yap-surface px-[12px] py-[10px]">
              <div className="min-w-0 pr-[10px]">
                <p className="m-0 text-[14px] font-medium text-yap-text">Режим микса</p>
                <p className="m-0 text-[12px] text-yap-muted">Плавные переходы между треками</p>
              </div>
              <Switch
                checked={mixEnabled}
                onChange={(val) => void handleToggleMix(val)}
                ariaLabel="Режим микса"
              />
            </div>

            {mode === 'settings' && (
              <button
                type="button"
                onClick={() => {
                  requestClose(() => {
                    void navigate({ to: '/playlists/$playlistId', params: { playlistId: playlist.id } });
                  });
                }}
                className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
              >
                <IconPlaylist size={20} className="text-yap-muted" />
                <span>Открыть плейлист</span>
              </button>
            )}

            {onAddTracks && (
              <button
                type="button"
                onClick={() => {
                  requestClose(() => onAddTracks());
                }}
                className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
              >
                <IconPlusCircle size={20} className="text-yap-muted" />
                <span>Добавить в этот плейлист</span>
              </button>
            )}

            {onEditTracks && (
              <button
                type="button"
                onClick={() => {
                  requestClose(() => onEditTracks());
                }}
                className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
              >
                <IconList size={20} className="text-yap-muted" />
                <span>Изменить треки</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setRenameValue(displayName);
                setSubview('rename');
              }}
              className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
            >
              <IconEdit size={20} className="text-yap-muted" />
              <span>Переименовать</span>
            </button>

            <button
              type="button"
              onClick={() => void handleQueue()}
              className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
            >
              <IconQueue size={20} className="text-yap-muted" />
              <span>Добавить в очередь</span>
            </button>

            <button
              type="button"
              onClick={() => setSubview('copyTo')}
              className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
            >
              <IconPlaylist size={20} className="text-yap-muted" />
              <span>Добавить в другой плейлист</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDuplicate()}
              className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-text hover:bg-yap-hover"
            >
              <IconFolder size={20} className="text-yap-muted" />
              <span>Создать копию</span>
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDelete()}
              className="flex h-[48px] w-full items-center gap-[14px] rounded-[12px] px-[10px] text-left text-[15px] text-yap-danger-text hover:bg-yap-hover"
            >
              <IconTrash size={20} className="text-yap-danger-text" />
              <span>Удалить плейлист</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
