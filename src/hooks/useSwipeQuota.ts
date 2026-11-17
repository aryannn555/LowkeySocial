import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../stores/authStore';

export interface SwipeQuotaState {
  canSwipe: boolean;
  freeLeft: number;
  bonusLeft: number;
  totalLeft: number;
  resetsAt: string;
  isLoading: boolean;
  error: string | null;
}

export function useSwipeQuota() {
  const { user } = useAuthStore();
  const [quota, setQuota] = useState<SwipeQuotaState>({
    canSwipe: true,
    freeLeft: 8,
    bonusLeft: 0,
    totalLeft: 8,
    resetsAt: '',
    isLoading: true,
    error: null,
  });

  const fetchQuota = useCallback(async () => {
    if (!user) {
      setQuota((prev) => ({ ...prev, isLoading: false }));
      return;
    }

    setQuota((prev) => ({ ...prev, isLoading: true, error: null }));

    try {
      const { data, error } = await supabase.functions.invoke('check-swipe-quota');

      if (error) {
        console.error('Error fetching quota Edge Function:', error);
        setQuota((prev) => ({
          ...prev,
          isLoading: false,
          error: error.message || 'Failed to fetch swipe quota.',
        }));
        return;
      }

      if (data) {
        setQuota({
          canSwipe: data.can_swipe,
          freeLeft: data.free_left,
          bonusLeft: data.bonus_left,
          totalLeft: data.total_left,
          resetsAt: data.resets_at,
          isLoading: false,
          error: null,
        });
      } else {
        setQuota((prev) => ({
          ...prev,
          isLoading: false,
          error: 'No quota data returned.',
        }));
      }
    } catch (err) {
      console.error('Exception fetching swipe quota:', err);
      setQuota((prev) => ({
        ...prev,
        isLoading: false,
        error: 'Network failure fetching swipe quota.',
      }));
    }
  }, [user]);

  // Fetch quota on mount
  useEffect(() => {
    fetchQuota();
  }, [fetchQuota]);

  return {
    ...quota,
    refetch: fetchQuota,
  };
}
