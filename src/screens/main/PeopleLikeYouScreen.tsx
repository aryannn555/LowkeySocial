import React, { useRef, useState, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet,  FlatList, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import BottomSheet from '@gorhom/bottom-sheet';
import { useInterestMatches } from '../../hooks/useInterestMatches';
import { useAuthStore } from '../../stores/authStore';
import { useSwipeQuota } from '../../hooks/useSwipeQuota';
import { useNetworkState } from '../../hooks/useNetworkState';
import { supabase } from '../../lib/supabase';
import { Profile } from '../../types';
import { SafeImage, ProfilePreviewBottomSheet } from '../../components';

export default function PeopleLikeYouScreen({ navigation }: { navigation: any }) {
  const { profile: userProfile, user } = useAuthStore();
  const { picks, isLoading, exhausted, removePick } = useInterestMatches();
  const { totalLeft, refetch: refetchQuota } = useSwipeQuota();
  const { isConnected, queueSwipe } = useNetworkState();

  const [selectedProfile, setSelectedProfile] = useState<Profile | null>(null);
  const bottomSheetRef = useRef<BottomSheet>(null);
  
  const sharedInterests = useMemo(() => {
    if (!selectedProfile || !userProfile?.interests) return [];
    return selectedProfile.interests.filter((i) => userProfile.interests.includes(i));
  }, [selectedProfile, userProfile?.interests]);

  const openProfile = useCallback((profile: Profile) => {
    setSelectedProfile(profile);
    bottomSheetRef.current?.expand();
  }, []);

  const handleHeartPress = useCallback(async (profile: Profile) => {
    if (!user || !userProfile) return;

    if (totalLeft <= 0) {
      alert('Out of swipes! Wait for reset or upgrade.');
      return;
    }

    // Instantly remove pick globally from Zustand and close bottom sheet
    removePick(profile.id);
    bottomSheetRef.current?.close();

    if (!isConnected) {
      queueSwipe({
        swiper_id: user.id,
        swiped_id: profile.id,
        direction: 'right',
        college_id: userProfile.college_id,
      });
      return;
    }

    const { data } = await supabase.functions.invoke('record-swipe', {
      body: {
        swiped_id: profile.id,
        direction: 'right',
        college_id: userProfile.college_id,
      },
    });

    if (data?.success) {
      refetchQuota();
    }
  }, [user, userProfile, totalLeft, removePick, isConnected, queueSwipe, refetchQuota]);

  const handleCrushPress = useCallback(async (profile: Profile) => {
    if (!user || !userProfile) return;

    // Instantly remove pick globally from Zustand and close bottom sheet
    removePick(profile.id);
    bottomSheetRef.current?.close();

    try {
      const { data: insertData, error: insertError } = await supabase
        .from('crushes')
        .insert({
          crusher_id: user.id,
          crushee_id: profile.id,
          college_id: userProfile.college_id,
          revealed: false, // The BEFORE INSERT trigger flips this automatically if mutual
        })
        .select('id, revealed')
        .single();

      if (insertError) {
        console.error('Error inserting crush record:', insertError.message);
        Alert.alert('Unable to crush', 'There was a database error or you have already crushed this user. Please try again.');
        return;
      }

      // Check if this became mutual immediately
      if (insertData && insertData.revealed === true) {
        Alert.alert(
          'Mutual Crush! 💘',
          `It's mutual! You and ${profile.name} have crushed each other. You can now chat!`,
          [{ text: 'Yay!' }]
        );
      } else {
        Alert.alert(
          'Crush Secretly Added! 🤫',
          `We've added ${profile.name} as your secret crush. If they add you too, you'll both be instantly revealed!`,
          [{ text: 'Perfect' }]
        );
      }
    } catch (err: any) {
      console.error('Confirm crush exception:', err);
      Alert.alert('Exception error', 'Failed to add secret crush.');
    }
  }, [user, userProfile, removePick]);

  const renderItem = useCallback(({ item }: { item: Profile }) => {
    const overlap = item.interests.filter(i => userProfile?.interests?.includes(i));

    return (
      <TouchableOpacity 
        style={styles.card} 
        onPress={() => openProfile(item)}
        activeOpacity={0.8}
      >
        <SafeImage uri={item.photo_url} style={styles.photo} />
        <View style={styles.cardInfo}>
          <Text style={styles.name}>{item.name}, {item.year}</Text>
          <Text style={styles.branch}>{item.branch}</Text>
          
          <View style={styles.overlapBadge}>
            <Ionicons name="sparkles" size={12} color="#E8589A" />
            <Text style={styles.overlapText}>{overlap.length} shared interests</Text>
          </View>
        </View>
        
        <TouchableOpacity 
          style={styles.miniHeartButton}
          onPress={() => handleHeartPress(item)}
        >
          <Ionicons name="heart" size={20} color="#FFF" />
        </TouchableOpacity>
      </TouchableOpacity>
    );
  }, [userProfile, openProfile, handleHeartPress]);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        {navigation?.canGoBack() ? (
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
            <Ionicons name="chevron-back" size={28} color="#FFF" />
          </TouchableOpacity>
        ) : (
          <View style={{ width: 28 }} />
        )}
        <Text style={styles.headerTitle}>People Like You</Text>
        <View style={{ width: 28 }} />
      </View>

      {isLoading ? (
        <ActivityIndicator style={styles.loader} size="large" color="#E8589A" />
      ) : picks.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyText}>No matches found today.</Text>
          <Text style={styles.emptySubtext}>Check back tomorrow!</Text>
        </View>
      ) : (
        <FlatList
          data={picks}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          initialNumToRender={10}
          windowSize={5}
          maxToRenderPerBatch={5}
          removeClippedSubviews={true}
          ListFooterComponent={
            exhausted ? (
              <Text style={styles.exhaustedText}>That's everyone for now!</Text>
            ) : null
          }
        />
      )}

      <ProfilePreviewBottomSheet
        bottomSheetRef={bottomSheetRef}
        profile={selectedProfile}
        hasSwiped={false}
        onClose={() => setSelectedProfile(null)}
        onHeartPress={handleHeartPress}
        onCrushPress={handleCrushPress}
        sharedInterests={sharedInterests}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0D0D0D',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FFF',
  },
  loader: {
    flex: 1,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FFF',
  },
  emptySubtext: {
    fontSize: 16,
    color: '#8A8A8F',
    marginTop: 8,
  },
  listContent: {
    padding: 16,
    gap: 16,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1C1C1E',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  photo: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  cardInfo: {
    flex: 1,
    marginLeft: 16,
  },
  name: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#FFF',
    marginBottom: 4,
  },
  branch: {
    fontSize: 14,
    color: '#8A8A8F',
    marginBottom: 8,
  },
  overlapBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(232, 88, 154, 0.1)',
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
  },
  overlapText: {
    fontSize: 12,
    color: '#E8589A',
    fontWeight: '600',
  },
  miniHeartButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#E8589A',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  disabledHeart: {
    backgroundColor: '#3A3A3C',
  },
  exhaustedText: {
    textAlign: 'center',
    color: '#8A8A8F',
    marginTop: 24,
    marginBottom: 32,
  },
});
