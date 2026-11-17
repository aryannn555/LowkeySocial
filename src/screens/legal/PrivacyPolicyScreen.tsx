import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  
  ScrollView,
  TouchableOpacity,
  StatusBar} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

export default function PrivacyPolicyScreen({ navigation }: any) {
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
        <Text style={styles.headerTitle}>Privacy Policy</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView 
        showsVerticalScrollIndicator={false} 
        contentContainerStyle={styles.scrollContent}
      >
        <Text style={styles.lastUpdated}>Last Updated: May 24, 2026</Text>

        <Text style={styles.intro}>
          At Lowkey Social, we take your privacy extremely seriously. This Privacy Policy explains how we collect, use, disclose, and protect your information when you use our mobile application.
        </Text>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>1. Data We Collect</Text>
          <Text style={styles.paragraph}>
            • <Text style={styles.bold}>College Email Address:</Text> We collect your college-provided email address to verify your student status. We do not use this email to spam you.
          </Text>
          <Text style={styles.paragraph}>
            • <Text style={styles.bold}>Profile Information:</Text> When you set up your profile, you provide details such as your name, gender, bio, graduation/study year, branch of study, interest tags, and profile photos.
          </Text>
          <Text style={styles.paragraph}>
            • <Text style={styles.bold}>Interactions & Swipes:</Text> We log your swipe data (likes, passes, crushes) to operate our matching algorithms and enforce daily limits.
          </Text>
          <Text style={styles.paragraph}>
            • <Text style={styles.bold}>Push Notifications:</Text> We store your device push token to send match alerts, new message notifications, and crush updates.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>2. How We Use Your Data</Text>
          <Text style={styles.paragraph}>
            • To verify your eligibility to join your specific college's exclusive ecosystem.
          </Text>
          <Text style={styles.paragraph}>
            • To display your profile name, photos, bio, study year, and interests to other verified students from your college.
          </Text>
          <Text style={styles.paragraph}>
            • To facilitate matching and secure messaging between verified students who have mutually swiped right or crushed each other.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>3. College Email Requirement</Text>
          <Text style={styles.paragraph}>
            To ensure the safety, authenticity, and exclusivity of our community, a valid and active college email domain is strictly required. Personal domains (e.g., Gmail, Yahoo, Outlook) are completely blacklisted. If your college domain is not supported, you will be placed on our verified waitlist.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>4. Your Rights & Account Deletion</Text>
          <Text style={styles.paragraph}>
            You have the absolute right to terminate your account and wipe your data at any time. By navigating to <Text style={styles.bold}>Profile &gt; Delete Account</Text>, you can permanently erase your entire profile, matches, messages, swiping logs, waitlist records, and photos from our servers. This action is immediate and completely irreversible.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>5. Contact Us</Text>
          <Text style={styles.paragraph}>
            If you have any questions or feedback regarding this Privacy Policy, please contact our support team at:
          </Text>
          <Text style={styles.contactEmail}>support@lowkey.social</Text>
        </View>
      </ScrollView>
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
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '800',
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 40,
  },
  lastUpdated: {
    color: '#8A8A8F',
    fontSize: 13,
    fontWeight: '500',
    marginBottom: 16,
  },
  intro: {
    color: '#D1D1D6',
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 24,
  },
  section: {
    marginBottom: 28,
  },
  sectionTitle: {
    color: '#E8589A',
    fontSize: 17,
    fontWeight: '700',
    marginBottom: 12,
  },
  paragraph: {
    color: '#D1D1D6',
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 8,
  },
  bold: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  contactEmail: {
    color: '#E8589A',
    fontSize: 15,
    fontWeight: '700',
    marginTop: 8,
  },
});
