import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { GlassContainer, GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Ionicons } from '@expo/vector-icons';
import type { AppTheme } from '../theme';
import type { GalleryTab } from '../types/wallpaper';
import { hapticLight, hapticSelection } from '../utils/haptics';

interface LiquidGlassNavbarProps {
  activeTab: GalleryTab;
  favoritesCount: number;
  userPhotoUrl: string | null;
  isSignedIn: boolean;
  hidden: boolean;
  theme: AppTheme;
  onSelectTab: (tab: GalleryTab) => void;
  onPressUpload: () => void;
}

const TABS: {
  key: GalleryTab;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  activeIcon: keyof typeof Ionicons.glyphMap;
}[] = [
  { key: 'explore', label: 'Explore', icon: 'compass-outline', activeIcon: 'compass' },
  { key: 'favorites', label: 'Favorites', icon: 'heart-outline', activeIcon: 'heart' },
  { key: 'profile', label: 'Profile', icon: 'person-outline', activeIcon: 'person' },
];

const PILL_PADDING = 5;
const PILL_HEIGHT = 60;
const ORB_SIZE = 54;
const STACK_GAP = 10;

export function LiquidGlassNavbar({
  activeTab,
  favoritesCount,
  userPhotoUrl,
  isSignedIn,
  hidden,
  theme,
  onSelectTab,
  onPressUpload,
}: LiquidGlassNavbarProps) {
  const insets = useSafeAreaInsets();
  const [reduceTransparency, setReduceTransparency] = useState(false);
  const [pillWidth, setPillWidth] = useState(0);

  const activeIndex = Math.max(
    0,
    TABS.findIndex((t) => t.key === activeTab),
  );

  const indicatorX = useRef(new Animated.Value(0)).current;
  const uploadScale = useRef(new Animated.Value(1)).current;
  const hideProgress = useRef(new Animated.Value(hidden ? 1 : 0)).current;

  const useNativeGlass = Platform.OS === 'ios' && isLiquidGlassAvailable() && !reduceTransparency;

  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceTransparencyEnabled()
      .then((enabled) => {
        if (mounted) setReduceTransparency(enabled);
      })
      .catch(() => {});

    const sub = AccessibilityInfo.addEventListener(
      'reduceTransparencyChanged',
      (enabled) => setReduceTransparency(enabled),
    );
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  const segmentWidth =
    pillWidth > PILL_PADDING * 2 ? (pillWidth - PILL_PADDING * 2) / TABS.length : 0;

  useEffect(() => {
    if (segmentWidth <= 0) return;
    Animated.spring(indicatorX, {
      toValue: activeIndex * segmentWidth,
      useNativeDriver: true,
      tension: 170,
      friction: 20,
    }).start();
  }, [activeIndex, indicatorX, segmentWidth]);

  useEffect(() => {
    Animated.spring(hideProgress, {
      toValue: hidden ? 1 : 0,
      useNativeDriver: true,
      tension: 150,
      friction: 19,
    }).start();
  }, [hidden, hideProgress]);

  const handlePillLayout = (e: LayoutChangeEvent) => {
    const nextWidth = e.nativeEvent.layout.width;
    if (Math.abs(nextWidth - pillWidth) > 1) {
      setPillWidth(nextWidth);
      const nextSegment = (nextWidth - PILL_PADDING * 2) / TABS.length;
      indicatorX.setValue(activeIndex * nextSegment);
    }
  };

  const handleSelect = (tab: GalleryTab) => {
    if (tab !== activeTab) {
      hapticSelection();
      onSelectTab(tab);
    } else {
      hapticLight();
    }
  };

  const handleUploadPressIn = () => {
    Animated.spring(uploadScale, {
      toValue: 0.92,
      useNativeDriver: true,
      tension: 250,
      friction: 16,
    }).start();
  };

  const handleUploadPressOut = () => {
    Animated.spring(uploadScale, {
      toValue: 1,
      useNativeDriver: true,
      tension: 220,
      friction: 16,
    }).start();
  };

  const pillContent = (
    <View style={styles.pillInner} onLayout={handlePillLayout}>
      {segmentWidth > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.activeIndicator,
            {
              width: segmentWidth,
              backgroundColor: theme.glassActivePill,
              borderColor: theme.glassBorder,
              transform: [{ translateX: indicatorX }],
            },
          ]}
        />
      )}

      {TABS.map((tab) => {
        const active = activeTab === tab.key;
        const showAvatar = tab.key === 'profile' && isSignedIn && Boolean(userPhotoUrl);

        return (
          <Pressable
            key={tab.key}
            onPress={() => handleSelect(tab.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={tab.label}
            style={styles.tabButton}
          >
            <View style={styles.iconWrap}>
              {showAvatar ? (
                <Image
                  source={{ uri: userPhotoUrl! }}
                  style={[
                    styles.navAvatar,
                    {
                      borderColor: active ? theme.text : theme.glassBorder,
                      borderWidth: active ? 1.5 : 1,
                    },
                  ]}
                />
              ) : (
                <Ionicons
                  name={active ? tab.activeIcon : tab.icon}
                  size={20}
                  color={active ? theme.text : theme.textMuted}
                />
              )}

              {tab.key === 'favorites' && favoritesCount > 0 && (
                <View style={[styles.badge, { backgroundColor: theme.rose }]}>
                  <Text style={styles.badgeText}>
                    {favoritesCount > 99 ? '99+' : favoritesCount}
                  </Text>
                </View>
              )}
            </View>

            <Text
              numberOfLines={1}
              style={[
                styles.tabLabel,
                {
                  color: active ? theme.text : theme.textMuted,
                  fontWeight: active ? '700' : '500',
                },
              ]}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  const uploadContent = (
    <Pressable
      onPress={() => {
        hapticLight();
        onPressUpload();
      }}
      onPressIn={handleUploadPressIn}
      onPressOut={handleUploadPressOut}
      accessibilityRole="button"
      accessibilityLabel="Upload wallpaper"
      style={styles.uploadPressable}
    >
      <Ionicons
        name="add"
        size={26}
        color={reduceTransparency && !useNativeGlass ? theme.accentText : theme.text}
      />
    </Pressable>
  );

  const bottomOffset = Math.max(insets.bottom, 12);
  // Slide navbar pill cleanly out below the bottom edge while the + orb tucks into the bottom-right corner
  const pillTranslateY = hideProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, PILL_HEIGHT + bottomOffset + 24],
  });
  const pillScale = hideProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.94],
  });
  const orbTranslateY = hideProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, PILL_HEIGHT + STACK_GAP],
  });

  return (
    <View pointerEvents="box-none" style={[styles.floatingDock, { bottom: bottomOffset }]}>
      <GlassContainer spacing={STACK_GAP} style={styles.dockColumn}>
        {/* Detached Liquid Glass + Upload Orb sitting on top of the navbar */}
        <Animated.View
          style={[
            styles.orbRow,
            {
              transform: [{ translateY: orbTranslateY }, { scale: uploadScale }],
            },
          ]}
        >
          <View
            style={[
              styles.orbShadow,
              { shadowOpacity: theme.isDark ? 0.5 : 0.18 },
            ]}
          >
            {useNativeGlass ? (
              <GlassView
                glassEffectStyle="regular"
                isInteractive
                colorScheme={theme.isDark ? 'dark' : 'light'}
                tintColor={theme.glassTint}
                style={[styles.glassOrb, { borderColor: theme.glassBorder }]}
              >
                {uploadContent}
              </GlassView>
            ) : reduceTransparency ? (
              <View
                style={[
                  styles.glassOrb,
                  { backgroundColor: theme.accentBg, borderColor: theme.border },
                ]}
              >
                {uploadContent}
              </View>
            ) : (
              <BlurView
                intensity={theme.isDark ? 70 : 85}
                tint={theme.isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
                style={[
                  styles.glassOrb,
                  {
                    backgroundColor: theme.glassFallbackBg,
                    borderColor: theme.glassBorder,
                  },
                ]}
              >
                {uploadContent}
              </BlurView>
            )}
          </View>
        </Animated.View>

        {/* Primary Liquid Glass Tab Pill */}
        <Animated.View
          pointerEvents={hidden ? 'none' : 'auto'}
          style={[
            styles.pillShadow,
            {
              shadowOpacity: theme.isDark ? 0.48 : 0.14,
              transform: [{ translateY: pillTranslateY }, { scale: pillScale }],
            },
          ]}
        >
          {useNativeGlass ? (
            <GlassView
              glassEffectStyle="regular"
              isInteractive
              colorScheme={theme.isDark ? 'dark' : 'light'}
              tintColor={theme.glassTint}
              style={[styles.glassPill, { borderColor: theme.glassBorder }]}
            >
              {pillContent}
            </GlassView>
          ) : reduceTransparency ? (
            <View
              style={[
                styles.glassPill,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              {pillContent}
            </View>
          ) : (
            <BlurView
              intensity={theme.isDark ? 65 : 80}
              tint={theme.isDark ? 'systemChromeMaterialDark' : 'systemChromeMaterialLight'}
              style={[
                styles.glassPill,
                {
                  backgroundColor: theme.glassFallbackBg,
                  borderColor: theme.glassBorder,
                },
              ]}
            >
              {pillContent}
            </BlurView>
          )}
        </Animated.View>
      </GlassContainer>
    </View>
  );
}

const styles = StyleSheet.create({
  floatingDock: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 30,
  },
  dockColumn: {
    gap: STACK_GAP,
  },
  orbRow: {
    alignSelf: 'center',
    zIndex: 32,
  },
  orbShadow: {
    borderRadius: ORB_SIZE / 2,
    shadowColor: '#000',
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  glassOrb: {
    width: ORB_SIZE,
    height: ORB_SIZE,
    borderRadius: ORB_SIZE / 2,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadPressable: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillShadow: {
    width: '100%',
    borderRadius: 32,
    shadowColor: '#000',
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
    zIndex: 30,
  },
  glassPill: {
    height: PILL_HEIGHT,
    borderRadius: 32,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  pillInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    padding: PILL_PADDING,
    position: 'relative',
  },
  activeIndicator: {
    position: 'absolute',
    top: PILL_PADDING,
    bottom: PILL_PADDING,
    left: PILL_PADDING,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabButton: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    zIndex: 1,
  },
  iconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    height: 22,
    minWidth: 26,
  },
  navAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 16,
    height: 15,
    paddingHorizontal: 4,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  tabLabel: {
    fontSize: 10.5,
    letterSpacing: 0.1,
  },
});
