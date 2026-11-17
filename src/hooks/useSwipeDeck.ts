import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../stores/authStore';
import { Profile } from '../types';

export function useSwipeDeck() {
  const { user, profile: userProfile } = useAuthStore();
  // Use stable primitives to avoid infinite re-render loops when the profile object
  // reference changes (e.g., after TOKEN_REFRESHED triggers a profile refetch)
  const userId = user?.id ?? null;
  const collegeId = userProfile?.college_id ?? null;
  const lookingFor = userProfile?.looking_for ?? null;
  const isProfileReady = !!(userId && collegeId);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isFetchingMore, setIsFetchingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Use refs to track swiped IDs to prevent re-fetching profiles we just swiped on
  const swipedIdsRef = useRef<Set<string>>(new Set());
  // Track offset/pagination
  const offsetRef = useRef(0);
  const hasMoreRef = useRef(true);

  const fetchSwipedIds = useCallback(async (): Promise<string[]> => {
    if (!userId) return [];
    try {
      const { data, error } = await supabase
        .from('swipes')
        .select('swiped_id')
        .eq('swiper_id', userId)
        .order('created_at', { ascending: false })
        .limit(2000);

      if (error) {
        console.error('Error fetching swiped IDs:', error.message);
        return [];
      }

      const ids = data?.map((s) => s.swiped_id) || [];
      ids.forEach((id) => swipedIdsRef.current.add(id));
      return ids;
    } catch (err) {
      console.error('Exception fetching swiped IDs:', err);
      return [];
    }
  }, [userId]);

  const loadInitialDeck = useCallback(async () => {
    if (!userId || !collegeId) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    offsetRef.current = 0;
    hasMoreRef.current = true;
    swipedIdsRef.current.clear();

    try {
      // 1. Fetch already swiped users
      const swipedIds = await fetchSwipedIds();

      // 2. Query target college profiles
      let query = supabase
        .from('profiles')
        .select('id, name, branch, year, bio, photo_url, interests, gender, looking_for, is_verified')
        .eq('college_id', collegeId)
        .eq('is_profile_complete', true)
        .eq('is_active', true)
        .neq('id', userId);

      // Exclude swiped profiles
      if (swipedIds.length > 0) {
        query = query.not('id', 'in', `(${swipedIds.map(id => `"${id}"`).join(',')})`);
      }

      // Gender preference filtering
      if (lookingFor && lookingFor !== 'everyone') {
        query = query.eq('gender', lookingFor);
      }

      const { data, error: fetchError } = await query
        .range(0, 19)
        .order('created_at', { ascending: false });

      if (fetchError) {
        console.error('Error loading initial profile deck:', fetchError.message);
        setError('Failed to load college profiles feed.');
        setIsLoading(false);
        return;
      }

      if (data) {
        setProfiles(data as Profile[]);
        offsetRef.current = data.length;
        if (data.length < 20) {
          hasMoreRef.current = false;
        }
      }
    } catch (err) {
      console.error('Exception loading profile deck:', err);
      setError('Network failure loading profile feed.');
    } finally {
      setIsLoading(false);
    }
  }, [userId, collegeId, lookingFor, fetchSwipedIds]);

  const loadMoreProfiles = useCallback(async () => {
    if (!userId || !collegeId || isFetchingMore || !hasMoreRef.current) return;

    setIsFetchingMore(true);

    try {
      const swipedIds = Array.from(swipedIdsRef.current);

      let query = supabase
        .from('profiles')
        .select('id, name, branch, year, bio, photo_url, interests, gender, looking_for, is_verified')
        .eq('college_id', collegeId)
        .eq('is_profile_complete', true)
        .eq('is_active', true)
        .neq('id', userId);

      if (swipedIds.length > 0) {
        query = query.not('id', 'in', `(${swipedIds.map(id => `"${id}"`).join(',')})`);
      }

      if (lookingFor && lookingFor !== 'everyone') {
        query = query.eq('gender', lookingFor);
      }

      const startRange = offsetRef.current;
      const endRange = startRange + 19;

      const { data, error: fetchError } = await query
        .range(startRange, endRange)
        .order('created_at', { ascending: false });

      if (fetchError) {
        console.error('Error fetching more profiles:', fetchError.message);
        setIsFetchingMore(false);
        return;
      }

      if (data && data.length > 0) {
        // Filter out any that might have been swiped concurrently
        const uniqueNewProfiles = (data as Profile[]).filter(
          (p) => !swipedIdsRef.current.has(p.id)
        );

        setProfiles((prev) => [...prev, ...uniqueNewProfiles]);
        offsetRef.current += data.length;
        if (data.length < 20) {
          hasMoreRef.current = false;
        }
      } else {
        hasMoreRef.current = false;
      }
    } catch (err) {
      console.error('Exception loading more profiles:', err);
    } finally {
      setIsFetchingMore(false);
    }
  }, [userId, collegeId, lookingFor, isFetchingMore]);

  // Handle local swipe updates in hook
  const removeCard = useCallback((swipedId: string) => {
    swipedIdsRef.current.add(swipedId);
    setProfiles((prev) => {
      const updated = prev.filter((p) => p.id !== swipedId);
      // Pre-fetch next batch if remaining cards in deck drops below 5
      if (updated.length <= 5 && !isFetchingMore && hasMoreRef.current) {
        loadMoreProfiles();
      }
      return updated;
    });
  }, [isFetchingMore, loadMoreProfiles]);

  // Load deck only when the user identity or college changes — not on every profile object update
  useEffect(() => {
    if (isProfileReady) {
      loadInitialDeck();
    } else {
      setIsLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isProfileReady, userId, collegeId]);

  return {
    profiles,
    isLoading,
    isFetchingMore,
    error,
    removeCard,
    refetchDeck: loadInitialDeck,
  };
}
