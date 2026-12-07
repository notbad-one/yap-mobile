import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { getAnimDuration } from '@/utils/animation';

type CollapsibleHeaderProps = {
  children: ComponentChildren;
  className?: string;
  bleedPx?: number;
};

export function CollapsibleHeader({
  children,
  className = '',
  bleedPx = 12,
}: CollapsibleHeaderProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const scrollEl = root.closest('.mobile-scroll') as HTMLElement | null;
    if (!scrollEl) return;

    let lastTop = Math.max(0, scrollEl.scrollTop);
    let accumDown = 0;
    let accumUp = 0;

    const onScroll = () => {
      const currentTop = Math.max(0, scrollEl.scrollTop);
      const delta = currentTop - lastTop;
      lastTop = currentTop;

      if (currentTop <= 10) {
        accumDown = 0;
        accumUp = 0;
        setHidden(false);
        return;
      }

      if (root.querySelector('[aria-expanded="true"]')) {
        setHidden(false);
        return;
      }

      if (delta > 0) {
        accumDown += delta;
        accumUp = 0;
        if (currentTop > 48 && accumDown > 14) {
          setHidden(true);
        }
      } else if (delta < 0) {
        accumUp += -delta;
        accumDown = 0;
        if (accumUp > 6) {
          setHidden(false);
        }
      }
    };

    scrollEl.addEventListener('scroll', onScroll, { passive: true });
    return () => scrollEl.removeEventListener('scroll', onScroll);
  }, []);

  const animMs = getAnimDuration(200);
  const bleedClass = bleedPx === 16 ? '-mx-[16px] px-[16px] pt-[6px]' : '-mx-[12px] px-[12px] pt-[4px]';

  return (
    <div
      ref={rootRef}
      style={{
        transform: hidden ? 'translate3d(0, calc(-100% - 8px), 0)' : 'translate3d(0, 0, 0)',
        transition:
          animMs > 0 ? `transform ${animMs}ms cubic-bezier(0.22, 1, 0.36, 1)` : 'none',
        willChange: 'transform',
      }}
      className={`sticky top-0 z-20 flex flex-col gap-[8px] bg-yap-bg pb-[6px] ${bleedClass} ${
        hidden ? 'pointer-events-none' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}
