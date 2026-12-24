import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  LogIn,
  Plus,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type {
  DeviceType,
  ParsedExifMetadata,
  UploadValidationErrors,
  WallpaperItem,
} from '../types/wallpaper';
import { SUGGESTED_TAGS } from '../data/suggestions';
import { BatchUploadQueue } from './BatchUploadQueue';
import { CameraDetailsFields } from './CameraDetailsFields';
import {
  MAX_BATCH_UPLOADS,
  computeBatchSummary,
  formatDiscardPrompt,
  nextActiveIndexAfterRemove,
  planBatchAddition,
  shouldAutoCloseAfterBatch,
  validateBatchFile,
  type UploadItemStage,
} from '../utils/batchUpload';
import {
  buildCaptureSettingsSummary,
  parseExifFromFile,
  parseFocalLength35mmInt,
} from '../utils/exifParser';
import { hasPublicationMedia } from '../utils/publication';
import {
  extractPaletteFromImageUrl,
  type ExtractedPalette,
} from '../utils/paletteExtraction';
import {
  deriveOrientation,
  formatFileSize,
  normalizeTag,
  parseTagInput,
} from '../utils/wallpaperFilters';
import {
  WALLPAPER_CONSTRAINTS,
  hasValidationErrors,
  validateUploadForm,
} from '../utils/wallpaperValidation';
import {
  createProcessingWallpaperRecord,
  finalizePublishedWallpaperRecord,
  markWallpaperFailedRecord,
  markWallpaperProcessingRecord,
  newWallpaperPublicationId,
} from '../lib/firebase';
import { uploadWallpaperImage } from '../lib/blobUpload';
import {
  analyzeWebWallpaperImage,
  buildSmartWebFallback,
  isOpaqueHashOrTitle,
  type CanvasVisualStats,
  type WebImageAnalysisResult,
  type WebImageAnalysisSource,
} from '../lib/imageAnalysis';
import { useAccessibleDialog } from '../utils/modalFocus';
import { prepareUploadPreview } from '../utils/uploadPreview';

interface UploadDraftItem {
  id: string;
  file: File;
  previewUrl: string | null;
  dimensions: { width: number; height: number };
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
  analysisReady: boolean;
  analysisSource: WebImageAnalysisSource | null;
  titleEditedManually: boolean;
  errors: UploadValidationErrors;
  submitError: string | null;
  stage: UploadItemStage;
  progress: number;
  publishedWallpaper: WallpaperItem | null;
}

interface ItemMetaRefs {
  titleEdited: boolean;
  tagsEdited: boolean;
  jobId: number;
  abort: AbortController | null;
  analysisPromise: Promise<WebImageAnalysisResult> | null;
  publication: { id: string; uid: string; firstAttempt: string; created: boolean } | null;
  processedMedia: Awaited<ReturnType<typeof uploadWallpaperImage>> | null;
  parsedExif: ParsedExifMetadata | null;
  visualStats: CanvasVisualStats | null;
  lastAnalyzedUid: string | null;
  analysisSource: WebImageAnalysisSource | null;
  objectUrl: string | null;
}

function createEmptyExif(): ParsedExifMetadata {
  return {
    make: null,
    model: null,
    deviceModel: null,
    deviceType: null,
    shutterSpeed: null,
    iso: null,
    aperture: null,
    focalLength: null,
    lensModel: null,
    foundAny: false,
  };
}

