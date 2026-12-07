import { invoke } from '@tauri-apps/api/core';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { useCatalogRevision } from '@/hooks/useLibrary';
import { useSettingsStore } from '@/stores/settingsStore';
import type { MetadataSource } from '@/types/Settings';

const MAX_CACHED_COVERS = 260;
const MAX_CONCURRENT_COVERS = 4;
const coverCache = new Map<string, string | null>();
const inFlight = new Map<string, Promise<string | undefined>>();

type QueuedTask = {
  cancelled: () => boolean;
  run: () => void;
};

let activeLoads = 0;
const loadQueue: QueuedTask[] = [];

function drainQueue() {
  while (activeLoads < MAX_CONCURRENT_COVERS && loadQueue.length > 0) {
    // Pop newest items first (LIFO) so currently visible covers load before scrolled-past items.
    const next = loadQueue.pop();
    if (!next || next.cancelled()) continue;
    next.run();
  }
}

function scheduleCoverTask<T>(
  run: () => Promise<T>,
  cancelled: () => boolean,
): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const start = () => {
      if (cancelled()) {
        resolve(undefined);
        return;
      }
      activeLoads += 1;
      run()
        .then(resolve, reject)
        .finally(() => {
          activeLoads -= 1;
          drainQueue();
        });
    };
    if (activeLoads < MAX_CONCURRENT_COVERS) {
      start();
    } else {
      loadQueue.push({ cancelled, run: start });
    }
  });
}

function touchCache(cacheKey: string, value: string | null) {
  if (coverCache.has(cacheKey)) {
    coverCache.delete(cacheKey);
  }
  coverCache.set(cacheKey, value);
  while (coverCache.size > MAX_CACHED_COVERS) {
    const oldestKey = coverCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldestUrl = coverCache.get(oldestKey);
    coverCache.delete(oldestKey);
    if (oldestUrl) URL.revokeObjectURL(oldestUrl);
  }
}

function makeCacheKey(
  key: string | number | undefined,
  revision: number,
  maxSize?: number,
  primary?: MetadataSource,
  albumId?: string,
) {
  if (key === undefined) return undefined;
  return `${revision}:${primary ?? 'local'}:${albumId ?? ''}:${maxSize ?? 0}:${key}`;
}

function loadCoverOnce(
  cacheKey: string,
  key: string | number,
  cancelled: () => boolean,
  maxSize?: number,
  primary?: MetadataSource,
  albumId?: string,
): Promise<string | undefined> {
  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  const promise = scheduleCoverTask(
    () =>
      primary !== undefined
        ? invoke<ArrayBuffer | number[]>('library_album_artwork_image', { url: key, primary, albumId })
        : typeof key === 'number'
          ? invoke<ArrayBuffer | number[]>('library_trash_cover', { id: key })
          : invoke<ArrayBuffer | number[]>('get_cover', { path: key, maxSize }),
    cancelled,
  )
    .then(async (result) => {
      if (result === undefined) return undefined;
      const bytes = new Uint8Array(
        result instanceof ArrayBuffer ? result : Uint8Array.from(result).buffer,
      );
      const src = bytes.length ? URL.createObjectURL(new Blob([bytes])) : undefined;
      if (src) {
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            if (typeof img.decode === 'function') {
              void img.decode().catch(() => undefined).finally(resolve);
            } else {
              resolve();
            }
          };
          img.onerror = () => resolve();
          img.src = src;
        });
      }
      touchCache(cacheKey, src ?? null);
      return src;
    })
    .catch(() => {
      touchCache(cacheKey, null);
      return undefined;
    })
    .finally(() => {
      inFlight.delete(cacheKey);
    });

  inFlight.set(cacheKey, promise);
  return promise;
}

export function hasCachedTrackCover(
  path: string | undefined,
  revision: number,
  maxSize?: number,
): boolean {
  if (!path) return false;
  const key = makeCacheKey(path, revision, maxSize);
  return key !== undefined && coverCache.has(key);
}

function useCover(
  key: string | number | undefined,
  revision: number,
  maxSize?: number,
  primary?: MetadataSource,
  albumId?: string,
) {
  const cacheKey = useMemo(
    () => makeCacheKey(key, revision, maxSize, primary, albumId),
    [key, revision, maxSize, primary, albumId],
  );
  const cached = cacheKey ? coverCache.get(cacheKey) : undefined;
  const [cover, setCover] = useState<{ cacheKey?: string; src?: string }>(() =>
    cacheKey && cached !== undefined ? { cacheKey, src: cached ?? undefined } : {},
  );

  useEffect(() => {
    if (key === undefined || !cacheKey) return;

    const hit = coverCache.get(cacheKey);
    if (hit !== undefined) {
      setCover({ cacheKey, src: hit ?? undefined });
      return;
    }

    let active = true;
    void loadCoverOnce(cacheKey, key, () => !active, maxSize, primary, albumId).then((src) => {
      if (active) setCover({ cacheKey, src });
    });

    return () => {
      active = false;
    };
  }, [cacheKey, key, maxSize, primary, albumId]);

  const resolved = cover.cacheKey === cacheKey ? cover : undefined;
  const src = resolved?.src ?? (cached ?? undefined);
  const resolvedDone = resolved !== undefined || cached !== undefined;

  return {
    coverSrc: src,
    loading: cacheKey !== undefined && !resolvedDone,
    clearCover: () => {
      if (cacheKey) {
        const old = coverCache.get(cacheKey);
        if (old) URL.revokeObjectURL(old);
        coverCache.delete(cacheKey);
      }
      setCover({ cacheKey, src: undefined });
    },
  };
}

export function useTrackCover(path: string | undefined, enabled = true, maxSize?: number) {
  return useCover(
    enabled && path ? path : undefined,
    useCatalogRevision((state) => state.revision),
    maxSize,
  );
}

export function useTrashCover(id: number | undefined) {
  return useCover(id, 0, 160);
}

export function useCatalogCover(url: string | undefined, albumId?: string, savedWhenOff = false) {
  const primary = useSettingsStore((state) => state.metadataSource);
  return useCover(primary === 'off' && !savedWhenOff ? undefined : url, 0, undefined, primary, albumId);
}
