import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet } from 'react-native';
import type { AppTheme } from '../theme';
import { BrandLogo } from './BrandLogo';

export interface SplashOverlayProps {
  theme: AppTheme;
  onFinish: () => void;
}

export function SplashOverlay({ theme, onFinish }: SplashOverlayProps) {
  const opacity = useRef(new Animated.Value(1)).current;
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

  useEffect(() => {
    let cancelled = false;
    let settled = false;

    const complete = () => {
      if (cancelled || settled) return;
      settled = true;
      onFinishRef.current();
    };

    const fade = Animated.timing(opacity, {
      toValue: 0,
      duration: 90,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });

    const fallbackTimer = setTimeout(complete, 120);

    AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (cancelled) return;
        if (reduced) {
          complete();
          return;
        }
        fade.start(() => {
          complete();
        });
      })
      .catch(() => {
        if (cancelled) return;
        fade.start(() => {
          complete();
        });
      });

    return () => {
      cancelled = true;
      clearTimeout(fallbackTimer);
      fade.stop();
    };
  }, [opacity]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.overlay,
        {
          backgroundColor: theme.bg,
          opacity,
        },
      ]}
    >
      <BrandLogo size={72} theme={theme} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
