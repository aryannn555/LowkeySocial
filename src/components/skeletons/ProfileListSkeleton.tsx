import React, { useEffect } from 'react';
import { View, StyleSheet, FlatList, Dimensions } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

interface ProfileListSkeletonProps {
  type?: 'grid' | 'list';
  itemCount?: number;
}

const { width } = Dimensions.get('window');
const COLUMN_WIDTH = (width - 48) / 2;

export default function ProfileListSkeleton({
  type = 'list',
  itemCount = 6,
}: ProfileListSkeletonProps) {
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

  const renderGridItem = () => (
    <View style={styles.gridCard}>
      <Animated.View style={[styles.gridImageShimmer, animatedStyle]} />
      <View style={styles.gridInfo}>
        <Animated.View style={[styles.gridNameShimmer, animatedStyle]} />
        <Animated.View style={[styles.gridDateShimmer, animatedStyle]} />
      </View>
    </View>
  );

  const renderListItem = () => (
    <View style={styles.listRow}>
      <Animated.View style={[styles.avatarShimmer, animatedStyle]} />
      <View style={styles.listInfo}>
        <Animated.View style={[styles.listNameShimmer, animatedStyle]} />
        <Animated.View style={[styles.listSubShimmer, animatedStyle]} />
      </View>
      <Animated.View style={[styles.chevronShimmer, animatedStyle]} />
    </View>
  );

  if (type === 'grid') {
    return (
      <FlatList
        data={Array.from({ length: itemCount })}
        keyExtractor={(_, index) => index.toString()}
        numColumns={2}
        columnWrapperStyle={styles.gridRowWrapper}
        contentContainerStyle={styles.gridContainer}
        renderItem={renderGridItem}
        scrollEnabled={false}
      />
    );
  }

  return (
    <FlatList
      data={Array.from({ length: itemCount })}
      keyExtractor={(_, index) => index.toString()}
      contentContainerStyle={styles.listContainer}
      renderItem={renderListItem}
      scrollEnabled={false}
    />
  );
}

const styles = StyleSheet.create({
  gridContainer: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  gridRowWrapper: {
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  gridCard: {
    width: COLUMN_WIDTH,
    height: COLUMN_WIDTH * 1.3,
    borderRadius: 16,
    backgroundColor: '#161618',
    borderWidth: 1,
    borderColor: '#2C2C2E',
    overflow: 'hidden',
  },
  gridImageShimmer: {
    flex: 1,
    backgroundColor: '#2C2C2E',
  },
  gridInfo: {
    padding: 12,
  },
  gridNameShimmer: {
    width: '70%',
    height: 16,
    borderRadius: 4,
    backgroundColor: '#2C2C2E',
    marginBottom: 6,
  },
  gridDateShimmer: {
    width: '45%',
    height: 12,
    borderRadius: 3,
    backgroundColor: '#2C2C2E',
  },
  listContainer: {
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1C1C1E',
  },
  avatarShimmer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#2C2C2E',
  },
  listInfo: {
    flex: 1,
    marginLeft: 16,
  },
  listNameShimmer: {
    width: '50%',
    height: 16,
    borderRadius: 4,
    backgroundColor: '#2C2C2E',
    marginBottom: 6,
  },
  listSubShimmer: {
    width: '35%',
    height: 12,
    borderRadius: 3,
    backgroundColor: '#2C2C2E',
  },
  chevronShimmer: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#2C2C2E',
  },
});
