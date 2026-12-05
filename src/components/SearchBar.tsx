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
        className="flex h-[46px] min-w-0 flex-1 items-center gap-[10px] rounded-[12px] border border-[#1c1c1f] bg-[#101012] px-[14px] transition-colors focus-within:border-[#2f4bbe]"
      >
        <IconSearch size={20} className="flex-none text-[#a1a1aa]" />
        <input
          type="text"
          value={value}
          autoFocus={autoFocus}
          onFocus={onFocus}
          onInput={(e) => onChange((e.target as HTMLInputElement).value)}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent text-[15px] font-normal text-[#fafafa] placeholder-[#a1a1aa] outline-none"
        />
        {value.length > 0 && (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Очистить поиск"
            className="flex h-[28px] w-[28px] flex-none items-center justify-center rounded-full text-[#a1a1aa] hover:bg-[#1c1c1f] hover:text-[#fafafa]"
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
          className="flex h-[46px] w-[46px] flex-none items-center justify-center rounded-[12px] border border-[#1c1c1f] bg-[#101012] text-[#fafafa] hover:bg-[#1c1c1f] active:scale-95"
        >
          {layout === 'list' ? <IconGrid size={20} /> : <IconList size={20} />}
        </button>
      )}
    </div>
  );
}
