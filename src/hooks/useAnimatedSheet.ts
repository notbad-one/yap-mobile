import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { getAnimDuration } from '@/utils/animation';

type AnimatedSheetOptions = {
  open: boolean;
  onClose: () => void;
  swipeThreshold?: number;
  swipeDisabled?: boolean;
};

const EXIT_MS = 210;

function isInsideScrolledArea(target: EventTarget | null) {
  let el = target instanceof HTMLElement ? target : null;
  while (el) {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return true;
    if (el.scrollHeight > el.clientHeight + 2 && el.scrollTop > 2) return true;
    el = el.parentElement;
  }
  return false;
}

export function useAnimatedSheet({
  open,
  onClose,
  swipeThreshold = 72,
  swipeDisabled = false,
}: AnimatedSheetOptions) {
  const [rendered, setRendered] = useState(open);
  const [phase, setPhase] = useState<'enter' | 'idle' | 'closing'>('enter');
  const [dragY, setDragY] = useState(0);
  const [slidOut, setSlidOut] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const timerRef = useRef<number | null>(null);
  const enterTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const closingRef = useRef(false);
  const pendingAfterRef = useRef<(() => void) | undefined>(undefined);

  const startYRef = useRef<number | null>(null);
  const startXRef = useRef<number | null>(null);
  const startTimeRef = useRef(0);
  const draggingRef = useRef(false);
  const dragYRef = useRef(0);

  const clearTimers = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (enterTimerRef.current !== null) {
      window.clearTimeout(enterTimerRef.current);
      enterTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  };

  useEffect(() => clearTimers, []);

  useEffect(() => {
    if (open) {
      clearTimers();
      closingRef.current = false;
      pendingAfterRef.current = undefined;
      draggingRef.current = false;
      dragYRef.current = 0;
      setDragY(0);
      setSlidOut(false);
      setRendered(true);
      setPhase('enter');
      const enterMs = getAnimDuration(320);
      if (enterMs === 0) {
        setPhase('idle');
      } else {
        enterTimerRef.current = window.setTimeout(() => {
          setPhase((cur) => (cur === 'enter' ? 'idle' : cur));
        }, enterMs);
      }
    } else {
      clearTimers();
      closingRef.current = false;
      pendingAfterRef.current = undefined;
      setRendered(false);
      setPhase('idle');
      setDragY(0);
      setSlidOut(false);
    }
  }, [open]);

  const requestClose = useCallback((afterClose?: () => void) => {
    if (closingRef.current) return;
    closingRef.current = true;
    pendingAfterRef.current = afterClose;
    if (enterTimerRef.current !== null) {
      window.clearTimeout(enterTimerRef.current);
      enterTimerRef.current = null;
    }
    const exitMs = getAnimDuration(EXIT_MS);
    if (exitMs === 0) {
      closingRef.current = false;
      const after = pendingAfterRef.current;
      pendingAfterRef.current = undefined;
      setRendered(false);
      setPhase('idle');
      setDragY(0);
      setSlidOut(false);
      onCloseRef.current();
      after?.();
      return;
    }
    setPhase('closing');
    setSlidOut(false);
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = window.requestAnimationFrame(() => {
        setSlidOut(true);
      });
    });
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      closingRef.current = false;
      const after = pendingAfterRef.current;
      pendingAfterRef.current = undefined;
      setRendered(false);
      setPhase('idle');
      setDragY(0);
      setSlidOut(false);
      onCloseRef.current();
      after?.();
    }, exitMs);
  }, []);

  const onTouchStart = (e: TouchEvent) => {
    if (swipeDisabled || closingRef.current || e.touches.length !== 1) return;
    if (isInsideScrolledArea(e.target)) return;
    startYRef.current = e.touches[0].clientY;
    startXRef.current = e.touches[0].clientX;
    startTimeRef.current = Date.now();
    draggingRef.current = false;
  };

  const onTouchMove = (e: TouchEvent) => {
    if (
      swipeDisabled ||
      closingRef.current ||
      startYRef.current === null ||
      startXRef.current === null ||
      e.touches.length !== 1
    ) {
      return;
    }
    const dy = e.touches[0].clientY - startYRef.current;
    const dx = Math.abs(e.touches[0].clientX - startXRef.current);

    if (!draggingRef.current) {
      if (dy > 8 && dy > dx * 1.15) {
        draggingRef.current = true;
        if (enterTimerRef.current !== null) {
          window.clearTimeout(enterTimerRef.current);
          enterTimerRef.current = null;
        }
        setPhase('idle');
      } else if (dy < -8 || (dx > 24 && dx > dy)) {
        startYRef.current = null;
        startXRef.current = null;
        return;
      }
    }

    if (draggingRef.current && dy > 0) {
      const nextY = Math.min(dy * 0.85, 280);
      dragYRef.current = nextY;
      setDragY(nextY);
    }
  };

  const onTouchEnd = () => {
    if (swipeDisabled) {
      startYRef.current = null;
      startXRef.current = null;
      draggingRef.current = false;
      if (dragYRef.current !== 0) {
        dragYRef.current = 0;
        setDragY(0);
      }
      return;
    }
    if (draggingRef.current) {
      const elapsed = Date.now() - startTimeRef.current;
      const currentY = dragYRef.current;
      startYRef.current = null;
      startXRef.current = null;
      draggingRef.current = false;
      const shouldDismiss =
        currentY >= swipeThreshold || (currentY >= 38 && elapsed < 220);
      if (shouldDismiss) {
        requestClose();
        return;
      }
    } else {
      startYRef.current = null;
      startXRef.current = null;
    }
    if (dragYRef.current !== 0) {
      dragYRef.current = 0;
      setDragY(0);
    }
  };

  const isClosing = phase === 'closing';
  const backdropClass = phase === 'enter' ? 'yap-backdrop-enter' : '';
  const sheetEnterClass = phase === 'enter' ? 'yap-sheet-enter' : '';

  const exitMs = getAnimDuration(EXIT_MS);
  const idleMs = getAnimDuration(180);
  const backdropStyle = isClosing
    ? {
        opacity: slidOut ? 0 : Math.max(0, 1 - dragY / 320),
        transition: exitMs > 0 ? `opacity ${exitMs}ms ease-out` : 'none',
      }
    : dragY > 0
      ? { opacity: Math.max(0.25, 1 - dragY / 360) }
      : undefined;

  const sheetStyle = isClosing
    ? {
        transform: slidOut ? 'translate3d(0, 100%, 0)' : `translate3d(0, ${dragY}px, 0)`,
        transition: exitMs > 0 ? `transform ${exitMs}ms cubic-bezier(0.32, 0.72, 0, 1)` : 'none',
      }
    : dragY > 0
      ? {
          transform: `translate3d(0, ${dragY}px, 0)`,
          transition: 'none',
        }
      : phase === 'idle'
        ? {
            transform: 'translate3d(0, 0, 0)',
            transition: idleMs > 0 ? `transform ${idleMs}ms cubic-bezier(0.22, 1, 0.36, 1)` : 'none',
          }
        : undefined;

  return {
    rendered,
    isClosing,
    requestClose,
    backdropClass,
    backdropStyle,
    sheetEnterClass,
    sheetProps: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: onTouchEnd,
    },
    sheetStyle,
  };
}
