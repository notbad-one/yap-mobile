import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router';
import { useState } from 'preact/hooks';
import { IconAlbum, IconChevronLeft, IconMore, IconPlay, IconQueue, IconShuffle, IconX } from '@/components/Icons';
import { TrackArtwork } from '@/components/TrackArtwork';
import { TrackRow } from '@/components/TrackRow';
import { VirtualList } from '@/components/VirtualList';
import { useCollectionTracks, useCollections } from '@/hooks/useLibrary';
import { addTrackToQueue, usePlayerStore } from '@/stores/playerStore';
import { decodeRouteParam, formatTrackCount } from '@/utils/collections';
import { spotifyShuffle } from '@/utils/shuffle';
import { toast } from '@/utils/toast';

export const Route = createFileRoute('/artists/$artistId')({
  component: ArtistDetailPage,
});

function ArtistDetailPage() {
  const { artistId } = Route.useParams();
  const navigate = useNavigate();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const artists = useCollections('artist')?.data ?? [];
  const albums = useCollections('album')?.data ?? [];
  const decodedId = decodeRouteParam(artistId);
  const artist = artists.find(
    (a) =>
      a.id === decodedId ||
      a.id === artistId ||
      a.id === decodedId.toLowerCase() ||
      a.name.toLowerCase() === decodedId.toLowerCase(),
  );
  const tracksResult = useCollectionTracks('artist', artist?.id ?? decodedId.toLowerCase());
  const tracks = tracksResult?.data ?? [];

  const artistName = artist?.name ?? decodedId;
  const artistAlbums = albums.filter(
    (al) =>
      al.subtitle?.toLowerCase() === artistName.toLowerCase() ||
      al.artists?.some((n) => n.toLowerCase() === artistName.toLowerCase()),
  );

  const totalPlays = tracks.reduce((sum, t) => sum + (t.playCount ?? 0), 0);
  const genres = Array.from(new Set(tracks.flatMap((t) => t.genres).filter(Boolean))).slice(0, 3);

  const currentTrackPath = usePlayerStore((s) => s.currentTrackPath);
  const playTrack = usePlayerStore((s) => s.playTrack);

  const handleShuffleAll = () => {
    if (tracks.length === 0) return;
    const shuffled = spotifyShuffle(tracks);
    playTrack(shuffled[0], shuffled);
  };

  const handleQueueAll = async () => {
    if (tracks.length === 0) return;
    for (const track of tracks) {
      await addTrackToQueue(track);
    }
    toast.info('Треки исполнителя добавлены в очередь');
  };

  return (
    <div className="flex flex-col gap-[14px] px-[16px] pb-[16px] pt-[6px]">
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-label="Назад"
          onClick={() => router.history.back()}
          className="flex h-[36px] w-[36px] items-center justify-center rounded-full bg-[#101012] text-[#fafafa] hover:bg-[#1c1c1f]"
        >
          <IconChevronLeft size={20} />
        </button>
        <button
          type="button"
          aria-label="Дополнительно"
          onClick={() => setMenuOpen(true)}
          className="flex h-[36px] w-[36px] items-center justify-center rounded-full bg-[#101012] text-[#fafafa] hover:bg-[#1c1c1f]"
        >
          <IconMore size={18} />
        </button>
      </div>

      <div className="flex flex-col items-center gap-[8px] text-center">
        <div className="flex h-[124px] w-[124px] items-center justify-center overflow-hidden rounded-full border border-[#2f4bbe]/45 bg-[#14182b]">
          <TrackArtwork
            path={artist?.coverPath ?? tracks[0]?.path}
            kind="artist"
            active
            size={124}
            iconSize={44}
            rounded="rounded-full"
            className="!h-full !w-full !bg-[#14182b]"
          />
        </div>
        <h1 className="m-0 text-[22px] font-medium text-[#fafafa]">{artistName}</h1>
        <p className="m-0 text-[12px] text-[#a1a1aa]">
          {artistAlbums.length} альбомов · {formatTrackCount(tracks.length)} · {totalPlays} воспроизведений
        </p>
        {genres.length > 0 && (
          <p className="m-0 text-[11px] text-[#71717a]">{genres.join(', ')}</p>
        )}
      </div>

      <div className="flex items-center justify-between gap-[8px]">
        <div className="flex items-center gap-[8px]">
          <button
            type="button"
            onClick={handleShuffleAll}
            className="flex h-[34px] items-center gap-[6px] rounded-[18px] border border-[#27272a] bg-[#1c1c1f] px-[14px] text-[13px] font-normal text-[#fafafa] hover:bg-[#27272a]"
          >
            <IconShuffle size={15} />
            <span>Перемешать</span>
          </button>

          <button
            type="button"
            onClick={() => void handleQueueAll()}
            className="flex h-[34px] items-center gap-[6px] rounded-[18px] border border-[#27272a] bg-[#1c1c1f] px-[14px] text-[13px] font-normal text-[#fafafa] hover:bg-[#27272a]"
          >
            <IconQueue size={15} />
            <span>В очередь</span>
          </button>
        </div>

        <button
          type="button"
          aria-label="Воспроизвести"
          onClick={() => {
            if (tracks.length > 0) playTrack(tracks[0], tracks);
          }}
          className="flex h-[40px] w-[40px] items-center justify-center rounded-full bg-[#2f4bbe] text-[#fafafa] hover:bg-[#3d5acb]"
        >
          <IconPlay size={17} className="ml-[2px]" />
        </button>
      </div>

      {artistAlbums.length > 0 && (
        <section className="flex flex-col gap-[8px]">
          <div className="flex items-center justify-between">
            <h2 className="m-0 text-[16px] font-medium text-[#fafafa]">Альбомы</h2>
            <button
              type="button"
              onClick={() => void navigate({ to: '/albums', search: { artist: artistName } })}
              className="text-[12px] font-medium text-[#6e8bf5]"
            >
              Показать все
            </button>
          </div>
          <div className="flex gap-[8px] overflow-x-auto pb-[4px] [scrollbar-width:none]">
            {artistAlbums.map((al, idx) => (
              <button
                key={al.id}
                type="button"
                onClick={() => void navigate({ to: '/albums/$albumId', params: { albumId: al.id } })}
                className="flex w-[126px] flex-none flex-col gap-[6px] rounded-[12px] border border-[#1c1c20] bg-[#101012] p-[8px] pb-[10px] text-left hover:bg-[#1c1c1f] active:scale-[0.985]"
              >
                <TrackArtwork
                  path={al.coverPath}
                  kind="album"
                  active={idx === 0}
                  size={110}
                  iconSize={32}
                  rounded="rounded-[8px]"
                  className={`!h-[106px] !w-[110px] ${idx === 0 ? '!bg-[#14182b]' : '!bg-[#18181d]'}`}
                />
                <div className="min-w-0">
                  <p className="m-0 truncate text-[12px] font-medium leading-[1.21] text-[#fafafa]">
                    {al.name}
                  </p>
                  <p className="m-0 mt-[2px] truncate text-[10px] leading-[1.21] text-[#a1a1aa]">
                    {[al.year, formatTrackCount(al.trackCount)].filter(Boolean).join(' · ')}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-[6px]">
        <div className="flex items-center justify-between">
          <h2 className="m-0 text-[16px] font-medium text-[#fafafa]">Локальные треки</h2>
          <span className="text-[12px] text-[#a1a1aa]">{formatTrackCount(tracks.length)}</span>
        </div>
        {!tracksResult ? (
          <div className="flex justify-center py-[24px] text-[#a1a1aa]">
            <span className="kit-spinner" />
          </div>
        ) : (
          <VirtualList
            items={tracks}
            rowHeight={60}
            gap={4}
            getKey={(track) => track.path}
            renderItem={(track, idx) => {
              const ext = track.path.split('.').pop()?.toUpperCase();
              const rowSub = [track.album, ext].filter(Boolean).join(' · ') || undefined;
              return (
                <TrackRow
                  track={track}
                  indexNumber={idx + 1}
                  subtitle={rowSub}
                  active={currentTrackPath === track.path}
                  lazyCover={false}
                  onClick={() => playTrack(track, tracks)}
                />
              );
            }}
          />
        )}
      </section>

      {menuOpen && (
        <div
          className="yap-backdrop-enter fixed inset-0 z-50 flex items-end justify-center bg-black/70"
          onClick={() => setMenuOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="yap-sheet-enter w-full max-w-[480px] rounded-t-[24px] border-t border-[#27272a] bg-[#141418] px-[16px] pb-[max(20px,env(safe-area-inset-bottom))] pt-[12px]"
          >
            <div className="mx-auto mb-[10px] h-[4px] w-[36px] rounded-full bg-[#27272a]" />
            <div className="mb-[12px] flex items-center justify-between">
              <div className="min-w-0">
                <p className="m-0 truncate text-[16px] font-medium text-[#fafafa]">{artistName}</p>
                <p className="m-0 text-[12px] text-[#a1a1aa]">{formatTrackCount(tracks.length)}</p>
              </div>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => setMenuOpen(false)}
                className="flex h-[32px] w-[32px] items-center justify-center rounded-full text-[#a1a1aa] hover:bg-[#27272a]"
              >
                <IconX size={18} />
              </button>
            </div>
            <div className="flex flex-col gap-[4px]">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  if (tracks.length > 0) playTrack(tracks[0], tracks);
                }}
                className="flex h-[46px] items-center gap-[12px] rounded-[12px] px-[10px] text-left text-[15px] text-[#fafafa] hover:bg-[#1c1c1f]"
              >
                <IconPlay size={18} className="text-[#a1a1aa]" />
                <span>Воспроизвести всё</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  handleShuffleAll();
                }}
                className="flex h-[46px] items-center gap-[12px] rounded-[12px] px-[10px] text-left text-[15px] text-[#fafafa] hover:bg-[#1c1c1f]"
              >
                <IconShuffle size={18} className="text-[#a1a1aa]" />
                <span>Перемешать треки</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void handleQueueAll();
                }}
                className="flex h-[46px] items-center gap-[12px] rounded-[12px] px-[10px] text-left text-[15px] text-[#fafafa] hover:bg-[#1c1c1f]"
              >
                <IconQueue size={18} className="text-[#a1a1aa]" />
                <span>Добавить всё в очередь</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  void navigate({ to: '/albums', search: { artist: artistName } });
                }}
                className="flex h-[46px] items-center gap-[12px] rounded-[12px] px-[10px] text-left text-[15px] text-[#fafafa] hover:bg-[#1c1c1f]"
              >
                <IconAlbum size={18} className="text-[#a1a1aa]" />
                <span>Все альбомы исполнителя</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
