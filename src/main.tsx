import { createRouter, RouterProvider } from '@tanstack/react-router';
import { render } from 'preact';
import { listenForCatalogChanges } from '@/hooks/useLibrary';
import { routeTree } from './routeTree.gen';
import { startStores } from '@/stores';
import { initAnimationSpeedSync } from '@/utils/animation';
import { initThemeSync } from '@/utils/theme';
import './styles.css';

initThemeSync();
initAnimationSpeedSync();

const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

void listenForCatalogChanges().catch(() => undefined);
void startStores();

render(<RouterProvider router={router} />, document.getElementById('root')!);
