import { createRootRoute, Outlet, useRouterState } from '@tanstack/react-router';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { AddToPlaylistSheet } from '@/components/AddToPlaylistSheet';
import { AppToaster } from '@/components/AppToaster';
import { MiniPlayer } from '@/components/MiniPlayer';
import { PlaylistMenuSheet } from '@/components/PlaylistMenuSheet';
import { PreviewBar } from '@/components/PreviewBar';
import { TabBar } from '@/components/TabBar';
import { TrackContextSheet } from '@/components/TrackContextSheet';
import { TrackEditModal } from '@/components/TrackEditModal';
import { UpdatePrompt } from '@/components/UpdatePrompt';
import { usePlayerStore } from '@/stores/playerStore';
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
  const hideChrome = CHROME_HIDDEN_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  const hasMiniPlayer = usePlayerStore((s) => Boolean(s.currentTrackPath || s.currentTrack));
  const hasPreview = usePlayerStore((s) => Boolean(s.preview));

  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const activeRouteRef = useRef(pathname);
  const restoringRef = useRef(false);

  useEffect(() => {
    recordNonPlayerRoute(pathname);
  }, [pathname]);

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
        <div ref={scrollRef} onScroll={handleScroll} className="mobile-scroll">
          <div
            ref={contentRef}
            key={pathname}
            className={hideChrome ? 'yap-player-transition h-full' : 'yap-page-transition min-h-full'}
          >
            <Outlet />
          </div>
        </div>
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
