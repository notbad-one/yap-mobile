import { listen } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import { create } from 'zustand';
import { type Track } from '@/types/Track';
import { type TrackSort } from '@/stores/trackViewStore';
import { toast } from '@/utils/toast';
import { type CollectionSummary } from '@/utils/collections';
import { isTauri } from '@/utils/isTauri';
import {
  getWebTracksByPaths,
  queryWebCollectionTracks,
  queryWebCollections,
  queryWebTracks,
} from '@/utils/webLibrary';

type ReleaseProgress = { phase: 'artists' | 'releases'; current: number; total: number };
export const useMetadataLookup = create<{
  running: boolean;
  releaseProgress: ReleaseProgress | null;
  releaseRevision: number;
  logRevision: number;
}>(() => ({
  running: false,
  releaseProgress: null,
  releaseRevision: 0,
  logRevision: 0,
}));
export const useCatalogRevision = create<{ revision: number }>(() => ({ revision: 0 }));
const usePlayCountRevision = create<{ revision: number }>(() => ({ revision: 0 }));
export const invalidateCatalog = () => useCatalogRevision.setState(({ revision }) => ({ revision: revision + 1 }));
export const listenForCatalogChanges = async () => {
  if (!isTauri()) return () => {};
  const listeners = await Promise.allSettled([
    listen('library:metadata', invalidateCatalog),
    listen('library:play-count', () => usePlayCountRevision.setState(({ revision }) => ({ revision: revision + 1 }))),
    listen<boolean>('library:metadata-running', ({ payload }) => useMetadataLookup.setState({ running: payload })),
    listen<ReleaseProgress | null>('library:release-progress', ({ payload }) => useMetadataLookup.setState({ releaseProgress: payload })),
    listen('library:release-catalog', () => useMetadataLookup.setState(({ releaseRevision }) => ({ releaseRevision: releaseRevision + 1 }))),
    listen('library:metadata-log', () => useMetadataLookup.setState(({ logRevision }) => ({ logRevision: logRevision + 1 }))),
    listen('library:metadata-error', () => toast.error('Не удалось закончить поиск метаданных')),
    listen('library:metadata-permission-denied', () =>
      toast.error(
        'Теги обновлены только в приложении: нет доступа к изменению аудиофайлов',
        'Откройте Настройки → «Метаданные и тексты» и выдайте доступ ко всем файлам',
      ),
    ),
  ]);
  return () => {
    for (const listener of listeners) {
      if (listener.status === 'fulfilled') listener.value();
    }
  };
};
export const subscribeToCatalog = (listener: () => void) => useCatalogRevision.subscribe(listener);

export type CollectionKind = 'album' | 'artist' | 'playlist';
export type TrackQuery = { sort: TrackSort | 'path'; text: string; excludePlaylist?: number };
type Cursor = { id: number; revision: number };
type Page = { tracks: Track[]; nextCursor: Cursor | null; revision: number };
type LoadedPage = Page & { queryKey: string; requestKey: string };

export const tracksByPaths = (paths: string[]) =>
  isTauri() ? invoke<Track[]>('library_tracks_by_paths', { paths }) : Promise.resolve(getWebTracksByPaths(paths));

const resourceCache = new Map<string, { requestKey: string; data: unknown }>();
const cachedTrackPages = new Map<string, LoadedPage>();

function useLibraryResource<T>(key: string, load: () => Promise<T>, enabled: boolean, playbackRevision = 0) {
  const revision = useCatalogRevision((state) => state.revision);
  const requestKey = JSON.stringify([key, revision, playbackRevision]);
  const cached = enabled ? resourceCache.get(key) : undefined;
  const [result, setResult] = useState<{ key: string; data?: T; error?: string } | undefined>(() =>
    cached ? { key, data: cached.data as T } : undefined,
  );
  useEffect(() => {
    if (!enabled) return;
    const hit = resourceCache.get(key);
    if (hit && hit.requestKey === requestKey) {
      setResult({ key, data: hit.data as T });
      return;
    }
    let active = true;
    void load().then(
      (data) => {
        resourceCache.set(key, { requestKey, data });
        if (active) setResult({ key, data });
      },
      (error) => { if (active) setResult({ key, error: String(error) }); },
    );
    return () => { active = false; };
  }, [requestKey, enabled]);
  if (enabled && result?.key === key) return result;
  if (cached) return { key, data: cached.data as T };
  return undefined;
}

export const useLibraryTrack = (path: string | null) =>
  useLibraryResource(
    JSON.stringify(path),
    () => path ? tracksByPaths([path]).then(([track]) => track) : Promise.resolve(undefined),
    path !== null,
  )?.data;

