import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'preact/hooks';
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

type DragState = {
  fromIdx: number;
  targetIdx: number;
  deltaY: number;
};

type SwipeRemoveState = {
  idx: number;
  deltaX: number;
  removing?: boolean;
};

const ROW_HEIGHT = 80;
const ROW_GAP = 6;
const ROW_STEP = ROW_HEIGHT + ROW_GAP;
const HOLD_MS = 300;
const SWIPE_REMOVE_THRESHOLD = 84;

function QueuePage() {
  const navigate = useNavigate();
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const queueGeneration = usePlayerStore((s) => s.queueGeneration);
  const jumpToQueueItem = usePlayerStore((s) => s.jumpToQueueItem);
  const moveQueueItem = usePlayerStore((s) => s.moveQueueItem);
  const removeQueueItem = usePlayerStore((s) => s.removeQueueItem);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const shuffleQueue = usePlayerStore((s) => s.shuffleQueue);

  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [generation, setGeneration] = useState(queueGeneration);
  const [totalLength, setTotalLength] = useState(0);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [swipeState, setSwipeState] = useState<SwipeRemoveState | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const generationRef = useRef(generation);
  generationRef.current = generation;
  const queueIndexRef = useRef(queueIndex);
  queueIndexRef.current = queueIndex;

  const holdTimerRef = useRef<number | null>(null);
  const dragActiveRef = useRef(false);
  const suppressClickRef = useRef(false);
  const gestureRef = useRef<{
    idx: number;
    startX: number;
    startY: number;
    lastY: number;
    startScrollTop: number;
    isTouch: boolean;
    mode: 'pending' | 'drag' | 'swipe';
  } | null>(null);
  const latestDragRef = useRef<DragState | null>(null);
  const latestSwipeRef = useRef<SwipeRemoveState | null>(null);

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

  useEffect(() => {
    const clearHold = () => {
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
    };

    const computeDrag = (clientY: number) => {
      const g = gestureRef.current;
      if (!g) return;
      const scrollTop = scrollRef.current?.scrollTop ?? g.startScrollTop;
      const rawDelta = clientY - g.startY + (scrollTop - g.startScrollTop);
      const minDelta = -g.idx * ROW_STEP;
      const maxDelta = Math.max(0, entriesRef.current.length - 1 - g.idx) * ROW_STEP;
      const deltaY = Math.max(minDelta, Math.min(maxDelta, rawDelta));
      const targetIdx = Math.max(
        0,
        Math.min(entriesRef.current.length - 1, g.idx + Math.round(deltaY / ROW_STEP)),
      );
      const next: DragState = { fromIdx: g.idx, targetIdx, deltaY };
      latestDragRef.current = next;
      setDragState(next);
    };

    const finishGesture = () => {
      clearHold();
      const g = gestureRef.current;
      gestureRef.current = null;
      if (!g) return;

      if (g.mode === 'swipe') {
        const finalSwipe = latestSwipeRef.current;
        latestSwipeRef.current = null;
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 140);

        if (finalSwipe && finalSwipe.deltaX <= -SWIPE_REMOVE_THRESHOLD) {
          const removeIdx = finalSwipe.idx;
          setSwipeState({ idx: removeIdx, deltaX: -360, removing: true });
          window.setTimeout(() => {
            setSwipeState((cur) => (cur?.idx === removeIdx ? null : cur));
            setEntries((prev) => prev.filter((_, i) => i !== removeIdx));
            const base = queueIndexRef.current + 1;
            removeQueueItem(base + removeIdx, generationRef.current);
          }, 170);
        } else {
          setSwipeState(null);
        }
        return;
      }

      if (!dragActiveRef.current) return;

      dragActiveRef.current = false;
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 140);

      const finalDrag = latestDragRef.current;
      latestDragRef.current = null;
      setDragState(null);

      if (finalDrag && finalDrag.fromIdx !== finalDrag.targetIdx) {
        const { fromIdx, targetIdx } = finalDrag;
        setEntries((prev) => {
          if (fromIdx < 0 || fromIdx >= prev.length || targetIdx < 0 || targetIdx >= prev.length) {
            return prev;
          }
          const copy = [...prev];
          const [moved] = copy.splice(fromIdx, 1);
          if (!moved) return prev;
          copy.splice(targetIdx, 0, moved);
          return copy;
        });
        const base = queueIndexRef.current + 1;
        moveQueueItem(base + fromIdx, base + targetIdx, generationRef.current);
      }
    };

    const onMove = (clientX: number, clientY: number, isTouch: boolean, e: Event) => {
      const g = gestureRef.current;
      if (!g || g.isTouch !== isTouch) return;
      g.lastY = clientY;

      if (g.mode === 'swipe') {
        if (e.cancelable) e.preventDefault();
        const deltaX = Math.min(0, clientX - g.startX);
        const next: SwipeRemoveState = { idx: g.idx, deltaX };
        latestSwipeRef.current = next;
        setSwipeState(next);
        return;
      }

      if (!dragActiveRef.current) {
        const dx = clientX - g.startX;
        const dy = clientY - g.startY;
        if (dx < -10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
          clearHold();
          g.mode = 'swipe';
          suppressClickRef.current = true;
          if (e.cancelable) e.preventDefault();
          const next: SwipeRemoveState = { idx: g.idx, deltaX: dx };
          latestSwipeRef.current = next;
          setSwipeState(next);
          return;
        }
        if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
          clearHold();
          gestureRef.current = null;
        }
        return;
      }

      if (e.cancelable) e.preventDefault();
      computeDrag(clientY);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      onMove(e.touches[0].clientX, e.touches[0].clientY, true, e);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      onMove(e.clientX, e.clientY, false, e);
    };
    const onTouchEnd = () => {
      if (gestureRef.current?.isTouch) finishGesture();
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' && gestureRef.current && !gestureRef.current.isTouch) {
        finishGesture();
      }
    };

    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchEnd);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    return () => {
      clearHold();
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [moveQueueItem, removeQueueItem]);

  const startHold = (idx: number, clientX: number, clientY: number, isTouch: boolean, target: EventTarget | null) => {
    if (target instanceof HTMLElement && target.closest('button')) return;
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
    }
    dragActiveRef.current = false;
    gestureRef.current = {
      idx,
      startX: clientX,
      startY: clientY,
      lastY: clientY,
      startScrollTop: scrollRef.current?.scrollTop ?? 0,
      isTouch,
      mode: 'pending',
    };
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      const g = gestureRef.current;
      if (!g || g.idx !== idx || g.mode !== 'pending') return;
      g.mode = 'drag';
      dragActiveRef.current = true;
      suppressClickRef.current = true;
      navigator.vibrate?.(18);
      const initial: DragState = { fromIdx: idx, targetIdx: idx, deltaY: 0 };
      latestDragRef.current = initial;
      setDragState(initial);
    }, HOLD_MS);
  };

  const upcomingCount = Math.max(0, totalLength - queueIndex - 1);
  const { swipeProps, swipeStyle } = useSwipeDown({
    onDismiss: () => void navigate({ to: '/player', replace: true }),
    disabled: dragState !== null || swipeState !== null,
  });

  const rowTransform = (idx: number): { transform: string; transition: string; opacity?: number; zIndex?: number } => {
    if (swipeState?.idx === idx) {
      return {
        transform: `translate3d(${swipeState.deltaX}px, 0, 0)`,
        transition: swipeState.removing
          ? 'transform 170ms cubic-bezier(0.22, 1, 0.36, 1), opacity 170ms ease'
          : 'none',
        opacity: swipeState.removing ? 0 : 1,
      };
    }
    if (!dragState) {
      return { transform: 'translate3d(0, 0, 0)', transition: 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)' };
    }
    const { fromIdx, targetIdx, deltaY } = dragState;
    if (idx === fromIdx) {
      return {
        transform: `translate3d(0, ${deltaY}px, 0) scale(1.03)`,
        transition: 'none',
        zIndex: 30,
      };
    }
    if (fromIdx < targetIdx && idx > fromIdx && idx <= targetIdx) {
      return {
        transform: `translate3d(0, ${-ROW_STEP}px, 0)`,
        transition: 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)',
      };
    }
    if (fromIdx > targetIdx && idx >= targetIdx && idx < fromIdx) {
      return {
        transform: `translate3d(0, ${ROW_STEP}px, 0)`,
        transition: 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)',
      };
    }
    return {
      transform: 'translate3d(0, 0, 0)',
      transition: 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1)',
    };
  };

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
        ref={scrollRef}
        data-virtual-scroll
        className={`-mx-[16px] my-[6px] flex min-h-0 flex-1 flex-col gap-[12px] px-[16px] py-[4px] [scrollbar-width:none] ${
          dragState ? 'touch-none overflow-y-hidden' : 'overflow-y-auto'
        }`}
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
              onClick={shuffleQueue}
              className={`flex h-[30px] items-center gap-[6px] rounded-full border px-[10px] text-[12px] font-medium hover:bg-yap-hover ${
                shuffle
                  ? 'border-yap-accent/60 bg-yap-active-row text-yap-accent-light'
                  : 'border-yap-border-strong bg-yap-surface-alt text-yap-text'
              }`}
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
              rowHeight={ROW_HEIGHT}
              gap={ROW_GAP}
              overscan={dragState ? 20 : 5}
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
                const draggingThis = dragState?.fromIdx === idx;
                const swipingThis = swipeState?.idx === idx;
                const motion = rowTransform(idx);
                return (
                  <div className={`relative rounded-[14px] ${swipingThis ? 'overflow-hidden' : ''} ${draggingThis ? 'z-30' : ''}`}>
                    {swipingThis && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 flex items-center justify-end rounded-[14px] bg-yap-danger/90 px-[18px] text-white"
                      >
                        <IconTrash size={18} />
                      </div>
                    )}
                    <div
                      style={motion}
                      onTouchStart={(e) => {
                        if (e.touches.length !== 1) return;
                        startHold(idx, e.touches[0].clientX, e.touches[0].clientY, true, e.target);
                      }}
                      onPointerDown={(e) => {
                        if (e.pointerType === 'touch' || e.button !== 0) return;
                        startHold(idx, e.clientX, e.clientY, false, e.target);
                      }}
                      onContextMenu={(e) => e.preventDefault()}
                      className={`relative select-none touch-pan-y ${
                        draggingThis ? 'rounded-[14px] ring-1 ring-yap-accent/60 shadow-[0_10px_24px_rgba(0,0,0,0.45)]' : ''
                      }`}
                    >
                      <TrackRow
                        track={track}
                        active={draggingThis}
                        disableContextMenu
                        enableSwipeToQueue={false}
                        lazyCover={false}
                        onClick={() => {
                          if (suppressClickRef.current) return;
                          jumpToQueueItem(queueIndex + 1 + idx, generation);
                        }}
                        rightSlot={
                          <div className="flex items-center gap-[8px] text-yap-muted">
                            <span className="text-[12px]">
                              {track.duration ? formatPlaybackTime(track.duration) : ''}
                            </span>
                            <IconQueue size={15} />
                          </div>
                        }
                      />
                    </div>
                  </div>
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
