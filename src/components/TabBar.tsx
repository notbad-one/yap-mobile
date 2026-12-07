import { Link, useRouterState } from '@tanstack/react-router';
import {
  IconAlbum,
  IconPlaylist,
  IconSettings,
  IconTrack,
  IconUser,
} from '@/components/Icons';
import { getAnimDuration } from '@/utils/animation';

const tabs = [
  { to: '/tracks', label: 'Треки', Icon: IconTrack },
  { to: '/albums', label: 'Альбомы', Icon: IconAlbum },
  { to: '/artists', label: 'Артисты', Icon: IconUser },
  { to: '/playlists', label: 'Плейлисты', Icon: IconPlaylist },
  { to: '/settings', label: 'Настройки', Icon: IconSettings },
] as const;

export function TabBar() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <nav
      aria-label="Основная навигация"
      className="flex h-[64px] w-full items-center justify-between gap-[4px] rounded-[32px] border border-yap-border bg-yap-surface p-[5px]"
    >
      {tabs.map(({ to, label, Icon }) => {
        const active = pathname === to || pathname.startsWith(`${to}/`);
        return (
          <Link
            key={to}
            to={to}
            aria-label={label}
            onClick={(e) => {
              if (pathname === to || pathname === `${to}/`) {
                e.preventDefault();
                const scrollEl = document.querySelector('.mobile-scroll');
                if (scrollEl) {
                  const smooth = getAnimDuration(200) > 0;
                  scrollEl.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
                }
              }
            }}
            className={`flex h-full flex-1 items-center justify-center rounded-[27px] transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
              active
                ? 'bg-yap-accent text-white'
                : 'text-yap-muted hover:bg-yap-hover hover:text-yap-text'
            }`}
          >
            <Icon size={25} />
          </Link>
        );
      })}
    </nav>
  );
}
