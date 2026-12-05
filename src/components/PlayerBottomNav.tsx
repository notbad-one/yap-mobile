import { Link, useRouterState } from '@tanstack/react-router';
import { IconLyrics, IconQueue, IconTrack } from '@/components/Icons';

const PLAYER_TABS = [
  { to: '/lyrics', label: 'Текст', Icon: IconLyrics },
  { to: '/queue', label: 'Очередь', Icon: IconQueue },
  { to: '/file-info', label: 'О файле', Icon: IconTrack },
] as const;

export function PlayerBottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  return (
    <nav
      aria-label="Навигация плеера"
      className="flex h-[58px] w-full items-center gap-[5px] rounded-[29px] border border-yap-border bg-yap-surface p-[4px]"
    >
      {PLAYER_TABS.map(({ to, label, Icon }) => {
        const active = pathname === to;
        return (
          <Link
            key={to}
            to={active ? '/player' : to}
            replace
            className={`flex h-[50px] flex-1 items-center justify-center gap-[7px] rounded-[25px] text-[14px] font-medium transition-all duration-200 active:scale-95 ${
              active
                ? 'bg-yap-accent text-white'
                : 'text-yap-muted hover:bg-yap-hover hover:text-yap-text'
            }`}
          >
            <Icon size={19} />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
