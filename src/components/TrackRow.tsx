import { IconMore } from '@/components/Icons';
import { TrackArtwork } from '@/components/TrackArtwork';
import { useTrackActionsStore } from '@/stores/trackActionsStore';
import { formatPlaybackTime } from '@/utils/formatPlaybackTime';
import type { Track } from '@/types/Track';

type TrackRowProps = {
  track: Track;
  active?: boolean;
  indexNumber?: number;
  subtitle?: string;
  onClick: () => void;
  rightSlot?: preact.ComponentChildren;
  hideMenu?: boolean;
  disableContextMenu?: boolean;
  lazyCover?: boolean;
};

export function TrackRow({
  track,
  active = false,
  indexNumber,
  subtitle,
  onClick,
  rightSlot,
  hideMenu = false,
  disableContextMenu = false,
  lazyCover = true,
}: TrackRowProps) {
  const openMenu = useTrackActionsStore((s) => s.openMenu);
  const format = track.path.split('.').pop()?.toUpperCase() || '';
  const artistText = track.artists.length > 0 ? track.artists.join(', ') : 'Неизвестный исполнитель';
  const secondaryText = subtitle ?? (format ? `${artistText} · ${format}` : artistText);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!disableContextMenu) {
          openMenu(track);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className={`yap-list-item flex h-[60px] w-full items-center gap-[12px] rounded-[14px] pl-[12px] pr-[6px] py-[8px] text-left active:opacity-80 ${
        active ? 'bg-yap-active-row' : 'bg-yap-surface hover:bg-yap-hover'
      }`}
    >
      {indexNumber !== undefined ? (
        <span
          className={`w-[28px] flex-none text-center text-[14px] font-medium ${
            active ? 'text-yap-accent-light' : 'text-yap-muted'
          }`}
        >
          {indexNumber}
        </span>
      ) : (
        <TrackArtwork
          path={track.path}
          active={active}
          size={44}
          iconSize={20}
          rounded="rounded-[8px]"
          lazy={lazyCover}
        />
      )}

      <div className="min-w-0 flex-1 flex-col gap-[3px]">
        <p
          className={`m-0 truncate text-[15px] font-medium leading-[1.22] ${
            active ? 'text-yap-accent-light' : 'text-yap-text'
          }`}
        >
          {track.name}
        </p>
        <p className="m-0 mt-[2px] truncate text-[13px] font-normal leading-[1.22] text-yap-muted">
          {secondaryText}
        </p>
      </div>

      {rightSlot ?? (
        <div className="flex flex-none items-center gap-[2px]">
          <span className="pr-[4px] text-[13px] font-normal text-yap-muted">
            {track.duration ? formatPlaybackTime(track.duration) : '0:00'}
          </span>
          {!hideMenu && (
            <button
              type="button"
              aria-label="Действия с треком"
              onClick={(e) => {
                e.stopPropagation();
                openMenu(track);
              }}
              className="flex h-[34px] w-[32px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-elevated hover:text-yap-text"
            >
              <IconMore size={17} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
