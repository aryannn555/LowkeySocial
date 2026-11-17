import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  
  TouchableOpacity,
  Modal,
  ActivityIndicator,
  Dimensions,
  Platform,
  ScrollView,
  StatusBar,
  Alert,
  NativeModules} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Swiper from 'react-native-deck-swiper';
import { LinearGradient } from 'expo-linear-gradient';
import ConfettiCannon from 'react-native-confetti-cannon';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore } from '../../stores/authStore';
import { useSwipeQuota } from '../../hooks/useSwipeQuota';
import { useSwipeDeck } from '../../hooks/useSwipeDeck';
import { useNetworkState } from '../../hooks/useNetworkState';
import { useInterestMatches } from '../../hooks/useInterestMatches';
import { supabase } from '../../lib/supabase';
import { Profile } from '../../types';
import {
  SafeImage,
  SwipeCardSkeleton,
  ReportBlockSheet,
} from '../../components';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');


// Razorpay native module loader — works in production EAS builds
let RazorpayCheckout: any;
try {
  const RazorpayModule = require('react-native-razorpay');
  // react-native-razorpay v3 exports the checkout object as the default export
  RazorpayCheckout = RazorpayModule.default ?? RazorpayModule;
  // Validate it has the expected open() method
  if (typeof RazorpayCheckout?.open !== 'function') {
    RazorpayCheckout = null;
  }
} catch (e) {
  console.warn('Razorpay module failed to load:', e);
  RazorpayCheckout = null;
}

