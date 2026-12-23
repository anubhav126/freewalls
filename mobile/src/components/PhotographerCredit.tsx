import React from 'react';
import { Alert, Linking, Text, type StyleProp, type TextStyle } from 'react-native';
import type { WallpaperItem } from '../types/wallpaper';
import { isPublicWallpaper } from '../utils/publication';
import { API_BASE_URL } from '../utils/wallpaperUrls';

interface PhotographerCreditProps {
  wallpaper: WallpaperItem;
  style?: StyleProp<TextStyle>;
}

export function PhotographerCredit({ wallpaper, style }: PhotographerCreditProps) {
  const name = wallpaper.uploaderName.trim() || 'Photographer';
  const id = wallpaper.uploaderUid;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id) || !isPublicWallpaper(wallpaper)) {
    return <Text numberOfLines={1} style={style}>{name}</Text>;
  }

  return (
    <Text
      accessibilityRole="link"
      accessibilityLabel={`Open ${name}’s photographer profile`}
      numberOfLines={1}
      onPress={() => {
        void Linking.openURL(`${API_BASE_URL}/photographer/${id}`).catch(() => {
          Alert.alert('Couldn’t open the photographer’s profile', 'Check your connection and try again.');
        });
      }}
      style={[style, { textDecorationLine: 'underline' }]}
    >
      {name}
    </Text>
  );
}
