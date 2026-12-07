import { useNavigate } from '@tanstack/react-router';
import { useRef } from 'preact/hooks';
import { IconDisc, IconPause, IconPlay, IconSkipForward } from '@/components/Icons';
import { useHorizontalSwipe } from '@/hooks/useHorizontalSwipe';
import { useTrackCover } from '@/hooks/useTrackCover';
import { usePlayerStore } from '@/stores/playerStore';
import { cancelPlayerCollapse } from '@/stores/playerTransitionStore';
import { formatPlaybackTime } from '@/utils/formatPlaybackTime';

function MiniPlayerSubtitle({ artist, fallbackDuration }: { artist: string; fallbackDuration: number }) {
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const totalDuration = duration || fallbackDuration;
  return (
    <p className="m-0 mt-[3px] truncate text-[13px] font-normal leading-[1.22] text-yap-muted tabular-nums">
      {artist} · {formatPlaybackTime(currentTime)} / {formatPlaybackTime(totalDuration)}
    </p>
  );
}

function MiniPlayerProgress({ fallbackDuration }: { fallbackDuration: number }) {
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const totalDuration = duration || fallbackDuration;
  const progress =
    totalDuration > 0 ? Math.min(100, Math.max(0, (currentTime / totalDuration) * 100)) : 0;
  return (
    <div className="h-[4px] w-full overflow-hidden rounded-[4px] bg-yap-elevated">
      <div
        className="h-full w-full origin-left rounded-[4px] bg-yap-search-accent"
        style={{ transform: `scaleX(${progress / 100})` }}
      />
    </div>
  );
}

