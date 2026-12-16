import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { WallpaperItem } from '../types/wallpaper';
import type { AppTheme } from '../theme';
import { formatFileSize, formatResolution } from '../utils/wallpaperFilters';
import { hapticLight, hapticMedium, hapticSelection, hapticWarning } from '../utils/haptics';

interface WallpaperDetailModalProps {
  wallpaper: WallpaperItem | null;
  isFavorited: boolean;
  canDelete: boolean;
  deleting: boolean;
  replacing?: boolean;
  saving: boolean;
  hasPrev?: boolean;
  hasNext?: boolean;
  theme: AppTheme;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
  onSaveToPhotos: (wallpaper: WallpaperItem) => void;
  onSelectTag: (tag: string) => void;
  onDelete: (wallpaper: WallpaperItem) => void;
  onReplacePhoto?: (wallpaper: WallpaperItem) => void;
}

export function WallpaperDetailModal({
  wallpaper,
  isFavorited,
  canDelete,
  deleting,
  replacing = false,
  saving,
  hasPrev = false,
  hasNext = false,
  theme,
  onClose,
  onPrev,
  onNext,
  onToggleFavorite,
  onSaveToPhotos,
  onSelectTag,
  onDelete,
  onReplacePhoto,
}: WallpaperDetailModalProps) {
  const [imgError, setImgError] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [showLockClock, setShowLockClock] = useState(true);

  useEffect(() => {
    setImgError(false);
    setPreviewOpen(false);
  }, [wallpaper?.id]);

  if (!wallpaper) return null;

  const now = new Date();
  const lockDate = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(now);
  const lockTime = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: false,
  }).format(now);

  const formattedDate = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(wallpaper.createdAtMs));

  const handleConfirmDelete = () => {
    hapticWarning();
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

  const handleShareWallpaper = async () => {
    hapticLight();
    const meta = [wallpaper.deviceModel, wallpaper.captureSettings].filter(Boolean).join(' · ');
    try {
      await Share.share({
        message: `${wallpaper.title} by ${wallpaper.uploaderName}${meta ? ` (${meta})` : ''}\n${wallpaper.imageUrl}`,
        url: wallpaper.imageUrl,
      });
    } catch {
      // User dismissed share sheet
    }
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
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => void handleShareWallpaper()}
              accessibilityRole="button"
              accessibilityLabel="Share wallpaper"
              style={[styles.closeButton, { backgroundColor: theme.surfaceElevated }]}
            >
              <Ionicons name="share-outline" size={18} color={theme.text} />
            </Pressable>
            <Pressable
              onPress={() => {
                hapticLight();
                onClose();
              }}
              accessibilityRole="button"
              accessibilityLabel="Close wallpaper details"
              style={[styles.closeButton, { backgroundColor: theme.surfaceElevated }]}
            >
              <Ionicons name="close" size={20} color={theme.text} />
            </Pressable>
          </View>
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
              <Pressable
                onPress={() => {
                  hapticLight();
                  setPreviewOpen(true);
                }}
                accessibilityRole="button"
                accessibilityLabel="Open full-screen lock screen preview"
                style={styles.stagePressable}
              >
                <Image
                  source={{ uri: wallpaper.imageUrl }}
                  style={styles.previewImage}
                  resizeMode="contain"
                  onError={() => setImgError(true)}
                />
                <View style={styles.previewPill}>
                  <Ionicons name="phone-portrait-outline" size={12} color="#FFFFFF" />
                  <Text style={styles.previewPillText}>Lock Screen Preview</Text>
                </View>
              </Pressable>
            )}

            {hasPrev && onPrev && (
              <Pressable
                onPress={() => {
                  hapticSelection();
                  onPrev();
                }}
                accessibilityRole="button"
                accessibilityLabel="Previous wallpaper"
                style={[styles.stageNavBtn, styles.stageNavLeft]}
              >
                <Ionicons name="chevron-back" size={18} color="#FFFFFF" />
              </Pressable>
            )}

            {hasNext && onNext && (
              <Pressable
                onPress={() => {
                  hapticSelection();
                  onNext();
                }}
                accessibilityRole="button"
                accessibilityLabel="Next wallpaper"
                style={[styles.stageNavBtn, styles.stageNavRight]}
              >
                <Ionicons name="chevron-forward" size={18} color="#FFFFFF" />
              </Pressable>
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
              {wallpaper.uploaderPhotoUrl ? (
                <Image
                  source={{ uri: wallpaper.uploaderPhotoUrl }}
                  style={styles.avatarImage}
                />
              ) : (
                <View style={[styles.avatar, { backgroundColor: theme.accentBg }]}>
                  <Text style={[styles.avatarLetter, { color: theme.accentText }]}>
                    {wallpaper.uploaderName.charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
              <View style={styles.authorInfo}>
                <Text style={[styles.authorName, { color: theme.text }]}>
                  {wallpaper.uploaderName}
                </Text>
                <Text style={[styles.uploadDate, { color: theme.textSubtle }]}>
                  Uploaded {formattedDate}
                </Text>
              </View>
              {canDelete && (
                <View style={styles.ownerActions}>
                  {onReplacePhoto && (
                    <Pressable
                      onPress={() => {
                        hapticLight();
                        onReplacePhoto(wallpaper);
                      }}
                      disabled={replacing || deleting}
                      accessibilityRole="button"
                      accessibilityLabel="Replace wallpaper photo"
                      style={[styles.deleteBtn, { backgroundColor: theme.surfaceElevated }]}
                    >
                      {replacing ? (
                        <ActivityIndicator size="small" color={theme.text} />
                      ) : (
                        <Ionicons name="swap-horizontal-outline" size={16} color={theme.text} />
                      )}
                    </Pressable>
                  )}
                  <Pressable
                    onPress={handleConfirmDelete}
                    disabled={deleting || replacing}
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
                </View>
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
                        hapticSelection();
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
            onPress={() => {
              hapticMedium();
              onSaveToPhotos(wallpaper);
            }}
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
            onPress={() => {
              hapticMedium();
              onToggleFavorite(wallpaper);
            }}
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

      {/* Full-Screen iPhone Lock Screen Preview Modal */}
      <Modal
        visible={previewOpen}
        animationType="fade"
        presentationStyle="overFullScreen"
        onRequestClose={() => setPreviewOpen(false)}
      >
        <View style={styles.fullPreviewRoot}>
          <Pressable
            onPress={() => {
              hapticLight();
              setShowLockClock((prev) => !prev);
            }}
            style={styles.fullPreviewTapArea}
          >
            <Image
              source={{ uri: wallpaper.imageUrl }}
              style={styles.fullPreviewImage}
              resizeMode="cover"
            />

            {showLockClock && (
              <SafeAreaView style={styles.lockOverlay} edges={['top']}>
                <Text style={styles.lockDate}>{lockDate}</Text>
                <Text style={styles.lockTime}>{lockTime}</Text>
              </SafeAreaView>
            )}
          </Pressable>

          <SafeAreaView style={styles.fullPreviewTopBar} edges={['top']}>
            <Pressable
              onPress={() => {
                hapticSelection();
                setShowLockClock((prev) => !prev);
              }}
              style={styles.fullPreviewPill}
            >
              <Ionicons
                name={showLockClock ? 'time' : 'time-outline'}
                size={15}
                color="#FFFFFF"
              />
              <Text style={styles.fullPreviewPillText}>
                {showLockClock ? 'Clock On' : 'Clock Off'}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => {
                hapticLight();
                setPreviewOpen(false);
              }}
              accessibilityRole="button"
              accessibilityLabel="Close full screen preview"
              style={styles.fullPreviewClose}
            >
              <Ionicons name="close" size={20} color="#FFFFFF" />
            </Pressable>
          </SafeAreaView>
        </View>
      </Modal>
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
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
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
    position: 'relative',
  },
  stagePressable: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewImage: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
  },
  previewPill: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: 'rgba(9, 9, 11, 0.72)',
  },
  previewPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
  },
  stageNavBtn: {
    position: 'absolute',
    top: '50%',
    marginTop: -18,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(9, 9, 11, 0.68)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stageNavLeft: { left: 12 },
  stageNavRight: { right: 12 },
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
  avatarImage: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  avatarLetter: { fontSize: 15, fontWeight: '700' },
  authorInfo: { flex: 1, gap: 2 },
  authorName: { fontSize: 14, fontWeight: '600' },
  uploadDate: { fontSize: 12 },
  ownerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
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
  fullPreviewRoot: {
    flex: 1,
    backgroundColor: '#000000',
  },
  fullPreviewTapArea: {
    flex: 1,
  },
  fullPreviewImage: {
    width: '100%',
    height: '100%',
  },
  lockOverlay: {
    position: 'absolute',
    top: 56,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  lockDate: {
    color: 'rgba(255, 255, 255, 0.92)',
    fontSize: 18,
    fontWeight: '600',
    textShadowColor: 'rgba(0, 0, 0, 0.35)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  lockTime: {
    color: 'rgba(255, 255, 255, 0.95)',
    fontSize: 82,
    fontWeight: '700',
    letterSpacing: -2,
    lineHeight: 88,
    fontVariant: ['tabular-nums'],
    textShadowColor: 'rgba(0, 0, 0, 0.35)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 10,
  },
  fullPreviewTopBar: {
    position: 'absolute',
    top: 8,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fullPreviewPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
    backgroundColor: 'rgba(9, 9, 11, 0.65)',
  },
  fullPreviewPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  fullPreviewClose: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(9, 9, 11, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
