import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import type { AppTheme } from '../theme';
import { BrandLogo } from './BrandLogo';

interface SplashOverlayProps {
  theme: AppTheme;
  onFinish: () => void;
}

export function SplashOverlay({ theme, onFinish }: SplashOverlayProps) {
  const [exiting, setExiting] = useState(false);

  const containerOpacity = useRef(new Animated.Value(1)).current;
  const containerScale = useRef(new Animated.Value(1)).current;

  const bracketScale = useRef(new Animated.Value(1.32)).current;
  const bracketOpacity = useRef(new Animated.Value(0)).current;

  const logoScale = useRef(new Animated.Value(0.7)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;

  const titleOpacity = useRef(new Animated.Value(0)).current;
  const titleY = useRef(new Animated.Value(12)).current;

  const tagOpacity = useRef(new Animated.Value(0)).current;
  const tagY = useRef(new Animated.Value(8)).current;

  const lineScaleX = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let cancelled = false;

    const intro = Animated.sequence([
      // 1. Viewfinder focus lock + logo spring
      Animated.parallel([
        Animated.timing(bracketOpacity, {
          toValue: 1,
          duration: 360,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.spring(bracketScale, {
          toValue: 1,
          tension: 120,
          friction: 14,
          useNativeDriver: true,
        }),
        Animated.timing(logoOpacity, {
          toValue: 1,
          duration: 320,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.spring(logoScale, {
          toValue: 1,
          tension: 140,
          friction: 13,
          useNativeDriver: true,
        }),
      ]),

      // 2. Wordmark, tagline, and hairline rule reveal
      Animated.stagger(90, [
        Animated.parallel([
          Animated.timing(titleOpacity, {
            toValue: 1,
            duration: 300,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(titleY, {
            toValue: 0,
            duration: 320,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
        Animated.parallel([
          Animated.timing(tagOpacity, {
            toValue: 1,
            duration: 280,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(tagY, {
            toValue: 0,
            duration: 300,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(lineScaleX, {
            toValue: 1,
            duration: 360,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
      ]),

      // 3. Brief editorial hold before dissolving into the gallery
      Animated.delay(380),
    ]);

    intro.start(({ finished }) => {
      if (!finished || cancelled) return;
      setExiting(true);

      Animated.parallel([
        Animated.timing(containerOpacity, {
          toValue: 0,
          duration: 360,
          easing: Easing.inOut(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(containerScale, {
          toValue: 1.05,
          duration: 380,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(({ finished: exitDone }) => {
        if (exitDone && !cancelled) {
          onFinish();
        }
      });
    });

    return () => {
      cancelled = true;
      intro.stop();
    };
  }, [
    bracketOpacity,
    bracketScale,
    containerOpacity,
    containerScale,
    lineScaleX,
    logoOpacity,
    logoScale,
    onFinish,
    tagOpacity,
    tagY,
    titleOpacity,
    titleY,
  ]);

  const bracketColor = theme.isDark ? 'rgba(244, 244, 245, 0.34)' : 'rgba(9, 9, 11, 0.28)';

  return (
    <Animated.View
      pointerEvents={exiting ? 'none' : 'auto'}
      style={[
        styles.overlay,
        {
          backgroundColor: theme.bg,
          opacity: containerOpacity,
          transform: [{ scale: containerScale }],
        },
      ]}
    >
      <View style={styles.centerStage}>
        {/* Camera Viewfinder Focus Frame + Logo */}
        <View style={styles.reticleWrap}>
          <Animated.View
            style={[
              styles.bracketsBox,
              {
                opacity: bracketOpacity,
                transform: [{ scale: bracketScale }],
              },
            ]}
          >
            <View style={[styles.corner, styles.topLeft, { borderColor: bracketColor }]} />
            <View style={[styles.corner, styles.topRight, { borderColor: bracketColor }]} />
            <View style={[styles.corner, styles.bottomLeft, { borderColor: bracketColor }]} />
            <View style={[styles.corner, styles.bottomRight, { borderColor: bracketColor }]} />
          </Animated.View>

          <Animated.View
            style={{
              opacity: logoOpacity,
              transform: [{ scale: logoScale }],
            }}
          >
            <BrandLogo size={90} theme={theme} />
          </Animated.View>
        </View>

        {/* Brand Title & Tagline */}
        <Animated.Text
          style={[
            styles.wordmark,
            {
              color: theme.text,
              opacity: titleOpacity,
              transform: [{ translateY: titleY }],
            },
          ]}
        >
          Free Walls
        </Animated.Text>

        <Animated.View
          style={[
            styles.taglineWrap,
            {
              opacity: tagOpacity,
              transform: [{ translateY: tagY }],
            },
          ]}
        >
          <Text style={[styles.tagline, { color: theme.textSubtle }]}>
            FREE FOREVER · ORIGINAL FULL QUALITY
          </Text>
          <Animated.View
            style={[
              styles.accentRule,
              {
                backgroundColor: theme.border,
                transform: [{ scaleX: lineScaleX }],
              },
            ]}
          />
        </Animated.View>
      </View>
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
  centerStage: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  reticleWrap: {
    width: 132,
    height: 132,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
  },
  bracketsBox: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  corner: {
    position: 'absolute',
    width: 18,
    height: 18,
  },
  topLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderTopLeftRadius: 6,
  },
  topRight: {
    top: 0,
    right: 0,
    borderTopWidth: 2,
    borderRightWidth: 2,
    borderTopRightRadius: 6,
  },
  bottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 2,
    borderLeftWidth: 2,
    borderBottomLeftRadius: 6,
  },
  bottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 2,
    borderRightWidth: 2,
    borderBottomRightRadius: 6,
  },
  wordmark: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.7,
  },
  taglineWrap: {
    alignItems: 'center',
    marginTop: 8,
    gap: 12,
  },
  tagline: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 1.4,
    textAlign: 'center',
  },
  accentRule: {
    width: 56,
    height: 1.5,
    borderRadius: 1,
  },
});
