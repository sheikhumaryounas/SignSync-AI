import React, { useEffect, useRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  StyleSheet,
  View,
} from 'react-native';
import { palette, themedStyles } from '../theme';
import { AppLogo } from '../components/AppLogo';

interface SplashScreenProps {
  onFinish: () => void;
}

const SplashScreen: React.FC<SplashScreenProps> = ({ onFinish }) => {
  const scale = useRef(new Animated.Value(0.75)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    let finished = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // With "reduce motion" on, the logo just appears and the app opens sooner (WCAG 2.3.3).
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (finished) return;
        if (reduce) {
          scale.setValue(1);
          opacity.setValue(1);
          timer = setTimeout(onFinish, 800);
          return;
        }
        animate();
        timer = setTimeout(onFinish, 2200);
      });
    return () => {
      finished = true;
      if (timer) clearTimeout(timer);
    };
  }, [onFinish, opacity, scale]);

  function animate() {
    Animated.parallel([
      Animated.spring(scale, {
        toValue: 1,
        friction: 6,
        tension: 50,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 800,
        useNativeDriver: true,
      }),
    ]).start();

    // Subtle pulse loop
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1.05,
          duration: 900,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 900,
          useNativeDriver: true,
        }),
      ])
    ).start();
  }

  return (
    <View style={styles.container}>
      {/* Background radial glow */}
      <View style={styles.glowCircle} />

      <Animated.View
        style={[
          styles.logoContainer,
          {
            transform: [{ scale }, { scale: pulse }],
            opacity,
          },
        ]}
      >
        <AppLogo size="large" showTagline />
      </Animated.View>
    </View>
  );
};

const styles = themedStyles(() => ({
  container: {
    flex: 1,
    // Matches the white native splash so the hand-off is seamless.
    backgroundColor: palette.surface,
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  glowCircle: {
    position: 'absolute',
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: palette.tealTint,
  },
  logoContainer: {
    alignItems: 'center',
    paddingHorizontal: 24,
  },
}));

export default SplashScreen;