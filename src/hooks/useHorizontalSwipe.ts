import { useRef, useState } from 'preact/hooks';

type HorizontalSwipeOptions = {
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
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
  threshold = 54,
}: HorizontalSwipeOptions) {
  const [offsetX, setOffsetX] = useState(0);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const startTimeRef = useRef(0);
  const axisRef = useRef<'x' | 'y' | null>(null);
  const offsetRef = useRef(0);
  const didSwipeRef = useRef(false);

  const begin = (clientX: number, clientY: number, target: EventTarget | null) => {
    if (isInteractiveInput(target)) return;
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
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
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
      const clamped = Math.max(-130, Math.min(130, dx * 0.8));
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
    offsetRef.current = 0;
    setOffsetX(0);

    if (locked === 'x') {
      const fastFlick = Math.abs(dx) >= 26 && elapsed < 240;
      if (dx <= -threshold || (dx < 0 && fastFlick)) {
        onSwipeLeft();
      } else if (dx >= threshold || (dx > 0 && fastFlick)) {
        onSwipeRight();
      }
    }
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
    if (e.pointerType === 'touch') return;
    if (e.button !== 0) return;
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

  const absX = Math.abs(offsetX);
  const swipeTrackStyle =
    offsetX !== 0
      ? {
          transform: `translate3d(${offsetX}px, 0, 0)`,
          opacity: Math.max(0.55, 1 - absX / 260),
          transition: 'none',
        }
      : {
          transform: 'translate3d(0, 0, 0)',
          opacity: 1,
          transition: 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease-out',
        };

  return {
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
