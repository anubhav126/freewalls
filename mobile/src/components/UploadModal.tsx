import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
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
import { deriveOrientation, normalizeTag, parseTagInput } from '../utils/wallpaperFilters';
import { uploadWallpaperToVercelBlob } from '../lib/blobUpload';
import { createWallpaperRecord } from '../lib/firebase';

interface UploadModalProps {
  visible: boolean;
  user: User | null;
  authLoading: boolean;
  theme: AppTheme;
  onClose: () => void;
  onSignIn: () => void;
  onUploadSuccess: (wallpaper: WallpaperItem) => void;
}

export function UploadModal({
  visible,
  user,
  authLoading,
  theme,
  onClose,
  onSignIn,
  onUploadSuccess,
}: UploadModalProps) {
  const [selectedAsset, setSelectedAsset] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [exifBanner, setExifBanner] = useState<ParsedExifMetadata | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deviceType, setDeviceType] = useState<DeviceType>('phone');
  const [deviceModel, setDeviceModel] = useState('');
  const [shutterSpeed, setShutterSpeed] = useState('');
  const [iso, setIso] = useState('');
  const [aperture, setAperture] = useState('');
  const [focalLength, setFocalLength] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setSelectedAsset(null);
    setExifBanner(null);
    setTitle('');
    setDescription('');
    setDeviceType('phone');
    setDeviceModel('');
    setShutterSpeed('');
    setIso('');
    setAperture('');
    setFocalLength('');
    setTags([]);
    setTagDraft('');
    setError(null);
  };

  const handlePickPhoto = async () => {
    setError(null);
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setError('Allow Photos access in iOS Settings to select a wallpaper.');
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
    setSelectedAsset(asset);

    const parsed = parseNativeIosExif(asset.exif as Record<string, unknown> | undefined);
    setExifBanner(parsed);

    if (parsed.deviceType) setDeviceType(parsed.deviceType);
    if (parsed.deviceModel) setDeviceModel(parsed.deviceModel);
    if (parsed.shutterSpeed) setShutterSpeed(parsed.shutterSpeed);
    if (parsed.iso) setIso(parsed.iso);
    if (parsed.aperture) setAperture(parsed.aperture);
    if (parsed.focalLength) setFocalLength(parsed.focalLength);
  };

  const handleAddTagDraft = () => {
    if (!tagDraft.trim()) return;
    setTags(parseTagInput(tagDraft, tags, WALLPAPER_CONSTRAINTS.tagsMax));
    setTagDraft('');
  };

  const handleToggleTag = (tag: string) => {
    const clean = normalizeTag(tag);
    if (tags.includes(clean)) {
      setTags(tags.filter((t) => t !== clean));
    } else if (tags.length < WALLPAPER_CONSTRAINTS.tagsMax) {
      setTags([...tags, clean]);
    }
  };

  const handlePublish = async () => {
    setError(null);

    const finalTags = tagDraft.trim()
      ? parseTagInput(tagDraft, tags, WALLPAPER_CONSTRAINTS.tagsMax)
      : tags;
    if (tagDraft.trim()) {
      setTags(finalTags);
      setTagDraft('');
    }

    if (!user) {
      setError('Sign in with Google first to publish your wallpaper.');
      return;
    }
    if (!selectedAsset) {
      setError('Choose a full-resolution photo from your iPhone library.');
      return;
    }
    if (title.trim().length < WALLPAPER_CONSTRAINTS.titleMin) {
      setError('Enter a title (at least 2 characters).');
      return;
    }
    if (deviceModel.trim().length < WALLPAPER_CONSTRAINTS.deviceModelMin) {
      setError('Enter the camera or phone model used for this photo.');
      return;
    }
    if (finalTags.length < 1) {
      setError('Add at least 1 metadata tag.');
      return;
    }

    setSubmitting(true);
    try {
      const uploaded = await uploadWallpaperToVercelBlob(
        user,
        selectedAsset.uri,
        selectedAsset.mimeType,
        selectedAsset.fileName,
      );

      const width = selectedAsset.width || 1920;
      const height = selectedAsset.height || 1080;
      const captureSettings = buildCaptureSettingsSummary({
        focalLength,
        aperture,
        shutterSpeed,
        iso,
      });

      const created = await createWallpaperRecord(user, {
        title,
        description,
        deviceType,
        deviceModel,
        shutterSpeed,
        iso,
        aperture,
        focalLength,
        captureSettings,
        tags: finalTags,
        imageUrl: uploaded.imageUrl,
        width,
        height,
        fileSizeBytes: uploaded.fileSizeBytes,
        orientation: deriveOrientation(width, height),
      });

      onUploadSuccess(created);
      resetForm();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => !submitting && onClose()}
    >
      <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top', 'bottom']}>
        <View style={[styles.header, { borderBottomColor: theme.border }]}>
          <View>
            <Text style={[styles.headerTitle, { color: theme.text }]}>Upload Wallpaper</Text>
            <Text style={[styles.headerSub, { color: theme.textSubtle }]}>
              Full quality · Native iOS EXIF auto-detected
            </Text>
          </View>
          <Pressable
            onPress={() => !submitting && onClose()}
            accessibilityRole="button"
            accessibilityLabel="Close upload dialog"
            style={[styles.closeBtn, { backgroundColor: theme.surfaceElevated }]}
          >
            <Ionicons name="close" size={20} color={theme.text} />
          </Pressable>
        </View>

        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
            {/* Google Sign-In Notice */}
            {!user && (
              <View
                style={[
                  styles.authBanner,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={[styles.authBannerTitle, { color: theme.text }]}>
                    Sign in with Google to publish
                  </Text>
                  <Text style={[styles.authBannerSub, { color: theme.textSubtle }]}>
                    Your Google name will be credited as the photographer.
                  </Text>
                </View>
                <Pressable
                  onPress={onSignIn}
                  disabled={authLoading}
                  style={[styles.authBtn, { backgroundColor: theme.accentBg }]}
                >
                  <Text style={[styles.authBtnText, { color: theme.accentText }]}>
                    {authLoading ? '...' : 'Sign In'}
                  </Text>
                </Pressable>
              </View>
            )}

            {/* Native Photo Picker */}
            <Pressable
              onPress={() => void handlePickPhoto()}
              style={[
                styles.pickerBox,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              {selectedAsset ? (
                <View style={styles.previewWrap}>
                  <Image
                    source={{ uri: selectedAsset.uri }}
                    style={styles.pickedPreview}
                    resizeMode="contain"
                  />
                  <Text style={[styles.pickedMeta, { color: theme.textSubtle }]}>
                    {selectedAsset.width} × {selectedAsset.height} ·{' '}
                    {deriveOrientation(selectedAsset.width, selectedAsset.height)} · Tap to change
                  </Text>
                </View>
              ) : (
                <View style={styles.pickerEmpty}>
                  <Ionicons name="cloud-upload-outline" size={26} color={theme.textSubtle} />
                  <Text style={[styles.pickerTitle, { color: theme.text }]}>
                    Choose from Photos
                  </Text>
                  <Text style={[styles.pickerSub, { color: theme.textSubtle }]}>
                    Camera, phone, shutter speed, and ISO are extracted automatically
                  </Text>
                </View>
              )}
            </Pressable>

            {/* Automatic EXIF Banner */}
            {exifBanner?.foundAny && (
              <View style={[styles.exifSuccess, { backgroundColor: theme.successBg }]}>
                <Ionicons name="checkmark-circle" size={16} color={theme.success} />
                <Text style={[styles.exifSuccessText, { color: theme.success }]}>
                  EXIF detected:{' '}
                  {[
                    exifBanner.deviceModel,
                    exifBanner.shutterSpeed,
                    exifBanner.iso,
                    exifBanner.aperture,
                    exifBanner.focalLength,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            )}

            {/* Title */}
            <View style={styles.field}>
              <Text style={[styles.label, { color: theme.text }]}>Title</Text>
              <TextInput
                value={title}
                onChangeText={setTitle}
                placeholder="e.g. Morning Fog Over Spiti"
                placeholderTextColor={theme.textSubtle}
                maxLength={WALLPAPER_CONSTRAINTS.titleMax}
                style={[
                  styles.input,
                  { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text },
                ]}
              />
            </View>

            {/* Device Type Toggle */}
            <View style={styles.field}>
              <Text style={[styles.label, { color: theme.text }]}>Shot On</Text>
              <View style={[styles.segment, { backgroundColor: theme.surfaceElevated }]}>
                {(['camera', 'phone'] as const).map((kind) => {
                  const active = deviceType === kind;
                  return (
                    <Pressable
                      key={kind}
                      onPress={() => setDeviceType(kind)}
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
            </View>

            {/* Device Model */}
            <View style={styles.field}>
              <Text style={[styles.label, { color: theme.text }]}>
                {deviceType === 'phone' ? 'Phone Model' : 'Camera Model'}
              </Text>
              <TextInput
                value={deviceModel}
                onChangeText={setDeviceModel}
                placeholder={deviceType === 'phone' ? 'e.g. iPhone 16 Pro' : 'e.g. Sony A7 IV'}
                placeholderTextColor={theme.textSubtle}
                maxLength={WALLPAPER_CONSTRAINTS.deviceModelMax}
                style={[
                  styles.input,
                  { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text },
                ]}
              />
            </View>

            {/* EXIF 2x2 Grid */}
            <View style={styles.gridRow}>
              <View style={styles.gridCol}>
                <Text style={[styles.smallLabel, { color: theme.textMuted }]}>Shutter Speed</Text>
                <TextInput
                  value={shutterSpeed}
                  onChangeText={setShutterSpeed}
                  placeholder="1/250s"
                  placeholderTextColor={theme.textSubtle}
                  maxLength={WALLPAPER_CONSTRAINTS.shutterSpeedMax}
                  style={[
                    styles.input,
                    { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text },
                  ]}
                />
              </View>
              <View style={styles.gridCol}>
                <Text style={[styles.smallLabel, { color: theme.textMuted }]}>ISO</Text>
                <TextInput
                  value={iso}
                  onChangeText={setIso}
                  placeholder="ISO 100"
                  placeholderTextColor={theme.textSubtle}
                  maxLength={WALLPAPER_CONSTRAINTS.isoMax}
                  style={[
                    styles.input,
                    { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text },
                  ]}
                />
              </View>
            </View>

            <View style={styles.gridRow}>
              <View style={styles.gridCol}>
                <Text style={[styles.smallLabel, { color: theme.textMuted }]}>Aperture</Text>
                <TextInput
                  value={aperture}
                  onChangeText={setAperture}
                  placeholder="f/1.8"
                  placeholderTextColor={theme.textSubtle}
                  maxLength={WALLPAPER_CONSTRAINTS.apertureMax}
                  style={[
                    styles.input,
                    { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text },
                  ]}
                />
              </View>
              <View style={styles.gridCol}>
                <Text style={[styles.smallLabel, { color: theme.textMuted }]}>Focal Length</Text>
                <TextInput
                  value={focalLength}
                  onChangeText={setFocalLength}
                  placeholder="24mm"
                  placeholderTextColor={theme.textSubtle}
                  maxLength={WALLPAPER_CONSTRAINTS.focalLengthMax}
                  style={[
                    styles.input,
                    { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text },
                  ]}
                />
              </View>
            </View>

            {/* Tags */}
            <View style={styles.field}>
              <Text style={[styles.label, { color: theme.text }]}>
                Tags ({tags.length}/{WALLPAPER_CONSTRAINTS.tagsMax})
              </Text>
              <View style={styles.tagInputRow}>
                <TextInput
                  value={tagDraft}
                  onChangeText={setTagDraft}
                  onSubmitEditing={handleAddTagDraft}
                  returnKeyType="done"
                  placeholder="Add tag (e.g. nature, night)"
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
                  style={[
                    styles.addTagBtn,
                    { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                  ]}
                >
                  <Text style={[styles.addTagText, { color: theme.text }]}>Add</Text>
                </Pressable>
              </View>

              {tags.length > 0 && (
                <View style={styles.chipsWrap}>
                  {tags.map((tag) => (
                    <Pressable
                      key={tag}
                      onPress={() => setTags(tags.filter((t) => t !== tag))}
                      style={[styles.activeChip, { backgroundColor: theme.accentBg }]}
                    >
                      <Text style={[styles.activeChipText, { color: theme.accentText }]}>
                        {tag} ×
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}

              <View style={styles.chipsWrap}>
                {SUGGESTED_TAGS.filter((t) => !tags.includes(t))
                  .slice(0, 8)
                  .map((tag) => (
                    <Pressable
                      key={tag}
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

            {/* Optional Caption */}
            <View style={styles.field}>
              <Text style={[styles.label, { color: theme.text }]}>Caption (optional)</Text>
              <TextInput
                value={description}
                onChangeText={setDescription}
                multiline
                numberOfLines={2}
                placeholder="Where was this taken?"
                placeholderTextColor={theme.textSubtle}
                maxLength={WALLPAPER_CONSTRAINTS.descriptionMax}
                style={[
                  styles.textarea,
                  { backgroundColor: theme.surface, borderColor: theme.border, color: theme.text },
                ]}
              />
            </View>

            {error && (
              <View style={[styles.errorBox, { backgroundColor: theme.dangerBg }]}>
                <Text style={[styles.errorText, { color: theme.danger }]}>{error}</Text>
              </View>
            )}
          </ScrollView>
        </KeyboardAvoidingView>

        <View
          style={[
            styles.footer,
            { backgroundColor: theme.surface, borderTopColor: theme.border },
          ]}
        >
          <Pressable
            onPress={() => void handlePublish()}
            disabled={submitting}
            style={[
              styles.publishBtn,
              { backgroundColor: theme.accentBg, opacity: submitting ? 0.65 : 1 },
            ]}
          >
            {submitting ? (
              <ActivityIndicator size="small" color={theme.accentText} />
            ) : (
              <Ionicons name="cloud-upload-outline" size={18} color={theme.accentText} />
            )}
            <Text style={[styles.publishBtnText, { color: theme.accentText }]}>
              {submitting ? 'Uploading Full Quality...' : 'Publish Free Wallpaper'}
            </Text>
          </Pressable>
        </View>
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
  headerSub: { fontSize: 12, marginTop: 2 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  form: { padding: 18, gap: 16, paddingBottom: 32 },
  authBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  authBannerTitle: { fontSize: 13, fontWeight: '600' },
  authBannerSub: { fontSize: 12 },
  authBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  authBtnText: { fontSize: 12, fontWeight: '600' },
  pickerBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    overflow: 'hidden',
  },
  pickerEmpty: {
    paddingVertical: 30,
    paddingHorizontal: 18,
    alignItems: 'center',
    gap: 6,
  },
  pickerTitle: { fontSize: 14, fontWeight: '600' },
  pickerSub: { fontSize: 12, textAlign: 'center' },
  previewWrap: { alignItems: 'center', padding: 12, gap: 8 },
  pickedPreview: { width: '100%', height: 190, borderRadius: 8, backgroundColor: '#0B0B0D' },
  pickedMeta: { fontSize: 11 },
  exifSuccess: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  exifSuccessText: { fontSize: 12, fontWeight: '500', flex: 1 },
  field: { gap: 6 },
  label: { fontSize: 12, fontWeight: '600' },
  smallLabel: { fontSize: 11, fontWeight: '500', marginBottom: 4 },
  input: {
    height: 42,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  textarea: {
    minHeight: 70,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    textAlignVertical: 'top',
  },
  segment: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 10,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    height: 34,
    borderRadius: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  segmentText: { fontSize: 13, fontWeight: '600' },
  gridRow: { flexDirection: 'row', gap: 10 },
  gridCol: { flex: 1 },
  tagInputRow: { flexDirection: 'row', gap: 8 },
  addTagBtn: {
    height: 42,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addTagText: { fontSize: 13, fontWeight: '600' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  activeChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7 },
  activeChipText: { fontSize: 12, fontWeight: '600' },
  suggestChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 7 },
  suggestChipText: { fontSize: 12 },
  errorBox: { padding: 12, borderRadius: 10 },
  errorText: { fontSize: 12, fontWeight: '500' },
  footer: {
    paddingHorizontal: 18,
    paddingVertical: 12,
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
