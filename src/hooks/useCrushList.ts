import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../stores/authStore';
import { Crush } from '../types';

export interface JoinedCrush extends Crush {
  crushee: {
    id: string;
    name: string;
    photo_url: string;
    branch: string;
    year: number;
    is_verified?: boolean;
  } | null;
}

export function useCrushList() {
  const { user } = useAuthStore();
  const [crushes, setCrushes] = useState<JoinedCrush[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const fetchCrushes = useCallback(async () => {
    if (!user) return;
    
    try {
      setIsLoading(true);
      setError(null);

      // Fetch crushes where active user is the crusher
      // Query uses the explicit foreign key relationship "profiles!crushee_id" because profiles table has multiple FKs on crushes (crusher_id and crushee_id)
      const { data, error: fetchError } = await supabase
        .from('crushes')
        .select(`
          id,
          crusher_id,
          crushee_id,
          college_id,
          revealed,
          created_at,
          crushee:profiles!crushee_id (
            id,
            name,
            photo_url,
            branch,
            year,
            is_verified
          )
        `)
        .eq('crusher_id', user.id)
        .order('created_at', { ascending: false });

      if (fetchError) {
        console.error('Error fetching crush list:', fetchError.message);
        setError('Failed to fetch your crush list.');
        return;
      }

      if (data) {
        setCrushes(data as unknown as JoinedCrush[]);
      }
    } catch (err: any) {
      console.error('Exception fetching crushes:', err);
      setError('An unexpected error occurred loading your crushes.');
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;

    // Load initial crush list
    fetchCrushes();

    // Setup realtime subscription to listen to changes on the crushes table
    // Specifically listening to UPDATEs (e.g. when revealed status flips to true) and INSERTs
    const channel = supabase
      .channel(`user_crushes_${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'crushes',
          filter: `crusher_id=eq.${user.id}`,
        },
        () => {
          // Trigger a silent refetch when our crush record updates
          fetchCrushes();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, fetchCrushes]);

  const removeCrush = useCallback(async (crushId: string) => {
    try {
      const { error } = await supabase
        .from('crushes')
        .delete()
        .eq('id', crushId);

      if (error) throw error;

      // Optimistically update state
      setCrushes((prev) => prev.filter((c) => c.id !== crushId));
    } catch (err: any) {
      console.error('Error removing crush:', err.message || err);
      throw err;
    }
  }, []);

  return {
    crushes,
    isLoading,
    error,
    refetch: fetchCrushes,
    removeCrush,
  };
}
