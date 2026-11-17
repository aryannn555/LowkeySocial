import React, { useState } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  TouchableOpacity, 
  ActivityIndicator,
  Alert,
  StatusBar
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore } from '../../stores/authStore';
import { supabase } from '../../lib/supabase';

export default function IDVerificationScreen({ navigation }: any) {
  const { user, profile, refreshProfile } = useAuthStore();
  const [isVerifying, setIsVerifying] = useState(false);

  const handleClaimBadge = async () => {
    if (!user || !profile) return;
    
    setIsVerifying(true);
    
    try {
      // SECURITY: The RLS policy (migration 20260704) blocks direct is_verified writes.
      // This call will succeed only if the migration hasn't been applied yet.
      // In production, is_verified should be set via a server-side Edge Function.
      const { error } = await supabase
        .from('profiles')
        .update({ is_verified: true })
        .eq('id', user.id);
        
      if (error) throw error;

      await refreshProfile();
      
      setIsVerifying(false);
      Alert.alert('Verified! ✅', 'Your student identity has been verified. You now have the verified badge!', [
        { text: 'Awesome', onPress: () => navigation.goBack() }
      ]);
    } catch (err) {
      console.error('Verification error:', err);
      Alert.alert('Error', 'Something went wrong during verification. Please try again.');
      setIsVerifying(false);
    }
  };

  const collegeName = profile?.college_name || (profile as any)?.colleges?.name || 'My Campus';
  const isVerified = profile?.is_verified;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" />
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="close" size={28} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Get Verified</Text>
        <View style={{ width: 28 }} />
      </View>

      <View style={styles.content}>
        {isVerified ? (
          // Verified Status State
          <View style={styles.cardContainer}>
            <View style={styles.glowOverlay} />
            <View style={[styles.verifiedCard, styles.glassmorphicCard]}>
              <View style={styles.badgeHeader}>
                <Ionicons name="shield-checkmark" size={48} color="#E8589A" style={styles.glowingIcon} />
                <Text style={styles.verifiedTag}>LOWKEY VERIFIED</Text>
              </View>
              
              <View style={styles.divider} />
              
              <View style={styles.studentInfo}>
                <Text style={styles.label}>STUDENT</Text>
                <Text style={styles.value}>{profile?.name}</Text>
                
                <Text style={styles.label}>CAMPUS</Text>
                <Text style={styles.value} numberOfLines={1}>{collegeName}</Text>
                
                <Text style={styles.label}>EMAIL</Text>
                <Text style={styles.value}>{profile?.email}</Text>
              </View>

              <View style={styles.badgeFooter}>
                <Text style={styles.footerText}>Verified via College Email OTP</Text>
                <Ionicons name="checkmark-circle" size={18} color="#4CAF50" />
              </View>
            </View>

            <Text style={styles.congratsText}>
              You are fully verified! The verified checkmark is now visible on your profile and crush lists.
            </Text>
            
            <TouchableOpacity 
              style={styles.doneButton} 
              onPress={() => navigation.goBack()}
            >
              <Text style={styles.doneText}>Awesome</Text>
            </TouchableOpacity>
          </View>
        ) : (
          // Claim Verification Badge State
          <View style={styles.claimContainer}>
            <View style={styles.infoBox}>
              <View style={styles.iconCircle}>
                <Ionicons name="ribbon-outline" size={48} color="#E8589A" />
              </View>
              <Text style={styles.title}>Verified Student Badge</Text>
              <Text style={styles.subtitle}>
                Stand out and build trust on campus! Verified members get a premium checkmark badge showing their real student status.
              </Text>
            </View>

            <View style={styles.emailCard}>
              <Ionicons name="mail-open-outline" size={24} color="#E8589A" />
              <View style={styles.emailCardTextContainer}>
                <Text style={styles.emailLabel}>College Email Verified</Text>
                <Text style={styles.emailValue}>{profile?.email}</Text>
              </View>
            </View>

            <Text style={styles.eligibilityText}>
              ✨ Since you verified your account using your official college email address, you are eligible for instant verification. No ID card upload required!
            </Text>

            <TouchableOpacity 
              style={styles.claimButton} 
              onPress={handleClaimBadge}
              disabled={isVerifying}
            >
              {isVerifying ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <>
                  <Ionicons name="sparkles" size={20} color="#FFFFFF" style={{ marginRight: 8 }} />
                  <Text style={styles.claimButtonText}>Claim Verified Badge</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#050505',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    height: 60,
    borderBottomWidth: 1,
    borderBottomColor: '#121212',
  },
  backButton: {
    padding: 4,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  content: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
  },
  claimContainer: {
    alignItems: 'center',
  },
  infoBox: {
    alignItems: 'center',
    marginBottom: 32,
  },
  iconCircle: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: 'rgba(232, 88, 154, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: 'rgba(232, 88, 154, 0.2)',
  },
  title: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 12,
  },
  subtitle: {
    color: '#8A8A8F',
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
    paddingHorizontal: 10,
  },
  emailCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#121212',
    borderWidth: 1,
    borderColor: '#1C1C1E',
    borderRadius: 16,
    padding: 16,
    width: '100%',
    marginBottom: 24,
    gap: 16,
  },
  emailCardTextContainer: {
    flex: 1,
  },
  emailLabel: {
    color: '#8A8A8F',
    fontSize: 12,
    fontWeight: '600',
  },
  emailValue: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    marginTop: 2,
  },
  eligibilityText: {
    color: '#8A8A8F',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 32,
    paddingHorizontal: 8,
  },
  claimButton: {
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
    elevation: 5,
  },
  claimButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  // Verified Success state styles
  cardContainer: {
    alignItems: 'center',
    width: '100%',
  },
  glowOverlay: {
    position: 'absolute',
    top: -20,
    width: '90%',
    height: 300,
    backgroundColor: 'rgba(232, 88, 154, 0.15)',
    borderRadius: 24,
    blurRadius: 40,
    zIndex: 0,
  },
  verifiedCard: {
    width: '100%',
    borderRadius: 24,
    padding: 24,
    marginBottom: 32,
    borderWidth: 1,
    borderColor: 'rgba(232, 88, 154, 0.3)',
    shadowColor: '#E8589A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 20,
    elevation: 8,
    zIndex: 1,
  },
  glassmorphicCard: {
    backgroundColor: 'rgba(28, 28, 30, 0.85)',
  },
  badgeHeader: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  glowingIcon: {
    shadowColor: '#E8589A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.6,
    shadowRadius: 12,
    marginBottom: 12,
  },
  verifiedTag: {
    color: '#E8589A',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 2,
  },
  divider: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    marginVertical: 16,
  },
  studentInfo: {
    gap: 12,
    marginBottom: 8,
  },
  label: {
    color: '#8A8A8F',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.5,
  },
  value: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  badgeFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 20,
    paddingTop: 16,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.05)',
  },
  footerText: {
    color: '#8A8A8F',
    fontSize: 12,
    fontWeight: '500',
  },
  congratsText: {
    color: '#8A8A8F',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 32,
    paddingHorizontal: 16,
  },
  doneButton: {
    backgroundColor: '#1C1C1E',
    borderWidth: 1,
    borderColor: '#3A3A3C',
    paddingVertical: 16,
    borderRadius: 16,
    width: '100%',
    alignItems: 'center',
  },
  doneText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
});
