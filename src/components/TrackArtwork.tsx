import { IconAlbum, IconDisc, IconPlaylist, IconTrack, IconUser } from '@/components/Icons';
import { useTrackCover } from '@/hooks/useTrackCover';

type TrackArtworkProps = {
  path?: string | null;
  kind?: 'track' | 'album' | 'artist' | 'playlist' | 'disc';
  active?: boolean;
  size?: number;
  iconSize?: number;
  rounded?: string;
  className?: string;
};

export function TrackArtwork({
  path,
  kind = 'track',
  active = false,
  size = 36,
  iconSize = 18,
  rounded = 'rounded-[6px]',
  className = '',
}: TrackArtworkProps) {
  const { coverSrc: coverUrl } = useTrackCover(path ?? undefined);

  const IconComponent =
    kind === 'album'
      ? IconAlbum
      : kind === 'artist'
        ? IconUser
        : kind === 'playlist'
          ? IconPlaylist
          : kind === 'disc'
            ? IconDisc
            : IconTrack;

  return (
    <div
      style={{ width: `${size}px`, height: `${size}px` }}
      className={`relative flex flex-none items-center justify-center overflow-hidden ${rounded} ${
        active ? 'bg-[#181c29]' : 'bg-[#050506]'
      } ${className}`}
    >
      {coverUrl ? (
        <img
          src={coverUrl}
          alt=""
          loading="lazy"
          decoding="async"
          className="yap-cover-fade h-full w-full object-cover"
        />
      ) : (
        <IconComponent
          size={iconSize}
          className={active ? 'text-[#2f4bbe]' : 'text-[#a1a1aa]'}
        />
      )}
    </div>
  );
}
