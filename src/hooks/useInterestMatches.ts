import { useEffect, useCallback } from 'react';
import { usePicksStore } from '../stores/picksStore';

export function useInterestMatches() {
  const { picks, isLoading, error, exhausted, nextRefreshAt, fetchPicks, removePick } = usePicksStore();

  useEffect(() => {
    fetchPicks();
  }, [fetchPicks]);

  const refetch = useCallback(async () => {
    await fetchPicks(true);
  }, [fetchPicks]);

  return {
    picks,
    isLoading,
    error,
    exhausted,
    nextRefreshAt,
    refetch,
    removePick,
  };
}

