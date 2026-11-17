import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  
  TouchableOpacity,
  Modal,
  TextInput,
  ActivityIndicator,
  FlatList,
  Dimensions,
  Platform,
  KeyboardAvoidingView,
  Alert,
  ScrollView,
  StatusBar} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SafeImage, ProfileListSkeleton } from '../../components';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import ConfettiCannon from 'react-native-confetti-cannon';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withDelay,
  withSpring,
} from 'react-native-reanimated';
import { useAuthStore } from '../../stores/authStore';
import { useCrushList, JoinedCrush } from '../../hooks/useCrushList';
import { supabase } from '../../lib/supabase';
import { Profile } from '../../types';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

export default function CrushScreen({ navigation }: any) {
  const { user, profile: userProfile } = useAuthStore();
  const { crushes, isLoading: isListLoading, refetch: refetchCrushes, removeCrush } = useCrushList();

  // Search States
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchResults, setSearchResults] = useState<Profile[]>([]);
  const [isSearching, setIsSearching] = useState<boolean>(false);

  // Bottom Sheet Confirmation
  const [selectedProfileForConfirm, setSelectedProfileForConfirm] = useState<Profile | null>(null);
  const [showConfirmSheet, setShowConfirmSheet] = useState<boolean>(false);
  const [isSubmittingCrush, setIsSubmittingCrush] = useState<boolean>(false);

  // Mutual Crush Takeover Modal
  const [showMutualModal, setShowMutualModal] = useState<boolean>(false);
  const [mutualCrushProfile, setMutualCrushProfile] = useState<any>(null);

  // Reanimated values for dramatic Mutual Reveal Takeover
  const blurOpacity = useSharedValue(1);
  const cardScale = useSharedValue(0.7);
  const contentOpacity = useSharedValue(0);

  useEffect(() => {
    if (showMutualModal) {
      // 1. Initial State
      blurOpacity.value = 1;
      cardScale.value = 0.7;
      contentOpacity.value = 0;

      // 2. Animate elements sequentially
      cardScale.value = withSpring(1, { damping: 12 });
      contentOpacity.value = withDelay(500, withTiming(1, { duration: 800 }));
      blurOpacity.value = withDelay(1200, withTiming(0, { duration: 2500 }));
    }
  }, [showMutualModal]);

  // Handler: Name search within user's college
  const handleSearch = async (text: string) => {
    setSearchQuery(text);
    if (!text.trim()) {
      setSearchResults([]);
      return;
    }

    setIsSearching(true);
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, name, photo_url, branch, year, is_verified')
        .eq('college_id', userProfile?.college_id)
        .neq('id', user?.id)
        .ilike('name', `%${text}%`)
        .eq('is_profile_complete', true)
        .eq('is_active', true)
        .limit(20);

      if (error) {
        console.error('Search query DB error:', error.message);
      } else if (data) {
        // Exclude profiles the user has already added as a crush
        const crushedIds = new Set(crushes.map((c) => c.crushee_id));
        const filteredResults = (data as Profile[]).filter(
          (p) => !crushedIds.has(p.id)
        );
        setSearchResults(filteredResults);
      }
    } catch (err) {
      console.error('Exception during search:', err);
    } finally {
      setIsSearching(false);
    }
  };

  // Handler: confirm crush bottom sheet trigger
  const triggerCrushConfirm = (profile: Profile) => {
    setSelectedProfileForConfirm(profile);
    setShowConfirmSheet(true);
  };

  // Handler: Insert crush into DB
  const handleConfirmCrush = async () => {
    if (!user || !userProfile || !selectedProfileForConfirm) return;

    setIsSubmittingCrush(true);
    setShowConfirmSheet(false);

    try {
      // Insert crush row
      const { data: insertData, error: insertError } = await supabase
        .from('crushes')
        .insert({
          crusher_id: user.id,
          crushee_id: selectedProfileForConfirm.id,
          college_id: userProfile.college_id,
          revealed: false, // The BEFORE INSERT trigger flips this automatically if mutual
        })
        .select()
        .single();

      if (insertError) {
        console.error('Error inserting crush record:', insertError.message);
        Alert.alert('Unable to crush', 'There was a database error. Please try again.');
        return;
      }

      // Clear search
      setSearchQuery('');
      setSearchResults([]);

      // Refresh crush lists in hooks
      await refetchCrushes();

      // Check if this became mutual immediately
      if (insertData && insertData.revealed === true) {
        setMutualCrushProfile(selectedProfileForConfirm);
        setShowMutualModal(true);
      } else {
        Alert.alert(
          'Crush Secretly Added! 🤫',
          `We've added ${selectedProfileForConfirm.name} as your secret crush. If they add you too, you'll both be instantly revealed!`,
          [{ text: 'Perfect' }]
        );
      }
    } catch (err: any) {
      console.error('Confirm crush exception:', err);
      Alert.alert('Exception error', 'Failed to add secret crush.');
    } finally {
      setIsSubmittingCrush(false);
      setSelectedProfileForConfirm(null);
    }
  };

  const executeRemoveCrush = async (crushId: string) => {
    try {
      await removeCrush(crushId);
    } catch (err) {
      Alert.alert('Error', 'Failed to remove secret crush. Please try again.');
    }
  };

  const handleRemoveCrushConfirm = (crush: JoinedCrush) => {
    if (!crush.crushee) return;
    const isMutual = crush.revealed;
    const title = isMutual ? 'Break Mutual Crush? 💔' : 'Remove Secret Crush? 🤫';
    const message = isMutual
      ? `Are you sure you want to remove ${crush.crushee.name}? You will lose your mutual crush match and active chat channels.`
      : `Are you sure you want to remove your secret crush on ${crush.crushee.name}?`;

    Alert.alert(title, message, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => executeRemoveCrush(crush.id),
      },
    ]);
  };

  const startChat = async (crusheeId: string, crushName: string, crushPhoto: string | null) => {
    if (!user || !userProfile) return;

    try {
      // Find or create the match between these two users
      const { data: existingMatch } = await supabase
        .from('matches')
        .select('id')
        .or(`and(user1_id.eq.${user.id},user2_id.eq.${crusheeId}),and(user1_id.eq.${crusheeId},user2_id.eq.${user.id})`)
        .maybeSingle();

      let matchId = existingMatch?.id;

      if (!matchId) {
        // Create match if doesn't exist yet, ensuring user1_id < user2_id to satisfy CHECK constraint
        const { data: newMatch, error: createError } = await supabase
          .from('matches')
          .insert({
            user1_id: user.id < crusheeId ? user.id : crusheeId,
            user2_id: user.id < crusheeId ? crusheeId : user.id,
            college_id: userProfile.college_id
          })
          .select('id')
          .single();

        if (createError) throw createError;
        matchId = newMatch?.id;
      }

      if (matchId) {
        navigation.navigate('Chat', { 
          matchId, 
          partnerName: crushName,
          partnerPhoto: crushPhoto
        });
      }
    } catch (err) {
      console.error('Failed to start chat:', err);
      Alert.alert('Error', 'Unable to start chat. Please try again.');
    }
  };

  // Reanimated Animated styles
  const animCardStyle = useAnimatedStyle(() => {
    return {
      transform: [{ scale: cardScale.value }],
    };
  });

  const animContentStyle = useAnimatedStyle(() => {
    return {
      opacity: contentOpacity.value,
    };
  });

  const animBlurStyle = useAnimatedStyle(() => {
    return {
      opacity: blurOpacity.value,
    };
  });

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        {/* Header Bar */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerTitle}>Crush List</Text>
            <Text style={styles.headerSubtitle}>Secretly crush, mutually reveal</Text>
          </View>
          <View style={{ width: 44 }} />
        </View>

        <ScrollView contentContainerStyle={styles.scrollContainer} bounces={false}>
          {/* Section 1: Add a Crush (Search bar) */}
          <View style={styles.section}>
            <Text style={styles.sectionHeaderTitle}>Add a Secret Crush</Text>
            <Text style={styles.sectionHeaderDesc}>
              Search student profiles at {userProfile?.college_name || 'your college'} by name. They won't know unless they add you back!
            </Text>

            <View style={styles.searchBarWrapper}>
              <Ionicons name="search" size={20} color="#8A8A8F" style={styles.searchIcon} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search students..."
                placeholderTextColor="#55555C"
                value={searchQuery}
                onChangeText={handleSearch}
                autoCorrect={false}
              />
              {searchQuery.length > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    setSearchQuery('');
                    setSearchResults([]);
                  }}
                  style={styles.clearSearchBtn}
                >
                  <Ionicons name="close-circle" size={18} color="#8A8A8F" />
                </TouchableOpacity>
              )}
            </View>

            {/* Search Results Display */}
            {isSearching ? (
              <ActivityIndicator size="small" color="#E8589A" style={{ marginVertical: 12 }} />
            ) : searchResults.length > 0 ? (
              <View style={styles.resultsContainer}>
                {searchResults.map((item) => (
                  <TouchableOpacity
                    key={item.id}
                    style={styles.resultItem}
                    onPress={() => triggerCrushConfirm(item)}
                    activeOpacity={0.7}
                  >
                    <SafeImage
                      uri={item.photo_url}
                      style={styles.resultThumbnail}
                      contentFit="cover"
                    />
                    <View style={styles.resultInfo}>
                      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={styles.resultName}>{item.name}</Text>
                        {item.is_verified && (
                          <Ionicons name="checkmark-circle" size={16} color="#E8589A" style={{ marginLeft: 4 }} />
                        )}
                      </View>
                      <Text style={styles.resultBranchYear}>
                        {item.branch} • {item.year === 1 ? '1st' : item.year === 2 ? '2nd' : item.year === 3 ? '3rd' : `${item.year}th`} Year
                      </Text>
                    </View>
                    <View style={styles.resultAddPill}>
                      <Ionicons name="heart" size={14} color="#E8589A" style={{ marginRight: 4 }} />
                      <Text style={styles.resultAddText}>Add</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            ) : searchQuery.trim().length > 0 ? (
              <View style={styles.noResultsContainer}>
                <Ionicons name="search-outline" size={32} color="#55555C" style={{ marginBottom: 8 }} />
                <Text style={styles.noResultsText}>No student profiles found matching "{searchQuery}"</Text>
              </View>
            ) : null}
          </View>

          {/* Section 2: Your Crushes List */}
          <View style={[styles.section, styles.borderTopSection]}>
            <Text style={styles.sectionHeaderTitle}>Your Crush List</Text>
            
            {isListLoading ? (
              <ProfileListSkeleton type="list" itemCount={4} />
            ) : crushes.length === 0 ? (
              <View style={styles.emptyState}>
                <View style={styles.emptyHeartWrapper}>
                  <Text style={styles.emptyHeartEmoji}>🤫</Text>
                </View>
                <Text style={styles.emptyTitle}>Your list is empty</Text>
                <Text style={styles.emptySubtitle}>
                  Add someone secretly using the search bar above to start the spark!
                </Text>
              </View>
            ) : (
              <View style={styles.crushGrid}>
                {crushes.map((item) => {
                  if (!item.crushee) return null;
                  
                  return (
                    <View key={item.id} style={styles.crushCard}>
                      <View style={styles.crushCardImageWrapper}>
                        {/* Underneath: sharp profile photo */}
                        <SafeImage
                          uri={item.crushee?.photo_url}
                          style={styles.crushCardImage}
                          contentFit="cover"
                        />

                        {/* Top: blurred profile photo if pending (revealed = false) */}
                        {!item.revealed && (
                          <SafeImage
                            uri={item.crushee?.photo_url}
                            style={styles.crushCardImage}
                            contentFit="cover"
                            blurRadius={25}
                          />
                        )}
                        
                        <LinearGradient
                          colors={['transparent', 'rgba(0,0,0,0.5)', 'rgba(0,0,0,0.95)']}
                          style={styles.crushCardGradient}
                        />
                        <TouchableOpacity
                          style={styles.removeCrushBtn}
                          onPress={() => handleRemoveCrushConfirm(item)}
                          activeOpacity={0.7}
                        >
                          <Ionicons name="trash-outline" size={14} color="#FFF" />
                        </TouchableOpacity>
                      </View>

                      <View style={styles.crushCardContent}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                          <Text style={[styles.crushCardName, { marginBottom: 0 }]} numberOfLines={1}>
                            {item.crushee.name}
                          </Text>
                          {item.crushee.is_verified && (
                            <Ionicons name="checkmark-circle" size={16} color="#E8589A" style={{ marginLeft: 4 }} />
                          )}
                        </View>
                        
                        {item.revealed ? (
                          <View style={styles.crushCardMutualContainer}>
                            <Text style={styles.crushCardMutualTag}>💘 Mutual crush!</Text>
                            <TouchableOpacity
                              style={styles.sayHiBtn}
                              onPress={() => startChat(item.crushee!.id, item.crushee!.name, item.crushee!.photo_url || null)}
                              activeOpacity={0.7}
                            >
                              <Ionicons name="chatbubbles" size={14} color="#FFFFFF" style={{ marginRight: 4 }} />
                              <Text style={styles.sayHiText}>Say hi</Text>
                            </TouchableOpacity>
                          </View>
                        ) : (
                          <View style={styles.crushCardPendingContainer}>
                            <Ionicons name="lock-closed" size={12} color="#8A8A8F" style={{ marginRight: 4 }} />
                            <Text style={styles.crushCardPendingTag}>Pending...</Text>
                          </View>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </ScrollView>

        {/* --- BOTTOM SHEET MODAL: Confirm Secret Crush Add --- */}
        <Modal
          visible={showConfirmSheet}
          animationType="slide"
          transparent={true}
          onRequestClose={() => setShowConfirmSheet(false)}
        >
          <View style={styles.sheetOverlay}>
            <TouchableOpacity
              style={styles.sheetDismissTouch}
              onPress={() => setShowConfirmSheet(false)}
              activeOpacity={1}
            />
            <View style={styles.sheetContainer}>
              <View style={styles.sheetHandle} />
              
              {selectedProfileForConfirm && (
                <View style={styles.sheetContent}>
                  <SafeImage
                    uri={selectedProfileForConfirm.photo_url}
                    style={styles.sheetAvatar}
                    contentFit="cover"
                  />
                  
                  <Text style={styles.sheetTitle}>
                    Add <Text style={{ color: '#E8589A' }}>{selectedProfileForConfirm.name}</Text> to your secret crush list?
                  </Text>
                  
                  <Text style={styles.sheetDescription}>
                    They will never know you added them unless they secretly add you back. If they do, it's a mutual reveal instantly!
                  </Text>

                  <TouchableOpacity
                    style={styles.sheetConfirmButton}
                    onPress={handleConfirmCrush}
                    disabled={isSubmittingCrush}
                  >
                    {isSubmittingCrush ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <>
                        <Ionicons name="heart" size={20} color="#FFFFFF" style={{ marginRight: 8 }} />
                        <Text style={styles.sheetConfirmButtonText}>Secretly Crush 🤫</Text>
                      </>
                    )}
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.sheetCancelButton}
                    onPress={() => setShowConfirmSheet(false)}
                    disabled={isSubmittingCrush}
                  >
                    <Text style={styles.sheetCancelText}>Cancel</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>
        </Modal>

        {/* --- DRAMATIC TAKEOVER MODAL: Mutual Crush Reveal Celebration --- */}
        {showMutualModal && mutualCrushProfile && (
          <Modal
            visible={showMutualModal}
            animationType="fade"
            transparent={true}
            onRequestClose={() => setShowMutualModal(false)}
          >
            <View style={styles.mutualOverlayContainer}>
              <ConfettiCannon
                count={200}
                origin={{ x: SCREEN_WIDTH / 2, y: -20 }}
                fallSpeed={2800}
                explosionSpeed={300}
                fadeOut
              />

              <Animated.View style={[styles.mutualRevealCard, animCardStyle]}>
                <Text style={styles.mutualRevealTag}>💘 MUTUAL REVEAL</Text>
                <Text style={styles.mutualRevealTitle}>They added you too!</Text>
                
                <View style={styles.mutualAvatarOuterFrame}>
                  {/* Underneath Frame: Crystal Clear Avatar */}
                  <SafeImage
                    uri={mutualCrushProfile.photo_url}
                    style={styles.mutualAvatarImage}
                    contentFit="cover"
                  />

                  {/* Top Layer Frame: Blurred Avatar that fades away */}
                  <Animated.View style={[styles.mutualAvatarBlurredOverlay, animBlurStyle]}>
                    <SafeImage
                      uri={mutualCrushProfile.photo_url}
                      style={styles.mutualAvatarImage}
                      contentFit="cover"
                      blurRadius={35}
                    />
                  </Animated.View>
                </View>

                <Animated.View style={[styles.mutualRevealTextWrapper, animContentStyle]}>
                  <Text style={styles.mutualCrushTargetName}>{mutualCrushProfile.name}</Text>
                  <Text style={styles.mutualRevealSubtext}>"This was meant to be."</Text>

                  <TouchableOpacity
                    style={styles.mutualStartChatBtn}
                    onPress={() => {
                      setShowMutualModal(false);
                      startChat(mutualCrushProfile.id, mutualCrushProfile.name, mutualCrushProfile.photo_url || null);
                    }}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="chatbubbles" size={20} color="#FFFFFF" style={{ marginRight: 8 }} />
                    <Text style={styles.mutualStartChatBtnText}>Start chatting</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.mutualKeepBrowsingBtn}
                    onPress={() => setShowMutualModal(false)}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.mutualKeepBrowsingText}>Keep Secret</Text>
                  </TouchableOpacity>
                </Animated.View>
              </Animated.View>
            </View>
          </Modal>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0D0D0D',
  },
  header: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#1C1C1E',
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitleContainer: {
    alignItems: 'center',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
  },
  headerSubtitle: {
    color: '#8A8A8F',
    fontSize: 11,
    marginTop: 2,
    fontWeight: '500',
  },
  scrollContainer: {
    paddingBottom: 40,
  },
  section: {
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 16,
  },
  borderTopSection: {
    borderTopWidth: 1,
    borderTopColor: '#1C1C1E',
    marginTop: 8,
  },
  sectionHeaderTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 8,
  },
  sectionHeaderDesc: {
    color: '#8A8A8F',
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 20,
  },
  searchBarWrapper: {
    height: 48,
    backgroundColor: '#1C1C1E',
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: '#2C2C2E',
    marginBottom: 16,
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '500',
    height: '100%',
  },
  clearSearchBtn: {
    padding: 4,
  },
  resultsContainer: {
    backgroundColor: '#121212',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1C1C1E',
    overflow: 'hidden',
    marginBottom: 8,
  },
  resultItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1C1C1E',
  },
  resultThumbnail: {
    width: 44,
    height: 44,
    borderRadius: 22,
    marginRight: 12,
    backgroundColor: '#1C1C1E',
  },
  resultInfo: {
    flex: 1,
  },
  resultName: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  resultBranchYear: {
    color: '#8A8A8F',
    fontSize: 12,
    marginTop: 2,
  },
  resultAddPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(232, 88, 154, 0.12)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(232, 88, 154, 0.25)',
  },
  resultAddText: {
    color: '#E8589A',
    fontSize: 12,
    fontWeight: '700',
  },
  noResultsText: {
    color: '#55555C',
    fontSize: 14,
    textAlign: 'center',
    fontWeight: '500',
  },
  noResultsContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 32,
    backgroundColor: '#121212',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1C1C1E',
    marginTop: 8,
    paddingHorizontal: 16,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 60,
  },
  emptyHeartWrapper: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#1C1C1E',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: 'rgba(232, 88, 154, 0.15)',
  },
  emptyHeartEmoji: {
    fontSize: 36,
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
  },
  emptySubtitle: {
    color: '#8A8A8F',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 32,
  },
  crushGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingTop: 12,
  },
  crushCard: {
    width: (SCREEN_WIDTH - 52) / 2,
    backgroundColor: '#121212',
    borderRadius: 16,
    overflow: 'hidden',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#1C1C1E',
  },
  crushCardImageWrapper: {
    height: 150,
    width: '100%',
    position: 'relative',
    backgroundColor: '#1C1C1E',
  },
  removeCrushBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  crushCardImage: {
    width: '100%',
    height: '100%',
    position: 'absolute',
  },
  crushCardGradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: '100%',
    height: '40%',
  },
  crushCardContent: {
    padding: 12,
  },
  crushCardName: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 8,
  },
  crushCardMutualContainer: {
    alignItems: 'flex-start',
  },
  crushCardMutualTag: {
    color: '#E8589A',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 8,
  },
  sayHiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E8589A',
    width: '100%',
    height: 32,
    borderRadius: 16,
  },
  sayHiText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  crushCardPendingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  crushCardPendingTag: {
    color: '#8A8A8F',
    fontSize: 12,
    fontWeight: '600',
  },
  sheetOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'flex-end',
  },
  sheetDismissTouch: {
    flex: 1,
  },
  sheetContainer: {
    backgroundColor: '#121212',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 44 : 28,
    borderWidth: 1,
    borderColor: '#1C1C1E',
  },
  sheetHandle: {
    width: 36,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#2C2C2E',
    alignSelf: 'center',
    marginBottom: 20,
  },
  sheetContent: {
    alignItems: 'center',
  },
  sheetAvatar: {
    width: 90,
    height: 90,
    borderRadius: 45,
    marginBottom: 20,
    borderWidth: 2,
    borderColor: '#E8589A',
    backgroundColor: '#1C1C1E',
  },
  sheetTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 12,
    lineHeight: 26,
    paddingHorizontal: 12,
  },
  sheetDescription: {
    color: '#8A8A8F',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 28,
    paddingHorizontal: 16,
  },
  sheetConfirmButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: 56,
    backgroundColor: '#E8589A',
    borderRadius: 28,
    marginBottom: 12,
  },
  sheetConfirmButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  sheetCancelButton: {
    width: '100%',
    height: 56,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheetCancelText: {
    color: '#8A8A8F',
    fontSize: 15,
    fontWeight: '600',
  },
  mutualOverlayContainer: {
    flex: 1,
    backgroundColor: 'rgba(13, 13, 13, 0.98)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  mutualRevealCard: {
    width: SCREEN_WIDTH * 0.86,
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  mutualRevealTag: {
    color: '#E8589A',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.5,
    backgroundColor: 'rgba(232, 88, 154, 0.12)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 14,
    marginBottom: 16,
    overflow: 'hidden',
  },
  mutualRevealTitle: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '900',
    textAlign: 'center',
    marginBottom: 36,
    letterSpacing: -1,
  },
  mutualAvatarOuterFrame: {
    width: 180,
    height: 180,
    borderRadius: 90,
    borderWidth: 4,
    borderColor: '#E8589A',
    overflow: 'hidden',
    backgroundColor: '#1C1C1E',
    shadowColor: '#E8589A',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 15,
    marginBottom: 36,
    position: 'relative',
  },
  mutualAvatarImage: {
    width: '100%',
    height: '100%',
    position: 'absolute',
  },
  mutualAvatarBlurredOverlay: {
    width: '100%',
    height: '100%',
    position: 'absolute',
    top: 0,
    left: 0,
  },
  mutualRevealTextWrapper: {
    width: '100%',
    alignItems: 'center',
  },
  mutualCrushTargetName: {
    color: '#FFFFFF',
    fontSize: 26,
    fontWeight: '800',
    marginBottom: 8,
  },
  mutualRevealSubtext: {
    color: '#8A8A8F',
    fontSize: 15,
    fontStyle: 'italic',
    marginBottom: 44,
  },
  mutualStartChatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: 56,
    backgroundColor: '#E8589A',
    borderRadius: 28,
    marginBottom: 16,
    shadowColor: '#E8589A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  mutualStartChatBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  mutualKeepBrowsingBtn: {
    width: '100%',
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#2C2C2E',
    justifyContent: 'center',
    alignItems: 'center',
  },
  mutualKeepBrowsingText: {
    color: '#8A8A8F',
    fontSize: 15,
    fontWeight: '600',
  },
});
