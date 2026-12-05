import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'preact/hooks';
import { IconChevronDown, IconQueue, IconShuffle, IconTrash } from '@/components/Icons';
import { PlayerBottomNav } from '@/components/PlayerBottomNav';
import { TrackArtwork } from '@/components/TrackArtwork';
import { TrackRow } from '@/components/TrackRow';
import { VirtualList } from '@/components/VirtualList';
import { useSwipeDown } from '@/hooks/useSwipeDown';
import { inspectQueue, usePlayerStore } from '@/stores/playerStore';
import type { Track } from '@/types/Track';
import { formatTrackCount } from '@/utils/collections';
import { formatPlaybackTime } from '@/utils/formatPlaybackTime';
import { getLastLibraryPath } from '@/utils/playerNavigation';

export const Route = createFileRoute('/queue')({
  component: QueuePage,
});

type QueueEntry = { path: string; track?: Track };

function QueuePage() {
  const navigate = useNavigate();
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const queueGeneration = usePlayerStore((s) => s.queueGeneration);
  const jumpToQueueItem = usePlayerStore((s) => s.jumpToQueueItem);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);

  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [generation, setGeneration] = useState(queueGeneration);
  const [totalLength, setTotalLength] = useState(0);

  useEffect(() => {
    let active = true;
    void inspectQueue(Math.max(0, queueIndex + 1))
      .then((res) => {
        if (!active) return;
        setEntries(res.entries);
        setGeneration(res.generation);
        setTotalLength(res.length);
      })
      .catch(() => {
        if (active) setEntries([]);
      });
    return () => {
      active = false;
    };
  }, [queueIndex, queueGeneration, currentTrackPath]);

  const upcomingCount = Math.max(0, totalLength - queueIndex - 1);
  const { swipeProps, swipeStyle } = useSwipeDown({
    onDismiss: () => void navigate({ to: '/player', replace: true }),
  });

  return (
    <main
      {...swipeProps}
      style={swipeStyle}
      className="flex h-full flex-col justify-between px-[16px] pb-[max(18px,env(safe-area-inset-bottom))] pt-[6px]"
    >
      <div className="mx-auto mb-[4px] h-[4px] w-[36px] flex-none rounded-full bg-yap-elevated" />
      <div className="flex h-[44px] flex-none items-center justify-between">
        <div className="flex items-center gap-[10px]">
          <button
            type="button"
            aria-label="Свернуть плеер"
            onClick={() => void navigate({ to: getLastLibraryPath(), replace: true })}
            className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-yap-surface/65 text-yap-text hover:bg-yap-hover"
          >
            <IconChevronDown size={20} />
          </button>
          <h1 className="m-0 text-[18px] font-medium text-yap-text">Очередь</h1>
        </div>

        <button
          type="button"
          onClick={() => setEntries([])}
          className="flex h-[32px] items-center gap-[6px] rounded-full border border-yap-border-strong bg-yap-window px-[12px] text-[12px] font-medium text-yap-muted hover:text-yap-text"
        >
          <IconTrash size={14} />
          <span>Очистить</span>
        </button>
      </div>

      <div
        data-virtual-scroll
        className="my-[10px] flex min-h-0 flex-1 flex-col gap-[12px] overflow-y-auto [scrollbar-width:none]"
      >
        {currentTrack && (
          <section className="flex flex-col gap-[6px]">
            <span className="text-[12px] text-yap-muted">Сейчас играет</span>
            <div className="flex h-[54px] items-center gap-[10px] rounded-[12px] border border-yap-accent/50 bg-yap-active-row px-[10px]">
              <TrackArtwork path={currentTrack.path} active size={38} iconSize={18} />
              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[14px] font-medium text-yap-accent-light">
                  {currentTrack.name}
                </p>
                <p className="m-0 truncate text-[12px] text-yap-muted">
                  {currentTrack.artists.join(', ')}
                </p>
              </div>
              <span className="text-[12px] text-yap-accent-light">
                {currentTrack.duration ? formatPlaybackTime(currentTrack.duration) : '0:00'}
              </span>
            </div>
          </section>
        )}

        <section className="flex flex-col gap-[8px]">
          <div className="flex items-center justify-between">
            <span className="text-[12px] text-yap-muted">
              Далее в очереди · {formatTrackCount(upcomingCount || entries.length)}
            </span>
            <button
              type="button"
              onClick={toggleShuffle}
              className="flex h-[30px] items-center gap-[6px] rounded-full border border-yap-border-strong bg-yap-surface-alt px-[10px] text-[12px] font-medium text-yap-text hover:bg-yap-hover"
            >
              <IconShuffle size={13} />
              <span>Перемешать</span>
            </button>
          </div>

          {entries.length === 0 ? (
            <div className="rounded-[14px] border border-yap-border bg-yap-surface p-[20px] text-center text-[13px] text-yap-muted">
              Очередь пуста
            </div>
          ) : (
            <VirtualList
              items={entries}
              rowHeight={60}
              gap={4}
              getKey={(entry, idx) => `${entry.path}-${idx}`}
              renderItem={(entry, idx) => {
                const fallbackName = entry.path.split(/[\\/]/).pop() ?? 'Трек';
                const track: Track = entry.track ?? {
                  id: idx,
                  name: fallbackName,
                  artists: [],
                  lyrics: [],
                  path: entry.path,
                  album: null,
                  albumId: '',
                  albumArtist: null,
                  discNumber: null,
                  trackNumber: null,
                  genre: null,
                  genres: [],
                  year: null,
                  releaseDate: null,
                  playCount: 0,
                  duration: null,
                  replayGainDb: null,
                };
                return (
                  <TrackRow
                    track={track}
                    lazyCover={false}
                    onClick={() => jumpToQueueItem(queueIndex + 1 + idx, generation)}
                    rightSlot={
                      <div className="flex items-center gap-[8px] text-yap-muted">
                        <span className="text-[12px]">
                          {track.duration ? formatPlaybackTime(track.duration) : ''}
                        </span>
                        <IconQueue size={15} />
                      </div>
                    }
                  />
                );
              }}
            />
          )}
        </section>
      </div>

      <PlayerBottomNav />
    </main>
  );
}