export default function SwipeScreen({ navigation }: any) {
  const { user, profile: userProfile } = useAuthStore();
  const {
    canSwipe,
    freeLeft,
    bonusLeft,
    totalLeft,
    resetsAt,
    isLoading: isQuotaLoading,
    refetch: refetchQuota,
  } = useSwipeQuota();

  const {
    profiles,
    isLoading: isDeckLoading,
    removeCard,
    refetchDeck,
  } = useSwipeDeck();

  const { picks, removePick } = useInterestMatches();

  const { isConnected, queueSwipe } = useNetworkState();

  // Safety controls bottom sheet
  const [safetyProfile, setSafetyProfile] = useState<Profile | null>(null);
  const [showSafetySheet, setShowSafetySheet] = useState<boolean>(false);


  // Swiper Reference to programmatically trigger swipes from bottom buttons
  const swiperRef = useRef<Swiper<Profile> | null>(null);

  // Swipe processing lock (300ms debounce)
  const isProcessingSwipe = useRef<boolean>(false);

  // Component States
  const [activeCardIndex, setActiveCardIndex] = useState<number>(0);
  const [selectedProfile, setSelectedProfile] = useState<Profile | null>(null);
  const [showProfileModal, setShowProfileModal] = useState<boolean>(false);
  
  // Paywall bottom-sheet Modal
  const [showPaywall, setShowPaywall] = useState<boolean>(false);
  const [isPaying, setIsPaying] = useState<boolean>(false);
  const [countdown, setCountdown] = useState<string>('');

  // Match Celebration Modal
  const [showMatchModal, setShowMatchModal] = useState<boolean>(false);
  const [matchUser, setMatchUser] = useState<Profile | null>(null);

  // Sync count down timer when paywall is open
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (showPaywall) {
      const updateTimer = () => {
        const now = new Date();
        const utcTime = now.getTime() + now.getTimezoneOffset() * 60000;
        const istOffset = 5.5 * 60 * 60 * 1000; // IST is UTC + 5:30
        const istTime = new Date(utcTime + istOffset);

        const istMidnight = new Date(istTime);
        istMidnight.setHours(24, 0, 0, 0); // Sets to next midnight IST

        const diffMs = istMidnight.getTime() - istTime.getTime();
        if (diffMs <= 0) {
          setCountdown('00h 00m 00s');
          return;
        }

        const totalSecs = Math.floor(diffMs / 1000);
        const hours = Math.floor(totalSecs / 3600);
        const minutes = Math.floor((totalSecs % 3600) / 60);
        const seconds = totalSecs % 60;

        const hStr = hours.toString().padStart(2, '0');
        const mStr = minutes.toString().padStart(2, '0');
        const sStr = seconds.toString().padStart(2, '0');

        setCountdown(`${hStr}h ${mStr}m ${sStr}s`);
      };

      updateTimer();
      interval = setInterval(updateTimer, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [showPaywall]);

  // Primary Swiping logic linking local DB entries & Edge Quotas
  const handleSwipe = async (cardIndex: number, direction: 'left' | 'right') => {
    if (isProcessingSwipe.current) return;
    isProcessingSwipe.current = true;

    const swipedProfile = profiles[cardIndex];
    if (!swipedProfile || !user || !userProfile) {
      isProcessingSwipe.current = false;
      return;
    }

    // Safety Quota check
    if (totalLeft <= 0) {
      setShowPaywall(true);
      // Revert card index locally since swiper advanced it
      swiperRef.current?.jumpToCardIndex(cardIndex);
      isProcessingSwipe.current = false;
      return;
    }

    // Offline state handling: queue locally and complete instantly
    if (isConnected === false) {
      try {
        await queueSwipe({
          swiper_id: user.id,
          swiped_id: swipedProfile.id,
          direction: direction,
          college_id: userProfile.college_id,
        });
        // Optimistically remove card locally
        removeCard(swipedProfile.id);
        removePick(swipedProfile.id);
      } catch (err) {
        console.error('Failed to queue swipe offline:', err);
      } finally {
        setTimeout(() => {
          isProcessingSwipe.current = false;
        }, 300);
      }
      return;
    }

    try {
      // 1. Invoke Record Swipe Edge Function which deducts quota and inserts swipe securely
      const { data, error: recordError } = await supabase.functions.invoke('record-swipe', {
        body: {
          swiped_id: swipedProfile.id,
          direction: direction,
          college_id: userProfile.college_id,
        },
      });

      if (recordError || !data?.success) {
        console.error('Swipe quota deduction failed via Edge Function:', recordError);
        
        let errMsg = 'Unknown server error';
        let isQuotaExhausted = false;
        
        if (recordError) {
          try {
            if (recordError.context) {
              if (typeof recordError.context.text === 'function') {
                const bodyText = await recordError.context.text();
                try {
                  const parsed = JSON.parse(bodyText);
                  errMsg = parsed.error || parsed.message || bodyText;
                  if (parsed.error === 'no_swipes_left') {
                    isQuotaExhausted = true;
                  }
                } catch {
                  errMsg = bodyText || recordError.message;
                }
              } else if (recordError.context.status === 403) {
                isQuotaExhausted = true;
                errMsg = 'no_swipes_left';
              } else {
                errMsg = recordError.message;
              }
            } else {
              errMsg = recordError.message;
            }
          } catch (e) {
            errMsg = recordError.message || String(recordError);
          }
        } else if (data?.error) {
          errMsg = data.error;
          if (data.error === 'no_swipes_left') {
            isQuotaExhausted = true;
          }
        }
        
        if (isQuotaExhausted) {
          setShowPaywall(true);
        } else {
          Alert.alert('Swipe Error', `Could not complete swipe: ${errMsg}`);
        }
        
        swiperRef.current?.jumpToCardIndex(cardIndex);
        isProcessingSwipe.current = false;
        return;
      }

      // 3. Update Swipe Quota counts from hook state
      await refetchQuota();

      // 4. Clean local state deck
      removeCard(swipedProfile.id);
      removePick(swipedProfile.id);

      // 5. If swiped right, check for matching reciprocal swipe
      if (direction === 'right') {
        const { data: matchData, error: matchError } = await supabase
          .from('matches')
          .select('id')
          .or(`and(user1_id.eq.${user.id},user2_id.eq.${swipedProfile.id}),and(user1_id.eq.${swipedProfile.id},user2_id.eq.${user.id})`)
          .maybeSingle();

        if (matchError) {
          console.error('Error verifying match database checks:', matchError);
        }

        if (matchData) {
          // Mutual Match Celebration!
          setMatchUser(swipedProfile);
          setShowMatchModal(true);
        }
      }
    } catch (err) {
      console.error('Swipe processing exception occurred:', err);
    } finally {
      // Release swiping lock with standard 300ms debounce
      setTimeout(() => {
        isProcessingSwipe.current = false;
      }, 300);
    }
  };

  // Direct Crush mechanist bypassing swipes into Crushes DB
  const handleSuperCrush = async () => {
    if (isProcessingSwipe.current) return;
    isProcessingSwipe.current = true;

    if (isConnected === false) {
      Alert.alert('Offline Mode', 'Super Crush requires an active internet connection.');
      isProcessingSwipe.current = false;
      return;
    }

    const currentProfile = profiles[activeCardIndex];
    if (!currentProfile || !user || !userProfile) {
      isProcessingSwipe.current = false;
      return;
    }

    if (totalLeft <= 0) {
      setShowPaywall(true);
      isProcessingSwipe.current = false;
      return;
    }

    try {
      // 1. Invoke Record Swipe Edge Function which deducts quota and inserts swipe securely
      const { data, error: recordError } = await supabase.functions.invoke('record-swipe', {
        body: {
          swiped_id: currentProfile.id,
          direction: 'right',
          college_id: userProfile.college_id,
        },
      });

      if (recordError || !data?.success) {
        console.error('Quota deduction for Super Crush failed:', recordError);
        
        let errMsg = 'Unknown server error';
        let isQuotaExhausted = false;
        
        if (recordError) {
          try {
            if (recordError.context) {
              if (typeof recordError.context.text === 'function') {
                const bodyText = await recordError.context.text();
                try {
                  const parsed = JSON.parse(bodyText);
                  errMsg = parsed.error || parsed.message || bodyText;
                  if (parsed.error === 'no_swipes_left') {
                    isQuotaExhausted = true;
                  }
                } catch {
                  errMsg = bodyText || recordError.message;
                }
              } else if (recordError.context.status === 403) {
                isQuotaExhausted = true;
                errMsg = 'no_swipes_left';
              } else {
                errMsg = recordError.message;
              }
            } else {
              errMsg = recordError.message;
            }
          } catch (e) {
            errMsg = recordError.message || String(recordError);
          }
        } else if (data?.error) {
          errMsg = data.error;
          if (data.error === 'no_swipes_left') {
            isQuotaExhausted = true;
          }
        }
        
        if (isQuotaExhausted) {
          setShowPaywall(true);
        } else {
          Alert.alert('Super Crush Error', `Could not complete Super Crush: ${errMsg}`);
        }
        
        isProcessingSwipe.current = false;
        return;
      }

      // 2. Insert Super Crush into database
      const { error: crushError } = await supabase.from('crushes').insert({
        crusher_id: user.id,
        crushee_id: currentProfile.id,
        college_id: userProfile.college_id,
        revealed: false,
      });

      if (crushError) {
        console.error('Error inserting crush record:', crushError);
      }

      // 4. Animate card swipe programmatically
      swiperRef.current?.swipeRight();

      // 5. Update quota counts in real-time
      await refetchQuota();

      // 6. Clean local deck hook
      removeCard(currentProfile.id);

      // 7. Check for instant mutual matches
      const { data: matchData } = await supabase
        .from('matches')
        .select('id')
        .or(`and(user1_id.eq.${user.id},user2_id.eq.${currentProfile.id}),and(user1_id.eq.${currentProfile.id},user2_id.eq.${user.id})`)
        .maybeSingle();

      if (matchData) {
        setMatchUser(currentProfile);
        setShowMatchModal(true);
      }
    } catch (err) {
      console.error('Super Crush exception occurred:', err);
    } finally {
      setTimeout(() => {
        isProcessingSwipe.current = false;
      }, 300);
    }
  };

  // Razorpay Premium purchase loop integration
  // Razorpay Standard Checkout for web/browser builds using the JS SDK
  const openRazorpayWeb = async (checkoutOptions: any, orderData: any) => {
    return new Promise<void>((resolve) => {
      // Dynamically inject Razorpay checkout.js if not already loaded
      if (!(window as any).Razorpay) {
        const script = document.createElement('script');
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.onload = () => launchRzpWeb(checkoutOptions, orderData, resolve);
        script.onerror = () => {
          Alert.alert('Payment Error', 'Failed to load payment gateway. Please check your internet connection.');
          setIsPaying(false);
          resolve();
        };
        document.body.appendChild(script);
      } else {
        launchRzpWeb(checkoutOptions, orderData, resolve);
      }
    });
  };

  const launchRzpWeb = (checkoutOptions: any, orderData: any, resolve: () => void) => {
    const rzp = new (window as any).Razorpay({
      ...checkoutOptions,
      handler: async (data: any) => {
        // Payment success — verify with backend
        const { data: verifyData, error: verifyError } = await supabase.functions.invoke('verify-payment', {
          body: {
            razorpay_payment_id: data.razorpay_payment_id,
            razorpay_order_id: data.razorpay_order_id,
            razorpay_signature: data.razorpay_signature,
          },
        });
        if (verifyError || !verifyData?.success) {
          Alert.alert('Verification Failed', 'If money was deducted, credits will be added shortly.');
        } else {
          Alert.alert('Payment Successful', 'Added 10 swipes to your balance! 🎉');
          setShowPaywall(false);
          await refetchQuota();
        }
        setIsPaying(false);
        resolve();
      },
      modal: {
        ondismiss: () => {
          Alert.alert('Payment Cancelled', 'You cancelled the payment.');
          setIsPaying(false);
          resolve();
        },
      },
    });
    rzp.open();
  };

  const handlePurchaseSwipes = async () => {
    if (!user || isPaying) return;
    setIsPaying(true);

    try {
      // 1. Create Order via direct fetch to edge function for detailed error reporting
      const session = useAuthStore.getState().session;
      const accessToken = session?.access_token;
      const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
      const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

      if (!accessToken || !supabaseUrl || !supabaseAnonKey) {
        alert('Authentication error: Missing active session or credentials.');
        setIsPaying(false);
        return;
      }

      console.log('[Purchase] Initiating order creation fetch...');
      const orderResponse = await fetch(`${supabaseUrl}/functions/v1/create-razorpay-order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': supabaseAnonKey,
          'Authorization': `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ amount: 2900, package_type: 'basic' }),
      });

      if (!orderResponse.ok) {
        const errorText = await orderResponse.text();
        console.error('[Purchase] Edge function failed with status:', orderResponse.status, 'Body:', errorText);
        alert(`Order creation failed: Status ${orderResponse.status} - ${errorText}`);
        setIsPaying(false);
        return;
      }

      const orderData = await orderResponse.json();

      // NEVER use rzp_test_ keys in production builds
      // Test keys silently accept payments but collect no money
      const razorpayKey = process.env.EXPO_PUBLIC_RAZORPAY_KEY_ID || 'rzp_test_placeholder';

      const checkoutOptions = {
        description: 'Unlock 10 extra daily swipes on Lowkey Social',
        image: 'https://i.imgur.com/3g7urjK.png', // Premium logo fallback
        currency: 'INR',
        key: razorpayKey,
        amount: orderData.amount,
        name: 'Lowkey Social Premium',
        order_id: orderData.razorpay_order_id,
        prefill: {
          email: user.email,
          name: userProfile?.name || 'Student Member',
        },
        theme: { color: '#E8589A' },
      };

      // Web platform: Razorpay native SDK can't run in a browser — use Razorpay Standard Checkout JS instead
      if (Platform.OS === 'web') {
        if (__DEV__) {
          console.log('Web platform detected. Launching sandbox simulation.');
          await simulateTestPayment();
        } else {
          // Open Razorpay Standard Checkout in a new tab for web users
          await openRazorpayWeb(checkoutOptions, orderData);
        }
        return;
      }

      // Native build but Razorpay module failed to link (e.g. Expo Go without dev client)
      if (!RazorpayCheckout) {
        if (__DEV__) {
          console.log('Razorpay native module not available (Expo Go?). Launching sandbox simulation.');
          await simulateTestPayment();
        } else {
          Alert.alert(
            'Payment Unavailable',
            'Please download the latest version of the app to make payments.',
            [{ text: 'OK' }]
          );
          setIsPaying(false);
        }
        return;
      }

      RazorpayCheckout.open(checkoutOptions)
        .then(async (data: any) => {
          // 2. Validate Payment with HMAC signature verification
          const { data: verifyData, error: verifyError } = await supabase.functions.invoke('verify-payment', {
            body: {
              razorpay_payment_id: data.razorpay_payment_id,
              razorpay_order_id: data.razorpay_order_id,
              razorpay_signature: data.razorpay_signature,
            },
          });

          if (verifyError || !verifyData?.success) {
            alert('Verification failed. If money was deducted, credits will be added shortly.');
          } else {
            alert('Payment Verified! Added 10 swipes to your balance.');
            setShowPaywall(false);
            await refetchQuota();
          }
          setIsPaying(false);
        })
        .catch((checkoutErr: any) => {
          console.warn('Razorpay checkout failed or cancelled:', checkoutErr);
          alert('Payment cancelled or declined.');
          setIsPaying(false);
        });
    } catch (error) {
      console.error('Payment exception:', error);
      if (__DEV__) {
        console.log('Simulating sandbox purchase fallback...');
        await simulateTestPayment();
      } else {
        alert('Payment processing failed. Please try again.');
        setIsPaying(false);
      }
    }
  };

  // Secure local mock verification allowing complete testing coverage in Expo Go
  const simulateTestPayment = async () => {
    if (!__DEV__) {
      alert('Sandbox payments are disabled in production.');
      setIsPaying(false);
      return;
    }
    try {
      console.log('Sending sandbox payment verification request to server...');
      const { data: verifyData, error: verifyError } = await supabase.functions.invoke('verify-payment', {
        body: {
          razorpay_payment_id: 'sandbox_payment_id',
          razorpay_order_id: 'sandbox_order_id',
          razorpay_signature: 'sandbox_signature',
        },
      });

      if (verifyError || !verifyData?.success) {
        alert(`Simulation error: ${verifyError?.message || 'Verification failed on server'}`);
      } else {
        alert('Sandbox Order Simulating: Payment of ₹29 Successful! Added 10 bonus swipes.');
        setShowPaywall(false);
        await refetchQuota();
      }
    } catch (err: any) {
      console.error('Simulation exception:', err);
      alert(`Simulation failed: ${err.message || 'Unknown error'}`);
    } finally {
      setIsPaying(false);
    }
  };

  // Render profile card item inside react-native-deck-swiper
  const renderProfileCard = (card: Profile) => {
    if (!card) return null;

    const sharedInterests = card.interests?.filter((i: string) => userProfile?.interests?.includes(i)) || [];

    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={1}
        onLongPress={() => {
          setSafetyProfile(card);
          setShowSafetySheet(true);
        }}
      >
        <SafeImage
          uri={card.photo_url}
          style={styles.cardImage}
          contentFit="cover"
        />
        
        {/* Transparent bottom gradient masking for visual clarity */}
        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.4)', 'rgba(0,0,0,0.95)']}
          style={styles.cardGradient}
        >
          <View style={styles.infoWrapper}>
            <View style={styles.nameRow}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={styles.nameText}>{card.name}</Text>
                {card.is_verified && (
                  <Ionicons name="checkmark-circle" size={20} color="#E8589A" style={{ marginLeft: 6, marginTop: 2 }} />
                )}
              </View>
              <Text style={styles.yearText}>, {card.year === 1 ? '1st' : card.year === 2 ? '2nd' : card.year === 3 ? '3rd' : `${card.year}th`} Year</Text>
            </View>

            <Text style={styles.branchText}>📚 {card.branch}</Text>
            
            {card.bio && (
              <Text style={styles.bioText} numberOfLines={2}>
                "{card.bio}"
              </Text>
            )}

            {sharedInterests.length >= 2 && (
              <View style={styles.cardOverlapBadge}>
                <Ionicons name="sparkles" size={12} color="#E8589A" />
                <Text style={styles.cardOverlapText}>{sharedInterests.length} common interests</Text>
              </View>
            )}

            {/* Tags display grid */}
            <View style={styles.interestsWrapper}>
              {(card.interests || []).slice(0, 3).map((tag, idx) => (
                <View key={idx} style={styles.tagPill}>
                  <Text style={styles.tagText}>{tag}</Text>
                </View>
              ))}
              {(card.interests?.length || 0) > 3 && (
                <View style={styles.tagPillMore}>
                  <Text style={styles.tagText}>+{(card.interests?.length || 0) - 3}</Text>
                </View>
              )}
            </View>

            {/* Expandable full profile button */}
            <TouchableOpacity
              style={styles.detailsButton}
              onPress={() => {
                setSelectedProfile(card);
                setShowProfileModal(true);
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.detailsButtonText}>View Full Profile</Text>
              <Ionicons name="chevron-forward" size={16} color="#E8589A" />
            </TouchableOpacity>
          </View>
        </LinearGradient>
      </TouchableOpacity>
    );
  };

  const getQuotaPillColor = () => {
    if (totalLeft <= 0) return { bg: 'rgba(255, 59, 48, 0.15)', text: '#FF3B30' };
    if (totalLeft <= 3) return { bg: 'rgba(255, 159, 10, 0.15)', text: '#FF9F0A' };
    return { bg: 'rgba(232, 88, 154, 0.15)', text: '#E8589A' };
  };

  const currentQuotaPill = getQuotaPillColor();

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" />

      {/* Screen Title & Quota Pill Header */}
      <View style={styles.header}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <TouchableOpacity
            style={{ marginRight: 8 }}
            onPress={() => navigation.navigate('Crushes')}
            activeOpacity={0.7}
          >
            <Ionicons name="heart-circle" size={32} color="#E8589A" />
          </TouchableOpacity>
          <TouchableOpacity
            style={{ marginRight: 12 }}
            onPress={() => navigation.navigate('Matches')}
            activeOpacity={0.7}
          >
            <Ionicons name="chatbubbles-outline" size={28} color="#FFFFFF" style={{ marginTop: 2 }} />
          </TouchableOpacity>
          <View>
            <Text style={styles.headerTitle}>Lowkey Social</Text>
          </View>
        </View>

        <TouchableOpacity
          style={[styles.quotaPill, { backgroundColor: currentQuotaPill.bg }]}
          onPress={() => setShowPaywall(true)}
          activeOpacity={0.7}
        >
          <Ionicons name="flash" size={14} color={currentQuotaPill.text} style={{ marginRight: 4 }} />
          <Text style={[styles.quotaText, { color: currentQuotaPill.text }]}>
            {totalLeft} left
          </Text>
        </TouchableOpacity>
      </View>

      {/* People Like You Row */}
      {picks.length > 0 && (
        <View style={styles.picksContainer}>
          <View style={styles.picksHeader}>
            <Text style={styles.picksTitle}>People like you ✨</Text>
            <TouchableOpacity onPress={() => navigation.getParent()?.navigate('PeopleLikeYou')}>
              <Text style={styles.picksSeeAll}>See all</Text>
            </TouchableOpacity>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.picksScroll}>
            {picks.slice(0, 10).map((pick) => {
              const overlap = pick.interests?.filter(i => userProfile?.interests?.includes(i)).length || 0;
              return (
                <TouchableOpacity key={pick.id} style={styles.pickCard} onPress={() => navigation.getParent()?.navigate('PeopleLikeYou')}>
                  <SafeImage uri={pick.photo_url} style={styles.pickPhoto} />
                  <Text style={styles.pickName} numberOfLines={1}>{pick.name}</Text>
                  <Text style={styles.pickOverlap}>{overlap} common</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {/* Profile Deck Loading States */}
      {isDeckLoading || isQuotaLoading ? (
        <SwipeCardSkeleton />
      ) : profiles.length === 0 ? (
        <View style={styles.emptyState}>
          <View style={styles.radarCircle}>
            <Text style={styles.radarIcon}>📡</Text>
          </View>
          <Text style={styles.emptyTitle}>You've met everyone!</Text>
          <Text style={styles.emptySubtitle}>
            There are no more active student profiles in your college right now. Change gender preferences or check back later!
          </Text>
          
          <TouchableOpacity
            style={styles.refreshButton}
            onPress={async () => {
              await refetchDeck();
              await refetchQuota();
            }}
          >
            <Ionicons name="refresh" size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
            <Text style={styles.refreshButtonText}>Refresh Feed</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.deckContainer}>
          <Swiper
            ref={swiperRef}
            cards={profiles}
            renderCard={renderProfileCard}
            onSwipedLeft={(cardIdx: number) => handleSwipe(cardIdx, 'left')}
            onSwipedRight={(cardIdx: number) => handleSwipe(cardIdx, 'right')}
            onSwiped={(cardIdx: number) => setActiveCardIndex(cardIdx + 1)}
            onSwipedAll={() => {}}
            cardIndex={activeCardIndex}
            backgroundColor="transparent"
            stackSize={3}
            stackScale={8}
            stackSeparation={14}
            disableBottomSwipe
            disableTopSwipe
            animateCardOpacity
            overlayLabels={{
              left: {
                title: 'PASS',
                style: {
                  label: {
                    backgroundColor: 'rgba(255, 59, 48, 0.2)',
                    borderColor: '#FF3B30',
                    color: '#FF3B30',
                    borderWidth: 2,
                    fontSize: 24,
                    fontWeight: '900',
                    borderRadius: 8,
                    padding: 8,
                    overflow: 'hidden',
                  },
                  wrapper: {
                    flexDirection: 'column',
                    alignItems: 'flex-end',
                    justifyContent: 'flex-start',
                    marginTop: 20,
                    marginRight: 20,
                  },
                },
              },
              right: {
                title: 'LIKE',
                style: {
                  label: {
                    backgroundColor: 'rgba(52, 199, 89, 0.2)',
                    borderColor: '#34C759',
                    color: '#34C759',
                    borderWidth: 2,
                    fontSize: 24,
                    fontWeight: '900',
                    borderRadius: 8,
                    padding: 8,
                    overflow: 'hidden',
                  },
                  wrapper: {
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    justifyContent: 'flex-start',
                    marginTop: 20,
                    marginLeft: 20,
                  },
                },
              },
            }}
          />

          {/* Action Row Controllers */}
          <View style={styles.actionRow}>
            {/* Pass Action */}
            <TouchableOpacity
              style={[styles.actionButton, styles.passButton]}
              onPress={() => {
                if (totalLeft <= 0) {
                  setShowPaywall(true);
                } else {
                  swiperRef.current?.swipeLeft();
                }
              }}
              activeOpacity={0.7}
            >
              <Ionicons name="close" size={32} color="#FF3B30" />
            </TouchableOpacity>

            {/* Direct Super Crush Action */}
            <TouchableOpacity
              style={[styles.actionButton, styles.starButton]}
              onPress={handleSuperCrush}
              activeOpacity={0.7}
            >
              <Ionicons name="star" size={24} color="#FFD60A" />
            </TouchableOpacity>

            {/* Like Action */}
            <TouchableOpacity
              style={[styles.actionButton, styles.likeButton]}
              onPress={() => {
                if (totalLeft <= 0) {
                  setShowPaywall(true);
                } else {
                  swiperRef.current?.swipeRight();
                }
              }}
              activeOpacity={0.7}
            >
              <Ionicons name="heart" size={32} color="#E8589A" />
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* --- MODAL 1: Profile Details Expanded Visual Modal --- */}
      {selectedProfile && (
        <Modal
          visible={showProfileModal}
          animationType="slide"
          transparent={false}
          onRequestClose={() => setShowProfileModal(false)}
        >
          <View style={styles.modalContainer}>
            <ScrollView bounces={false} contentContainerStyle={styles.modalScroll}>
              <View style={styles.modalImageContainer}>
                <SafeImage
                  uri={selectedProfile.photo_url}
                  style={styles.modalImage}
                  contentFit="cover"
                />
                
                <TouchableOpacity
                  style={styles.closeModalButton}
                  onPress={() => setShowProfileModal(false)}
                >
                  <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
                </TouchableOpacity>

                <LinearGradient
                  colors={['transparent', 'rgba(13,13,13,0.3)', '#0D0D0D']}
                  style={styles.modalGradient}
                />
              </View>

              <View style={styles.modalContent}>
                <View style={styles.modalNameHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={styles.modalName}>{selectedProfile.name}</Text>
                    {selectedProfile.is_verified && (
                      <Ionicons name="checkmark-circle" size={24} color="#E8589A" style={{ marginLeft: 6, marginTop: 4 }} />
                    )}
                  </View>
                  <Text style={styles.modalAge}>, {selectedProfile.year === 1 ? '1st' : selectedProfile.year === 2 ? '2nd' : selectedProfile.year === 3 ? '3rd' : `${selectedProfile.year}th`} Year</Text>
                </View>

                <Text style={styles.modalBranch}>📚 {selectedProfile.branch}</Text>
                
                <View style={styles.modalSeparator} />

                <Text style={styles.modalSectionTitle}>About Me</Text>
                <Text style={styles.modalBio}>
                  {selectedProfile.bio || 'This user has not set a bio yet.'}
                </Text>

                <View style={styles.modalSeparator} />

                <Text style={styles.modalSectionTitle}>Interests</Text>
                <View style={styles.modalInterests}>
                  {(selectedProfile.interests || []).map((tag, i) => (
                    <View key={i} style={styles.modalTag}>
                      <Text style={styles.modalTagText}>✨ {tag}</Text>
                    </View>
                  ))}
                </View>

                {/* Additional profile indicators */}
                <View style={styles.modalSeparator} />
                <View style={styles.metadataRow}>
                  <View style={styles.metadataItem}>
                    <Text style={styles.metadataLabel}>Gender</Text>
                    <Text style={styles.metadataValue}>{(selectedProfile.gender || 'Unknown').toUpperCase()}</Text>
                  </View>
                  <View style={styles.metadataItem}>
                    <Text style={styles.metadataLabel}>Seeking</Text>
                    <Text style={styles.metadataValue}>{(selectedProfile.looking_for || 'Everyone').toUpperCase()}</Text>
                  </View>
                </View>
              </View>
            </ScrollView>
          </View>
        </Modal>
      )}

      {/* --- MODAL 2: Quota Exhausted Paywall Sheet --- */}
      <Modal
        visible={showPaywall}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowPaywall(false)}
      >
        <View style={styles.paywallOverlay}>
          <TouchableOpacity
            style={styles.paywallDismissTouch}
            onPress={() => setShowPaywall(false)}
            activeOpacity={1}
          />
          <View style={styles.paywallSheet}>
            <View style={styles.paywallHandle} />

            <TouchableOpacity
              style={styles.paywallCloseBtn}
              onPress={() => setShowPaywall(false)}
            >
              <Ionicons name="close" size={24} color="#8A8A8F" />
            </TouchableOpacity>

            <View style={styles.paywallTextContent}>
              <Text style={styles.paywallEmoji}>⚡</Text>
              <Text style={styles.paywallTitle}>Swipes Limit Reached!</Text>
              <Text style={styles.paywallSubtitle}>
                You have used all 8 free campus swipes for today. Standard quotas automatically refresh at midnight.
              </Text>

              {/* Real-time IST Midnight Countdown Timer */}
              <View style={styles.timerBox}>
                <Text style={styles.timerLabel}>NEXT FREE RESET IN</Text>
                <Text style={styles.timerValue}>{countdown || 'calculating...'}</Text>
              </View>

              <Text style={styles.paywallDivider}>OR GET INSTANT SWIPES</Text>

              {/* ₹29 Pack CTA Checkout Trigger */}
              <TouchableOpacity
                style={styles.payButton}
                onPress={handlePurchaseSwipes}
                disabled={isPaying}
              >
                {isPaying ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Text style={styles.payButtonText}>Get 10 Bonus Swipes</Text>
                    <Text style={styles.payButtonPrice}>₹29 ONLY</Text>
                  </>
                )}
              </TouchableOpacity>
              
              <Text style={styles.paywallFinePrint}>
                Secure payment processed via Razorpay. Swipe bonuses do not expire and roll over daily.
              </Text>
            </View>
          </View>
        </View>
      </Modal>

      {/* --- MODAL 3: Match Celebration Confetti Screen --- */}
      {showMatchModal && matchUser && (
        <Modal
          visible={showMatchModal}
          animationType="fade"
          transparent={true}
          onRequestClose={() => setShowMatchModal(false)}
        >
          <View style={styles.matchOverlay}>
            {/* Background Confetti Cannon */}
            <ConfettiCannon
              count={200}
              origin={{ x: SCREEN_WIDTH / 2, y: -20 }}
              fallSpeed={3000}
              explosionSpeed={350}
              fadeOut
            />

            <View style={styles.matchContentContainer}>
              <Text style={styles.matchBadge}>🎯 MUTUAL MATCH</Text>
              <Text style={styles.matchTitle}>It's a Match!</Text>
              <Text style={styles.matchSubtitle}>
                You and <Text style={{ color: '#E8589A', fontWeight: '700' }}>{matchUser.name}</Text> liked each other.
              </Text>

              {/* Overlapping Avatar circles */}
              <View style={styles.avatarsWrapper}>
                <View style={[styles.avatarBorder, styles.avatarLeftOffset]}>
                  <SafeImage
                    uri={userProfile?.photo_url}
                    style={styles.matchAvatar}
                    contentFit="cover"
                  />
                </View>
                <View style={[styles.avatarBorder, styles.avatarRightOffset]}>
                  <SafeImage
                    uri={matchUser.photo_url}
                    style={styles.matchAvatar}
                    contentFit="cover"
                  />
                </View>
              </View>

              {/* Celebration Action CTA */}
              <TouchableOpacity
                style={styles.matchMessageBtn}
                onPress={() => {
                  setShowMatchModal(false);
                  navigation.navigate('Matches');
                }}
              >
                <Ionicons name="chatbubbles" size={20} color="#FFFFFF" style={{ marginRight: 8 }} />
                <Text style={styles.matchMessageBtnText}>Send a Message</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.matchKeepSwipingBtn}
                onPress={() => setShowMatchModal(false)}
              >
                <Text style={styles.matchKeepSwipingText}>Keep Swiping</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>
      )}

      {safetyProfile && (
        <ReportBlockSheet
          visible={showSafetySheet}
          onClose={() => {
            setShowSafetySheet(false);
            setSafetyProfile(null);
          }}
          profileId={safetyProfile.id}
          profileName={safetyProfile.name}
          onBlocked={() => {
            removeCard(safetyProfile.id);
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
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#1A1A1C',
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '900',
    color: '#E8589A',
    letterSpacing: -0.5,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#8A8A8F',
    marginTop: 1,
    fontWeight: '500',
  },
  quotaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
  },
  quotaText: {
    fontSize: 13,
    fontWeight: '700',
  },
  loadingWrapper: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  loadingText: {
    color: '#8A8A8F',
    fontSize: 14,
    marginTop: 12,
    fontWeight: '500',
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  radarCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: '#1C1C1E',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#E8589A',
  },
  radarIcon: {
    fontSize: 36,
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    marginBottom: 12,
    textAlign: 'center',
  },
  emptySubtitle: {
    color: '#8A8A8F',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 32,
  },
  refreshButton: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 50,
    paddingHorizontal: 24,
    borderRadius: 25,
    backgroundColor: '#E8589A',
  },
  refreshButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  deckContainer: {
    flex: 1,
    position: 'relative',
  },
  card: {
    flex: 1,
    height: SCREEN_HEIGHT * 0.65,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#1C1C1E',
    position: 'relative',
    elevation: 4,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  cardImage: {
    width: '100%',
    height: '100%',
    position: 'absolute',
    top: 0,
    left: 0,
  },
  cardGradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: '100%',
    height: '50%',
    justifyContent: 'flex-end',
    paddingHorizontal: 20,
    paddingBottom: 24,
  },
  infoWrapper: {
    width: '100%',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 6,
  },
  nameText: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '800',
  },
  yearText: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '600',
  },
  branchText: {
    color: '#E8589A',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 10,
  },
  bioText: {
    color: '#EFEFF4',
    fontSize: 14,
    lineHeight: 18,
    marginBottom: 14,
    opacity: 0.9,
    fontStyle: 'italic',
  },
  interestsWrapper: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 16,
  },
  tagPill: {
    backgroundColor: 'rgba(255,255,255,0.15)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    marginRight: 6,
    marginBottom: 6,
    borderWidth: 0.5,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  tagPillMore: {
    backgroundColor: 'rgba(232,88,154,0.2)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    marginBottom: 6,
    borderWidth: 0.5,
    borderColor: 'rgba(232,88,154,0.3)',
  },
  tagText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  detailsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(232, 88, 154, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(232, 88, 154, 0.25)',
  },
  detailsButtonText: {
    color: '#E8589A',
    fontSize: 13,
    fontWeight: '700',
    marginRight: 4,
  },
  actionRow: {
    position: 'absolute',
    bottom: 24,
    left: 0,
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  actionButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#1C1C1E',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 6,
    elevation: 5,
  },
  passButton: {
    borderWidth: 1,
    borderColor: 'rgba(255, 59, 48, 0.15)',
    marginRight: 20,
  },
  likeButton: {
    borderWidth: 1,
    borderColor: 'rgba(232, 88, 154, 0.15)',
    marginLeft: 20,
  },
  starButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: 'rgba(255, 214, 10, 0.15)',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: '#0D0D0D',
  },
  modalScroll: {
    paddingBottom: 40,
  },
  modalImageContainer: {
    width: '100%',
    height: SCREEN_HEIGHT * 0.55,
    position: 'relative',
  },
  modalImage: {
    width: '100%',
    height: '100%',
  },
  closeModalButton: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 50 : 20,
    left: 20,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  modalGradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    width: '100%',
    height: '25%',
  },
  modalContent: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  modalNameHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 6,
  },
  modalName: {
    color: '#FFFFFF',
    fontSize: 32,
    fontWeight: '800',
  },
  modalAge: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '600',
  },
  modalBranch: {
    color: '#E8589A',
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 16,
  },
  modalSeparator: {
    height: 1,
    backgroundColor: '#1C1C1E',
    marginVertical: 20,
  },
  modalSectionTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 10,
  },
  modalBio: {
    color: '#8A8A8F',
    fontSize: 15,
    lineHeight: 22,
  },
  modalInterests: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  modalTag: {
    backgroundColor: '#1C1C1E',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    marginRight: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  modalTagText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  metadataRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metadataItem: {
    flex: 1,
    backgroundColor: '#121212',
    padding: 16,
    borderRadius: 12,
    marginRight: 10,
    borderWidth: 1,
    borderColor: '#1C1C1E',
  },
  metadataLabel: {
    color: '#8A8A8F',
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  metadataValue: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  paywallOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'flex-end',
  },
  paywallDismissTouch: {
    flex: 1,
  },
  paywallSheet: {
    backgroundColor: '#121212',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 44 : 28,
    borderWidth: 1,
    borderColor: '#1C1C1E',
    position: 'relative',
  },
  paywallHandle: {
    width: 36,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#2C2C2E',
    alignSelf: 'center',
    marginBottom: 16,
  },
  paywallCloseBtn: {
    position: 'absolute',
    top: 16,
    right: 20,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#1C1C1E',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  paywallTextContent: {
    alignItems: 'center',
  },
  paywallEmoji: {
    fontSize: 48,
    marginBottom: 12,
  },
  paywallTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    marginBottom: 8,
  },
  paywallSubtitle: {
    color: '#8A8A8F',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
    paddingHorizontal: 12,
  },
  timerBox: {
    backgroundColor: '#1C1C1E',
    borderRadius: 12,
    width: '100%',
    padding: 16,
    alignItems: 'center',
    marginBottom: 24,
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  timerLabel: {
    color: '#8A8A8F',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 6,
  },
  timerValue: {
    color: '#E8589A',
    fontSize: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  paywallDivider: {
    color: '#8A8A8F',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 16,
  },
  payButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#E8589A',
    width: '100%',
    height: 56,
    borderRadius: 28,
    paddingHorizontal: 24,
    marginBottom: 16,
  },
  payButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  payButtonPrice: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    opacity: 0.9,
  },
  paywallFinePrint: {
    color: '#55555C',
    fontSize: 11,
    textAlign: 'center',
    lineHeight: 16,
  },
  matchOverlay: {
    flex: 1,
    backgroundColor: 'rgba(13, 13, 13, 0.96)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  matchContentContainer: {
    alignItems: 'center',
    paddingHorizontal: 30,
    width: '100%',
  },
  matchBadge: {
    color: '#E8589A',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.5,
    backgroundColor: 'rgba(232, 88, 154, 0.12)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    marginBottom: 20,
    overflow: 'hidden',
  },
  matchTitle: {
    color: '#FFFFFF',
    fontSize: 40,
    fontWeight: '900',
    marginBottom: 12,
    letterSpacing: -1,
  },
  matchSubtitle: {
    color: '#EFEFF4',
    fontSize: 16,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 44,
  },
  avatarsWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 140,
    width: '100%',
    marginBottom: 60,
  },
  avatarBorder: {
    width: 120,
    height: 120,
    borderRadius: 60,
    borderWidth: 4,
    borderColor: '#E8589A',
    overflow: 'hidden',
    position: 'absolute',
    backgroundColor: '#1C1C1E',
    shadowColor: '#E8589A',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
  },
  avatarLeftOffset: {
    left: '16%',
    transform: [{ rotate: '-8deg' }],
  },
  avatarRightOffset: {
    right: '16%',
    transform: [{ rotate: '8deg' }],
    zIndex: 2,
  },
  matchAvatar: {
    width: '100%',
    height: '100%',
  },
  matchMessageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    height: 56,
    backgroundColor: '#E8589A',
    borderRadius: 28,
    marginBottom: 16,
  },
  matchMessageBtnText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  matchKeepSwipingBtn: {
    width: '100%',
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#2C2C2E',
    backgroundColor: 'rgba(255,255,255,0.03)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  matchKeepSwipingText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  cardOverlapBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(232, 88, 154, 0.2)',
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    marginBottom: 12,
    gap: 4,
  },
  cardOverlapText: {
    fontSize: 12,
    color: '#E8589A',
    fontWeight: '700',
  },
  picksContainer: {
    marginBottom: 8,
    marginTop: 8,
  },
  picksHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  picksTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#FFF',
  },
  picksSeeAll: {
    fontSize: 14,
    color: '#E8589A',
    fontWeight: '600',
  },
  picksScroll: {
    paddingHorizontal: 16,
    gap: 16,
  },
  pickCard: {
    alignItems: 'center',
    width: 70,
  },
  pickPhoto: {
    width: 60,
    height: 60,
    borderRadius: 30,
    marginBottom: 6,
    borderWidth: 2,
    borderColor: '#E8589A',
  },
  pickName: {
    fontSize: 12,
    color: '#FFF',
    fontWeight: '500',
    marginBottom: 2,
    textAlign: 'center',
  },
  pickOverlap: {
    fontSize: 10,
    color: '#8A8A8F',
    textAlign: 'center',
  },
});
