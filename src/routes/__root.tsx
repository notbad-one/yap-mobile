import { createRootRoute, Outlet, useRouterState } from '@tanstack/react-router';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { AddToPlaylistSheet } from '@/components/AddToPlaylistSheet';
import { AppToaster } from '@/components/AppToaster';
import { MiniPlayer } from '@/components/MiniPlayer';
import { PlayerBottomNav } from '@/components/PlayerBottomNav';
import { PlaylistMenuSheet } from '@/components/PlaylistMenuSheet';
import { PreviewBar } from '@/components/PreviewBar';
import { TabBar } from '@/components/TabBar';
import { TrackContextSheet } from '@/components/TrackContextSheet';
import { TrackEditModal } from '@/components/TrackEditModal';
import { UpdatePrompt } from '@/components/UpdatePrompt';
import { usePlayerStore } from '@/stores/playerStore';
import {
  cancelPlayerCollapse,
  isPlayerRoute,
  playerTabIndex,
  usePlayerTransitionStore,
} from '@/stores/playerTransitionStore';
import { getAnimDuration } from '@/utils/animation';
import { recordNonPlayerRoute } from '@/utils/playerNavigation';

const CHROME_HIDDEN_PREFIXES = ['/setup', '/player', '/lyrics', '/queue', '/file-info'];

const scrollPositions = new Map<string, number>();

