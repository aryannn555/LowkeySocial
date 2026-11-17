import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  Modal,
  TouchableWithoutFeedback,
  FlatList,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuthStore } from '../stores/authStore';
import { supabase } from '../lib/supabase';

interface ReportBlockSheetProps {
  visible: boolean;
  onClose: () => void;
  profileId: string;
  profileName: string;
  onBlocked: () => void;
  showUnmatch?: boolean;
  onUnmatched?: () => void;
  matchId?: string;
}

const REPORT_REASONS = [
  'Spam, advertising, or scam',
  'Inappropriate, offensive, or sexual photos',
  'Harassment, bullying, or abuse',
  'Fake profile or impersonation',
  'Underage user (under 18)',
  'Other reasons',
];

export default function ReportBlockSheet({
  visible,
  onClose,
  profileId,
  profileName,
  onBlocked,
  showUnmatch = false,
  onUnmatched,
  matchId,
}: ReportBlockSheetProps) {
  const { user } = useAuthStore();
  const [view, setView] = useState<'main' | 'report-reasons'>('main');
  const [loading, setLoading] = useState(false);

  const handleUnmatch = async () => {
    if (!matchId) return;
    setLoading(true);
    try {
      const { error } = await supabase
        .from('matches')
        .delete()
        .eq('id', matchId);

      if (error) throw error;

      if (onUnmatched) {
        onUnmatched();
      }
      onClose();
    } catch (err: any) {
      console.error('Error unmatching:', err);
      Alert.alert('Error', 'Failed to unmatch. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const promptUnmatch = () => {
    Alert.alert(
      "Unmatch?",
      "This will permanently delete your conversation and remove the match. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Unmatch", style: "destructive", onPress: handleUnmatch }
      ]
    );
  };

  const handleBlock = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const { error } = await supabase.from('blocks').insert({
        blocker_id: user.id,
        blocked_id: profileId,
      });

      if (error) {
        if (error.code !== '23505') {
          throw error;
        }
      }

      Alert.alert('User Blocked', `You will no longer see ${profileName}'s profile in Lowkey Social.`, [
        {
          text: 'OK',
          onPress: () => {
            onBlocked();
            onClose();
          },
        },
      ]);
    } catch (err: any) {
      console.error('Error blocking user:', err);
      Alert.alert('Error', 'Failed to block user. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleReport = async (reason: string) => {
    if (!user) return;
    setLoading(true);
    try {
      const { error: reportError } = await supabase.from('reports').insert({
        reporter_id: user.id,
        reported_id: profileId,
        reason,
      });

      if (reportError) throw reportError;

      const { error: blockError } = await supabase.from('blocks').insert({
        blocker_id: user.id,
        blocked_id: profileId,
      });

      if (blockError && blockError.code !== '23505') {
        console.warn('Auto-block after report failed:', blockError);
      }

      Alert.alert(
        'Thank You',
        `Your safety is our priority. We have received your report and automatically blocked ${profileName} for your protection.`,
        [
          {
            text: 'Close',
            onPress: () => {
              onBlocked();
              onClose();
            },
          },
        ]
      );
    } catch (err: any) {
      console.error('Error reporting user:', err);
      Alert.alert('Error', 'Failed to submit report. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const resetAndClose = () => {
    setView('main');
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={resetAndClose}
    >
      <TouchableWithoutFeedback onPress={resetAndClose}>
        <View style={styles.overlay}>
          <TouchableWithoutFeedback>
            <View style={styles.sheet}>
              {/* Drag Handle Indicator */}
              <View style={styles.dragHandle} />

              {view === 'main' ? (
                <View style={styles.content}>
                  <Text style={styles.title}>Safety Controls</Text>
                  <Text style={styles.subtitle}>
                    Manage how you interact with <Text style={styles.profileName}>{profileName}</Text>
                  </Text>

                  {loading ? (
                    <View style={styles.loadingContainer}>
                      <ActivityIndicator size="large" color="#E8589A" />
                    </View>
                  ) : (
                    <View style={styles.buttonContainer}>
                      {/* Unmatch Option */}
                      {showUnmatch && (
                        <TouchableOpacity
                          style={styles.optionButton}
                          activeOpacity={0.8}
                          onPress={promptUnmatch}
                        >
                          <View style={[styles.iconBox, { backgroundColor: 'rgba(138, 138, 143, 0.1)' }]}>
                            <Ionicons name="heart-dislike-outline" size={24} color="#8A8A8F" />
                          </View>
                          <View style={styles.optionTextContainer}>
                            <Text style={styles.optionTitle}>Unmatch</Text>
                            <Text style={styles.optionDescription}>
                              Remove this match. Your conversation will be deleted.
                            </Text>
                          </View>
                          <Ionicons name="chevron-forward" size={20} color="#3A3A3C" />
                        </TouchableOpacity>
                      )}

                      {/* Report Option */}
                      <TouchableOpacity
                        style={styles.optionButton}
                        activeOpacity={0.8}
                        onPress={() => setView('report-reasons')}
                      >
                        <View style={[styles.iconBox, { backgroundColor: 'rgba(255, 179, 0, 0.1)' }]}>
                          <Ionicons name="warning-outline" size={24} color="#FFB300" />
                        </View>
                        <View style={styles.optionTextContainer}>
                          <Text style={styles.optionTitle}>Report Profile</Text>
                          <Text style={styles.optionDescription}>
                            Let us know if this profile is offensive, spam, or abusive.
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={20} color="#3A3A3C" />
                      </TouchableOpacity>

                      {/* Block Option */}
                      <TouchableOpacity
                        style={[styles.optionButton, { borderBottomWidth: 0 }]}
                        activeOpacity={0.8}
                        onPress={handleBlock}
                      >
                        <View style={[styles.iconBox, { backgroundColor: 'rgba(255, 59, 48, 0.1)' }]}>
                          <Ionicons name="ban-outline" size={24} color="#FF3B30" />
                        </View>
                        <View style={styles.optionTextContainer}>
                          <Text style={[styles.optionTitle, { color: '#FF3B30' }]}>Block User</Text>
                          <Text style={styles.optionDescription}>
                            You won't see them again and they won't be able to contact you.
                          </Text>
                        </View>
                        <Ionicons name="chevron-forward" size={20} color="#3A3A3C" />
                      </TouchableOpacity>
                    </View>
                  )}

                  <TouchableOpacity
                    style={styles.cancelButton}
                    onPress={resetAndClose}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.cancelButtonText}>Cancel</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.content}>
                  <View style={styles.header}>
                    <TouchableOpacity
                      onPress={() => setView('main')}
                      style={styles.backButton}
                    >
                      <Ionicons name="arrow-back" size={24} color="#FFFFFF" />
                    </TouchableOpacity>
                    <Text style={styles.title}>Report Reason</Text>
                    <View style={{ width: 24 }} />
                  </View>

                  <Text style={styles.subtitle}>
                    Select a reason to help us understand what is wrong with this profile
                  </Text>

                  {loading ? (
                    <View style={styles.loadingContainer}>
                      <ActivityIndicator size="large" color="#E8589A" />
                    </View>
                  ) : (
                    <FlatList
                      data={REPORT_REASONS}
                      keyExtractor={(item) => item}
                      contentContainerStyle={styles.reasonsList}
                      renderItem={({ item }) => (
                        <TouchableOpacity
                          style={styles.reasonItem}
                          activeOpacity={0.7}
                          onPress={() => handleReport(item)}
                        >
                          <Text style={styles.reasonText}>{item}</Text>
                          <Ionicons name="chevron-forward" size={16} color="#8A8A8F" />
                        </TouchableOpacity>
                      )}
                    />
                  )}

                  <TouchableOpacity
                    style={styles.cancelButton}
                    onPress={() => setView('main')}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.cancelButtonText}>Back</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#0D0D0D',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderColor: '#1C1C1E',
    borderBottomWidth: 0,
    paddingBottom: 34,
    paddingHorizontal: 24,
    maxHeight: '85%',
  },
  dragHandle: {
    width: 40,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#3A3A3C',
    alignSelf: 'center',
    marginVertical: 12,
  },
  content: {
    marginTop: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  backButton: {
    padding: 4,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
  },
  subtitle: {
    color: '#8A8A8F',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 24,
    lineHeight: 20,
    paddingHorizontal: 16,
  },
  profileName: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  buttonContainer: {
    backgroundColor: '#161618',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2C2C2E',
    overflow: 'hidden',
    marginBottom: 20,
  },
  optionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#2C2C2E',
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  optionTextContainer: {
    flex: 1,
  },
  optionTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 2,
  },
  optionDescription: {
    color: '#8A8A8F',
    fontSize: 12,
    lineHeight: 16,
  },
  cancelButton: {
    height: 52,
    width: '100%',
    backgroundColor: '#2C2C2E',
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 10,
  },
  cancelButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  loadingContainer: {
    height: 150,
    justifyContent: 'center',
    alignItems: 'center',
  },
  reasonsList: {
    marginBottom: 16,
  },
  reasonItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#1C1C1E',
  },
  reasonText: {
    color: '#E5E5EA',
    fontSize: 15,
    fontWeight: '500',
  },
});
