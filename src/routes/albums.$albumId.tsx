import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { CollapsibleHeader } from '@/components/CollapsibleHeader';
import { IconChevronLeft, IconPlay, IconQueue, IconShuffle } from '@/components/Icons';
import { TrackArtwork } from '@/components/TrackArtwork';
import { TrackRow } from '@/components/TrackRow';
import { VirtualList } from '@/components/VirtualList';
import { useCollectionTracks, useCollections } from '@/hooks/useLibrary';
import { addTrackToQueue, usePlayerStore } from '@/stores/playerStore';
import { decodeRouteParam, formatTrackCount } from '@/utils/collections';
import { spotifyShuffle } from '@/utils/shuffle';
import { toast } from '@/utils/toast';

export const Route = createFileRoute('/albums/$albumId')({
  component: AlbumDetailPage,
});

function AlbumDetailPage() {
  const { albumId } = Route.useParams();
  const decodedAlbumId = decodeRouteParam(albumId);
  const navigate = useNavigate();
  const router = useRouter();
  const albums = useCollections('album')?.data ?? [];
  const album = albums.find((a) => a.id === albumId || a.id === decodedAlbumId);
  const tracksResult = useCollectionTracks('album', album?.id ?? decodedAlbumId);
  const tracks = tracksResult?.data ?? [];

  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const playTrack = usePlayerStore((s) => s.playTrack);

  const totalMinutes = Math.round(
    tracks.reduce((sum, t) => sum + (t.duration ?? 0), 0) / 60,
  );
  const albumTitle = album?.name ?? tracks[0]?.album ?? 'Альбом';
  const artistName = album?.subtitle ?? tracks[0]?.albumArtist ?? tracks[0]?.artists[0] ?? '';
  const year = album?.year ?? tracks[0]?.year;

  const handlePlayAll = () => {
    if (tracks.length > 0) {
      playTrack(tracks[0], tracks);
    }
  };

  const handleShuffle = () => {
    if (tracks.length === 0) return;
    const shuffled = spotifyShuffle(tracks);
    playTrack(shuffled[0], shuffled);
  };

  const handleAddToQueue = async () => {
    if (tracks.length === 0) return;
    for (const track of tracks) {
      await addTrackToQueue(track);
    }
    toast.info('Альбом добавлен в очередь');
  };

  return (
    <div className="flex flex-col gap-[14px] px-[16px] pb-[16px]">
      <CollapsibleHeader bleedPx={16}>
        <div className="flex items-center justify-between">
          <button
            type="button"
            aria-label="Назад"
            onClick={() => router.history.back()}
            className="flex h-[36px] w-[36px] items-center justify-center rounded-full bg-yap-surface text-yap-text hover:bg-yap-hover"
          >
            <IconChevronLeft size={20} />
          </button>
        </div>
      </CollapsibleHeader>

      <div className="flex flex-col items-center gap-[14px]">
        <TrackArtwork
          path={album?.coverPath ?? tracks[0]?.path}
          kind="album"
          active
          size={188}
          iconSize={54}
          rounded="rounded-[20px]"
          className="!bg-yap-artwork-active"
        />
      </div>

      <div className="flex flex-col gap-[8px]">
        <h1 className="m-0 text-[22px] font-semibold leading-[1.2] text-yap-text">
          {albumTitle}
        </h1>

        {artistName && (
          <button
            type="button"
            onClick={() =>
              void navigate({
                to: '/artists/$artistId',
                params: { artistId: tracks[0]?.artists[0] ?? artistName },
              })
            }
            className="flex w-fit items-center gap-[8px] rounded-[10px] py-[2px] text-left"
          >
            <TrackArtwork path={null} kind="artist" size={28} iconSize={14} rounded="rounded-[6px]" className="!bg-yap-artwork" />
            <span className="text-[13px] font-medium text-yap-text">{artistName}</span>
          </button>
        )}

        <p className="m-0 text-[12px] text-yap-muted">
          {['Альбом', year, formatTrackCount(tracks.length), totalMinutes > 0 ? `${totalMinutes} мин` : null]
            .filter(Boolean)
            .join(' · ')}
        </p>

        <div className="flex items-center justify-between pt-[4px]">
          <button
            type="button"
            onClick={() => void handleAddToQueue()}
            className="flex h-[32px] items-center gap-[6px] rounded-full border border-yap-border-strong bg-yap-hover px-[12px] text-[13px] font-normal text-yap-text hover:bg-yap-elevated"
          >
            <IconQueue size={15} />
            <span>В очередь</span>
          </button>

          <div className="flex items-center gap-[10px]">
            <button
              type="button"
              aria-label="Перемешать"
              onClick={handleShuffle}
              className="flex h-[36px] w-[36px] items-center justify-center rounded-full text-yap-muted hover:bg-yap-hover hover:text-yap-text"
            >
              <IconShuffle size={18} />
            </button>
            <button
              type="button"
              aria-label="Воспроизвести альбом"
              onClick={handlePlayAll}
              className="flex h-[42px] w-[42px] items-center justify-center rounded-full bg-yap-accent text-white hover:bg-yap-accent-hover"
            >
              <IconPlay size={18} className="ml-[2px]" />
            </button>
          </div>
        </div>
      </div>

      {!tracksResult ? (
        <div className="flex justify-center py-[32px] text-yap-muted">
          <span className="kit-spinner" />
        </div>
      ) : (
        <VirtualList
          items={tracks}
          rowHeight={80}
          gap={6}
          getKey={(track) => track.path}
          renderItem={(track, idx) => (
            <TrackRow
              track={track}
              indexNumber={track.trackNumber ?? idx + 1}
              subtitle={track.artists.join(', ')}
              active={currentTrackPath === track.path}
              lazyCover={false}
              onClick={() => playTrack(track, tracks)}
            />
          )}
        />
      )}
    </div>
  );
}
