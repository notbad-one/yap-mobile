import { Link, useRouterState } from '@tanstack/react-router';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { IconLyrics, IconQueue, IconTrack } from '@/components/Icons';
import { cancelPlayerCollapse, playerTabIndex } from '@/stores/playerTransitionStore';
import { getAnimDuration } from '@/utils/animation';

const PLAYER_TABS = [
  { to: '/lyrics', label: 'Текст', Icon: IconLyrics },
  { to: '/queue', label: 'Очередь', Icon: IconQueue },
  { to: '/file-info', label: 'О файле', Icon: IconTrack },
] as const;

function slotTransform(slotIdx: number, scale: number) {
  return `translate3d(calc(${slotIdx} * (100% + 5px)), 0, 0) scale(${scale})`;
}

export function PlayerBottomNav() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const activeIdx = playerTabIndex(pathname);
  const pillRef = useRef<HTMLDivElement>(null);
  const animRef = useRef<Animation | null>(null);
  const prevIdxRef = useRef<number>(activeIdx);
  const lastSlotRef = useRef<number>(activeIdx >= 0 ? activeIdx : 0);

  if (activeIdx >= 0) {
    lastSlotRef.current = activeIdx;
  }
  const restSlot = activeIdx >= 0 ? activeIdx : lastSlotRef.current;

  useLayoutEffect(() => {
    const prevIdx = prevIdxRef.current;
    prevIdxRef.current = activeIdx;
    const pill = pillRef.current;
    if (!pill || prevIdx === activeIdx) return;

    const pillMs = getAnimDuration(220);
    if (pillMs === 0 || typeof pill.animate !== 'function') {
      animRef.current?.cancel();
      animRef.current = null;
      return;
    }

    const fromSlot = prevIdx >= 0 ? prevIdx : restSlot;
    const fromTransform =
      animRef.current && getComputedStyle(pill).transform !== 'none'
        ? getComputedStyle(pill).transform
        : slotTransform(fromSlot, prevIdx >= 0 ? 1 : 0.92);
    const toTransform = slotTransform(restSlot, activeIdx >= 0 ? 1 : 0.92);
    const fromOpacity = prevIdx >= 0 ? Number(getComputedStyle(pill).opacity || '1') : 0;
    const toOpacity = activeIdx >= 0 ? 1 : 0;

    animRef.current?.cancel();
    const anim = pill.animate(
      [
        { transform: fromTransform, opacity: fromOpacity },
        { transform: toTransform, opacity: toOpacity },
      ],
      {
        duration: pillMs,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'none',
      },
    );
    animRef.current = anim;
    anim.onfinish = () => {
      if (animRef.current === anim) animRef.current = null;
    };
    anim.oncancel = () => {
      if (animRef.current === anim) animRef.current = null;
    };
  }, [activeIdx, restSlot]);

  return (
    <nav
      aria-label="Навигация плеера"
      className="relative flex h-[58px] w-full items-center rounded-[29px] border border-yap-border bg-yap-surface p-[4px]"
    >
      <div className="relative grid h-full w-full grid-cols-3 gap-[5px]">
        <div
          ref={pillRef}
          aria-hidden="true"
          style={{
            width: 'calc((100% - 10px) / 3)',
            transform: slotTransform(restSlot, activeIdx >= 0 ? 1 : 0.92),
            opacity: activeIdx >= 0 ? 1 : 0,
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
