import { create } from 'zustand';
import { supabase } from '../lib/supabase';
import { Profile } from '../types';

interface PicksState {
  picks: Profile[];
  isLoading: boolean;
  exhausted: boolean;
  nextRefreshAt: string | null;
  error: string | null;
  fetchPicks: (force?: boolean) => Promise<void>;
  removePick: (profileId: string) => void;
  reset: () => void;
}

export const usePicksStore = create<PicksState>((set, get) => ({
  picks: [],
  isLoading: false,
  exhausted: false,
  nextRefreshAt: null,
  error: null,

  fetchPicks: async (force = false) => {
    if (get().isLoading) return;
    
    // Only skip fetching if we already have picks and force is false
    if (get().picks.length > 0 && !force) return;

    set({ isLoading: true, error: null });
    try {
      const { data, error } = await supabase.functions.invoke('get-daily-picks');
      if (error) throw error;
      if (data) {
        set({
          picks: data.picks || [],
          exhausted: data.exhausted || false,
          nextRefreshAt: data.nextRefreshAt || null,
        });
      }
    } catch (err: any) {
      console.warn('[PicksStore] Daily interest picks unavailable:', err?.message || err);
      set({ picks: [], error: null, exhausted: true });
    } finally {
      set({ isLoading: false });
    }
  },

  removePick: (profileId: string) => {
    set((state) => ({
      picks: state.picks.filter((p) => p.id !== profileId),
    }));
  },

  reset: () => {
    set({
      picks: [],
      isLoading: false,
      exhausted: false,
      nextRefreshAt: null,
      error: null,
    });
  },
}));
