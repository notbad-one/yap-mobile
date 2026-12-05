import { Link, useRouterState } from '@tanstack/react-router';
import {
  IconAlbum,
  IconPlaylist,
  IconSettings,
  IconTrack,
  IconUser,
} from '@/components/Icons';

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
      className="flex h-[64px] w-full items-center justify-between gap-[4px] rounded-[32px] border border-[#1c1c1f] bg-[#101012] p-[5px]"
    >
      {tabs.map(({ to, label, Icon }) => {
        const active = pathname === to || pathname.startsWith(`${to}/`);
        return (
          <Link
            key={to}
            to={to}
            aria-label={label}
            className={`flex h-full flex-1 items-center justify-center rounded-[27px] transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95 ${
              active
                ? 'bg-[#2f4bbe] text-[#fafafa]'
                : 'text-[#a1a1aa] hover:bg-[#1c1c1f] hover:text-[#fafafa]'
            }`}
          >
            <Icon size={25} />
          </Link>
        );
      })}
    </nav>
  );
}
