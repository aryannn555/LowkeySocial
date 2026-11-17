import React, { useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Dimensions } from 'react-native';
import BottomSheet, { BottomSheetBackdrop } from '@gorhom/bottom-sheet';
import { Ionicons } from '@expo/vector-icons';
import { Profile } from '../types';
import SafeImage from './SafeImage';

interface ProfilePreviewBottomSheetProps {
  bottomSheetRef: React.RefObject<BottomSheet>;
  profile: Profile | null;
  hasSwiped?: boolean;
  onClose: () => void;
  onHeartPress: (profile: Profile) => void;
  onCrushPress: (profile: Profile) => void;
  sharedInterests?: string[];
}

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

export default function ProfilePreviewBottomSheet({
  bottomSheetRef,
  profile,
  hasSwiped = false,
  onClose,
  onHeartPress,
  onCrushPress,
  sharedInterests = [],
}: ProfilePreviewBottomSheetProps) {
  const snapPoints = useMemo(() => ['85%'], []);

  const renderBackdrop = useCallback(
    (props: any) => (
      <BottomSheetBackdrop
        {...props}
        disappearsOnIndex={-1}
        appearsOnIndex={0}
        opacity={0.7}
      />
    ),
    []
  );

  if (!profile) return null;

  return (
    <BottomSheet
      ref={bottomSheetRef}
      index={-1}
      snapPoints={snapPoints}
      enablePanDownToClose
      backdropComponent={renderBackdrop}
      backgroundStyle={styles.bottomSheetBackground}
      handleIndicatorStyle={styles.handleIndicator}
      onClose={onClose}
    >
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <SafeImage
            uri={profile.photo_url}
            style={styles.photo}
            contentFit="cover"
          />
          <View style={styles.infoContainer}>
            <Text style={styles.nameText}>{profile.name}</Text>
            <Text style={styles.subText}>{profile.branch} • Year {profile.year}</Text>
            
            {profile.bio ? (
              <View style={styles.bioSection}>
                <Text style={styles.bioText}>{profile.bio}</Text>
              </View>
            ) : null}

            {profile.interests && profile.interests.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Interests</Text>
                <View style={styles.interestsContainer}>
                  {profile.interests.map((interest, index) => {
                    const isShared = sharedInterests.includes(interest);
                    return (
                      <View 
                        key={index} 
                        style={[styles.interestPill, isShared && styles.sharedInterestPill]}
                      >
                        <Text style={[styles.interestText, isShared && styles.sharedInterestText]}>
                          {interest}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            )}
          </View>
        </ScrollView>

        {/* Fixed Action Buttons */}
        <View style={styles.actionsContainer}>
          <TouchableOpacity
            style={[styles.actionButton, styles.crushButton]}
            onPress={() => onCrushPress(profile)}
          >
            <Ionicons name="sparkles" size={24} color="#FFF" />
            <Text style={styles.actionText}>Crush</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.actionButton,
              styles.heartButton,
              hasSwiped && styles.disabledButton,
            ]}
            onPress={() => !hasSwiped && onHeartPress(profile)}
            activeOpacity={hasSwiped ? 1 : 0.7}
          >
            <Ionicons name={hasSwiped ? "checkmark-circle" : "heart"} size={24} color="#FFF" />
            <Text style={styles.actionText}>{hasSwiped ? 'Liked' : 'Like'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  bottomSheetBackground: {
    backgroundColor: '#1C1C1E',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  handleIndicator: {
    backgroundColor: '#3A3A3C',
    width: 40,
  },
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 100, // Space for fixed actions
  },
  photo: {
    width: '100%',
    height: SCREEN_HEIGHT * 0.45,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  infoContainer: {
    padding: 24,
  },
  nameText: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#FFF',
    marginBottom: 4,
  },
  subText: {
    fontSize: 16,
    color: '#8A8A8F',
    marginBottom: 16,
  },
  bioSection: {
    marginBottom: 24,
  },
  bioText: {
    fontSize: 16,
    color: '#EBEBF5',
    lineHeight: 24,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#FFF',
    marginBottom: 12,
  },
  interestsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  interestPill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: '#2C2C2E',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#3A3A3C',
  },
  sharedInterestPill: {
    backgroundColor: 'rgba(232, 88, 154, 0.15)',
    borderColor: '#E8589A',
  },
  interestText: {
    color: '#EBEBF5',
    fontSize: 14,
    fontWeight: '500',
  },
  sharedInterestText: {
    color: '#E8589A',
    fontWeight: '600',
  },
  actionsContainer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    padding: 24,
    paddingBottom: 34,
    backgroundColor: 'rgba(28, 28, 30, 0.95)',
    borderTopWidth: 1,
    borderTopColor: '#2C2C2E',
    gap: 16,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: 16,
    gap: 8,
  },
  crushButton: {
    backgroundColor: '#5E5CE6',
  },
  heartButton: {
    backgroundColor: '#E8589A',
  },
  disabledButton: {
    backgroundColor: '#3A3A3C',
  },
  actionText: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: 'bold',
  },
});
