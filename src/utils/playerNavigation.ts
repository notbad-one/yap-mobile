const PLAYER_ROUTES = ['/player', '/lyrics', '/queue', '/file-info'];

let lastLibraryPath = '/tracks';

export function recordNonPlayerRoute(pathname: string) {
  if (!pathname || pathname === '/' || pathname === '/setup') return;
  if (PLAYER_ROUTES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return;
  }
  lastLibraryPath = pathname;
}

export function getLastLibraryPath() {
  return lastLibraryPath;
}