export function MiniPlayer() {
  const navigate = useNavigate();
  const trackRef = useRef<HTMLDivElement>(null);
  const queueGeneration = usePlayerStore((s) => s.queueGeneration);
  const queueIndex = usePlayerStore((s) => s.queueIndex);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const nextTrack = usePlayerStore((s) => s.nextTrack);
  const nextTrackPath = usePlayerStore((s) => s.nextTrackPath);
  const prevTrack = usePlayerStore((s) => s.prevTrack);
  const prevTrackPath = usePlayerStore((s) => s.prevTrackPath);
  const playing = usePlayerStore((s) => s.playing);
  const setPlaying = usePlayerStore((s) => s.setPlaying);
  const playNext = usePlayerStore((s) => s.playNext);
  const playPrevious = usePlayerStore((s) => s.playPrevious);

  const { coverSrc: coverUrl } = useTrackCover(currentTrackPath ?? undefined, true, 160);
  const { coverSrc: nextCoverUrl } = useTrackCover(nextTrackPath ?? undefined, true, 160);
  const { coverSrc: prevCoverUrl } = useTrackCover(prevTrackPath ?? undefined, true, 160);
  const trackKey = `${queueGeneration}:${queueIndex}:${currentTrackPath ?? ''}`;
  const { offsetX, animating, horizontalSwipeProps, swipeTrackStyle, consumeDidSwipe, triggerSwipe } = useHorizontalSwipe({
    onSwipeLeft: playNext,
    onSwipeRight: playPrevious,
    canSwipeLeft: Boolean(nextTrackPath || currentTrackPath),
    canSwipeRight: Boolean(prevTrackPath || currentTrackPath),
    slideWidth: 250,
    slideGap: 16,
    containerRef: trackRef,
    trackKey,
    threshold: 48,
  });

  if (!currentTrack && !currentTrackPath) {
    return null;
  }

  const title = currentTrack?.name ?? currentTrackPath?.split(/[\\/]/).pop() ?? 'Без названия';
  const artist =
    currentTrack?.artists && currentTrack.artists.length > 0
      ? currentTrack.artists.join(', ')
      : 'Локальный трек';
  const fallbackDuration = currentTrack?.duration || 0;
  const nextTitle = nextTrack?.name ?? nextTrackPath?.split(/[\\/]/).pop() ?? title;
  const nextArtist =
    nextTrack?.artists && nextTrack.artists.length > 0 ? nextTrack.artists.join(', ') : artist;
  const nextDuration = nextTrack?.duration || 0;
  const prevTitle = prevTrack?.name ?? prevTrackPath?.split(/[\\/]/).pop() ?? title;
  const prevArtist =
    prevTrack?.artists && prevTrack.artists.length > 0 ? prevTrack.artists.join(', ') : artist;
  const prevDuration = prevTrack?.duration || 0;
  const showAdjacent = offsetX !== 0 || animating;

  return (
    <div
      role="button"
      tabIndex={0}
      {...horizontalSwipeProps}
      onClick={() => {
        if (consumeDidSwipe()) return;
        cancelPlayerCollapse();
        void navigate({ to: '/player' });
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          void navigate({ to: '/player' });
        }
      }}
      className="flex h-[80px] w-full touch-pan-y select-none flex-col justify-between overflow-hidden rounded-[18px] border border-yap-border-strong bg-yap-window px-[14px] py-[11px]"
    >
      <div className="flex w-full items-center justify-between gap-[12px]">
        <div className="min-w-0 flex-1 overflow-hidden">
          <div ref={trackRef} style={swipeTrackStyle} className="relative">
            {showAdjacent && prevTrackPath && (
              <div
                aria-hidden="true"
                style={{ right: 'calc(100% + 16px)' }}
                className="pointer-events-none absolute top-0 flex w-full items-center gap-[12px]"
              >
                <div className="flex h-[48px] w-[48px] flex-none items-center justify-center overflow-hidden rounded-[12px] bg-yap-accent">
                  {prevCoverUrl ? (
                    <img src={prevCoverUrl} alt="" decoding="sync" className="h-full w-full object-cover" />
                  ) : (
                    <IconDisc size={24} className="text-white" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[15px] font-medium leading-[1.22] text-yap-text">
                    {prevTitle}
                  </p>
                  <p className="m-0 mt-[3px] truncate text-[13px] font-normal leading-[1.22] text-yap-muted tabular-nums">
                    {prevArtist} · 0:00 / {formatPlaybackTime(prevDuration)}
                  </p>
                </div>
              </div>
            )}

            <div className="flex min-w-0 items-center gap-[12px]">
              <div className="flex h-[48px] w-[48px] flex-none items-center justify-center overflow-hidden rounded-[12px] bg-yap-accent">
                {coverUrl ? (
                  <img src={coverUrl} alt="" decoding="sync" className="h-full w-full object-cover" />
                ) : (
                  <IconDisc size={24} className="text-white" />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="m-0 truncate text-[15px] font-medium leading-[1.22] text-yap-text">
                  {title}
                </p>
                <MiniPlayerSubtitle artist={artist} fallbackDuration={fallbackDuration} />
              </div>
            </div>

            {showAdjacent && nextTrackPath && (
              <div
                aria-hidden="true"
                style={{ left: 'calc(100% + 16px)' }}
                className="pointer-events-none absolute top-0 flex w-full items-center gap-[12px]"
              >
                <div className="flex h-[48px] w-[48px] flex-none items-center justify-center overflow-hidden rounded-[12px] bg-yap-accent">
                  {nextCoverUrl ? (
                    <img src={nextCoverUrl} alt="" decoding="sync" className="h-full w-full object-cover" />
                  ) : (
                    <IconDisc size={24} className="text-white" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="m-0 truncate text-[15px] font-medium leading-[1.22] text-yap-text">
                    {nextTitle}
                  </p>
                  <p className="m-0 mt-[3px] truncate text-[13px] font-normal leading-[1.22] text-yap-muted tabular-nums">
                    {nextArtist} · 0:00 / {formatPlaybackTime(nextDuration)}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        <div data-no-swipe="true" className="flex flex-none items-center gap-[10px]">
          <button
            type="button"
            aria-label={playing ? 'Пауза' : 'Воспроизвести'}
            onClick={(e) => {
              e.stopPropagation();
              setPlaying(!playing);
            }}
            className="flex h-[46px] w-[46px] items-center justify-center rounded-full bg-yap-accent text-white hover:bg-yap-accent-hover active:scale-90"
          >
            {playing ? <IconPause size={20} /> : <IconPlay size={20} className="ml-[2px]" />}
          </button>

          <button
            type="button"
            aria-label="Следующий трек"
            onClick={(e) => {
              e.stopPropagation();
              triggerSwipe('left');
            }}
            className="flex h-[40px] w-[40px] items-center justify-center rounded-[12px] bg-yap-elevated text-yap-text hover:bg-yap-elevated-hover active:scale-90"
          >
            <IconSkipForward size={20} />
          </button>
        </div>
      </div>

      <MiniPlayerProgress fallbackDuration={fallbackDuration} />
    </div>
  );
}
