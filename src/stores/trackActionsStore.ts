import { create } from 'zustand';
import type { Track } from '@/types/Track';

type TrackActionsState = {
  menuTrack: Track | null;
  editTrack: Track | null;
  playlistTrack: Track | null;
  openMenu: (track: Track) => void;
  openEdit: (track: Track) => void;
  openAddToPlaylist: (track: Track) => void;
  closeAll: () => void;
};

export const useTrackActionsStore = create<TrackActionsState>((set) => ({
  menuTrack: null,
  editTrack: null,
  playlistTrack: null,
  openMenu: (track) => set({ menuTrack: track }),
  openEdit: (track) => set({ menuTrack: null, editTrack: track }),
  openAddToPlaylist: (track) => set({ menuTrack: null, playlistTrack: track }),
  closeAll: () => set({ menuTrack: null, editTrack: null, playlistTrack: null }),
}));
