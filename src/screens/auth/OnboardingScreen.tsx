import React, { useState, useRef } from 'react';
import { 
  View, 
  StyleSheet, 
  Text, 
  FlatList, 
  Dimensions, 
  TouchableOpacity, 
  
  StatusBar
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StackNavigationProp } from '@react-navigation/stack';

const { width } = Dimensions.get('window');

type OnboardingScreenNavigationProp = StackNavigationProp<any, 'Onboarding'>;

interface Props {
  navigation: OnboardingScreenNavigationProp;
}

interface Slide {
  id: string;
  title: string;
  description: string;
  icon: string;
  gradientText?: string;
}

const SLIDES: Slide[] = [
  {
    id: '1',
    title: 'Your campus,\nyour people',
    description: 'Find dates, close friends, or networking connections in your exact college community. Swiping feels natural and strictly exclusive.',
    icon: '⚡',
  },
  {
    id: '2',
    title: 'The crush list',
    description: 'Add secret crushes. We will only notify both of you if it is a mutual connection, keeping your secret perfectly safe.',
    icon: '💖',
  },
  {
    id: '3',
    title: 'Only your college',
    description: 'We verify student credentials with college emails, making sure the environment is safe, genuine, and college-student exclusive.',
    icon: '🎓',
  },
];

export default function OnboardingScreen({ navigation }: Props) {
  const [activeIndex, setActiveIndex] = useState(0);
  const flatListRef = useRef<FlatList<Slide>>(null);

  const handleScroll = (event: any) => {
    const scrollPosition = event.nativeEvent.contentOffset.x;
    const index = Math.round(scrollPosition / width);
    setActiveIndex(index);
  };

  const handleNext = () => {
    if (activeIndex < SLIDES.length - 1) {
      flatListRef.current?.scrollToIndex({
        index: activeIndex + 1,
        animated: true,
      });
    } else {
      navigation.navigate('Signup');
    }
  };

  const handleSkip = () => {
    navigation.navigate('Signup');
  };

  const renderSlide = ({ item }: { item: Slide }) => {
    return (
      <View style={styles.slideContainer}>
        <View style={styles.iconCircle}>
          <Text style={styles.icon}>{item.icon}</Text>
        </View>
        <Text style={styles.title}>{item.title}</Text>
        <Text style={styles.description}>{item.description}</Text>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0D0D0D" />
      
      {/* Top Header Row with Skip Button */}
      <View style={styles.header}>
        {activeIndex < SLIDES.length - 1 ? (
          <TouchableOpacity 
            style={styles.skipButton} 
            onPress={handleSkip}
            accessibilityLabel="Skip onboarding"
            accessibilityRole="button"
          >
            <Text style={styles.skipText}>Skip</Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.skipPlaceholder} />
        )}
      </View>

      {/* Swipeable FlatList Paging */}
      <FlatList
        ref={flatListRef}
        data={SLIDES}
        renderItem={renderSlide}
        keyExtractor={(item) => item.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onScroll={handleScroll}
        scrollEventThrottle={16}
        decelerationRate="fast"
      />

      {/* Bottom Control Bar */}
      <View style={styles.footer}>
        {/* Pagination Dots */}
        <View style={styles.pagination}>
          {SLIDES.map((_, index) => (
            <View
              key={index}
              style={[
                styles.dot,
                activeIndex === index ? styles.activeDot : styles.inactiveDot
              ]}
            />
          ))}
        </View>

        {/* Action Button CTA */}
        <TouchableOpacity
          style={styles.ctaButton}
          onPress={handleNext}
          accessibilityLabel={activeIndex === SLIDES.length - 1 ? "Get Started" : "Next Slide"}
          accessibilityRole="button"
        >
          <Text style={styles.ctaText}>
            {activeIndex === SLIDES.length - 1 ? 'Get Started' : 'Next'}
          </Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0D0D0D',
  },
  header: {
    height: 48,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  skipButton: {
    minWidth: 60,
    minHeight: 44, // Proper 44px accessible touch target
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  skipText: {
    color: '#8A8A8F',
    fontSize: 16,
    fontWeight: '600',
  },
  skipPlaceholder: {
    width: 60,
    height: 44,
  },
  slideContainer: {
    width: width,
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 36,
  },
  iconCircle: {
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(232, 88, 154, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 48,
    borderWidth: 1.5,
    borderColor: 'rgba(232, 88, 154, 0.25)',
  },
  icon: {
    fontSize: 64,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 32,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 40,
    marginBottom: 16,
    letterSpacing: -0.5,
  },
  description: {
    color: '#8A8A8F',
    fontSize: 16,
    textAlign: 'center',
    lineHeight: 24,
    fontWeight: '400',
    opacity: 0.9,
  },
  footer: {
    paddingHorizontal: 24,
    paddingBottom: 36,
    flexDirection: 'column',
    alignItems: 'center',
  },
  pagination: {
    flexDirection: 'row',
    marginBottom: 32,
    height: 10,
    alignItems: 'center',
  },
  dot: {
    height: 8,
    borderRadius: 4,
    marginHorizontal: 5,
  },
  activeDot: {
    width: 24,
    backgroundColor: '#E8589A',
  },
  inactiveDot: {
    width: 8,
    backgroundColor: '#3A3A3C',
  },
  ctaButton: {
    width: '100%',
    height: 56, // Accessible and bold touch target height
    backgroundColor: '#E8589A',
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#E8589A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 6,
  },
  ctaText: {
    color: '#0D0D0D',
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
});
