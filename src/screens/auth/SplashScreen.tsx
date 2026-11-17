import React, { useEffect, useState } from 'react';
import { View, StyleSheet, Text } from 'react-native';
import Animated, { 
  useSharedValue, 
  useAnimatedStyle, 
  withTiming, 
  Easing
} from 'react-native-reanimated';
import { useAuthStore } from '../../stores/authStore';
import { StackNavigationProp } from '@react-navigation/stack';

type SplashScreenNavigationProp = StackNavigationProp<any, 'Splash'>;

interface Props {
  navigation: SplashScreenNavigationProp;
}

export default function SplashScreen({ navigation }: Props) {
  const { isAuthenticated, isLoading } = useAuthStore();
  const [minTimePassed, setMinTimePassed] = useState(false);

  const opacity = useSharedValue(0);
  const scale = useSharedValue(0.7);

  useEffect(() => {
    // Start beautiful fade + scale entrance animation
    opacity.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.quad) });
    scale.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.back(1.5)) });

    // Minimum display timer of 2 seconds for high-quality branding transition
    const timer = setTimeout(() => {
      setMinTimePassed(true);
    }, 2000);

    return () => clearTimeout(timer);
  }, []);

  // Safe navigation transition once minimum splash timer has finished and auth states are fully resolved
  useEffect(() => {
    // Top-level fallback ensures splash screen never hangs for more than 3.5s
    const fallbackTimer = setTimeout(() => {
      if (!isAuthenticated) {
        navigation.replace('Onboarding');
      }
    }, 3500);

    if (minTimePassed && !isLoading) {
      clearTimeout(fallbackTimer);
      if (!isAuthenticated) {
        navigation.replace('Onboarding');
      }
    }

    return () => clearTimeout(fallbackTimer);
  }, [minTimePassed, isLoading, isAuthenticated, navigation]);

  const animatedStyle = useAnimatedStyle(() => {
    return {
      opacity: opacity.value,
      transform: [{ scale: scale.value }],
    };
  });

  return (
    <View style={styles.container}>
      <Animated.View style={[styles.logoContainer, animatedStyle]}>
        <View style={styles.logoCircle}>
          <Text style={styles.logoText}>LK</Text>
        </View>
        <Text style={styles.appName}>Lowkey Social</Text>
        <Text style={styles.tagline}>Find your people on campus</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0D0D0D',
    justifyContent: 'center',
    alignItems: 'center',
  },
  logoContainer: {
    alignItems: 'center',
  },
  logoCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: '#E8589A',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
    shadowColor: '#E8589A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 8,
  },
  logoText: {
    color: '#0D0D0D',
    fontSize: 44,
    fontWeight: '900',
  },
  appName: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '800',
    marginBottom: 8,
    letterSpacing: -0.5,
  },
  tagline: {
    color: '#E8589A',
    fontSize: 15,
    fontWeight: '500',
    opacity: 0.9,
  },
});
