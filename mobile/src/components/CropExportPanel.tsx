import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { AppTheme } from '../theme';
import type { Orientation } from '../types/wallpaper';
import {
  computeLockedCropPlan,
  getOrderedCropPresets,
  type CropPresetId,
} from '../utils/cropExport';
import { formatFileSize } from '../utils/wallpaperFilters';

interface CropExportPanelProps {
  previewSrc: string;
  title: string;
  sourceWidth: number;
  sourceHeight: number;
  orientation: Orientation;
  activePreset: CropPresetId | null;
  offsetX: number;
  offsetY: number;
  exporting?: boolean;
  theme: AppTheme;
  onSelectPreset: (presetId: CropPresetId | null) => void;
  onChangeOffset: (offsetX: number, offsetY: number) => void;
  onReset: () => void;
}

const OFFSET_OPTIONS = [
  { value: 0, label: 'Left' },
  { value: 0.5, label: 'Center' },
  { value: 1, label: 'Right' },
] as const;

const VERTICAL_OFFSET_OPTIONS = [
  { value: 0, label: 'Top' },
  { value: 0.5, label: 'Center' },
  { value: 1, label: 'Bottom' },
] as const;

export function CropExportPanel({
  previewSrc,
  title,
  sourceWidth,
  sourceHeight,
  orientation,
  activePreset,
  offsetX,
  offsetY,
  exporting = false,
  theme,
  onSelectPreset,
  onChangeOffset,
  onReset,
}: CropExportPanelProps) {
  const orderedPresets = getOrderedCropPresets(orientation);
  const plan =
    activePreset !== null
      ? computeLockedCropPlan({
          sourceWidth,
          sourceHeight,
          orientation,
          presetId: activePreset,
          offsetX,
          offsetY,
        })
      : null;

  const safeTitle = title.trim() || 'wallpaper';
  const safeOrientation =
    orientation === 'portrait' || orientation === 'landscape' || orientation === 'square'
      ? orientation
      : plan
        ? plan.sourceWidth > plan.sourceHeight
          ? 'landscape'
          : plan.sourceHeight > plan.sourceWidth
            ? 'portrait'
            : 'square'
        : 'original';

  return (
    <View
      accessibilityLabel="Crop and resize export"
      style={[styles.container, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}
    >
      <View style={styles.header}>
        <View style={styles.headerTitleRow}>
          <Ionicons name="crop-outline" size={16} color={theme.textSubtle} />
          <Text style={[styles.headerTitle, { color: theme.text }]}>Crop &amp; resize</Text>
        </View>
        <Text style={[styles.headerMeta, { color: theme.textSubtle }]}>
          {plan ? `${plan.preset.label} · ${plan.exportWidth} × ${plan.exportHeight}` : 'Original'}
        </Text>
      </View>

      <View style={styles.presetRow}>
        <Pressable
          disabled={exporting}
          accessibilityRole="button"
          accessibilityLabel="Use uncropped original"
          accessibilityState={{ selected: activePreset === null, disabled: exporting }}
          onPress={() => onSelectPreset(null)}
          style={[
            styles.presetButton,
            {
              backgroundColor:
                activePreset === null ? theme.accentBg : theme.surface,
              borderColor: activePreset === null ? theme.accentBg : theme.border,
            },
          ]}
        >
          <Text
            style={[
              styles.presetText,
              { color: activePreset === null ? theme.accentText : theme.textMuted },
            ]}
          >
            Original
          </Text>
        </Pressable>
        {orderedPresets.map((preset) => {
          const isActive = activePreset === preset.id;
          return (
            <Pressable
              key={preset.id}
              disabled={exporting}
              accessibilityRole="button"
              accessibilityLabel={`${preset.label} ${preset.subtitle}`}
              accessibilityState={{ selected: isActive, disabled: exporting }}
              onPress={() => onSelectPreset(preset.id)}
              style={[
                styles.presetButton,
                {
                  backgroundColor: isActive ? theme.accentBg : theme.surface,
                  borderColor: isActive ? theme.accentBg : theme.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.presetText,
                  { color: isActive ? theme.accentText : theme.textMuted },
                ]}
              >
                {preset.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {activePreset === null ? (
        <Text style={[styles.helperText, { color: theme.textSubtle }]}>
          Optional: pick a locked aspect ratio for a metadata-free JPEG export.
        </Text>
      ) : !plan ? (
        <View style={styles.notice}>
          <Text style={[styles.noticeText, { color: theme.danger }]}>
            Source dimensions are unavailable for crop preview.
          </Text>
          <Pressable
            disabled={exporting}
            onPress={onReset}
            style={[styles.resetButton, { borderColor: theme.border }]}
          >
            <Ionicons name="refresh-outline" size={15} color={theme.text} />
            <Text style={[styles.resetText, { color: theme.text }]}>Reset crop</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.planContent}>
          <View style={[styles.previewStage, { backgroundColor: '#09090B' }]}>
            <View
              style={[
                styles.previewFrame,
                {
                  aspectRatio: plan.sourceWidth / plan.sourceHeight,
                  maxHeight: 220,
                },
              ]}
            >
              {previewSrc ? (
                <Image
                  source={{ uri: previewSrc }}
                  contentFit="cover"
                  style={StyleSheet.absoluteFill}
                  accessibilityLabel={`Crop frame preview for ${safeTitle}`}
                />
              ) : (
                <View style={styles.previewUnavailable}>
                  <Text style={styles.previewUnavailableText}>Preview unavailable</Text>
                </View>
              )}
              <View
                style={[
                  styles.cropFrame,
                  {
                    left: `${(plan.cropRect.sx / plan.sourceWidth) * 100}%`,
                    top: `${(plan.cropRect.sy / plan.sourceHeight) * 100}%`,
                    width: `${(plan.cropRect.sw / plan.sourceWidth) * 100}%`,
                    height: `${(plan.cropRect.sh / plan.sourceHeight) * 100}%`,
                  },
                ]}
              >
                <Text style={styles.cropFrameLabel}>{plan.preset.label}</Text>
              </View>
            </View>
          </View>

          <View style={styles.metricsRow}>
            <Text style={[styles.metric, { color: theme.text }]}>
              {plan.exportWidth} × {plan.exportHeight}
            </Text>
            <Text style={[styles.metric, { color: theme.textMuted }]}>
              ~{formatFileSize(plan.estimatedBytes)} JPEG
            </Text>
          </View>

          {!plan.isOrientationMatch && (
            <Text style={[styles.noticeText, { color: theme.textMuted }]}>
              Orientation mismatch: cropping a {safeOrientation} photo to {plan.preset.label}{' '}
              trims the {plan.preset.orientation === 'portrait' ? 'left and right' : 'top and bottom'} edges.
            </Text>
          )}

          {plan.isSmallSource && (
            <Text style={[styles.noticeText, { color: theme.textMuted }]}>
              Small source: exported without upscaling to preserve sharpness.
            </Text>
          )}

          {plan.canRepositionX && (
            <OffsetControl
              label="Horizontal framing"
              options={OFFSET_OPTIONS}
              value={plan.offsetX}
              theme={theme}
              disabled={exporting}
              onChange={(value) => onChangeOffset(value, plan.offsetY)}
            />
          )}
          {plan.canRepositionY && (
            <OffsetControl
              label="Vertical framing"
              options={VERTICAL_OFFSET_OPTIONS}
              value={plan.offsetY}
              theme={theme}
              disabled={exporting}
              onChange={(value) => onChangeOffset(plan.offsetX, value)}
            />
          )}

          <View style={styles.resetRow}>
            <Text style={[styles.helperText, { color: theme.textSubtle }]}>
              EXIF &amp; GPS stripped on export
            </Text>
            <Pressable
              disabled={exporting}
              onPress={onReset}
              style={[styles.resetButton, { borderColor: theme.border }]}
            >
              <Ionicons name="refresh-outline" size={15} color={theme.text} />
              <Text style={[styles.resetText, { color: theme.text }]}>Reset crop</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}

function OffsetControl({
  label,
  options,
  value,
  theme,
  disabled,
  onChange,
}: {
  label: string;
  options: readonly { value: number; label: string }[];
  value: number;
  theme: AppTheme;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <View style={styles.offsetControl}>
      <Text style={[styles.offsetLabel, { color: theme.textMuted }]}>{label}</Text>
      <View style={styles.offsetRow}>
        {options.map((option) => {
          const selected = Math.abs(value - option.value) < 0.01;
          return (
            <Pressable
              key={option.label}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={`${label}: ${option.label}`}
              accessibilityState={{ selected, disabled }}
              onPress={() => onChange(option.value)}
              style={[
                styles.offsetButton,
                {
                  backgroundColor: selected ? theme.accentBg : theme.surface,
                  borderColor: selected ? theme.accentBg : theme.border,
                },
              ]}
            >
              <Text
                style={[
                  styles.offsetText,
                  { color: selected ? theme.accentText : theme.textMuted },
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 14,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerTitle: { fontSize: 13, fontWeight: '700' },
  headerMeta: { fontSize: 11, fontVariant: ['tabular-nums'] },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetButton: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetText: { fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  helperText: { fontSize: 11.5, lineHeight: 17 },
  notice: { gap: 10 },
  noticeText: { fontSize: 11.5, lineHeight: 17 },
  planContent: { gap: 12 },
  previewStage: {
    minHeight: 160,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewFrame: {
    width: '100%',
    maxWidth: 360,
    overflow: 'hidden',
    borderRadius: 8,
  },
  cropFrame: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    backgroundColor: 'rgba(0,0,0,0.12)',
  },
  cropFrameLabel: {
    position: 'absolute',
    left: 6,
    top: 6,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.72)',
    color: '#FFFFFF',
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  previewUnavailable: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  previewUnavailableText: { color: '#A1A1AA', fontSize: 11 },
  metricsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  metric: { fontSize: 11.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
  offsetControl: { gap: 6 },
  offsetLabel: { fontSize: 11.5, fontWeight: '500' },
  offsetRow: { flexDirection: 'row', gap: 6 },
  offsetButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offsetText: { fontSize: 11.5, fontWeight: '600' },
  resetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  resetButton: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  resetText: { fontSize: 11.5, fontWeight: '600' },
});
