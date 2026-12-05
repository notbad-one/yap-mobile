import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'preact/hooks';
import { IconX } from '@/components/Icons';
import { TrackRow } from '@/components/TrackRow';
import { usePlayerStore } from '@/stores/playerStore';
import { useSettingsStore } from '@/stores/settingsStore';
import type { Track } from '@/types/Track';
import { isTauri } from '@/utils/isTauri';

type PlaybackEntry = {
  id: number;
  playedAt: number;
  track: Track;
};

type MetadataLogEntry = {
  track: Track;
  status: string;
};

type MetadataLogPage = {
  entries: MetadataLogEntry[];
  scanned: number;
  total: number;
  updated: number;
  issues: number;
};

type HistoryModalProps = {
  open: boolean;
  onClose: () => void;
};

export function HistoryModal({ open, onClose }: HistoryModalProps) {
  const [tab, setTab] = useState<'history' | 'metadata'>('history');
  const [history, setHistory] = useState<PlaybackEntry[]>([]);
  const [metaLog, setMetaLog] = useState<MetadataLogPage | null>(null);
  const [loading, setLoading] = useState(false);

  const musicFolders = useSettingsStore((s) => s.musicFolders);
  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const playTrack = usePlayerStore((s) => s.playTrack);

  useEffect(() => {
    if (!open) return;
    if (!isTauri()) {
      setHistory([]);
      setMetaLog(null);
      return;
    }
    let active = true;
    setLoading(true);
    if (tab === 'history') {
      void invoke<PlaybackEntry[]>('library_playback_history', { before: null })
        .then((res) => {
          if (active) setHistory(res);
        })
        .catch(() => undefined)
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      const folder = musicFolders[0] ?? '';
      void invoke<MetadataLogPage>('library_metadata_log', { folder, before: null })
        .then((res) => {
          if (active) setMetaLog(res);
        })
        .catch(() => undefined)
        .finally(() => {
          if (active) setLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [open, tab, musicFolders]);

  if (!open) return null;

  const historyTracks = history.map((h) => h.track);

  return (
    <div
      className="yap-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-black/70"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="yap-sheet-enter flex max-h-[84dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[14px]"
      >
        <div className="mb-[12px] flex flex-none items-center justify-between">
          <h2 className="m-0 text-[17px] font-medium text-yap-text">История и журнал</h2>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            className="flex h-[34px] w-[34px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-elevated"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="mb-[12px] grid flex-none grid-cols-2 gap-[6px] rounded-[12px] bg-yap-surface p-[4px]">
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`h-[36px] rounded-[9px] text-[13px] font-medium ${
              tab === 'history' ? 'bg-yap-accent text-white' : 'text-yap-muted'
            }`}
          >
            История прослушиваний
          </button>
          <button
            type="button"
            onClick={() => setTab('metadata')}
            className={`h-[36px] rounded-[9px] text-[13px] font-medium ${
              tab === 'metadata' ? 'bg-yap-accent text-white' : 'text-yap-muted'
            }`}
          >
            Журнал метаданных
          </button>
        </div>

        <div className="min-h-[200px] flex-1 overflow-y-auto [scrollbar-width:none]">
          {loading ? (
            <div className="flex h-[160px] items-center justify-center text-yap-muted">
              <span className="kit-spinner" />
            </div>
          ) : tab === 'history' ? (
            history.length === 0 ? (
              <div className="flex h-[160px] items-center justify-center text-[13px] text-yap-muted">
                История воспроизведения пуста
              </div>
            ) : (
              <div className="flex flex-col gap-[4px]">
                {history.map((item) => (
                  <TrackRow
                    key={item.id}
                    track={item.track}
                    active={currentTrackPath === item.track.path}
                    onClick={() => {
                      playTrack(item.track, historyTracks);
                      onClose();
                    }}
                  />
                ))}
              </div>
            )
          ) : !metaLog || metaLog.entries.length === 0 ? (
            <div className="flex h-[160px] items-center justify-center text-[13px] text-yap-muted">
              Записей о метаданных пока нет
            </div>
          ) : (
            <div className="flex flex-col gap-[8px]">
              <div className="grid grid-cols-3 gap-[6px] text-center">
                <div className="rounded-[10px] bg-yap-surface p-[8px]">
                  <p className="m-0 text-[16px] font-medium text-yap-accent-light">{metaLog.scanned}</p>
                  <p className="m-0 text-[11px] text-yap-muted">Проверено</p>
                </div>
                <div className="rounded-[10px] bg-yap-surface p-[8px]">
                  <p className="m-0 text-[16px] font-medium text-yap-accent-light">{metaLog.updated}</p>
                  <p className="m-0 text-[11px] text-yap-muted">Обновлено</p>
                </div>
                <div className="rounded-[10px] bg-yap-surface p-[8px]">
                  <p className="m-0 text-[16px] font-medium text-yap-danger-text">{metaLog.issues}</p>
                  <p className="m-0 text-[11px] text-yap-muted">Ошибок</p>
                </div>
              </div>
              {metaLog.entries.slice(0, 50).map((entry, idx) => (
                <div
                  key={`${entry.track.path}-${idx}`}
                  className="flex items-center justify-between gap-[8px] rounded-[10px] bg-yap-surface px-[12px] py-[8px]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="m-0 truncate text-[13px] font-medium text-yap-text">
                      {entry.track.name}
                    </p>
                    <p className="m-0 truncate text-[11px] text-yap-muted">
                      {entry.track.artists.join(', ')}
                    </p>
                  </div>
                  <span className="rounded-full bg-yap-hover px-[8px] py-[2px] text-[11px] text-yap-muted">
                    {entry.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
