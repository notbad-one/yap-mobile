import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useRef } from 'preact/hooks';
import { IconChevronDown, IconMore, IconTrack } from '@/components/Icons';
import { PlayerSeekBar, PlayerTransportControls } from '@/components/PlayerControls';
import { useHorizontalSwipe } from '@/hooks/useHorizontalSwipe';
import { useSwipeDown } from '@/hooks/useSwipeDown';
import { useTrackCover } from '@/hooks/useTrackCover';
import { usePlayerStore } from '@/stores/playerStore';
import { useTrackActionsStore } from '@/stores/trackActionsStore';
import { collapsePlayer } from '@/stores/playerTransitionStore';
import { useSettingsStore } from '@/stores/settingsStore';

export const Route = createFileRoute('/player')({
  component: PlayerPage,
});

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
  const playNext = usePlayerStore((s) => s.playNext);
  const playPrevious = usePlayerStore((s) => s.playPrevious);

  const openMenu = useTrackActionsStore((s) => s.openMenu);
  const carouselRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const { coverSrc: coverUrl } = useTrackCover(currentTrackPath ?? undefined, true, 720);
  const { coverSrc: nextCoverUrl } = useTrackCover(nextTrackPath ?? undefined, true, 720);
  const { coverSrc: prevCoverUrl } = useTrackCover(prevTrackPath ?? undefined, true, 720);

  const collapse = (dy = 0) => collapsePlayer(navigate, dy);
  const { swipeProps, swipeStyle } = useSwipeDown({
    onDismiss: (dy) => collapse(dy ?? 0),
    keepOffsetOnDismiss: true,
  });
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
      className="flex h-full min-h-full flex-col justify-between"
    >
      <div className="flex-none">
        <div className="mx-auto mb-[6px] h-[4px] w-[36px] rounded-full bg-yap-elevated" />

        <div className="flex h-[40px] items-center justify-between">
          <button
            type="button"
            aria-label="Свернуть плеер"
            onClick={() => collapse(0)}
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
          <PlayerTransportControls
            onPrevious={() => {
              const { currentTime, prevTrackPath: prevPath } = usePlayerStore.getState();
              const restart = useSettingsStore.getState().restartOnPrevious;
              if ((restart && currentTime > 5) || (!prevPath && !currentTrackPath)) {
                playPrevious();
              } else {
                triggerSwipe('right');
              }
            }}
            onNext={() => triggerSwipe('left')}
          />
        </div>
      </div>
    </main>
  );
}
