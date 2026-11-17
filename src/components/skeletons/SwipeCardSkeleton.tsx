import React, { useEffect } from 'react';
import { View, StyleSheet, Dimensions } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';

const { height } = Dimensions.get('window');
const CARD_HEIGHT = height * 0.7;

export default function SwipeCardSkeleton() {
  const opacity = useSharedValue(0.3);

  useEffect(() => {
    opacity.value = withRepeat(
      withTiming(0.7, { duration: 1000 }),
      -1,
      true
    );
  }, [opacity]);

  const animatedStyle = useAnimatedStyle(() => {
    return {
      opacity: opacity.value,
    };
  });

  return (
    <View style={styles.card}>
      {/* Background Simulating Card Photo */}
      <Animated.View style={[styles.shimmerBg, animatedStyle]}>
        <LinearGradient
          colors={['#161618', '#1C1C1E', '#161618']}
          style={StyleSheet.absoluteFillObject}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
        />
      </Animated.View>

      {/* Content Overlay */}
      <View style={styles.contentOverlay}>
        {/* Quota Pill skeleton (if displayed on top) */}
        <Animated.View style={[styles.pillShimmer, animatedStyle]} />

        <View style={styles.bottomSection}>
          {/* Name & Age Skeleton */}
          <Animated.View style={[styles.titleShimmer, animatedStyle]} />

          {/* Branch & Year Skeleton */}
          <Animated.View style={[styles.subtitleShimmer, animatedStyle]} />

          {/* Interest Tags Pills Skeleton */}
          <View style={styles.tagsContainer}>
            <Animated.View style={[styles.tagShimmer, animatedStyle, { width: 60 }]} />
            <Animated.View style={[styles.tagShimmer, animatedStyle, { width: 80 }]} />
            <Animated.View style={[styles.tagShimmer, animatedStyle, { width: 50 }]} />
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    height: CARD_HEIGHT,
    borderRadius: 24,
    backgroundColor: '#0D0D0D',
    borderWidth: 1,
    borderColor: '#1C1C1E',
    overflow: 'hidden',
    position: 'relative',
    marginHorizontal: 16,
    marginTop: 20,
  },
  shimmerBg: {
    ...StyleSheet.absoluteFillObject,
  },
  contentOverlay: {
    ...StyleSheet.absoluteFillObject,
    padding: 24,
    justifyContent: 'space-between',
  },
  pillShimmer: {
    alignSelf: 'flex-end',
    width: 100,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#2C2C2E',
  },
  bottomSection: {
    width: '100%',
  },
  titleShimmer: {
    width: '60%',
    height: 28,
    borderRadius: 6,
    backgroundColor: '#2C2C2E',
    marginBottom: 8,
  },
  subtitleShimmer: {
    width: '45%',
    height: 18,
    borderRadius: 4,
    backgroundColor: '#2C2C2E',
    marginBottom: 20,
  },
  tagsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  tagShimmer: {
    height: 24,
    borderRadius: 12,
    backgroundColor: '#2C2C2E',
    marginRight: 8,
  },
});
