import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import type { WallpaperItem } from '../types/wallpaper';
import type { AppTheme } from '../theme';
import { getWallpaperPreviewUrl } from '../lib/firebase';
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
  onSaveToPhotos: (wallpaper: WallpaperItem) => Promise<boolean> | boolean | void;
  onSelectTag: (tag: string) => void;
  onSelectQuery?: (query: string) => void;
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
  onSelectQuery,
  onDelete,
  onReplacePhoto,
}: WallpaperDetailModalProps) {
  const insets = useSafeAreaInsets();
  const [useFallback, setUseFallback] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState<'lock' | 'home'>('lock');
  const [showOverlay, setShowOverlay] = useState(true);
  const [showWallpaperGuide, setShowWallpaperGuide] = useState(false);

  useEffect(() => {
    setUseFallback(false);
    setImgError(false);
    setPreviewOpen(false);
    setShowWallpaperGuide(false);
    setPreviewMode('lock');
    setShowOverlay(true);
  }, [wallpaper?.id]);

  if (!wallpaper) return null;

  const primaryPreviewUri = getWallpaperPreviewUrl(wallpaper);
  const previewUri = useFallback ? wallpaper.imageUrl : primaryPreviewUri;

  const handleImageError = () => {
    if (!useFallback && wallpaper.imageUrl && primaryPreviewUri !== wallpaper.imageUrl) {
      setUseFallback(true);
      return;
    }
    setImgError(true);
  };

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

  const handleDownloadPress = async () => {
    hapticMedium();
    const ok = await onSaveToPhotos(wallpaper);
    if (ok && Platform.OS === 'ios') {
      setShowWallpaperGuide(true);
    }
  };

  return (
    <Modal
      visible={Boolean(wallpaper)}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top']}>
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
                  source={{ uri: previewUri }}
                  style={styles.previewImage}
                  contentFit="contain"
                  cachePolicy="memory-disk"
                  priority="high"
                  transition={140}
                  onError={handleImageError}
                />
                <View style={styles.previewPill}>
                  <Ionicons name="phone-portrait-outline" size={12} color="#FFFFFF" />
                  <Text style={styles.previewPillText}>Lock &amp; Home Preview</Text>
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
                {onSelectQuery ? (
                  <Pressable
                    onPress={() => {
                      hapticSelection();
                      onSelectQuery(wallpaper.uploaderName);
                      onClose();
                    }}
                  >
                    <Text style={[styles.authorName, { color: theme.text }]}>
                      {wallpaper.uploaderName}
                    </Text>
                  </Pressable>
                ) : (
                  <Text style={[styles.authorName, { color: theme.text }]}>
                    {wallpaper.uploaderName}
                  </Text>
                )}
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
                  {onSelectQuery ? (
                    <Pressable
                      onPress={() => {
                        hapticSelection();
                        onSelectQuery(wallpaper.deviceModel);
                        onClose();
                      }}
                    >
                      <Text style={[styles.exifDeviceValue, { color: theme.text }]}>
                        {wallpaper.deviceModel}
                      </Text>
                    </Pressable>
                  ) : (
                    <Text style={[styles.exifDeviceValue, { color: theme.text }]}>
                      {wallpaper.deviceModel}
                    </Text>
                  )}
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

        {/* Post-Download iPhone Wallpaper Setup Guide */}
        {showWallpaperGuide && (
          <View
            style={[
              styles.guideBanner,
              { backgroundColor: theme.surfaceElevated, borderTopColor: theme.border },
            ]}
          >
            <View style={styles.guideHeader}>
              <View style={styles.guideTitleRow}>
                <Ionicons name="checkmark-circle" size={16} color={theme.success} />
                <Text style={[styles.guideTitle, { color: theme.text }]}>
                  Saved to Photos · Set as Wallpaper
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  hapticLight();
                  setShowWallpaperGuide(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="Dismiss wallpaper setup guide"
                style={styles.guideCloseBtn}
              >
                <Ionicons name="close" size={16} color={theme.textSubtle} />
              </Pressable>
            </View>
            <Text style={[styles.guideBody, { color: theme.textMuted }]}>
              Open Photos → tap the Share button → Choose “Use as Wallpaper”, or go to Settings → Wallpaper → Add New Wallpaper.
            </Text>
          </View>
        )}

        {/* Bottom Primary Action Bar */}
        <View
          style={[
            styles.footer,
            {
              backgroundColor: theme.surface,
              borderTopColor: theme.border,
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}
        >
          <Pressable
            onPress={() => void handleDownloadPress()}
            disabled={saving}
            accessibilityRole="button"
            accessibilityLabel="Download full quality wallpaper"
            style={[styles.downloadBtn, { backgroundColor: theme.accentBg }]}
          >
            {saving ? (
              <ActivityIndicator size="small" color={theme.accentText} />
            ) : (
              <Ionicons name="arrow-down-outline" size={18} color={theme.accentText} />
            )}
            <Text style={[styles.downloadText, { color: theme.accentText }]}>
              {saving ? 'Downloading...' : 'Download'}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              hapticMedium();
              onToggleFavorite(wallpaper);
            }}
            accessibilityRole="button"
            accessibilityLabel={isFavorited ? 'Remove favorite' : 'Favorite wallpaper'}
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

      {/* Full-Screen Lock Screen & Home Screen Preview Modal */}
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
              setShowOverlay((prev) => !prev);
            }}
            style={styles.fullPreviewTapArea}
          >
            <Image
              source={{ uri: previewUri }}
              style={styles.fullPreviewImage}
              contentFit="cover"
              cachePolicy="memory-disk"
              priority="high"
              onError={handleImageError}
            />

            {showOverlay && previewMode === 'lock' && (
              <>
                <SafeAreaView style={styles.lockOverlay} edges={['top']}>
                  <Text style={styles.lockDate}>{lockDate}</Text>
                  <Text style={styles.lockTime}>{lockTime}</Text>
                </SafeAreaView>

                <SafeAreaView pointerEvents="none" style={styles.lockBottomActions} edges={['bottom']}>
                  <View style={styles.lockQuickIcon}>
                    <Ionicons name="flashlight-outline" size={20} color="#FFFFFF" />
                  </View>
                  <View style={styles.lockQuickIcon}>
                    <Ionicons name="camera-outline" size={20} color="#FFFFFF" />
                  </View>
                </SafeAreaView>
              </>
            )}

            {showOverlay && previewMode === 'home' && (
              <SafeAreaView pointerEvents="none" style={styles.homeOverlay} edges={['top', 'bottom']}>
                <View style={styles.homeGridWrap}>
                  <View style={styles.homeTopWidgets}>
                    <View style={styles.homeWidgetCard} />
                    <View style={styles.homeMiniGrid}>
                      {Array.from({ length: 4 }).map((_, i) => (
                        <View key={`hw-${i}`} style={styles.homeIconSlot}>
                          <View style={styles.homeAppIcon} />
                          <View style={styles.homeAppLabel} />
                        </View>
                      ))}
                    </View>
                  </View>

                  <View style={styles.homeRows}>
                    {Array.from({ length: 3 }).map((_, rowIdx) => (
                      <View key={`hr-${rowIdx}`} style={styles.homeIconRow}>
                        {Array.from({ length: 4 }).map((__, colIdx) => (
                          <View key={`hc-${rowIdx}-${colIdx}`} style={styles.homeIconSlot}>
                            <View style={styles.homeAppIcon} />
                            <View style={styles.homeAppLabel} />
                          </View>
                        ))}
                      </View>
                    ))}
                  </View>
                </View>

                <View style={styles.homeDock}>
                  {Array.from({ length: 4 }).map((_, i) => (
                    <View key={`hd-${i}`} style={styles.homeDockIcon} />
                  ))}
                </View>
              </SafeAreaView>
            )}
          </Pressable>

          <SafeAreaView style={styles.fullPreviewTopBar} edges={['top']}>
            <View style={styles.modeSwitchPill}>
              {(['lock', 'home'] as const).map((mode) => {
                const active = previewMode === mode;
                return (
                  <Pressable
                    key={mode}
                    onPress={() => {
                      hapticSelection();
                      setPreviewMode(mode);
                      setShowOverlay(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={mode === 'lock' ? 'Lock Screen overlay' : 'Home Screen overlay'}
                    style={[styles.modeSwitchBtn, active && styles.modeSwitchBtnActive]}
                  >
                    <Ionicons
                      name={mode === 'lock' ? 'lock-closed-outline' : 'apps-outline'}
                      size={13}
                      color={active ? '#09090B' : '#FFFFFF'}
                    />
                    <Text
                      style={[
                        styles.modeSwitchText,
                        { color: active ? '#09090B' : '#FFFFFF' },
                      ]}
                    >
                      {mode === 'lock' ? 'Lock Screen' : 'Home Screen'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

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
    width: 44,
    height: 44,
    borderRadius: 12,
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
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: 22,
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
    width: 44,
    height: 44,
    borderRadius: 12,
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
  guideBanner: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  guideHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  guideTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  guideTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  guideCloseBtn: {
    width: 44,
    height: 36,
    marginRight: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guideBody: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingTop: 12,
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
    gap: 8,
  },
  modeSwitchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 3,
    borderRadius: 99,
    backgroundColor: 'rgba(9, 9, 11, 0.65)',
    gap: 2,
  },
  modeSwitchBtn: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: 99,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  modeSwitchBtnActive: {
    backgroundColor: '#FFFFFF',
  },
  modeSwitchText: {
    fontSize: 12,
    fontWeight: '600',
  },
  lockBottomActions: {
    position: 'absolute',
    left: 36,
    right: 36,
    bottom: 24,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  lockQuickIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(9, 9, 11, 0.45)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  homeOverlay: {
    position: 'absolute',
    top: 64,
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 22,
    justifyContent: 'space-between',
  },
  homeGridWrap: {
    gap: 20,
    marginTop: 12,
  },
  homeTopWidgets: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'center',
  },
  homeWidgetCard: {
    flex: 1,
    aspectRatio: 1,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.35)',
  },
  homeMiniGrid: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 14,
  },
  homeRows: {
    gap: 18,
  },
  homeIconRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  homeIconSlot: {
    width: 60,
    alignItems: 'center',
    gap: 6,
  },
  homeAppIcon: {
    width: 54,
    height: 54,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.28)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.36)',
  },
  homeAppLabel: {
    width: 34,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255, 255, 255, 0.72)',
  },
  homeDock: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 10,
    marginBottom: 14,
    borderRadius: 28,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.32)',
  },
  homeDockIcon: {
    width: 54,
    height: 54,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.32)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.4)',
  },
  fullPreviewClose: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(9, 9, 11, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
