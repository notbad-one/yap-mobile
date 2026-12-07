import { useRef, useState } from 'preact/hooks';
import {
  IconPause,
  IconPlay,
  IconRepeat,
  IconShuffle,
  IconSkipBack,
  IconSkipForward,
} from '@/components/Icons';
import { usePlayerStore } from '@/stores/playerStore';
import { formatPlaybackTime } from '@/utils/formatPlaybackTime';

export function PlayerSeekBar({
  trackPath,
  fallbackDuration,
}: {
  trackPath: string | null;
  fallbackDuration: number;
}) {
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const commitSeek = usePlayerStore((s) => s.commitSeek);
  const [draggingTime, setDraggingTime] = useState<number | null>(null);
  const draggingTimeRef = useRef<number | null>(null);

  const totalDuration = duration || fallbackDuration;
  const displayTime = draggingTime ?? currentTime;
  const progress =
    totalDuration > 0 ? Math.min(100, Math.max(0, (displayTime / totalDuration) * 100)) : 0;

  const commitDragSeek = () => {
    const target = draggingTimeRef.current;
    draggingTimeRef.current = null;
    if (target !== null && trackPath) {
      commitSeek(trackPath, target);
    }
    setDraggingTime(null);
  };

  return (
    <div className="flex flex-col gap-[6px]">
      <div className="relative flex h-[28px] items-center">
        <div className="h-[6px] w-full overflow-hidden rounded-full bg-yap-elevated">
          <div
            className="h-full w-full origin-left rounded-full bg-yap-accent"
            style={{ transform: `scaleX(${progress / 100})` }}
          />
        </div>
        <input
          type="range"
          min={0}
          max={totalDuration || 1}
          step={0.1}
          value={displayTime}
          aria-label="Позиция воспроизведения"
          onInput={(e) => {
            const pos = Number((e.target as HTMLInputElement).value);
            draggingTimeRef.current = pos;
            setDraggingTime(pos);
          }}
          onPointerUp={commitDragSeek}
          onTouchEnd={commitDragSeek}
          onPointerCancel={commitDragSeek}
          onKeyUp={commitDragSeek}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
        <div
          data-seek-thumb
          className="pointer-events-none absolute top-1/2 h-[18px] w-[18px] -translate-y-1/2 rounded-full bg-yap-text"
          style={{ left: `calc((100% - 18px) * ${progress / 100})` }}
        />
      </div>
      <div className="flex items-center justify-between text-[12px] text-yap-muted tabular-nums">
        <span>{formatPlaybackTime(displayTime)}</span>
        <span>{formatPlaybackTime(totalDuration)}</span>
      </div>
    </div>
  );
}

export function PlayerTransportControls({
  onPrevious,
  onNext,
}: {
  onPrevious?: () => void;
  onNext?: () => void;
} = {}) {
  const playing = usePlayerStore((s) => s.playing);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const setPlaying = usePlayerStore((s) => s.setPlaying);
  const playPrevious = usePlayerStore((s) => s.playPrevious);
  const playNext = usePlayerStore((s) => s.playNext);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);

  return (
    <div className="flex items-center justify-between px-[6px] pt-[2px]">
      <button
        type="button"
        aria-label="Перемешать"
        onClick={toggleShuffle}
        className={`flex h-[46px] w-[46px] items-center justify-center rounded-full active:scale-90 ${
          shuffle ? 'text-yap-accent-light' : 'text-yap-muted hover:text-yap-text'
        }`}
      >
        <IconShuffle size={23} />
      </button>

      <button
        type="button"
        aria-label="Предыдущий трек"
        onClick={onPrevious ?? playPrevious}
        className="flex h-[54px] w-[54px] items-center justify-center rounded-full text-yap-text hover:bg-yap-hover active:scale-90"
      >
        <IconSkipBack size={30} />
      </button>

      <button
        type="button"
        aria-label={playing ? 'Пауза' : 'Воспроизвести'}
        onClick={() => setPlaying(!playing)}
        className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-yap-text text-yap-bg active:scale-90"
      >
        {playing ? <IconPause size={30} /> : <IconPlay size={30} className="ml-[3px]" />}
      </button>

      <button
        type="button"
        aria-label="Следующий трек"
        onClick={onNext ?? playNext}
        className="flex h-[54px] w-[54px] items-center justify-center rounded-full text-yap-text hover:bg-yap-hover active:scale-90"
      >
        <IconSkipForward size={30} />
      </button>

      <button
        type="button"
        aria-label={`Повтор: ${repeat}`}
        onClick={cycleRepeat}
        className={`relative flex h-[46px] w-[46px] items-center justify-center rounded-full active:scale-90 ${
          repeat !== 'off' ? 'text-yap-accent-light' : 'text-yap-muted hover:text-yap-text'
        }`}
      >
        <IconRepeat size={23} />
        {repeat === 'one' && (
          <span className="absolute right-[6px] top-[6px] text-[10px] font-bold">1</span>
        )}
      </button>
    </div>
  );
}
