import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  StatusBar} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system';
import { decode } from 'base64-arraybuffer';
import { useAuthStore } from '../../stores/authStore';
import { supabase } from '../../lib/supabase';

const INTEREST_TAGS = [
  'Coding', 'Music', 'Gaming', 'Gym', 'Cricket', 
  'Football', 'Movies', 'Travel', 'Art', 'Photography', 
  'Reading', 'Dance', 'Cooking', 'Anime', 'Startups', 
  'Coffee', 'Memes', 'Singing', 'Badminton', 'Chess'
];

export default function ProfileScreen({ navigation }: any) {
  const { user, profile, refreshProfile, signOut } = useAuthStore();
  
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [gender, setGender] = useState<'male' | 'female' | 'other'>('other');
  const [lookingFor, setLookingFor] = useState<'male' | 'female' | 'everyone'>('everyone');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  
  const [customTags, setCustomTags] = useState<string[]>([]);
  const [showCustomInterestInput, setShowCustomInterestInput] = useState(false);
  const [newCustomInterest, setNewCustomInterest] = useState('');
  
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (profile) {
      setName(profile.name || '');
      setBio(profile.bio || '');
      const savedInterests = profile.interests || [];
      setSelectedInterests(savedInterests);
      setGender(profile.gender || 'other');
      setLookingFor(profile.looking_for || 'everyone');
      setPhotoUrl(profile.photo_url || null);
      
      const custom = savedInterests.filter(tag => !INTEREST_TAGS.includes(tag));
      setCustomTags(custom);
    }
  }, [profile]);

  const handleCancelEdit = () => {
    if (profile) {
      setName(profile.name || '');
      setBio(profile.bio || '');
      const savedInterests = profile.interests || [];
      setSelectedInterests(savedInterests);
      setGender(profile.gender || 'other');
      setLookingFor(profile.looking_for || 'everyone');
      setPhotoUrl(profile.photo_url || null);

      const custom = savedInterests.filter(tag => !INTEREST_TAGS.includes(tag));
      setCustomTags(custom);
      setShowCustomInterestInput(false);
      setNewCustomInterest('');
    }
    setIsEditing(false);
  };

  useEffect(() => {
    if (!navigation) return;

    const unsubscribe = navigation.addListener('beforeRemove', (e: any) => {
      if (!isEditing) {
        return;
      }

      // Prevent the default screen exit behavior
      e.preventDefault();

      // Cancel edit mode and restore original values
      handleCancelEdit();
    });

    return unsubscribe;
  }, [navigation, isEditing, profile]);

  const handlePickImage = async () => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Please grant library permissions to upload photos.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const localUri = result.assets[0].uri;
        
        // Compress and scale photo on-device before uploading to Supabase
        const manipulated = await ImageManipulator.manipulateAsync(
          localUri,
          [{ resize: { width: 800, height: 800 } }],
          { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG }
        );
        
        await handleUploadImage(manipulated.uri);
      }
    } catch (err) {
      console.error('Image picker error:', err);
      Alert.alert('Error', 'Failed to pick image.');
    }
  };

  const handleUploadImage = async (uri: string) => {
    if (!user) {
      console.error('[Upload Edit] No user found');
      return;
    }
    setIsUploading(true);

    console.log('[Upload Edit] Starting upload for user:', user.id);
    console.log('[Upload Edit] Target URI:', uri);

    try {
      // Step 1: Read local file as Base64 and decode to binary ArrayBuffer
      console.log('[Upload Edit] Step 1: Reading file as base64...');
      const base64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      console.log('[Upload Edit] File read. Decoding to ArrayBuffer...');
      const arrayBuffer = decode(base64);
      console.log('[Upload Edit] ArrayBuffer ready! Byte length:', arrayBuffer.byteLength);

      // Step 2: Get the current user JWT access token directly from the Zustand memory cache
      console.log('[Upload Edit] Step 2: Fetching session token from Zustand memory cache...');
      const accessToken = useAuthStore.getState().session?.access_token;

      if (!accessToken) {
        console.error('[Upload Edit] Failed to retrieve session token from Zustand memory cache.');
        Alert.alert('Session Error', 'Could not retrieve your active session in memory. Please try logging in again.');
        setIsUploading(false);
        return;
      }

      console.log('[Upload Edit] Session token successfully resolved from memory.');

      // Step 3: Upload directly to the Supabase Storage REST API via native fetch.
      // supabase.storage.upload() deadlocks in React Native on binary ArrayBuffer data.
      const fileExt = uri.split('.').pop() || 'jpg';
      const filePath = `${user.id}/${Date.now()}.${fileExt}`;
      const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
      const uploadUrl = `${supabaseUrl}/storage/v1/object/profile-photos/${filePath}`;

      console.log('[Upload Edit] Step 3: Uploading via direct REST API to:', uploadUrl);

      const uploadResponse = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'image/jpeg',
          'x-upsert': 'true',
        },
        body: arrayBuffer,
      });

      console.log('[Upload Edit] Upload response status:', uploadResponse.status);

      if (!uploadResponse.ok) {
        const errorBody = await uploadResponse.text();
        console.error('[Upload Edit] REST API upload failed. Status:', uploadResponse.status, 'Body:', errorBody);
        Alert.alert('Upload Failed', `Server returned ${uploadResponse.status}: ${errorBody}`);
        setIsUploading(false);
        return;
      }

      console.log('[Upload Edit] Upload succeeded! Getting public URL...');

      // Step 4: Retrieve the public URL
      const { data: { publicUrl } } = supabase.storage
        .from('profile-photos')
        .getPublicUrl(filePath);

      console.log('[Upload Edit] Public URL ready:', publicUrl);
      setPhotoUrl(publicUrl);
      setIsUploading(false);
    } catch (err: any) {
      console.error('[Upload Edit] Upload Exception:', err);
      Alert.alert('Network Error', err?.message || 'Failed to upload photo.');
      setIsUploading(false);
    }
  };


  const handleInterestSelect = (tag: string) => {
    setSelectedInterests((prev) => {
      if (prev.includes(tag)) {
        return prev.filter((i) => i !== tag);
      } else {
        if (prev.length >= 10) {
          Alert.alert('Limit Reached', 'You can select up to 10 interests.');
          return prev;
        }
        return [...prev, tag];
      }
    });
  };

  const handleAddCustomInterest = () => {
    const trimmed = newCustomInterest.trim();
    if (!trimmed) return;
    
    // Capitalize first letter of each word (e.g. video games -> Video Games)
    const formatted = trimmed.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
    
    if (selectedInterests.includes(formatted) || INTEREST_TAGS.includes(formatted) || customTags.includes(formatted)) {
      Alert.alert('Duplicate', 'This interest already exists.');
      return;
    }
    
    if (selectedInterests.length >= 10) {
      Alert.alert('Limit Reached', 'You can select up to 10 interests.');
      return;
    }
    
    setCustomTags(prev => [...prev, formatted]);
    setSelectedInterests(prev => [...prev, formatted]);
    setNewCustomInterest('');
    setShowCustomInterestInput(false);
  };

  const handleSaveProfile = async () => {
    if (!user) return;
    
    // Sanitize name: strip special characters and trim
    const sanitizedName = name.replace(/[^a-zA-Z0-9\s-]/g, '').trim();
    setName(sanitizedName);
    
    if (!sanitizedName) {
      Alert.alert('Incomplete Profile', 'Please enter your name.');
      return;
    }
    if (sanitizedName.length > 50) {
      Alert.alert('Limit Reached', 'Name cannot exceed 50 characters.');
      return;
    }

    const trimmedBio = bio.trim();
    setBio(trimmedBio);
    if (!trimmedBio) {
      Alert.alert('Incomplete Profile', 'Bio cannot be blank.');
      return;
    }
    if (trimmedBio.length < 10) {
      Alert.alert('Incomplete Profile', 'Bio should be at least 10 characters long.');
      return;
    }
    if (trimmedBio.length > 150) {
      Alert.alert('Limit Reached', 'Bio cannot exceed 150 characters.');
      return;
    }

    if (selectedInterests.length < 3) {
      Alert.alert('Incomplete Interests', 'Please select at least 3 interests.');
      return;
    }

    setIsSaving(true);
    try {
      const accessToken = useAuthStore.getState().session?.access_token;
      const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
      const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

      if (!accessToken || !supabaseUrl || !supabaseAnonKey) {
        throw new Error('Missing authentication configuration or active session.');
      }

      console.log('[ProfileScreen] Saving user profile directly via REST UPSERT...');
      const response = await fetch(`${supabaseUrl}/rest/v1/profiles`, {
        method: 'POST',
        headers: {
          'apikey': supabaseAnonKey,
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'Prefer': 'resolution=merge-duplicates',
        },
        body: JSON.stringify({
          id: user.id,
          email: user.email?.trim().toLowerCase() || profile?.email || '',
          name: sanitizedName,
          college_id: profile?.college_id,
          branch: profile?.branch,
          year: profile?.year,
          bio: trimmedBio,
          interests: selectedInterests,
          gender,
          looking_for: lookingFor,
          photo_url: photoUrl,
          is_profile_complete: true,
          is_active: true,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('[ProfileScreen] Direct PostgREST PATCH failed. Status:', response.status, 'Body:', errorText);
        throw new Error(`Profile save failed with status ${response.status}`);
      }

      console.log('[ProfileScreen] Save succeeded. Syncing store...');
      await refreshProfile();
      Alert.alert('Success', 'Profile saved successfully!');
      setIsEditing(false);
    } catch (err: any) {
      console.error('Save Exception:', err);
      Alert.alert('Error', err?.message || 'Connection failed. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteAccount = async () => {
    // Step 1 — confirm with two alerts (double confirmation)
    Alert.alert(
      'Delete Account',
      'This will permanently delete your profile, matches, messages, and all data. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Continue', style: 'destructive', onPress: confirmDelete }
      ]
    );
  };

  const confirmDelete = () => {
    Alert.alert(
      'Are you absolutely sure?',
      'Your account will be gone forever. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete Forever', style: 'destructive', onPress: executeDelete }
      ]
    );
  };

  const executeDelete = async () => {
    setIsDeleting(true);
    try {
      // Call a new edge function that handles full deletion
      const { error } = await supabase.functions.invoke('delete-account', {});
      if (error) throw error;
      await signOut();
      // AuthStore will redirect to login automatically
    } catch (err) {
      console.error('Delete account failed:', err);
      Alert.alert('Error', 'Failed to delete account. Please try again.');
    } finally {
      setIsDeleting(false);
    }
  };

  const estimatedAge = profile?.year ? 17 + profile.year : 20;

  const renderPreview = () => {
    return (
      <View style={styles.previewContainer}>
        {/* Profile Card View */}
        <View style={styles.previewCard}>
          {photoUrl ? (
            <Image source={{ uri: photoUrl }} style={styles.previewAvatar} contentFit="cover" />
          ) : (
            <View style={[styles.previewAvatar, styles.previewAvatarPlaceholder]}>
              <Ionicons name="person" size={60} color="#3A3A3C" />
            </View>
          )}
          
          <View style={styles.previewTextOverlay}>
            <View style={styles.previewNameRow}>
              <Text style={styles.previewName}>{name || 'Student'}</Text>
              <Text style={styles.previewAge}>, {estimatedAge}</Text>
              {profile?.is_verified && (
                <View style={styles.verifiedBadge}>
                  <Ionicons name="checkmark-circle" size={14} color="#E8589A" style={{ marginRight: 2 }} />
                  <Text style={styles.verifiedBadgeText}>VERIFIED</Text>
                </View>
              )}
            </View>
            <Text style={styles.previewSubtext}>
              {(profile?.branch || 'General').toUpperCase()} • {profile?.year ? `${profile.year === 1 ? '1st' : profile.year === 2 ? '2nd' : profile.year === 3 ? '3rd' : `${profile.year}th`} Year` : 'Student'}
            </Text>
          </View>
        </View>

        {/* Campus Location */}
        <View style={styles.previewSection}>
          <View style={styles.previewCampusRow}>
            <Ionicons name="location" size={18} color="#E8589A" />
            <Text style={styles.previewCampusText}>{profile?.college_name || 'My Campus'}</Text>
          </View>
        </View>

        {/* Bio Section in Hinge card style */}
        <View style={styles.previewSection}>
          <Text style={styles.previewSectionTitle}>About Me</Text>
          <View style={styles.previewBioCard}>
            <Text style={styles.previewBioText}>{bio || "No bio added yet. Tap the edit pencil to tell other students about yourself!"}</Text>
          </View>
        </View>

        {/* Selected Interests tags */}
        <View style={styles.previewSection}>
          <Text style={styles.previewSectionTitle}>Interests</Text>
          {selectedInterests.length > 0 ? (
            <View style={styles.previewTagGrid}>
              {(selectedInterests || []).map((tag) => (
                <View key={tag} style={styles.previewTagPill}>
                  <Text style={styles.previewTagText}>{tag}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={styles.emptyText}>No interests selected. Tap the pencil to edit profile.</Text>
          )}
        </View>

        {/* Preferences / Info */}
        <View style={styles.previewSection}>
          <Text style={styles.previewSectionTitle}>Preferences</Text>
          <View style={styles.infoList}>
            <View style={styles.infoListItem}>
              <Text style={styles.infoListLabel}>Gender</Text>
              <Text style={styles.infoListValue}>{gender.charAt(0).toUpperCase() + gender.slice(1)}</Text>
            </View>
            <View style={[styles.infoListItem, { borderBottomWidth: 0 }]}>
              <Text style={styles.infoListLabel}>Looking For</Text>
              <Text style={styles.infoListValue}>
                {lookingFor === 'everyone' ? 'Everyone' : lookingFor === 'male' ? 'Men' : 'Women'}
              </Text>
            </View>
          </View>
        </View>

        {/* Legal and Account display */}
        <View style={styles.previewSection}>
          <Text style={styles.previewSectionTitle}>Account & Legal</Text>
          <View style={styles.infoList}>
            {!profile?.is_verified && (
              <TouchableOpacity 
                style={styles.settingsItem}
                onPress={() => navigation.navigate('IDVerification')}
                activeOpacity={0.7}
              >
                <Text style={[styles.settingsLabel, { color: '#E8589A' }]}>Get Verified</Text>
                <Ionicons name="chevron-forward" size={16} color="#8A8A8F" />
              </TouchableOpacity>
            )}
            <TouchableOpacity 
              style={styles.settingsItem}
              onPress={() => navigation.navigate('TermsOfService')}
              activeOpacity={0.7}
            >
              <Text style={styles.settingsLabel}>Terms of Service</Text>
              <Ionicons name="chevron-forward" size={16} color="#8A8A8F" />
            </TouchableOpacity>

            <TouchableOpacity 
              style={[styles.settingsItem, { borderBottomWidth: 0 }]}
              onPress={() => navigation.navigate('PrivacyPolicy')}
              activeOpacity={0.7}
            >
              <Text style={styles.settingsLabel}>Privacy Policy</Text>
              <Ionicons name="chevron-forward" size={16} color="#8A8A8F" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Danger Zone Actions */}
        <View style={styles.dangerZone}>
          <TouchableOpacity style={styles.signOutButton} onPress={signOut}>
            <Ionicons name="log-out-outline" size={20} color="#FFFFFF" style={{ marginRight: 8 }} />
            <Text style={styles.signOutText}>Sign Out</Text>
          </TouchableOpacity>

          <TouchableOpacity 
            style={[styles.deleteButton, isDeleting && { opacity: 0.6 }]} 
            onPress={handleDeleteAccount}
            disabled={isDeleting || isSaving || isUploading}
          >
            {isDeleting ? (
              <ActivityIndicator size="small" color="#FF453A" style={{ marginRight: 8 }} />
            ) : (
              <Ionicons name="trash-outline" size={20} color="#FF453A" style={{ marginRight: 8 }} />
            )}
            <Text style={styles.deleteText}>{isDeleting ? 'Deleting...' : 'Delete Account'}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        {/* Header Bar */}
        <View style={styles.header}>
          {isEditing ? (
            <>
              <TouchableOpacity onPress={handleCancelEdit} style={styles.cancelButton}>
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              <Text style={styles.headerTitle}>Edit Profile</Text>
              <TouchableOpacity
                style={styles.saveButton}
                onPress={handleSaveProfile}
                disabled={isSaving}
              >
                {isSaving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.saveButtonText}>Save</Text>
                )}
              </TouchableOpacity>
            </>
          ) : (
            <>
              <View style={{ width: 60 }} />
              <Text style={styles.headerTitle}>My Profile</Text>
              <TouchableOpacity
                style={styles.editHeaderButton}
                onPress={() => setIsEditing(true)}
              >
                <Ionicons name="create-outline" size={22} color="#E8589A" />
              </TouchableOpacity>
            </>
          )}
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
          {isEditing ? (
            <>
              {/* Main Photo Card */}
              <View style={styles.photoContainer}>
                <TouchableOpacity onPress={handlePickImage} activeOpacity={0.9} style={styles.avatarWrapper}>
                  {photoUrl ? (
                    <Image source={{ uri: photoUrl }} style={styles.avatar} contentFit="cover" />
                  ) : (
                    <View style={styles.avatarPlaceholder}>
                      <Ionicons name="camera" size={32} color="#8A8A8F" />
                      <Text style={styles.placeholderText}>Add Photo</Text>
                    </View>
                  )}
                  {isUploading && (
                    <View style={styles.uploadingOverlay}>
                      <ActivityIndicator size="large" color="#E8589A" />
                    </View>
                  )}
                </TouchableOpacity>
                <Text style={styles.campusName}>{profile?.college_name || 'My Campus'}</Text>
              </View>

              {/* User Fields */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Full Name</Text>
                <TextInput
                  style={styles.textInput}
                  value={name}
                  onChangeText={setName}
                  placeholder="Your Name"
                  placeholderTextColor="#444446"
                  maxLength={50}
                />
              </View>

              <View style={styles.section}>
                <View style={styles.sectionTitleRow}>
                  <Text style={styles.sectionTitle}>Bio</Text>
                  <Text style={[styles.charCounter, bio.length > 150 && { color: '#FF453A' }]}>
                    {bio.length}/150
                  </Text>
                </View>
                <TextInput
                  style={[styles.textInput, styles.multilineInput]}
                  value={bio}
                  onChangeText={setBio}
                  maxLength={150}
                  multiline
                  placeholder="Tell other students something about yourself..."
                  placeholderTextColor="#444446"
                />
              </View>

              {/* Interests Pill Grid */}
              <View style={styles.section}>
                <View style={styles.sectionTitleRow}>
                  <Text style={styles.sectionTitle}>Interests</Text>
                  <Text style={styles.interestCounter}>{selectedInterests.length}/10</Text>
                </View>
                <Text style={styles.subtext}>Select 3 to 10 matching tags:</Text>
                <View style={styles.tagGrid}>
                  {[...INTEREST_TAGS, ...customTags].map((tag) => {
                    const isSelected = selectedInterests.includes(tag);
                    return (
                      <TouchableOpacity
                        key={tag}
                        style={[styles.tagPill, isSelected && styles.tagPillSelected]}
                        onPress={() => handleInterestSelect(tag)}
                        activeOpacity={0.7}
                      >
                        <Text style={[styles.tagText, isSelected && styles.tagTextSelected]}>
                          {tag}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  {!showCustomInterestInput && (
                    <TouchableOpacity
                      style={styles.addCustomInterestPill}
                      onPress={() => setShowCustomInterestInput(true)}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="add" size={16} color="#E8589A" style={{ marginRight: 4 }} />
                      <Text style={styles.addCustomInterestText}>Custom</Text>
                    </TouchableOpacity>
                  )}
                </View>
                {showCustomInterestInput && (
                  <View style={styles.customInterestInputRow}>
                    <TextInput
                      style={styles.customInterestInput}
                      value={newCustomInterest}
                      onChangeText={setNewCustomInterest}
                      placeholder="Enter custom interest..."
                      placeholderTextColor="#444446"
                      maxLength={20}
                      autoFocus
                    />
                    <TouchableOpacity
                      style={styles.addCustomInterestBtn}
                      onPress={handleAddCustomInterest}
                    >
                      <Text style={styles.addCustomInterestBtnText}>Add</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.cancelCustomInterestBtn}
                      onPress={() => {
                        setShowCustomInterestInput(false);
                        setNewCustomInterest('');
                      }}
                    >
                      <Ionicons name="close" size={20} color="#8A8A8F" />
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              {/* Settings / General Info */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Preferences & Setup</Text>
                
                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Gender</Text>
                  <View style={styles.pillSelectorRow}>
                    {(['male', 'female', 'other'] as const).map((g) => (
                      <TouchableOpacity
                        key={g}
                        style={[styles.smallPill, gender === g && styles.smallPillActive]}
                        onPress={() => setGender(g)}
                      >
                        <Text style={[styles.smallPillText, gender === g && styles.smallPillTextActive]}>
                          {g.charAt(0).toUpperCase() + g.slice(1)}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                <View style={styles.infoRow}>
                  <Text style={styles.infoLabel}>Looking For</Text>
                  <View style={styles.pillSelectorRow}>
                    {(['male', 'female', 'everyone'] as const).map((lf) => (
                      <TouchableOpacity
                        key={lf}
                        style={[styles.smallPill, lookingFor === lf && styles.smallPillActive]}
                        onPress={() => setLookingFor(lf)}
                      >
                        <Text style={[styles.smallPillText, lookingFor === lf && styles.smallPillTextActive]}>
                          {lf === 'everyone' ? 'Everyone' : lf === 'male' ? 'Men' : 'Women'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              </View>
            </>
          ) : (
            renderPreview()
          )}
        </ScrollView>

        {/* Floating Action Button (FAB) Edit Pencil Button */}
        {!isEditing && (
          <TouchableOpacity
            style={styles.fab}
            onPress={() => setIsEditing(true)}
            activeOpacity={0.8}
          >
            <Ionicons name="pencil" size={24} color="#FFFFFF" />
          </TouchableOpacity>
        )}
      </KeyboardAvoidingView>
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
    borderBottomColor: '#1C1C1E',
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '800',
  },
  saveButton: {
    backgroundColor: '#E8589A',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
    minWidth: 64,
    alignItems: 'center',
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  scrollContent: {
    paddingBottom: 40,
  },
  photoContainer: {
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 16,
  },
  avatarWrapper: {
    width: 140,
    height: 140,
    borderRadius: 70,
    overflow: 'hidden',
    backgroundColor: '#1C1C1E',
    position: 'relative',
    borderWidth: 2,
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
  placeholderText: {
    color: '#8A8A8F',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 4,
  },
  uploadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(13, 13, 13, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  campusName: {
    color: '#E8589A',
    fontSize: 16,
    fontWeight: '700',
    marginTop: 12,
  },
  section: {
    marginTop: 24,
    paddingHorizontal: 20,
  },
  sectionTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  sectionTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  charCounter: {
    color: '#8A8A8F',
    fontSize: 12,
    fontWeight: '500',
  },
  interestCounter: {
    color: '#E8589A',
    fontSize: 12,
    fontWeight: '600',
  },
  subtext: {
    color: '#8A8A8F',
    fontSize: 13,
    marginBottom: 12,
  },
  textInput: {
    backgroundColor: '#121212',
    borderWidth: 1,
    borderColor: '#1C1C1E',
    borderRadius: 12,
    paddingHorizontal: 16,
    height: 52,
    color: '#FFFFFF',
    fontSize: 15,
  },
  multilineInput: {
    height: 100,
    paddingTop: 12,
    textAlignVertical: 'top',
  },
  tagGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -4,
  },
  tagPill: {
    backgroundColor: '#121212',
    borderWidth: 1,
    borderColor: '#1C1C1E',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginHorizontal: 4,
    marginVertical: 4,
  },
  tagPillSelected: {
    backgroundColor: '#E8589A',
    borderColor: '#E8589A',
  },
  tagText: {
    color: '#8A8A8F',
    fontSize: 13,
    fontWeight: '600',
  },
  tagTextSelected: {
    color: '#FFFFFF',
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1C1C1E',
  },
  infoLabel: {
    color: '#8A8A8F',
    fontSize: 14,
    fontWeight: '600',
  },
  pillSelectorRow: {
    flexDirection: 'row',
    backgroundColor: '#121212',
    borderRadius: 16,
    padding: 2,
    borderWidth: 1,
    borderColor: '#1C1C1E',
  },
  smallPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
  smallPillActive: {
    backgroundColor: '#E8589A',
  },
  smallPillText: {
    color: '#8A8A8F',
    fontSize: 12,
    fontWeight: '700',
  },
  smallPillTextActive: {
    color: '#FFFFFF',
  },
  settingsItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    height: 52,
    borderBottomWidth: 1,
    borderBottomColor: '#1C1C1E',
  },
  settingsLabel: {
    color: '#8A8A8F',
    fontSize: 14,
    fontWeight: '500',
  },
  settingsValue: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  dangerZone: {
    marginTop: 40,
    paddingHorizontal: 20,
    gap: 12,
  },
  signOutButton: {
    flexDirection: 'row',
    height: 52,
    backgroundColor: '#1C1C1E',
    borderWidth: 1,
    borderColor: '#2C2C2E',
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  signOutText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  deleteButton: {
    flexDirection: 'row',
    height: 52,
    backgroundColor: 'rgba(255, 69, 58, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 69, 58, 0.2)',
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  deleteText: {
    color: '#FF453A',
    fontSize: 15,
    fontWeight: '700',
  },
  cancelButton: {
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  cancelButtonText: {
    color: '#8A8A8F',
    fontSize: 15,
    fontWeight: '600',
  },
  editHeaderButton: {
    width: 60,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 24,
    backgroundColor: '#E8589A',
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#E8589A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  previewContainer: {
    paddingBottom: 24,
  },
  previewCard: {
    marginHorizontal: 20,
    marginTop: 20,
    backgroundColor: '#121212',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#1C1C1E',
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 4,
  },
  previewAvatar: {
    width: '100%',
    height: 320,
  },
  previewAvatarPlaceholder: {
    backgroundColor: '#1C1C1E',
    justifyContent: 'center',
    alignItems: 'center',
  },
  previewTextOverlay: {
    padding: 20,
    backgroundColor: '#121212',
    borderTopWidth: 1,
    borderTopColor: '#1C1C1E',
  },
  previewNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  previewName: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: -0.5,
  },
  previewAge: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '500',
    marginRight: 10,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(232, 88, 154, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 0.5,
    borderColor: 'rgba(232, 88, 154, 0.3)',
  },
  verifiedBadgeText: {
    color: '#E8589A',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginLeft: 3,
  },
  previewSubtext: {
    color: '#8A8A8F',
    fontSize: 14,
    fontWeight: '600',
    marginTop: 4,
  },
  previewSection: {
    marginTop: 24,
    paddingHorizontal: 20,
  },
  previewCampusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#121212',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#1C1C1E',
    padding: 16,
  },
  previewCampusText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    marginLeft: 8,
  },
  previewSectionTitle: {
    color: '#8A8A8F',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  previewBioCard: {
    backgroundColor: '#121212',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1C1C1E',
    padding: 20,
  },
  previewBioText: {
    color: '#FFFFFF',
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '500',
    fontStyle: 'italic',
  },
  previewTagGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -4,
  },
  previewTagPill: {
    backgroundColor: 'rgba(232, 88, 154, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(232, 88, 154, 0.2)',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginHorizontal: 4,
    marginVertical: 4,
  },
  previewTagText: {
    color: '#E8589A',
    fontSize: 13,
    fontWeight: '700',
  },
  emptyText: {
    color: '#444446',
    fontSize: 14,
    fontStyle: 'italic',
  },
  infoList: {
    backgroundColor: '#121212',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1C1C1E',
    paddingHorizontal: 16,
  },
  infoListItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#1C1C1E',
  },
  infoListLabel: {
    color: '#8A8A8F',
    fontSize: 14,
    fontWeight: '600',
  },
  infoListValue: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  addCustomInterestPill: {
    backgroundColor: '#121212',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#E8589A',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginHorizontal: 4,
    marginVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  addCustomInterestText: {
    color: '#E8589A',
    fontSize: 13,
    fontWeight: '600',
  },
  customInterestInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    backgroundColor: '#121212',
    borderWidth: 1,
    borderColor: '#1C1C1E',
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  customInterestInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
    height: 40,
    padding: 0,
  },
  addCustomInterestBtn: {
    backgroundColor: '#E8589A',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    marginHorizontal: 8,
  },
  addCustomInterestBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  cancelCustomInterestBtn: {
    padding: 6,
  },
});
