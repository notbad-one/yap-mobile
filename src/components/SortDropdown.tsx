import { useRef, useState } from 'preact/hooks';
import { IconArrowDown, IconArrowUp, IconChevronDown } from '@/components/Icons';
import { useOutsidePointer } from '@/hooks/useOutsidePointer';

export type SortOption<T extends string> = {
  value: T;
  label: string;
};

type SortDropdownProps<T extends string> = {
  countLabel: string;
  value: T;
  options: SortOption<T>[];
  onChange: (value: T) => void;
  descending?: boolean;
  onToggleDirection?: () => void;
};

export function SortDropdown<T extends string>({
  countLabel,
  value,
  options,
  onChange,
  descending = true,
  onToggleDirection,
}: SortDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useOutsidePointer(containerRef, open, () => setOpen(false));

  const currentLabel = options.find((opt) => opt.value === value)?.label ?? options[0]?.label ?? '';

  return (
    <div className="flex w-full items-center justify-between py-[4px]">
      <p className="m-0 whitespace-nowrap text-[14px] font-normal text-yap-muted">
        {countLabel}
      </p>

      <div ref={containerRef} className="relative flex items-center gap-[6px]">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="flex h-[38px] items-center gap-[6px] rounded-[10px] border border-yap-border bg-yap-surface px-[12px] text-[13px] font-normal text-yap-text hover:bg-yap-hover active:scale-95"
        >
          <span className="whitespace-nowrap">{currentLabel}</span>
          <IconChevronDown
            size={15}
            className={`text-yap-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          />
        </button>

        {onToggleDirection && (
          <button
            type="button"
            onClick={onToggleDirection}
            aria-label={descending ? 'По убыванию' : 'По возрастанию'}
            className="flex h-[38px] w-[38px] items-center justify-center rounded-[10px] border border-yap-border bg-yap-surface text-yap-muted hover:bg-yap-hover hover:text-yap-text active:scale-95"
          >
            {descending ? <IconArrowDown size={16} /> : <IconArrowUp size={16} />}
          </button>
        )}

        {open && (
          <div className="yap-dropdown-enter absolute right-0 top-[calc(100%+6px)] z-30 min-w-[180px] rounded-[12px] border border-yap-border-strong bg-yap-window p-[4px] shadow-xl">
            {options.map((opt) => {
              const selected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-[8px] px-[10px] py-[8px] text-left text-[13px] transition-colors ${
                    selected
                      ? 'bg-yap-accent font-medium text-white'
                      : 'text-yap-text hover:bg-yap-elevated'
                  }`}
                >
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
