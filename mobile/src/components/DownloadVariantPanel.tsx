import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { AppTheme } from '../theme';
import type { WallpaperItem } from '../types/wallpaper';
import {
  DOWNLOAD_VARIANT_ORDER,
  type DownloadVariantDetail,
  type DownloadVariantKey,
} from '../utils/downloadDetails';

interface DownloadVariantPanelProps {
  wallpaper: WallpaperItem;
  variants: Record<DownloadVariantKey, DownloadVariantDetail>;
  activeVariant: DownloadVariantKey;
  onSelectVariant: (variant: DownloadVariantKey) => void;
  downloading: boolean;
  downloadError: string | null;
  onDownloadVariant: (variant: DownloadVariantKey) => void;
  onRetryDownload: () => void;
  isFavorited: boolean;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
  theme: AppTheme;
}

export function DownloadVariantPanel({
  wallpaper,
  variants,
  activeVariant,
  onSelectVariant,
  downloading,
  downloadError,
  onDownloadVariant,
  onRetryDownload,
  isFavorited,
  onToggleFavorite,
  theme,
}: DownloadVariantPanelProps) {
  const availableVariants = DOWNLOAD_VARIANT_ORDER.map((key) => variants[key]).filter(
    (detail): detail is DownloadVariantDetail => Boolean(detail?.available),
  );
  const requestedDetail = variants[activeVariant];
  const resolvedVariant =
    requestedDetail?.available
      ? activeVariant
      : variants.original.available
        ? 'original'
        : availableVariants[0]?.variant ?? 'original';
  const active = variants[resolvedVariant] ?? variants.original;
  const safeCount =
    Number.isFinite(wallpaper.favoritesCount) && wallpaper.favoritesCount > 0
      ? Math.floor(wallpaper.favoritesCount)
      : 0;

  return (
    <View style={styles.container}>
      {availableVariants.length >= 2 && (
        <View style={[styles.variantRow, { backgroundColor: theme.surfaceElevated }]}>
          {availableVariants.map((detail) => {
            const selected = detail.variant === resolvedVariant;
            return (
              <Pressable
                key={detail.variant}
                disabled={downloading}
                accessibilityRole="button"
                accessibilityLabel={`Download ${detail.tabLabel}`}
                accessibilityState={{ selected, disabled: downloading }}
                onPress={() => onSelectVariant(detail.variant)}
                style={[
                  styles.variantButton,
                  {
                    backgroundColor: selected ? theme.surface : 'transparent',
                    borderColor: selected ? theme.border : 'transparent',
                  },
                ]}
              >
                <Text
                  style={[
                    styles.variantText,
                    { color: selected ? theme.text : theme.textSubtle },
                  ]}
                >
                  {detail.tabLabel}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      <View style={styles.details}>
        <View style={styles.detailsTop}>
          <View style={styles.detailsLeft}>
            <View style={[styles.formatBadge, { backgroundColor: theme.surfaceElevated }]}>
              <Text style={[styles.formatText, { color: theme.text }]}>{active.format}</Text>
            </View>
            <Text style={[styles.sizeText, { color: theme.textMuted }]}>
              {active.sizeText}
            </Text>
            <View
              style={[
                styles.precisionBadge,
                {
                  backgroundColor:
                    active.sizePrecisionLabel === 'Exact size'
                      ? theme.successBg
                      : theme.surfaceElevated,
                },
              ]}
            >
              <Text
                style={[
                  styles.precisionText,
                  {
                    color:
                      active.sizePrecisionLabel === 'Exact size'
                        ? theme.success
                        : theme.textSubtle,
                  },
                ]}
              >
                {active.sizePrecisionLabel}
              </Text>
            </View>
          </View>
          <Text style={[styles.dimensionsText, { color: theme.textMuted }]}>
            {active.dimensions}
          </Text>
        </View>
        {active.compatibilityNote && (
          <Text style={[styles.compatibilityText, { color: theme.textSubtle }]}>
            {active.compatibilityNote}
          </Text>
        )}
      </View>

      {downloadError ? (
        <View style={[styles.errorRow, { backgroundColor: theme.dangerBg }]}>
          <Ionicons name="alert-circle-outline" size={18} color={theme.danger} />
          <Text style={[styles.errorText, { color: theme.danger }]}>{downloadError}</Text>
          <Pressable
            disabled={downloading}
            onPress={onRetryDownload}
            style={[styles.retryButton, { backgroundColor: theme.danger }]}
          >
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.actions}>
        <Pressable
          disabled={downloading || !active.available}
          accessibilityRole="button"
          accessibilityLabel={active.buttonLabel}
          accessibilityState={{ disabled: downloading || !active.available }}
          onPress={() => onDownloadVariant(resolvedVariant)}
          style={[
            styles.downloadButton,
            { backgroundColor: theme.accentBg, opacity: downloading ? 0.75 : 1 },
          ]}
        >
          {downloading ? (
            <ActivityIndicator size="small" color={theme.accentText} />
          ) : (
            <Ionicons name="arrow-down-outline" size={18} color={theme.accentText} />
          )}
          <Text numberOfLines={1} style={[styles.downloadText, { color: theme.accentText }]}>
            {downloading
              ? resolvedVariant === 'original'
                ? 'Downloading…'
                : 'Preparing download…'
              : active.buttonLabel}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => onToggleFavorite(wallpaper)}
          accessibilityRole="button"
          accessibilityLabel={isFavorited ? 'Remove favorite' : 'Favorite wallpaper'}
          accessibilityState={{ selected: isFavorited }}
          style={[
            styles.favoriteButton,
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
          <Text style={[styles.favoriteCount, { color: isFavorited ? theme.rose : theme.text }]}>
            {safeCount}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 10 },
  variantRow: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 12,
    gap: 4,
  },
  variantButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  variantText: { fontSize: 12, fontWeight: '600' },
  details: { gap: 4 },
  detailsTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  detailsLeft: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  formatBadge: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
  },
  formatText: { fontSize: 10.5, fontWeight: '700' },
  sizeText: { fontSize: 11.5, fontVariant: ['tabular-nums'] },
  precisionBadge: {
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
  },
  precisionText: { fontSize: 10.5, fontWeight: '600' },
  dimensionsText: { fontSize: 11.5, fontVariant: ['tabular-nums'] },
  compatibilityText: { fontSize: 10.5, lineHeight: 15 },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
  },
  errorText: { flex: 1, fontSize: 11.5, lineHeight: 16 },
  retryButton: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '700' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  downloadButton: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  downloadText: { fontSize: 13.5, fontWeight: '600', flexShrink: 1 },
  favoriteButton: {
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  favoriteCount: { fontSize: 12.5, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
