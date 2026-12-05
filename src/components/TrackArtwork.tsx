import { useRef } from 'preact/hooks';
import { IconAlbum, IconDisc, IconPlaylist, IconTrack, IconUser } from '@/components/Icons';
import { useIntersection } from '@/hooks/useIntersection';
import { useCatalogRevision } from '@/hooks/useLibrary';
import { hasCachedTrackCover, useTrackCover } from '@/hooks/useTrackCover';

type TrackArtworkProps = {
  path?: string | null;
  kind?: 'track' | 'album' | 'artist' | 'playlist' | 'disc';
  active?: boolean;
  size?: number;
  iconSize?: number;
  rounded?: string;
  className?: string;
  lazy?: boolean;
};

export function TrackArtwork({
  path,
  kind = 'track',
  active = false,
  size = 36,
  iconSize = 18,
  rounded = 'rounded-[6px]',
  className = '',
  lazy = true,
}: TrackArtworkProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const revision = useCatalogRevision((s) => s.revision);
  const maxSize = size <= 96 ? 160 : size <= 200 ? 360 : 720;
  const alreadyCached = hasCachedTrackCover(path ?? undefined, revision, maxSize);
  const visible = useIntersection(lazy && !alreadyCached ? containerRef : { current: null }, '220px');
  const shouldLoad = Boolean(path) && (!lazy || alreadyCached || visible);
  const { coverSrc: coverUrl } = useTrackCover(path ?? undefined, shouldLoad, maxSize);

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
      ref={containerRef}
      style={{ width: `${size}px`, height: `${size}px` }}
      className={`relative flex flex-none items-center justify-center overflow-hidden ${rounded} ${
        active ? 'bg-yap-active-row' : 'bg-yap-artwork'
      } ${className}`}
    >
      {coverUrl ? (
        <img
          src={coverUrl}
          alt=""
          decoding="async"
          className="yap-cover-fade h-full w-full object-cover"
        />
      ) : (
        <IconComponent
          size={iconSize}
          className={active ? 'text-yap-accent' : 'text-yap-muted'}
        />
      )}
    </div>
  );
}
