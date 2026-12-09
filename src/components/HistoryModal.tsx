import { invoke } from '@tauri-apps/api/core';
import { useEffect, useState } from 'preact/hooks';
import { IconX } from '@/components/Icons';
import { TrackRow } from '@/components/TrackRow';
import { useAnimatedSheet } from '@/hooks/useAnimatedSheet';
import { usePlayerStore } from '@/stores/playerStore';
import type { Track } from '@/types/Track';
import { isTauri } from '@/utils/isTauri';

type PlaybackEntry = {
  id: number;
  playedAt: number;
  track: Track;
};

type HistoryModalProps = {
  open: boolean;
  onClose: () => void;
};

export function HistoryModal({ open, onClose }: HistoryModalProps) {
  const {
    rendered,
    requestClose,
    backdropClass,
    backdropStyle,
    sheetEnterClass,
    sheetProps,
    sheetStyle,
  } = useAnimatedSheet({ open, onClose });

  const [history, setHistory] = useState<PlaybackEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const playTrack = usePlayerStore((s) => s.playTrack);

  useEffect(() => {
    if (!open) return;
    if (!isTauri()) {
      setHistory([]);
      return;
    }
    let active = true;
    setLoading(true);
    void invoke<PlaybackEntry[]>('library_playback_history', { before: null })
      .then((res) => {
        if (active) setHistory(res);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  if (!rendered) return null;

  const historyTracks = history.map((h) => h.track);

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
        className={`${sheetEnterClass} flex max-h-[84dvh] w-full max-w-[480px] flex-col rounded-t-[24px] border-t border-yap-border-strong bg-yap-surface-alt px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[10px]`}
      >
        <div className="mx-auto mb-[10px] h-[4px] w-[38px] flex-none rounded-full bg-yap-pill" />
        <div className="mb-[12px] flex flex-none items-center justify-between">
          <h2 className="m-0 text-[17px] font-medium text-yap-text">История прослушиваний</h2>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={() => requestClose()}
            className="flex h-[34px] w-[34px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-elevated hover:text-yap-text"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="min-h-[200px] flex-1 overflow-y-auto [scrollbar-width:none]">
          {loading ? (
            <div className="flex h-[160px] items-center justify-center text-yap-muted">
              <span className="kit-spinner" />
            </div>
          ) : history.length === 0 ? (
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
                    requestClose();
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
