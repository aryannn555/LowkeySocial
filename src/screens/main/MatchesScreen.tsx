import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  Dimensions,
  Platform,
  StatusBar} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useAuthStore } from '../../stores/authStore';
import { supabase } from '../../lib/supabase';
import { SafeImage, ProfileListSkeleton, ReportBlockSheet } from '../../components';


const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface MatchItem {
  id: string;
  created_at: string;
  partnerProfile: {
    id: string;
    name: string;
    branch: string;
    year: number;
    is_verified?: boolean;
  };
}

interface MatchesQueryRow {
  id: string;
  created_at: string;
  user1_id: string;
  user2_id: string;
  user1: {
    id: string;
    name: string;
    branch: string;
    year: number;
    is_verified?: boolean;
  } | null;
  user2: {
    id: string;
    name: string;
    branch: string;
    year: number;
    is_verified?: boolean;
  } | null;
}

export default function MatchesScreen({ navigation }: any) {
  const { user } = useAuthStore();
  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [unreadCounts, setUnreadCounts] = useState<{ [matchId: string]: number }>({});
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  
  const [safetyTarget, setSafetyTarget] = useState<{
    matchId: string;
    profileId: string;
    profileName: string;
  } | null>(null);
  const [showSafetySheet, setShowSafetySheet] = useState(false);

  // Load matches and count ununread messages
  const loadMatchesData = useCallback(async () => {
    if (!user) return;
    
    try {
      setError(null);

      // 1. Fetch matches with both joined profiles
      const { data: matchesData, error: matchesError } = await supabase
        .from('matches')
        .select(`
          id, created_at, user1_id, user2_id,
          user1:profiles!matches_user1_id_fkey(id, name, photo_url, branch, year, is_verified),
          user2:profiles!matches_user2_id_fkey(id, name, photo_url, branch, year, is_verified)
        `)
        .or(`user1_id.eq.${user.id},user2_id.eq.${user.id}`)
        .order('created_at', { ascending: false })
        .limit(50);

      if (matchesError) {
        console.error('Error loading matches database lists:', matchesError.message);
        setError('Failed to load matches list.');
        setIsLoading(false);
        return;
      }

      // 2. Fetch all unread messages where active user is not the sender
      const { data: unreadData, error: unreadError } = await supabase
        .from('messages')
        .select('match_id')
        .neq('sender_id', user.id)
        .eq('read', false);

      if (unreadError) {
        console.error('Error fetching unread message status:', unreadError.message);
      }

      // Group unread counts in memory
      const counts: { [key: string]: number } = {};
      unreadData?.forEach((msg) => {
        counts[msg.match_id] = (counts[msg.match_id] || 0) + 1;
      });
      setUnreadCounts(counts);

      // 3. Format matches array to easily extract partner's profile
      if (matchesData) {
        const formattedMatches: MatchItem[] = (matchesData as unknown as MatchesQueryRow[]).map((m) => {
          // If user1 is the active user, then partner is user2, else partner is user1
          const partnerProfile = m.user1_id === user.id ? m.user2 : m.user1;
          return {
            id: m.id,
            created_at: m.created_at,
            partnerProfile: partnerProfile as MatchItem['partnerProfile'],
          };
        }).filter((item) => item.partnerProfile !== null); // safety filter

        setMatches(formattedMatches);
      }
    } catch (err) {
      console.error('Exception loading matches:', err);
      setError('An unexpected network error occurred.');
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  // useFocusEffect executes whenever this screen receives focus, refreshing unread states perfectly
  useFocusEffect(
    useCallback(() => {
      loadMatchesData();
    }, [loadMatchesData])
  );

  const getMatchTimeText = (createdAt: string) => {
    const diffMs = Date.now() - new Date(createdAt).getTime();
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    
    if (diffDays <= 0) {
      const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
      if (diffHours <= 0) {
        const diffMins = Math.floor(diffMs / (1000 * 60));
        return diffMins <= 1 ? 'Matched just now' : `Matched ${diffMins}m ago`;
      }
      return `Matched ${diffHours}h ago`;
    }
    return diffDays === 1 ? 'Matched yesterday' : `Matched ${diffDays}d ago`;
  };

  const renderMatchCard = useCallback(({ item }: { item: MatchItem }) => {
    const unreadCount = unreadCounts[item.id] || 0;
    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.8}
        onPress={() => navigation.navigate('Chat', { matchId: item.id, partnerName: item.partnerProfile.name })}
        onLongPress={() => {
          setSafetyTarget({
            matchId: item.id,
            profileId: item.partnerProfile.id,
            profileName: item.partnerProfile.name,
          });
          setShowSafetySheet(true);
        }}
      >
        <View style={styles.avatarContainer}>
          <SafeImage
            uri={item.partnerProfile.photo_url}
            style={styles.avatar}
          />
          {unreadCount > 0 && (
            <View style={styles.unreadBadge}>
              <Text style={styles.unreadBadgeText}>{unreadCount}</Text>
            </View>
          )}
        </View>

        <View style={styles.cardInfo}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
            <Text style={[styles.partnerName, { marginBottom: 0 }]} numberOfLines={1}>
              {item.partnerProfile.name}
            </Text>
            {item.partnerProfile.is_verified && (
              <Ionicons name="checkmark-circle" size={14} color="#E8589A" style={{ marginLeft: 4 }} />
            )}
          </View>
          <Text style={styles.partnerDetails} numberOfLines={1}>
            {item.partnerProfile.branch} • {item.partnerProfile.year === 1 ? '1st' : item.partnerProfile.year === 2 ? '2nd' : item.partnerProfile.year === 3 ? '3rd' : `${item.partnerProfile.year}th`} Yr
          </Text>
          <Text style={styles.matchTime}>{getMatchTimeText(item.created_at)}</Text>
        </View>
      </TouchableOpacity>
    );
  }, [unreadCounts, navigation]);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" />
      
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
          <Text style={styles.headerTitle}>My Matches</Text>
          <Text style={styles.headerSubtitle}>Ready to start the conversation?</Text>
        </View>
        <View style={{ width: 44 }} />
      </View>

      {/* Matches Grid Body */}
      {isLoading ? (
        <ProfileListSkeleton type="grid" itemCount={6} />
      ) : error ? (
        <View style={styles.centerContainer}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={loadMatchesData}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : matches.length === 0 ? (
        <View style={styles.centerContainer}>
          <View style={styles.emptyIconCircle}>
            <Ionicons name="chatbubble-ellipses" size={44} color="#8A8A8F" />
          </View>
          <Text style={styles.emptyTitle}>No Matches Yet!</Text>
          <Text style={styles.emptySubtitle}>
            Swipe right on other students or secretly add your crushes to start matching.
          </Text>
        </View>
      ) : (
        <>
          <FlatList
            data={matches}
            renderItem={renderMatchCard}
            keyExtractor={(item) => item.id}
            numColumns={2}
            contentContainerStyle={styles.gridContainer}
            columnWrapperStyle={styles.columnWrapper}
            showsVerticalScrollIndicator={false}
            initialNumToRender={10}
            windowSize={5}
            maxToRenderPerBatch={5}
            removeClippedSubviews={true}
          />
          <Text style={{ color: '#3A3A3C', fontSize: 11, textAlign: 'center', marginTop: 8, marginBottom: 12 }}>
            Long press a match to report, block, or unmatch
          </Text>
        </>
      )}

      {safetyTarget && (
        <ReportBlockSheet
          visible={showSafetySheet}
          onClose={() => {
            setShowSafetySheet(false);
            setSafetyTarget(null);
          }}
          profileId={safetyTarget.profileId}
          profileName={safetyTarget.profileName}
          matchId={safetyTarget.matchId}
          showUnmatch={true}
          onBlocked={() => {
            setMatches((prev) => prev.filter((m) => m.partnerProfile.id !== safetyTarget.profileId));
          }}
          onUnmatched={() => {
            setMatches((prev) => prev.filter((m) => m.id !== safetyTarget.matchId));
          }}
        />
      )}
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
  gridContainer: {
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 40,
  },
  columnWrapper: {
    justifyContent: 'space-between',
  },
  card: {
    width: (SCREEN_WIDTH - 44) / 2,
    backgroundColor: '#121212',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#1C1C1E',
    marginBottom: 16,
    overflow: 'hidden',
  },
  avatarContainer: {
    width: '100%',
    height: SCREEN_WIDTH * 0.44,
    backgroundColor: '#1C1C1E',
    position: 'relative',
  },
  avatar: {
    width: '100%',
    height: '100%',
  },
  unreadBadge: {
    position: 'absolute',
    top: 12,
    right: 12,
    backgroundColor: '#E8589A',
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 6,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 3,
    elevation: 3,
  },
  unreadBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  cardInfo: {
    padding: 12,
  },
  partnerName: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  partnerDetails: {
    color: '#8A8A8F',
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 6,
  },
  matchTime: {
    color: '#E8589A',
    fontSize: 11,
    fontWeight: '600',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: '#8A8A8F',
    fontSize: 14,
    marginTop: 12,
    fontWeight: '500',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#1C1C1E',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 10,
  },
  emptySubtitle: {
    color: '#8A8A8F',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  errorText: {
    color: '#FF3B30',
    fontSize: 14,
    marginBottom: 16,
    fontWeight: '600',
  },
  retryButton: {
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 22,
    backgroundColor: '#E8589A',
    justifyContent: 'center',
    alignItems: 'center',
  },
  retryText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
