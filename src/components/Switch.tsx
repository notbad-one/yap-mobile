type SwitchProps = {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel?: string;
};

export function Switch({ checked, onChange, ariaLabel }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[32px] w-[54px] flex-none items-center rounded-full p-[3px] transition-colors duration-200 ${
        checked ? 'bg-[#2f4bbe]' : 'bg-[#27272a]'
      }`}
    >
      <span
        className={`block h-[26px] w-[26px] rounded-full bg-[#fafafa] transition-transform duration-250 ease-[cubic-bezier(0.34,1.56,0.64,1)] ${
          checked ? 'translate-x-[22px]' : 'translate-x-0'
        }`}
      />
    </button>
  );
}
