import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  
  TouchableOpacity,
  FlatList,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Modal,
  ScrollView,
  StatusBar,
  Keyboard,
  Dimensions} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import { useAuthStore } from '../../stores/authStore';
import { useChat, OptimisticMessage } from '../../hooks/useChat';
import { supabase } from '../../lib/supabase';
import { Profile } from '../../types';
import { ReportBlockSheet } from '../../components';

const SCREEN_WIDTH = Platform.OS === 'web' ? 400 : Dimensions.get('window').width;

interface ChatScreenProps {
  route: {
    params: {
      matchId: string;
      partnerName: string;
    };
  };
  navigation: any;
}

interface MessageItem {
  type: 'message';
  message: OptimisticMessage;
}

interface DateSeparatorItem {
  type: 'date';
  dateString: string;
  id: string;
}

type ChatItem = MessageItem | DateSeparatorItem;

export default function ChatScreen({ route, navigation }: ChatScreenProps) {
  const { matchId, partnerName } = route.params;
  const { user } = useAuthStore();

  const [partnerProfile, setPartnerProfile] = useState<Profile | null>(null);
  const [showProfileModal, setShowProfileModal] = useState<boolean>(false);
  const [showSafetySheet, setShowSafetySheet] = useState(false);
  const [inputText, setInputText] = useState<string>('');
  const [amITyping, setAmITyping] = useState<boolean>(false);

  const typingTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const flatListRef = useRef<FlatList<ChatItem> | null>(null);

  // Real-time Chat Hook
  const {
    messages,
    isLoading,
    isFetchingMore,
    hasMore,
    isTypingPartner,
    error,
    sendMessage,
    setTypingStatus,
    loadMore,
  } = useChat(matchId);

  // 1. Fetch partner profile details
  useEffect(() => {
    const fetchPartnerProfile = async () => {
      if (!user || !matchId) return;
      try {
        const { data, error: profileError } = await supabase
          .from('matches')
          .select(`
            user1_id,
            user2_id,
            user1:profiles!user1_id (id, name, photo_url, branch, year, bio, interests, gender, looking_for, is_verified, college_id, colleges:colleges(name)),
            user2:profiles!user2_id (id, name, photo_url, branch, year, bio, interests, gender, looking_for, is_verified, college_id, colleges:colleges(name))
          `)
          .eq('id', matchId)
          .single();

        if (profileError) {
          console.error('Error fetching partner details:', profileError.message);
          return;
        }

        if (data) {
          const rawPartner: any = data.user1_id === user.id ? data.user2 : data.user1;
          if (rawPartner) {
            setPartnerProfile({
              ...rawPartner,
              college_name: rawPartner.colleges?.name || rawPartner.college_name || 'My Campus',
              interests: rawPartner.interests || [],
            } as Profile);
          }
        }
      } catch (err) {
        console.error('Exception fetching partner details:', err);
      }
    };

    fetchPartnerProfile();
  }, [user, matchId]);

  // 2. Mark messages as read
  const markMessagesAsRead = useCallback(async () => {
    if (!user || !matchId) return;
    try {
      await supabase
        .from('messages')
        .update({ read: true })
        .eq('match_id', matchId)
        .neq('sender_id', user.id)
        .eq('read', false);
    } catch (err) {
      console.error('Error marking messages as read:', err);
    }
  }, [user, matchId]);

  // Mark read when screen focuses or new messages arrive
  useFocusEffect(
    useCallback(() => {
      markMessagesAsRead();
    }, [markMessagesAsRead])
  );

  useEffect(() => {
    markMessagesAsRead();
  }, [messages, markMessagesAsRead]);

  // 3. Typing presence triggers
  const handleTextChange = (text: string) => {
    setInputText(text);

    if (!amITyping && text.trim().length > 0) {
      setAmITyping(true);
      setTypingStatus(true);
    }

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    if (text.trim().length === 0) {
      setAmITyping(false);
      setTypingStatus(false);
    } else {
      typingTimeoutRef.current = setTimeout(() => {
        setAmITyping(false);
        setTypingStatus(false);
      }, 2500);
    }
  };

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
    };
  }, []);

  // 4. Send action
  const handleSend = () => {
    const textToSend = inputText.trim();
    if (!textToSend) return;

    setInputText('');
    setAmITyping(false);
    setTypingStatus(false);
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    sendMessage(textToSend);
  };

  // Date Separator Text Resolver
  const getHeaderDateString = (dateStr: string) => {
    const date = new Date(dateStr);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    if (date.toDateString() === today.toDateString()) {
      return 'Today';
    } else if (date.toDateString() === yesterday.toDateString()) {
      return 'Yesterday';
    } else {
      return date.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
  };

  // Convert messages to flat structured array with dates inserted
  const chatItems = useMemo(() => {
    const items: ChatItem[] = [];
    if (messages.length === 0) return items;

    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      items.push({ type: 'message', message: msg });

      const currentDay = new Date(msg.created_at).toDateString();
      const nextMsg = messages[i + 1];
      const nextDay = nextMsg ? new Date(nextMsg.created_at).toDateString() : null;

      if (currentDay !== nextDay) {
        items.push({
          type: 'date',
          dateString: getHeaderDateString(msg.created_at),
          id: `date_${msg.id}`,
        });
      }
    }
    return items;
  }, [messages]);

  const formatMessageTime = (dateStr: string) => {
    const date = new Date(dateStr);
    return date.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
  };

  const renderChatItem = ({ item }: { item: ChatItem }) => {
    if (item.type === 'date') {
      return (
        <View style={styles.dateContainer}>
          <View style={styles.datePill}>
            <Text style={styles.dateText}>{item.dateString}</Text>
          </View>
        </View>
      );
    }

    const msg = item.message;
    const isMe = msg.sender_id === user?.id;

    return (
      <View style={[styles.bubbleWrapper, isMe ? styles.bubbleRight : styles.bubbleLeft]}>
        <View style={[styles.bubble, isMe ? styles.bubbleMe : styles.bubblePartner]}>
          <Text style={styles.bubbleText}>{msg.content}</Text>
          <View style={styles.bubbleMeta}>
            <Text style={styles.bubbleTime}>{formatMessageTime(msg.created_at)}</Text>
            {isMe && (
              <Ionicons
                name={msg.pending ? 'time-outline' : 'checkmark-done'}
                size={13}
                color={msg.pending ? '#8A8A8F' : msg.read ? '#E8589A' : '#8A8A8F'}
                style={{ marginLeft: 4 }}
              />
            )}
          </View>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" />

      {/* 1. Header Bar */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          activeOpacity={0.7}
        >
          <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
        </TouchableOpacity>

        {/* Clickable partner profile summary */}
        <TouchableOpacity
          style={styles.profileSummary}
          onPress={() => {
            if (partnerProfile) {
              setShowProfileModal(true);
            }
          }}
          activeOpacity={0.8}
          disabled={!partnerProfile}
        >
          <View style={styles.avatarWrapper}>
            {partnerProfile ? (
              <Image
                source={{ uri: partnerProfile.photo_url }}
                style={styles.avatar}
                contentFit="cover"
              />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <ActivityIndicator size="small" color="#E8589A" />
              </View>
            )}
          </View>
          <View style={styles.headerTitleContainer}>
            <Text style={styles.headerTitle}>{partnerProfile?.name || partnerName}</Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {partnerProfile
                ? `${partnerProfile.branch} • ${partnerProfile.year === 1 ? '1st' : partnerProfile.year === 2 ? '2nd' : partnerProfile.year === 3 ? '3rd' : `${partnerProfile.year}th`} Yr`
                : 'Loading info...'}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.infoButton}
          onPress={() => setShowSafetySheet(true)}
          activeOpacity={0.7}
        >
          <Ionicons name="ellipsis-vertical" size={24} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      {/* 2. Messages viewport */}
      <KeyboardAvoidingView
        style={styles.flexContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 0}
      >
        {isLoading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#E8589A" />
            <Text style={styles.loadingText}>Opening text channel...</Text>
          </View>
        ) : error ? (
          <View style={styles.centerContainer}>
            <Text style={styles.errorText}>{error}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={loadMore}>
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <FlatList
            ref={flatListRef}
            data={chatItems}
            renderItem={renderChatItem}
            keyExtractor={(item) => item.type === 'date' ? item.id : item.message.id}
            inverted
            contentContainerStyle={styles.chatListContainer}
            onEndReached={loadMore}
            onEndReachedThreshold={0.2}
            ListFooterComponent={
              isFetchingMore ? (
                <View style={styles.fetchingMoreContainer}>
                  <ActivityIndicator size="small" color="#E8589A" />
                </View>
              ) : null
            }
            showsVerticalScrollIndicator={false}
          />
        )}

        {/* Real-time typing subtext indicator */}
        {isTypingPartner && (
          <View style={styles.typingIndicatorContainer}>
            <View style={styles.typingBubble}>
              <View style={styles.typingDot} />
              <View style={[styles.typingDot, { marginHorizontal: 3 }]} />
              <View style={styles.typingDot} />
              <Text style={styles.typingText}>{partnerProfile?.name || 'Partner'} is typing...</Text>
            </View>
          </View>
        )}

        {/* 3. Bottom Text Input Bar */}
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.textInput}
            value={inputText}
            onChangeText={handleTextChange}
            placeholder="Type a message..."
            placeholderTextColor="#8A8A8F"
            multiline
            maxLength={1000}
            underlineColorAndroid="transparent"
          />
          <TouchableOpacity
            style={[
              styles.sendButton,
              { backgroundColor: inputText.trim() ? '#E8589A' : '#1C1C1E' },
            ]}
            onPress={handleSend}
            disabled={!inputText.trim()}
            activeOpacity={0.8}
          >
            <Ionicons
              name="send"
              size={18}
              color={inputText.trim() ? '#FFFFFF' : '#8A8A8F'}
            />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {/* --- MODAL: Expanded Visual Profile Details Sheet --- */}
      {partnerProfile && (
        <Modal
          visible={showProfileModal}
          animationType="slide"
          transparent={false}
          onRequestClose={() => setShowProfileModal(false)}
        >
          <View style={styles.modalContainer}>
            <ScrollView bounces={false} contentContainerStyle={styles.modalScroll}>
              <View style={styles.modalImageContainer}>
                <Image
                  source={{ uri: partnerProfile.photo_url }}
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
                  <Text style={styles.modalName}>{partnerProfile.name}</Text>
                  <Text style={styles.modalAge}>, {partnerProfile.year === 1 ? '1st' : partnerProfile.year === 2 ? '2nd' : partnerProfile.year === 3 ? '3rd' : `${partnerProfile.year}th`} Year</Text>
                </View>

                <Text style={styles.modalBranch}>📚 {partnerProfile.branch}</Text>
                <Text style={styles.modalCollege}>🏫 {partnerProfile.college_name}</Text>
                
                <View style={styles.modalSeparator} />

                <Text style={styles.modalSectionTitle}>About Me</Text>
                <Text style={styles.modalBio}>
                  {partnerProfile.bio || 'No bio written yet.'}
                </Text>

                <View style={styles.modalSeparator} />

                <Text style={styles.modalSectionTitle}>Interests</Text>
                <View style={styles.modalInterests}>
                  {(partnerProfile.interests || []).map((tag, i) => (
                    <View key={i} style={styles.modalTag}>
                      <Text style={styles.modalTagText}>✨ {tag}</Text>
                    </View>
                  ))}
                </View>

                <View style={styles.modalSeparator} />
                <View style={styles.metadataRow}>
                  <View style={styles.metadataItem}>
                    <Text style={styles.metadataLabel}>Gender</Text>
                    <Text style={styles.metadataValue}>{(partnerProfile.gender || 'Unknown').toUpperCase()}</Text>
                  </View>
                  <View style={styles.metadataItem}>
                    <Text style={styles.metadataLabel}>Seeking</Text>
                    <Text style={styles.metadataValue}>{(partnerProfile.looking_for || 'Everyone').toUpperCase()}</Text>
                  </View>
                </View>
              </View>
            </ScrollView>
          </View>
        </Modal>
      )}

      <ReportBlockSheet
        visible={showSafetySheet}
        onClose={() => setShowSafetySheet(false)}
        profileId={partnerProfile?.id || ''}
        profileName={partnerName}
        matchId={matchId}
        showUnmatch={true}
        onBlocked={() => {
          setShowSafetySheet(false);
          navigation.goBack();
        }}
        onUnmatched={() => {
          setShowSafetySheet(false);
          navigation.goBack();
        }}
      />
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
    backgroundColor: '#0D0D0D',
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  profileSummary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 8,
  },
  avatarWrapper: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1C1C1E',
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: '#E8589A',
  },
  avatar: {
    width: '100%',
    height: '100%',
  },
  avatarPlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitleContainer: {
    flex: 1,
    marginLeft: 10,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  headerSubtitle: {
    color: '#8A8A8F',
    fontSize: 11,
    fontWeight: '500',
    marginTop: 1,
  },
  infoButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  flexContainer: {
    flex: 1,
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
  errorText: {
    color: '#FF3B30',
    fontSize: 14,
    marginBottom: 16,
    fontWeight: '600',
    textAlign: 'center',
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
  chatListContainer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  fetchingMoreContainer: {
    paddingVertical: 12,
    alignItems: 'center',
  },
  bubbleWrapper: {
    flexDirection: 'row',
    marginBottom: 12,
    width: '100%',
  },
  bubbleLeft: {
    justifyContent: 'flex-start',
  },
  bubbleRight: {
    justifyContent: 'flex-end',
  },
  bubble: {
    maxWidth: '75%',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 1,
  },
  bubbleMe: {
    backgroundColor: '#E8589A',
    borderBottomRightRadius: 4,
  },
  bubblePartner: {
    backgroundColor: '#1C1C1E',
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  bubbleText: {
    color: '#FFFFFF',
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
  },
  bubbleMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  bubbleTime: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 9,
    fontWeight: '600',
  },
  dateContainer: {
    alignItems: 'center',
    marginVertical: 16,
  },
  datePill: {
    backgroundColor: '#1C1C1E',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  dateText: {
    color: '#8A8A8F',
    fontSize: 10,
    fontWeight: '700',
  },
  typingIndicatorContainer: {
    paddingHorizontal: 16,
    paddingBottom: 6,
    alignItems: 'flex-start',
  },
  typingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1C1C1E',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  typingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#E8589A',
  },
  typingText: {
    color: '#8A8A8F',
    fontSize: 12,
    marginLeft: 8,
    fontWeight: '500',
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#0D0D0D',
    borderTopWidth: 1,
    borderTopColor: '#1C1C1E',
  },
  textInput: {
    flex: 1,
    backgroundColor: '#1C1C1E',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 8,
    maxHeight: 100,
    color: '#FFFFFF',
    fontSize: 15,
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  sendButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Expanded Visual Profile Modal Styling
  modalContainer: {
    flex: 1,
    backgroundColor: '#0D0D0D',
  },
  modalScroll: {
    paddingBottom: 40,
  },
  modalImageContainer: {
    width: '100%',
    height: SCREEN_WIDTH * 1.2,
    position: 'relative',
    backgroundColor: '#1C1C1E',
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
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  modalGradient: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 120,
  },
  modalContent: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  modalNameHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    marginBottom: 8,
  },
  modalName: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '800',
  },
  modalAge: {
    color: '#8A8A8F',
    fontSize: 22,
    fontWeight: '600',
  },
  modalBranch: {
    color: '#E8589A',
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 6,
  },
  modalCollege: {
    color: '#8A8A8F',
    fontSize: 14,
    fontWeight: '500',
  },
  modalSeparator: {
    height: 1,
    backgroundColor: '#1C1C1E',
    marginVertical: 20,
  },
  modalSectionTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 10,
  },
  modalBio: {
    color: '#D1D1D6',
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
  },
  modalInterests: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -4,
  },
  modalTag: {
    backgroundColor: 'rgba(232, 88, 154, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(232, 88, 154, 0.3)',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginHorizontal: 4,
    marginVertical: 4,
  },
  modalTagText: {
    color: '#E8589A',
    fontSize: 13,
    fontWeight: '600',
  },
  metadataRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metadataItem: {
    width: '48%',
    backgroundColor: '#121212',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#1C1C1E',
  },
  metadataLabel: {
    color: '#8A8A8F',
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 4,
  },
  metadataValue: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
});
