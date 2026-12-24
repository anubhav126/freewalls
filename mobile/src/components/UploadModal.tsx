import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { BatchUploadQueue } from './BatchUploadQueue';
import {
  MAX_BATCH_UPLOADS,
  computeBatchSummary,
  formatBatchFailureSummary,
  formatDiscardPrompt,
  nextActiveIndexAfterRemove,
  planBatchAddition,
  shouldAutoCloseAfterBatch,
  validateMobileBatchAsset,
  type UploadItemStage,
} from '../utils/batchUpload';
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

interface MobileUploadDraftItem {
  id: string;
  asset: ImagePicker.ImagePickerAsset;
  fileSizeBytes: number;
  fileError: string | null;
  parsedExif: ParsedExifMetadata;
  title: string;
  deviceType: DeviceType;
  deviceModel: string;
  shutterSpeed: string;
  iso: string;
  aperture: string;
  focalLength: string;
  tags: string[];
  tagDraft: string;
  analyzingImage: boolean;
  analysisSource: ImageAnalysisResult['source'] | null;
  stage: UploadItemStage;
  progress: number;
  submitError: string | null;
  publishedWallpaper: WallpaperItem | null;
}

interface ItemMetaRefs {
  titleEdited: boolean;
  tagsEdited: boolean;
  jobId: number;
  analysisPromise: Promise<ImageAnalysisResult> | null;
  publication: { id: string; uid: string; firstAttempt: string; created: boolean } | null;
  processedMedia: Awaited<ReturnType<typeof uploadWallpaperToVercelBlob>> | null;
  lastAnalyzedUid: string | null;
  analysisSource: ImageAnalysisResult['source'] | null;
}

