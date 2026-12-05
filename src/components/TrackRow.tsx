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
        openMenu(track);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
      className={`yap-list-item flex h-[60px] w-full items-center gap-[12px] rounded-[14px] pl-[12px] pr-[6px] py-[8px] text-left active:opacity-80 ${
        active ? 'bg-[#181c29]' : 'bg-[#101012] hover:bg-[#1c1c1f]'
      }`}
    >
      {indexNumber !== undefined ? (
        <span
          className={`w-[28px] flex-none text-center text-[14px] font-medium ${
            active ? 'text-[#6e8bf5]' : 'text-[#a1a1aa]'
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
            active ? 'text-[#6e8bf5]' : 'text-[#fafafa]'
          }`}
        >
          {track.name}
        </p>
        <p className="m-0 mt-[2px] truncate text-[13px] font-normal leading-[1.22] text-[#a1a1aa]">
          {secondaryText}
        </p>
      </div>

      {rightSlot ?? (
        <div className="flex flex-none items-center gap-[2px]">
          <span className="pr-[4px] text-[13px] font-normal text-[#a1a1aa]">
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
              className="flex h-[34px] w-[32px] items-center justify-center rounded-full text-[#a1a1aa] hover:bg-[#27272a] hover:text-[#fafafa]"
            >
              <IconMore size={17} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
