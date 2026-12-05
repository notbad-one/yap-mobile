import { create } from 'zustand';
import type { CollectionSummary } from '@/utils/collections';
import type { Track } from '@/types/Track';

export type PlaylistSheetPayload = {
  playlist: CollectionSummary;
  mode: 'settings' | 'detail';
  tracks?: Track[];
  onAddTracks?: () => void;
  onEditTracks?: () => void;
  onDeleted?: () => void;
};

type PlaylistActionsState = {
  active: PlaylistSheetPayload | null;
  openSettings: (playlist: CollectionSummary) => void;
  openDetailMenu: (payload: Omit<PlaylistSheetPayload, 'mode'>) => void;
  close: () => void;
};

export const usePlaylistActionsStore = create<PlaylistActionsState>((set) => ({
  active: null,
  openSettings: (playlist) => set({ active: { playlist, mode: 'settings' } }),
  openDetailMenu: (payload) => set({ active: { ...payload, mode: 'detail' } }),
  close: () => set({ active: null }),
}));
