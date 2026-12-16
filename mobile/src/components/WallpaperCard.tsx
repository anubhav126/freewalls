import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { WallpaperItem } from '../types/wallpaper';
import type { AppTheme } from '../theme';
import { hapticLight, hapticMedium } from '../utils/haptics';

interface WallpaperCardProps {
  wallpaper: WallpaperItem;
  isFavorited: boolean;
  theme: AppTheme;
  onPress: () => void;
  onToggleFavorite: () => void;
}

export function WallpaperCard({
  wallpaper,
  isFavorited,
  theme,
  onPress,
  onToggleFavorite,
}: WallpaperCardProps) {
  const rawRatio =
    wallpaper.width > 0 && wallpaper.height > 0 ? wallpaper.width / wallpaper.height : 0.75;
  const clampedRatio = Math.max(0.62, Math.min(1.5, rawRatio));
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);
  const imageOpacity = useRef(new Animated.Value(0)).current;
  const skeletonPulse = useRef(new Animated.Value(0.45)).current;
  const cardScale = useRef(new Animated.Value(1)).current;

  const isProcessing = wallpaper.status === 'processing';
  const isFailed = wallpaper.status === 'failed';
  const displayUri = wallpaper.thumbnailUrl || wallpaper.imageUrl;
  const canRenderImage = Boolean(displayUri) && !isProcessing && !isFailed && !imageError;

  useEffect(() => {
    if (imageLoaded || !canRenderImage) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(skeletonPulse, {
          toValue: 0.85,
          duration: 750,
          useNativeDriver: true,
        }),
        Animated.timing(skeletonPulse, {
          toValue: 0.4,
          duration: 750,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [canRenderImage, imageLoaded, skeletonPulse]);

  useEffect(() => {
    setImageLoaded(false);
    setImageError(false);
    imageOpacity.setValue(0);
  }, [displayUri, imageOpacity]);

  const handleImageLoad = () => {
    setImageLoaded(true);
    Animated.timing(imageOpacity, {
      toValue: 1,
      duration: 220,
      useNativeDriver: true,
    }).start();
  };

  const handlePressIn = () => {
    Animated.spring(cardScale, {
      toValue: 0.975,
      useNativeDriver: true,
      tension: 260,
      friction: 18,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(cardScale, {
      toValue: 1,
      useNativeDriver: true,
      tension: 240,
      friction: 18,
    }).start();
  };

  return (
    <Animated.View style={[styles.card, { transform: [{ scale: cardScale }] }]}>
      <Pressable
        onPress={() => {
          hapticLight();
          onPress();
        }}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        accessibilityRole="button"
        accessibilityLabel={`Inspect ${wallpaper.title} by ${wallpaper.uploaderName}`}
        style={[
          styles.imageStage,
          {
            aspectRatio: clampedRatio,
            backgroundColor: theme.surfaceElevated,
            borderColor: theme.border,
          },
        ]}
      >
        {canRenderImage ? (
          <>
            {!imageLoaded && (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.skeletonPlaceholder,
                  { backgroundColor: theme.surfaceElevated, opacity: skeletonPulse },
                ]}
              />
            )}
            <Animated.Image
              source={{ uri: displayUri }}
              style={[styles.image, { opacity: imageOpacity }]}
              resizeMode="cover"
              onLoad={handleImageLoad}
              onError={() => setImageError(true)}
            />
          </>
        ) : (
          <View style={styles.statusStage}>
            {isProcessing ? (
              <>
                <ActivityIndicator size="small" color={theme.textMuted} />
                <Text style={[styles.statusLabel, { color: theme.text }]}>Processing</Text>
                <Text style={[styles.statusSub, { color: theme.textSubtle }]}>
                  Cleaning metadata…
                </Text>
              </>
            ) : isFailed ? (
              <>
                <Ionicons name="alert-circle-outline" size={24} color={theme.danger} />
                <Text style={[styles.statusLabel, { color: theme.danger }]}>Upload failed</Text>
                {wallpaper.processingError ? (
                  <Text
                    numberOfLines={2}
                    style={[styles.statusSub, { color: theme.textSubtle }]}
                  >
                    {wallpaper.processingError}
                  </Text>
                ) : null}
              </>
            ) : (
              <Ionicons name="image-outline" size={22} color={theme.textSubtle} />
            )}
          </View>
        )}

        {!isProcessing && !isFailed && (
          <Pressable
            onPress={(e) => {
              e.stopPropagation();
              hapticMedium();
              onToggleFavorite();
            }}
            accessibilityRole="button"
            accessibilityLabel={
              isFavorited
                ? `Remove ${wallpaper.title} from favorites`
                : `Favorite ${wallpaper.title}`
            }
            style={styles.favoriteButton}
          >
            <View
              style={[
                styles.favoritePill,
                { backgroundColor: isFavorited ? '#E11D48' : 'rgba(9, 9, 11, 0.62)' },
              ]}
            >
              <Ionicons name={isFavorited ? 'heart' : 'heart-outline'} size={16} color="#FFFFFF" />
            </View>
          </Pressable>
        )}
      </Pressable>

      <View style={styles.caption}>
        <Text numberOfLines={1} style={[styles.title, { color: theme.text }]}>
          {wallpaper.title}
        </Text>
        <Text numberOfLines={1} style={[styles.author, { color: theme.textMuted }]}>
          {wallpaper.uploaderName}
        </Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    marginBottom: 18,
  },
  imageStage: {
    width: '100%',
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    position: 'relative',
  },
  skeletonPlaceholder: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  statusStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    gap: 6,
  },
  statusLabel: {
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  statusSub: {
    fontSize: 10.5,
    textAlign: 'center',
    lineHeight: 14,
  },
  favoriteButton: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  favoritePill: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  caption: {
    paddingTop: 8,
    paddingHorizontal: 2,
    gap: 2,
  },
  title: {
    fontSize: 13,
    fontWeight: '600',
  },
  author: {
    fontSize: 11,
    fontWeight: '500',
  },
});
