import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type TrackSort = 'name' | 'artist' | 'duration' | 'added';
export type LibrarySort = TrackSort | 'releaseYear' | 'created';

type TrackViewState = {
  layout: 'list' | 'grid';
  sort: LibrarySort;
  tracksDescending: boolean;
  setLayout: (layout: TrackViewState['layout']) => void;
  setSort: (sort: LibrarySort) => void;
  toggleTracksDescending: () => void;
};

export const useTrackViewStore = create<TrackViewState>()(
  persist(
    (set) => ({
      layout: 'list',
      sort: 'name',
      tracksDescending: true,
      setLayout: (layout) => set({ layout }),
      setSort: (sort) => set({ sort }),
      toggleTracksDescending: () => set((s) => ({ tracksDescending: !s.tracksDescending })),
    }),
    { name: 'yap-track-view' },
  ),
);
