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
import { useSettingsStore } from '@/stores/settingsStore';
import { formatPlaybackTime } from '@/utils/formatPlaybackTime';
import { getLastLibraryPath } from '@/utils/playerNavigation';

export const Route = createFileRoute('/player')({
  component: PlayerPage,
});

function PlayerSeekBar({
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
    setDraggingTime(null);
    if (target !== null && trackPath) {
      commitSeek(trackPath, target);
    }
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
          className="pointer-events-none absolute top-1/2 h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-yap-text"
          style={{ left: `${progress}%` }}
        />
      </div>
      <div className="flex items-center justify-between text-[12px] text-yap-muted tabular-nums">
        <span>{formatPlaybackTime(displayTime)}</span>
        <span>{formatPlaybackTime(totalDuration)}</span>
      </div>
    </div>
  );
}

function PlayerPage() {
  const navigate = useNavigate();
  const queueGeneration = usePlayerStore((s) => s.queueGeneration);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const nextTrackPath = usePlayerStore((s) => s.nextTrackPath);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const prevTrackPath = usePlayerStore((s) => s.prevTrackPath);
  const playing = usePlayerStore((s) => s.playing);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeat = usePlayerStore((s) => s.repeat);
  const setPlaying = usePlayerStore((s) => s.setPlaying);
  const playNext = usePlayerStore((s) => s.playNext);
  const playPrevious = usePlayerStore((s) => s.playPrevious);
  const toggleShuffle = usePlayerStore((s) => s.toggleShuffle);
  const cycleRepeat = usePlayerStore((s) => s.cycleRepeat);

  const openMenu = useTrackActionsStore((s) => s.openMenu);
  const carouselRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const { coverSrc: coverUrl } = useTrackCover(currentTrackPath ?? undefined, true, 720);
  const { coverSrc: nextCoverUrl } = useTrackCover(nextTrackPath ?? undefined, true, 720);
  const { coverSrc: prevCoverUrl } = useTrackCover(prevTrackPath ?? undefined, true, 720);

  const collapse = () => void navigate({ to: getLastLibraryPath(), replace: true });
  const { swipeProps, swipeStyle } = useSwipeDown({ onDismiss: collapse });
  const trackKey = `${queueGeneration}:${queueIndex}:${currentTrackPath ?? ''}`;
  const { offsetX, animating, horizontalSwipeProps, swipeTrackStyle, consumeDidSwipe, triggerSwipe } = useHorizontalSwipe({
    onSwipeLeft: playNext,
    onSwipeRight: playPrevious,
    canSwipeLeft: Boolean(nextTrackPath || currentTrackPath),
    canSwipeRight: Boolean(prevTrackPath || currentTrackPath),
    slideWidth: 358,
    slideGap: 16,
    containerRef: trackRef,
    trackKey,
  });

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

  return (
    <main
      {...swipeProps}
      style={swipeStyle}
      className="flex h-full min-h-full flex-col justify-between px-[16px] pb-[max(18px,env(safe-area-inset-bottom))] pt-[6px]"
    >
      <div className="flex-none">
        <div className="mx-auto mb-[6px] h-[4px] w-[36px] rounded-full bg-yap-elevated" />

        <div className="flex h-[40px] items-center justify-between">
          <button
            type="button"
            aria-label="Свернуть плеер"
            onClick={collapse}
            className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-yap-surface/65 text-yap-text hover:bg-yap-hover"
          >
            <IconChevronDown size={20} />
          </button>

          <div className="flex min-w-0 flex-col items-center px-[12px]">
            <span className="text-[10px] font-normal tracking-[0.06em] text-yap-muted">
              ИЗ ЛОКАЛЬНОЙ МЕДИАТЕКИ
            </span>
            {currentTrack?.albumId ? (
              <button
                type="button"
                onClick={() =>
                  void navigate({ to: '/albums/$albumId', params: { albumId: currentTrack.albumId } })
                }
                className="max-w-[200px] truncate text-[13px] font-medium text-yap-text hover:text-yap-accent-light active:opacity-75"
              >
                {albumTitle}
              </button>
            ) : (
              <span className="max-w-[200px] truncate text-[13px] font-medium text-yap-text">
                {albumTitle}
              </span>
            )}
          </div>

          <button
            type="button"
            aria-label="Дополнительно"
            onClick={() => {
              if (currentTrack) openMenu(currentTrack);
            }}
            className="flex h-[38px] w-[38px] items-center justify-center rounded-full bg-yap-surface/65 text-yap-text hover:bg-yap-hover"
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
          <div ref={trackRef} style={swipeTrackStyle} className="relative">
            {showAdjacent && prevTrackPath && (
              <div
                aria-hidden="true"
                style={{ right: 'calc(100% + 16px)' }}
                className="pointer-events-none absolute top-0 flex w-full flex-col gap-[16px]"
              >
                <div className="flex flex-col items-center">
                  <div className="flex aspect-square max-h-[43dvh] w-full max-w-[350px] items-center justify-center overflow-hidden rounded-[22px] border border-yap-artwork-border bg-yap-artwork-player">
                    {prevCoverUrl ? (
                      <img src={prevCoverUrl} alt="" decoding="sync" className="h-full w-full object-cover" />
                    ) : (
                      <IconTrack size={96} className="text-yap-search-accent" />
                    )}
                  </div>
                </div>
                <div className="flex flex-col gap-[4px]">
                  <p className="m-0 truncate text-[24px] font-medium leading-[1.21] text-yap-text">
                    {prevTitle}
                  </p>
                  <p className="m-0 truncate text-[16px] font-normal text-yap-muted">{prevArtist}</p>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-[16px]">
              <div className="flex flex-col items-center">
                <div className="flex aspect-square max-h-[43dvh] w-full max-w-[350px] items-center justify-center overflow-hidden rounded-[22px] border border-yap-artwork-border bg-yap-artwork-player">
                  {coverUrl ? (
                    <img src={coverUrl} alt={title} decoding="sync" className="h-full w-full object-cover" />
                  ) : (
                    <IconTrack size={96} className="text-yap-search-accent" />
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-[4px]">
                <h1 className="m-0 min-w-0 text-[24px] font-medium leading-[1.21] text-yap-text">
                  {currentTrack?.albumId ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (consumeDidSwipe()) return;
                        void navigate({
                          to: '/albums/$albumId',
                          params: { albumId: currentTrack.albumId },
                        });
                      }}
                      className="block w-full truncate text-left text-[24px] font-medium leading-[1.21] text-yap-text hover:text-yap-accent-light"
                    >
                      {title}
                    </button>
                  ) : (
                    <span className="block truncate">{title}</span>
                  )}
                </h1>
                {currentTrack && currentTrack.artists.length > 0 ? (
                  <p className="m-0 flex flex-wrap items-center gap-x-[4px] truncate text-[16px] font-normal text-yap-muted">
                    {currentTrack.artists.map((name, idx) => (
                      <span key={`${name}-${idx}`} className="inline-flex max-w-full min-w-0 items-center">
                        <button
                          type="button"
                          onClick={() => {
                            if (consumeDidSwipe()) return;
                            void navigate({ to: '/artists/$artistId', params: { artistId: name } });
                          }}
                          className="truncate text-left text-[16px] font-normal text-yap-muted hover:text-yap-text"
                        >
                          {name}
                        </button>
                        {idx < currentTrack.artists.length - 1 && <span>,</span>}
                      </span>
                    ))}
                  </p>
                ) : (
                  <p className="m-0 truncate text-[16px] font-normal text-yap-muted">{artist}</p>
                )}
              </div>
            </div>

            {showAdjacent && nextTrackPath && (
              <div
                aria-hidden="true"
                style={{ left: 'calc(100% + 16px)' }}
                className="pointer-events-none absolute top-0 flex w-full flex-col gap-[16px]"
              >
                <div className="flex flex-col items-center">
                  <div className="flex aspect-square max-h-[43dvh] w-full max-w-[350px] items-center justify-center overflow-hidden rounded-[22px] border border-yap-artwork-border bg-yap-artwork-player">
                    {nextCoverUrl ? (
                      <img src={nextCoverUrl} alt="" decoding="sync" className="h-full w-full object-cover" />
                    ) : (
                      <IconTrack size={96} className="text-yap-search-accent" />
                    )}
                  </div>
                </div>
                <div className="flex flex-col gap-[4px]">
                  <p className="m-0 truncate text-[24px] font-medium leading-[1.21] text-yap-text">
                    {nextTitle}
                  </p>
                  <p className="m-0 truncate text-[16px] font-normal text-yap-muted">{nextArtist}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-[14px]">
        <PlayerSeekBar trackPath={currentTrackPath} fallbackDuration={currentTrack?.duration || 0} />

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
            onClick={() => {
              const { currentTime, prevTrackPath: prevPath } = usePlayerStore.getState();
              const restart = useSettingsStore.getState().restartOnPrevious;
              if ((restart && currentTime > 5) || (!prevPath && !currentTrackPath)) {
                playPrevious();
              } else {
                triggerSwipe('right');
              }
            }}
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
            onClick={() => triggerSwipe('left')}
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
        </div>
      </div>

      <div className="flex-none pt-[6px]">
        <PlayerBottomNav />
      </div>
    </main>
  );
}
