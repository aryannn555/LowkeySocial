import React, { useState, useEffect } from 'react';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import { Image, ImageProps } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

interface SafeImageProps extends Omit<ImageProps, 'source'> {
  uri: string | null | undefined;
  placeholderBlurhash?: string;
  fallbackIcon?: keyof typeof Ionicons.glyphMap;
}

const DEFAULT_BLURHASH = 'L5H2EC=y00%#WDt7aJPA0gRj?NKo';

export default function SafeImage({
  uri,
  placeholderBlurhash = DEFAULT_BLURHASH,
  fallbackIcon = 'person-outline',
  style,
  ...props
}: SafeImageProps) {
  const [loadError, setLoadError] = useState(false);
  const [loading, setLoading] = useState(true);

  // Reset state when URI changes
  useEffect(() => {
    setLoadError(false);
    setLoading(true);
  }, [uri]);

  if (!uri || loadError) {
    return (
      <View style={[styles.fallbackContainer, style]}>
        <LinearGradient
          colors={['#1F1F22', '#0F0F10']}
          style={StyleSheet.absoluteFillObject}
        />
        <Ionicons name={fallbackIcon} size={40} color="#E8589A" />
      </View>
    );
  }

  return (
    <View style={[styles.container, style]}>
      <Image
        source={{ uri }}
        placeholder={{ blurhash: placeholderBlurhash }}
        transition={300}
        onLoadStart={() => setLoading(true)}
        onLoadEnd={() => setLoading(false)}
        onError={() => {
          setLoadError(true);
          setLoading(false);
        }}
        style={StyleSheet.absoluteFillObject}
        {...props}
      />
      {loading && (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="small" color="#E8589A" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    position: 'relative',
  },
  fallbackContainer: {
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    backgroundColor: '#1C1C1E',
  },
  loadingContainer: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.1)',
  },
});
