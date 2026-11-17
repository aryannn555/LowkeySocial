import React, { useEffect, useState } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  Dimensions, 
  TouchableOpacity, 
  ActivityIndicator, 
  Alert 
} from 'react-native';
import Animated, { 
  useSharedValue, 
  useAnimatedStyle, 
  withTiming, 
  withDelay,
  withSpring,
  Easing 
} from 'react-native-reanimated';
import ConfettiCannon from 'react-native-confetti-cannon';
import { LinearGradient } from 'expo-linear-gradient';
import { StackScreenProps } from '@react-navigation/stack';
import { RootStackParamList } from '../../navigation/AppNavigator';
import { useAuthStore } from '../../stores/authStore';
import { supabase } from '../../lib/supabase';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';

const { width, height } = Dimensions.get('window');

type Props = StackScreenProps<RootStackParamList, 'CinematicReveal'>;

export default function CinematicRevealScreen({ route, navigation }: Props) {
  const { crushId } = route.params;
  const [showConfetti, setShowConfetti] = useState(false);
  const [crushProfile, setCrushProfile] = useState<any>(null);
  const [isMatchStarting, setIsMatchStarting] = useState(false);
  const { user, profile: userProfile } = useAuthStore();

  // Animation values
  const opacity = useSharedValue(0);
  const scale = useSharedValue(0.5);
  const textTranslateY = useSharedValue(50);
  const cardScale = useSharedValue(0.8);

  useEffect(() => {
    const fetchCrushProfile = async () => {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, name, photo_url, branch, year')
          .eq('id', crushId)
          .single();
        if (data) {
          setCrushProfile(data);
        }
      } catch (err) {
        console.error('Error fetching crush profile:', err);
      }
    };
    fetchCrushProfile();
  }, [crushId]);

  useEffect(() => {
    // Sequence
    opacity.value = withTiming(1, { duration: 1200 });
    scale.value = withSpring(1, { damping: 10, stiffness: 80 });
    cardScale.value = withDelay(500, withSpring(1, { damping: 12, stiffness: 90 }));
    
    textTranslateY.value = withDelay(
      600,
      withTiming(0, { duration: 800, easing: Easing.out(Easing.exp) })
    );

    // Trigger confetti
    setTimeout(() => {
      setShowConfetti(true);
    }, 1200);
  }, []);

  const handleSaySomething = async () => {
    if (!user || !userProfile || !crushProfile) return;
    setIsMatchStarting(true);

    try {
      // Find or create the match between these two users
      const { data: existingMatch } = await supabase
        .from('matches')
        .select('id')
        .or(`and(user1_id.eq.${user.id},user2_id.eq.${crushId}),and(user1_id.eq.${crushId},user2_id.eq.${user.id})`)
        .maybeSingle();

      let matchId = existingMatch?.id;

      if (!matchId) {
        // Create match if doesn't exist yet, ensuring user1_id < user2_id to satisfy CHECK constraint
        const { data: newMatch, error: createError } = await supabase
          .from('matches')
          .insert({
            user1_id: user.id < crushId ? user.id : crushId,
            user2_id: user.id < crushId ? crushId : user.id,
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
          partnerName: crushProfile.name,
          partnerPhoto: crushProfile.photo_url || null
        });
      }
    } catch (err) {
      console.error('Failed to start chat from reveal:', err);
      Alert.alert('Error', 'Unable to start chat. Please try again.');
    } finally {
      setIsMatchStarting(false);
    }
  };

  const containerStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  const textStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: textTranslateY.value }],
    opacity: opacity.value,
  }));

  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ scale: cardScale.value }],
  }));

  return (
    <LinearGradient
      colors={['#050505', '#1F0510', '#3D0D24', '#050505']}
      style={styles.container}
    >
      <Animated.View style={[styles.content, containerStyle]}>
        <View style={styles.badgeWrapper}>
          <Text style={styles.icon}>🎯</Text>
          <Text style={styles.matchAlertText}>MUTUAL REVEAL!</Text>
        </View>
        
        {crushProfile && (
          <Animated.View style={[styles.revealCard, cardStyle]}>
            {crushProfile.photo_url ? (
              <Image source={{ uri: crushProfile.photo_url }} style={styles.avatar} contentFit="cover" />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Ionicons name="person" size={50} color="#3A3A3C" />
              </View>
            )}
            
            <View style={styles.detailsContainer}>
              <Text style={styles.name}>{crushProfile.name}</Text>
              <Text style={styles.branch}>
                {crushProfile.branch ? crushProfile.branch.toUpperCase() : 'STUDENT'} • {crushProfile.year ? `${crushProfile.year}nd Year` : 'Member'}
              </Text>
            </View>
          </Animated.View>
        )}

        <Animated.View style={[styles.textBlock, textStyle]}>
          <Text style={styles.title}>It's You.</Text>
          <Text style={styles.subtitle}>
            You both added each other as crushes! The secret is out.
          </Text>

          <View style={styles.actionButtons}>
            <TouchableOpacity 
              style={styles.sayHiBtn}
              onPress={handleSaySomething}
              disabled={isMatchStarting}
              activeOpacity={0.8}
            >
              {isMatchStarting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="chatbubbles" size={20} color="#FFFFFF" style={{ marginRight: 8 }} />
                  <Text style={styles.sayHiText}>Say something ✨</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity 
              style={styles.keepSecretBtn}
              onPress={() => navigation.goBack()}
              activeOpacity={0.7}
            >
              <Text style={styles.keepSecretText}>Keep Secret</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </Animated.View>

      {showConfetti && (
        <ConfettiCannon
          count={180}
          origin={{ x: width / 2, y: -20 }}
          autoStart={true}
          fadeOut={true}
          colors={['#E8589A', '#FFFFFF', '#FFB6C1', '#FF69B4']}
        />
      )}
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    alignItems: 'center',
    padding: 24,
    width: '100%',
  },
  badgeWrapper: {
    alignItems: 'center',
    marginBottom: 20,
  },
  icon: {
    fontSize: 64,
    marginBottom: 10,
    textShadowColor: 'rgba(232, 88, 154, 0.5)',
    textShadowOffset: { width: 0, height: 4 },
    textShadowRadius: 10,
  },
  matchAlertText: {
    color: '#E8589A',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 3,
    textTransform: 'uppercase',
  },
  revealCard: {
    width: width * 0.75,
    backgroundColor: 'rgba(28, 28, 30, 0.85)',
    borderWidth: 1,
    borderColor: 'rgba(232, 88, 154, 0.3)',
    borderRadius: 24,
    padding: 20,
    alignItems: 'center',
    marginBottom: 32,
    shadowColor: '#E8589A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 8,
  },
  avatar: {
    width: 120,
    height: 120,
    borderRadius: 60,
    borderWidth: 3,
    borderColor: '#E8589A',
    marginBottom: 16,
  },
  avatarPlaceholder: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: '#1C1C1E',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 3,
    borderColor: '#E8589A',
  },
  detailsContainer: {
    alignItems: 'center',
  },
  name: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    marginBottom: 4,
  },
  branch: {
    color: '#8A8A8F',
    fontSize: 13,
    fontWeight: '600',
  },
  textBlock: {
    alignItems: 'center',
    width: '100%',
  },
  title: {
    fontSize: 40,
    fontWeight: '900',
    color: '#FFFFFF',
    textAlign: 'center',
    marginBottom: 12,
    letterSpacing: 1,
    textShadowColor: 'rgba(232, 88, 154, 0.8)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 10,
  },
  subtitle: {
    fontSize: 16,
    color: 'rgba(255,255,255,0.7)',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 32,
    paddingHorizontal: 20,
  },
  actionButtons: {
    width: '100%',
    gap: 12,
    paddingHorizontal: 16,
  },
  sayHiBtn: {
    backgroundColor: '#E8589A',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    borderRadius: 16,
    width: '100%',
    shadowColor: '#E8589A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 4,
  },
  sayHiText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  keepSecretBtn: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#3A3A3C',
    paddingVertical: 16,
    borderRadius: 16,
    width: '100%',
    alignItems: 'center',
  },
  keepSecretText: {
    color: '#8A8A8F',
    fontSize: 16,
    fontWeight: '600',
  },
});
