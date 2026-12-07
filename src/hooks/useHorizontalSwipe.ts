import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { getAnimDuration } from '@/utils/animation';

type HorizontalSwipeOptions = {
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
  canSwipeLeft?: boolean;
  canSwipeRight?: boolean;
  slideWidth?: number;
  slideGap?: number;
  containerRef?: { current: HTMLElement | null };
  trackKey?: string | null;
  threshold?: number;
};

function isInteractiveTarget(target: EventTarget | null): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el) {
    if (
      el.tagName === 'INPUT' ||
      el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT' ||
      el.dataset.noSwipe === 'true'
    ) {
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
  slideGap = 0,
  containerRef,
  trackKey,
  threshold = 58,
}: HorizontalSwipeOptions) {
  const [offsetX, setOffsetX] = useState(0);
  const [animating, setAnimating] = useState(false);
  const [lockedFromKey, setLockedFromKey] = useState<string | null>(null);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const startTimeRef = useRef(0);
  const axisRef = useRef<'x' | 'y' | null>(null);
  const offsetRef = useRef(0);
  const didSwipeRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);
  const lockedTimerRef = useRef<number | null>(null);
  const triggerSwipeRafRef = useRef<number | null>(null);
  const trackKeyRef = useRef<string | null>(trackKey ?? null);
  trackKeyRef.current = trackKey ?? null;

  const trackChangedSinceCommit =
    lockedFromKey !== null && (trackKey ?? null) !== lockedFromKey;
  const effectiveOffsetX = trackChangedSinceCommit ? 0 : offsetX;
  const effectiveAnimating = trackChangedSinceCommit ? false : animating;

  useLayoutEffect(() => {
    if (!trackChangedSinceCommit) return;
    if (lockedTimerRef.current !== null) {
      window.clearTimeout(lockedTimerRef.current);
      lockedTimerRef.current = null;
    }
    setLockedFromKey(null);
    offsetRef.current = 0;
    setOffsetX(0);
    setAnimating(false);
  }, [trackChangedSinceCommit]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
      if (lockedTimerRef.current !== null) {
        window.clearTimeout(lockedTimerRef.current);
      }
      if (triggerSwipeRafRef.current !== null) {
        window.cancelAnimationFrame(triggerSwipeRafRef.current);
      }
    };
  }, []);

  const getSlideDistance = () => (containerRef?.current?.clientWidth || slideWidth) + slideGap;

  const begin = (clientX: number, clientY: number, target: EventTarget | null) => {
    if (isInteractiveTarget(target)) return;
    if (settleTimerRef.current !== null || (lockedFromKey !== null && !trackChangedSinceCommit)) {
      return;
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
      const distance = getSlideDistance();
      let nextOffset = dx;
      if ((nextOffset < 0 && !canSwipeLeft) || (nextOffset > 0 && !canSwipeRight)) {
        nextOffset *= 0.25;
      }
      const clamped = Math.max(-distance, Math.min(distance, nextOffset));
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
      if (settleTimerRef.current === null && lockedFromKey === null) {
        offsetRef.current = 0;
        setOffsetX(0);
      }
      return;
    }

    const fastFlick = Math.abs(dx) >= 28 && elapsed < 260;
    const commitNext = canSwipeLeft && (dx <= -threshold || (dx < 0 && fastFlick));
    const commitPrev = canSwipeRight && (dx >= threshold || (dx > 0 && fastFlick));

    if (commitNext || commitPrev) {
      const distance = getSlideDistance();
      const targetX = commitNext ? -distance : distance;
      const originKey = trackKeyRef.current;
      const slideMs = getAnimDuration(170);
      if (slideMs === 0) {
        offsetRef.current = 0;
        setOffsetX(0);
        setAnimating(false);
        if (commitNext) onSwipeLeft();
        else onSwipeRight();
        return;
      }
      setAnimating(true);
      offsetRef.current = targetX;
      setOffsetX(targetX);
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        setAnimating(false);
        if (originKey !== null) {
          setLockedFromKey(originKey);
          if (lockedTimerRef.current !== null) {
            window.clearTimeout(lockedTimerRef.current);
          }
          lockedTimerRef.current = window.setTimeout(() => {
            lockedTimerRef.current = null;
            setLockedFromKey(null);
            offsetRef.current = 0;
            setOffsetX(0);
          }, 450);
        } else {
          offsetRef.current = 0;
          setOffsetX(0);
        }
        if (commitNext) onSwipeLeft();
        else onSwipeRight();
      }, slideMs);
      return;
    }

    setAnimating(getAnimDuration(170) > 0);
    offsetRef.current = 0;
    setOffsetX(0);
  };

  const triggerSwipe = (direction: 'left' | 'right') => {
    const isNext = direction === 'left';
    if (isNext ? !canSwipeLeft : !canSwipeRight) return;
    if (settleTimerRef.current !== null || (lockedFromKey !== null && !trackChangedSinceCommit)) {
      if (isNext) onSwipeLeft();
      else onSwipeRight();
      return;
    }
    const slideMs = getAnimDuration(200);
    if (slideMs === 0) {
      if (isNext) onSwipeLeft();
      else onSwipeRight();
      return;
    }
    const distance = getSlideDistance();
    const targetX = isNext ? -distance : distance;
    const originKey = trackKeyRef.current;
    if (triggerSwipeRafRef.current !== null) {
      window.cancelAnimationFrame(triggerSwipeRafRef.current);
      triggerSwipeRafRef.current = null;
    }
    setAnimating(true);
    offsetRef.current = 0;
    setOffsetX(0);
    triggerSwipeRafRef.current = window.requestAnimationFrame(() => {
      triggerSwipeRafRef.current = null;
      offsetRef.current = targetX;
      setOffsetX(targetX);
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        setAnimating(false);
        if (originKey !== null) {
          setLockedFromKey(originKey);
          if (lockedTimerRef.current !== null) {
            window.clearTimeout(lockedTimerRef.current);
          }
          lockedTimerRef.current = window.setTimeout(() => {
            lockedTimerRef.current = null;
            setLockedFromKey(null);
            offsetRef.current = 0;
            setOffsetX(0);
          }, 450);
        } else {
          offsetRef.current = 0;
          setOffsetX(0);
        }
        if (isNext) onSwipeLeft();
        else onSwipeRight();
      }, slideMs);
    });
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

  const transitionMs = getAnimDuration(190);
  const swipeTrackStyle = {
    transform: `translate3d(${effectiveOffsetX}px, 0, 0)`,
    transition:
      effectiveAnimating && transitionMs > 0
        ? `transform ${transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1)`
        : 'none',
    willChange: effectiveAnimating || effectiveOffsetX !== 0 ? 'transform' : undefined,
  };

  return {
    offsetX: effectiveOffsetX,
    animating: effectiveAnimating,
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
    triggerSwipe,
  };
}
