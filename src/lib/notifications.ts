import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import { supabase } from './supabase';
import { navigate } from '../navigation/navigationRef';
import Constants from 'expo-constants';
import { useAuthStore } from '../stores/authStore';

// Configure foreground notifications presentation behavior
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/**
 * Request notification permissions, fetch Expo push token, and sync with profiles table.
 */
export async function registerForPushNotificationsAsync(userId: string) {
  if (!Device.isDevice) {
    console.log('Skipping push notifications registration: Must use physical device.');
    return null;
  }

  try {
    if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
      const { status } = await Notifications.requestPermissionsAsync();
      if (status !== 'granted') {
        console.warn('POST_NOTIFICATIONS permission denied on Android 13+.');
        return null;
      }
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      console.warn('Push notification permissions denied.');
      return null;
    }

    // Resolve projectId dynamically from EAS config to prevent crashes on SDK 49+
    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId;

    if (!projectId) {
      console.warn('[Notifications] No EAS projectId found in app manifest. Skipping token registration.');
      return null;
    }

    // Generate push token safely passing the projectId
    const tokenData = await Notifications.getExpoPushTokenAsync({ projectId });
    const token = tokenData.data;

    if (token && userId) {
      // Sync push token directly with user profile via deadlock-free direct REST PATCH
      const accessToken = useAuthStore.getState().session?.access_token;
      const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
      const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

      if (accessToken && supabaseUrl && supabaseAnonKey) {
        console.log('[Notifications] Syncing push token directly via REST PATCH...');
        const response = await fetch(`${supabaseUrl}/rest/v1/push_tokens`, {
          method: 'POST',
          headers: {
            'apikey': supabaseAnonKey,
            'Authorization': `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'Prefer': 'resolution=merge-duplicates',
          },
          body: JSON.stringify({ user_id: userId, token: token }),
        });

        if (!response.ok) {
          const errorText = await response.text();
          console.error('[Notifications] Direct sync push token failed. Status:', response.status, 'Body:', errorText);
        } else {
          console.log('[Notifications] Push token successfully registered and synced.');
        }
      } else {
        // Fallback to client if credentials aren't resolved yet
        const { error } = await supabase
          .from('push_tokens')
          .upsert({ user_id: userId, token: token });

        if (error) {
          console.error('Error syncing push token (fallback):', error.message);
        } else {
          console.log('Push token successfully registered (fallback).');
        }
      }
    }

    // Android Oreo and above requires specific notification channels
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'default',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#E8589A',
      });
    }

    return token;
  } catch (err) {
    console.error('Unexpected exception during push registration:', err);
    return null;
  }
}

/**
 * Configure listener to process notification click responses and trigger external navigation.
 */
export function setupNotificationListeners() {
  const responseSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = response.notification.request.content.data;
    
    if (!data) return;

    console.log('Push notification response received with data:', data);

    const { type, matchId, partnerName } = data;

    // Navigate to Chat screen on click of match/message notification
    if (type === 'new_match' || type === 'new_message') {
      if (matchId) {
        navigate('Chat', {
          matchId,
          partnerName: partnerName || 'My Match',
        });
      }
    } 
    // Navigate to Crushes list on mutual crush notification
    else if (type === 'mutual_crush') {
      navigate('Crushes');
    }
    // Navigate to Cinematic Reveal screen on proximity reveal
    else if (type === 'cinematic_reveal') {
      navigate('CinematicReveal', { crushId: data.crushId });
    }
  });

  return () => {
    responseSubscription.remove();
  };
}
