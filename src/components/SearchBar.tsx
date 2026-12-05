import { IconGrid, IconList, IconSearch, IconX } from '@/components/Icons';

type SearchBarProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  onFocus?: () => void;
  onSubmit?: () => void;
  layout?: 'list' | 'grid';
  onToggleLayout?: () => void;
  autoFocus?: boolean;
};

export function SearchBar({
  value,
  onChange,
  placeholder,
  onFocus,
  onSubmit,
  layout,
  onToggleLayout,
  autoFocus,
}: SearchBarProps) {
  return (
    <div className="flex w-full items-center gap-[8px]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit?.();
        }}
        className="flex h-[46px] min-w-0 flex-1 items-center gap-[10px] rounded-[12px] border border-yap-border bg-yap-surface px-[14px] transition-colors focus-within:border-yap-accent"
      >
        <IconSearch size={20} className="flex-none text-yap-muted" />
        <input
          type="text"
          value={value}
          autoFocus={autoFocus}
          onFocus={onFocus}
          onInput={(e) => onChange((e.target as HTMLInputElement).value)}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent text-[15px] font-normal text-yap-text placeholder-yap-muted outline-none"
        />
        {value.length > 0 && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Очистить поиск"
            className="flex h-[28px] w-[28px] flex-none items-center justify-center rounded-full text-yap-muted hover:bg-yap-hover hover:text-yap-text"
          >
            <IconX size={16} />
          </button>
        )}
      </form>

      {layout && onToggleLayout && (
        <button
          type="button"
          onClick={onToggleLayout}
          aria-label={layout === 'list' ? 'Показать плиткой' : 'Показать списком'}
          className="flex h-[46px] w-[46px] flex-none items-center justify-center rounded-[12px] border border-yap-border bg-yap-surface text-yap-text hover:bg-yap-hover active:scale-95"
        >
          {layout === 'list' ? <IconGrid size={20} /> : <IconList size={20} />}
        </button>
      )}
    </div>
  );
}
