import { Link, useRouterState } from '@tanstack/react-router';
import { IconLyrics, IconQueue, IconTrack } from '@/components/Icons';
import { cancelPlayerCollapse, playerTabIndex } from '@/stores/playerTransitionStore';
import { getAnimDuration } from '@/utils/animation';

const PLAYER_TABS = [
  { to: '/lyrics', label: 'Текст', Icon: IconLyrics },
  { to: '/queue', label: 'Очередь', Icon: IconQueue },
  { to: '/file-info', label: 'О файле', Icon: IconTrack },
] as const;

export function PlayerBottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const activeIdx = playerTabIndex(pathname);
  const pillMs = getAnimDuration(230);

  return (
    <nav
      aria-label="Навигация плеера"
      className="relative flex h-[58px] w-full items-center rounded-[29px] border border-yap-border bg-yap-surface p-[4px]"
    >
      <div className="relative grid h-full w-full grid-cols-3 gap-[5px]">
        <div
          aria-hidden="true"
          style={{
            width: 'calc((100% - 10px) / 3)',
            transform: `translate3d(calc(${Math.max(0, activeIdx)} * (100% + 5px)), 0, 0) scale(${
              activeIdx >= 0 ? 1 : 0.92
            })`,
            opacity: activeIdx >= 0 ? 1 : 0,
            transition:
              pillMs > 0
                ? `transform ${pillMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${Math.round(pillMs * 0.8)}ms ease-out`
                : 'none',
          }}
          className="pointer-events-none absolute inset-y-0 left-0 rounded-[25px] bg-yap-accent will-change-transform"
        />

        {PLAYER_TABS.map(({ to, label, Icon }) => {
          const active = pathname === to;
          return (
            <Link
              key={to}
              to={active ? '/player' : to}
              replace
              onClick={() => cancelPlayerCollapse()}
              className={`relative z-10 flex h-[50px] items-center justify-center gap-[7px] rounded-[25px] text-[14px] font-medium transition-colors duration-200 active:scale-95 ${
                active ? 'text-white' : 'text-yap-muted hover:text-yap-text'
              }`}
            >
              <Icon size={19} />
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
