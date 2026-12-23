export type DeviceType = 'camera' | 'phone';
export type ColorToneFilter =
  | 'all'
  | 'dark'
  | 'light'
  | 'warm'
  | 'cool'
  | 'vibrant'
  | 'pastel'
  | 'monochrome';

export interface WallpaperPaletteSwatch {
  hex: string;
  label: string;
  ratio: number;
}

export type Orientation = 'landscape' | 'portrait' | 'square';
export type WallpaperStatus = 'processing' | 'published' | 'failed';

export type GalleryTab = 'explore' | 'favorites' | 'uploads';

export type SortOption = 'newest' | 'popular' | 'downloads';

export interface ParsedExifMetadata {
  make: string | null;
  model: string | null;
  deviceModel: string | null;
  deviceType: DeviceType | null;
  shutterSpeed: string | null;
  iso: string | null;
  aperture: string | null;
  focalLength: string | null;
  focalLength35mm?: string | null;
  lensModel: string | null;
  foundAny: boolean;
}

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
  source: 'firestore' | 'curated';
  dominantColors?: WallpaperPaletteSwatch[];
  tones?: string[];
  primaryColor?: string;
}

export interface WallpaperFilterState {
  searchQuery: string;
  deviceType: 'all' | DeviceType;
  orientation: 'all' | 'landscape' | 'portrait';
  selectedTag: string | null;
  colorTone?: ColorToneFilter;
  tab: GalleryTab;
  sortBy: SortOption;
}

export interface UploadFormValues {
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
  hasFile: boolean;
  fileSizeBytes: number;
  width: number;
  height: number;
}

export interface UploadValidationErrors {
  file?: string;
  title?: string;
  description?: string;
  deviceModel?: string;
  shutterSpeed?: string;
  iso?: string;
  aperture?: string;
  focalLength?: string;
  captureSettings?: string;
  tags?: string;
}
