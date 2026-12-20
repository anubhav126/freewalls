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
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Ionicons } from '@expo/vector-icons';
import type { AppTheme } from '../theme';
import type { GalleryTab } from '../types/wallpaper';
import { hapticLight, hapticSelection } from '../utils/haptics';

interface LiquidGlassNavbarProps {
  activeTab: GalleryTab;
  userPhotoUrl: string | null;
  isSignedIn: boolean;
  hidden: boolean;
  theme: AppTheme;
  onSelectTab: (tab: GalleryTab) => void;
  onPressUpload: () => void;
}

const PILL_PADDING = 5;
export const NAVBAR_HEIGHT = 64;

export function LiquidGlassNavbar({
  activeTab,
  userPhotoUrl,
  isSignedIn,
  hidden,
  theme,
  onSelectTab,
  onPressUpload,
}: LiquidGlassNavbarProps) {
  const insets = useSafeAreaInsets();
  const [reduceTransparency, setReduceTransparency] = useState(false);
  const [tabLayouts, setTabLayouts] = useState<
    Partial<Record<GalleryTab, { x: number; width: number }>>
  >({});

  const indicatorX = useRef(new Animated.Value(0)).current;
  const indicatorW = useRef(new Animated.Value(0)).current;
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

  useEffect(() => {
    const target = tabLayouts[activeTab];
    if (!target || target.width <= 0) return;
    Animated.parallel([
      Animated.spring(indicatorX, {
        toValue: target.x,
        useNativeDriver: false,
        tension: 180,
        friction: 22,
      }),
      Animated.spring(indicatorW, {
        toValue: target.width,
        useNativeDriver: false,
        tension: 180,
        friction: 22,
      }),
    ]).start();
  }, [activeTab, indicatorW, indicatorX, tabLayouts]);

  useEffect(() => {
    Animated.spring(hideProgress, {
      toValue: hidden ? 1 : 0,
      useNativeDriver: true,
      tension: 150,
      friction: 19,
    }).start();
  }, [hidden, hideProgress]);

  const handleTabLayout = (tab: GalleryTab) => (e: LayoutChangeEvent) => {
    const { x, width } = e.nativeEvent.layout;
    setTabLayouts((prev) => {
      const curr = prev[tab];
      if (curr && Math.abs(curr.x - x) < 1 && Math.abs(curr.width - width) < 1) {
        return prev;
      }
      if (tab === activeTab && (!curr || curr.width === 0)) {
        indicatorX.setValue(x);
        indicatorW.setValue(width);
      }
      return { ...prev, [tab]: { x, width } };
    });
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

  const inactiveColor = theme.isDark
    ? 'rgba(244, 244, 245, 0.78)'
    : 'rgba(9, 9, 11, 0.72)';

  const renderTab = (
    key: GalleryTab,
    label: string,
    icon: keyof typeof Ionicons.glyphMap,
    activeIcon: keyof typeof Ionicons.glyphMap,
    flexWeight: number,
  ) => {
    const active = activeTab === key;
    const showAvatar = key === 'profile' && isSignedIn && Boolean(userPhotoUrl);

    return (
      <Pressable
        key={key}
        onLayout={handleTabLayout(key)}
        onPress={() => handleSelect(key)}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        accessibilityLabel={label}
        style={[styles.tabButton, { flex: flexWeight }]}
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
              name={active ? activeIcon : icon}
              size={20}
              color={active ? theme.text : inactiveColor}
            />
          )}
        </View>

        <Text
          numberOfLines={1}
          style={[
            styles.tabLabel,
            {
              color: active ? theme.text : inactiveColor,
              fontWeight: active ? '700' : '600',
            },
          ]}
        >
          {label}
        </Text>
      </Pressable>
    );
  };

  const pillContent = (
    <View style={styles.pillInner}>
      {Boolean(tabLayouts[activeTab]?.width) && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.activeIndicator,
            {
              left: indicatorX,
              width: indicatorW,
              backgroundColor: theme.glassActivePill,
              borderColor: theme.glassBorder,
            },
          ]}
        />
      )}

      {/* Left: Explore (flex: 2 balances Favorites + Profile flex: 1 + 1 on right) */}
      {renderTab('explore', 'Explore', 'compass-outline', 'compass', 2)}

      {/* Center Upload Action */}
      <Animated.View style={[styles.centerUploadWrap, { transform: [{ scale: uploadScale }] }]}>
        <Pressable
          onPress={() => {
            hapticLight();
            onPressUpload();
          }}
          onPressIn={handleUploadPressIn}
          onPressOut={handleUploadPressOut}
          accessibilityRole="button"
          accessibilityLabel="Upload wallpaper"
          style={[styles.centerUploadBtn, { backgroundColor: theme.accentBg }]}
        >
          <Ionicons name="add" size={24} color={theme.accentText} />
        </Pressable>
      </Animated.View>

      {/* Right: Favorites & Profile */}
      {renderTab('favorites', 'Favorites', 'heart-outline', 'heart', 1)}
      {renderTab('profile', 'Profile', 'person-outline', 'person', 1)}
    </View>
  );

  const bottomOffset = Math.max(insets.bottom, 12);
  const pillTranslateY = hideProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [0, NAVBAR_HEIGHT + bottomOffset + 24],
  });
  const pillScale = hideProgress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.95],
  });

  return (
    <View
      pointerEvents={hidden ? 'none' : 'box-none'}
      style={[styles.floatingDock, { bottom: bottomOffset }]}
    >
      <Animated.View
        style={[
          styles.pillShadow,
          {
            shadowOpacity: theme.isDark ? 0.52 : 0.16,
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
            style={[
              styles.glassPill,
              {
                backgroundColor: theme.glassTint,
                borderColor: theme.glassBorder,
              },
            ]}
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
            intensity={94}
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
  pillShadow: {
    width: '100%',
    borderRadius: 32,
    shadowColor: '#000',
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  glassPill: {
    height: NAVBAR_HEIGHT,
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
    borderRadius: 27,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tabButton: {
    height: '100%',
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    zIndex: 1,
  },
  centerUploadWrap: {
    marginHorizontal: 4,
    zIndex: 2,
  },
  centerUploadBtn: {
    width: 50,
    height: 48,
    minWidth: 44,
    minHeight: 44,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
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
  tabLabel: {
    fontSize: 10.5,
    letterSpacing: 0.1,
  },
});
