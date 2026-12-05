import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useRef, useState } from 'preact/hooks';
import {
  IconChevronDown,
  IconMore,
  IconPause,
  IconPlay,
  IconRepeat,
  IconShuffle,
  IconSkipBack,
  IconSkipForward,
  IconTrack,
} from '@/components/Icons';
import { PlayerBottomNav } from '@/components/PlayerBottomNav';
import { useHorizontalSwipe } from '@/hooks/useHorizontalSwipe';
import { useSwipeDown } from '@/hooks/useSwipeDown';
import { useTrackCover } from '@/hooks/useTrackCover';
import { usePlayerStore } from '@/stores/playerStore';
import { useTrackActionsStore } from '@/stores/trackActionsStore';
import { formatPlaybackTime } from '@/utils/formatPlaybackTime';
import { getLastLibraryPath } from '@/utils/playerNavigation';

export const Route = createFileRoute('/player')({
  component: PlayerPage,
});

function PlayerPage() {
  const navigate = useNavigate();
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const nextTrackPath = usePlayerStore((s) => s.nextTrackPath);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const prevTrackPath = usePlayerStore((s) => s.prevTrackPath);
  const playing = usePlayerStore((s) => s.playing);
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const setPlaying = usePlayerStore((s) => s.setPlaying);
  const playNext = usePlayerStore((s) => s.playNext);
  const playPrevious = usePlayerStore((s) => s.playPrevious);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);
  const commitSeek = usePlayerStore((s) => s.commitSeek);

  const [draggingTime, setDraggingTime] = useState<number | null>(null);
  const openMenu = useTrackActionsStore((s) => s.openMenu);
  const draggingTimeRef = useRef<number | null>(null);
  const carouselRef = useRef<HTMLDivElement>(null);
  const { coverSrc: coverUrl } = useTrackCover(currentTrackPath ?? undefined);
  const { coverSrc: nextCoverUrl } = useTrackCover(nextTrackPath ?? undefined);
  const { coverSrc: prevCoverUrl } = useTrackCover(prevTrackPath ?? undefined);

  const collapse = () => void navigate({ to: getLastLibraryPath(), replace: true });
  const { swipeProps, swipeStyle } = useSwipeDown({ onDismiss: collapse });
  const { offsetX, animating, horizontalSwipeProps, swipeTrackStyle } = useHorizontalSwipe({
    onSwipeLeft: playNext,
    onSwipeRight: playPrevious,
    canSwipeLeft: Boolean(nextTrackPath || currentTrackPath),
    canSwipeRight: Boolean(prevTrackPath || currentTrackPath),
    slideWidth: carouselRef.current?.clientWidth || 358,
  });

  const totalDuration = duration || currentTrack?.duration || 0;
  const displayTime = draggingTime ?? currentTime;
  const progress =
    totalDuration > 0 ? Math.min(100, Math.max(0, (displayTime / totalDuration) * 100)) : 0;

  const title = currentTrack?.name ?? currentTrackPath?.split(/[\\/]/).pop() ?? 'Ничего не играет';
  const artist =
    currentTrack?.artists && currentTrack.artists.length > 0
      ? currentTrack.artists.join(', ')
      : 'Локальная медиатека';
  const albumTitle = currentTrack?.album ?? 'YAP';

  const nextTitle = nextTrack?.name ?? nextTrackPath?.split(/[\\/]/).pop() ?? title;
  const nextArtist =
    nextTrack?.artists && nextTrack.artists.length > 0
      ? nextTrack.artists.join(', ')
      : artist;
  const prevTitle = prevTrack?.name ?? prevTrackPath?.split(/[\\/]/).pop() ?? title;
  const prevArtist =
    prevTrack?.artists && prevTrack.artists.length > 0
      ? prevTrack.artists.join(', ')
      : artist;
  const showAdjacent = offsetX !== 0 || animating;

  const commitDragSeek = () => {
    const target = draggingTimeRef.current;
    draggingTimeRef.current = null;
    setDraggingTime(null);
    if (target !== null && currentTrackPath) {
      commitSeek(currentTrackPath, target);
    }
  };

  return (
    <main
      {...swipeProps}
      style={swipeStyle}
      className="flex h-full min-h-full flex-col justify-between px-[16px] pb-[max(18px,env(safe-area-inset-bottom))] pt-[6px]"
    >
      <div className="flex-none">
        <div className="mx-auto mb-[6px] h-[4px] w-[36px] rounded-full bg-[#27272a]" />

        <div className="flex h-[40px] items-center justify-between">
          <button
            type="button"
            aria-label="Свернуть плеер"
            onClick={collapse}
            className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-[#101012]/65 text-[#fafafa] hover:bg-[#1c1c1f]"
          >
            <IconChevronDown size={20} />
          </button>

          <div className="flex min-w-0 flex-col items-center px-[12px]">
            <span className="text-[10px] font-normal tracking-[0.06em] text-[#a1a1aa]">
              ИЗ ЛОКАЛЬНОЙ МЕДИАТЕКИ
            </span>
            <span className="max-w-[200px] truncate text-[13px] font-medium text-[#fafafa]">
              {albumTitle}
            </span>
          </div>

          <button
            type="button"
            aria-label="Дополнительно"
            onClick={() => {
              if (currentTrack) openMenu(currentTrack);
            }}
            className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-[#101012]/65 text-[#fafafa] hover:bg-[#1c1c1f]"
          >
            <IconMore size={18} />
          </button>
        </div>
      </div>

      <div className="my-auto flex w-full flex-col gap-[16px] py-[10px]">
        <div
          ref={carouselRef}
          {...horizontalSwipeProps}
          className="-mx-[16px] touch-pan-y select-none overflow-hidden px-[16px]"
        >
          <div style={swipeTrackStyle} className="relative">
            {showAdjacent && prevTrackPath && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-full top-0 flex w-full flex-col gap-[16px] pr-[32px]"
              >
                <div className="flex flex-col items-center">
                  <div className="flex aspect-square max-h-[43dvh] w-full max-w-[350px] items-center justify-center overflow-hidden rounded-[22px] border border-[#1c1c29] bg-[#111526]">
                    {prevCoverUrl ? (
                      <img src={prevCoverUrl} alt="" decoding="async" className="h-full w-full object-cover" />
                    ) : (
                      <IconTrack size={96} className="text-[#3f5bd8]" />
                    )}
                  </div>
                </div>
                <div className="flex flex-col gap-[4px]">
                  <p className="m-0 truncate text-[24px] font-medium leading-[1.21] text-[#fafafa]">
                    {prevTitle}
                  </p>
                  <p className="m-0 truncate text-[16px] font-normal text-[#a1a1aa]">{prevArtist}</p>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-[16px]">
              <div className="flex flex-col items-center">
                <div className="flex aspect-square max-h-[43dvh] w-full max-w-[350px] items-center justify-center overflow-hidden rounded-[22px] border border-[#1c1c29] bg-[#111526]">
                  {coverUrl ? (
                    <img src={coverUrl} alt={title} decoding="async" className="yap-cover-fade h-full w-full object-cover" />
                  ) : (
                    <IconTrack size={96} className="text-[#3f5bd8]" />
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-[4px]">
                <h1 className="m-0 truncate text-[24px] font-medium leading-[1.21] text-[#fafafa]">
                  {title}
                </h1>
                <p className="m-0 truncate text-[16px] font-normal text-[#a1a1aa]">{artist}</p>
              </div>
            </div>

            {showAdjacent && nextTrackPath && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-full top-0 flex w-full flex-col gap-[16px] pl-[32px]"
              >
                <div className="flex flex-col items-center">
                  <div className="flex aspect-square max-h-[43dvh] w-full max-w-[350px] items-center justify-center overflow-hidden rounded-[22px] border border-[#1c1c29] bg-[#111526]">
                    {nextCoverUrl ? (
                      <img src={nextCoverUrl} alt="" decoding="async" className="h-full w-full object-cover" />
                    ) : (
                      <IconTrack size={96} className="text-[#3f5bd8]" />
                    )}
                  </div>
                </div>
                <div className="flex flex-col gap-[4px]">
                  <p className="m-0 truncate text-[24px] font-medium leading-[1.21] text-[#fafafa]">
                    {nextTitle}
                  </p>
                  <p className="m-0 truncate text-[16px] font-normal text-[#a1a1aa]">{nextArtist}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-[14px]">

        <div className="flex flex-col gap-[6px]">
          <div className="relative flex h-[28px] items-center">
            <div className="h-[6px] w-full overflow-hidden rounded-full bg-[#27272a]">
              <div
                className={`h-full w-full origin-left rounded-full bg-[#2f4bbe] ${
                  draggingTime === null ? 'transition-transform duration-150 ease-out' : ''
                }`}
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
              className="pointer-events-none absolute top-1/2 h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#fafafa] shadow-md"
              style={{ left: `${progress}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-[12px] text-[#a1a1aa]">
            <span>{formatPlaybackTime(displayTime)}</span>
            <span>{formatPlaybackTime(totalDuration)}</span>
          </div>
        </div>

        <div className="flex items-center justify-between px-[6px] pt-[2px]">
          <button
            type="button"
            aria-label="Перемешать"
            onClick={toggleShuffle}
            className={`flex h-[46px] w-[46px] items-center justify-center rounded-full active:scale-90 ${
              shuffle ? 'text-[#6e8bf5]' : 'text-[#a1a1aa] hover:text-[#fafafa]'
            }`}
          >
            <IconShuffle size={23} />
          </button>

          <button
            type="button"
            aria-label="Предыдущий трек"
            onClick={playPrevious}
            className="flex h-[54px] w-[54px] items-center justify-center rounded-full text-[#fafafa] hover:bg-[#1c1c1f] active:scale-90"
          >
            <IconSkipBack size={30} />
          </button>

          <button
            type="button"
            aria-label={playing ? 'Пауза' : 'Воспроизвести'}
            onClick={() => setPlaying(!playing)}
            className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-[#fafafa] text-[#050506] active:scale-90"
          >
            {playing ? <IconPause size={30} /> : <IconPlay size={30} className="ml-[3px]" />}
          </button>

          <button
            type="button"
            aria-label="Следующий трек"
            onClick={playNext}
            className="flex h-[54px] w-[54px] items-center justify-center rounded-full text-[#fafafa] hover:bg-[#1c1c1f] active:scale-90"
          >
            <IconSkipForward size={30} />
          </button>

          <button
            type="button"
            aria-label={`Повтор: ${repeat}`}
            onClick={cycleRepeat}
            className={`relative flex h-[46px] w-[46px] items-center justify-center rounded-full active:scale-90 ${
              repeat !== 'off' ? 'text-[#6e8bf5]' : 'text-[#a1a1aa] hover:text-[#fafafa]'
            }`}
          >
            <IconRepeat size={23} />
            {repeat === 'one' && (
              <span className="absolute right-[6px] top-[6px] text-[10px] font-bold">1</span>
            )}
          </button>
        </div>
        </div>
      </div>

      <div className="flex-none pt-[6px]">
        <PlayerBottomNav />
      </div>
    </main>
  );
}
