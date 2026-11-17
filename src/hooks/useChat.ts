import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../stores/authStore';
import { Message } from '../types';

export interface OptimisticMessage extends Message {
  pending?: boolean;
}

export function useChat(matchId: string) {
  const { user } = useAuthStore();
  const [messages, setMessages] = useState<OptimisticMessage[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isFetchingMore, setIsFetchingMore] = useState<boolean>(false);
  const [hasMore, setHasMore] = useState<boolean>(true);
  const [isTypingPartner, setIsTypingPartner] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Keep references to prevent duplicate load operations or stale state closures
  const offsetRef = useRef<number>(0);
  const presenceChannelRef = useRef<any>(null);
  const subscriptionRef = useRef<any>(null);
  const pendingRef = useRef<Record<string, { content: string, sender_id: string }>>({});

  // Load message page
  const loadMessages = useCallback(async (startOffset = 0, limit = 30) => {
    try {
      const { data, error: fetchError } = await supabase
        .from('messages')
        .select('id, match_id, sender_id, content, read, created_at')
        .eq('match_id', matchId)
        .order('created_at', { ascending: false })
        .range(startOffset, startOffset + limit - 1);

      if (fetchError) {
        console.error('Error fetching messages page:', fetchError.message);
        setError('Failed to load message history.');
        return [];
      }

      return data || [];
    } catch (err) {
      console.error('Exception fetching messages page:', err);
      setError('An unexpected error occurred loading messages.');
      return [];
    }
  }, [matchId]);

  // Initial load
  const loadInitialMessages = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    offsetRef.current = 0;
    setHasMore(true);

    const data = await loadMessages(0, 30);
    setMessages(data);
    offsetRef.current = data.length;

    if (data.length < 30) {
      setHasMore(false);
    }
    setIsLoading(false);
  }, [loadMessages]);

  // Scroll pagination (load more older messages)
  const loadMoreMessages = useCallback(async () => {
    if (isFetchingMore || !hasMore) return;
    setIsFetchingMore(true);

    const startOffset = offsetRef.current;
    const data = await loadMessages(startOffset, 30);

    if (data.length > 0) {
      setMessages((prev) => [...prev, ...data]);
      offsetRef.current += data.length;
      if (data.length < 30) {
        setHasMore(false);
      }
    } else {
      setHasMore(false);
    }
    setIsFetchingMore(false);
  }, [isFetchingMore, hasMore, loadMessages]);

  // Send message with optimistic update
  const sendMessage = useCallback(async (content: string) => {
    if (!user || !content.trim()) return;

    const tempId = `optimistic_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const optimisticMsg: OptimisticMessage = {
      id: tempId,
      match_id: matchId,
      sender_id: user.id,
      content: content.trim(),
      read: false,
      created_at: new Date().toISOString(),
      pending: true,
    };

    // Prepend locally for immediate instant user feedback
    setMessages((prev) => [optimisticMsg, ...prev]);
    offsetRef.current += 1;

    // Track in pendingRef to enable precise realtime PostgreSQL insertion matching
    pendingRef.current[tempId] = { content: content.trim(), sender_id: user.id };

    try {
      const { data, error: sendError } = await supabase
        .from('messages')
        .insert({
          match_id: matchId,
          sender_id: user.id,
          content: content.trim(),
          read: false,
        })
        .select()
        .single();

      if (sendError) {
        console.error('Error inserting message in DB:', sendError.message);
        // Remove from pendingRef
        delete pendingRef.current[tempId];
        // Remove the optimistic message if DB fails
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        offsetRef.current -= 1;
        Alert.alert('Send Error', 'Failed to deliver message.');
        return;
      }

      if (data) {
        // Remove from pendingRef
        delete pendingRef.current[tempId];
        // Swap out the optimistic message for the real confirmed database row
        setMessages((prev) =>
          prev.map((m) => (m.id === tempId ? { ...data, pending: false } : m))
        );
      }
    } catch (err) {
      console.error('Exception sending message:', err);
      delete pendingRef.current[tempId];
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      offsetRef.current -= 1;
    }
  }, [user, matchId]);

  // Set typing presence status
  const setTypingStatus = useCallback(async (isTyping: boolean) => {
    if (!user || !presenceChannelRef.current) return;
    try {
      await presenceChannelRef.current.track({
        user_id: user.id,
        typing: isTyping,
      });
    } catch (err) {
      console.warn('Presence track error:', err);
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;

    // Prevent duplicate active subscriptions
    if (subscriptionRef.current) {
      supabase.removeChannel(subscriptionRef.current);
    }

    loadInitialMessages();

    // 1. Setup realtime postgres subscription for messages in this matchId
    const messageChannel = supabase
      .channel(`chat_messages_${matchId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `match_id=eq.${matchId}`,
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const newMsg = payload.new as Message;
            
            setMessages((prev) => {
              // Strict duplicate-check based on actual database message ID
              const alreadyExists = prev.some((m) => m.id === newMsg.id);
              if (alreadyExists) return prev;

              // Scan pendingRef to match and replace optimistic placeholder with true record
              const pendingEntry = Object.entries(pendingRef.current).find(
                ([, v]) => v.content === newMsg.content && v.sender_id === newMsg.sender_id
              );

              if (pendingEntry) {
                const tempId = pendingEntry[0];
                delete pendingRef.current[tempId];
                return prev.map((m) => (m.id === tempId ? { ...newMsg, pending: false } : m));
              }

              // Prepend new incoming message from the other person
              offsetRef.current += 1;
              return [newMsg, ...prev];
            });
          } else if (payload.eventType === 'UPDATE') {
            const updatedMsg = payload.new as Message;
            setMessages((prev) =>
              prev.map((m) => (m.id === updatedMsg.id ? updatedMsg : m))
            );
          }
        }
      )
      .subscribe();

    subscriptionRef.current = messageChannel;

    // 2. Setup realtime presence tracking for typing indicator
    const presenceChannel = supabase.channel(`presence:match_${matchId}`);
    presenceChannelRef.current = presenceChannel;

    presenceChannel
      .on('presence', { event: 'sync' }, () => {
        const state = presenceChannel.presenceState();
        // Check if any peer (other user) is currently typing
        const typingUsers = Object.values(state)
          .flat()
          .filter((u: any) => u.user_id !== user.id && u.typing === true);

        setIsTypingPartner(typingUsers.length > 0);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await presenceChannel.track({
            user_id: user.id,
            typing: false,
          });
        }
      });

    return () => {
      if (subscriptionRef.current) {
        supabase.removeChannel(subscriptionRef.current);
        subscriptionRef.current = null;
      }
      supabase.removeChannel(presenceChannel);
      presenceChannelRef.current = null;
    };
  }, [user, matchId]); // Correctly re-runs only on user or matchId changes

  return {
    messages,
    isLoading,
    isFetchingMore,
    hasMore,
    isTypingPartner,
    error,
    sendMessage,
    setTypingStatus,
    loadMore: loadMoreMessages,
    refetch: loadInitialMessages,
  };
}

// Minimal helper to trigger alert if React Native Alert is not imported globally
const Alert = {
  alert: (title: string, message: string) => {
    if (typeof alert !== 'undefined') {
      alert(`${title}\n\n${message}`);
    } else {
      console.log(`Alert: ${title} - ${message}`);
    }
  },
};
