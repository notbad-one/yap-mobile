import { create } from 'zustand';
import { getAnimDuration } from '@/utils/animation';
import { getLastLibraryPath } from '@/utils/playerNavigation';

export const PLAYER_ROUTES = ['/player', '/lyrics', '/queue', '/file-info'] as const;
export type PlayerRoute = (typeof PLAYER_ROUTES)[number];

export function isPlayerRoute(pathname: string): pathname is PlayerRoute {
  return (
    pathname === '/player' ||
    pathname === '/lyrics' ||
    pathname === '/queue' ||
    pathname === '/file-info'
  );
}

export function playerTabIndex(pathname: string): number {
  if (pathname === '/lyrics') return 0;
  if (pathname === '/queue') return 1;
  if (pathname === '/file-info') return 2;
  return -1;
}

type PlayerTransitionState = {
  closing: boolean;
  startOffsetY: number;
};

export const usePlayerTransitionStore = create<PlayerTransitionState>(() => ({
  closing: false,
  startOffsetY: 0,
}));

let collapseTimer: number | null = null;

export function cancelPlayerCollapse() {
  if (collapseTimer !== null) {
    window.clearTimeout(collapseTimer);
    collapseTimer = null;
  }
  if (usePlayerTransitionStore.getState().closing) {
    usePlayerTransitionStore.setState({ closing: false, startOffsetY: 0 });
  }
}

export function collapsePlayer(
  navigate: (opts: { to: string; replace?: boolean }) => Promise<void> | void,
  startOffsetY = 0,
) {
  if (collapseTimer !== null) {
    window.clearTimeout(collapseTimer);
    collapseTimer = null;
  }
  const duration = getAnimDuration(130);
  if (duration === 0) {
    usePlayerTransitionStore.setState({ closing: false, startOffsetY: 0 });
    void navigate({ to: getLastLibraryPath(), replace: true });
    return;
  }
  usePlayerTransitionStore.setState({ closing: true, startOffsetY: Math.max(0, startOffsetY) });
  collapseTimer = window.setTimeout(() => {
    collapseTimer = null;
    void Promise.resolve(navigate({ to: getLastLibraryPath(), replace: true })).catch(() => {
      usePlayerTransitionStore.setState({ closing: false, startOffsetY: 0 });
    });
  }, duration);
}
