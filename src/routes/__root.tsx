import { createRootRoute, Outlet, useRouterState } from '@tanstack/react-router';
import { useEffect } from 'preact/hooks';
import { AddToPlaylistSheet } from '@/components/AddToPlaylistSheet';
import { AppToaster } from '@/components/AppToaster';
import { MiniPlayer } from '@/components/MiniPlayer';
import { PlaylistMenuSheet } from '@/components/PlaylistMenuSheet';
import { TabBar } from '@/components/TabBar';
import { TrackContextSheet } from '@/components/TrackContextSheet';
import { TrackEditModal } from '@/components/TrackEditModal';
import { recordNonPlayerRoute } from '@/utils/playerNavigation';

const CHROME_HIDDEN_PREFIXES = ['/setup', '/player', '/lyrics', '/queue', '/file-info'];

export const Route = createRootRoute({
  component: RootLayout,
});

function RootLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const hideChrome = CHROME_HIDDEN_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  useEffect(() => {
    recordNonPlayerRoute(pathname);
  }, [pathname]);

  return (
    <>
      <div className={hideChrome ? 'mobile-shell mobile-shell--player' : 'mobile-shell'}>
        <div className="mobile-scroll">
          <div key={pathname} className={`${hideChrome ? 'yap-player-transition' : 'yap-page-transition'} h-full`}>
            <Outlet />
          </div>
        </div>
        {!hideChrome && (
          <div className="mobile-bottom-bar">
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
    </>
  );
}