function createDraftId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `draft-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function createItemMeta(): ItemMetaRefs {
  return {
    titleEdited: false,
    tagsEdited: false,
    jobId: 0,
    abort: null,
    analysisPromise: null,
    publication: null,
    processedMedia: null,
    parsedExif: null,
    visualStats: null,
    lastAnalyzedUid: null,
    analysisSource: null,
    objectUrl: null,
  };
}

interface UploadModalProps {
  open: boolean;
  restoreFocusRef?: React.RefObject<HTMLElement | null>;
  user: User | null;
  authLoading: boolean;
  authError?: string | null;
  authOfferNewTab?: boolean;
  onClose: () => void;
  onSignIn: () => Promise<void>;
  retryWallpaper?: WallpaperItem | null;
  onUploadSuccess: (wallpaper: WallpaperItem) => void;
  onBatchUploadComplete?: (wallpapers: WallpaperItem[]) => void;
  onOwnUploadsChanged?: () => void;
}

export function UploadModal({
  open,
  restoreFocusRef,
  user,
  authLoading,
  authError = null,
  authOfferNewTab = false,
  onClose,
  onSignIn,
  retryWallpaper,
  onUploadSuccess,
  onBatchUploadComplete,
  onOwnUploadsChanged,
}: UploadModalProps) {
  const maxUploads = retryWallpaper ? 1 : MAX_BATCH_UPLOADS;

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const keepEditingBtnRef = useRef<HTMLButtonElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const addFileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceFileInputRef = useRef<HTMLInputElement | null>(null);

  const [items, setItems] = useState<UploadDraftItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const [batchSubmitError, setBatchSubmitError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const [cameraExpanded, setCameraExpanded] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);

  const itemsRef = useRef<UploadDraftItem[]>([]);
  itemsRef.current = items;
  const metaMapRef = useRef<Map<string, ItemMetaRefs>>(new Map());
  const submittingRef = useRef(false);
  const userRef = useRef<User | null>(user);
  const mountedRef = useRef(true);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    mountedRef.current = true;
    const metaMap = metaMapRef.current;
    return () => {
      mountedRef.current = false;
      for (const meta of metaMap.values()) {
        meta.abort?.abort();
        meta.jobId += 1;
        if (meta.objectUrl) {
          URL.revokeObjectURL(meta.objectUrl);
          meta.objectUrl = null;
        }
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
    (id: string, updater: (prev: UploadDraftItem) => UploadDraftItem) => {
      setItems((prev) => prev.map((item) => (item.id === id ? updater(item) : item)));
    },
    [],
  );

  const disposeItemMeta = useCallback((id: string) => {
    const meta = metaMapRef.current.get(id);
    if (!meta) return;
    meta.abort?.abort();
    meta.jobId += 1;
    if (meta.objectUrl) {
      URL.revokeObjectURL(meta.objectUrl);
      meta.objectUrl = null;
    }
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
    setBatchSubmitError(null);
    setCameraExpanded(false);
    setDiscardConfirmOpen(false);
    setIsDragOver(false);
    if (addFileInputRef.current) addFileInputRef.current.value = '';
    if (replaceFileInputRef.current) replaceFileInputRef.current.value = '';
  }, [disposeItemMeta]);

  const handleAttemptClose = () => {
    if (isBusy || submittingRef.current) return;
    if (items.length === 0 || batchSummary.allPublished) {
      resetForm();
      onClose();
      return;
    }
    setDiscardConfirmOpen(true);
  };

  useAccessibleDialog({
    open,
    onClose: handleAttemptClose,
    containerRef: dialogRef,
    initialFocusRef: closeBtnRef,
    restoreFocusRef,
  });

  useLayoutEffect(() => {
    if (!open || items.length === 0) return;
    if (discardConfirmOpen) {
      keepEditingBtnRef.current?.focus({ preventScroll: true });
    } else if (!dialogRef.current?.contains(document.activeElement)) {
      titleInputRef.current?.focus();
    }
  }, [open, discardConfirmOpen, items.length]);

  const startItemAnalysis = useCallback(
    ({
      id,
      file,
      objectUrl,
      width,
      height,
      parsedExif,
      currentUser,
      forceOverwrite,
    }: {
      id: string;
      file: File;
      objectUrl: string;
      width: number;
      height: number;
      parsedExif: ParsedExifMetadata;
      currentUser: User | null;
      forceOverwrite: boolean;
    }) => {
      const meta = metaMapRef.current.get(id);
      if (!meta) return;

      meta.abort?.abort();
      const controller = new AbortController();
      meta.abort = controller;
      meta.jobId += 1;
      const jobId = meta.jobId;
      meta.lastAnalyzedUid = currentUser?.uid ?? null;

      if (forceOverwrite) {
        meta.titleEdited = false;
        meta.tagsEdited = false;
      }

      updateItem(id, (prev) => ({
        ...prev,
        analyzingImage: true,
        ...(forceOverwrite ? { titleEditedManually: false } : {}),
      }));

      const task = analyzeWebWallpaperImage({
        file,
        previewUrl: objectUrl,
        width: width || 1920,
        height: height || 1080,
        parsedExif,
        user: currentUser,
        signal: controller.signal,
      });
      meta.analysisPromise = task;

      task
        .then((analysis) => {
          const currentMeta = metaMapRef.current.get(id);
          if (!mountedRef.current || !currentMeta || currentMeta.jobId !== jobId || controller.signal.aborted) {
            return;
          }
          currentMeta.visualStats = analysis.visualStats ?? currentMeta.visualStats;
          currentMeta.analysisSource = analysis.source;
          updateItem(id, (prev) => ({
            ...prev,
            analysisSource: analysis.source,
            ...((forceOverwrite || !currentMeta.titleEdited)
              ? { title: analysis.title, errors: { ...prev.errors, title: undefined } }
              : {}),
            ...((forceOverwrite || !currentMeta.tagsEdited)
              ? { tags: analysis.tags, errors: { ...prev.errors, tags: undefined } }
              : {}),
          }));
        })
        .catch(() => {
          // analyzeWebWallpaperImage falls back internally; ignore aborted runs.
        })
        .finally(() => {
          const currentMeta = metaMapRef.current.get(id);
          if (mountedRef.current && currentMeta && currentMeta.jobId === jobId) {
            currentMeta.analysisPromise = null;
            updateItem(id, (prev) => ({ ...prev, analyzingImage: false }));
          }
        });
    },
    [updateItem],
  );

  // When a user signs in after selecting photos, re-run analysis for photos not yet analyzed under that account.
  useEffect(() => {
    if (!open || isBusy) return;
    if (!user) {
      for (const meta of metaMapRef.current.values()) {
        meta.lastAnalyzedUid = null;
      }
      return;
    }

    for (const item of items) {
      if (!item.previewUrl || !item.analysisReady || item.stage === 'published') continue;
      const meta = metaMapRef.current.get(item.id);
      if (!meta || meta.lastAnalyzedUid === user.uid || meta.analysisSource === 'ai-vision') continue;
      startItemAnalysis({
        id: item.id,
        file: item.file,
        objectUrl: item.previewUrl,
        width: item.dimensions.width,
        height: item.dimensions.height,
        parsedExif: meta.parsedExif ?? createEmptyExif(),
        currentUser: user,
        forceOverwrite: false,
      });
    }
  }, [open, user, items, isBusy, startItemAnalysis]);

  const hydrateItemFile = useCallback(
    async (id: string, file: File, keepRetryMetadata: boolean) => {
      const meta = metaMapRef.current.get(id);
      if (!meta) return;

      meta.abort?.abort();
      meta.abort = null;
      meta.jobId += 1;
      const jobId = meta.jobId;
      meta.analysisPromise = null;
      meta.titleEdited = keepRetryMetadata;
      meta.tagsEdited = keepRetryMetadata;
      meta.publication = null;
      meta.processedMedia = null;
      meta.parsedExif = null;
      meta.visualStats = null;
      meta.lastAnalyzedUid = null;
      meta.analysisSource = null;

      if (meta.objectUrl) {
        URL.revokeObjectURL(meta.objectUrl);
        meta.objectUrl = null;
      }

      const fileError = validateBatchFile(file);
      if (fileError) {
        updateItem(id, (prev) => ({
          ...prev,
          file,
          previewUrl: null,
          dimensions: { width: 0, height: 0 },
          analyzingImage: false,
          analysisReady: false,
          analysisSource: null,
          errors: { ...prev.errors, file: fileError },
          stage: 'idle',
          progress: 0,
          submitError: null,
        }));
        return;
      }

      let dims: Awaited<ReturnType<typeof prepareUploadPreview>>;
      try {
        dims = await prepareUploadPreview(file);
      } catch {
        const currentMeta = metaMapRef.current.get(id);
        if (!mountedRef.current || !currentMeta || currentMeta.jobId !== jobId) return;
        updateItem(id, (prev) => ({
          ...prev,
          analyzingImage: false,
          analysisReady: false,
          errors: {
            ...prev.errors,
            file:
              !file.size || file.size > WALLPAPER_CONSTRAINTS.maxFileSizeBytes
                ? 'Choose a non-empty photo up to 25 MB.'
                : 'Could not preview this photo. Try again or choose a valid JPEG, HEIC, PNG, or WebP photo.',
          },
        }));
        return;
      }

      const currentMeta = metaMapRef.current.get(id);
      if (!mountedRef.current || !currentMeta || currentMeta.jobId !== jobId) {
        URL.revokeObjectURL(dims.url);
        return;
      }
      currentMeta.objectUrl = dims.url;
      updateItem(id, (prev) => ({
        ...prev,
        previewUrl: dims.url,
        dimensions: { width: dims.width, height: dims.height },
      }));

      let parsedExif = createEmptyExif();
      try {
        parsedExif = await parseExifFromFile(file);
      } catch {
        // Proceed with empty EXIF metadata if file has unreadable EXIF headers.
      }
      const afterExifMeta = metaMapRef.current.get(id);
      if (!mountedRef.current || !afterExifMeta || afterExifMeta.jobId !== jobId) return;
      afterExifMeta.parsedExif = parsedExif;

      updateItem(id, (prev) => ({
        ...prev,
        analysisReady: true,
        ...(parsedExif.foundAny
          ? {
              deviceType: parsedExif.deviceType ?? prev.deviceType,
              deviceModel: parsedExif.deviceModel ?? prev.deviceModel,
              shutterSpeed: parsedExif.shutterSpeed ?? prev.shutterSpeed,
              iso: parsedExif.iso ?? prev.iso,
              aperture: parsedExif.aperture ?? prev.aperture,
              focalLength: parsedExif.focalLength ?? prev.focalLength,
            }
          : {}),
      }));

      startItemAnalysis({
        id,
        file,
        objectUrl: dims.url,
        width: dims.width,
        height: dims.height,
        parsedExif,
        currentUser: userRef.current,
        forceOverwrite: false,
      });
    },
    [startItemAnalysis, updateItem],
  );

  const handleAddFiles = useCallback(
    (incomingList: FileList | File[] | null) => {
      if (!incomingList || isBusy) return;
      const incoming = Array.from(incomingList);
      if (incoming.length === 0) return;

      const currentItems = itemsRef.current;
      const plan = planBatchAddition({
        currentCount: currentItems.length,
        incomingCount: incoming.length,
        max: maxUploads,
      });
      setBatchNotice(plan.notice);
      setBatchSubmitError(null);
      setDiscardConfirmOpen(false);

      if (plan.acceptedCount === 0) return;

      const toAdd = incoming.slice(0, plan.acceptedCount);
      const newDrafts: UploadDraftItem[] = toAdd.map((file) => {
        const id = createDraftId();
        metaMapRef.current.set(id, createItemMeta());
        return {
          id,
          file,
          previewUrl: null,
          dimensions: { width: 0, height: 0 },
          title: retryWallpaper?.title ?? '',
          deviceType: 'camera',
          deviceModel: '',
          shutterSpeed: '',
          iso: '',
          aperture: '',
          focalLength: '',
          tags: retryWallpaper?.tags ?? [],
          tagDraft: '',
          analyzingImage: false,
          analysisReady: false,
          analysisSource: null,
          titleEditedManually: false,
          errors: {},
          submitError: null,
          stage: 'idle',
          progress: 0,
          publishedWallpaper: null,
        };
      });

      setItems((prev) => [...prev, ...newDrafts]);
      if (currentItems.length === 0 && newDrafts.length > 0) {
        setActiveId(newDrafts[0].id);
      } else if (newDrafts.length > 0) {
        setActiveId(newDrafts[newDrafts.length - 1].id);
      }

      for (const draft of newDrafts) {
        void hydrateItemFile(draft.id, draft.file, Boolean(retryWallpaper));
      }
    },
    [hydrateItemFile, isBusy, maxUploads, retryWallpaper],
  );

  const handleReplaceActiveFile = useCallback(
    (file: File | null) => {
      if (!file || !activeItem || isBusy || activeItem.stage === 'published') return;
      const id = activeItem.id;
      setBatchSubmitError(null);
      updateItem(id, (prev) => ({
        ...prev,
        file,
        previewUrl: null,
        dimensions: { width: 0, height: 0 },
        title: retryWallpaper?.title ?? '',
        tags: retryWallpaper?.tags ?? [],
        tagDraft: '',
        deviceType: 'camera',
        deviceModel: '',
        shutterSpeed: '',
        iso: '',
        aperture: '',
        focalLength: '',
        analyzingImage: false,
        analysisReady: false,
        analysisSource: null,
        titleEditedManually: false,
        errors: {},
        submitError: null,
        stage: 'idle',
        progress: 0,
      }));
      void hydrateItemFile(id, file, Boolean(retryWallpaper));
    },
    [activeItem, hydrateItemFile, isBusy, retryWallpaper, updateItem],
  );

  const handleRemoveItem = useCallback(
    (id: string) => {
      if (isBusy) return;
      const current = itemsRef.current;
      const removedIndex = current.findIndex((item) => item.id === id);
      if (removedIndex < 0 || current[removedIndex].stage === 'published') return;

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
      setBatchSubmitError(null);
      if (nextItems.length === 0) {
        setDiscardConfirmOpen(false);
      }
    },
    [activeId, disposeItemMeta, isBusy],
  );

  const dimensionWarnings = useMemo(() => {
    if (!activeItem || activeItem.dimensions.width <= 0 || activeItem.dimensions.height <= 0) {
      return [];
    }
    const warnings: string[] = [];
    if (activeItem.dimensions.width > activeItem.dimensions.height) {
      warnings.push('Landscape photo — suited for Desktop screens rather than portrait phones.');
    }
    if (
      Math.min(activeItem.dimensions.width, activeItem.dimensions.height) < 1080 ||
      Math.max(activeItem.dimensions.width, activeItem.dimensions.height) < 1440
    ) {
      warnings.push(
        `Low resolution (${activeItem.dimensions.width} × ${activeItem.dimensions.height}) — may look soft on high-DPI displays.`,
      );
    }
    return warnings;
  }, [activeItem]);

  if (!open) return null;

  const handleRedetect = () => {
    if (!activeItem || !activeItem.previewUrl || isBusy || activeItem.analyzingImage || activeItem.stage === 'published') {
      return;
    }
    const meta = metaMapRef.current.get(activeItem.id);
    const mergedExif: ParsedExifMetadata = {
      make: meta?.parsedExif?.make ?? null,
      model: meta?.parsedExif?.model ?? null,
      deviceModel: activeItem.deviceModel.trim() || meta?.parsedExif?.deviceModel || null,
      deviceType: activeItem.deviceType,
      shutterSpeed: activeItem.shutterSpeed.trim() || meta?.parsedExif?.shutterSpeed || null,
      iso: activeItem.iso.trim() || meta?.parsedExif?.iso || null,
      aperture: activeItem.aperture.trim() || meta?.parsedExif?.aperture || null,
      focalLength: activeItem.focalLength.trim() || meta?.parsedExif?.focalLength || null,
      lensModel: meta?.parsedExif?.lensModel ?? null,
      foundAny: Boolean(
        meta?.parsedExif?.foundAny ||
          activeItem.deviceModel.trim() ||
          activeItem.shutterSpeed.trim() ||
          activeItem.iso.trim() ||
          activeItem.aperture.trim() ||
          activeItem.focalLength.trim(),
      ),
    };
    startItemAnalysis({
      id: activeItem.id,
      file: activeItem.file,
      objectUrl: activeItem.previewUrl,
      width: activeItem.dimensions.width,
      height: activeItem.dimensions.height,
      parsedExif: mergedExif,
      currentUser: userRef.current,
      forceOverwrite: true,
    });
  };

  const commitTagDraft = (item: UploadDraftItem) => {
    if (!item.tagDraft.trim()) return;
    const meta = metaMapRef.current.get(item.id);
    if (meta) meta.tagsEdited = true;
    const merged = parseTagInput(item.tagDraft, item.tags, WALLPAPER_CONSTRAINTS.tagsMax);
    updateItem(item.id, (prev) => ({
      ...prev,
      tags: merged,
      tagDraft: '',
      errors: merged.length > 0 ? { ...prev.errors, tags: undefined } : prev.errors,
    }));
  };

  const handleToggleSuggestedTag = (item: UploadDraftItem, tag: string) => {
    const meta = metaMapRef.current.get(item.id);
    if (meta) meta.tagsEdited = true;
    const clean = normalizeTag(tag);
    updateItem(item.id, (prev) => {
      if (prev.tags.includes(clean)) {
        return { ...prev, tags: prev.tags.filter((t) => t !== clean) };
      }
      if (prev.tags.length < WALLPAPER_CONSTRAINTS.tagsMax) {
        return {
          ...prev,
          tags: [...prev.tags, clean],
          errors: { ...prev.errors, tags: undefined },
        };
      }
      return prev;
    });
  };

  const publishSingleItem = async (
    item: UploadDraftItem,
    currentUser: User,
  ): Promise<{ ok: boolean; wallpaper?: WallpaperItem; error?: string }> => {
    const meta = metaMapRef.current.get(item.id);
    if (!meta) return { ok: false, error: 'Selected photo is no longer available.' };

    if (!item.previewUrl || !item.analysisReady) {
      const msg = item.errors.file || 'Photo is still loading or unreadable. Replace or remove it.';
      updateItem(item.id, (prev) => ({ ...prev, stage: 'failed', submitError: msg }));
      return { ok: false, error: msg };
    }

    updateItem(item.id, (prev) => ({
      ...prev,
      stage: 'uploading',
      progress: 5,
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
            title: resolvedTitle,
            tags: finalTags,
          }));
        }
      }

      if (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin || finalTags.length < 1) {
        const fallback = buildSmartWebFallback({
          fileName: item.file.name,
          width: item.dimensions.width || 1920,
          height: item.dimensions.height || 1080,
          parsedExif: meta.parsedExif ?? {
            make: null,
            model: null,
            deviceModel: item.deviceModel || null,
            deviceType: item.deviceType,
            shutterSpeed: item.shutterSpeed || null,
            iso: item.iso || null,
            aperture: item.aperture || null,
            focalLength: item.focalLength || null,
            lensModel: null,
            foundAny: false,
          },
          visualStats: meta.visualStats,
        });
        if (resolvedTitle.length < WALLPAPER_CONSTRAINTS.titleMin) {
          resolvedTitle = fallback.title;
        }
        if (finalTags.length < 1) {
          finalTags = fallback.tags;
        }
        updateItem(item.id, (prev) => ({
          ...prev,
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

      const captureSettings = buildCaptureSettingsSummary({
        focalLength: item.focalLength,
        aperture: item.aperture,
        shutterSpeed: item.shutterSpeed,
        iso: item.iso,
      });

      const validation = validateUploadForm({
        title: resolvedTitle,
        description: '',
        deviceType: item.deviceType,
        deviceModel: resolvedDeviceModel,
        shutterSpeed: item.shutterSpeed,
        iso: item.iso,
        aperture: item.aperture,
        focalLength: item.focalLength,
        captureSettings,
        tags: finalTags,
        hasFile: Boolean(item.file),
        fileSizeBytes: item.file.size,
        width: item.dimensions.width,
        height: item.dimensions.height,
      });

      if (hasValidationErrors(validation)) {
        const firstError =
          validation.file ||
          validation.title ||
          validation.tags ||
          validation.deviceModel ||
          'Review highlighted fields before publishing.';
        updateItem(item.id, (prev) => ({
          ...prev,
          errors: validation,
          stage: 'failed',
          progress: 0,
          submitError: firstError,
        }));
        return { ok: false, error: firstError };
      }

      const orientation = deriveOrientation(item.dimensions.width, item.dimensions.height);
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
          item.focalLength.trim() === (meta.parsedExif?.focalLength ?? '')
            ? (parseFocalLength35mmInt(meta.parsedExif?.focalLength35mm) ?? undefined)
            : undefined,
        captureSettings,
        tags: finalTags,
        width: item.dimensions.width || 1920,
        height: item.dimensions.height || 1080,
        fileSizeBytes: item.file.size,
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
        (await uploadWallpaperImage(
          currentUser,
          item.file,
          (percent) => {
            updateItem(item.id, (prev) => ({
              ...prev,
              progress: percent,
              stage: percent >= 85 ? 'processing' : 'uploading',
            }));
          },
          { wallpaperId: processingId },
        ));

      if (hasPublicationMedia(uploaded)) meta.processedMedia = uploaded;
      updateItem(item.id, (prev) => ({ ...prev, stage: 'processing', progress: Math.max(prev.progress, 85) }));

      let paletteFields: Partial<ExtractedPalette> = {};
      try {
        const paletteSourceUrl =
          uploaded.thumbnailUrl || uploaded.previewUrl || uploaded.imageUrl;
        const extractedPalette = paletteSourceUrl
          ? await extractPaletteFromImageUrl(paletteSourceUrl)
          : null;
        if (extractedPalette) {
          paletteFields = {
            dominantColors: extractedPalette.dominantColors,
            tones: extractedPalette.tones,
            primaryColor: extractedPalette.primaryColor,
          };
        }
      } catch {
        // Palette extraction is non-blocking; continue publishing without palette metadata
      }

      const created = await finalizePublishedWallpaperRecord(
        processingId,
        currentUser,
        {
          ...basePayload,
          ...paletteFields,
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

  const runPublish = async () => {
    if (submittingRef.current || isBusy) return;
    setBatchSubmitError(null);

    if (!user) {
      await onSignIn();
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
        // Re-read the latest item snapshot in case an analysis result resolved during earlier uploads.
        const latest = itemsRef.current.find((i) => i.id === candidate.id) ?? candidate;
        setActiveId(latest.id);
        const result = await publishSingleItem(latest, user);
        if (result.ok && result.wallpaper) {
          publishedInRun.push(result.wallpaper);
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

      setActiveId(failedIds[0]);
      if (snapshot.length > 1) {
        const publishedTotal = finalSnapshot.filter((i) => i.stage === 'published').length;
        setBatchSubmitError(
          publishedTotal > 0
            ? `${publishedTotal} of ${snapshot.length} published. Review the highlighted photo${failedIds.length === 1 ? '' : 's'} and retry.`
            : `${failedIds.length} photo${failedIds.length === 1 ? '' : 's'} could not be published. Review and retry.`,
        );
      }
    } finally {
      submittingRef.current = false;
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runPublish();
  };

  const creditedName = user?.displayName?.trim() || 'Photographer';
  const activeTitleNeedsReview =
    Boolean(activeItem && activeItem.title.trim().length > 0 && isOpaqueHashOrTitle(activeItem.title));

  const analysisStatusText = !activeItem
    ? null
    : activeItem.analyzingImage
      ? 'Analyzing photo...'
      : activeTitleNeedsReview
        ? 'Filename-like title · Review or replace'
        : activeItem.titleEditedManually
          ? 'Custom title · Click Re-detect to regenerate'
          : activeItem.analysisSource === 'ai-vision'
            ? 'Suggested from photo'
            : activeItem.analysisSource
              ? 'Suggested from camera info'
              : null;

  const isActivePublished = activeItem?.stage === 'published';
  const isActiveDisabled = isBusy || Boolean(isActivePublished);
  const canAddMore = items.length < maxUploads && !isBusy;
  const anyStillReading = items.some(
    (item) => item.stage !== 'published' && !item.analysisReady && !item.errors.file,
  );
  const activeError = activeItem?.submitError ?? null;

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/70 backdrop-blur-sm focus:outline-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleAttemptClose();
      }}
    >
      <div className="relative w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden rounded-2xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 bg-white dark:bg-[#111114] border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <h2
            id="upload-modal-title"
            className="font-display text-lg font-semibold text-zinc-950 dark:text-zinc-50"
          >
            {retryWallpaper ? 'Retry Upload' : 'Upload Wallpaper'}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            disabled={isBusy}
            onClick={handleAttemptClose}
            aria-label="Close upload dialog"
            className="w-11 h-11 rounded-xl flex items-center justify-center text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-45 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Hidden input for adding one or multiple photos (capped at 5) */}
        <input
          ref={addFileInputRef}
          id="wallpaper-file-input"
          type="file"
          multiple={!retryWallpaper}
          accept="image/jpeg,image/heic,image/heif,image/png,image/webp,.heic,.heif"
          onChange={(e) => {
            const files = e.target.files;
            handleAddFiles(files);
            e.target.value = ''; // Allow re-selecting the same file after removing or failing.
          }}
          hidden
        />

        {/* Hidden input for replacing only the currently active photo */}
        <input
          ref={replaceFileInputRef}
          type="file"
          accept="image/jpeg,image/heic,image/heif,image/png,image/webp,.heic,.heif"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            e.target.value = '';
            handleReplaceActiveFile(file);
          }}
          hidden
        />

        {discardConfirmOpen && (
          <div
            role="region"
            aria-label="Discard confirmation"
            className="px-6 py-3.5 bg-zinc-100 dark:bg-zinc-900 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 shrink-0"
          >
            <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
              {formatDiscardPrompt(items.filter((i) => i.stage !== 'published').length)}
            </p>
            <div className="flex items-center gap-2">
              <button
                ref={keepEditingBtnRef}
                type="button"
                onClick={() => {
                  setDiscardConfirmOpen(false);
                  closeBtnRef.current?.focus({ preventScroll: true });
                }}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200 dark:hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  onClose();
                }}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-red-500 dark:focus-visible:ring-offset-zinc-900"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {items.length === 0 || !activeItem ? (
          /* Step 1: Choose photo(s) */
          <div className="p-6 sm:p-10 flex-1 flex flex-col items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => addFileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                handleAddFiles(e.dataTransfer.files);
              }}
              className={`w-full py-14 px-6 rounded-2xl border border-dashed transition-colors flex flex-col items-center justify-center gap-3 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 ${
                isDragOver
                  ? 'border-blue-600 bg-blue-50/70 dark:border-blue-400 dark:bg-blue-950/30'
                  : 'border-zinc-300 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-900/40 hover:bg-zinc-100/80 dark:hover:bg-zinc-900'
              }`}
            >
              <span className="w-14 h-14 rounded-2xl bg-zinc-200/70 dark:bg-zinc-800 flex items-center justify-center text-zinc-800 dark:text-zinc-100">
                <Upload className="w-6 h-6" aria-hidden="true" />
              </span>
              <span className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
                {retryWallpaper ? 'Choose the photo again' : 'Choose photos'}
              </span>
              <span className="text-sm text-zinc-500 dark:text-zinc-400 max-w-xs">
                {retryWallpaper
                  ? 'Pick the photo you took. We will fill in the details.'
                  : `Select or drop up to ${MAX_BATCH_UPLOADS} wallpapers at once. We'll fill in the details.`}
              </span>
            </button>
          </div>
        ) : (
          /* Step 2: Review queue and publish */
          <form onSubmit={handleSubmit} noValidate className="flex-1 flex flex-col overflow-hidden">
            <div
              className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4"
              onDragOver={(e) => {
                if (canAddMore) {
                  e.preventDefault();
                  setIsDragOver(true);
                }
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                if (!canAddMore) return;
                e.preventDefault();
                setIsDragOver(false);
                handleAddFiles(e.dataTransfer.files);
              }}
            >
              {batchNotice && (
                <div
                  role="status"
                  data-testid="upload-limit-notice"
                  className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-xs text-amber-900 dark:text-amber-200"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="flex-1">{batchNotice}</p>
                  <button
                    type="button"
                    onClick={() => setBatchNotice(null)}
                    aria-label="Dismiss upload limit notice"
                    className="p-0.5 rounded hover:bg-amber-200/50 dark:hover:bg-amber-900/50"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}

              {maxUploads > 1 && items.length > 1 && (
                <BatchUploadQueue
                  items={items.map((item) => ({
                    id: item.id,
                    previewUrl: item.previewUrl,
                    label: item.title.trim() || item.file.name,
                    stage: item.stage,
                    hasError: Boolean(item.errors.file || item.submitError),
                  }))}
                  activeId={activeItem.id}
                  maxItems={maxUploads}
                  disabled={isBusy}
                  publishedCount={batchSummary.publishedCount}
                  onSelect={(id) => {
                    setActiveId(id);
                    setBatchSubmitError(null);
                  }}
                  onRemove={handleRemoveItem}
                  onAddMore={() => addFileInputRef.current?.click()}
                />
              )}

              {/* 1. Large photo preview + Change / Add more */}
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden bg-zinc-50 dark:bg-zinc-950">
                {activeItem.previewUrl && (
                  <div className="relative bg-[#0B0B0D] flex items-center justify-center max-h-64 p-3">
                    <img
                      src={activeItem.previewUrl}
                      alt={`Preview of ${activeItem.title.trim() || activeItem.file.name}`}
                      className="max-h-56 w-auto object-contain rounded"
                    />
                    {isActivePublished && (
                      <span className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 text-white text-[11px] font-semibold">
                        <Check className="w-3 h-3" aria-hidden="true" />
                        Published
                      </span>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-400 border-t border-zinc-200 dark:border-zinc-800">
                  <span className="font-mono tabular-nums truncate min-w-0">
                    {activeItem.dimensions.width > 0
                      ? `${activeItem.dimensions.width} × ${activeItem.dimensions.height}`
                      : activeItem.errors.file
                        ? 'Unavailable'
                        : 'Reading...'}{' '}
                    · {formatFileSize(activeItem.file.size)}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    {maxUploads > 1 && items.length === 1 && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => addFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add more ({items.length}/{maxUploads})</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isActiveDisabled}
                      onClick={() => replaceFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-200/70 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 font-medium hover:bg-zinc-300/70 dark:hover:bg-zinc-700 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Change photo</span>
                    </button>
                  </div>
                </div>
              </div>

              {activeItem.errors.file && (
                <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                  {activeItem.errors.file}
                </p>
              )}

              {/* Non-blocking warnings */}
              {dimensionWarnings.length > 0 && (
                <div className="flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-300">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    {dimensionWarnings.map((w) => (
                      <p key={w}>{w}</p>
                    ))}
                  </div>
                </div>
              )}

              {/* 2. Title */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="upload-title"
                    className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                  >
                    Title
                  </label>
                  <button
                    type="button"
                    disabled={isActiveDisabled || activeItem.analyzingImage || !activeItem.analysisReady}
                    onClick={handleRedetect}
                    title="Re-detect title and tags from image"
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 hover:text-zinc-950 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:text-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                  >
                    {activeItem.analyzingImage ? (
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    )}
                    <span>{activeItem.analyzingImage ? 'Detecting...' : 'Re-detect'}</span>
                  </button>
                </div>
                <input
                  ref={titleInputRef}
                  id="upload-title"
                  type="text"
                  disabled={isActiveDisabled}
                  value={activeItem.title}
                  onChange={(e) => {
                    const value = e.target.value;
                    const hasValue = value.trim().length > 0;
                    const meta = metaMapRef.current.get(activeItem.id);
                    if (meta) meta.titleEdited = hasValue;
                    updateItem(activeItem.id, (prev) => ({
                      ...prev,
                      title: value,
                      titleEditedManually: hasValue,
                      errors: prev.errors.title ? { ...prev.errors, title: undefined } : prev.errors,
                    }));
                  }}
                  maxLength={WALLPAPER_CONSTRAINTS.titleMax}
                  placeholder={activeItem.analyzingImage ? 'Analyzing photo...' : 'Enter a title'}
                  className="w-full h-10 px-3.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 disabled:opacity-60"
                />
                {analysisStatusText && (
                  <p
                    aria-live="polite"
                    className="text-[11px] text-zinc-500 dark:text-zinc-400"
                  >
                    {analysisStatusText}
                  </p>
                )}
                {activeItem.errors.title && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                    {activeItem.errors.title}
                  </p>
                )}
              </div>

              {/* 3. Tags */}
              <div className="space-y-2">
                <label
                  htmlFor="upload-tags-input"
                  className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200"
                >
                  Tags ({activeItem.tags.length}/{WALLPAPER_CONSTRAINTS.tagsMax})
                </label>

                {activeItem.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeItem.tags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        disabled={isActiveDisabled}
                        onClick={() => {
                          const meta = metaMapRef.current.get(activeItem.id);
                          if (meta) meta.tagsEdited = true;
                          updateItem(activeItem.id, (prev) => ({
                            ...prev,
                            tags: prev.tags.filter((t) => t !== tag),
                          }));
                        }}
                        aria-label={`Remove tag ${tag}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                      >
                        <span>{tag}</span>
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <input
                    id="upload-tags-input"
                    type="text"
                    disabled={isActiveDisabled}
                    value={activeItem.tagDraft}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateItem(activeItem.id, (prev) => ({ ...prev, tagDraft: val }));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        commitTagDraft(activeItem);
                      }
                    }}
                    placeholder="Add tag (e.g. minimal, night)"
                    className="flex-1 h-10 px-3.5 text-sm rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090B] text-zinc-950 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600 disabled:opacity-60"
                  />
                  <button
                    type="button"
                    disabled={isActiveDisabled}
                    onClick={() => commitTagDraft(activeItem)}
                    className="inline-flex items-center gap-1 h-10 px-3.5 text-xs font-medium rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {SUGGESTED_TAGS.filter((t) => !activeItem.tags.includes(t))
                    .slice(0, 6)
                    .map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        disabled={isActiveDisabled}
                        onClick={() => handleToggleSuggestedTag(activeItem, tag)}
                        className="px-2.5 py-1 text-xs rounded-md bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400"
                      >
                        + {tag}
                      </button>
                    ))}
                </div>

                {activeItem.errors.tags && (
                  <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                    {activeItem.errors.tags}
                  </p>
                )}
              </div>

              {/* 4. Collapsed Camera details row */}
              <CameraDetailsFields
                expanded={cameraExpanded}
                onToggleExpanded={() => setCameraExpanded((prev) => !prev)}
                disabled={isActiveDisabled}
                deviceType={activeItem.deviceType}
                onChangeDeviceType={(deviceType) =>
                  updateItem(activeItem.id, (prev) => ({ ...prev, deviceType }))
                }
                deviceModel={activeItem.deviceModel}
                onChangeDeviceModel={(deviceModel) =>
                  updateItem(activeItem.id, (prev) => ({ ...prev, deviceModel }))
                }
                shutterSpeed={activeItem.shutterSpeed}
                onChangeShutterSpeed={(shutterSpeed) =>
                  updateItem(activeItem.id, (prev) => ({ ...prev, shutterSpeed }))
                }
                iso={activeItem.iso}
                onChangeIso={(iso) =>
                  updateItem(activeItem.id, (prev) => ({ ...prev, iso }))
                }
                aperture={activeItem.aperture}
                onChangeAperture={(aperture) =>
                  updateItem(activeItem.id, (prev) => ({ ...prev, aperture }))
                }
                focalLength={activeItem.focalLength}
                onChangeFocalLength={(focalLength) =>
                  updateItem(activeItem.id, (prev) => ({ ...prev, focalLength }))
                }
              />

              {/* 5. Attribution & rights confirmation */}
              <div className="pt-1 space-y-1 text-center px-2">
                {user && (
                  <p className="text-xs text-zinc-600 dark:text-zinc-400">
                    Credited as{' '}
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">
                      {creditedName}
                    </span>
                  </p>
                )}
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {items.length > 1
                    ? 'By publishing, you confirm you took these photos and that anyone can download them for free.'
                    : 'By publishing, you confirm you took this photo and that anyone can download it for free.'}
                </p>
              </div>

              {/* Progress / processing indicator */}
              {isBusy && (
                <div className="p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between gap-2.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    <span className="inline-flex items-center gap-2.5">
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>{batchSummary.publishButtonLabel}</span>
                    </span>
                    <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                      {batchSummary.overallProgress}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-zinc-950 dark:bg-zinc-100 transition-all duration-150"
                      style={{ width: `${Math.max(5, batchSummary.overallProgress)}%` }}
                    />
                  </div>
                </div>
              )}

              {(batchSubmitError || activeError) && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 space-y-2.5"
                >
                  <p className="text-xs text-red-600 dark:text-red-400">
                    {batchSubmitError || activeError}
                  </p>
                  {activeError && batchSubmitError && (
                    <p className="text-[11px] text-red-600/90 dark:text-red-300/90">
                      {activeItem.title.trim() || activeItem.file.name}: {activeError}
                    </p>
                  )}
                  {batchSummary.failedCount > 0 && !isBusy && (
                    <button
                      type="button"
                      onClick={() => void runPublish()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-red-500"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {batchSummary.publishButtonLabel.startsWith('Retry')
                          ? batchSummary.publishButtonLabel
                          : 'Retry'}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Footer action */}
            <div className="px-6 py-4 bg-zinc-50 dark:bg-zinc-950 border-t border-zinc-200 dark:border-zinc-800 shrink-0 space-y-2.5">
              {!user && authError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-600 dark:text-red-400 flex flex-wrap items-center justify-between gap-2"
                >
                  <span>{authError}</span>
                  {authOfferNewTab && typeof window !== 'undefined' && (
                    <a
                      href={window.location.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold underline whitespace-nowrap hover:text-red-700 dark:hover:text-red-300"
                    >
                      Open in new tab
                    </a>
                  )}
                </div>
              )}
              {user ? (
                <button
                  type="submit"
                  disabled={isBusy || (anyStillReading && items.every((i) => i.stage !== 'published'))}
                  className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 disabled:opacity-60 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-zinc-950"
                >
                  {isBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Upload className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{batchSummary.publishButtonLabel}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => void onSignIn()}
                  className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-950 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-zinc-200 disabled:opacity-60 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-blue-600 dark:focus-visible:ring-blue-400 dark:focus-visible:ring-offset-zinc-950"
                >
                  {authLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <LogIn className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>
                    {authLoading
                      ? 'Signing in...'
                      : items.length > 1
                        ? `Sign in to publish ${items.length} wallpapers`
                        : 'Sign in to publish'}
                  </span>
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
