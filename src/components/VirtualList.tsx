import { type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

type VirtualListProps<T> = {
  items: readonly T[];
  rowHeight: number | ((containerWidth: number) => number);
  gap?: number;
  columns?: number;
  overscan?: number;
  className?: string;
  listClassName?: string;
  getKey: (item: T, index: number) => string | number;
  renderItem: (item: T, index: number) => ComponentChildren;
};

type WindowRange = {
  startRow: number;
  endRow: number;
  step: number;
};

export function VirtualList<T>({
  items,
  rowHeight,
  gap = 4,
  columns = 1,
  overscan = 5,
  className = '',
  listClassName,
  getKey,
  renderItem,
}: VirtualListProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState(360);
  const resolvedRowHeight =
    typeof rowHeight === 'function' ? Math.max(40, Math.round(rowHeight(containerWidth))) : rowHeight;
  const step = resolvedRowHeight + gap;
  const totalRows = Math.ceil(items.length / columns);

  const [range, setRange] = useState<WindowRange>(() => ({
    startRow: 0,
    endRow: Math.max(-1, Math.min(totalRows - 1, 14)),
    step,
  }));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scrollEl = container.closest('.mobile-scroll, [data-virtual-scroll]') as HTMLElement | null;

    const measure = () => {
      const width = container.clientWidth || 360;
      setContainerWidth((prev) => (Math.abs(prev - width) >= 2 ? width : prev));

      const currentRowHeight =
        typeof rowHeight === 'function' ? Math.max(40, Math.round(rowHeight(width))) : rowHeight;
      const currentStep = currentRowHeight + gap;
      const rows = Math.ceil(items.length / columns);

      if (rows <= 0) {
        setRange((prev) =>
          prev.startRow === 0 && prev.endRow === -1 && prev.step === currentStep
            ? prev
            : { startRow: 0, endRow: -1, step: currentStep },
        );
        return;
      }

      let startRow = 0;
      let endRow = rows - 1;

      if (scrollEl) {
        const parentRect = scrollEl.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        const viewportTop = Math.max(0, parentRect.top - containerRect.top);
        const viewportHeight = scrollEl.clientHeight || window.innerHeight || 800;
        const viewportBottom = viewportTop + viewportHeight;

        startRow = Math.max(0, Math.floor(viewportTop / currentStep) - overscan);
        endRow = Math.min(rows - 1, Math.ceil(viewportBottom / currentStep) + overscan);
      }

      setRange((prev) =>
        prev.startRow === startRow && prev.endRow === endRow && prev.step === currentStep
          ? prev
          : { startRow, endRow, step: currentStep },
      );
    };

    measure();

    let rafId = 0;
    const onScrollOrResize = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        measure();
      });
    };

    scrollEl?.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(onScrollOrResize);
      resizeObserver.observe(container);
      if (scrollEl) resizeObserver.observe(scrollEl);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      scrollEl?.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
      resizeObserver?.disconnect();
    };
  }, [items.length, columns, gap, overscan, rowHeight]);

  if (items.length === 0) {
    return null;
  }

  const totalHeight = Math.max(0, totalRows * step - gap);
  const clampedStart = Math.max(0, Math.min(totalRows - 1, range.startRow));
  const clampedEnd = Math.max(clampedStart - 1, Math.min(totalRows - 1, range.endRow));
  const startIndex = clampedStart * columns;
  const endIndex = Math.min(items.length, (clampedEnd + 1) * columns);
  const visibleItems = items.slice(startIndex, endIndex);
  const offsetY = clampedStart * step;

  const defaultListClass =
    columns > 1 ? 'grid grid-cols-2 gap-[8px]' : 'flex flex-col gap-[4px]';

  return (
    <div
      ref={containerRef}
      style={{ height: `${totalHeight}px`, position: 'relative', contain: 'layout' }}
      className={className}
    >
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          transform: `translate3d(0, ${offsetY}px, 0)`,
        }}
        className={listClassName ?? defaultListClass}
      >
        {visibleItems.map((item, idx) => (
          <div key={getKey(item, startIndex + idx)}>{renderItem(item, startIndex + idx)}</div>
        ))}
      </div>
    </div>
  );
}
