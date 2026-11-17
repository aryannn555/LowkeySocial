import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  runOnJS,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNetworkState } from '../hooks/useNetworkState';

export default function NetworkBanner() {
  const { isConnected } = useNetworkState();
  const insets = useSafeAreaInsets();
  const [bannerState, setBannerState] = useState<'none' | 'offline' | 'online'>('none');
  const translateY = useSharedValue(-100);

  useEffect(() => {
    if (isConnected === false) {
      setBannerState('offline');
      // Slide down
      translateY.value = withTiming(0, { duration: 300 });
    } else if (isConnected === true && bannerState === 'offline') {
      setBannerState('online');
      // Hold for a moment then slide up
      translateY.value = withDelay(
        1500,
        withTiming(-100, { duration: 300 }, (finished) => {
          if (finished) {
            runOnJS(setBannerState)('none');
          }
        })
      );
    }
  }, [isConnected, bannerState, translateY]);

  if (bannerState === 'none') return null;

  const isOffline = bannerState === 'offline';
  const backgroundColor = isOffline ? '#FF3B30' : '#34C759'; // Red for offline, Green for restored
  const text = isOffline ? 'No Internet Connection' : 'Back Online';
  const iconName = isOffline ? 'cloud-offline-outline' : 'wifi-outline';

  // Apply padding matching statusbar/safe area inset
  const topPadding = Math.max(insets.top, 12);

  return (
    <Animated.View
      style={[
        styles.banner,
        {
          backgroundColor,
          paddingTop: topPadding,
          transform: [{ translateY }],
        },
      ]}
    >
      <View style={styles.content}>
        <Ionicons name={iconName} size={18} color="#FFFFFF" style={styles.icon} />
        <Text style={styles.text}>{text}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 9999,
    paddingBottom: 10,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 5,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    marginRight: 8,
  },
  text: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
});
