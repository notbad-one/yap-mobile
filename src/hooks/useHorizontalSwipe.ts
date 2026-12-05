import { useEffect, useRef, useState } from 'preact/hooks';

type HorizontalSwipeOptions = {
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
  canSwipeLeft?: boolean;
  canSwipeRight?: boolean;
  slideWidth?: number;
  threshold?: number;
};

function isInteractiveInput(target: EventTarget | null): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el) {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

export function useHorizontalSwipe({
  onSwipeLeft,
  onSwipeRight,
  canSwipeLeft = true,
  canSwipeRight = true,
  slideWidth = 358,
  threshold = 58,
}: HorizontalSwipeOptions) {
  const [offsetX, setOffsetX] = useState(0);
  const [animating, setAnimating] = useState(false);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const startTimeRef = useRef(0);
  const axisRef = useRef<'x' | 'y' | null>(null);
  const offsetRef = useRef(0);
  const didSwipeRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
    };
  }, []);

  const begin = (clientX: number, clientY: number, target: EventTarget | null) => {
    if (isInteractiveInput(target)) return;
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    setAnimating(false);
    startXRef.current = clientX;
    startYRef.current = clientY;
    startTimeRef.current = Date.now();
    axisRef.current = null;
    offsetRef.current = 0;
    didSwipeRef.current = false;
  };

  const move = (clientX: number, clientY: number) => {
    if (startXRef.current === null || startYRef.current === null) return;
    const dx = clientX - startXRef.current;
    const dy = clientY - startYRef.current;

    if (axisRef.current === null) {
      if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        axisRef.current = 'x';
        didSwipeRef.current = true;
      } else if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        axisRef.current = 'y';
        startXRef.current = null;
        startYRef.current = null;
        return;
      } else {
        return;
      }
    }

    if (axisRef.current === 'x') {
      let nextOffset = dx;
      if ((nextOffset < 0 && !canSwipeLeft) || (nextOffset > 0 && !canSwipeRight)) {
        nextOffset *= 0.25;
      }
      const clamped = Math.max(-slideWidth, Math.min(slideWidth, nextOffset));
      offsetRef.current = clamped;
      setOffsetX(clamped);
    }
  };

  const end = () => {
    const locked = axisRef.current;
    const dx = offsetRef.current;
    const elapsed = Date.now() - startTimeRef.current;

    startXRef.current = null;
    startYRef.current = null;
    axisRef.current = null;

    if (locked !== 'x') {
      offsetRef.current = 0;
      setOffsetX(0);
      return;
    }

    const fastFlick = Math.abs(dx) >= 28 && elapsed < 260;
    const commitNext = canSwipeLeft && (dx <= -threshold || (dx < 0 && fastFlick));
    const commitPrev = canSwipeRight && (dx >= threshold || (dx > 0 && fastFlick));

    if (commitNext || commitPrev) {
      const targetX = commitNext ? -slideWidth : slideWidth;
      setAnimating(true);
      offsetRef.current = targetX;
      setOffsetX(targetX);
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        setAnimating(false);
        offsetRef.current = 0;
        setOffsetX(0);
        if (commitNext) onSwipeLeft();
        else onSwipeRight();
      }, 170);
      return;
    }

    setAnimating(true);
    offsetRef.current = 0;
    setOffsetX(0);
  };

  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) return;
    begin(e.touches[0].clientX, e.touches[0].clientY, e.target);
  };

  const onTouchMove = (e: TouchEvent) => {
    if (e.touches.length !== 1) return;
    move(e.touches[0].clientX, e.touches[0].clientY);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || e.button !== 0) return;
    begin(e.clientX, e.clientY, e.target);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    move(e.clientX, e.clientY);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    end();
  };

  const consumeDidSwipe = () => {
    if (!didSwipeRef.current) return false;
    didSwipeRef.current = false;
    return true;
  };

  const swipeTrackStyle = {
    transform: `translate3d(${offsetX}px, 0, 0)`,
    transition: animating ? 'transform 170ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
  };

  return {
    offsetX,
    animating,
    horizontalSwipeProps: {
      onTouchStart,
      onTouchMove,
      onTouchEnd: end,
      onTouchCancel: end,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: onPointerUp,
    },
    swipeTrackStyle,
    consumeDidSwipe,
  };
}
