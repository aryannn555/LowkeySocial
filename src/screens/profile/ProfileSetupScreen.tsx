import React, { useState, useEffect } from 'react';
import {
  View,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  TouchableWithoutFeedback,
  Keyboard,
  
  StatusBar,
  ScrollView,
  Dimensions,
  Image,
  Alert
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Animated, { 
  FadeInRight, 
  FadeOutLeft 
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system';
import { decode } from 'base64-arraybuffer';
import { supabase } from '../../lib/supabase';
import { useAuthStore } from '../../stores/authStore';
import { RouteProp } from '@react-navigation/native';
import { StackNavigationProp } from '@react-navigation/stack';

const { width } = Dimensions.get('window');

// 20 Interests tags
const INTEREST_TAGS = [
  'Coding', 'Music', 'Gaming', 'Gym', 'Cricket', 
  'Football', 'Movies', 'Travel', 'Art', 'Photography', 
  'Reading', 'Dance', 'Cooking', 'Anime', 'Startups', 
  'Coffee', 'Memes', 'Singing', 'Badminton', 'Chess'
];

// Branch options
const BRANCHES = [
  'CSE', 'IT', 'ECE', 'EE', 'ME', 'CE', 'B.TECH', 'M.TECH', 'BCA', 'MCA', 
  'MBA', 'BBA', 'B.COM', 'M.COM', 'B.SC', 'M.SC', 'B.A', 'M.A', 
  'LAW', 'MEDICAL', 'DESIGN', 'Other'
];

type ProfileSetupScreenRouteProp = RouteProp<{ ProfileSetup: { collegeId?: string | null } }, 'ProfileSetup'>;
type ProfileSetupScreenNavigationProp = StackNavigationProp<any, 'ProfileSetup'>;

interface Props {
  route: ProfileSetupScreenRouteProp;
  navigation: ProfileSetupScreenNavigationProp;
}

export default function ProfileSetupScreen({ route, navigation }: Props) {
  const { user, profile, refreshProfile } = useAuthStore();
  const collegeId = route.params?.collegeId || profile?.college_id || null;

  const [currentStep, setCurrentStep] = useState(0); // 0 to 4
  const [collegeName, setCollegeName] = useState('Your College');
  
  // Step 1: Basic Info states
  const [name, setName] = useState('');
  const [branch, setBranch] = useState('');
  const [customBranch, setCustomBranch] = useState('');
  const [year, setYear] = useState<number | null>(null);
  const [showBranchDropdown, setShowBranchDropdown] = useState(false);
  const [step1Error, setStep1Error] = useState<string | null>(null);

  // Step 2: About You states
  const [bio, setBio] = useState('');
  const [gender, setGender] = useState<'male' | 'female' | 'other' | null>(null);
  const [lookingFor, setLookingFor] = useState<'male' | 'female' | 'everyone' | null>(null);
  const [step2Error, setStep2Error] = useState<string | null>(null);

  // Step 3: Interests states
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [step3Error, setStep3Error] = useState<string | null>(null);
  const [customTags, setCustomTags] = useState<string[]>([]);
  const [showCustomInterestInput, setShowCustomInterestInput] = useState(false);
  const [newCustomInterest, setNewCustomInterest] = useState('');

  // Step 4: Photo states
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0); // 0 to 100
  const [step4Error, setStep4Error] = useState<string | null>(null);

  // Step 5: Review states
  const [completingProfile, setCompletingProfile] = useState(false);

  // Fetch college name dynamically from database
  useEffect(() => {
    const fetchCollegeName = async () => {
      if (collegeId) {
        try {
          const { data, error } = await supabase
            .from('colleges')
            .select('name')
            .eq('id', collegeId)
            .maybeSingle();
          if (data && !error) {
            setCollegeName(data.name);
          }
        } catch (err) {
          console.error('Error fetching college details:', err);
        }
      }
    };
    fetchCollegeName();
  }, [collegeId]);

  // Refresh auth store profile on mount to resolve race condition from OTP login
  useEffect(() => {
    refreshProfile();
  }, []);

  // Validation routines per step
  const validateStep = (): boolean => {
    Keyboard.dismiss();
    
    if (currentStep === 0) {
      setStep1Error(null);
      
      // Sanitize name: strip special characters and trim
      const sanitizedName = name.replace(/[^a-zA-Z0-9\s-]/g, '').trim();
      setName(sanitizedName);
      
      if (!sanitizedName) {
        setStep1Error('Please enter your name.');
        return false;
      }
      if (sanitizedName.length > 50) {
        setStep1Error('Name cannot exceed 50 characters.');
        return false;
      }
      
      let trimmedBranch = branch.trim();
      if (trimmedBranch === 'Other') {
        const sanitizedCustom = customBranch.trim().toUpperCase();
        if (!sanitizedCustom) {
          setStep1Error('Please specify your custom branch name.');
          return false;
        }
        if (sanitizedCustom.length > 30) {
          setStep1Error('Custom branch cannot exceed 30 characters.');
          return false;
        }
        setCustomBranch(sanitizedCustom);
      } else {
        trimmedBranch = trimmedBranch.toUpperCase();
        setBranch(trimmedBranch);
      }
      
      if (!trimmedBranch) {
        setStep1Error('Please select your branch of study.');
        return false;
      }
      
      if (year === null) {
        setStep1Error('Please select your study year.');
        return false;
      }
      return true;
    }

    if (currentStep === 1) {
      setStep2Error(null);
      
      const trimmedBio = bio.trim();
      setBio(trimmedBio);
      
      if (!trimmedBio) {
        setStep2Error('Bio cannot be blank.');
        return false;
      }
      if (trimmedBio.length < 10) {
        setStep2Error('Bio should be at least 10 characters long.');
        return false;
      }
      if (trimmedBio.length > 150) {
        setStep2Error('Bio cannot exceed 150 characters.');
        return false;
      }
      if (!gender) {
        setStep2Error('Please select your gender.');
        return false;
      }
      if (!lookingFor) {
        setStep2Error('Please select your dating/social preference.');
        return false;
      }
      return true;
    }

    if (currentStep === 2) {
      setStep3Error(null);
      if (selectedInterests.length < 3) {
        setStep3Error('Please choose at least 3 interests tags.');
        return false;
      }
      if (selectedInterests.length > 10) {
        setStep3Error('You can choose a maximum of 10 interests tags.');
        return false;
      }
      return true;
    }

    if (currentStep === 3) {
      setStep4Error(null);
      if (!photoUrl) {
        setStep4Error('Please upload a profile photo.');
        return false;
      }
      return true;
    }

    return true;
  };

  const handleNext = () => {
    if (validateStep()) {
      if (currentStep < 4) {
        setCurrentStep((prev) => prev + 1);
      }
    }
  };

  const handleBack = () => {
    if (currentStep > 0) {
      setCurrentStep((prev) => prev - 1);
    }
  };

  // Interest multi-select toggle
  const toggleInterest = (tag: string) => {
    setStep3Error(null);
    if (selectedInterests.includes(tag)) {
      setSelectedInterests((prev) => prev.filter((i) => i !== tag));
    } else {
      if (selectedInterests.length >= 10) {
        setStep3Error('Maximum of 10 tags allowed.');
        return;
      }
      setSelectedInterests((prev) => [...prev, tag]);
    }
  };

  const handleAddCustomInterest = () => {
    setStep3Error(null);
    const trimmed = newCustomInterest.trim();
    if (!trimmed) return;
    
    // Capitalize first letter of each word
    const formatted = trimmed.split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
    
    if (selectedInterests.includes(formatted) || INTEREST_TAGS.includes(formatted) || customTags.includes(formatted)) {
      setStep3Error('This interest already exists.');
      return;
    }
    
    if (selectedInterests.length >= 10) {
      setStep3Error('Maximum of 10 tags allowed.');
      return;
    }
    
    setCustomTags(prev => [...prev, formatted]);
    setSelectedInterests(prev => [...prev, formatted]);
    setNewCustomInterest('');
    setShowCustomInterestInput(false);
  };

  // Trigger media library or camera actions
  const selectPhoto = async (useCamera: boolean) => {
    setStep4Error(null);
    try {
      // 1. Request permissions
      const libraryPerm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      const cameraPerm = await ImagePicker.requestCameraPermissionsAsync();

      if (!libraryPerm.granted || !cameraPerm.granted) {
        setStep4Error('Camera and Photo gallery permissions are required.');
        return;
      }

      // 2. Launch selection
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
      };

      const result = useCamera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const selectedUri = result.assets[0].uri;
        
        // Compress and scale photo on-device before uploading to Supabase
        const manipulated = await ImageManipulator.manipulateAsync(
          selectedUri,
          [{ resize: { width: 800, height: 800 } }],
          { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG }
        );
        
        setPhotoUri(manipulated.uri);
        await uploadImageToSupabase(manipulated.uri);
      }
    } catch (err) {
      console.error('Image picker error:', err);
      setStep4Error('Failed to capture or select image.');
    }
  };

  const showImagePickerOptions = () => {
    Alert.alert(
      'Upload Profile Photo',
      'Select an avatar source to build your profile card',
      [
        { text: 'Take Photo', onPress: () => selectPhoto(true) },
        { text: 'Choose from Gallery', onPress: () => selectPhoto(false) },
        { text: 'Cancel', style: 'cancel' }
      ]
    );
  };

  // Upload image to Supabase Storage via direct REST API fetch.
  // NOTE: supabase.storage.upload() deadlocks in React Native when passed an ArrayBuffer
  // due to a bug in the Expo/RN fetch polyfill. We bypass it entirely by calling the
  // Supabase Storage REST API directly with the user's JWT token.
  const uploadImageToSupabase = async (uri: string) => {
    if (!user) {
      console.error('[Upload] No user found in store');
      Alert.alert('Upload Error', 'Session not found. Please log in again.');
      return;
    }

    console.log('[Upload] Starting upload process for user:', user.id);
    console.log('[Upload] Target image URI:', uri);

    setUploadingPhoto(true);
    setUploadProgress(10);
    setStep4Error(null);

    try {
      // Step 1: Read local file as Base64 and decode to binary ArrayBuffer
      console.log('[Upload] Step 1: Reading file as base64...');
      const base64 = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      console.log('[Upload] File read. Decoding to ArrayBuffer...');
      const arrayBuffer = decode(base64);
      console.log('[Upload] ArrayBuffer ready! Byte length:', arrayBuffer.byteLength);
      setUploadProgress(35);

      // Step 2: Get the current user JWT access token directly from the Zustand memory cache
      console.log('[Upload] Step 2: Fetching session token from Zustand memory cache...');
      const accessToken = useAuthStore.getState().session?.access_token;

      if (!accessToken) {
        console.error('[Upload] Failed to retrieve session token from Zustand memory cache.');
        Alert.alert('Session Error', 'Could not retrieve your active session in memory. Please try logging in again.');
        setStep4Error('Session token unavailable.');
        setUploadingPhoto(false);
        return;
      }

      console.log('[Upload] Session token successfully resolved from memory.');

      setUploadProgress(50);

      // Step 3: Upload directly to the Supabase Storage REST API via native fetch
      // This bypasses the supabase-js storage client polyfill which deadlocks on binary data in React Native
      const filePath = `${user.id}/avatar-${Date.now()}.jpg`;
      const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
      const uploadUrl = `${supabaseUrl}/storage/v1/object/profile-photos/${filePath}`;

      console.log('[Upload] Step 3: Uploading via direct REST API to:', uploadUrl);

      const uploadResponse = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'image/jpeg',
          'x-upsert': 'true',
        },
        body: arrayBuffer,
      });

      console.log('[Upload] Upload response status:', uploadResponse.status);

      if (!uploadResponse.ok) {
        const errorBody = await uploadResponse.text();
        console.error('[Upload] REST API upload failed. Status:', uploadResponse.status, 'Body:', errorBody);
        Alert.alert('Upload Failed', `Server returned ${uploadResponse.status}: ${errorBody}`);
        setStep4Error(`Upload failed with status ${uploadResponse.status}`);
        setUploadingPhoto(false);
        return;
      }

      console.log('[Upload] Upload succeeded! Getting public URL...');
      setUploadProgress(85);

      // Step 4: Retrieve the public URL (this is a sync client-side URL construction)
      const { data: urlData } = supabase.storage
        .from('profile-photos')
        .getPublicUrl(filePath);

      if (urlData?.publicUrl) {
        console.log('[Upload] Public URL ready:', urlData.publicUrl);
        setPhotoUrl(urlData.publicUrl);
        setUploadProgress(100);
        setTimeout(() => setUploadingPhoto(false), 300);
      } else {
        console.error('[Upload] Could not build public URL. urlData:', urlData);
        Alert.alert('Reference Error', 'Photo uploaded but URL could not be retrieved.');
        setStep4Error('Failed to retrieve photo reference URL.');
        setUploadingPhoto(false);
      }
    } catch (err: any) {
      console.error('[Upload] Unexpected exception caught:', err);
      Alert.alert('Upload Error', err?.message || 'Network failure occurred during upload.');
      setStep4Error(err?.message || 'Network failure occurred during upload.');
      setUploadingPhoto(false);
    }
  };



  // On onboarding finalization
  const handleFinalizeProfile = async () => {
    setCompletingProfile(true);
    let activeCollegeId = collegeId;

    if (!user) {
      Alert.alert('Authentication Error', 'Session not found. Please log in again.');
      setCompletingProfile(false);
      return;
    }

    const accessToken = useAuthStore.getState().session?.access_token;
    const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

    if (!activeCollegeId) {
      console.log('collegeId was null, attempting to fetch latest profile from database...');
      try {
        if (accessToken && supabaseUrl && supabaseAnonKey) {
          const fetchUrl = `${supabaseUrl}/rest/v1/profiles?id=eq.${user.id}&select=college_id`;
          
          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('PostgREST request timed out.')), 3000)
          );
          
          const fetchPromise = fetch(fetchUrl, {
            method: 'GET',
            headers: {
              'apikey': supabaseAnonKey,
              'Authorization': `Bearer ${accessToken}`,
              'Accept': 'application/json',
              'Content-Type': 'application/json',
            },
          });

          const response = (await Promise.race([fetchPromise, timeoutPromise])) as Response;
          
          if (response.ok) {
            const data = await response.json();
            console.log('[Finalize] Direct PostgREST query result:', data);
            if (data && data.length > 0 && data[0].college_id) {
              activeCollegeId = data[0].college_id;
              console.log('Successfully retrieved collegeId via REST fallback:', activeCollegeId);
            }
          } else {
            console.error('[Finalize] Direct PostgREST failed with status:', response.status);
          }
        }
      } catch (err: any) {
        console.error('Failed to fallback fetch collegeId via REST:', err);
      }
    }

    // Ultimate domain-based fallback if collegeId is still null
    if (!activeCollegeId && user.email) {
      console.log('[Finalize] Profile lookup empty or timed out. Attempting email domain lookup fallback...');
      try {
        const emailDomain = user.email.split('@')[1];
        if (emailDomain && accessToken && supabaseUrl && supabaseAnonKey) {
          const collegeFetchUrl = `${supabaseUrl}/rest/v1/colleges?domain=eq.${emailDomain.toLowerCase()}&select=id`;
          
          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Colleges lookup timed out.')), 3000)
          );
          
          const fetchPromise = fetch(collegeFetchUrl, {
            method: 'GET',
            headers: {
              'apikey': supabaseAnonKey,
              'Authorization': `Bearer ${accessToken}`,
              'Accept': 'application/json',
              'Content-Type': 'application/json',
            },
          });

          const response = (await Promise.race([fetchPromise, timeoutPromise])) as Response;
          if (response.ok) {
            const colleges = await response.json();
            if (colleges && colleges.length > 0 && colleges[0].id) {
              activeCollegeId = colleges[0].id;
              console.log('Successfully retrieved collegeId via email domain fallback REST:', activeCollegeId);
            }
          }
        }
      } catch (err: any) {
        console.error('Failed to fallback lookup college by domain:', err);
      }
    }

    if (!activeCollegeId) {
      Alert.alert(
        'Missing College ID',
        'We could not resolve your college association. Please restart the app or try signing in again.'
      );
      setCompletingProfile(false);
      return;
    }

    const sanitizedName = name.replace(/[^a-zA-Z0-9\s-]/g, '').trim().substring(0, 50);
    const finalBranchValue = branch === 'Other' ? customBranch.trim().toUpperCase() : branch.trim().toUpperCase();
    const trimmedBranch = finalBranchValue.substring(0, 50);
    const trimmedBio = bio.trim().substring(0, 150);

    const payload = {
      name: sanitizedName,
      branch: trimmedBranch,
      year: year,
      bio: trimmedBio,
      gender: gender,
      looking_for: lookingFor,
      interests: selectedInterests,
      photo_url: photoUrl,
      is_profile_complete: true,
      college_id: activeCollegeId,
    };

    try {
      // Complete profile insert or update using upsert to avoid issues with missing rows
      // We use a direct native fetch to PostgREST to bypass any client-side async deadlocks/stalls in React Native
      console.log('[Finalize] Upserting user profile payload:', payload);
      
      if (!accessToken || !supabaseUrl || !supabaseAnonKey) {
        throw new Error('Missing authentication configuration or active session.');
      }

      const upsertUrl = `${supabaseUrl}/rest/v1/profiles`;
      const response = await fetch(upsertUrl, {
        method: 'POST',
        headers: {
          'apikey': supabaseAnonKey,
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'Prefer': 'resolution=merge-duplicates',
        },
        body: JSON.stringify({
          id: user.id,
          email: user.email?.trim().toLowerCase() || '',
          ...payload,
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error('[Finalize] Direct PostgREST upsert failed. Status:', response.status, 'Body:', errorText);
        throw new Error(`Profile save failed with status ${response.status}`);
      }

      console.log('[Finalize] Direct REST upsert succeeded! Syncing profile to store...');
      // Trigger Zustands updates
      await refreshProfile();
    } catch (err: any) {
      console.error('Finalize profile database exception:', err);
      Alert.alert('Network Error', err?.message || 'Connection failed. Please try again.');
    } finally {
      setCompletingProfile(false);
    }
  };

  // Visual ProgressBar Header
  const renderProgress = () => {
    return (
      <View style={styles.progressContainer}>
        <View style={styles.segmentRow}>
          {[0, 1, 2, 3, 4].map((step) => (
            <View
              key={step}
              style={[
                styles.progressSegment,
                step <= currentStep ? styles.progressSegmentActive : null,
              ]}
            />
          ))}
        </View>
        <View style={styles.headerTitleRow}>
          {currentStep > 0 ? (
            <TouchableOpacity 
              style={styles.backButton} 
              onPress={handleBack}
              accessibilityLabel="Go back one step"
              accessibilityRole="button"
            >
              <Ionicons name="arrow-back" size={24} color="#8A8A8F" />
            </TouchableOpacity>
          ) : (
            <View style={styles.backPlaceholder} />
          )}
          <Text style={styles.progressText}>Step {currentStep + 1} of 5</Text>
          <View style={styles.backPlaceholder} />
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0D0D0D" />
      <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.keyboardView}
        >
          {renderProgress()}

          {/* Core Stepper Content with Horizontal Animations */}
          <View style={styles.contentBody}>
            
            {/* Step 1: Basic Info */}
            {currentStep === 0 && (
              <Animated.View 
                entering={FadeInRight.duration(350)} 
                exiting={FadeOutLeft.duration(350)}
                style={styles.stepWrapper}
              >
                <ScrollView contentContainerStyle={styles.scrollContent}>
                  <Text style={styles.stepTitle}>Let's start with the basics</Text>
                  <Text style={styles.stepSubtitle}>
                    Enter your name and academic fields to let students identify you.
                  </Text>

                  {/* Name Input */}
                  <View style={styles.formGroup}>
                    <Text style={styles.label}>FULL NAME</Text>
                    <TextInput
                      style={styles.input}
                      placeholder="e.g. Aryan Gupta"
                      placeholderTextColor="#48484A"
                      value={name}
                      onChangeText={(text) => {
                        setName(text);
                        if (step1Error) setStep1Error(null);
                      }}
                      autoCorrect={false}
                      maxLength={40}
                      accessibilityLabel="Name input field"
                    />
                  </View>

                  {/* Custom Branch Selector */}
                  <View style={styles.formGroup}>
                    <Text style={styles.label}>ACADEMIC BRANCH</Text>
                    <TouchableOpacity
                      style={styles.dropdownTrigger}
                      onPress={() => {
                        setShowBranchDropdown(!showBranchDropdown);
                        if (step1Error) setStep1Error(null);
                      }}
                      accessibilityLabel="Select branch of study"
                      accessibilityRole="button"
                    >
                      <Text style={[styles.dropdownValue, !branch ? styles.placeholderText : null]}>
                        {branch || 'Select your branch'}
                      </Text>
                      <Ionicons 
                        name={showBranchDropdown ? 'chevron-up' : 'chevron-down'} 
                        size={20} 
                        color="#8A8A8F" 
                      />
                    </TouchableOpacity>

                    {showBranchDropdown && (
                      <ScrollView style={styles.dropdownSheet} nestedScrollEnabled={true} showsVerticalScrollIndicator={true}>
                        {BRANCHES.map((item) => (
                          <TouchableOpacity
                            key={item}
                            style={[styles.dropdownItem, branch === item ? styles.dropdownItemActive : null]}
                            onPress={() => {
                              setBranch(item);
                              setShowBranchDropdown(false);
                            }}
                            accessibilityRole="button"
                          >
                            <Text style={[styles.dropdownItemText, branch === item ? styles.dropdownItemTextActive : null]}>
                              {item}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    )}

                    {branch === 'Other' && (
                      <View style={styles.customBranchContainer}>
                        <Text style={styles.customBranchLabel}>SPECIFY YOUR BRANCH</Text>
                        <TextInput
                          style={styles.customBranchInput}
                          value={customBranch}
                          onChangeText={(text) => {
                            setCustomBranch(text.toUpperCase());
                            if (step1Error) setStep1Error(null);
                          }}
                          placeholder="E.G. BIOTECH, PHYSICS, B.COM"
                          placeholderTextColor="#444446"
                          maxLength={30}
                          autoCapitalize="characters"
                          autoCorrect={false}
                        />
                      </View>
                    )}
                  </View>

                  {/* Year selector pills */}
                  <View style={styles.formGroup}>
                    <Text style={styles.label}>YEAR OF STUDY</Text>
                    <View style={styles.pillRow}>
                      {[1, 2, 3, 4, 5].map((y) => (
                        <TouchableOpacity
                          key={y}
                          style={[styles.pillBtn, year === y ? styles.pillBtnActive : null]}
                          onPress={() => {
                            setYear(y);
                            if (step1Error) setStep1Error(null);
                          }}
                          accessibilityLabel={`${y} year selection`}
                          accessibilityRole="button"
                        >
                          <Text style={[styles.pillText, year === y ? styles.pillTextActive : null]}>
                            {y === 1 ? '1st' : y === 2 ? '2nd' : y === 3 ? '3rd' : `${y}th`} Year
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>

                  {step1Error && <Text style={styles.errorText}>{step1Error}</Text>}
                </ScrollView>
              </Animated.View>
            )}

            {/* Step 2: About You */}
            {currentStep === 1 && (
              <Animated.View 
                entering={FadeInRight.duration(350)} 
                exiting={FadeOutLeft.duration(350)}
                style={styles.stepWrapper}
              >
                <ScrollView contentContainerStyle={styles.scrollContent}>
                  <Text style={styles.stepTitle}>Tell us about yourself</Text>
                  <Text style={styles.stepSubtitle}>
                    Write a catchy bio and select your identifier states.
                  </Text>

                  {/* Bio Field */}
                  <View style={styles.formGroup}>
                    <View style={styles.labelRow}>
                      <Text style={styles.label}>BIO (MAX 150 CHARS)</Text>
                      <Text style={styles.counterText}>{bio.length}/150</Text>
                    </View>
                    <TextInput
                      style={styles.textarea}
                      placeholder="Tell us about your interests, study spots on campus, or what you're looking for..."
                      placeholderTextColor="#48484A"
                      value={bio}
                      onChangeText={(text) => {
                        if (text.length <= 150) {
                          setBio(text);
                          if (step2Error) setStep2Error(null);
                        }
                      }}
                      multiline
                      numberOfLines={4}
                      autoCorrect={true}
                      accessibilityLabel="Bio description field"
                    />
                  </View>

                  {/* Gender Select Pills */}
                  <View style={styles.formGroup}>
                    <Text style={styles.label}>YOUR GENDER</Text>
                    <View style={styles.pillRow}>
                      {(['male', 'female', 'other'] as const).map((g) => (
                        <TouchableOpacity
                          key={g}
                          style={[styles.pillBtn, gender === g ? styles.pillBtnActive : null]}
                          onPress={() => {
                            setGender(g);
                            if (step2Error) setStep2Error(null);
                          }}
                          accessibilityRole="button"
                        >
                          <Text style={[styles.pillText, gender === g ? styles.pillTextActive : null]}>
                            {g === 'male' ? 'Male' : g === 'female' ? 'Female' : 'Other'}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>

                  {/* Preference Pills */}
                  <View style={styles.formGroup}>
                    <Text style={styles.label}>LOOKING FOR</Text>
                    <View style={styles.pillRow}>
                      {(['male', 'female', 'everyone'] as const).map((p) => (
                        <TouchableOpacity
                          key={p}
                          style={[styles.pillBtn, lookingFor === p ? styles.pillBtnActive : null]}
                          onPress={() => {
                            setLookingFor(p);
                            if (step2Error) setStep2Error(null);
                          }}
                          accessibilityRole="button"
                        >
                          <Text style={[styles.pillText, lookingFor === p ? styles.pillTextActive : null]}>
                            {p === 'male' ? 'Men' : p === 'female' ? 'Women' : 'Everyone'}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>

                  {step2Error && <Text style={styles.errorText}>{step2Error}</Text>}
                </ScrollView>
              </Animated.View>
            )}

            {/* Step 3: Interests Grid */}
            {currentStep === 2 && (
              <Animated.View 
                entering={FadeInRight.duration(350)} 
                exiting={FadeOutLeft.duration(350)}
                style={styles.stepWrapper}
              >
                <ScrollView contentContainerStyle={styles.scrollContent}>
                  <Text style={styles.stepTitle}>Select your interests</Text>
                  <Text style={styles.stepSubtitle}>
                    Choose 3 to 10 interests tags. We use this to connect you with like-minded college students.
                  </Text>

                  <View style={styles.tagsContainer}>
                    {[...INTEREST_TAGS, ...customTags].map((tag) => {
                      const isSelected = selectedInterests.includes(tag);
                      return (
                        <TouchableOpacity
                          key={tag}
                          style={[styles.tagItem, isSelected ? styles.tagItemActive : null]}
                          onPress={() => toggleInterest(tag)}
                          accessibilityRole="button"
                        >
                          <Text style={[styles.tagText, isSelected ? styles.tagTextActive : null]}>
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

                  <Text style={styles.selectionCounter}>
                    Selected: {selectedInterests.length} / 10
                  </Text>

                  {step3Error && <Text style={styles.errorText}>{step3Error}</Text>}
                </ScrollView>
              </Animated.View>
            )}

            {/* Step 4: Photo Picker */}
            {currentStep === 3 && (
              <Animated.View 
                entering={FadeInRight.duration(350)} 
                exiting={FadeOutLeft.duration(350)}
                style={styles.stepWrapper}
              >
                <ScrollView contentContainerStyle={styles.scrollContent}>
                  <Text style={styles.stepTitle}>Upload a profile photo</Text>
                  <Text style={styles.stepSubtitle}>
                    Add a clear photo of yourself. Profile photos are mandatory so other students know you are real.
                  </Text>

                  {/* Round photo preview container */}
                  <View style={styles.photoContainer}>
                    <TouchableOpacity
                      style={styles.avatarBorder}
                      onPress={showImagePickerOptions}
                      disabled={uploadingPhoto}
                      accessibilityLabel="Tap to select profile avatar image"
                      accessibilityRole="button"
                    >
                      {photoUri ? (
                        <Image source={{ uri: photoUri }} style={styles.avatarImage} />
                      ) : (
                        <View style={styles.photoPlaceholder}>
                          <Ionicons name="camera-outline" size={48} color="#8A8A8F" />
                          <Text style={styles.photoUploadLabel}>Tap to upload</Text>
                        </View>
                      )}

                      {/* Accent Camera Overlay */}
                      <View style={styles.avatarIconBadge}>
                        <Ionicons name="camera" size={16} color="#0D0D0D" />
                      </View>
                    </TouchableOpacity>
                  </View>

                  {/* Upload states progress indicator */}
                  {uploadingPhoto && (
                    <View style={styles.progressOverlay}>
                      <ActivityIndicator size="small" color="#E8589A" style={{ marginBottom: 12 }} />
                      <Text style={styles.progressTextLabel}>Uploading avatar file... {uploadProgress}%</Text>
                      <View style={styles.progressBgBar}>
                        <View style={[styles.progressIndicatorFill, { width: `${uploadProgress}%` }]} />
                      </View>
                    </View>
                  )}

                  {step4Error && <Text style={styles.errorText}>{step4Error}</Text>}
                </ScrollView>
              </Animated.View>
            )}

            {/* Step 5: Final Review Card */}
            {currentStep === 4 && (
              <Animated.View 
                entering={FadeInRight.duration(350)} 
                exiting={FadeOutLeft.duration(350)}
                style={styles.stepWrapper}
              >
                <ScrollView contentContainerStyle={styles.scrollContent}>
                  <Text style={styles.stepTitle}>Ready to launch! 🚀</Text>
                  <Text style={styles.stepSubtitle}>
                    Here is a preview of how other students in your college see your profile card.
                  </Text>

                  {/* Dynamic Profile Card Deck style */}
                  <View style={styles.cardPreview}>
                    <View style={styles.cardHeader}>
                      {photoUrl ? (
                        <Image source={{ uri: photoUrl }} style={styles.cardImage} />
                      ) : (
                        <View style={styles.cardImageFallback}>
                          <Text style={styles.fallbackLogo}>OC</Text>
                        </View>
                      )}
                      
                      {/* Premium card details overlay */}
                      <View style={styles.cardDetailsBox}>
                        <Text style={styles.cardNameYear}>
                          {name}, {year === 1 ? '1st' : year === 2 ? '2nd' : year === 3 ? '3rd' : `${year}th`} Year
                        </Text>
                        <Text style={styles.cardSubText}>
                          {collegeName} • {branch === 'Other' ? customBranch.toUpperCase() : branch.toUpperCase()}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.cardBody}>
                      <Text style={styles.cardLabel}>BIO</Text>
                      <Text style={styles.cardBioText}>"{bio}"</Text>

                      <Text style={styles.cardLabel}>INTERESTS</Text>
                      <View style={styles.cardTagsRow}>
                        {selectedInterests.slice(0, 5).map((interest) => (
                          <View key={interest} style={styles.cardTagChip}>
                            <Text style={styles.cardTagText}>{interest}</Text>
                          </View>
                        ))}
                        {selectedInterests.length > 5 && (
                          <View style={styles.cardTagChipCount}>
                            <Text style={styles.cardTagText}>+{selectedInterests.length - 5} more</Text>
                          </View>
                        )}
                      </View>
                    </View>
                  </View>
                </ScrollView>
              </Animated.View>
            )}

          </View>

          {/* Stepper Wizard Bottom Controls */}
          <View style={styles.bottomControlBar}>
            {currentStep < 4 ? (
              <TouchableOpacity
                style={styles.nextButton}
                onPress={handleNext}
                accessibilityLabel="Proceed to next step"
                accessibilityRole="button"
              >
                <Text style={styles.nextText}>Next Step</Text>
                <Ionicons name="arrow-forward-outline" size={20} color="#0D0D0D" />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={styles.finalizeButton}
                onPress={handleFinalizeProfile}
                disabled={completingProfile}
                accessibilityLabel="Looks good! Save profile and enter app"
                accessibilityRole="button"
              >
                {completingProfile ? (
                  <ActivityIndicator size="small" color="#0D0D0D" />
                ) : (
                  <>
                    <Text style={styles.finalizeText}>Looks good! 🚀</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>

        </KeyboardAvoidingView>
      </TouchableWithoutFeedback>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0D0D0D',
  },
  keyboardView: {
    flex: 1,
  },
  progressContainer: {
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 8,
  },
  segmentRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  progressSegment: {
    flex: 1,
    height: 4,
    backgroundColor: '#2C2C2E',
    borderRadius: 2,
    marginHorizontal: 3,
  },
  progressSegmentActive: {
    backgroundColor: '#E8589A',
  },
  headerTitleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    height: 44,
  },
  backButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  backPlaceholder: {
    width: 44,
    height: 44,
  },
  progressText: {
    color: '#8A8A8F',
    fontSize: 14,
    fontWeight: '600',
  },
  contentBody: {
    flex: 1,
  },
  stepWrapper: {
    flex: 1,
    width: width,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingBottom: 40,
    paddingTop: 8,
  },
  stepTitle: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '800',
    marginBottom: 12,
    letterSpacing: -0.5,
  },
  stepSubtitle: {
    color: '#8A8A8F',
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 28,
  },
  formGroup: {
    marginBottom: 28,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  label: {
    color: '#E8589A',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    marginBottom: 10,
  },
  counterText: {
    color: '#48484A',
    fontSize: 12,
    fontWeight: '600',
  },
  input: {
    backgroundColor: '#1C1C1E',
    height: 56,
    borderRadius: 14,
    paddingHorizontal: 16,
    color: '#FFFFFF',
    fontSize: 16,
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  dropdownTrigger: {
    backgroundColor: '#1C1C1E',
    height: 56,
    borderRadius: 14,
    paddingHorizontal: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  dropdownValue: {
    color: '#FFFFFF',
    fontSize: 16,
  },
  placeholderText: {
    color: '#48484A',
  },
  dropdownSheet: {
    backgroundColor: '#1C1C1E',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#2C2C2E',
    marginTop: 8,
    maxHeight: 200,
    overflow: 'scroll',
    padding: 8,
  },
  dropdownItem: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
  },
  dropdownItemActive: {
    backgroundColor: 'rgba(232, 88, 154, 0.1)',
  },
  dropdownItemText: {
    color: '#8A8A8F',
    fontSize: 16,
  },
  dropdownItemTextActive: {
    color: '#E8589A',
    fontWeight: '600',
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -4,
  },
  pillBtn: {
    backgroundColor: '#1C1C1E',
    borderRadius: 22,
    paddingHorizontal: 16,
    height: 44, // Accessible min 44px
    justifyContent: 'center',
    alignItems: 'center',
    marginHorizontal: 4,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  pillBtnActive: {
    backgroundColor: '#E8589A',
    borderColor: '#E8589A',
  },
  pillText: {
    color: '#8A8A8F',
    fontSize: 14,
    fontWeight: '600',
  },
  pillTextActive: {
    color: '#0D0D0D',
    fontWeight: '700',
  },
  textarea: {
    backgroundColor: '#1C1C1E',
    borderRadius: 14,
    padding: 16,
    color: '#FFFFFF',
    fontSize: 16,
    borderWidth: 1,
    borderColor: '#2C2C2E',
    height: 120,
    textAlignVertical: 'top',
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -4,
    marginBottom: 16,
  },
  tagItem: {
    backgroundColor: '#1C1C1E',
    borderRadius: 20,
    paddingHorizontal: 14,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginHorizontal: 4,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  tagItemActive: {
    backgroundColor: '#E8589A',
    borderColor: '#E8589A',
  },
  tagText: {
    color: '#8A8A8F',
    fontSize: 14,
    fontWeight: '600',
  },
  tagTextActive: {
    color: '#0D0D0D',
    fontWeight: '700',
  },
  selectionCounter: {
    color: '#8A8A8F',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 8,
  },
  photoContainer: {
    alignItems: 'center',
    marginVertical: 40,
  },
  avatarBorder: {
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: '#1C1C1E',
    borderWidth: 2,
    borderColor: '#2C2C2E',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
    shadowColor: '#E8589A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.15,
    shadowRadius: 10,
    elevation: 4,
  },
  avatarImage: {
    width: 156,
    height: 156,
    borderRadius: 78,
  },
  photoPlaceholder: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoUploadLabel: {
    color: '#48484A',
    fontSize: 14,
    fontWeight: '600',
    marginTop: 10,
  },
  avatarIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#E8589A',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'absolute',
    bottom: 2,
    right: 2,
    borderWidth: 2,
    borderColor: '#0D0D0D',
  },
  progressOverlay: {
    backgroundColor: '#1C1C1E',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: '#2C2C2E',
    alignItems: 'center',
  },
  progressTextLabel: {
    color: '#D1D1D6',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 10,
  },
  progressBgBar: {
    width: '100%',
    height: 6,
    backgroundColor: '#2C2C2E',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressIndicatorFill: {
    height: 6,
    backgroundColor: '#E8589A',
    borderRadius: 3,
  },
  cardPreview: {
    backgroundColor: '#1C1C1E',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#2C2C2E',
    overflow: 'hidden',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.3,
    shadowRadius: 15,
    elevation: 10,
    marginBottom: 20,
  },
  cardHeader: {
    height: 320,
    position: 'relative',
    backgroundColor: '#2C2C2E',
  },
  cardImage: {
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  cardImageFallback: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#1C1C1E',
  },
  fallbackLogo: {
    color: '#E8589A',
    fontSize: 48,
    fontWeight: '900',
  },
  cardDetailsBox: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(13, 13, 13, 0.75)',
    padding: 20,
    borderTopWidth: 1,
    borderTopColor: '#2C2C2E',
  },
  cardNameYear: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 4,
  },
  cardSubText: {
    color: '#8A8A8F',
    fontSize: 14,
    fontWeight: '600',
  },
  cardBody: {
    padding: 20,
  },
  cardLabel: {
    color: '#E8589A',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginBottom: 6,
    marginTop: 12,
  },
  cardBioText: {
    color: '#D1D1D6',
    fontSize: 15,
    lineHeight: 22,
    fontStyle: 'italic',
  },
  cardTagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -3,
    marginTop: 4,
  },
  cardTagChip: {
    backgroundColor: 'rgba(232, 88, 154, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(232, 88, 154, 0.2)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginHorizontal: 3,
    marginBottom: 6,
  },
  cardTagChipCount: {
    backgroundColor: '#2C2C2E',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginHorizontal: 3,
    marginBottom: 6,
  },
  cardTagText: {
    color: '#E8589A',
    fontSize: 12,
    fontWeight: '600',
  },
  errorText: {
    color: '#FF453A',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    marginTop: 16,
  },
  bottomControlBar: {
    paddingHorizontal: 24,
    paddingBottom: 36,
    paddingTop: 16,
    backgroundColor: '#0D0D0D',
  },
  nextButton: {
    height: 56,
    backgroundColor: '#E8589A',
    borderRadius: 28,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  nextText: {
    color: '#0D0D0D',
    fontSize: 16,
    fontWeight: '700',
    marginRight: 8,
  },
  finalizeButton: {
    height: 56,
    backgroundColor: '#E8589A',
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
  },
  finalizeText: {
    color: '#0D0D0D',
    fontSize: 16,
    fontWeight: '700',
  },
  addCustomInterestPill: {
    backgroundColor: '#1C1C1E',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#E8589A',
    borderRadius: 20,
    paddingHorizontal: 14,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginHorizontal: 4,
    marginBottom: 8,
    flexDirection: 'row',
  },
  addCustomInterestText: {
    color: '#E8589A',
    fontSize: 14,
    fontWeight: '600',
  },
  customInterestInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 16,
    backgroundColor: '#1C1C1E',
    borderWidth: 1,
    borderColor: '#2C2C2E',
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
    color: '#0D0D0D',
    fontSize: 13,
    fontWeight: '700',
  },
  cancelCustomInterestBtn: {
    padding: 6,
  },
  customBranchContainer: {
    marginTop: 16,
    backgroundColor: '#1C1C1E',
    borderWidth: 1,
    borderColor: '#2C2C2E',
    borderRadius: 14,
    padding: 16,
  },
  customBranchLabel: {
    color: '#E8589A',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  customBranchInput: {
    color: '#FFFFFF',
    fontSize: 16,
    height: 48,
    paddingHorizontal: 12,
    backgroundColor: '#0D0D0D',
    borderWidth: 1,
    borderColor: '#2C2C2E',
    borderRadius: 10,
  },
});
