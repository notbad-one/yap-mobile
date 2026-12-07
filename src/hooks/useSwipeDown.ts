import { useRef, useState } from 'preact/hooks';
import { getAnimDuration } from '@/utils/animation';

type SwipeDownOptions = {
  onDismiss: () => void;
  threshold?: number;
  disabled?: boolean;
};

export function useSwipeDown({ onDismiss, threshold = 72, disabled = false }: SwipeDownOptions) {
  const [offsetY, setOffsetY] = useState(0);
  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const activeRef = useRef(false);

  const isInsideScrolledArea = (target: EventTarget | null) => {
    let el = target instanceof HTMLElement ? target : null;
    while (el) {
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return true;
      if (el.scrollHeight > el.clientHeight + 2 && el.scrollTop > 2) return true;
      el = el.parentElement;
    }
    return false;
  };

  const onTouchStart = (e: TouchEvent) => {
    if (disabled || e.touches.length !== 1) return;
    if (isInsideScrolledArea(e.target)) return;
    startYRef.current = e.touches[0].clientY;
    startXRef.current = e.touches[0].clientX;
    startTimeRef.current = Date.now();
    activeRef.current = false;
  };

  const onTouchMove = (e: TouchEvent) => {
    if (disabled || startYRef.current === null || startXRef.current === null || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - startYRef.current;
    const dx = Math.abs(e.touches[0].clientX - startXRef.current);

    if (!activeRef.current) {
      if (dy > 10 && dy > dx * 1.2) {
        activeRef.current = true;
      } else if (dy < -8 || (dx > 10 && dx >= dy)) {
        startYRef.current = null;
        startXRef.current = null;
        return;
      }
    }

    if (activeRef.current && dy > 0) {
      setOffsetY(Math.min(dy * 0.75, 220));
    }
  };

  const finish = () => {
    if (activeRef.current) {
      const elapsed = Date.now() - startTimeRef.current;
      const shouldDismiss = offsetY >= threshold || (offsetY >= 38 && elapsed < 220);
      setOffsetY(0);
      startYRef.current = null;
      startXRef.current = null;
      activeRef.current = false;
      if (shouldDismiss) {
        onDismiss();
      }
      return;
    }
    startYRef.current = null;
    startXRef.current = null;
    if (offsetY !== 0) setOffsetY(0);
  };

  return {
    swipeProps: {
      onTouchStart,
      onTouchMove,
      onTouchEnd: finish,
      onTouchCancel: finish,
    },
    swipeStyle:
      offsetY > 0
        ? {
            transform: `translateY(${offsetY}px)`,
            transition: 'none',
          }
        : {
            transform: 'translateY(0px)',
            transition: getAnimDuration(260) > 0
              ? `transform ${getAnimDuration(260)}ms cubic-bezier(0.22, 1, 0.36, 1)`
              : 'none',
          },
  };
}
