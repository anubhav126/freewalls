import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { WallpaperItem } from '../types/wallpaper';
import type { AppTheme } from '../theme';
import { formatResolution } from '../utils/wallpaperFilters';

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

  return (
    <View style={styles.card}>
      <Pressable
        onPress={onPress}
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
        <Image
          source={{ uri: wallpaper.imageUrl }}
          style={styles.image}
          resizeMode="cover"
        />

        <Pressable
          onPress={(e) => {
            e.stopPropagation();
            onToggleFavorite();
          }}
          accessibilityRole="button"
          accessibilityLabel={
            isFavorited
              ? `Remove ${wallpaper.title} from favorites`
              : `Add ${wallpaper.title} to favorites`
          }
          hitSlop={8}
          style={[
            styles.favoriteButton,
            { backgroundColor: isFavorited ? '#E11D48' : 'rgba(9, 9, 11, 0.58)' },
          ]}
        >
          <Ionicons name={isFavorited ? 'heart' : 'heart-outline'} size={16} color="#FFFFFF" />
        </Pressable>
      </Pressable>

      <View style={styles.caption}>
        <View style={styles.titleRow}>
          <Text numberOfLines={1} style={[styles.title, { color: theme.text }]}>
            {wallpaper.title}
          </Text>
          <Text style={[styles.resolution, { color: theme.textSubtle }]}>
            {formatResolution(wallpaper.width, wallpaper.height)}
          </Text>
        </View>

        <View style={styles.metaRow}>
          <Text numberOfLines={1} style={[styles.author, { color: theme.textMuted }]}>
            {wallpaper.uploaderName}
          </Text>
          <Text style={[styles.dot, { color: theme.textSubtle }]}>·</Text>
          <Ionicons
            name={wallpaper.deviceType === 'phone' ? 'phone-portrait-outline' : 'camera-outline'}
            size={11}
            color={theme.textSubtle}
          />
          <Text numberOfLines={1} style={[styles.device, { color: theme.textSubtle }]}>
            {wallpaper.deviceModel}
          </Text>
        </View>
      </View>
    </View>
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
  image: {
    width: '100%',
    height: '100%',
  },
  favoriteButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  caption: {
    paddingTop: 8,
    paddingHorizontal: 2,
    gap: 3,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 6,
  },
  title: {
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  resolution: {
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  author: {
    fontSize: 11,
    fontWeight: '500',
    maxWidth: '46%',
  },
  dot: {
    fontSize: 11,
  },
  device: {
    fontSize: 11,
    flex: 1,
  },
});
