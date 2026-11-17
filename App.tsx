import React, { useEffect } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useAuthStore } from './src/stores/authStore';
import { RootNavigator } from './src/navigation';
import ErrorBoundary from './src/components/ErrorBoundary';
import NetworkBanner from './src/components/NetworkBanner';
import { startLocationTracking, stopLocationTracking } from './src/lib/locationTracker';

export default function App() {
  const initializeAuth = useAuthStore((state) => state.initialize);
  const session = useAuthStore((state) => state.session);

  useEffect(() => {
    // Initialize the Supabase session state listener
    const unsubscribe = initializeAuth();
    return () => unsubscribe();
  }, [initializeAuth]);

  useEffect(() => {
    if (session) {
      startLocationTracking();
    } else {
      stopLocationTracking();
    }
  }, [session]);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <ErrorBoundary>
        <RootNavigator />
        <NetworkBanner />
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}
