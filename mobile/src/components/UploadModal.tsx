import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Ionicons } from '@expo/vector-icons';
import type { User } from 'firebase/auth';
import {
  SUGGESTED_TAGS,
  WALLPAPER_CONSTRAINTS,
  type DeviceType,
  type ParsedExifMetadata,
  type WallpaperItem,
} from '../types/wallpaper';
import type { AppTheme } from '../theme';
import { buildCaptureSettingsSummary, parseNativeIosExif } from '../utils/iosExif';
import {
  deriveOrientation,
  formatFileSize,
  normalizeTag,
  parseTagInput,
} from '../utils/wallpaperFilters';
import { uploadWallpaperToVercelBlob } from '../lib/blobUpload';
import {
  createProcessingWallpaperRecord,
  finalizePublishedWallpaperRecord,
  markWallpaperFailedRecord,
  markWallpaperProcessingRecord,
  newWallpaperPublicationId,
} from '../lib/firebase';
import { hasPublicationMedia } from '../utils/publication';
import {
  analyzeWallpaperImage,
  buildSmartExifFallback,
  type ImageAnalysisResult,
} from '../lib/imageAnalysis';
import {
  hapticError,
  hapticLight,
  hapticSelection,
  hapticSuccess,
  hapticWarning,
} from '../utils/haptics';

type UploadStage = 'idle' | 'uploading' | 'processing' | 'failed';

interface UploadModalProps {
  visible: boolean;
  user: User | null;
  authLoading: boolean;
  appleAvailable: boolean;
  theme: AppTheme;
  onClose: () => void;
  onSignIn: () => void;
  onSignInApple: () => void;
  retryWallpaper?: WallpaperItem | null;
  onUploadSuccess: (wallpaper: WallpaperItem) => void;
  onOwnUploadsChanged?: () => void;
}

