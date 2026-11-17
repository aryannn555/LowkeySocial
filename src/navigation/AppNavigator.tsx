import React from 'react';
import { createStackNavigator } from '@react-navigation/stack';
import { NavigationContainer } from '@react-navigation/native';
import { 
  SplashScreen, 
  OnboardingScreen, 
  SignupScreen, 
  OTPScreen,
  ProfileSetupScreen,
  SwipeScreen,
  CrushScreen,
  MatchesScreen,
  ChatScreen,
  CinematicRevealScreen,
  IDVerificationScreen
} from '../screens';

export type RootStackParamList = {
  Splash: undefined;
  Onboarding: undefined;
  Signup: undefined;
  OTP: { email: string; collegeId: string | null };
  ProfileSetup: { collegeId: string | null };
  MainTabs: undefined;
  Crush: undefined;
  Matches: undefined;
  Chat: { matchId: string; partnerName: string };
  CinematicReveal: { crushId: string };
  IDVerification: undefined;
};

const Stack = createStackNavigator<RootStackParamList>();

export default function AppNavigator() {
  return (
    <NavigationContainer>
      <Stack.Navigator
        initialRouteName="Splash"
        screenOptions={{
          headerShown: false,
          cardStyle: { backgroundColor: '#0D0D0D' },
          gestureEnabled: false, // Safe control locks for onboarding flow transitions
        }}
      >
        <Stack.Screen name="Splash" component={SplashScreen} />
        <Stack.Screen name="Onboarding" component={OnboardingScreen} />
        <Stack.Screen name="Signup" component={SignupScreen} />
        <Stack.Screen name="OTP" component={OTPScreen} />
        <Stack.Screen name="ProfileSetup" component={ProfileSetupScreen} />
        <Stack.Screen name="MainTabs" component={SwipeScreen} />
        <Stack.Screen name="Crush" component={CrushScreen} />
        <Stack.Screen name="Matches" component={MatchesScreen} />
        <Stack.Screen name="Chat" component={ChatScreen} />
        <Stack.Screen 
          name="CinematicReveal" 
          component={CinematicRevealScreen} 
          options={{ presentation: 'modal' }}
        />
        <Stack.Screen 
          name="IDVerification" 
          component={IDVerificationScreen} 
          options={{ presentation: 'modal' }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
