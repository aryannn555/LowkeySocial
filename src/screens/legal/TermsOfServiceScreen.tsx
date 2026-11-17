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

export default function TermsOfServiceScreen({ navigation }: any) {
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
        <Text style={styles.headerTitle}>Terms of Service</Text>
        <View style={{ width: 44 }} />
      </View>

      <ScrollView 
        showsVerticalScrollIndicator={false} 
        contentContainerStyle={styles.scrollContent}
      >
        <Text style={styles.lastUpdated}>Last Updated: May 24, 2026</Text>

        <Text style={styles.intro}>
          Please read these Terms of Service ("Terms") carefully before using the Lowkey Social mobile application. By accessing or using our services, you agree to be bound by these Terms.
        </Text>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>1. Age Requirement</Text>
          <Text style={styles.paragraph}>
            You must be at least <Text style={styles.bold}>18 years of age</Text> to create an account on Lowkey Social and use our platform. By signing up and using the app, you warrant and represent that you are at least 18 years old.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>2. Acceptable Use & Authenticity</Text>
          <Text style={styles.paragraph}>
            • You must provide accurate, complete, and authentic information about yourself during registration and profile creation.
          </Text>
          <Text style={styles.paragraph}>
            • You are strictly prohibited from impersonating any other student, using dummy accounts, or uploading photos that are not of yourself.
          </Text>
          <Text style={styles.paragraph}>
            • The platform must only be used for authentic peer connections, matching, and messaging. Crawling, scraping, or spamming is strictly forbidden.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>3. No Harassment & Safety Policy</Text>
          <Text style={styles.paragraph}>
            Lowkey Social has a <Text style={styles.bold}>zero-tolerance policy</Text> for harassment, hate speech, bullying, stalking, and abusive behavior of any kind.
          </Text>
          <Text style={styles.paragraph}>
            If another student is violating these guidelines, you can instantly report or block them by long-pressing their card on the Matches screen or tapping the Safety Shield inside the Chat screen.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>4. Content Guidelines</Text>
          <Text style={styles.paragraph}>
            You are entirely responsible for the content you upload, including photos, bios, and messages. You agree not to post any content that is offensive, sexually explicit, graphic, threatening, or violates intellectual property rights.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>5. Account Termination & Bans</Text>
          <Text style={styles.paragraph}>
            We reserve the absolute right to suspend, lock, or permanently ban your account if you violate any of these Terms. Additionally, self-restoration of banned profiles via RLS or direct manipulation is blocked. Once banned, your decision is final and non-negotiable to maintain community safety.
          </Text>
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
});
