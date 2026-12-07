import { useRef, useState } from 'preact/hooks';
import { IconMore, IconQueue } from '@/components/Icons';
import { TrackArtwork } from '@/components/TrackArtwork';
import { addTrackToQueue } from '@/stores/playerStore';
import { useTrackActionsStore } from '@/stores/trackActionsStore';
import type { Track } from '@/types/Track';
import { getAnimDuration } from '@/utils/animation';
import { formatPlaybackTime } from '@/utils/formatPlaybackTime';
import { toast } from '@/utils/toast';

type TrackRowProps = {
  track: Track;
  active?: boolean;
  indexNumber?: number;
  subtitle?: string;
  onClick: () => void;
  rightSlot?: preact.ComponentChildren;
  hideMenu?: boolean;
  disableContextMenu?: boolean;
  enableSwipeToQueue?: boolean;
  lazyCover?: boolean;
};

const SWIPE_ENQUEUE_THRESHOLD = 64;

export function TrackRow({
  track,
  active = false,
  indexNumber,
  subtitle,
  onClick,
  rightSlot,
  hideMenu = false,
  disableContextMenu = false,
  enableSwipeToQueue = true,
  lazyCover = true,
}: TrackRowProps) {
  const openMenu = useTrackActionsStore((s) => s.openMenu);
  const format = track.path.split('.').pop()?.toUpperCase() || '';
  const artistText = track.artists.length > 0 ? track.artists.join(', ') : 'Неизвестный исполнитель';
  const secondaryText = subtitle ?? (format ? `${artistText} · ${format}` : artistText);

  const [swipeX, setSwipeX] = useState(0);
  const [swiping, setSwiping] = useState(false);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const startTimeRef = useRef(0);
  const axisRef = useRef<'x' | 'y' | null>(null);
  const swipeXRef = useRef(0);
  const suppressClickRef = useRef(false);

  const beginSwipe = (clientX: number, clientY: number, target: EventTarget | null) => {
    if (!enableSwipeToQueue) return;
    if (target instanceof HTMLElement && target.closest('button')) return;
    startXRef.current = clientX;
    startYRef.current = clientY;
    startTimeRef.current = Date.now();
    axisRef.current = null;
    swipeXRef.current = 0;
    suppressClickRef.current = false;
  };

  const moveSwipe = (clientX: number, clientY: number, e?: Event) => {
    if (!enableSwipeToQueue || startXRef.current === null || startYRef.current === null) return;
    const dx = clientX - startXRef.current;
    const dy = clientY - startYRef.current;

    if (axisRef.current === null) {
      if (dx < -10 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        axisRef.current = 'x';
        suppressClickRef.current = true;
        setSwiping(true);
      } else if (Math.abs(dy) > 10 || dx > 12) {
        axisRef.current = 'y';
        startXRef.current = null;
        startYRef.current = null;
        return;
      } else {
        return;
      }
    }

    if (axisRef.current === 'x') {
      if (e?.cancelable) e.preventDefault();
      const raw = Math.min(0, dx);
      const clamped = raw < -80 ? Math.max(-114, -80 + (raw + 80) * 0.25) : raw;
      swipeXRef.current = clamped;
      setSwipeX(clamped);
    }
  };

  const endSwipe = () => {
    const locked = axisRef.current;
    const dx = swipeXRef.current;
    const elapsed = Date.now() - startTimeRef.current;

    startXRef.current = null;
    startYRef.current = null;
    axisRef.current = null;
    setSwiping(false);

    if (locked === 'x') {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 160);
      const shouldEnqueue = dx <= -SWIPE_ENQUEUE_THRESHOLD || (dx <= -32 && elapsed < 240);
      if (shouldEnqueue) {
        navigator.vibrate?.(12);
        void addTrackToQueue(track)
          .then(() => {
            toast.info(`«${track.name}» добавлен в очередь`);
          })
          .catch(() => {
            toast.error('Не удалось добавить трек в очередь');
          });
      }
    }

    if (swipeXRef.current !== 0) {
      swipeXRef.current = 0;
      setSwipeX(0);
    }
  };

  const snapMs = getAnimDuration(180);
  const swipeHandlers = enableSwipeToQueue
    ? {
        onTouchStart: (e: TouchEvent) => {
          if (e.touches.length !== 1) return;
          beginSwipe(e.touches[0].clientX, e.touches[0].clientY, e.target);
        },
        onTouchMove: (e: TouchEvent) => {
          if (e.touches.length !== 1) return;
          moveSwipe(e.touches[0].clientX, e.touches[0].clientY, e);
        },
        onTouchEnd: endSwipe,
        onTouchCancel: endSwipe,
        onPointerDown: (e: PointerEvent) => {
          if (e.pointerType === 'touch' || e.button !== 0) return;
          beginSwipe(e.clientX, e.clientY, e.target);
        },
        onPointerMove: (e: PointerEvent) => {
          if (e.pointerType === 'touch') return;
          moveSwipe(e.clientX, e.clientY, e);
        },
        onPointerUp: (e: PointerEvent) => {
          if (e.pointerType !== 'touch') endSwipe();
        },
        onPointerCancel: (e: PointerEvent) => {
          if (e.pointerType !== 'touch') endSwipe();
        },
      }
    : {};

  return (
    <div className={`relative w-full rounded-[18px] ${swipeX < 0 ? 'overflow-hidden' : ''}`}>
      {swipeX < 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-end gap-[6px] rounded-[18px] bg-yap-accent px-[18px] text-[13px] font-medium text-white"
        >
          <IconQueue size={18} />
          <span>В очередь</span>
        </div>
      )}

      <div
        role="button"
        tabIndex={0}
        {...swipeHandlers}
        style={
          enableSwipeToQueue
            ? {
                transform: swipeX !== 0 ? `translate3d(${swipeX}px, 0, 0)` : undefined,
                transition:
                  !swiping && snapMs > 0
                    ? `transform ${snapMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
                    : 'none',
              }
            : undefined
        }
        onClick={() => {
          if (suppressClickRef.current) return;
          onClick();
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!disableContextMenu) {
            openMenu(track);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        }}
        className={`yap-list-item relative flex h-[80px] w-full touch-pan-y select-none items-center gap-[12px] overflow-hidden rounded-[18px] py-[11px] pl-[14px] pr-[8px] text-left ${
          active ? 'bg-yap-active-row' : 'bg-yap-surface hover:bg-yap-hover'
        }`}
      >
        {indexNumber !== undefined ? (
          <span
            className={`w-[32px] flex-none text-center text-[15px] font-medium tabular-nums ${
              active ? 'text-yap-accent-light' : 'text-yap-muted'
            }`}
          >
            {indexNumber}
          </span>
        ) : (
          <TrackArtwork
            path={track.path}
            active={active}
            size={48}
            iconSize={22}
            rounded="rounded-[12px]"
            lazy={lazyCover}
          />
        )}

        <div className="min-w-0 flex-1 flex-col gap-[3px]">
          <p
            className={`m-0 truncate text-[15px] font-medium leading-[1.22] ${
              active ? 'text-yap-accent-light' : 'text-yap-text'
            }`}
          >
            {track.name}
          </p>
          <p className="m-0 mt-[3px] truncate text-[13px] font-normal leading-[1.22] text-yap-muted">
            {secondaryText}
          </p>
        </div>

        {rightSlot ?? (
          <div className="flex flex-none items-center gap-[2px]">
            <span className="pr-[4px] text-[13px] font-normal text-yap-muted tabular-nums">
              {track.duration ? formatPlaybackTime(track.duration) : '0:00'}
            </span>
            {!hideMenu && (
              <button
                type="button"
                aria-label="Действия с треком"
                onClick={(e) => {
                  e.stopPropagation();
                  openMenu(track);
                }}
                className="flex h-[36px] w-[34px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-elevated hover:text-yap-text"
              >
                <IconMore size={18} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
