import React, { useState, useEffect, useRef } from 'react';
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
import { useAuthStore } from '../../stores/authStore';
import { RouteProp } from '@react-navigation/native';
import { StackNavigationProp } from '@react-navigation/stack';

type OTPScreenRouteProp = RouteProp<{ OTP: { email: string; collegeId: string | null } }, 'OTP'>;
type OTPScreenNavigationProp = StackNavigationProp<any, 'OTP'>;

interface Props {
  route: OTPScreenRouteProp;
  navigation: OTPScreenNavigationProp;
}

export default function OTPScreen({ route, navigation }: Props) {
  const { email, collegeId } = route.params;

  const [otp, setOtp] = useState<string[]>(Array(6).fill(''));
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resendTimer, setResendTimer] = useState(30);

  // References to the 6 TextInput boxes for clean focusing
  const inputRefs = useRef<Array<TextInput | null>>([]);

  useEffect(() => {
    // 1. Trigger Supabase OTP generation on mount
    handleSendOTP();
  }, []);

  // 30s Countdown timer for OTP Resend
  useEffect(() => {
    let interval: any;
    if (resendTimer > 0) {
      interval = setInterval(() => {
        setResendTimer((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [resendTimer]);

  const handleSendOTP = async () => {
    setErrorMsg(null);
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email,
        options: {
          shouldCreateUser: true,
        },
      });

      if (error) {
        console.error('Error signing in with OTP:', error.message);
        setErrorMsg(error.message || 'Failed to trigger verification code.');
      }
    } catch (err) {
      console.error('OTP trigger exception:', err);
      setErrorMsg('Failed to reach authentication servers.');
    }
  };

  const handleResend = () => {
    if (resendTimer === 0) {
      setResendTimer(30);
      handleSendOTP();
    }
  };

  const handleChangeText = (text: string, index: number) => {
    // Ensure only digits are captured
    const cleanText = text.replace(/[^0-9]/g, '');
    const newOtp = [...otp];
    newOtp[index] = cleanText;
    setOtp(newOtp);

    // Auto-focus next input if we typed a number
    if (cleanText.length > 0 && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }

    // Auto-submit OTP if all 6 boxes are completed
    const completedOtp = newOtp.join('');
    if (completedOtp.length === 6) {
      handleVerifyOTP(completedOtp);
    }
  };

  const handleKeyPress = (e: any, index: number) => {
    // Auto-focus previous box if deleting an empty input
    if (e.nativeEvent.key === 'Backspace') {
      if (otp[index] === '' && index > 0) {
        inputRefs.current[index - 1]?.focus();
      }
    }
  };

  const handleVerifyOTP = async (tokenString?: string) => {
    const finalToken = tokenString || otp.join('');
    if (finalToken.length !== 6) {
      setErrorMsg('Please enter all 6 verification digits.');
      return;
    }

    Keyboard.dismiss();
    setErrorMsg(null);
    setIsLoading(true);

    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: email,
        token: finalToken,
        type: 'email',
      });

      if (error) {
        setIsLoading(false);
        setErrorMsg(error.message || 'Invalid or expired OTP code.');
        return;
      }

      if (data && data.user) {
        // Fetch user profile status
        const { data: profile, error: profileError } = await supabase
          .from('profiles')
          .select('is_profile_complete, college_id')
          .eq('id', data.user.id)
          .maybeSingle();

        if (profileError) {
          console.error('Error loading verification profile:', profileError);
        }

        // If profile does not exist, insert a default placeholder profile linked to the verified collegeId
        if (!profile && !profileError) {
          const emailParts = email.split('@');
          const placeholderName = emailParts[0].charAt(0).toUpperCase() + emailParts[0].slice(1);
          
          const { error: createError } = await supabase
            .from('profiles')
            .insert({
              id: data.user.id,
              email: email.trim().toLowerCase(),
              college_id: collegeId || '6270c513-696c-41bc-bb9a-3fa281986809',
              name: placeholderName,
              is_profile_complete: false,
            });

          if (createError) {
            console.error('Error creating placeholder profile:', createError);
            setErrorMsg('Failed to initialize profile. Please try again.');
            setIsLoading(false);
            return;
          }
        }

        // Force-refresh the auth store to fetch the newly created profile placeholder
        await useAuthStore.getState().refreshProfile();

        // Clean up loading state. The RootNavigator will automatically route the user
        // based on the declarative auth store state (Zustand updates on session state changes).
        setIsLoading(false);
      } else {
        setIsLoading(false);
        setErrorMsg('Authentication failed.');
      }
    } catch (err) {
      console.error('Verification exception error:', err);
      setIsLoading(false);
      setErrorMsg('An unexpected authentication error occurred.');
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
            
            {/* Header Content */}
            <View style={styles.header}>
              <Text style={styles.title}>Enter verification code</Text>
              <Text style={styles.subtitle}>
                We sent a 6-digit OTP code to <Text style={styles.highlight}>{email}</Text>. Please check your inbox.
              </Text>
            </View>

            {/* OTP Input Grid */}
            <View style={styles.otpSection}>
              <View style={styles.otpGrid}>
                {otp.map((digit, index) => (
                  <TextInput
                    key={index}
                    ref={(ref) => (inputRefs.current[index] = ref)}
                    style={[
                      styles.otpBox,
                      digit ? styles.otpBoxFilled : null,
                      errorMsg ? styles.otpBoxError : null,
                    ]}
                    value={digit}
                    onChangeText={(text) => handleChangeText(text, index)}
                    onKeyPress={(e) => handleKeyPress(e, index)}
                    keyboardType="number-pad"
                    maxLength={1}
                    autoFocus={index === 0}
                    selectTextOnFocus
                    editable={!isLoading}
                    accessibilityLabel={`OTP digit ${index + 1}`}
                  />
                ))}
              </View>

              {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}
            </View>

            {/* Footer and Resend Options */}
            <View style={styles.footer}>
              {isLoading ? (
                <View style={styles.loadingBox}>
                  <ActivityIndicator size="small" color="#E8589A" />
                  <Text style={styles.loadingText}>Verifying credentials...</Text>
                </View>
              ) : (
                <View style={styles.actionBlock}>
                  <TouchableOpacity
                    style={[styles.verifyButton, otp.join('').length !== 6 ? styles.verifyButtonDisabled : null]}
                    onPress={() => handleVerifyOTP()}
                    disabled={otp.join('').length !== 6}
                    accessibilityLabel="Verify OTP and login"
                    accessibilityRole="button"
                  >
                    <Text style={styles.verifyButtonText}>Verify & Login</Text>
                  </TouchableOpacity>

                  <View style={styles.resendContainer}>
                    <Text style={styles.resendPrompt}>Didn't receive the email?</Text>
                    {resendTimer > 0 ? (
                      <Text style={styles.timerText}>Resend in {resendTimer}s</Text>
                    ) : (
                      <TouchableOpacity 
                        style={styles.resendBtn} 
                        onPress={handleResend}
                        accessibilityLabel="Resend OTP code"
                        accessibilityRole="button"
                      >
                        <Text style={styles.resendText}>Resend OTP</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}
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
  highlight: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
  otpSection: {
    flex: 1,
    justifyContent: 'center',
    marginVertical: 24,
  },
  otpGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  otpBox: {
    backgroundColor: '#1C1C1E',
    width: 48,
    height: 56, // Premium size and clean touch hits
    borderRadius: 12,
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
    borderWidth: 1.5,
    borderColor: '#2C2C2E',
  },
  otpBoxFilled: {
    borderColor: '#E8589A',
  },
  otpBoxError: {
    borderColor: '#FF453A',
  },
  errorText: {
    color: '#FF453A',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  footer: {
    marginBottom: 36,
  },
  loadingBox: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    height: 56,
  },
  loadingText: {
    color: '#E8589A',
    fontSize: 15,
    fontWeight: '600',
    marginLeft: 12,
  },
  actionBlock: {
    width: '100%',
  },
  verifyButton: {
    height: 56,
    backgroundColor: '#E8589A',
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  verifyButtonDisabled: {
    opacity: 0.5,
  },
  verifyButtonText: {
    color: '#0D0D0D',
    fontSize: 16,
    fontWeight: '700',
  },
  resendContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  resendPrompt: {
    color: '#48484A',
    fontSize: 14,
    marginRight: 6,
  },
  timerText: {
    color: '#8A8A8F',
    fontSize: 14,
    fontWeight: '600',
  },
  resendBtn: {
    minHeight: 44, // Accessible target
    justifyContent: 'center',
  },
  resendText: {
    color: '#E8589A',
    fontSize: 14,
    fontWeight: '700',
  },
});
