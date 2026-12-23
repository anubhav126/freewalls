import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { AppTheme } from '../theme';
import { hapticLight, hapticSelection } from '../utils/haptics';
import { formatCountLabel } from '../utils/phase3Display';

export interface PopularTagOption {
  tag: string;
  count: number;
}

export interface ExploreListHeaderProps {
  searchQuery: string;
  selectedTag: string | null;
  popularTags: PopularTagOption[];
  hasSheetFilters: boolean;
  hasActiveFilters: boolean;
  resultCount: number;
  theme: AppTheme;
  onChangeSearchQuery: (query: string) => void;
  onClearSearch: () => void;
  onOpenSortFilter: () => void;
  onSelectTag: (tag: string | null) => void;
  onResetFilters: () => void;
}

export function ExploreListHeader({
  searchQuery,
  selectedTag,
  popularTags,
  hasSheetFilters,
  hasActiveFilters,
  resultCount,
  theme,
  onChangeSearchQuery,
  onClearSearch,
  onOpenSortFilter,
  onSelectTag,
  onResetFilters,
}: ExploreListHeaderProps) {
  const safeResultCount = Number.isFinite(resultCount)
    ? Math.max(0, Math.floor(resultCount))
    : 0;

  return (
    <View style={styles.listHeader}>
      {/* Search Bar + Sort & Filter Button */}
      <View style={styles.searchRow}>
        <View
          style={[
            styles.searchBar,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Ionicons name="search-outline" size={16} color={theme.textSubtle} />
          <TextInput
            value={searchQuery}
            onChangeText={onChangeSearchQuery}
            returnKeyType="search"
            placeholder="Search wallpapers"
            placeholderTextColor={theme.textSubtle}
            accessibilityLabel="Search wallpapers"
            style={[styles.searchInput, { color: theme.text }]}
          />
          {searchQuery.length > 0 && (
            <Pressable
              onPress={() => {
                hapticSelection();
                onClearSearch();
              }}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              style={styles.searchClearBtn}
            >
              <Ionicons name="close-circle" size={18} color={theme.textSubtle} />
            </Pressable>
          )}
        </View>

        <Pressable
          onPress={() => {
            hapticLight();
            onOpenSortFilter();
          }}
          accessibilityRole="button"
          accessibilityLabel="Sort and filter"
          accessibilityState={{ selected: hasSheetFilters }}
          style={[
            styles.sortFilterBtn,
            {
              backgroundColor: hasSheetFilters ? theme.accentBg : theme.surface,
              borderColor: hasSheetFilters ? theme.accentBg : theme.border,
            },
          ]}
        >
          <Ionicons
            name="options-outline"
            size={18}
            color={hasSheetFilters ? theme.accentText : theme.text}
          />
        </Pressable>
      </View>

      {/* Popular Tag Filters (only chip row) */}
      {popularTags.length > 0 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.filterRow}
        >
          <Pressable
            onPress={() => {
              if (selectedTag !== null) {
                hapticSelection();
                onSelectTag(null);
              }
            }}
            accessibilityRole="button"
            accessibilityLabel="All tags"
            accessibilityState={{ selected: selectedTag === null }}
            hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
            style={[
              styles.tagChip,
              {
                backgroundColor:
                  selectedTag === null ? theme.accentBg : theme.surfaceElevated,
              },
            ]}
          >
            <Text
              style={[
                styles.tagChipText,
                { color: selectedTag === null ? theme.accentText : theme.textMuted },
              ]}
            >
              All tags
            </Text>
          </Pressable>
          {popularTags.map(({ tag }) => {
            if (!tag.trim()) return null;
            const active = selectedTag === tag;
            return (
              <Pressable
                key={tag}
                onPress={() => {
                  hapticSelection();
                  onSelectTag(active ? null : tag);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Filter by ${tag}`}
                accessibilityState={{ selected: active }}
                hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
                style={[
                  styles.tagChip,
                  { backgroundColor: active ? theme.accentBg : theme.surfaceElevated },
                ]}
              >
                <Text
                  style={[
                    styles.tagChipText,
                    { color: active ? theme.accentText : theme.textMuted },
                  ]}
                >
                  {tag}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {/* Active Filter Count & Quick Reset */}
      {hasActiveFilters && (
        <View style={styles.resultsBar}>
          <Text style={[styles.resultsCount, { color: theme.textSubtle }]}>
            {formatCountLabel(safeResultCount, 'wallpaper')}
          </Text>
          <Pressable
            onPress={() => {
              hapticSelection();
              onResetFilters();
            }}
            accessibilityRole="button"
            accessibilityLabel="Reset filters"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={[styles.clearFiltersBtn, { backgroundColor: theme.surfaceElevated }]}
          >
            <Ionicons name="refresh-outline" size={12} color={theme.textMuted} />
            <Text style={[styles.clearFiltersText, { color: theme.textMuted }]}>Reset</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  listHeader: { gap: 10, marginBottom: 14 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 44,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 12,
  },
  searchInput: { flex: 1, fontSize: 14 },
  searchClearBtn: {
    width: 44,
    height: 44,
    marginRight: -10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sortFilterBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterRow: { gap: 8, paddingVertical: 2, alignItems: 'center' },
  tagChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  tagChipText: { fontSize: 12, fontWeight: '500' },
  resultsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  resultsCount: { fontSize: 12, fontWeight: '500' },
  clearFiltersBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  clearFiltersText: { fontSize: 11.5, fontWeight: '600' },
});
