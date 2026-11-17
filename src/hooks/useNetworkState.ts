import { useState, useEffect, useCallback, useRef } from 'react';
import NetInfo from '@react-native-community/netinfo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';

const OFFLINE_SWIPE_QUEUE_KEY = '@off_campus_offline_swipes';

export interface QueuedSwipe {
  id: string;
  swiper_id: string;
  swiped_id: string;
  direction: 'left' | 'right';
  college_id: string;
  timestamp: number;
}

export function useNetworkState() {
  const [isConnected, setIsConnected] = useState<boolean | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [queueCount, setQueueCount] = useState(0);

  // Load current queue size
  const updateQueueCount = useCallback(async () => {
    try {
      const stored = await AsyncStorage.getItem(OFFLINE_SWIPE_QUEUE_KEY);
      if (stored) {
        const queue: QueuedSwipe[] = JSON.parse(stored);
        setQueueCount(queue.length);
      } else {
        setQueueCount(0);
      }
    } catch (err) {
      console.error('Failed to read offline swipe queue size:', err);
    }
  }, []);

  // Monitor NetInfo state
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const connected = !!(state.isConnected && state.isInternetReachable !== false);
      setIsConnected(connected);
    });

    // Initial load of queue count
    updateQueueCount();

    return () => unsubscribe();
  }, [updateQueueCount]);

  // Synchronize offline swipes with Supabase
  // Use a ref instead of state for isSyncing to prevent syncOfflineSwipes from being
  // recreated as a new function reference on every sync toggle, which would re-trigger
  // the network useEffect and cause repeated sync attempts.
  const isSyncingRef = useRef(false);

  const syncOfflineSwipes = useCallback(async () => {
    if (isSyncingRef.current) return;
    try {
      const stored = await AsyncStorage.getItem(OFFLINE_SWIPE_QUEUE_KEY);
      if (!stored) return;

      const queue: QueuedSwipe[] = JSON.parse(stored);
      if (queue.length === 0) return;

      isSyncingRef.current = true;
      setIsSyncing(true);
      console.log(`Syncing ${queue.length} offline swipes...`);

      // Sync sequentially or batch
      for (const swipe of queue) {
        try {
          // 1. Invoke Record Swipe Edge Function which deducts quota and inserts swipe securely on the server
          const { data, error: recordError } = await supabase.functions.invoke('record-swipe', {
            body: {
              swiped_id: swipe.swiped_id,
              direction: swipe.direction,
              college_id: swipe.college_id,
            },
          });

          if (recordError) {
            // If it is a network failure, throw to abort sync loop and retry later.
            // For other client errors (like limit exceeded), log and discard to avoid infinite retry loops.
            if (recordError.message?.includes('Network') || recordError.status === 500) {
              throw recordError;
            }
            console.warn(`Quota sync warning for offline swipe:`, recordError);
          }

          // 3. Check mutual match on right swipe
          if (swipe.direction === 'right') {
            const { data: reciprocalSwipe } = await supabase
              .from('swipes')
              .select('id')
              .eq('swiper_id', swipe.swiped_id)
              .eq('swiped_id', swipe.swiper_id)
              .eq('direction', 'right')
              .maybeSingle();

            if (reciprocalSwipe) {
              // Create mutual match row in db if it doesn't exist
              const { error: matchError } = await supabase.from('matches').insert({
                user1_id: swipe.swiper_id < swipe.swiped_id ? swipe.swiper_id : swipe.swiped_id,
                user2_id: swipe.swiper_id < swipe.swiped_id ? swipe.swiped_id : swipe.swiper_id,
              });
              if (matchError && matchError.code !== '23505') {
                console.error('Failed to create offline mutual match:', matchError);
              }
            }
          }
        } catch (err) {
          console.error(`Failed to sync swipe for ${swipe.swiped_id}:`, err);
          // Stop sync loop if there's a real connection drop or network error
          isSyncingRef.current = false;
          setIsSyncing(false);
          return;
        }
      }

      // Clear the successfully sync'd queue
      await AsyncStorage.removeItem(OFFLINE_SWIPE_QUEUE_KEY);
      await updateQueueCount();
      console.log('Offline swipes synced successfully!');
    } catch (err) {
      console.error('Error in syncOfflineSwipes:', err);
    } finally {
      isSyncingRef.current = false;
      setIsSyncing(false);
    }
  }, [updateQueueCount]);

  // Sync automatically when network status changes to online
  useEffect(() => {
    if (isConnected === true) {
      syncOfflineSwipes();
    }
  }, [isConnected, syncOfflineSwipes]);

  // Queue a swipe locally
  const queueSwipe = useCallback(async (swipe: Omit<QueuedSwipe, 'id' | 'timestamp'>) => {
    try {
      const stored = await AsyncStorage.getItem(OFFLINE_SWIPE_QUEUE_KEY);
      const queue: QueuedSwipe[] = stored ? JSON.parse(stored) : [];

      // Check if already queued
      if (queue.some((s) => s.swiped_id === swipe.swiped_id)) {
        return;
      }

      const newSwipe: QueuedSwipe = {
        ...swipe,
        id: Math.random().toString(36).substring(7),
        timestamp: Date.now(),
      };

      queue.push(newSwipe);
      await AsyncStorage.setItem(OFFLINE_SWIPE_QUEUE_KEY, JSON.stringify(queue));
      await updateQueueCount();
      console.log(`Queued swipe locally for swiped_id: ${swipe.swiped_id}`);
    } catch (err) {
      console.error('Failed to queue offline swipe:', err);
    }
  }, [updateQueueCount]);

  return {
    isConnected,
    isSyncing,
    queueCount,
    queueSwipe,
    syncOfflineSwipes,
  };
}
