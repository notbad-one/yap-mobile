import { dismissToast, useToastStore } from '@/stores/toastStore';

export function AppToaster() {
  const toasts = useToastStore((s) => s.toasts);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="yap-toast-stack pointer-events-none flex flex-col gap-[8px]"
    >
      {toasts.map((item) => {
        const isError = item.kind === 'error';
        const isLoading = item.kind === 'loading';

        return (
          <div
            key={item.id}
            role={isError ? 'alert' : 'status'}
            data-yap-toast="true"
            onClick={() => dismissToast(item.id)}
            className={`${
              item.exiting ? 'yap-toast-out' : 'yap-toast-in'
            } pointer-events-auto flex w-full cursor-pointer items-center gap-[10px] rounded-[14px] border border-yap-border-strong bg-yap-window px-[12px] py-[10px] shadow-[0_6px_16px_rgba(0,0,0,0.45)]`}
          >
            <span
              aria-hidden="true"
              className={`flex h-[22px] w-[22px] flex-none items-center justify-center rounded-full ${
                isError
                  ? 'bg-yap-danger/20 text-yap-danger-text'
                  : 'bg-yap-accent/25 text-yap-accent-light'
              }`}
            >
              {isLoading ? (
                <span className="kit-spinner text-[12px]" />
              ) : (
                <svg
                  viewBox="0 0 16 16"
                  fill="none"
                  className="h-[14px] w-[14px]"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    d="M8 4V9"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                  <circle cx="8" cy="12" r="1.15" fill="currentColor" />
                </svg>
              )}
            </span>

            <div className="min-w-0 flex-1 text-left">
              <p className="m-0 text-[13px] font-medium leading-[1.3] text-yap-text">
                {item.message}
              </p>
              {item.description && (
                <p className="m-0 mt-[2px] break-words text-[11px] font-normal leading-[1.25] text-yap-muted">
                  {item.description}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
