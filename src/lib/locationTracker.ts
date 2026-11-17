import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';
import { useAuthStore } from '../stores/authStore';

const BACKGROUND_LOCATION_TASK = 'BACKGROUND_LOCATION_TASK';

// Minimum time between same-level notifications for the same crush (e.g., 2 hours)
const NOTIFICATION_COOLDOWN_MS = 2 * 60 * 60 * 1000;

interface ProximityResult {
  crush_id: string;
  target_id: string;
  reveal_mode_active: boolean;
  distance: number;
}

// Map to store last notification times
// Key format: `${crush_id}_${level}` where level is '30m' or '5m'
const getLastNotificationKey = (crushId: string, level: string) => `crush_notif_${crushId}_${level}`;

async function handleProximityResults(results: ProximityResult[]) {
  if (!results || results.length === 0) return;

  for (const result of results) {
    // 1. Check < 1m cinematic reveal (if reveal mode active)
    if (result.reveal_mode_active && result.distance <= 1.0) {
      // Cinematic reveal is triggered via Supabase Realtime when db is updated,
      // but we can also trigger a high-priority local notification if they are backgrounded.
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Look Around! 👀',
          body: 'Your crush is right here. The reveal is happening now!',
          data: { type: 'cinematic_reveal', crushId: result.crush_id },
        },
        trigger: null, // deliver immediately
      });
      continue;
    }

    // 2. Check < 5m
    if (result.distance <= 5.0) {
      const level = '5m';
      const key = getLastNotificationKey(result.crush_id, level);
      const lastSentStr = await AsyncStorage.getItem(key);
      const lastSent = lastSentStr ? parseInt(lastSentStr, 10) : 0;

      if (Date.now() - lastSent > NOTIFICATION_COOLDOWN_MS) {
        const title = result.reveal_mode_active ? 'Walk towards the feeling 🎯' : "They're very close 🔥";
        const body = result.reveal_mode_active ? 'Your crush is less than 5 meters away.' : 'Someone nearby is thinking about you.';
        
        await Notifications.scheduleNotificationAsync({
          content: {
            title,
            body,
            data: { type: 'proximity_alert', crushId: result.crush_id },
          },
          trigger: null,
        });
        await AsyncStorage.setItem(key, Date.now().toString());
      }
      continue;
    }

    // 3. Check < 30m (only if reveal mode is NOT active, or if it is, maybe we still send it? The prompt said "For 10-14 days... 30m...")
    if (result.distance <= 30.0 && !result.reveal_mode_active) {
      const level = '30m';
      const key = getLastNotificationKey(result.crush_id, level);
      const lastSentStr = await AsyncStorage.getItem(key);
      const lastSent = lastSentStr ? parseInt(lastSentStr, 10) : 0;

      if (Date.now() - lastSent > NOTIFICATION_COOLDOWN_MS) {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: 'Someone nearby is thinking about you 💭',
            body: 'Keep your eyes open.',
            data: { type: 'proximity_alert', crushId: result.crush_id },
          },
          trigger: null,
        });
        await AsyncStorage.setItem(key, Date.now().toString());
      }
    }
  }
}

TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.error('Background location task error:', error);
    return;
  }
  
  if (data) {
    const { locations } = data as { locations: Location.LocationObject[] };
    if (locations && locations.length > 0) {
      const latestLocation = locations[locations.length - 1];
      
      // Ensure user is still logged in
      const session = useAuthStore.getState().session;
      if (!session) return;

      try {
        const { data: proximityResults, error: rpcError } = await supabase.rpc('check_crush_proximity', {
          lat: latestLocation.coords.latitude,
          lng: latestLocation.coords.longitude,
        });

        if (rpcError) {
          console.error('Error calling check_crush_proximity:', rpcError);
          return;
        }

        if (proximityResults) {
          await handleProximityResults(proximityResults as ProximityResult[]);
        }
      } catch (err) {
        console.error('Exception in background location task:', err);
      }
    }
  }
});

export const startLocationTracking = async () => {
  try {
    const { status: fgStatus } = await Location.requestForegroundPermissionsAsync();
    if (fgStatus !== 'granted') {
      console.log('Foreground location permission denied');
      return;
    }

    const { status: bgStatus } = await Location.requestBackgroundPermissionsAsync();
    if (bgStatus !== 'granted') {
      console.log('Background location permission denied');
      return;
    }

    await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
      accuracy: Location.Accuracy.High,
      timeInterval: 60000, // Update every minute
      distanceInterval: 10, // Update every 10 meters
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'Lowkey Social',
        notificationBody: 'Proximity crush features are active',
        notificationColor: '#E8589A',
      },
    });
  } catch (err) {
    console.warn('[LocationTracker] Background location not supported in this client:', err);
  }
};

export const stopLocationTracking = async () => {
  try {
    const hasStarted = await Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    if (hasStarted) {
      await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
    }
  } catch (err) {
    console.warn('[LocationTracker] Stop location tracking ignored:', err);
  }
};
