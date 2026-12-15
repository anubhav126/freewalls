import type { UploadFormValues, UploadValidationErrors } from '../types/wallpaper';
import { normalizeTag } from './wallpaperFilters';

// Synchronized verbatim with firebase-blueprint.json & firestore.rules
export const WALLPAPER_CONSTRAINTS = {
  titleMin: 2,
  titleMax: 100,
  descriptionMax: 300,
  deviceModelMin: 2,
  deviceModelMax: 80,
  shutterSpeedMax: 32,
  isoMax: 24,
  apertureMax: 24,
  focalLengthMax: 24,
  captureSettingsMax: 100,
  uploaderNameMin: 1,
  uploaderNameMax: 80,
  tagsMin: 1,
  tagsMax: 8,
  tagMaxLength: 32,
  minDimension: 100,
  maxDimension: 20000,
  maxFileSizeBytes: 25 * 1024 * 1024, // 25 MB
  imageUrlPattern: /^(\/api\/uploads\/|\/src\/assets\/images\/)[a-zA-Z0-9._\-/]+$/,
} as const;

export function validateUploadForm(values: UploadFormValues): UploadValidationErrors {
  const errors: UploadValidationErrors = {};

  if (!values.hasFile) {
    errors.file = 'Select a full-resolution photo to upload.';
  } else if (values.fileSizeBytes <= 0 || values.fileSizeBytes > WALLPAPER_CONSTRAINTS.maxFileSizeBytes) {
    errors.file = 'Photo must be smaller than 25 MB.';
  } else if (
    values.width > 0 &&
    values.height > 0 &&
    (values.width < WALLPAPER_CONSTRAINTS.minDimension ||
      values.height < WALLPAPER_CONSTRAINTS.minDimension ||
      values.width > WALLPAPER_CONSTRAINTS.maxDimension ||
      values.height > WALLPAPER_CONSTRAINTS.maxDimension)
  ) {
    errors.file = 'Image dimensions must be between 100px and 20,000px.';
  }

  const trimmedTitle = values.title.trim();
  if (trimmedTitle.length < WALLPAPER_CONSTRAINTS.titleMin) {
    errors.title = 'Enter a title (at least 2 characters).';
  } else if (trimmedTitle.length > WALLPAPER_CONSTRAINTS.titleMax) {
    errors.title = `Title must be ${WALLPAPER_CONSTRAINTS.titleMax} characters or fewer.`;
  }

  if (values.description.trim().length > WALLPAPER_CONSTRAINTS.descriptionMax) {
    errors.description = `Caption must be ${WALLPAPER_CONSTRAINTS.descriptionMax} characters or fewer.`;
  }

  const trimmedDevice = values.deviceModel.trim();
  if (trimmedDevice.length < WALLPAPER_CONSTRAINTS.deviceModelMin) {
    errors.deviceModel =
      values.deviceType === 'camera'
        ? 'Enter the camera model (e.g. Sony A7 IV, Leica Q3).'
        : 'Enter the phone model (e.g. iPhone 16 Pro, Pixel 9 Pro).';
  } else if (trimmedDevice.length > WALLPAPER_CONSTRAINTS.deviceModelMax) {
    errors.deviceModel = `Device model must be ${WALLPAPER_CONSTRAINTS.deviceModelMax} characters or fewer.`;
  }

  if (values.shutterSpeed.trim().length > WALLPAPER_CONSTRAINTS.shutterSpeedMax) {
    errors.shutterSpeed = `Shutter speed must be ${WALLPAPER_CONSTRAINTS.shutterSpeedMax} characters or fewer.`;
  }

  if (values.iso.trim().length > WALLPAPER_CONSTRAINTS.isoMax) {
    errors.iso = `ISO must be ${WALLPAPER_CONSTRAINTS.isoMax} characters or fewer.`;
  }

  if (values.aperture.trim().length > WALLPAPER_CONSTRAINTS.apertureMax) {
    errors.aperture = `Aperture must be ${WALLPAPER_CONSTRAINTS.apertureMax} characters or fewer.`;
  }

  if (values.focalLength.trim().length > WALLPAPER_CONSTRAINTS.focalLengthMax) {
    errors.focalLength = `Focal length must be ${WALLPAPER_CONSTRAINTS.focalLengthMax} characters or fewer.`;
  }

  if (values.captureSettings.trim().length > WALLPAPER_CONSTRAINTS.captureSettingsMax) {
    errors.captureSettings = `Settings must be ${WALLPAPER_CONSTRAINTS.captureSettingsMax} characters or fewer.`;
  }

  const normalizedTags = values.tags.map(normalizeTag).filter(Boolean);
  if (normalizedTags.length < WALLPAPER_CONSTRAINTS.tagsMin) {
    errors.tags = 'Add at least 1 metadata tag so people can discover your shot.';
  } else if (normalizedTags.length > WALLPAPER_CONSTRAINTS.tagsMax) {
    errors.tags = `You can add up to ${WALLPAPER_CONSTRAINTS.tagsMax} tags.`;
  }

  return errors;
}

export function hasValidationErrors(errors: UploadValidationErrors): boolean {
  return Object.values(errors).some((msg) => Boolean(msg));
}
