import { create } from 'zustand';
import { supabase } from '../lib/supabase';
import { User, Session } from '@supabase/supabase-js';
import { Profile } from '../types';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface AuthState {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  setUser: (user: User | null) => void;
  setProfile: (profile: Profile | null) => void;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  initialize: () => () => void; // Returns unsubscribe function
}

let isExplicitSignOut = false;

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  session: null,
  profile: null,
  isLoading: true,
  isAuthenticated: false,

  setUser: (user) => set({ user, isAuthenticated: !!user }),
  setProfile: (profile) => set({ profile }),

  refreshProfile: async () => {
    const user = get().user;
    if (!user) {
      set({ profile: null });
      return;
    }

    try {
      const accessToken = get().session?.access_token || (await supabase.auth.getSession()).data.session?.access_token;
      const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
      const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

      if (!accessToken || !supabaseUrl || !supabaseAnonKey) {
        console.warn('[AuthStore] Missing session credentials for direct profile refresh. Falling back to client...');
        const { data, error } = await supabase
          .from('profiles')
          .select('id, name, email, college_id, branch, year, bio, photo_url, gender, looking_for, interests, is_profile_complete, is_active, is_verified, colleges:colleges(name)')
          .eq('id', user.id)
          .maybeSingle();

        if (error) {
          console.error('Error fetching user profile (fallback):', error.message);
        } else {
          const profileWithCollege = data ? {
            ...data,
            college_name: (data as any).colleges?.name || 'My Campus'
          } : null;
          
          set({ profile: profileWithCollege as any });
          if (profileWithCollege) {
            await AsyncStorage.setItem('@off_campus_cached_profile', JSON.stringify(profileWithCollege));
          } else {
            await AsyncStorage.removeItem('@off_campus_cached_profile');
          }
        }
        return;
      }

      console.log('[AuthStore] Fetching profile directly via REST API for user:', user.id);
      const response = await fetch(`${supabaseUrl}/rest/v1/profiles?id=eq.${user.id}&select=id,name,email,college_id,branch,year,bio,photo_url,gender,looking_for,interests,is_profile_complete,is_active,is_verified,colleges:colleges(name)`, {
        method: 'GET',
        headers: {
          'apikey': supabaseAnonKey,
          'Authorization': `Bearer ${accessToken}`,
          'Accept': 'application/json',
          'Content-Type': 'application/json',
        },
      });

      if (!response.ok) {
        throw new Error(`Profile REST query failed with status ${response.status}`);
      }

      const data = await response.json();
      console.log('[AuthStore] Profile REST response:', data);
      const rawProfile = data && data.length > 0 ? data[0] : null;
      const profileData = rawProfile ? {
        ...rawProfile,
        college_name: rawProfile.colleges?.name || 'My Campus'
      } : null;

      set({ profile: profileData as any });
      if (profileData) {
        await AsyncStorage.setItem('@off_campus_cached_profile', JSON.stringify(profileData));
      } else {
        await AsyncStorage.removeItem('@off_campus_cached_profile');
      }
    } catch (err: any) {
      console.error('Unexpected error fetching user profile via REST:', err?.message || err);
    }
  },

  signOut: async () => {
    set({ isLoading: true });
    isExplicitSignOut = true;
    try {
      await supabase.auth.signOut();
      await AsyncStorage.removeItem('@off_campus_cached_profile');
      set({ user: null, session: null, profile: null, isAuthenticated: false });
    } catch (err) {
      console.error('Error during sign out:', err);
    } finally {
      isExplicitSignOut = false;
      set({ isLoading: false });
    }
  },

  initialize: () => {
    set({ isLoading: true });

    let isCacheLoaded = false;
    let isLiveCheckFinished = false;

    // ─── Hard Top-Level Safety Timeout ───────────────────────────────────────
    // Guarantees the global loading screen always unblocks within 2 seconds
    // so cold start is snappy and never hangs on physical devices.
    const hardTimeoutId = setTimeout(() => {
      if (!isCacheLoaded && !isLiveCheckFinished) {
        console.log('[AuthStore] Fast unblock after 2s. Forcing isLoading: false.');
        set({ isLoading: false });
      }
    }, 2000);

    const finishLoading = () => {
      clearTimeout(hardTimeoutId);
      isLiveCheckFinished = true;
      if (!isCacheLoaded) {
        set({ isLoading: false });
      }
    };

    // Load cached session & profile instantly from AsyncStorage
    AsyncStorage.multiGet(['sb-riwnyhacipwuqklsqwzs-auth-token', '@off_campus_cached_profile'])
      .then(([sessionResult, profileResult]) => {
        const sessionStr = sessionResult[1];
        const profileStr = profileResult[1];

        if (sessionStr) {
          try {
            const parsedSession = JSON.parse(sessionStr);
            const currentSession = parsedSession?.currentSession;
            if (currentSession?.user && currentSession?.expires_at > Date.now() / 1000) {
              const cachedProfile = profileStr ? JSON.parse(profileStr) : null;
              console.log('[AuthStore] Instaboot: Using cached session for', currentSession.user.email);
              set({
                user: currentSession.user,
                session: currentSession,
                profile: cachedProfile,
                isAuthenticated: true,
                isLoading: false, // Unlock UI instantly
              });
              isCacheLoaded = true;
            }
          } catch (e) {
            console.error('[AuthStore] Error parsing cached session:', e);
          }
        }
      })
      .catch((err) => {
        console.error('[AuthStore] Error reading AsyncStorage cache on startup:', err);
      })
      .finally(() => {
        // Run live check in background
        const sessionPromise = supabase.auth.getSession();
        const timeoutPromise = new Promise<{ data: { session: null }; isTimeout: boolean }>((resolve) =>
          setTimeout(() => resolve({ data: { session: null }, isTimeout: true }), 4000)
        );

        Promise.race([
          sessionPromise.then((res) => ({ ...res, isTimeout: false })),
          timeoutPromise,
        ])
          .then(async (result) => {
            const { data: { session }, isTimeout } = result;
            if (session) {
              set({ user: session.user, session: session, isAuthenticated: true });
              try {
                await get().refreshProfile();
              } catch (profileEx) {
                console.error('[AuthStore] Background profile refresh error:', profileEx);
              }
            } else if (!isTimeout) {
              // Explicit null session from server (e.g. logged out or deleted)
              console.log('[AuthStore] Live check confirmed session is invalid. Logging out.');
              set({ user: null, session: null, profile: null, isAuthenticated: false });
              await AsyncStorage.removeItem('@off_campus_cached_profile');
            } else {
              console.log('[AuthStore] Live check timed out. Keeping cached offline session.');
            }
          })
          .catch((err) => {
            console.error('[AuthStore] Live session check failed:', err);
          })
          .finally(() => {
            finishLoading();
          });
      });

    // Listen for auth state changes (SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED, etc.)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        // Do NOT set isLoading: true globally during routine auth state changes.
        // This prevents full-screen loading unmount flashes and isolates the
        // app-wide loader from database/network query latency.

        if (event === 'SIGNED_OUT') {
          if (!isExplicitSignOut && get().isAuthenticated) {
            Alert.alert(
              'Session Expired',
              'Your session has expired. Please log in again.',
              [{ text: 'OK' }]
            );
          }
          set({ user: null, session: null, profile: null, isAuthenticated: false });
          await AsyncStorage.removeItem('@off_campus_cached_profile');
        } else if (event === 'INITIAL_SESSION') {
          // Deliberately skip — the initialize process handles this
        } else if (event === 'TOKEN_REFRESHED') {
          // Only update the session token — do NOT call refreshProfile() here.
          // Calling refreshProfile() creates a new profile object reference which
          // causes useSwipeDeck and other hooks to reload unnecessarily every ~1hr.
          if (session) {
            set({ user: session.user, session: session, isAuthenticated: true });
          }
        } else if (session) {
          // SIGNED_IN or USER_UPDATED — update state and sync the profile
          set({ user: session.user, session: session, isAuthenticated: true });
          await get().refreshProfile();
        } else {
          set({ user: null, session: null, profile: null, isAuthenticated: false });
          await AsyncStorage.removeItem('@off_campus_cached_profile');
        }
      }
    );

    return () => {
      clearTimeout(hardTimeoutId);
      subscription.unsubscribe();
    };
  },
}));

