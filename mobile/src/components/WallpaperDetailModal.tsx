import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image, type ImageLoadEventData } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { PhotographerCredit } from './PhotographerCredit';
import type { WallpaperItem } from '../types/wallpaper';
import type { AppTheme } from '../theme';
import { getWallpaperDetailUrl, getWallpaperPreviewUrl } from '../lib/firebase';
import { formatFileSize, formatResolution } from '../utils/wallpaperFilters';
import {
  formatDetailEyebrow,
  inferImageFormatLabel,
} from '../utils/phase3Display';
import {
  formatPhotoAspectRatio,
  getOriginalPhotoFormat,
  normalizeFocalLength35mm,
} from '../utils/photoDetails';
import {
  buildDownloadVariantOptions,
  type DownloadVariantKey,
  type WallpaperDownloadRequest,
} from '../utils/downloadDetails';
import {
  computeLockedCropPlan,
  type CropPresetId,
} from '../utils/cropExport';
import { CropExportPanel } from './CropExportPanel';
import { DownloadVariantPanel } from './DownloadVariantPanel';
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
  onSaveToPhotos: (
    wallpaper: WallpaperItem,
    request?: WallpaperDownloadRequest,
  ) => Promise<boolean> | boolean | void;
  relatedWallpapers?: readonly WallpaperItem[];
  onSelectRelated?: (wallpaper: WallpaperItem) => void;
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
  relatedWallpapers = [],
  onSelectRelated,
  onSelectTag,
  onSelectQuery,
  onDelete,
  onReplacePhoto,
}: WallpaperDetailModalProps) {
  const insets = useSafeAreaInsets();
  const detailScroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [useFallback, setUseFallback] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [loadedUri, setLoadedUri] = useState<string | null>(null);
  const [decodedImage, setDecodedImage] = useState<{
    wallpaperId: string;
    uri: string;
    width: number;
    height: number;
  } | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [showChrome, setShowChrome] = useState(true);
  const [isZoomed, setIsZoomed] = useState(false);
  const [showWallpaperGuide, setShowWallpaperGuide] = useState(false);
  const [activeVariant, setActiveVariant] = useState<DownloadVariantKey>('original');
  const [cropPreset, setCropPreset] = useState<CropPresetId | null>(null);
  const [cropOffset, setCropOffset] = useState({ x: 0.5, y: 0.5 });
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const scaleAnim = useRef(new Animated.Value(1)).current;
  const panXAnim = useRef(new Animated.Value(0)).current;
  const panYAnim = useRef(new Animated.Value(0)).current;
  const currentScaleRef = useRef(1);
  const isZoomedRef = useRef(false);
  const currentPanRef = useRef({ x: 0, y: 0 });
  const panBaseRef = useRef({ x: 0, y: 0 });
  const screenSizeRef = useRef({ width: screenWidth, height: screenHeight });
  const pinchRef = useRef<{ active: boolean; startDist: number; startScale: number }>({
    active: false,
    startDist: 1,
    startScale: 1,
  });
  const lastTapRef = useRef(0);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  screenSizeRef.current = { width: screenWidth, height: screenHeight };

  const clearPendingSingleTap = () => {
    if (singleTapTimerRef.current) {
      clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
  };

  const clampPan = (x: number, y: number, scale: number) => {
    const maxX = Math.max(0, (screenSizeRef.current.width * (scale - 1)) / 2);
    const maxY = Math.max(0, (screenSizeRef.current.height * (scale - 1)) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  };

  const syncZoomFlag = (scale: number) => {
    const nextZoomed = scale > 1.05;
    if (nextZoomed !== isZoomedRef.current) {
      isZoomedRef.current = nextZoomed;
      setIsZoomed(nextZoomed);
    }
  };

  const applyTransform = (scale: number, panX: number, panY: number, animated: boolean) => {
    currentScaleRef.current = scale;
    currentPanRef.current = { x: panX, y: panY };
    syncZoomFlag(scale);

    if (animated) {
      Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: scale,
          useNativeDriver: true,
          tension: 210,
          friction: 22,
        }),
        Animated.spring(panXAnim, {
          toValue: panX,
          useNativeDriver: true,
          tension: 210,
          friction: 22,
        }),
        Animated.spring(panYAnim, {
          toValue: panY,
          useNativeDriver: true,
          tension: 210,
          friction: 22,
        }),
      ]).start();
    } else {
      scaleAnim.setValue(scale);
      panXAnim.setValue(panX);
      panYAnim.setValue(panY);
    }
  };

  const resetZoom = (animated = false) => {
    applyTransform(1, 0, 0, animated);
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (evt) => {
        const touches = evt.nativeEvent.touches;
        if (touches.length >= 2) {
          clearPendingSingleTap();
          const dist = Math.hypot(
            touches[0].pageX - touches[1].pageX,
            touches[0].pageY - touches[1].pageY,
          );
          pinchRef.current = {
            active: true,
            startDist: Math.max(1, dist),
            startScale: currentScaleRef.current,
          };
        } else {
          pinchRef.current.active = false;
          panBaseRef.current = { ...currentPanRef.current };
        }
      },
      onPanResponderMove: (evt, gestureState) => {
        const touches = evt.nativeEvent.touches;
        if (touches.length >= 2) {
          clearPendingSingleTap();
          const dist = Math.hypot(
            touches[0].pageX - touches[1].pageX,
            touches[0].pageY - touches[1].pageY,
          );
          if (!pinchRef.current.active) {
            pinchRef.current = {
              active: true,
              startDist: Math.max(1, dist),
              startScale: currentScaleRef.current,
            };
            return;
          }
          const nextScale = Math.max(
            1,
            Math.min(4, pinchRef.current.startScale * (dist / pinchRef.current.startDist)),
          );
          const clamped = clampPan(
            currentPanRef.current.x,
            currentPanRef.current.y,
            nextScale,
          );
          currentScaleRef.current = nextScale;
          currentPanRef.current = clamped;
          scaleAnim.setValue(nextScale);
          panXAnim.setValue(clamped.x);
          panYAnim.setValue(clamped.y);
          syncZoomFlag(nextScale);
          return;
        }

        if (!pinchRef.current.active && currentScaleRef.current > 1.05) {
          const clamped = clampPan(
            panBaseRef.current.x + gestureState.dx,
            panBaseRef.current.y + gestureState.dy,
            currentScaleRef.current,
          );
          currentPanRef.current = clamped;
          panXAnim.setValue(clamped.x);
          panYAnim.setValue(clamped.y);
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        if (pinchRef.current.active) {
          pinchRef.current.active = false;
          if (currentScaleRef.current <= 1.05) {
            resetZoom(true);
          }
          return;
        }

        if (
          Math.hypot(gestureState.dx, gestureState.dy) < 6 &&
          Math.hypot(gestureState.vx, gestureState.vy) < 0.5
        ) {
          const now = Date.now();
          if (now - lastTapRef.current < 260) {
            clearPendingSingleTap();
            lastTapRef.current = 0;
            hapticLight();
            if (currentScaleRef.current > 1.05) {
              resetZoom(true);
            } else {
              applyTransform(2.2, 0, 0, true);
            }
          } else {
            lastTapRef.current = now;
            clearPendingSingleTap();
            singleTapTimerRef.current = setTimeout(() => {
              setShowChrome((prev) => !prev);
              singleTapTimerRef.current = null;
            }, 260);
          }
        }
      },
      onPanResponderTerminate: () => {
        pinchRef.current.active = false;
      },
    }),
  ).current;

  const wallpaperId = wallpaper?.id ?? null;
  const wallpaperPreviewUri = wallpaper ? getWallpaperPreviewUrl(wallpaper) : '';
  const wallpaperDetailUri = wallpaper ? getWallpaperDetailUrl(wallpaper) : '';
  const hasHigherResDetail = Boolean(
    wallpaperDetailUri && wallpaperPreviewUri && wallpaperDetailUri !== wallpaperPreviewUri,
  );

  useEffect(() => {
    clearPendingSingleTap();
    setUseFallback(false);
    setImgError(false);
    setLightboxOpen(false);
    setShowWallpaperGuide(false);
    setShowChrome(true);
    setActiveVariant('original');
    setCropPreset(null);
    setCropOffset({ x: 0.5, y: 0.5 });
    setDownloadError(null);
    resetZoom(false);
  }, [wallpaperId]);

  useEffect(() => {
    return () => {
      clearPendingSingleTap();
    };
  }, []);

  const jpegConversionAvailable = useMemo(
    () =>
      wallpaper ? inferImageFormatLabel(wallpaper.imageUrl) === 'HEIC' : false,
    [wallpaper?.imageUrl],
  );
  const cropPlan = useMemo(
    () =>
      wallpaper && cropPreset
        ? computeLockedCropPlan({
            sourceWidth: wallpaper.width,
            sourceHeight: wallpaper.height,
            orientation: wallpaper.orientation,
            presetId: cropPreset,
            offsetX: cropOffset.x,
            offsetY: cropOffset.y,
          })
        : null,
    [
      cropPreset,
      cropOffset.x,
      cropOffset.y,
      wallpaper?.height,
      wallpaper?.orientation,
      wallpaper?.width,
    ],
  );
  const downloadVariants = useMemo(
    () =>
      buildDownloadVariantOptions({
        wallpaper,
        jpegConversionAvailable,
        cropPlan,
      }),
    [cropPlan, jpegConversionAvailable, wallpaper],
  );

  if (!wallpaper) return null;

  const previewUri = wallpaperPreviewUri;
  const detailUri = wallpaperDetailUri;
  const activeImageUri = useFallback ? previewUri : detailUri;
  const useProgressivePlaceholder = Boolean(
    hasHigherResDetail && !useFallback && previewUri,
  );
  const detailLoaded = !useProgressivePlaceholder || loadedUri === activeImageUri;
  const decoded =
    decodedImage?.wallpaperId === wallpaper.id && decodedImage.uri === activeImageUri
      ? decodedImage
      : undefined;
  const focalLength35mm = normalizeFocalLength35mm(wallpaper.focalLength35mm);
  const aspectRatio = formatPhotoAspectRatio(wallpaper, decoded);
  const originalFormat = getOriginalPhotoFormat(wallpaper.imageUrl);

  const handleImageLoad = ({ source }: ImageLoadEventData) => {
    setLoadedUri(activeImageUri);
    setDecodedImage({
      wallpaperId: wallpaper.id,
      uri: activeImageUri,
      width: source.width,
      height: source.height,
    });
  };

  const handleImageError = () => {
    if (!useFallback && hasHigherResDetail && previewUri) {
      setUseFallback(true);
      return;
    }
    setImgError(true);
  };

  const handleOpenLightbox = () => {
    hapticLight();
    resetZoom(false);
    setShowChrome(true);
    setLightboxOpen(true);
  };

  const handleCloseLightbox = () => {
    clearPendingSingleTap();
    hapticLight();
    setLightboxOpen(false);
    resetZoom(false);
  };

  const rawUploaderName = typeof wallpaper.uploaderName === 'string' ? wallpaper.uploaderName.trim() : '';
  const uploaderLabel = rawUploaderName || 'Photographer';
  const rawDeviceModel = typeof wallpaper.deviceModel === 'string' ? wallpaper.deviceModel.trim() : '';
  const deviceModelLabel = rawDeviceModel || 'Not recorded';
  const formattedDate =
    Number.isFinite(wallpaper.createdAtMs) && wallpaper.createdAtMs > 0
      ? new Intl.DateTimeFormat('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        }).format(new Date(wallpaper.createdAtMs))
      : 'Recently';

  const detailEyebrow = formatDetailEyebrow(
    wallpaper.orientation,
    wallpaper.width,
    wallpaper.height,
  );
  const exifRows: { label: string; value: string; onPress?: () => void }[] = [
    {
      label: 'Device',
      value: deviceModelLabel,
      onPress:
        onSelectQuery && rawDeviceModel
          ? () => {
              hapticSelection();
              onSelectQuery(rawDeviceModel);
              onClose();
            }
          : undefined,
    },
    { label: 'Shutter Speed', value: wallpaper.shutterSpeed || 'Not recorded' },
    { label: 'ISO', value: wallpaper.iso || 'Not recorded' },
    { label: 'Aperture', value: wallpaper.aperture || 'Not recorded' },
    { label: 'Focal Length', value: wallpaper.focalLength || 'Not recorded' },
    ...(focalLength35mm !== null
      ? [{ label: '35 mm equivalent', value: `${focalLength35mm} mm` }]
      : []),
    ...(aspectRatio ? [{ label: 'Aspect ratio', value: aspectRatio }] : []),
    ...(originalFormat ? [{ label: 'Original format', value: originalFormat }] : []),
    { label: 'Resolution', value: formatResolution(wallpaper.width, wallpaper.height) },
    { label: 'Original Size', value: formatFileSize(wallpaper.fileSizeBytes) },
  ];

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
        message: `${wallpaper.title} by ${uploaderLabel}${meta ? ` (${meta})` : ''}\n${wallpaper.imageUrl}`,
        url: wallpaper.imageUrl,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleDownloadVariant = async (variant: DownloadVariantKey) => {
    hapticMedium();
    setDownloadError(null);
    const request =
      variant === 'jpeg'
        ? { variant: 'jpeg' as const }
        : variant === 'crop' && cropPreset
          ? {
              variant: 'crop' as const,
              cropPreset,
              offsetX: cropOffset.x,
              offsetY: cropOffset.y,
            }
          : undefined;
    const ok = await onSaveToPhotos(wallpaper, request);
    if (ok) {
      if (Platform.OS === 'ios') setShowWallpaperGuide(true);
      return;
    }
    setDownloadError('Could not save this download. Please try again.');
  };

  const handleRetryDownload = () => {
    void handleDownloadVariant(activeVariant);
  };

  const handleSelectCropPreset = (presetId: CropPresetId | null) => {
    setDownloadError(null);
    setCropPreset(presetId);
    setCropOffset({ x: 0.5, y: 0.5 });
    setActiveVariant(presetId ? 'crop' : 'original');
  };

  const handleChangeCropOffset = (nextX: number, nextY: number) => {
    setDownloadError(null);
    setCropOffset({ x: nextX, y: nextY });
  };

  const handleResetCrop = () => {
    setDownloadError(null);
    setCropPreset(null);
    setCropOffset({ x: 0.5, y: 0.5 });
    setActiveVariant('original');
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
              {detailEyebrow}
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

        <ScrollView
          ref={detailScroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* High-res Image Stage */}
          <View style={styles.stage}>
            {imgError ? (
              <View style={styles.errorStage}>
                <Ionicons name="image-outline" size={32} color="#71717A" />
                <Text style={styles.errorText}>Could not load image</Text>
              </View>
            ) : (
              <Pressable
                onPress={handleOpenLightbox}
                accessibilityRole="button"
                accessibilityLabel="Open full-screen zoom lightbox"
                style={styles.stagePressable}
              >
                <Image
                  key={wallpaper.id}
                  source={{ uri: activeImageUri }}
                  placeholder={useProgressivePlaceholder ? { uri: previewUri } : undefined}
                  placeholderContentFit="contain"
                  style={styles.previewImage}
                  contentFit="contain"
                  cachePolicy="memory-disk"
                  priority="high"
                  transition={200}
                  onLoad={handleImageLoad}
                  onError={handleImageError}
                />
                <View style={styles.previewPill}>
                  {!detailLoaded && useProgressivePlaceholder ? (
                    <>
                      <ActivityIndicator size="small" color="#FFFFFF" />
                      <Text style={styles.previewPillText}>Loading full-res…</Text>
                    </>
                  ) : (
                    <>
                      <Ionicons name="expand-outline" size={13} color="#FFFFFF" />
                      <Text style={styles.previewPillText}>
                        {formatResolution(wallpaper.width, wallpaper.height)} · Zoom
                      </Text>
                    </>
                  )}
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
                    {uploaderLabel.charAt(0).toUpperCase()}
                  </Text>
                </View>
              )}
              <View style={styles.authorInfo}>
                <PhotographerCredit
                  wallpaper={wallpaper}
                  style={[styles.authorName, { color: theme.text }]}
                />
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

              <View style={[styles.exifList, { borderTopColor: theme.border }]}>
                {exifRows.map((row) => (
                  <ExifRow
                    key={row.label}
                    label={row.label}
                    value={row.value}
                    theme={theme}
                    onPress={row.onPress}
                  />
                ))}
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

            <CropExportPanel
              previewSrc={activeImageUri}
              title={wallpaper.title}
              sourceWidth={wallpaper.width}
              sourceHeight={wallpaper.height}
              orientation={wallpaper.orientation}
              activePreset={cropPreset}
              offsetX={cropOffset.x}
              offsetY={cropOffset.y}
              exporting={saving}
              theme={theme}
              onSelectPreset={handleSelectCropPreset}
              onChangeOffset={handleChangeCropOffset}
              onReset={handleResetCrop}
            />

            {onSelectRelated && relatedWallpapers.length > 0 && (
              <View style={styles.section}>
                <Text
                  accessibilityRole="header"
                  style={[styles.sectionTitle, { color: theme.text }]}
                >
                  Related photographs
                </Text>
                {relatedWallpapers.map((item) => (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    onPress={() => {
                      detailScroll.current?.scrollTo({ y: 0, animated: false });
                      onSelectRelated(item);
                    }}
                    style={{
                      flexDirection: 'row',
                      gap: 10,
                      minHeight: 48,
                      alignItems: 'center',
                      paddingVertical: 4,
                    }}
                  >
                    <Image
                      source={{ uri: getWallpaperPreviewUrl(item) }}
                      style={{ width: 56, height: 42, borderRadius: 6 }}
                      contentFit="cover"
                    />
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={[styles.exifValue, { color: theme.text }]}>
                        {item.title}
                      </Text>
                      <Text numberOfLines={1} style={[styles.exifLabel, { color: theme.textSubtle }]}>
                        {item.uploaderName}
                      </Text>
                    </View>
                  </Pressable>
                ))}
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
          <DownloadVariantPanel
            wallpaper={wallpaper}
            variants={downloadVariants}
            activeVariant={activeVariant}
            onSelectVariant={(variant) => {
              setDownloadError(null);
              setActiveVariant(variant);
            }}
            downloading={saving}
            downloadError={downloadError}
            onDownloadVariant={(variant) => void handleDownloadVariant(variant)}
            onRetryDownload={handleRetryDownload}
            isFavorited={isFavorited}
            onToggleFavorite={(item) => {
              hapticMedium();
              onToggleFavorite(item);
            }}
            theme={theme}
          />
        </View>
      </SafeAreaView>

      {/* Distraction-Free Full-Screen Zoom Lightbox */}
      <Modal
        visible={lightboxOpen}
        animationType="fade"
        presentationStyle="overFullScreen"
        onRequestClose={handleCloseLightbox}
      >
        <View style={styles.lightboxRoot}>
          <View {...panResponder.panHandlers} style={styles.lightboxGestureArea}>
            <Animated.View
              style={[
                styles.lightboxAnimatedFrame,
                {
                  transform: [
                    { translateX: panXAnim },
                    { translateY: panYAnim },
                    { scale: scaleAnim },
                  ],
                },
              ]}
            >
              <Image
                source={{ uri: activeImageUri }}
                placeholder={useProgressivePlaceholder ? { uri: previewUri } : undefined}
                placeholderContentFit="contain"
                style={styles.lightboxImage}
                contentFit="contain"
                cachePolicy="memory-disk"
                priority="high"
                transition={180}
                onLoad={() => setLoadedUri(activeImageUri)}
                onError={handleImageError}
              />
            </Animated.View>
          </View>

          {showChrome && (
            <SafeAreaView pointerEvents="box-none" style={styles.lightboxTopBar} edges={['top']}>
              <View style={styles.lightboxMetaPill}>
                <Text numberOfLines={1} style={styles.lightboxTitle}>
                  {wallpaper.title}
                </Text>
                <Text style={styles.lightboxResolution}>
                  {!detailLoaded && useProgressivePlaceholder
                    ? 'Loading full resolution…'
                    : `${formatResolution(wallpaper.width, wallpaper.height)} · ${formatFileSize(wallpaper.fileSizeBytes)}`}
                </Text>
              </View>

              <View style={styles.lightboxActions}>
                <Pressable
                  onPress={() => {
                    hapticSelection();
                    if (isZoomed) {
                      resetZoom(true);
                    } else {
                      applyTransform(2.2, 0, 0, true);
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={isZoomed ? 'Reset zoom to 1x' : 'Zoom in 2x'}
                  style={styles.lightboxControlBtn}
                >
                  <Ionicons
                    name={isZoomed ? 'contract-outline' : 'search-outline'}
                    size={16}
                    color="#FFFFFF"
                  />
                  <Text style={styles.lightboxControlText}>{isZoomed ? '1×' : '2×'}</Text>
                </Pressable>

                <Pressable
                  onPress={handleCloseLightbox}
                  accessibilityRole="button"
                  accessibilityLabel="Close zoom lightbox"
                  style={styles.lightboxClose}
                >
                  <Ionicons name="close" size={20} color="#FFFFFF" />
                </Pressable>
              </View>
            </SafeAreaView>
          )}
        </View>
      </Modal>
    </Modal>
  );
}

function ExifRow({
  label,
  value,
  theme,
  onPress,
}: {
  label: string;
  value: string;
  theme: AppTheme;
  onPress?: () => void;
}) {
  return (
    <View
      style={[
        styles.exifRow,
        { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
      ]}
    >
      <Text style={[styles.exifLabel, { color: theme.textSubtle }]}>{label}</Text>
      {onPress ? (
        <Pressable
          onPress={onPress}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel={`Filter by ${value}`}
          style={styles.exifValuePressable}
        >
          <Text numberOfLines={2} style={[styles.exifValue, { color: theme.text }]}>
            {value}
          </Text>
        </Pressable>
      ) : (
        <Text numberOfLines={2} style={[styles.exifValue, styles.exifValueStatic, { color: theme.text }]}>
          {value}
        </Text>
      )}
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
    backgroundColor: '#09090B',
    width: '100%',
    height: 368,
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
    borderRadius: 10,
  },
  previewPill: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: 'rgba(9, 9, 11, 0.76)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.16)',
  },
  previewPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  stageNavBtn: {
    position: 'absolute',
    top: '50%',
    marginTop: -22,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(9, 9, 11, 0.72)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.16)',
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
  exifList: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  exifRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    gap: 16,
  },
  exifLabel: {
    fontSize: 13,
  },
  exifValuePressable: {
    flex: 1,
    alignItems: 'flex-end',
  },
  exifValueStatic: {
    flex: 1,
  },
  exifValue: {
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
  },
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
    paddingHorizontal: 18,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  lightboxRoot: {
    flex: 1,
    backgroundColor: '#000000',
  },
  lightboxGestureArea: {
    flex: 1,
    overflow: 'hidden',
  },
  lightboxAnimatedFrame: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  lightboxImage: {
    width: '100%',
    height: '100%',
  },
  lightboxTopBar: {
    position: 'absolute',
    top: 8,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  lightboxMetaPill: {
    flex: 1,
    maxWidth: '68%',
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: 'rgba(9, 9, 11, 0.74)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    gap: 1,
  },
  lightboxTitle: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  lightboxResolution: {
    color: 'rgba(255, 255, 255, 0.76)',
    fontSize: 11,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  lightboxActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  lightboxControlBtn: {
    height: 44,
    paddingHorizontal: 13,
    borderRadius: 22,
    backgroundColor: 'rgba(9, 9, 11, 0.74)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  lightboxControlText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  lightboxClose: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(9, 9, 11, 0.74)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
