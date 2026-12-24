import React from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { AppTheme } from '../theme';
import type { UploadItemStage } from '../utils/batchUpload';

export interface MobileBatchQueueItemView {
  id: string;
  previewUri: string | null;
  label: string;
  stage: UploadItemStage;
  hasError: boolean;
}

interface BatchUploadQueueProps {
  items: MobileBatchQueueItemView[];
  activeId: string | null;
  maxItems: number;
  disabled: boolean;
  publishedCount: number;
  theme: AppTheme;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onAddMore: () => void;
}

function describeStatus(item: MobileBatchQueueItemView): string {
  if (item.stage === 'published') return 'published';
  if (item.stage === 'uploading') return 'uploading';
  if (item.stage === 'processing') return 'processing';
  if (item.stage === 'failed' || item.hasError) return 'needs attention';
  return 'ready';
}

export function BatchUploadQueue({
  items,
  activeId,
  maxItems,
  disabled,
  publishedCount,
  theme,
  onSelect,
  onRemove,
  onAddMore,
}: BatchUploadQueueProps) {
  const canAddMore = items.length < maxItems && !disabled;

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={[styles.countText, { color: theme.text }]}>
          Selected photos ({items.length}/{maxItems})
        </Text>
        {publishedCount > 0 && (
          <Text style={[styles.publishedText, { color: theme.success }]}>
            {publishedCount} of {items.length} published
          </Text>
        )}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.stripContent}
      >
        {items.map((item, idx) => {
          const isActive = item.id === activeId;
          const statusText = describeStatus(item);
          const canRemove = !disabled && item.stage !== 'published';
          const showAlert = item.stage === 'failed' || (item.stage === 'idle' && item.hasError);

          return (
            <View key={item.id} style={styles.tileWrap}>
              <Pressable
                onPress={() => onSelect(item.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={`Photo ${idx + 1}: ${item.label}, ${statusText}`}
                style={[
                  styles.tile,
                  {
                    backgroundColor: theme.surfaceElevated,
                    borderColor: isActive
                      ? theme.text
                      : showAlert
                        ? theme.danger
                        : theme.border,
                    borderWidth: isActive ? 2 : 1.5,
                  },
                ]}
              >
                {item.previewUri ? (
                  <Image
                    source={{ uri: item.previewUri }}
                    style={[
                      styles.thumb,
                      item.stage === 'published' && styles.thumbPublished,
                    ]}
                    resizeMode="cover"
                  />
                ) : (
                  <Ionicons name="image-outline" size={22} color={theme.textSubtle} />
                )}

                <View style={styles.indexBadge}>
                  <Text style={styles.indexBadgeText}>{idx + 1}</Text>
                </View>

                {(item.stage === 'uploading' || item.stage === 'processing') && (
                  <View style={styles.busyOverlay}>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  </View>
                )}

                {item.stage === 'published' && (
                  <View style={styles.publishedOverlay}>
                    <Ionicons name="checkmark" size={22} color="#FFFFFF" />
                  </View>
                )}

                {showAlert && (
                  <View style={[styles.alertDot, { backgroundColor: theme.danger }]}>
                    <Ionicons name="alert" size={11} color="#FFFFFF" />
                  </View>
                )}
              </Pressable>

              {canRemove && (
                <Pressable
                  onPress={() => onRemove(item.id)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove photo ${idx + 1}`}
                  style={[
                    styles.removeBtn,
                    {
                      backgroundColor: theme.accentBg,
                      borderColor: theme.bg,
                    },
                  ]}
                >
                  <Ionicons name="close" size={12} color={theme.accentText} />
                </Pressable>
              )}
            </View>
          );
        })}

        {canAddMore && (
          <Pressable
            onPress={onAddMore}
            accessibilityRole="button"
            accessibilityLabel={`Add photo (${items.length} of ${maxItems} selected)`}
            style={[
              styles.addTile,
              {
                backgroundColor: theme.surface,
                borderColor: theme.border,
              },
            ]}
          >
            <Ionicons name="add" size={20} color={theme.textMuted} />
            <Text style={[styles.addTileText, { color: theme.textMuted }]}>
              {items.length}/{maxItems}
            </Text>
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 6,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  countText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  publishedText: {
    fontSize: 12,
    fontWeight: '600',
  },
  stripContent: {
    paddingTop: 8,
    paddingRight: 8,
    paddingBottom: 4,
    gap: 10,
    alignItems: 'center',
  },
  tileWrap: {
    position: 'relative',
  },
  tile: {
    width: 64,
    height: 64,
    borderRadius: 12,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumb: {
    width: '100%',
    height: '100%',
  },
  thumbPublished: {
    opacity: 0.72,
  },
  indexBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
  },
  indexBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  busyOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  publishedOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(4, 120, 87, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertDot: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addTile: {
    width: 64,
    height: 64,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  addTileText: {
    fontSize: 10.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