function createDraftId(): string {
  return `mob-draft-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function createItemMeta(): ItemMetaRefs {
  return {
    titleEdited: false,
    tagsEdited: false,
    jobId: 0,
    analysisPromise: null,
    publication: null,
    processedMedia: null,
    lastAnalyzedUid: null,
    analysisSource: null,
  };
}

async function resolveAssetFileSize(asset: ImagePicker.ImagePickerAsset): Promise<number> {
  if (typeof asset.fileSize === 'number' && asset.fileSize > 0) {
    return asset.fileSize;
  }
  const info = await FileSystem.getInfoAsync(asset.uri).catch(() => null);
  if (info && info.exists && typeof info.size === 'number' && info.size > 0) {
    return info.size;
  }
  return 0;
}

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
  onBatchUploadComplete?: (wallpapers: WallpaperItem[]) => void;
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
  onBatchUploadComplete,
  onOwnUploadsChanged,
}: UploadModalProps) {
  const insets = useSafeAreaInsets();
  const maxUploads = retryWallpaper ? 1 : MAX_BATCH_UPLOADS;

  const [items, setItems] = useState<MobileUploadDraftItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);

  const [cameraExpanded, setCameraExpanded] = useState(false);
  const [authPromptOpen, setAuthPromptOpen] = useState(false);

  const itemsRef = useRef<MobileUploadDraftItem[]>([]);
  itemsRef.current = items;
  const metaMapRef = useRef<Map<string, ItemMetaRefs>>(new Map());
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const metaMap = metaMapRef.current;
    return () => {
      mountedRef.current = false;
      for (const meta of metaMap.values()) {
        meta.jobId += 1;
      }
      metaMap.clear();
    };
  }, []);

  const activeItem = useMemo(
    () => items.find((item) => item.id === activeId) ?? items[0] ?? null,
    [items, activeId],
  );

  const batchSummary = useMemo(() => computeBatchSummary(items), [items]);
  const isBusy = batchSummary.isBusy;

  const updateItem = useCallback(
    (id: string, updater: (prev: MobileUploadDraftItem) => MobileUploadDraftItem) => {
      setItems((prev) => prev.map((item) => (item.id === id ? updater(item) : item)));
    },
    [],
  );

  const disposeItemMeta = useCallback((id: string) => {
    const meta = metaMapRef.current.get(id);
    if (!meta) return;
    meta.jobId += 1;
    metaMapRef.current.delete(id);
  }, []);

  const resetForm = useCallback(() => {
    for (const id of [...metaMapRef.current.keys()]) {
      disposeItemMeta(id);
    }
    submittingRef.current = false;
    setItems([]);
    setActiveId(null);
    setBatchNotice(null);
    setBatchError(null);
    setCameraExpanded(false);
    setAuthPromptOpen(false);
  }, [disposeItemMeta]);

  const handleAttemptClose = () => {
    if (isBusy || submittingRef.current) return;
    if (itemsRef.current.length === 0 || shouldAutoCloseAfterBatch(itemsRef.current)) {
      resetForm();
      onClose();
      return;
    }

    hapticWarning();
    const prompt = formatDiscardPrompt(itemsRef.current.length);
    Alert.alert(prompt.title, prompt.message, [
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

  const runItemAnalysis = useCallback(
    (
      id: string,
      asset: ImagePicker.ImagePickerAsset,
      parsedExif: ParsedExifMetadata,
      forceOverwrite: boolean,
      targetUser: User | null,
    ) => {
      const meta = metaMapRef.current.get(id);
      if (!meta) return;

      meta.jobId += 1;
      const jobId = meta.jobId;
      meta.lastAnalyzedUid = targetUser?.uid ?? null;

      if (forceOverwrite) {
        meta.titleEdited = false;
        meta.tagsEdited = false;
      }

      updateItem(id, (prev) => ({ ...prev, analyzingImage: true }));

      const task = analyzeWallpaperImage({
        uri: asset.uri,
        width: asset.width || 1920,
        height: asset.height || 1080,
        fileName: asset.fileName,
        rawExif: (asset.exif as Record<string, unknown> | undefined) ?? null,
        parsedExif,
        user: targetUser,
      });

      meta.analysisPromise = task;

      task
        .then((analysis) => {
          const currentMeta = metaMapRef.current.get(id);
          if (!mountedRef.current || !currentMeta || currentMeta.jobId !== jobId) return;

          currentMeta.analysisSource = analysis.source;
          updateItem(id, (prev) => ({
            ...prev,
            analysisSource: analysis.source,
            ...((forceOverwrite || !currentMeta.titleEdited) ? { title: analysis.title } : {}),
            ...((forceOverwrite || !currentMeta.tagsEdited) ? { tags: analysis.tags } : {}),
          }));
          hapticSuccess();
        })
        .catch(() => {
          // analyzeWallpaperImage already falls back cleanly
        })
        .finally(() => {
          const currentMeta = metaMapRef.current.get(id);
          if (mountedRef.current && currentMeta && currentMeta.jobId === jobId) {
            currentMeta.analysisPromise = null;
            updateItem(id, (prev) => ({ ...prev, analyzingImage: false }));
          }
        });

      return task;
    },
    [updateItem],
  );

  // When a user signs in after selecting photos, re-run analysis for items not yet analyzed under that account.
  useEffect(() => {
    if (!visible || isBusy) return;

    if (!user) {
      for (const meta of metaMapRef.current.values()) {
        meta.lastAnalyzedUid = null;
      }
      return;
    }

    setAuthPromptOpen(false);

    for (const item of items) {
      if (item.stage === 'published' || item.fileError) continue;
      const meta = metaMapRef.current.get(item.id);
      if (!meta || meta.lastAnalyzedUid === user.uid || meta.analysisSource === 'ai-vision') {
        continue;
      }
      void runItemAnalysis(item.id, item.asset, item.parsedExif, false, user);
    }
  }, [visible, user, items, isBusy, runItemAnalysis]);

  const handlePickPhotos = async () => {
    if (isBusy) return;
    setBatchError(null);
    hapticLight();

    const currentItems = itemsRef.current;
    const remainingSlots = Math.max(0, maxUploads - currentItems.length);
    if (remainingSlots === 0) {
      const capPlan = planBatchAddition({
        currentCount: currentItems.length,
        incomingCount: 1,
        max: maxUploads,
      });
      setBatchNotice(capPlan.notice);
      hapticWarning();
      return;
    }

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      hapticError();
      setBatchError('Allow Photos access in iOS Settings to select photos.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: !retryWallpaper,
      selectionLimit: retryWallpaper ? 1 : remainingSlots,
      allowsEditing: false,
      quality: 1,
      exif: true,
    });

    if (result.canceled || !result.assets || result.assets.length === 0) return;

    const plan = planBatchAddition({
      currentCount: itemsRef.current.length,
      incomingCount: result.assets.length,
      max: maxUploads,
    });
    setBatchNotice(plan.notice);
    if (plan.acceptedCount === 0) {
      hapticWarning();
      return;
    }

    const chosenAssets = result.assets.slice(0, plan.acceptedCount);
    const resolvedSizes = await Promise.all(chosenAssets.map((asset) => resolveAssetFileSize(asset)));

    const keepRetryMeta = Boolean(retryWallpaper);
    let anyExifFound = false;
    let anyValidationError = false;

    const newDrafts: MobileUploadDraftItem[] = chosenAssets.map((asset, index) => {
      const id = createDraftId();
      const fileSizeBytes = resolvedSizes[index] ?? 0;
      const fileError = validateMobileBatchAsset({
        mimeType: asset.mimeType,
        fileName: asset.fileName,
        uri: asset.uri,
        fileSizeBytes,
      });
      if (fileError) {
        anyValidationError = true;
      }

      const parsedExif = parseNativeIosExif(asset.exif as Record<string, unknown> | undefined);
      if (parsedExif.foundAny) {
        anyExifFound = true;
      }

      const meta = createItemMeta();
      meta.titleEdited = keepRetryMeta;
      meta.tagsEdited = keepRetryMeta;
      metaMapRef.current.set(id, meta);

      return {
        id,
        asset,
        fileSizeBytes,
        fileError,
        parsedExif,
        title: retryWallpaper?.title ?? '',
        deviceType: parsedExif.deviceType ?? 'phone',
        deviceModel: parsedExif.deviceModel ?? '',
        shutterSpeed: parsedExif.shutterSpeed ?? '',
        iso: parsedExif.iso ?? '',
        aperture: parsedExif.aperture ?? '',
        focalLength: parsedExif.focalLength ?? '',
        tags: retryWallpaper?.tags ?? [],
        tagDraft: '',
        analyzingImage: false,
        analysisSource: null,
        stage: 'idle',
        progress: 0,
        submitError: fileError,
        publishedWallpaper: null,
      };
    });

    setItems((prev) => [...prev, ...newDrafts]);
    if (currentItems.length === 0 && newDrafts.length > 0) {
      setActiveId(newDrafts[0].id);
    } else if (newDrafts.length > 0) {
      setActiveId(newDrafts[newDrafts.length - 1].id);
    }

    if (anyValidationError) {
      hapticError();
    } else if (anyExifFound) {
      hapticSuccess();
    } else {
      hapticLight();
    }

    for (const draft of newDrafts) {
      if (!draft.fileError) {
        void runItemAnalysis(draft.id, draft.asset, draft.parsedExif, false, user);
      }
    }
  };

  const handleReplaceActivePhoto = async () => {
    if (!activeItem || isBusy || activeItem.stage === 'published') return;
    setBatchError(null);
    hapticLight();

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      hapticError();
      updateItem(activeItem.id, (prev) => ({
        ...prev,
        submitError: 'Allow Photos access in iOS Settings to select a photo.',
      }));
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: false,
      allowsEditing: false,
      quality: 1,
      exif: true,
    });

    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    const targetId = activeItem.id;
    const fileSizeBytes = await resolveAssetFileSize(asset);
    const fileError = validateMobileBatchAsset({
      mimeType: asset.mimeType,
      fileName: asset.fileName,
      uri: asset.uri,
      fileSizeBytes,
    });
    const parsedExif = parseNativeIosExif(asset.exif as Record<string, unknown> | undefined);
    const keepRetryMeta = Boolean(retryWallpaper);

    const meta = metaMapRef.current.get(targetId) ?? createItemMeta();
    meta.jobId += 1;
    meta.analysisPromise = null;
    meta.publication = null;
    meta.processedMedia = null;
    meta.lastAnalyzedUid = null;
    meta.analysisSource = null;
    meta.titleEdited = keepRetryMeta;
    meta.tagsEdited = keepRetryMeta;
    metaMapRef.current.set(targetId, meta);

    updateItem(targetId, (prev) => ({
      ...prev,
      asset,
      fileSizeBytes,
      fileError,
      parsedExif,
      title: retryWallpaper?.title ?? '',
      tags: retryWallpaper?.tags ?? [],
      tagDraft: '',
      deviceType: parsedExif.deviceType ?? 'phone',
      deviceModel: parsedExif.deviceModel ?? '',
      shutterSpeed: parsedExif.shutterSpeed ?? '',
      iso: parsedExif.iso ?? '',
      aperture: parsedExif.aperture ?? '',
      focalLength: parsedExif.focalLength ?? '',
      analyzingImage: false,
      analysisSource: null,
      stage: 'idle',
      progress: 0,
      submitError: fileError,
      publishedWallpaper: null,
    }));

    if (fileError) {
      hapticError();
    } else {
      if (parsedExif.foundAny) hapticSuccess();
      else hapticLight();
      void runItemAnalysis(targetId, asset, parsedExif, false, user);
    }
  };

  const handleRemoveItem = (id: string) => {
    if (isBusy) return;
    const current = itemsRef.current;
    const removedIndex = current.findIndex((item) => item.id === id);
    if (removedIndex < 0 || current[removedIndex].stage === 'published') return;

    hapticSelection();
    const currentIndex = Math.max(
      0,
      current.findIndex((item) => item.id === activeId),
    );
    const nextIndex = nextActiveIndexAfterRemove(currentIndex, removedIndex, current.length);
    const nextItems = current.filter((item) => item.id !== id);

    disposeItemMeta(id);
    setItems(nextItems);
    setActiveId(nextIndex >= 0 && nextItems[nextIndex] ? nextItems[nextIndex].id : null);
    setBatchNotice(null);
    setBatchError(null);
  };

  const handleRedetect = () => {
    if (!activeItem || isBusy || activeItem.analyzingImage || activeItem.stage === 'published' || activeItem.fileError) {
      return;
    }
    hapticSelection();
    void runItemAnalysis(activeItem.id, activeItem.asset, activeItem.parsedExif, true, user);
  };

  const handleAddTagDraft = () => {
    if (!activeItem || activeItem.stage === 'published' || !activeItem.tagDraft.trim()) return;
    hapticSelection();
    const meta = metaMapRef.current.get(activeItem.id);
    if (meta) meta.tagsEdited = true;
    updateItem(activeItem.id, (prev) => ({
      ...prev,
      tags: parseTagInput(prev.tagDraft, prev.tags, WALLPAPER_CONSTRAINTS.tagsMax),
      tagDraft: '',
    }));
  };

  const handleToggleTag = (tag: string) => {
    if (!activeItem || activeItem.stage === 'published') return;
    hapticSelection();
    const meta = metaMapRef.current.get(activeItem.id);
    if (meta) meta.tagsEdited = true;
    const clean = normalizeTag(tag);
    updateItem(activeItem.id, (prev) => {
      if (prev.tags.includes(clean)) {
        return { ...prev, tags: prev.tags.filter((t) => t !== clean) };
      }
      if (prev.tags.length < WALLPAPER_CONSTRAINTS.tagsMax) {
        return { ...prev, tags: [...prev.tags, clean] };
      }
      return prev;
    });
  };

  const publishSingleItem = async (
    item: MobileUploadDraftItem,
    currentUser: User,
  ): Promise<{ ok: boolean; wallpaper?: WallpaperItem; error?: string }> => {
    const meta = metaMapRef.current.get(item.id);
    if (!meta) {
      return { ok: false, error: 'Selected photo is no longer available.' };
    }

    const assetError =
      item.fileError ||
      validateMobileBatchAsset({
        mimeType: item.asset.mimeType,
        fileName: item.asset.fileName,
        uri: item.asset.uri,
        fileSizeBytes: item.fileSizeBytes,
      });
    if (assetError) {
      updateItem(item.id, (prev) => ({
        ...prev,
        stage: 'failed',
        progress: 0,
        submitError: assetError,
      }));
      return { ok: false, error: assetError };
    }

    updateItem(item.id, (prev) => ({
      ...prev,
      stage: 'uploading',
      progress: 2,
      submitError: null,
    }));

    let activeAttempt = '';
    try {
      let resolvedTitle = item.title.trim();
      let finalTags = item.tagDraft.trim()
        ? parseTagInput(item.tagDraft, item.tags, WALLPAPER_CONSTRAINTS.tagsMax)
        : item.tags;
      if (item.tagDraft.trim()) {
        updateItem(item.id, (prev) => ({ ...prev, tags: finalTags, tagDraft: '' }));
      }

      if (
        meta.analysisPromise &&
        (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin || finalTags.length < 1)
      ) {
        const analyzed = await meta.analysisPromise.catch(() => null);
        if (analyzed) {
          if (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin) {
            resolvedTitle = analyzed.title;
          }
          if (finalTags.length < 1) {
            finalTags = analyzed.tags;
          }
          updateItem(item.id, (prev) => ({
            ...prev,
            analysisSource: analyzed.source,
            title: resolvedTitle,
            tags: finalTags,
          }));
        }
      }

      if (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin || finalTags.length < 1) {
        const fallback = buildSmartExifFallback({
          uri: item.asset.uri,
          width: item.asset.width || 1920,
          height: item.asset.height || 1080,
          fileName: item.asset.fileName,
          rawExif: (item.asset.exif as Record<string, unknown> | undefined) ?? null,
          parsedExif: item.parsedExif,
          user: currentUser,
        });
        if (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin) {
          resolvedTitle = fallback.title;
        }
        if (finalTags.length < 1) {
          finalTags = fallback.tags;
        }
        updateItem(item.id, (prev) => ({
          ...prev,
          analysisSource: fallback.source,
          title: resolvedTitle,
          tags: finalTags,
        }));
      }

      const resolvedDeviceModel =
        item.deviceModel.trim().length >= WALLPAPER_CONSTRAINTS.deviceModelMin
          ? item.deviceModel.trim()
          : item.deviceType === 'phone'
            ? 'Phone Camera'
            : 'Digital Camera';

      const width = item.asset.width || 1920;
      const height = item.asset.height || 1080;
      const orientation = deriveOrientation(width, height);
      const captureSettings = buildCaptureSettingsSummary({
        focalLength: item.focalLength,
        aperture: item.aperture,
        shutterSpeed: item.shutterSpeed,
        iso: item.iso,
      });

      const basePayload = {
        title: resolvedTitle,
        description: '',
        deviceType: item.deviceType,
        deviceModel: resolvedDeviceModel,
        shutterSpeed: item.shutterSpeed,
        iso: item.iso,
        aperture: item.aperture,
        focalLength: item.focalLength,
        focalLength35mm:
          item.focalLength.trim() === (item.parsedExif.focalLength ?? '')
            ? (item.parsedExif.focalLength35mm ?? undefined)
            : undefined,
        captureSettings,
        tags: finalTags,
        width,
        height,
        fileSizeBytes: item.fileSizeBytes || 1,
        orientation,
      };

      const draft = meta.publication ?? {
        id: retryWallpaper?.id ?? newWallpaperPublicationId(),
        uid: currentUser.uid,
        firstAttempt: newWallpaperPublicationId(),
        created: Boolean(retryWallpaper),
      };
      if (draft.uid !== currentUser.uid || (retryWallpaper && retryWallpaper.uploaderUid !== currentUser.uid)) {
        throw new Error('Sign back in to the account that started this upload.');
      }
      meta.publication = draft;
      activeAttempt = draft.created ? newWallpaperPublicationId() : draft.firstAttempt;

      if (draft.created) {
        const published = await markWallpaperProcessingRecord(draft.id, currentUser, activeAttempt);
        if (published) {
          updateItem(item.id, (prev) => ({
            ...prev,
            stage: 'published',
            progress: 100,
            submitError: null,
            publishedWallpaper: published,
          }));
          onUploadSuccess(published);
          onOwnUploadsChanged?.();
          return { ok: true, wallpaper: published };
        }
      } else {
        await createProcessingWallpaperRecord(currentUser, basePayload, draft.id, activeAttempt);
        draft.created = true;
      }

      const processingId = draft.id;
      onOwnUploadsChanged?.();

      const uploaded =
        meta.processedMedia ??
        (await uploadWallpaperToVercelBlob(
          currentUser,
          item.asset.uri,
          item.asset.mimeType,
          item.asset.fileName,
          {
            wallpaperId: processingId,
            onProgress: ({ stage, fraction }) => {
              const pct = Math.max(2, Math.min(100, Math.round(fraction * 100)));
              updateItem(item.id, (prev) => ({
                ...prev,
                stage,
                progress: pct,
              }));
            },
          },
        ));

      if (hasPublicationMedia(uploaded)) meta.processedMedia = uploaded;
      updateItem(item.id, (prev) => ({
        ...prev,
        stage: 'processing',
        progress: 100,
      }));

      const created = await finalizePublishedWallpaperRecord(
        processingId,
        currentUser,
        {
          ...basePayload,
          imageUrl: uploaded.imageUrl,
          thumbnailUrl: uploaded.thumbnailUrl,
          previewUrl: uploaded.previewUrl,
          fileSizeBytes: uploaded.fileSizeBytes,
        },
        activeAttempt,
      );

      updateItem(item.id, (prev) => ({
        ...prev,
        stage: 'published',
        progress: 100,
        submitError: null,
        publishedWallpaper: created,
      }));
      onUploadSuccess(created);
      onOwnUploadsChanged?.();
      return { ok: true, wallpaper: created };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed. Please try again.';
      if (meta.publication && activeAttempt) {
        await markWallpaperFailedRecord(meta.publication.id, currentUser, activeAttempt, msg);
        onOwnUploadsChanged?.();
      }
      updateItem(item.id, (prev) => ({
        ...prev,
        stage: 'failed',
        progress: 0,
        submitError: msg,
      }));
      return { ok: false, error: msg };
    }
  };

  const handlePublish = async () => {
    if (submittingRef.current || isBusy) return;
    setBatchError(null);

    if (!user) {
      hapticLight();
      if (appleAvailable) {
        setAuthPromptOpen(true);
      } else {
        onSignIn();
      }
      return;
    }

    const snapshot = itemsRef.current;
    const pendingItems = snapshot.filter((item) => item.stage !== 'published');
    if (pendingItems.length === 0) {
      resetForm();
      onClose();
      return;
    }

    submittingRef.current = true;
    const publishedInRun: WallpaperItem[] = [];
    const failedIds: string[] = [];

    try {
      for (const candidate of pendingItems) {
        const latest = itemsRef.current.find((i) => i.id === candidate.id) ?? candidate;
        setActiveId(latest.id);
        const res = await publishSingleItem(latest, user);
        if (res.ok && res.wallpaper) {
          publishedInRun.push(res.wallpaper);
        } else {
          failedIds.push(latest.id);
        }
      }

      if (failedIds.length === 0) {
        const allPublished = snapshot
          .map((item) => item.publishedWallpaper)
          .filter((w): w is WallpaperItem => Boolean(w));
        const combined = [...allPublished, ...publishedInRun];
        const uniqueById = Array.from(new Map(combined.map((w) => [w.id, w])).values());
        hapticSuccess();
        if (uniqueById.length > 0) {
          onBatchUploadComplete?.(uniqueById);
        }
        resetForm();
        onClose();
        return;
      }

      const finalSnapshot = itemsRef.current;
      if (shouldAutoCloseAfterBatch(finalSnapshot)) {
        resetForm();
        onClose();
        return;
      }

      hapticError();
      setActiveId(failedIds[0]);
      const publishedTotal = finalSnapshot.filter((i) => i.stage === 'published').length;
      setBatchError(
        formatBatchFailureSummary(snapshot.length, publishedTotal, failedIds.length),
      );
    } finally {
      submittingRef.current = false;
    }
  };

  const dimensionWarnings = useMemo(() => {
    if (!activeItem) return [];
    const warnings: string[] = [];
    const w = activeItem.asset.width || 0;
    const h = activeItem.asset.height || 0;
    if (w > 0 && h > 0) {
      if (w > h) {
        warnings.push('Landscape photo — suited for desktop monitors rather than portrait phones.');
      }
      if (Math.min(w, h) < 1080 || Math.max(w, h) < 1440) {
        warnings.push(`Low resolution (${w} × ${h}) — may look soft on Retina displays.`);
      }
    }
    return warnings;
  }, [activeItem]);

  const cameraSummary = useMemo(() => {
    if (!activeItem) return 'Not detected';
    const parts = [
      activeItem.deviceModel.trim(),
      activeItem.focalLength.trim(),
      activeItem.aperture.trim(),
      activeItem.shutterSpeed.trim(),
      activeItem.iso.trim(),
    ].filter(Boolean);
    if (parts.length === 0) return 'Not detected';
    return parts.slice(0, 3).join(' · ');
  }, [activeItem]);

  const queueItems = useMemo(
    () =>
      items.map((item, idx) => ({
        id: item.id,
        previewUri: item.asset.uri || null,
        label: item.title.trim() || item.asset.fileName || `Photo ${idx + 1}`,
        stage: item.stage,
        hasError: Boolean(item.fileError || item.submitError),
      })),
    [items],
  );

  const isActivePublished = activeItem?.stage === 'published';
  const isActiveDisabled = isBusy || Boolean(isActivePublished);
  const creditedName = user?.displayName?.trim() || 'Photographer';
  const activeError = activeItem?.submitError ?? null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      allowSwipeDismissal={!isBusy && items.length === 0}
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

        {items.length === 0 ? (
          /* Step 1: Choose up to 5 photos */
          <View style={styles.stepOneWrap}>
            {batchError && (
              <View style={[styles.errorBox, { backgroundColor: theme.dangerBg, marginBottom: 14 }]}>
                <Text style={[styles.errorText, { color: theme.danger }]}>{batchError}</Text>
              </View>
            )}
            <Pressable
              onPress={() => void handlePickPhotos()}
              accessibilityRole="button"
              accessibilityLabel={
                retryWallpaper
                  ? 'Choose photo from library'
                  : `Choose up to ${maxUploads} photos from library`
              }
              style={[
                styles.stepOnePicker,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <View style={[styles.stepOneIconWrap, { backgroundColor: theme.surfaceElevated }]}>
                <Ionicons name="images-outline" size={30} color={theme.text} />
              </View>
              <Text style={[styles.pickerTitle, { color: theme.text }]}>
                {retryWallpaper ? 'Choose the photo again' : 'Choose photos'}
              </Text>
              <Text style={[styles.pickerSub, { color: theme.textSubtle }]}>
                {retryWallpaper
                  ? "Pick the photo you took. We'll fill in the details."
                  : `Select up to ${maxUploads} photos you took. We'll auto-fill details for each.`}
              </Text>
            </Pressable>
          </View>
        ) : (
          /* Step 2: Queue strip + active item editor */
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
                {!retryWallpaper && (
                  <BatchUploadQueue
                    items={queueItems}
                    activeId={activeItem?.id ?? null}
                    maxItems={maxUploads}
                    disabled={isBusy}
                    publishedCount={batchSummary.publishedCount}
                    theme={theme}
                    onSelect={(id) => {
                      hapticSelection();
                      setActiveId(id);
                    }}
                    onRemove={handleRemoveItem}
                    onAddMore={() => void handlePickPhotos()}
                  />
                )}

                {batchNotice && (
                  <View
                    style={[
                      styles.warningBox,
                      { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                    ]}
                  >
                    <Ionicons name="information-circle-outline" size={16} color={theme.textMuted} />
                    <View style={styles.warningTextCol}>
                      <Text style={[styles.warningText, { color: theme.textMuted }]}>
                        {batchNotice}
                      </Text>
                    </View>
                  </View>
                )}

                {batchError && (
                  <View style={[styles.errorBox, { backgroundColor: theme.dangerBg }]}>
                    <Text style={[styles.errorText, { color: theme.danger }]}>{batchError}</Text>
                  </View>
                )}

                {activeItem && (
                  <>
                    {/* 1. Large photo preview with Change photo button */}
                    <View
                      style={[
                        styles.previewCard,
                        { backgroundColor: theme.surface, borderColor: theme.border },
                      ]}
                    >
                      <Image
                        source={{ uri: activeItem.asset.uri }}
                        style={styles.pickedPreview}
                        resizeMode="contain"
                      />
                      <View style={styles.previewMetaRow}>
                        <Text style={[styles.pickedMeta, { color: theme.textSubtle }]}>
                          {activeItem.asset.width} × {activeItem.asset.height}
                          {activeItem.fileSizeBytes > 0
                            ? ` · ${formatFileSize(activeItem.fileSizeBytes)}`
                            : ''}
                        </Text>
                        {!isActivePublished && (
                          <Pressable
                            onPress={() => void handleReplaceActivePhoto()}
                            disabled={isBusy}
                            accessibilityRole="button"
                            accessibilityLabel="Change photo"
                            style={[
                              styles.changePhotoBtn,
                              {
                                backgroundColor: theme.surfaceElevated,
                                borderColor: theme.border,
                                opacity: isBusy ? 0.45 : 1,
                              },
                            ]}
                          >
                            <Ionicons name="swap-horizontal-outline" size={14} color={theme.text} />
                            <Text style={[styles.changePhotoText, { color: theme.text }]}>
                              Change photo
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    </View>

                    {isActivePublished && (
                      <View
                        style={[
                          styles.publishedNoticeBox,
                          { backgroundColor: theme.successBg },
                        ]}
                      >
                        <Ionicons name="checkmark-circle" size={16} color={theme.success} />
                        <Text style={[styles.publishedNoticeText, { color: theme.success }]}>
                          This wallpaper is already published. Finish or retry remaining photos below.
                        </Text>
                      </View>
                    )}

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
                            <Text
                              key={warning}
                              style={[styles.warningText, { color: theme.textMuted }]}
                            >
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
                          {activeItem.analyzingImage && (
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
                          disabled={
                            isActiveDisabled ||
                            activeItem.analyzingImage ||
                            Boolean(activeItem.fileError)
                          }
                          hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                          accessibilityRole="button"
                          accessibilityLabel="Re-detect title and tags from photo"
                          style={[
                            styles.redetectBtn,
                            {
                              opacity:
                                isActiveDisabled ||
                                activeItem.analyzingImage ||
                                Boolean(activeItem.fileError)
                                  ? 0.45
                                  : 1,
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
                        value={activeItem.title}
                        onChangeText={(next) => {
                          const meta = metaMapRef.current.get(activeItem.id);
                          if (meta) meta.titleEdited = next.trim().length > 0;
                          updateItem(activeItem.id, (prev) => ({ ...prev, title: next }));
                        }}
                        editable={!isActiveDisabled}
                        placeholder={
                          activeItem.analyzingImage ? 'Analyzing photo...' : 'Enter a title'
                        }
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
                        Tags ({activeItem.tags.length}/{WALLPAPER_CONSTRAINTS.tagsMax})
                      </Text>

                      {activeItem.tags.length > 0 && (
                        <View style={styles.chipsWrap}>
                          {activeItem.tags.map((tag) => (
                            <Pressable
                              key={tag}
                              disabled={isActiveDisabled}
                              onPress={() => {
                                hapticSelection();
                                const meta = metaMapRef.current.get(activeItem.id);
                                if (meta) meta.tagsEdited = true;
                                updateItem(activeItem.id, (prev) => ({
                                  ...prev,
                                  tags: prev.tags.filter((t) => t !== tag),
                                }));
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
                          value={activeItem.tagDraft}
                          onChangeText={(next) =>
                            updateItem(activeItem.id, (prev) => ({ ...prev, tagDraft: next }))
                          }
                          onSubmitEditing={handleAddTagDraft}
                          editable={!isActiveDisabled}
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
                          disabled={isActiveDisabled}
                          style={[
                            styles.addTagBtn,
                            {
                              backgroundColor: theme.surfaceElevated,
                              borderColor: theme.border,
                            },
                          ]}
                        >
                          <Text style={[styles.addTagText, { color: theme.text }]}>Add</Text>
                        </Pressable>
                      </View>

                      <View style={styles.chipsWrap}>
                        {SUGGESTED_TAGS.filter((t) => !activeItem.tags.includes(t))
                          .slice(0, 6)
                          .map((tag) => (
                            <Pressable
                              key={tag}
                              disabled={isActiveDisabled}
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
                          <Text
                            numberOfLines={1}
                            style={[styles.cameraSummary, { color: theme.textMuted }]}
                          >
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
                          <View
                            style={[styles.segment, { backgroundColor: theme.surfaceElevated }]}
                          >
                            {(['camera', 'phone'] as const).map((kind) => {
                              const active = activeItem.deviceType === kind;
                              return (
                                <Pressable
                                  key={kind}
                                  disabled={isActiveDisabled}
                                  onPress={() => {
                                    hapticSelection();
                                    updateItem(activeItem.id, (prev) => ({
                                      ...prev,
                                      deviceType: kind,
                                    }));
                                  }}
                                  style={[
                                    styles.segmentBtn,
                                    active && { backgroundColor: theme.surface },
                                  ]}
                                >
                                  <Ionicons
                                    name={
                                      kind === 'phone' ? 'phone-portrait-outline' : 'camera-outline'
                                    }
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
                              {activeItem.deviceType === 'phone' ? 'Phone Model' : 'Camera Model'}
                            </Text>
                            <TextInput
                              value={activeItem.deviceModel}
                              onChangeText={(next) =>
                                updateItem(activeItem.id, (prev) => ({
                                  ...prev,
                                  deviceModel: next,
                                }))
                              }
                              editable={!isActiveDisabled}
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
                                value={activeItem.shutterSpeed}
                                onChangeText={(next) =>
                                  updateItem(activeItem.id, (prev) => ({
                                    ...prev,
                                    shutterSpeed: next,
                                  }))
                                }
                                editable={!isActiveDisabled}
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
                              <Text style={[styles.smallLabel, { color: theme.textMuted }]}>
                                ISO
                              </Text>
                              <TextInput
                                value={activeItem.iso}
                                onChangeText={(next) =>
                                  updateItem(activeItem.id, (prev) => ({ ...prev, iso: next }))
                                }
                                editable={!isActiveDisabled}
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
                                value={activeItem.aperture}
                                onChangeText={(next) =>
                                  updateItem(activeItem.id, (prev) => ({
                                    ...prev,
                                    aperture: next,
                                  }))
                                }
                                editable={!isActiveDisabled}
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
                                value={activeItem.focalLength}
                                onChangeText={(next) =>
                                  updateItem(activeItem.id, (prev) => ({
                                    ...prev,
                                    focalLength: next,
                                  }))
                                }
                                editable={!isActiveDisabled}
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
                  </>
                )}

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
                      {items.length > 1
                        ? 'Your selected photos and edits stay right here.'
                        : 'Your photo and edits stay right here.'}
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
                    {items.length > 1
                      ? 'By publishing, you confirm you took these photos and that anyone can download them for free.'
                      : 'By publishing, you confirm you took this photo and that anyone can download it for free.'}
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
                        {batchSummary.publishButtonLabel}
                      </Text>
                    </View>
                    <View style={[styles.progressTrack, { backgroundColor: theme.surfaceElevated }]}>
                      <View
                        style={[
                          styles.progressFill,
                          {
                            backgroundColor: theme.accentBg,
                            width: `${Math.max(5, batchSummary.overallProgress)}%`,
                          },
                        ]}
                      />
                    </View>
                  </View>
                )}

                {/* Active photo error + inline Retry */}
                {activeError && (
                  <View style={[styles.errorBox, { backgroundColor: theme.dangerBg }]}>
                    <Text style={[styles.errorText, { color: theme.danger }]}>{activeError}</Text>
                    {activeItem?.stage === 'failed' && (
                      <Pressable
                        onPress={() => void handlePublish()}
                        accessibilityRole="button"
                        accessibilityLabel="Retry upload"
                        style={[styles.retryInlineBtn, { backgroundColor: theme.danger }]}
                      >
                        <Ionicons name="refresh" size={14} color="#FFFFFF" />
                        <Text style={styles.retryInlineText}>
                          {batchSummary.failedCount > 1 || batchSummary.pendingCount > 0
                            ? batchSummary.publishButtonLabel
                            : 'Retry'}
                        </Text>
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
                  accessibilityLabel={batchSummary.publishButtonLabel}
                  style={[
                    styles.publishBtn,
                    { backgroundColor: theme.accentBg, opacity: isBusy ? 0.65 : 1 },
                  ]}
                >
                  {isBusy ? (
                    <ActivityIndicator size="small" color={theme.accentText} />
                  ) : (
                    <Ionicons
                      name={batchSummary.failedCount > 0 ? 'refresh-outline' : 'cloud-upload-outline'}
                      size={18}
                      color={theme.accentText}
                    />
                  )}
                  <Text style={[styles.publishBtnText, { color: theme.accentText }]}>
                    {batchSummary.publishButtonLabel}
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
  publishedNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
  },
  publishedNoticeText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    lineHeight: 17,
  },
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
