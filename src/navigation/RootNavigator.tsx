import React, { useEffect } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { useAuthStore } from '../stores/authStore';
import AuthStack from './AuthStack';
import MainTabs from './MainTabs';
import ProfileSetupScreen from '../screens/profile/ProfileSetupScreen';
import ChatScreen from '../screens/chat/ChatScreen';
import PrivacyPolicyScreen from '../screens/legal/PrivacyPolicyScreen';
import TermsOfServiceScreen from '../screens/legal/TermsOfServiceScreen';
import CinematicRevealScreen from '../screens/main/CinematicRevealScreen';
import IDVerificationScreen from '../screens/settings/IDVerificationScreen';
import { navigationRef } from './navigationRef';
import { registerForPushNotificationsAsync, setupNotificationListeners } from '../lib/notifications';

// Param lists for type-safety
export type ProfileSetupStackParamList = {
  ProfileSetup: { collegeId?: string | null };
};

export type MainStackParamList = {
  MainTabs: undefined;
  Chat: { matchId: string; partnerName: string };
  PrivacyPolicy: undefined;
  TermsOfService: undefined;
  CinematicReveal: { crushId: string };
  IDVerification: undefined;
};

const ProfileSetupStack = createStackNavigator<ProfileSetupStackParamList>();
const MainStack = createStackNavigator<MainStackParamList>();

function ProfileSetupStackNavigator() {
  return (
    <ProfileSetupStack.Navigator
      screenOptions={{
        headerShown: false,
        cardStyle: { backgroundColor: '#0D0D0D' },
      }}
    >
      <ProfileSetupStack.Screen name="ProfileSetup" component={ProfileSetupScreen} />
    </ProfileSetupStack.Navigator>
  );
}

function MainStackNavigator() {
  return (
    <MainStack.Navigator
      screenOptions={{
        headerShown: false,
        cardStyle: { backgroundColor: '#0D0D0D' },
      }}
    >
      <MainStack.Screen name="MainTabs" component={MainTabs} />
      <MainStack.Screen name="Chat" component={ChatScreen} />
      <MainStack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} />
      <MainStack.Screen name="TermsOfService" component={TermsOfServiceScreen} />
      <MainStack.Screen 
        name="CinematicReveal" 
        component={CinematicRevealScreen} 
        options={{ presentation: 'modal' }}
      />
      <MainStack.Screen 
        name="IDVerification" 
        component={IDVerificationScreen} 
        options={{ presentation: 'modal' }}
      />
    </MainStack.Navigator>
  );
}

export default function RootNavigator() {
  const { isAuthenticated, profile, isLoading } = useAuthStore();

  // Listen to background push notification tap events
  useEffect(() => {
    const unsubscribe = setupNotificationListeners();
    return () => unsubscribe();
  }, []);

  // Request notifications permission and sync Expo token on active session
  useEffect(() => {
    if (isAuthenticated && profile?.id) {
      registerForPushNotificationsAsync(profile.id);
    }
  }, [isAuthenticated, profile?.id]);

  if (isLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#E8589A" />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef}>
      {!isAuthenticated ? (
        <AuthStack />
      ) : !profile?.is_profile_complete ? (
        <ProfileSetupStackNavigator />
      ) : (
        <MainStackNavigator />
      )}
    </NavigationContainer>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    backgroundColor: '#0D0D0D',
    justifyContent: 'center',
    alignItems: 'center',
  },
});
