import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { WallpaperItem } from '../types/wallpaper';
import type { AppTheme } from '../theme';
import { formatFileSize, formatResolution } from '../utils/wallpaperFilters';

interface WallpaperDetailModalProps {
  wallpaper: WallpaperItem | null;
  isFavorited: boolean;
  canDelete: boolean;
  deleting: boolean;
  saving: boolean;
  theme: AppTheme;
  onClose: () => void;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
  onSaveToPhotos: (wallpaper: WallpaperItem) => void;
  onSelectTag: (tag: string) => void;
  onDelete: (wallpaper: WallpaperItem) => void;
}

export function WallpaperDetailModal({
  wallpaper,
  isFavorited,
  canDelete,
  deleting,
  saving,
  theme,
  onClose,
  onToggleFavorite,
  onSaveToPhotos,
  onSelectTag,
  onDelete,
}: WallpaperDetailModalProps) {
  const [imgError, setImgError] = useState(false);

  if (!wallpaper) return null;

  const formattedDate = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(wallpaper.createdAtMs));

  const handleConfirmDelete = () => {
    Alert.alert(
      'Delete Wallpaper',
      `Remove "${wallpaper.title}" permanently from Free Walls?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => onDelete(wallpaper),
        },
      ],
    );
  };

  return (
    <Modal
      visible={Boolean(wallpaper)}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top', 'bottom']}>
        {/* Header Bar */}
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <View style={styles.headerMeta}>
            <Text style={[styles.eyebrow, { color: theme.textSubtle }]}>
              {wallpaper.orientation.toUpperCase()} · FREE FOREVER
            </Text>
            <Text numberOfLines={1} style={[styles.headerTitle, { color: theme.text }]}>
              {wallpaper.title}
            </Text>
          </View>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Close wallpaper details"
            style={[styles.closeButton, { backgroundColor: theme.surfaceElevated }]}
          >
            <Ionicons name="close" size={20} color={theme.text} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {/* High-res Image Stage */}
          <View style={styles.stage}>
            {imgError ? (
              <View style={styles.errorStage}>
                <Ionicons name="image-outline" size={32} color="#71717A" />
                <Text style={styles.errorText}>Could not load image</Text>
              </View>
            ) : (
              <Image
                source={{ uri: wallpaper.imageUrl }}
                style={styles.previewImage}
                resizeMode="contain"
                onError={() => setImgError(true)}
              />
            )}
          </View>

          <View style={styles.body}>
            {wallpaper.description ? (
              <Text style={[styles.description, { color: theme.textMuted }]}>
                {wallpaper.description}
              </Text>
            ) : null}

            {/* Photographer Attribution */}
            <View style={[styles.authorCard, { borderColor: theme.border }]}>
              <View style={[styles.avatar, { backgroundColor: theme.accentBg }]}>
                <Text style={[styles.avatarLetter, { color: theme.accentText }]}>
                  {wallpaper.uploaderName.charAt(0).toUpperCase()}
                </Text>
              </View>
              <View style={styles.authorInfo}>
                <Text style={[styles.authorName, { color: theme.text }]}>
                  {wallpaper.uploaderName}
                </Text>
                <Text style={[styles.uploadDate, { color: theme.textSubtle }]}>
                  Uploaded {formattedDate}
                </Text>
              </View>
              {canDelete && (
                <Pressable
                  onPress={handleConfirmDelete}
                  disabled={deleting}
                  accessibilityRole="button"
                  accessibilityLabel="Delete wallpaper"
                  style={[styles.deleteBtn, { backgroundColor: theme.dangerBg }]}
                >
                  {deleting ? (
                    <ActivityIndicator size="small" color={theme.danger} />
                  ) : (
                    <Ionicons name="trash-outline" size={16} color={theme.danger} />
                  )}
                </Pressable>
              )}
            </View>

            {/* Camera & EXIF Metadata */}
            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>
                  Camera &amp; EXIF Metadata
                </Text>
                <View style={styles.deviceBadge}>
                  <Ionicons
                    name={wallpaper.deviceType === 'phone' ? 'phone-portrait-outline' : 'camera-outline'}
                    size={13}
                    color={theme.textSubtle}
                  />
                  <Text style={[styles.deviceBadgeText, { color: theme.textSubtle }]}>
                    {wallpaper.deviceType === 'phone' ? 'Phone' : 'Camera'}
                  </Text>
                </View>
              </View>

              <View
                style={[
                  styles.exifBox,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <View style={[styles.exifFullRow, { borderBottomColor: theme.border }]}>
                  <Text style={[styles.exifLabel, { color: theme.textSubtle }]}>Device</Text>
                  <Text style={[styles.exifDeviceValue, { color: theme.text }]}>
                    {wallpaper.deviceModel}
                  </Text>
                </View>

                <View style={styles.exifGrid}>
                  <ExifCell
                    label="Shutter Speed"
                    value={wallpaper.shutterSpeed || 'Not recorded'}
                    theme={theme}
                  />
                  <ExifCell label="ISO" value={wallpaper.iso || 'Not recorded'} theme={theme} />
                  <ExifCell
                    label="Aperture"
                    value={wallpaper.aperture || 'Not recorded'}
                    theme={theme}
                  />
                  <ExifCell
                    label="Focal Length"
                    value={wallpaper.focalLength || 'Not recorded'}
                    theme={theme}
                  />
                  <ExifCell
                    label="Resolution"
                    value={formatResolution(wallpaper.width, wallpaper.height)}
                    theme={theme}
                  />
                  <ExifCell
                    label="Original Size"
                    value={formatFileSize(wallpaper.fileSizeBytes)}
                    theme={theme}
                  />
                </View>
              </View>
            </View>

            {/* Tags */}
            {wallpaper.tags.length > 0 && (
              <View style={styles.section}>
                <Text style={[styles.sectionTitle, { color: theme.text }]}>Tags</Text>
                <View style={styles.tagsWrap}>
                  {wallpaper.tags.map((tag) => (
                    <Pressable
                      key={tag}
                      onPress={() => {
                        onSelectTag(tag);
                        onClose();
                      }}
                      style={[
                        styles.tagBtn,
                        { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                      ]}
                    >
                      <Text style={[styles.tagText, { color: theme.textMuted }]}>{tag}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            )}
          </View>
        </ScrollView>

        {/* Bottom Primary Action Bar */}
        <View
          style={[
            styles.footer,
            { backgroundColor: theme.surface, borderTopColor: theme.border },
          ]}
        >
          <Pressable
            onPress={() => onSaveToPhotos(wallpaper)}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Save full quality wallpaper to Photos"
            style={[styles.downloadBtn, { backgroundColor: theme.accentBg }]}
          >
            {saving ? (
              <ActivityIndicator size="small" color={theme.accentText} />
            ) : (
              <Ionicons name="download-outline" size={18} color={theme.accentText} />
            )}
            <Text style={[styles.downloadText, { color: theme.accentText }]}>
              {saving ? 'Saving to Photos...' : 'Save Full Quality'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => onToggleFavorite(wallpaper)}
            accessibilityRole="button"
            accessibilityLabel={isFavorited ? 'Remove from favorites' : 'Add to favorites'}
            style={[
              styles.favFooterBtn,
              {
                backgroundColor: isFavorited ? theme.roseBg : theme.surfaceElevated,
                borderColor: isFavorited ? theme.rose : theme.border,
              },
            ]}
          >
            <Ionicons
              name={isFavorited ? 'heart' : 'heart-outline'}
              size={18}
              color={isFavorited ? theme.rose : theme.text}
            />
            <Text
              style={[
                styles.favCount,
                { color: isFavorited ? theme.rose : theme.text },
              ]}
            >
              {wallpaper.favoritesCount}
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

function ExifCell({ label, value, theme }: { label: string; value: string; theme: AppTheme }) {
  return (
    <View style={styles.exifCell}>
      <Text style={[styles.exifLabel, { color: theme.textSubtle }]}>{label}</Text>
      <Text style={[styles.exifValue, { color: theme.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  headerMeta: { flex: 1, gap: 2 },
  eyebrow: { fontSize: 10, fontWeight: '600', letterSpacing: 0.6 },
  headerTitle: { fontSize: 18, fontWeight: '700' },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: { paddingBottom: 24 },
  stage: {
    backgroundColor: '#0B0B0D',
    width: '100%',
    height: 360,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  previewImage: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
  },
  errorStage: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  errorText: { color: '#A1A1AA', fontSize: 13 },
  body: { padding: 18, gap: 20 },
  description: { fontSize: 14, lineHeight: 20 },
  authorCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  avatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: { fontSize: 15, fontWeight: '700' },
  authorInfo: { flex: 1, gap: 2 },
  authorName: { fontSize: 14, fontWeight: '600' },
  uploadDate: { fontSize: 12 },
  deleteBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { gap: 10 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { fontSize: 13, fontWeight: '700' },
  deviceBadge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  deviceBadgeText: { fontSize: 12, fontWeight: '500' },
  exifBox: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  exifFullRow: {
    padding: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 3,
  },
  exifDeviceValue: { fontSize: 15, fontWeight: '600' },
  exifGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 6,
  },
  exifCell: {
    width: '50%',
    padding: 8,
    gap: 3,
  },
  exifLabel: { fontSize: 11 },
  exifValue: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  tagsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tagBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
  },
  tagText: { fontSize: 12, fontWeight: '500' },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  downloadBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  downloadText: { fontSize: 14, fontWeight: '600' },
  favFooterBtn: {
    height: 46,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  favCount: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
