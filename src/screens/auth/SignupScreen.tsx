import React, { useState } from 'react';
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
  
  StatusBar
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '../../lib/supabase';
import { StackNavigationProp } from '@react-navigation/stack';
import { useNetworkState } from '../../hooks/useNetworkState';

type SignupScreenNavigationProp = StackNavigationProp<any, 'Signup'>;

interface Props {
  navigation: SignupScreenNavigationProp;
}

export default function SignupScreen({ navigation }: Props) {
  const [email, setEmail] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // States to handle college ecosystem bootstrap approval
  const [showConfirmBootstrap, setShowConfirmBootstrap] = useState(false);
  const [pendingCollegeData, setPendingCollegeData] = useState<{
    id: string;
    name: string;
  } | null>(null);

  const { isConnected } = useNetworkState();

  const handleValidateEmail = async () => {
    Keyboard.dismiss();
    setErrorMsg(null);
    setSuccessMsg(null);
    setShowConfirmBootstrap(false);

    if (!email.trim()) {
      setErrorMsg('Please enter your email address.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      setErrorMsg('Please enter a valid email format.');
      return;
    }

    // Local client-side blacklist check for known personal/free email domains
    const blacklistedDomains = new Set([
      'gmail.com', 'gmail.co.in', 'gmail.in', 'googlemail.com',
      'yahoo.com', 'yahoo.co.in', 'yahoo.in',
      'hotmail.com', 'hotmail.co.in', 'hotmail.in',
      'outlook.com', 'outlook.in', 'live.com', 'live.in', 'msn.com',
      'rediffmail.com', 'rediff.com',
      'icloud.com', 'me.com', 'mac.com',
      'zoho.com', 'zoho.in',
      'protonmail.com', 'protonmail.ch', 'proton.me',
      'mail.com', 'gmx.com', 'gmx.net',
      'yandex.com', 'yandex.ru',
      'aol.com', 'fastmail.com', 'hushmail.com', 'tutanota.com'
    ]);
    const extractedDomain = email.trim().toLowerCase().split('@')[1];
    if (blacklistedDomains.has(extractedDomain)) {
      setErrorMsg('Please use your college email address.');
      return;
    }

    // Pre-flight guard check: verify internet connectivity
    if (isConnected === false) {
      setErrorMsg('No internet connection. Please check your network settings and try again.');
      return;
    }

    setIsLoading(true);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 20000); // 20s timeout to allow cold starts

    try {
      const response = await fetch(
        `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/validate-college-email`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key',
            'Authorization': `Bearer ${process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'placeholder-anon-key'}`,
          },
          body: JSON.stringify({ email: email.trim().toLowerCase() }),
          signal: controller.signal,
        }
      );

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errData = await response.json().catch(() => null);
        console.error('Validation server returned error status:', response.status, errData);
        setErrorMsg(errData?.error || 'Validation failed. Please try again.');
        setIsLoading(false);
        return;
      }

      const data = await response.json();

      if (data) {
        if (data.allowed) {
          // Success: College verified and active
          setSuccessMsg(`Welcome, ${data.college_name} student! 🎓`);
          setTimeout(() => {
            setIsLoading(false);
            setSuccessMsg(null);
            navigation.navigate('OTP', { email: email.trim().toLowerCase(), collegeId: data.college_id });
          }, 1500);
        } else if (data.reason === 'personal_email') {
          setIsLoading(false);
          setErrorMsg('Please use your official college email, not a personal email (like Gmail or Yahoo).');
        } else if (data.reason === 'coming_soon') {
          setIsLoading(false);
          setErrorMsg('Your college is coming soon! Hang tight.');
        } else if (data.reason === 'college_not_found' || data.reason === 'not_educational') {
          setIsLoading(false);
          // College domain bootstrap waitlist trigger for any non-personal institutional domain
          const domainPrefix = extractedDomain.split('.')[0];
          const derivedName = domainPrefix.charAt(0).toUpperCase() + domainPrefix.slice(1);
          setPendingCollegeData({
            id: data.college_id || '6270c513-696c-41bc-bb9a-3fa281986809',
            name: data.college_name || derivedName,
          });
          setShowConfirmBootstrap(true);
        } else {
          setIsLoading(false);
          setErrorMsg(data.message || 'Email validation failed.');
        }
      } else {
        setIsLoading(false);
        setErrorMsg('Invalid response from validation server.');
      }
    } catch (err: any) {
      clearTimeout(timeoutId);
      console.error('Validation unexpected exception:', err);
      if (err?.name === 'AbortError') {
        setErrorMsg('Connection timed out. If you just opened the app, our servers might be waking up. Please try again in a few seconds.');
      } else {
        setErrorMsg('Network error. Check your internet connection.');
      }
      setIsLoading(false);
    }
  };

  const handleConfirmBootstrap = () => {
    if (pendingCollegeData) {
      const { id } = pendingCollegeData;
      setShowConfirmBootstrap(false);
      setPendingCollegeData(null);
      navigation.navigate('OTP', { email: email.trim().toLowerCase(), collegeId: id });
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0D0D0D" />
      <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.keyboardContainer}
        >
          <View style={styles.inner}>
            
            {/* Top Header */}
            <View style={styles.header}>
              <Text style={styles.title}>What's your college email?</Text>
              <Text style={styles.subtitle}>
                We only allow verified college domains to keep the community exclusive and authentic.
              </Text>
            </View>

            {/* Form Fields */}
            <View style={styles.form}>
              <View style={styles.inputContainer}>
                <TextInput
                  style={[
                    styles.input,
                    errorMsg ? styles.inputError : null,
                    successMsg ? styles.inputSuccess : null,
                  ]}
                  placeholder="name@college.edu.in"
                  placeholderTextColor="#48484A"
                  value={email}
                  onChangeText={(text) => {
                    setEmail(text);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!isLoading && !showConfirmBootstrap}
                  accessibilityLabel="College email input"
                />
              </View>

              {/* Inline Messages */}
              {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}
              {successMsg && <Text style={styles.successText}>{successMsg}</Text>}

              {/* Bootstrap Waitlist Confirmation Box */}
              {showConfirmBootstrap && pendingCollegeData && (
                <View style={styles.confirmBox}>
                  <Text style={styles.confirmTitle}>Start the ecosystem! 🚀</Text>
                  <Text style={styles.confirmMessage}>
                    Lowkey Social hasn't launched at your college yet. Be the founding member from{' '}
                    <Text style={styles.highlight}>{pendingCollegeData.name}</Text>! Join the waitlist and start the local ecosystem.
                  </Text>
                  <View style={styles.confirmActions}>
                    <TouchableOpacity
                      style={styles.cancelConfirmBtn}
                      onPress={() => setShowConfirmBootstrap(false)}
                      accessibilityLabel="Cancel signup"
                      accessibilityRole="button"
                    >
                      <Text style={styles.cancelConfirmText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.okConfirmBtn}
                      onPress={handleConfirmBootstrap}
                      accessibilityLabel="Confirm and join waitlist"
                      accessibilityRole="button"
                    >
                      <Text style={styles.okConfirmText}>Join Waitlist</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {/* Submit CTA */}
              {!showConfirmBootstrap && (
                <TouchableOpacity
                  style={[styles.submitButton, !email.trim() || isLoading ? styles.submitButtonDisabled : null]}
                  onPress={handleValidateEmail}
                  disabled={!email.trim() || isLoading}
                  accessibilityLabel="Validate email address"
                  accessibilityRole="button"
                >
                  {isLoading ? (
                    <ActivityIndicator size="small" color="#0D0D0D" />
                  ) : (
                    <Text style={styles.submitText}>Continue</Text>
                  )}
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.footer}>
              <Text style={styles.footerText}>
                By signing up, you agree to our{' '}
                <Text 
                  style={styles.linkText} 
                  onPress={() => navigation.navigate('TermsOfService' as any)}
                >
                  Terms of Service
                </Text>{' '}
                and{' '}
                <Text 
                  style={styles.linkText} 
                  onPress={() => navigation.navigate('PrivacyPolicy' as any)}
                >
                  Privacy Policy
                </Text>.
              </Text>
            </View>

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
  keyboardContainer: {
    flex: 1,
  },
  inner: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingTop: 36,
  },
  header: {
    marginTop: 24,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '800',
    marginBottom: 12,
    letterSpacing: -0.5,
  },
  subtitle: {
    color: '#8A8A8F',
    fontSize: 15,
    lineHeight: 22,
  },
  form: {
    flex: 1,
    justifyContent: 'center',
    marginVertical: 24,
  },
  inputContainer: {
    marginBottom: 12,
  },
  input: {
    backgroundColor: '#1C1C1E',
    height: 56, // Accessible hit size
    borderRadius: 14,
    paddingHorizontal: 16,
    color: '#FFFFFF',
    fontSize: 16,
    borderWidth: 1,
    borderColor: '#2C2C2E',
  },
  inputError: {
    borderColor: '#FF453A',
  },
  inputSuccess: {
    borderColor: '#E8589A',
  },
  errorText: {
    color: '#FF453A',
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 4,
    marginBottom: 16,
  },
  successText: {
    color: '#E8589A',
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 4,
    marginBottom: 16,
  },
  submitButton: {
    height: 56, // 44px+ Accessible touch height
    backgroundColor: '#E8589A',
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 16,
  },
  submitButtonDisabled: {
    opacity: 0.5,
  },
  submitText: {
    color: '#0D0D0D',
    fontSize: 16,
    fontWeight: '700',
  },
  footer: {
    marginBottom: 24,
  },
  footerText: {
    color: '#48484A',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  linkText: {
    color: '#E8589A',
    textDecorationLine: 'underline',
    fontWeight: '600',
  },
  confirmBox: {
    backgroundColor: '#1C1C1E',
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: 'rgba(232, 88, 154, 0.3)',
    marginBottom: 16,
  },
  confirmTitle: {
    color: '#E8589A',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
  },
  confirmMessage: {
    color: '#D1D1D6',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 20,
  },
  highlight: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  confirmActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  cancelConfirmBtn: {
    paddingHorizontal: 16,
    minHeight: 44, // Accessible target
    justifyContent: 'center',
    marginRight: 12,
  },
  cancelConfirmText: {
    color: '#8A8A8F',
    fontSize: 15,
    fontWeight: '600',
  },
  okConfirmBtn: {
    backgroundColor: '#E8589A',
    borderRadius: 22,
    paddingHorizontal: 20,
    minHeight: 44, // Accessible target
    justifyContent: 'center',
    alignItems: 'center',
  },
  okConfirmText: {
    color: '#0D0D0D',
    fontSize: 15,
    fontWeight: '700',
  },
});
