import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { AppTheme } from '../theme';
import type { DeviceType, SortOption, WallpaperFilterState } from '../types/wallpaper';
import { hapticLight, hapticSelection } from '../utils/haptics';

interface SortFilterSheetProps {
  visible: boolean;
  sortBy: SortOption;
  deviceType: WallpaperFilterState['deviceType'];
  orientation: WallpaperFilterState['orientation'];
  resultCount: number;
  theme: AppTheme;
  onChangeSort: (sort: SortOption) => void;
  onChangeDeviceType: (device: 'all' | DeviceType) => void;
  onChangeOrientation: (orientation: WallpaperFilterState['orientation']) => void;
  onReset: () => void;
  onClose: () => void;
}

const SORT_ITEMS: { key: SortOption; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'newest', label: 'Newest', icon: 'time-outline' },
  { key: 'popular', label: 'Most Favorited', icon: 'heart-outline' },
  { key: 'downloads', label: 'Most Downloaded', icon: 'arrow-down-outline' },
];

const CAPTURED_WITH_ITEMS: readonly {
  key: 'all' | DeviceType;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { key: 'all', label: 'All', icon: 'albums-outline' },
  { key: 'camera', label: 'Camera', icon: 'camera-outline' },
  { key: 'phone', label: 'Phone', icon: 'phone-portrait-outline' },
];

const ORIENTATION_ITEMS: readonly {
  key: WallpaperFilterState['orientation'];
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { key: 'all', label: 'All', icon: 'apps-outline' },
  { key: 'portrait', label: 'Portrait', icon: 'phone-portrait-outline' },
  { key: 'landscape', label: 'Landscape', icon: 'desktop-outline' },
];

interface FilterOptionGroupProps<T extends string> {
  label: string;
  items: readonly { key: T; label: string; icon: keyof typeof Ionicons.glyphMap }[];
  value: T;
  equalWidth?: boolean;
  theme: AppTheme;
  onSelect: (next: T) => void;
}

function FilterOptionGroup<T extends string>({
  label,
  items,
  value,
  equalWidth = false,
  theme,
  onSelect,
}: FilterOptionGroupProps<T>) {
  return (
    <View style={styles.group}>
      <Text style={[styles.groupLabel, { color: theme.textSubtle }]}>{label}</Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={styles.optionsRow}
      >
        {items.map((opt) => {
          const active = value === opt.key;
          return (
            <Pressable
              key={opt.key}
              onPress={() => {
                if (!active) {
                  hapticSelection();
                  onSelect(opt.key);
                }
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: active, checked: active }}
              accessibilityLabel={opt.label}
              style={[
                styles.optionChip,
                equalWidth && styles.optionEqual,
                {
                  backgroundColor: active ? theme.accentBg : theme.surfaceElevated,
                  borderColor: active ? theme.accentBg : theme.border,
                },
              ]}
            >
              <Ionicons
                name={opt.icon}
                size={14}
                color={active ? theme.accentText : theme.textMuted}
              />
              <Text
                style={[
                  styles.optionText,
                  { color: active ? theme.accentText : theme.textMuted },
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function SortFilterSheet({
  visible,
  sortBy,
  deviceType,
  orientation,
  resultCount,
  theme,
  onChangeSort,
  onChangeDeviceType,
  onChangeOrientation,
  onReset,
  onClose,
}: SortFilterSheetProps) {
  const insets = useSafeAreaInsets();
  const hasActive = sortBy !== 'newest' || deviceType !== 'all' || orientation !== 'all';
  const safeResultCount = Number.isFinite(resultCount) ? Math.max(0, Math.floor(resultCount)) : 0;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable
          style={styles.backdropDismiss}
          onPress={() => {
            hapticLight();
            onClose();
          }}
          accessibilityLabel="Close Sort and Filter"
        />

        <View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.surface,
              borderTopColor: theme.border,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: theme.border }]} />

          <View style={[styles.header, { borderBottomColor: theme.border }]}>
            <Text style={[styles.title, { color: theme.text }]}>Sort &amp; Filter</Text>
            <View style={styles.headerRight}>
              {hasActive && (
                <Pressable
                  onPress={() => {
                    hapticSelection();
                    onReset();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Reset sort and filters"
                  style={[styles.resetBtn, { backgroundColor: theme.surfaceElevated }]}
                >
                  <Text style={[styles.resetText, { color: theme.text }]}>Reset</Text>
                </Pressable>
              )}
              <Pressable
                onPress={() => {
                  hapticLight();
                  onClose();
                }}
                accessibilityRole="button"
                accessibilityLabel="Close Sort and Filter"
                style={[styles.closeBtn, { backgroundColor: theme.surfaceElevated }]}
              >
                <Ionicons name="close" size={20} color={theme.text} />
              </Pressable>
            </View>
          </View>

          <View style={styles.body}>
            <FilterOptionGroup
              label="Sort by"
              items={SORT_ITEMS}
              value={sortBy}
              theme={theme}
              onSelect={onChangeSort}
            />

            <FilterOptionGroup
              label="Captured with"
              items={CAPTURED_WITH_ITEMS}
              value={deviceType}
              equalWidth
              theme={theme}
              onSelect={onChangeDeviceType}
            />

            <FilterOptionGroup
              label="Orientation"
              items={ORIENTATION_ITEMS}
              value={orientation}
              equalWidth
              theme={theme}
              onSelect={onChangeOrientation}
            />

            <Pressable
              onPress={() => {
                hapticLight();
                onClose();
              }}
              accessibilityRole="button"
              accessibilityLabel={`Show ${safeResultCount} ${safeResultCount === 1 ? 'wallpaper' : 'wallpapers'}`}
              style={[styles.applyBtn, { backgroundColor: theme.accentBg }]}
            >
              <Text style={[styles.applyText, { color: theme.accentText }]}>
                Show {safeResultCount} {safeResultCount === 1 ? 'wallpaper' : 'wallpapers'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  backdropDismiss: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
  },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    marginBottom: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  resetBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetText: {
    fontSize: 13,
    fontWeight: '600',
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: 18,
    gap: 18,
  },
  group: {
    gap: 9,
  },
  groupLabel: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  optionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionChip: {
    minHeight: 44,
    paddingHorizontal: 13,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  optionEqual: {
    flex: 1,
  },
  optionText: {
    fontSize: 13,
    fontWeight: '600',
  },
  applyBtn: {
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  applyText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
