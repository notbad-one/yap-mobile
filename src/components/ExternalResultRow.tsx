import { IconDownload, IconPlay, IconTrack, IconX } from '@/components/Icons';
import { type Track } from '@/types/Track';
import { formatPlaybackTime } from '@/utils/formatPlaybackTime';
import { formatDownloadProgress } from '@/utils/musicDownload';
import { type MusicDownloadProgress, type MusicSearchResult } from '@/utils/ytDlp';

type Props = {
  result: MusicSearchResult;
  existing?: Track;
  downloading?: MusicDownloadProgress;
  busy: boolean;
  onSelect: () => void;
  onCancel: () => void;
};

export function ExternalResultRow({
  result,
  existing,
  downloading,
  busy,
  onSelect,
  onCancel,
}: Props) {
  const durationLabel =
    result.duration && result.duration > 0 ? formatPlaybackTime(result.duration) : null;
  const percent =
    downloading?.phase === 'downloading' && downloading.percent !== null
      ? Math.max(0, Math.min(100, downloading.percent))
      : null;

  return (
    <div className="flex flex-col gap-[6px] rounded-[12px] border border-yap-border bg-yap-surface p-[10px]">
      <div className="flex items-center gap-[10px]">
        <button
          type="button"
          onClick={onSelect}
          disabled={!existing && busy && !downloading}
          className="flex min-w-0 flex-1 items-center gap-[10px] text-left disabled:opacity-60"
        >
          <div className="relative flex h-[44px] w-[44px] flex-none items-center justify-center overflow-hidden rounded-[8px] bg-yap-surface-alt text-yap-muted">
            {result.thumbnail ? (
              <img
                src={result.thumbnail}
                alt={result.title}
                loading="lazy"
                className="h-full w-full object-cover"
              />
            ) : (
              <IconTrack size={18} />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-[14px] font-medium text-yap-text">{result.title}</p>
            <p className="m-0 truncate text-[12px] text-yap-muted">
              {[
                result.artist,
                durationLabel,
                existing ? 'В медиатеке' : downloading ? formatDownloadProgress(downloading) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
        </button>

        {downloading ? (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Отменить скачивание"
            className="flex h-[34px] flex-none items-center gap-[4px] rounded-[8px] bg-yap-danger-soft px-[10px] text-[12px] font-medium text-yap-danger-text"
          >
            <IconX size={14} />
            <span>Отмена</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onSelect}
            disabled={!existing && busy}
            aria-label={existing ? 'Воспроизвести' : 'Скачать и воспроизвести'}
            className="flex h-[34px] flex-none items-center gap-[5px] rounded-[8px] bg-yap-active-row px-[10px] text-[12px] font-medium text-yap-accent-light disabled:opacity-50"
          >
            {existing ? <IconPlay size={14} /> : <IconDownload size={14} />}
            <span>{existing ? 'Играть' : 'Скачать'}</span>
          </button>
        )}
      </div>

      {downloading && (
        <div className="h-[3px] w-full overflow-hidden rounded-full bg-yap-surface-alt">
          {percent !== null ? (
            <div
              className="h-full rounded-full bg-yap-accent transition-[width] duration-150"
              style={{ width: `${percent}%` }}
            />
          ) : (
            <div className="h-full w-1/3 animate-pulse rounded-full bg-yap-accent" />
          )}
        </div>
      )}
    </div>
  );
}
