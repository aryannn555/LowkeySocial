import React, { useState, useEffect } from 'react';
import { Platform } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import SwipeScreen from '../screens/main/SwipeScreen';
import CrushScreen from '../screens/main/CrushScreen';
import MatchesScreen from '../screens/main/MatchesScreen';
import ProfileScreen from '../screens/main/ProfileScreen';
import PeopleLikeYouScreen from '../screens/main/PeopleLikeYouScreen';
import { useAuthStore } from '../stores/authStore';
import { supabase } from '../lib/supabase';

export type MainTabsParamList = {
  Discover: undefined;
  PeopleLikeYou: undefined;
  Crushes: undefined;
  Matches: undefined;
  Profile: undefined;
};

const Tab = createBottomTabNavigator<MainTabsParamList>();

export default function MainTabs() {
  const { user } = useAuthStore();
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    if (!user) return;

    // Fetch initial count of unread messages sent by others
    const fetchInitialUnread = async () => {
      try {
        const { count, error } = await supabase
          .from('messages')
          .select('id', { count: 'exact', head: true })
          .neq('sender_id', user.id)
          .eq('read', false);

        if (!error && count !== null) {
          setUnreadCount(count);
        }
      } catch (err) {
        console.error('Error fetching initial unread messages:', err);
      }
    };

    fetchInitialUnread();

    // Subscribe to messages changes to update tab bar badge reactively
    const messageChannel = supabase
      .channel('unread_tab_messages')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
        },
        () => {
          fetchInitialUnread();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(messageChannel);
    };
  }, [user]);

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: '#E8589A',
        tabBarInactiveTintColor: '#8A8A8F',
        tabBarStyle: {
          backgroundColor: '#0D0D0D',
          borderTopWidth: 0,
          elevation: 0,
          shadowOpacity: 0,
          height: Platform.OS === 'ios' ? 88 : 64,
          paddingBottom: Platform.OS === 'ios' ? 30 : 12,
          paddingTop: 10,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
        },
        tabBarIcon: ({ color, focused, size }) => {
          let iconName: keyof typeof Ionicons.glyphMap;

          switch (route.name) {
            case 'Discover':
              iconName = focused ? 'albums' : 'albums-outline';
              break;
            case 'PeopleLikeYou':
              iconName = focused ? 'sparkles' : 'sparkles-outline';
              break;
            case 'Crushes':
              iconName = focused ? 'heart' : 'heart-outline';
              break;
            case 'Matches':
              iconName = focused ? 'chatbubble' : 'chatbubble-outline';
              break;
            case 'Profile':
              iconName = focused ? 'person' : 'person-outline';
              break;
            default:
              iconName = 'help-circle-outline';
          }

          return <Ionicons name={iconName} size={22} color={color} />;
        },
      })}
    >
      <Tab.Screen name="Discover" component={SwipeScreen} />
      <Tab.Screen
        name="PeopleLikeYou"
        component={PeopleLikeYouScreen}
        options={{
          tabBarLabel: 'Picks',
        }}
      />
      <Tab.Screen name="Crushes" component={CrushScreen} />
      <Tab.Screen
        name="Matches"
        component={MatchesScreen}
        options={{
          tabBarBadge: unreadCount > 0 ? '' : undefined,
          tabBarBadgeStyle: {
            backgroundColor: '#FF453A',
            minWidth: 8,
            height: 8,
            borderRadius: 4,
            marginTop: Platform.OS === 'ios' ? 2 : 4,
          },
        }}
      />
      <Tab.Screen name="Profile" component={ProfileScreen} />
    </Tab.Navigator>
  );
}
