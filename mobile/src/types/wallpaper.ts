export type DeviceType = 'camera' | 'phone';
export type Orientation = 'landscape' | 'portrait' | 'square';
export type WallpaperStatus = 'processing' | 'published' | 'failed';
export type GalleryTab = 'explore' | 'favorites' | 'profile';
export type SortOption = 'newest' | 'popular' | 'downloads';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface WallpaperItem {
  id: string;
  uploaderUid: string;
  uploaderName: string;
  uploaderPhotoUrl: string;
  title: string;
  description: string;
  deviceType: DeviceType;
  deviceModel: string;
  shutterSpeed: string;
  iso: string;
  aperture: string;
  focalLength: string;
  focalLength35mm?: number;
  captureSettings: string;
  tags: string[];
  imageUrl: string;
  thumbnailUrl?: string;
  previewUrl?: string;
  status?: WallpaperStatus;
  processingError?: string;
  width: number;
  height: number;
  fileSizeBytes: number;
  orientation: Orientation;
  visibility: 'public' | 'private';
  favoritesCount: number;
  downloadsCount: number;
  createdAtMs: number;
}

export interface WallpaperFilterState {
  searchQuery: string;
  deviceType: 'all' | DeviceType;
  orientation: 'all' | 'landscape' | 'portrait';
  selectedTag: string | null;
  tab: GalleryTab;
  sortBy: SortOption;
}

export interface ParsedExifMetadata {
  deviceType: DeviceType | null;
  deviceModel: string | null;
  shutterSpeed: string | null;
  iso: string | null;
  aperture: string | null;
  focalLength: string | null;
  focalLength35mm?: number | null;
  foundAny: boolean;
}

export const WALLPAPER_CONSTRAINTS = {
  uploaderNameMax: 80,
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
  tagsMin: 1,
  tagsMax: 8,
  tagMaxLength: 32,
  maxFileSizeBytes: 25 * 1024 * 1024,
  minDimension: 100,
  maxDimension: 20000,
} as const;

export const SUGGESTED_TAGS = [
  'minimal',
  'nature',
  'architecture',
  'street',
  'night',
  'mountains',
  'ocean',
  'desert',
  'aerial',
  'monochrome',
  'rain',
  'golden-hour',
];
