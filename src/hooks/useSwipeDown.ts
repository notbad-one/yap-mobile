import { useRef, useState } from 'preact/hooks';
import { getAnimDuration } from '@/utils/animation';

type SwipeDownOptions = {
  onDismiss: (offsetY?: number) => void;
  threshold?: number;
  disabled?: boolean;
  keepOffsetOnDismiss?: boolean;
};

export function useSwipeDown({
  onDismiss,
  threshold = 72,
  disabled = false,
  keepOffsetOnDismiss = false,
}: SwipeDownOptions) {
  const [offsetY, setOffsetY] = useState(0);
  const offsetYRef = useRef(0);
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
      const next = Math.min(dy * 0.78, 260);
      offsetYRef.current = next;
      setOffsetY(next);
    }
  };

  const finish = () => {
    if (activeRef.current) {
      const elapsed = Date.now() - startTimeRef.current;
      const currentY = offsetYRef.current;
      const shouldDismiss = currentY >= threshold || (currentY >= 38 && elapsed < 220);
      startYRef.current = null;
      startXRef.current = null;
      activeRef.current = false;
      if (shouldDismiss) {
        if (!keepOffsetOnDismiss) {
          offsetYRef.current = 0;
          setOffsetY(0);
        }
        onDismiss(currentY);
        return;
      }
      offsetYRef.current = 0;
      setOffsetY(0);
      return;
    }
    startYRef.current = null;
    startXRef.current = null;
    if (offsetYRef.current !== 0) {
      offsetYRef.current = 0;
      setOffsetY(0);
    }
  };

  const springMs = getAnimDuration(260);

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
            transform: `translate3d(0, ${offsetY}px, 0)`,
            transition: 'none',
          }
        : {
            transform: 'translate3d(0, 0, 0)',
            transition:
              springMs > 0
                ? `transform ${springMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
                : 'none',
          },
  };
}