function isRestorableRoute(pathname: string) {
  return !CHROME_HIDDEN_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const inPlayerSuite = isPlayerRoute(pathname);
  const hideChrome = CHROME_HIDDEN_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  const hasMiniPlayer = usePlayerStore((s) => Boolean(s.currentTrackPath || s.currentTrack));
  const hasPreview = usePlayerStore((s) => Boolean(s.preview));
  const playerClosing = usePlayerTransitionStore((s) => s.closing);
  const collapseOffsetY = usePlayerTransitionStore((s) => s.startOffsetY);

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const playerStageRef = useRef<HTMLDivElement>(null);
  const activeTabAnimRef = useRef<Animation | null>(null);
  const activeRouteRef = useRef(pathname);
  const prevPathRef = useRef<string | null>(null);
  const skipPageEnterPathRef = useRef<string | null>(null);
  const restoringRef = useRef(false);

  const [playerExpanded, setPlayerExpanded] = useState(inPlayerSuite);
  if (inPlayerSuite) {
    skipPageEnterPathRef.current = null;
  } else if (prevPathRef.current !== null && isPlayerRoute(prevPathRef.current)) {
    skipPageEnterPathRef.current = pathname;
  } else if (skipPageEnterPathRef.current !== pathname) {
    skipPageEnterPathRef.current = null;
  }
  const returningFromPlayer = skipPageEnterPathRef.current === pathname;

  useEffect(() => {
    recordNonPlayerRoute(pathname);
  }, [pathname]);

  // Smoothly animate player sheet expand / collapse and player tab transitions.
  useLayoutEffect(() => {
    const prevPath = prevPathRef.current;
    prevPathRef.current = pathname;

    if (!inPlayerSuite) {
      cancelPlayerCollapse();
      setPlayerExpanded(false);
      activeTabAnimRef.current?.cancel();
      activeTabAnimRef.current = null;
      if (prevPath !== null && isPlayerRoute(prevPath) && contentRef.current) {
        const revealMs = getAnimDuration(150);
        if (revealMs > 0 && typeof contentRef.current.animate === 'function') {
          contentRef.current.animate(
            [
              { opacity: 0.78, transform: 'translate3d(0, -4px, 0)' },
              { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            ],
            { duration: revealMs, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
          );
        }
      }
      return;
    }

    const cameFromPlayer = prevPath !== null && isPlayerRoute(prevPath);
    if (!cameFromPlayer) {
      const expandMs = getAnimDuration(240);
      if (expandMs === 0) {
        setPlayerExpanded(true);
        return;
      }
      setPlayerExpanded(false);
      let raf2 = 0;
      const raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setPlayerExpanded(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(raf1);
        if (raf2) window.cancelAnimationFrame(raf2);
      };
    }

    setPlayerExpanded(true);

    // Transition between /player, /lyrics, /queue, /file-info
    if (prevPath !== pathname) {
      activeTabAnimRef.current?.cancel();
      activeTabAnimRef.current = null;

      const el = playerStageRef.current;
      const duration = getAnimDuration(230);
      if (el && duration > 0 && typeof el.animate === 'function') {
        const fromIdx = playerTabIndex(prevPath);
        const toIdx = playerTabIndex(pathname);
        let fromTransform = 'translate3d(0, 18px, 0) scale(0.985)';
        if (fromIdx === -1 && toIdx >= 0) {
          // Opening a tab from main Player view
          fromTransform = 'translate3d(0, 22px, 0) scale(0.985)';
        } else if (fromIdx >= 0 && toIdx === -1) {
          // Closing a tab back to main Player view
          fromTransform = 'translate3d(0, -16px, 0) scale(0.985)';
        } else if (fromIdx >= 0 && toIdx >= 0) {
          // Directional slide between Tabs (Lyrics <-> Queue <-> File Info)
          const dir = toIdx > fromIdx ? 1 : -1;
          fromTransform = `translate3d(${dir * 28}px, 0, 0)`;
        }
        const anim = el.animate(
          [
            { opacity: 0, transform: fromTransform },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
          ],
          {
            duration,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'none',
          },
        );
        activeTabAnimRef.current = anim;
        anim.onfinish = () => {
          if (activeTabAnimRef.current === anim) activeTabAnimRef.current = null;
        };
        anim.oncancel = () => {
          if (activeTabAnimRef.current === anim) activeTabAnimRef.current = null;
        };
      }
    }
  }, [pathname, inPlayerSuite]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    activeRouteRef.current = pathname;
    if (!el) return;

    if (!isRestorableRoute(pathname)) {
      restoringRef.current = true;
      el.scrollTop = 0;
      const raf = window.requestAnimationFrame(() => {
        restoringRef.current = false;
      });
      return () => window.cancelAnimationFrame(raf);
    }

    const target = scrollPositions.get(pathname) ?? 0;
    if (target <= 0) {
      restoringRef.current = true;
      el.scrollTop = 0;
      const raf = window.requestAnimationFrame(() => {
        restoringRef.current = false;
      });
      return () => window.cancelAnimationFrame(raf);
    }

    let cancelled = false;
    restoringRef.current = true;

    const applyTarget = () => {
      if (cancelled) return false;
      el.scrollTop = target;
      return el.scrollHeight >= target + el.clientHeight && Math.abs(el.scrollTop - target) <= 2;
    };

    const done = applyTarget();
    const raf = window.requestAnimationFrame(() => {
      applyTarget();
      restoringRef.current = false;
    });

    if (done || !content || typeof ResizeObserver === 'undefined') {
      return () => {
        cancelled = true;
        window.cancelAnimationFrame(raf);
      };
    }

    const stopWatch = () => {
      cancelled = true;
      observer.disconnect();
      window.clearTimeout(timeoutId);
      el.removeEventListener('wheel', stopWatch);
      el.removeEventListener('touchstart', stopWatch);
      el.removeEventListener('pointerdown', stopWatch);
    };

    const observer = new ResizeObserver(() => {
      if (applyTarget()) {
        stopWatch();
      }
    });
    observer.observe(content);
    el.addEventListener('wheel', stopWatch, { passive: true, once: true });
    el.addEventListener('touchstart', stopWatch, { passive: true, once: true });
    el.addEventListener('pointerdown', stopWatch, { passive: true, once: true });
    const timeoutId = window.setTimeout(stopWatch, 600);

    return () => {
      window.cancelAnimationFrame(raf);
      stopWatch();
    };
  }, [pathname]);

  const handleScroll = () => {
    const el = scrollRef.current;
    const route = activeRouteRef.current;
    if (!el || restoringRef.current || !isRestorableRoute(route)) return;
    if (el.scrollTop === 0 && el.scrollHeight <= el.clientHeight) return;
    scrollPositions.set(route, el.scrollTop);
  };

  const sheetAnimMs = playerClosing ? getAnimDuration(130) : getAnimDuration(220);
  const sheetVisible = playerExpanded && !playerClosing;
  const collapseDropPx = Math.min(72, Math.max(28, collapseOffsetY + 28));
  const playerSheetStyle = {
    transform: sheetVisible
      ? 'translate3d(0, 0, 0) scale(1)'
      : playerClosing
        ? `translate3d(0, ${collapseDropPx}px, 0) scale(0.985)`
        : 'translate3d(0, 32px, 0) scale(0.985)',
    opacity: sheetVisible ? 1 : playerClosing ? 0.72 : 0.65,
    transition:
      sheetAnimMs > 0
        ? `transform ${sheetAnimMs}ms ${
            playerClosing ? 'cubic-bezier(0.32, 0.72, 0, 1)' : 'cubic-bezier(0.22, 1, 0.36, 1)'
          }, opacity ${sheetAnimMs}ms ease-out`
        : 'none',
    willChange: sheetVisible ? undefined : 'transform, opacity',
  };

  return (
    <>
      <div
        className={
          hideChrome
            ? 'mobile-shell mobile-shell--player'
            : hasMiniPlayer && hasPreview
              ? 'mobile-shell mobile-shell--with-mini-preview'
              : hasMiniPlayer
                ? 'mobile-shell mobile-shell--with-mini'
                : hasPreview
                  ? 'mobile-shell mobile-shell--with-preview'
                  : 'mobile-shell'
        }
      >
        {inPlayerSuite ? (
          <div className="min-h-0 flex-1 overflow-hidden bg-yap-bg">
            <div
              style={playerSheetStyle}
              className="flex h-full w-full flex-col overflow-hidden bg-yap-bg px-[16px] pb-[max(18px,env(safe-area-inset-bottom))] pt-[6px]"
            >
              <div ref={playerStageRef} className="min-h-0 flex-1 overflow-hidden">
                <Outlet />
              </div>
              <div className="flex-none pt-[8px]">
                <PlayerBottomNav />
              </div>
            </div>
          </div>
        ) : (
          <div ref={scrollRef} onScroll={handleScroll} className="mobile-scroll">
            <div
              ref={contentRef}
              key={pathname}
              className={
                hideChrome
                  ? 'yap-player-transition h-full'
                  : returningFromPlayer
                    ? 'min-h-full'
                    : 'yap-page-transition min-h-full'
              }
            >
              <Outlet />
            </div>
          </div>
        )}
        {!hideChrome && (
          <div className="mobile-bottom-bar">
            <PreviewBar />
            <MiniPlayer />
            <TabBar />
          </div>
        )}
        <div className="yap-toaster-layer pointer-events-none absolute inset-0 z-40 overflow-hidden">
          <AppToaster />
        </div>
      </div>
      <TrackContextSheet />
      <TrackEditModal />
      <AddToPlaylistSheet />
      <PlaylistMenuSheet />
      <UpdatePrompt />
    </>
  );
}