export const useCollections = (kind: CollectionKind, text = '', enabled = true) =>
  useLibraryResource(
    JSON.stringify([kind, text]),
    () => (isTauri() ? invoke<CollectionSummary[]>('library_collections', { kind, text }) : Promise.resolve(queryWebCollections(kind, text))),
    enabled,
  );

export function useCollectionTracks(kind: CollectionKind, id?: string) {
  const playbackRevision = usePlayCountRevision((state) => kind === 'album' && id !== undefined ? state.revision : 0);
  return useLibraryResource(
    JSON.stringify([kind, id]),
    () => (isTauri() ? invoke<Track[]>('library_collection_tracks', { kind, id }) : Promise.resolve(id ? queryWebCollectionTracks(kind, id) : [])),
    id !== undefined,
    playbackRevision,
  );
}

export const useExternalTracks = (ids: string[]) =>
  useLibraryResource(
    JSON.stringify(ids),
    () => invoke<Record<string, Track>>('library_external_tracks', { ids }),
    ids.length > 0,
  );

const readPage = (query: TrackQuery, cursor: Cursor | null = null) =>
  isTauri()
    ? invoke<Page>('library_tracks_page', { query, cursor })
    : Promise.resolve<Page>({ tracks: queryWebTracks(query), nextCursor: null, revision: 0 });

export function useTrackPages(query: TrackQuery, enabled = true) {
  const revision = useCatalogRevision((state) => state.revision);
  const [attempt, setAttempt] = useState(0);
  const queryKey = JSON.stringify([query.sort, query.text, query.excludePlaylist]);
  const requestKey = JSON.stringify([queryKey, revision, attempt]);
  const initialCached = enabled ? cachedTrackPages.get(queryKey) : undefined;
  const [loaded, setLoaded] = useState<LoadedPage | undefined>(() => initialCached);
  const lastPage = useRef<LoadedPage | undefined>(initialCached);
  const [failure, setFailure] = useState<{ key: string; message: string }>();
  const pending = useRef<LoadedPage>();
  const [loadingMore, setLoadingMore] = useState(false);
  const activeLoaded = loaded?.queryKey === queryKey ? loaded : cachedTrackPages.get(queryKey);
  const page = enabled ? activeLoaded : undefined;
  const fresh = page?.requestKey === requestKey;
  const error = enabled && failure?.key === requestKey ? failure.message : undefined;

  useEffect(() => {
    if (!enabled) return;
    setLoadingMore(false);
    const cached = cachedTrackPages.get(queryKey);
    if (cached && cached.requestKey === requestKey) {
      lastPage.current = cached;
      setLoaded(cached);
      return;
    }
    let active = true;
    const previous = lastPage.current?.queryKey === queryKey ? lastPage.current : cached;
    const visibleCount = previous ? previous.tracks.length : 0;
    const refresh = async () => {
      const result = await readPage(query);
      while (active && result.nextCursor && result.tracks.length < visibleCount) {
        const next = await readPage(query, result.nextCursor);
        if (next.revision !== result.revision) return next;
        result.tracks.push(...next.tracks);
        result.nextCursor = next.nextCursor;
      }
      return result;
    };
    void refresh().then(
      (result) => {
        if (!active) return;
        setFailure(undefined);
        const next = { ...result, queryKey, requestKey };
        cachedTrackPages.set(queryKey, next);
        lastPage.current = next;
        setLoaded(next);
      },
      (reason) => { if (active) setFailure({ key: requestKey, message: String(reason) }); },
    );
    return () => {
      active = false;
      pending.current = undefined;
    };
  }, [requestKey, enabled]);

  const loadMore = () => {
    if (!page?.nextCursor || pending.current === page) return;
    pending.current = page;
    setLoadingMore(true);
    setFailure(undefined);
    void readPage(query, page.nextCursor).then(
      (result) => {
        if (pending.current !== page) return;
        const next = {
          ...result,
          queryKey,
          requestKey,
          tracks: result.revision === page.revision ? [...page.tracks, ...result.tracks] : result.tracks,
        };
        cachedTrackPages.set(queryKey, next);
        lastPage.current = next;
        setLoaded(next);
      },
      (reason) => { if (pending.current === page) setFailure({ key: requestKey, message: String(reason) }); },
    ).finally(() => {
      if (pending.current === page) {
        pending.current = undefined;
        setLoadingMore(false);
      }
    });
  };

  return {
    tracks: page?.tracks ?? [],
    hasMore: Boolean(page?.nextCursor),
    loading: enabled && !fresh && !page && !error,
    loadingMore: enabled && loadingMore,
    error,
    loadMore,
    retry: () => fresh ? loadMore() : setAttempt((count) => count + 1),
  };
}