export function UploadModal({
  visible,
  user,
  authLoading,
  appleAvailable,
  theme,
  onClose,
  onSignIn,
  onSignInApple,
  retryWallpaper,
  onUploadSuccess,
  onOwnUploadsChanged,
}: UploadModalProps) {
  const insets = useSafeAreaInsets();
  const [selectedAsset, setSelectedAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [selectedFileBytes, setSelectedFileBytes] = useState<number>(0);
  const [exifBanner, setExifBanner] = useState<ParsedExifMetadata | null>(null);

  const [title, setTitle] = useState('');
  const [deviceType, setDeviceType] = useState<DeviceType>('phone');
  const [deviceModel, setDeviceModel] = useState('');
  const [shutterSpeed, setShutterSpeed] = useState('');
  const [iso, setIso] = useState('');
  const [aperture, setAperture] = useState('');
  const [focalLength, setFocalLength] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');

  const [cameraExpanded, setCameraExpanded] = useState(false);
  const [authPromptOpen, setAuthPromptOpen] = useState(false);

  const [analyzingImage, setAnalyzingImage] = useState(false);
  const [analysisSource, setAnalysisSource] = useState<ImageAnalysisResult['source'] | null>(null);
  const [uploadStage, setUploadStage] = useState<UploadStage>('idle');
  const [uploadFraction, setUploadFraction] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const titleEditedRef = useRef(false);
  const tagsEditedRef = useRef(false);
  const analysisJobIdRef = useRef(0);
  const analysisPromiseRef = useRef<Promise<ImageAnalysisResult> | null>(null);
  const submittingRef = useRef(false);
  const publicationRef = useRef<{
    id: string;
    uid: string;
    firstAttempt: string;
    created: boolean;
  } | null>(null);
  const processedMediaRef = useRef<Awaited<ReturnType<typeof uploadWallpaperToVercelBlob>> | null>(
    null,
  );
  const prevUidRef = useRef<string | null>(user?.uid ?? null);

  const isBusy = uploadStage === 'uploading' || uploadStage === 'processing';

  const resetForm = () => {
    analysisJobIdRef.current += 1;
    analysisPromiseRef.current = null;
    titleEditedRef.current = false;
    tagsEditedRef.current = false;
    submittingRef.current = false;
    publicationRef.current = null;
    processedMediaRef.current = null;
    setSelectedAsset(null);
    setSelectedFileBytes(0);
    setExifBanner(null);
    setAnalyzingImage(false);
    setAnalysisSource(null);
    setTitle('');
    setDeviceType('phone');
    setDeviceModel('');
    setShutterSpeed('');
    setIso('');
    setAperture('');
    setFocalLength('');
    setTags([]);
    setTagDraft('');
    setCameraExpanded(false);
    setAuthPromptOpen(false);
    setUploadStage('idle');
    setUploadFraction(0);
    setError(null);
  };

  const handleAttemptClose = () => {
    if (isBusy || submittingRef.current) return;
    if (!selectedAsset) {
      resetForm();
      onClose();
      return;
    }

    hapticWarning();
    Alert.alert('Discard photo?', 'Your selected photo and edits will be discarded.', [
      { text: 'Keep Editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          resetForm();
          onClose();
        },
      },
    ]);
  };

  // Intercept swipe-down gestures on the header/handle so edits aren't lost silently
  const headerPanResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        gesture.dy > 14 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderRelease: (_, gesture) => {
        if (gesture.dy > 48) {
          handleAttemptClose();
        }
      },
    }),
  ).current;

  const runImageAnalysis = (
    asset: ImagePicker.ImagePickerAsset,
    parsedExif: ParsedExifMetadata,
    forceOverwrite: boolean,
    targetUser: User | null = user,
  ) => {
    const jobId = ++analysisJobIdRef.current;
    setAnalyzingImage(true);

    const task = analyzeWallpaperImage({
      uri: asset.uri,
      width: asset.width || 1920,
      height: asset.height || 1080,
      fileName: asset.fileName,
      rawExif: (asset.exif as Record<string, unknown> | undefined) ?? null,
      parsedExif,
      user: targetUser,
    });

    analysisPromiseRef.current = task;

    task
      .then((analysis) => {
        if (analysisJobIdRef.current !== jobId) return;

        setAnalysisSource(analysis.source);
        if (forceOverwrite || !titleEditedRef.current) {
          setTitle(analysis.title);
          if (forceOverwrite) titleEditedRef.current = false;
        }
        if (forceOverwrite || !tagsEditedRef.current) {
          setTags(analysis.tags);
          if (forceOverwrite) tagsEditedRef.current = false;
        }
        hapticSuccess();
      })
      .catch(() => {
        // analyzeWallpaperImage already falls back cleanly
      })
      .finally(() => {
        if (analysisJobIdRef.current === jobId) {
          setAnalyzingImage(false);
          analysisPromiseRef.current = null;
        }
      });

    return task;
  };

  useEffect(() => {
    const currentUid = user?.uid ?? null;
    const prevUid = prevUidRef.current;
    prevUidRef.current = currentUid;

    if (user) {
      setAuthPromptOpen(false);
    }

    if (
      currentUid &&
      currentUid !== prevUid &&
      selectedAsset &&
      analysisSource !== 'ai-vision' &&
      !isBusy
    ) {
      const parsedExif =
        exifBanner ?? parseNativeIosExif(selectedAsset.exif as Record<string, unknown> | undefined);
      void runImageAnalysis(selectedAsset, parsedExif, false, user);
    }
  }, [user, selectedAsset, exifBanner, analysisSource, isBusy]);

  const handlePickPhoto = async () => {
    if (isBusy) return;
    setError(null);
    hapticLight();
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      hapticError();
      setError('Allow Photos access in iOS Settings to select a photo.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: false,
      quality: 1,
      exif: true,
    });

    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    titleEditedRef.current = Boolean(retryWallpaper);
    tagsEditedRef.current = Boolean(retryWallpaper);
    publicationRef.current = null;
    processedMediaRef.current = null;
    setUploadStage('idle');
    setUploadFraction(0);
    setTitle(retryWallpaper?.title ?? '');
    setTags(retryWallpaper?.tags ?? []);
    setAnalysisSource(null);
    setDeviceType('phone');
    setDeviceModel('');
    setShutterSpeed('');
    setIso('');
    setAperture('');
    setFocalLength('');
    setCameraExpanded(false);
    setSelectedAsset(asset);

    let sizeBytes = typeof asset.fileSize === 'number' ? asset.fileSize : 0;
    if (sizeBytes <= 0) {
      const info = await FileSystem.getInfoAsync(asset.uri).catch(() => null);
      if (info && info.exists && typeof info.size === 'number') {
        sizeBytes = info.size;
      }
    }
    setSelectedFileBytes(sizeBytes);
    if (sizeBytes > WALLPAPER_CONSTRAINTS.maxFileSizeBytes) {
      hapticError();
      setError('Photo exceeds the 25 MB upload limit. Choose a smaller file.');
    }

    const parsed = parseNativeIosExif(asset.exif as Record<string, unknown> | undefined);
    setExifBanner(parsed);
    if (parsed.foundAny) {
      hapticSuccess();
    } else {
      hapticLight();
    }

    if (parsed.deviceType) setDeviceType(parsed.deviceType);
    if (parsed.deviceModel) setDeviceModel(parsed.deviceModel);
    if (parsed.shutterSpeed) setShutterSpeed(parsed.shutterSpeed);
    if (parsed.iso) setIso(parsed.iso);
    if (parsed.aperture) setAperture(parsed.aperture);
    if (parsed.focalLength) setFocalLength(parsed.focalLength);

    void runImageAnalysis(asset, parsed, false, user);
  };

  const handleRedetect = () => {
    if (!selectedAsset || isBusy || analyzingImage) return;
    hapticSelection();
    const parsedExif =
      exifBanner ?? parseNativeIosExif(selectedAsset.exif as Record<string, unknown> | undefined);
    void runImageAnalysis(selectedAsset, parsedExif, true, user);
  };

  const handleAddTagDraft = () => {
    if (!tagDraft.trim()) return;
    hapticSelection();
    tagsEditedRef.current = true;
    setTags(parseTagInput(tagDraft, tags, WALLPAPER_CONSTRAINTS.tagsMax));
    setTagDraft('');
  };

  const handleToggleTag = (tag: string) => {
    hapticSelection();
    tagsEditedRef.current = true;
    const clean = normalizeTag(tag);
    if (tags.includes(clean)) {
      setTags(tags.filter((t) => t !== clean));
    } else if (tags.length < WALLPAPER_CONSTRAINTS.tagsMax) {
      setTags([...tags, clean]);
    }
  };

  const handlePublish = async () => {
    if (submittingRef.current || isBusy) return;
    setError(null);

    if (!user) {
      hapticLight();
      if (appleAvailable) {
        setAuthPromptOpen(true);
      } else {
        onSignIn();
      }
      return;
    }

    if (!selectedAsset) {
      hapticError();
      setError('Pick a photo you took first.');
      return;
    }

    if (selectedFileBytes > WALLPAPER_CONSTRAINTS.maxFileSizeBytes) {
      hapticError();
      setError('Photo exceeds the 25 MB upload limit. Choose a smaller file.');
      return;
    }

    submittingRef.current = true;
    setUploadStage('uploading');
    setUploadFraction(0.02);

    let activeAttempt: string | undefined;
    try {
      let resolvedTitle = title.trim();
      let finalTags = tagDraft.trim()
        ? parseTagInput(tagDraft, tags, WALLPAPER_CONSTRAINTS.tagsMax)
        : tags;
      if (tagDraft.trim()) {
        setTags(finalTags);
        setTagDraft('');
      }

      if (
        analysisPromiseRef.current &&
        (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin || finalTags.length < 1)
      ) {
        const analyzed = await analysisPromiseRef.current.catch(() => null);
        if (analyzed) {
          setAnalysisSource(analyzed.source);
          if (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin) {
            resolvedTitle = analyzed.title;
            setTitle(analyzed.title);
          }
          if (finalTags.length < 1) {
            finalTags = analyzed.tags;
            setTags(analyzed.tags);
          }
        }
      }

      if (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin || finalTags.length < 1) {
        const fallback = buildSmartExifFallback({
          uri: selectedAsset.uri,
          width: selectedAsset.width || 1920,
          height: selectedAsset.height || 1080,
          fileName: selectedAsset.fileName,
          rawExif: (selectedAsset.exif as Record<string, unknown> | undefined) ?? null,
          parsedExif:
            exifBanner ??
            parseNativeIosExif(selectedAsset.exif as Record<string, unknown> | undefined),
          user,
        });
        setAnalysisSource(fallback.source);
        if (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin) {
          resolvedTitle = fallback.title;
          setTitle(fallback.title);
        }
        if (finalTags.length < 1) {
          finalTags = fallback.tags;
          setTags(fallback.tags);
        }
      }

      const resolvedDeviceModel =
        deviceModel.trim().length >= WALLPAPER_CONSTRAINTS.deviceModelMin
          ? deviceModel.trim()
          : deviceType === 'phone'
            ? 'Phone Camera'
            : 'Digital Camera';

      const width = selectedAsset.width || 1920;
      const height = selectedAsset.height || 1080;
      const orientation = deriveOrientation(width, height);
      const captureSettings = buildCaptureSettingsSummary({
        focalLength,
        aperture,
        shutterSpeed,
        iso,
      });

      const basePayload = {
        title: resolvedTitle,
        description: '',
        deviceType,
        deviceModel: resolvedDeviceModel,
        shutterSpeed,
        iso,
        aperture,
        focalLength,
        focalLength35mm:
          focalLength.trim() === (exifBanner?.focalLength ?? '')
            ? (exifBanner?.focalLength35mm ?? undefined)
            : undefined,
        captureSettings,
        tags: finalTags,
        width,
        height,
        fileSizeBytes: selectedFileBytes || 1,
        orientation,
      };

      const draft = publicationRef.current ?? {
        id: retryWallpaper?.id ?? newWallpaperPublicationId(),
        uid: user.uid,
        firstAttempt: newWallpaperPublicationId(),
        created: Boolean(retryWallpaper),
      };
      if (draft.uid !== user.uid || (retryWallpaper && retryWallpaper.uploaderUid !== user.uid)) {
        throw new Error('Sign back in to the account that started this upload.');
      }
      publicationRef.current = draft;
      activeAttempt = draft.created ? newWallpaperPublicationId() : draft.firstAttempt;
      if (draft.created) {
        const published = await markWallpaperProcessingRecord(draft.id, user, activeAttempt);
        if (published) {
          hapticSuccess();
          onUploadSuccess(published);
          onOwnUploadsChanged?.();
          resetForm();
          onClose();
          return;
        }
      } else {
        await createProcessingWallpaperRecord(user, basePayload, draft.id, activeAttempt);
        draft.created = true;
      }
      const processingId = draft.id;
      onOwnUploadsChanged?.();

      const uploaded =
        processedMediaRef.current ??
        (await uploadWallpaperToVercelBlob(
          user,
          selectedAsset.uri,
          selectedAsset.mimeType,
          selectedAsset.fileName,
          {
            wallpaperId: processingId,
            onProgress: ({ stage, fraction }) => {
              setUploadStage(stage);
              setUploadFraction(fraction);
            },
          },
        ));

      if (hasPublicationMedia(uploaded)) processedMediaRef.current = uploaded;
      setUploadStage('processing');
      setUploadFraction(1);

      const created = await finalizePublishedWallpaperRecord(
        processingId,
        user,
        {
          ...basePayload,
          imageUrl: uploaded.imageUrl,
          thumbnailUrl: uploaded.thumbnailUrl,
          previewUrl: uploaded.previewUrl,
          fileSizeBytes: uploaded.fileSizeBytes,
        },
        activeAttempt,
      );

      hapticSuccess();
      onUploadSuccess(created);
      onOwnUploadsChanged?.();
      resetForm();
      onClose();
    } catch (err) {
      hapticError();
      const msg = err instanceof Error ? err.message : 'Upload failed. Please try again.';
      if (publicationRef.current && activeAttempt) {
        await markWallpaperFailedRecord(publicationRef.current.id, user, activeAttempt, msg);
        onOwnUploadsChanged?.();
      }
      setError(msg);
      setUploadStage('failed');
    } finally {
      submittingRef.current = false;
    }
  };

  const dimensionWarnings = useMemo(() => {
    if (!selectedAsset) return [];
    const warnings: string[] = [];
    const w = selectedAsset.width || 0;
    const h = selectedAsset.height || 0;
    if (w > 0 && h > 0) {
      if (w > h) {
        warnings.push('Landscape photo — suited for desktop monitors rather than portrait phones.');
      }
      if (Math.min(w, h) < 1080 || Math.max(w, h) < 1440) {
        warnings.push(`Low resolution (${w} × ${h}) — may look soft on Retina displays.`);
      }
    }
    return warnings;
  }, [selectedAsset]);

  const cameraSummary = useMemo(() => {
    const parts = [
      deviceModel.trim(),
      focalLength.trim(),
      aperture.trim(),
      shutterSpeed.trim(),
      iso.trim(),
    ].filter(Boolean);
    if (parts.length === 0) return 'Not detected';
    return parts.slice(0, 3).join(' · ');
  }, [aperture, deviceModel, focalLength, iso, shutterSpeed]);

  const creditedName = user?.displayName?.trim() || 'Photographer';

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      allowSwipeDismissal={!isBusy && !selectedAsset}
      onRequestClose={handleAttemptClose}
    >
      <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top']}>
        {/* Header */}
        <View
          {...headerPanResponder.panHandlers}
          style={[styles.header, { borderBottomColor: theme.border }]}
        >
          <View>
            <Text style={[styles.headerTitle, { color: theme.text }]}>
              {retryWallpaper ? 'Retry Upload' : 'Upload Wallpaper'}
            </Text>
          </View>
          <Pressable
            onPress={handleAttemptClose}
            disabled={isBusy}
            accessibilityRole="button"
            accessibilityLabel="Close upload dialog"
            style={[
              styles.closeBtn,
              { backgroundColor: theme.surfaceElevated, opacity: isBusy ? 0.45 : 1 },
            ]}
          >
            <Ionicons name="close" size={20} color={theme.text} />
          </Pressable>
        </View>

        {!selectedAsset ? (
          /* Step 1: Choose photo */
          <View style={styles.stepOneWrap}>
            <Pressable
              onPress={() => void handlePickPhoto()}
              accessibilityRole="button"
              accessibilityLabel="Choose photo from library"
              style={[
                styles.stepOnePicker,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <View style={[styles.stepOneIconWrap, { backgroundColor: theme.surfaceElevated }]}>
                <Ionicons name="images-outline" size={30} color={theme.text} />
              </View>
              <Text style={[styles.pickerTitle, { color: theme.text }]}>
                {retryWallpaper ? 'Choose the photo again' : 'Choose photo'}
              </Text>
              <Text style={[styles.pickerSub, { color: theme.textSubtle }]}>
                Pick a photo you took. We'll fill in the details.
              </Text>
            </Pressable>
          </View>
        ) : (
          /* Step 2: Review and publish */
          <>
            <KeyboardAvoidingView
              style={{ flex: 1 }}
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
              <ScrollView
                contentContainerStyle={styles.form}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {/* 1. Large photo preview with a Change photo button */}
                <View
                  style={[
                    styles.previewCard,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <Image
                    source={{ uri: selectedAsset.uri }}
                    style={styles.pickedPreview}
                    resizeMode="contain"
                  />
                  <View style={styles.previewMetaRow}>
                    <Text style={[styles.pickedMeta, { color: theme.textSubtle }]}>
                      {selectedAsset.width} × {selectedAsset.height}
                      {selectedFileBytes > 0 ? ` · ${formatFileSize(selectedFileBytes)}` : ''}
                    </Text>
                    <Pressable
                      onPress={() => void handlePickPhoto()}
                      disabled={isBusy}
                      accessibilityRole="button"
                      accessibilityLabel="Change photo"
                      style={[
                        styles.changePhotoBtn,
                        { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                      ]}
                    >
                      <Ionicons name="swap-horizontal-outline" size={14} color={theme.text} />
                      <Text style={[styles.changePhotoText, { color: theme.text }]}>
                        Change photo
                      </Text>
                    </Pressable>
                  </View>
                </View>

                {/* Non-blocking warning if landscape or low resolution */}
                {dimensionWarnings.length > 0 && (
                  <View
                    style={[
                      styles.warningBox,
                      { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                    ]}
                  >
                    <Ionicons name="alert-circle-outline" size={16} color={theme.textMuted} />
                    <View style={styles.warningTextCol}>
                      {dimensionWarnings.map((warning) => (
                        <Text key={warning} style={[styles.warningText, { color: theme.textMuted }]}>
                          {warning}
                        </Text>
                      ))}
                    </View>
                  </View>
                )}

                {/* 2. Title (prefilled & editable, with quiet analysis status + Re-detect) */}
                <View style={styles.field}>
                  <View style={styles.labelRow}>
                    <View style={styles.titleLabelMeta}>
                      <Text style={[styles.label, { color: theme.text }]}>Title</Text>
                      {analyzingImage && (
                        <View accessibilityLiveRegion="polite" style={styles.analyzingInline}>
                          <ActivityIndicator size="small" color={theme.textSubtle} />
                          <Text style={[styles.analyzingText, { color: theme.textSubtle }]}>
                            Analyzing photo...
                          </Text>
                        </View>
                      )}
                    </View>

                    <Pressable
                      onPress={handleRedetect}
                      disabled={isBusy || analyzingImage}
                      hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                      accessibilityRole="button"
                      accessibilityLabel="Re-detect title and tags from photo"
                      style={[
                        styles.redetectBtn,
                        {
                          opacity: isBusy || analyzingImage ? 0.45 : 1,
                        },
                      ]}
                    >
                      <Ionicons name="refresh-outline" size={13} color={theme.textMuted} />
                      <Text style={[styles.redetectText, { color: theme.textMuted }]}>
                        Re-detect
                      </Text>
                    </Pressable>
                  </View>
                  <TextInput
                    value={title}
                    onChangeText={(next) => {
                      titleEditedRef.current = next.trim().length > 0;
                      setTitle(next);
                    }}
                    editable={!isBusy}
                    placeholder={analyzingImage ? 'Analyzing photo...' : 'Enter a title'}
                    placeholderTextColor={theme.textSubtle}
                    maxLength={WALLPAPER_CONSTRAINTS.titleMax}
                    style={[
                      styles.input,
                      {
                        backgroundColor: theme.surface,
                        borderColor: theme.border,
                        color: theme.text,
                      },
                    ]}
                  />
                </View>

                {/* 3. Tags as editable chips */}
                <View style={styles.field}>
                  <Text style={[styles.label, { color: theme.text }]}>
                    Tags ({tags.length}/{WALLPAPER_CONSTRAINTS.tagsMax})
                  </Text>

                  {tags.length > 0 && (
                    <View style={styles.chipsWrap}>
                      {tags.map((tag) => (
                        <Pressable
                          key={tag}
                          disabled={isBusy}
                          onPress={() => {
                            hapticSelection();
                            tagsEditedRef.current = true;
                            setTags(tags.filter((t) => t !== tag));
                          }}
                          style={[styles.activeChip, { backgroundColor: theme.accentBg }]}
                        >
                          <Text style={[styles.activeChipText, { color: theme.accentText }]}>
                            {tag} ×
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  )}

                  <View style={styles.tagInputRow}>
                    <TextInput
                      value={tagDraft}
                      onChangeText={setTagDraft}
                      onSubmitEditing={handleAddTagDraft}
                      editable={!isBusy}
                      returnKeyType="done"
                      placeholder="Add tag (e.g. minimal, night)"
                      placeholderTextColor={theme.textSubtle}
                      style={[
                        styles.input,
                        {
                          flex: 1,
                          backgroundColor: theme.surface,
                          borderColor: theme.border,
                          color: theme.text,
                        },
                      ]}
                    />
                    <Pressable
                      onPress={handleAddTagDraft}
                      disabled={isBusy}
                      style={[
                        styles.addTagBtn,
                        { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                      ]}
                    >
                      <Text style={[styles.addTagText, { color: theme.text }]}>Add</Text>
                    </Pressable>
                  </View>

                  <View style={styles.chipsWrap}>
                    {SUGGESTED_TAGS.filter((t) => !tags.includes(t))
                      .slice(0, 6)
                      .map((tag) => (
                        <Pressable
                          key={tag}
                          disabled={isBusy}
                          onPress={() => handleToggleTag(tag)}
                          style={[styles.suggestChip, { backgroundColor: theme.surfaceElevated }]}
                        >
                          <Text style={[styles.suggestChipText, { color: theme.textMuted }]}>
                            + {tag}
                          </Text>
                        </Pressable>
                      ))}
                  </View>
                </View>

                {/* 4. Collapsed Camera details row */}
                <View
                  style={[
                    styles.cameraCard,
                    { backgroundColor: theme.surface, borderColor: theme.border },
                  ]}
                >
                  <Pressable
                    onPress={() => {
                      hapticSelection();
                      setCameraExpanded((prev) => !prev);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Toggle camera details"
                    style={styles.cameraHeaderRow}
                  >
                    <View style={styles.cameraHeaderLeft}>
                      <Text style={[styles.label, { color: theme.text }]}>Camera details</Text>
                      <Text numberOfLines={1} style={[styles.cameraSummary, { color: theme.textMuted }]}>
                        {cameraSummary}
                      </Text>
                    </View>
                    <Ionicons
                      name={cameraExpanded ? 'chevron-up' : 'chevron-down'}
                      size={18}
                      color={theme.textSubtle}
                    />
                  </Pressable>

                  {cameraExpanded && (
                    <View style={[styles.cameraBody, { borderTopColor: theme.border }]}>
                      <View style={[styles.segment, { backgroundColor: theme.surfaceElevated }]}>
                        {(['camera', 'phone'] as const).map((kind) => {
                          const active = deviceType === kind;
                          return (
                            <Pressable
                              key={kind}
                              disabled={isBusy}
                              onPress={() => {
                                hapticSelection();
                                setDeviceType(kind);
                              }}
                              style={[
                                styles.segmentBtn,
                                active && { backgroundColor: theme.surface },
                              ]}
                            >
                              <Ionicons
                                name={kind === 'phone' ? 'phone-portrait-outline' : 'camera-outline'}
                                size={14}
                                color={active ? theme.text : theme.textSubtle}
                              />
                              <Text
                                style={[
                                  styles.segmentText,
                                  { color: active ? theme.text : theme.textSubtle },
                                ]}
                              >
                                {kind === 'phone' ? 'Phone' : 'Camera'}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>

                      <View style={styles.field}>
                        <Text style={[styles.smallLabel, { color: theme.textMuted }]}>
                          {deviceType === 'phone' ? 'Phone Model' : 'Camera Model'}
                        </Text>
                        <TextInput
                          value={deviceModel}
                          onChangeText={setDeviceModel}
                          editable={!isBusy}
                          placeholder="Not detected"
                          placeholderTextColor={theme.textSubtle}
                          maxLength={WALLPAPER_CONSTRAINTS.deviceModelMax}
                          style={[
                            styles.input,
                            {
                              backgroundColor: theme.bg,
                              borderColor: theme.border,
                              color: theme.text,
                            },
                          ]}
                        />
                      </View>

                      <View style={styles.gridRow}>
                        <View style={styles.gridCol}>
                          <Text style={[styles.smallLabel, { color: theme.textMuted }]}>
                            Shutter Speed
                          </Text>
                          <TextInput
                            value={shutterSpeed}
                            onChangeText={setShutterSpeed}
                            editable={!isBusy}
                            placeholder="Not detected"
                            placeholderTextColor={theme.textSubtle}
                            maxLength={WALLPAPER_CONSTRAINTS.shutterSpeedMax}
                            style={[
                              styles.input,
                              {
                                backgroundColor: theme.bg,
                                borderColor: theme.border,
                                color: theme.text,
                              },
                            ]}
                          />
                        </View>
                        <View style={styles.gridCol}>
                          <Text style={[styles.smallLabel, { color: theme.textMuted }]}>ISO</Text>
                          <TextInput
                            value={iso}
                            onChangeText={setIso}
                            editable={!isBusy}
                            placeholder="Not detected"
                            placeholderTextColor={theme.textSubtle}
                            maxLength={WALLPAPER_CONSTRAINTS.isoMax}
                            style={[
                              styles.input,
                              {
                                backgroundColor: theme.bg,
                                borderColor: theme.border,
                                color: theme.text,
                              },
                            ]}
                          />
                        </View>
                      </View>

                      <View style={styles.gridRow}>
                        <View style={styles.gridCol}>
                          <Text style={[styles.smallLabel, { color: theme.textMuted }]}>
                            Aperture
                          </Text>
                          <TextInput
                            value={aperture}
                            onChangeText={setAperture}
                            editable={!isBusy}
                            placeholder="Not detected"
                            placeholderTextColor={theme.textSubtle}
                            maxLength={WALLPAPER_CONSTRAINTS.apertureMax}
                            style={[
                              styles.input,
                              {
                                backgroundColor: theme.bg,
                                borderColor: theme.border,
                                color: theme.text,
                              },
                            ]}
                          />
                        </View>
                        <View style={styles.gridCol}>
                          <Text style={[styles.smallLabel, { color: theme.textMuted }]}>
                            Focal Length
                          </Text>
                          <TextInput
                            value={focalLength}
                            onChangeText={setFocalLength}
                            editable={!isBusy}
                            placeholder="Not detected"
                            placeholderTextColor={theme.textSubtle}
                            maxLength={WALLPAPER_CONSTRAINTS.focalLengthMax}
                            style={[
                              styles.input,
                              {
                                backgroundColor: theme.bg,
                                borderColor: theme.border,
                                color: theme.text,
                              },
                            ]}
                          />
                        </View>
                      </View>
                    </View>
                  )}
                </View>

                {/* Inline sign-in chooser if signed out & user taps Sign in to publish */}
                {!user && authPromptOpen && (
                  <View
                    style={[
                      styles.authInlineCard,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <Text style={[styles.authBannerTitle, { color: theme.text }]}>
                      Sign in to publish
                    </Text>
                    <Text style={[styles.authBannerSub, { color: theme.textSubtle }]}>
                      Your photo and edits stay right here.
                    </Text>
                    <View style={styles.authButtonsStack}>
                      {appleAvailable && (
                        <AppleAuthentication.AppleAuthenticationButton
                          buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                          buttonStyle={
                            theme.isDark
                              ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                              : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
                          }
                          cornerRadius={10}
                          style={styles.appleBtn}
                          onPress={onSignInApple}
                        />
                      )}
                      <Pressable
                        onPress={onSignIn}
                        disabled={authLoading}
                        style={[styles.authBtn, { backgroundColor: theme.accentBg }]}
                      >
                        {authLoading ? (
                          <ActivityIndicator size="small" color={theme.accentText} />
                        ) : (
                          <Ionicons name="logo-google" size={14} color={theme.accentText} />
                        )}
                        <Text style={[styles.authBtnText, { color: theme.accentText }]}>
                          {authLoading ? 'Signing in...' : 'Continue with Google'}
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                )}

                {/* 5 & 6. Subtle photographer credit + rights confirmation text */}
                <View style={styles.footerNotes}>
                  {user && (
                    <Text style={[styles.creditNote, { color: theme.textSubtle }]}>
                      Credited as{' '}
                      <Text style={{ color: theme.textMuted, fontWeight: '600' }}>
                        {creditedName}
                      </Text>
                    </Text>
                  )}
                  <Text style={[styles.legalCopy, { color: theme.textSubtle }]}>
                    By publishing, you confirm you took this photo and that anyone can download it for free.
                  </Text>
                </View>

                {/* Upload progress / worker processing state */}
                {isBusy && (
                  <View
                    style={[
                      styles.progressCard,
                      { backgroundColor: theme.surface, borderColor: theme.border },
                    ]}
                  >
                    <View style={styles.progressTop}>
                      <ActivityIndicator size="small" color={theme.text} />
                      <Text style={[styles.progressLabel, { color: theme.text }]}>
                        {uploadStage === 'processing'
                          ? 'Processing your wallpaper'
                          : `Uploading photo... ${Math.round(uploadFraction * 100)}%`}
                      </Text>
                    </View>
                    {uploadStage === 'uploading' && (
                      <View style={[styles.progressTrack, { backgroundColor: theme.surfaceElevated }]}>
                        <View
                          style={[
                            styles.progressFill,
                            {
                              backgroundColor: theme.accentBg,
                              width: `${Math.max(5, Math.round(uploadFraction * 100))}%`,
                            },
                          ]}
                        />
                      </View>
                    )}
                  </View>
                )}

                {/* Failure banner + Retry */}
                {error && (
                  <View style={[styles.errorBox, { backgroundColor: theme.dangerBg }]}>
                    <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text>
                    {uploadStage === 'failed' && (
                      <Pressable
                        onPress={() => void handlePublish()}
                        accessibilityRole="button"
                        accessibilityLabel="Retry upload"
                        style={[styles.retryInlineBtn, { backgroundColor: theme.danger }]}
                      >
                        <Ionicons name="refresh" size={14} color="#FFFFFF" />
                        <Text style={styles.retryInlineText}>Retry</Text>
                      </Pressable>
                    )}
                  </View>
                )}
              </ScrollView>
            </KeyboardAvoidingView>

            {/* 7. Footer extended seamlessly to bottom edge */}
            <View
              style={[
                styles.footer,
                {
                  backgroundColor: theme.surface,
                  borderTopColor: theme.border,
                  paddingBottom: Math.max(insets.bottom, 14),
                },
              ]}
            >
              {user ? (
                <Pressable
                  onPress={() => void handlePublish()}
                  disabled={isBusy}
                  accessibilityRole="button"
                  accessibilityLabel={uploadStage === 'failed' ? 'Retry upload' : 'Publish wallpaper'}
                  style={[
                    styles.publishBtn,
                    { backgroundColor: theme.accentBg, opacity: isBusy ? 0.65 : 1 },
                  ]}
                >
                  {isBusy ? (
                    <ActivityIndicator size="small" color={theme.accentText} />
                  ) : (
                    <Ionicons
                      name={uploadStage === 'failed' ? 'refresh-outline' : 'cloud-upload-outline'}
                      size={18}
                      color={theme.accentText}
                    />
                  )}
                  <Text style={[styles.publishBtnText, { color: theme.accentText }]}>
                    {uploadStage === 'processing'
                      ? 'Processing your wallpaper...'
                      : uploadStage === 'uploading'
                        ? `Uploading... ${Math.round(uploadFraction * 100)}%`
                        : uploadStage === 'failed'
                          ? 'Retry'
                          : 'Publish'}
                  </Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => void handlePublish()}
                  disabled={authLoading}
                  accessibilityRole="button"
                  accessibilityLabel="Sign in to publish"
                  style={[styles.publishBtn, { backgroundColor: theme.accentBg }]}
                >
                  {authLoading ? (
                    <ActivityIndicator size="small" color={theme.accentText} />
                  ) : (
                    <Ionicons name="log-in-outline" size={18} color={theme.accentText} />
                  )}
                  <Text style={[styles.publishBtnText, { color: theme.accentText }]}>
                    Sign in to publish
                  </Text>
                </Pressable>
              )}
            </View>
          </>
        )}
      </SafeAreaView>
    </Modal>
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
  },
  headerTitle: { fontSize: 18, fontWeight: '700' },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepOneWrap: {
    flex: 1,
    padding: 20,
    justifyContent: 'center',
  },
  stepOnePicker: {
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: 'dashed',
    paddingVertical: 44,
    paddingHorizontal: 24,
    alignItems: 'center',
    gap: 10,
  },
  stepOneIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  pickerTitle: { fontSize: 16, fontWeight: '700' },
  pickerSub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  form: { padding: 18, gap: 14, paddingBottom: 28 },
  previewCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  pickedPreview: {
    width: '100%',
    height: 240,
    borderRadius: 10,
    backgroundColor: '#0B0B0D',
  },
  previewMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  pickedMeta: { fontSize: 12, fontVariant: ['tabular-nums'] },
  changePhotoBtn: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  changePhotoText: { fontSize: 12.5, fontWeight: '600' },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  warningTextCol: { flex: 1, gap: 4 },
  warningText: { fontSize: 12, lineHeight: 17 },
  field: { gap: 6 },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleLabelMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  analyzingInline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  analyzingText: {
    fontSize: 11.5,
    fontWeight: '500',
  },
  redetectBtn: {
    minHeight: 30,
    paddingHorizontal: 6,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  redetectText: {
    fontSize: 12,
    fontWeight: '500',
  },
  label: { fontSize: 13, fontWeight: '600' },
  smallLabel: { fontSize: 11, fontWeight: '500', marginBottom: 4 },
  input: {
    height: 44,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  tagInputRow: { flexDirection: 'row', gap: 8 },
  addTagBtn: {
    height: 44,
    minWidth: 56,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addTagText: { fontSize: 13, fontWeight: '600' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  activeChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  activeChipText: { fontSize: 12, fontWeight: '600' },
  suggestChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  suggestChipText: { fontSize: 12 },
  cameraCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  cameraHeaderRow: {
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  cameraHeaderLeft: {
    flex: 1,
    gap: 2,
  },
  cameraSummary: {
    fontSize: 12,
  },
  cameraBody: {
    padding: 14,
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  segment: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 10,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    height: 36,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  segmentText: { fontSize: 13, fontWeight: '600' },
  gridRow: { flexDirection: 'row', gap: 10 },
  gridCol: { flex: 1 },
  footerNotes: {
    gap: 4,
    paddingHorizontal: 8,
  },
  creditNote: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
  },
  authInlineCard: {
    padding: 14,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  authBannerTitle: { fontSize: 14, fontWeight: '700' },
  authBannerSub: { fontSize: 12 },
  authButtonsStack: { gap: 8, marginTop: 2 },
  appleBtn: { width: '100%', height: 44 },
  authBtn: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  authBtnText: { fontSize: 13, fontWeight: '600' },
  legalCopy: {
    fontSize: 11.5,
    lineHeight: 16,
    textAlign: 'center',
  },
  progressCard: {
    padding: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  progressTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  progressLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
  progressTrack: {
    height: 5,
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  errorBox: {
    padding: 12,
    borderRadius: 12,
    gap: 10,
  },
  errorText: { fontSize: 12.5, fontWeight: '500', lineHeight: 17 },
  retryInlineBtn: {
    alignSelf: 'flex-start',
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  retryInlineText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  footer: {
    paddingHorizontal: 18,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  publishBtn: {
    height: 48,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  publishBtnText: { fontSize: 15, fontWeight: '600' },
});
