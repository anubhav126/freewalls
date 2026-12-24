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
import type { GuestFavoritesSyncStatus } from '../utils/guestFavoritesSync';
import { formatArchiveResultsCount } from '../utils/archivePagination';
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
  hasMoreArchive?: boolean;
  loadedArchiveCount?: number;
  isFavoritesTab?: boolean;
  isSignedIn?: boolean;
  favoritesSyncStatus?: GuestFavoritesSyncStatus;
  pendingGuestFavoritesCount?: number;
  favoritesSyncMessage?: string | null;
  theme: AppTheme;
  onChangeSearchQuery: (query: string) => void;
  onClearSearch: () => void;
  onOpenSortFilter: () => void;
  onSelectTag: (tag: string | null) => void;
  onResetFilters: () => void;
  onRetryFavoritesSync?: () => void;
  onSignIn?: () => void;
  onClearGuestFavorites?: () => void;
}

export function ExploreListHeader({
  searchQuery,
  selectedTag,
  popularTags,
  hasSheetFilters,
  hasActiveFilters,
  resultCount,
  hasMoreArchive = false,
  loadedArchiveCount,
  isFavoritesTab = false,
  isSignedIn = false,
  favoritesSyncStatus = 'guest',
  pendingGuestFavoritesCount = 0,
  favoritesSyncMessage = null,
  theme,
  onChangeSearchQuery,
  onClearSearch,
  onOpenSortFilter,
  onSelectTag,
  onResetFilters,
  onRetryFavoritesSync,
  onSignIn,
  onClearGuestFavorites,
}: ExploreListHeaderProps) {
  const safeResultCount = Number.isFinite(resultCount)
    ? Math.max(0, Math.floor(resultCount))
    : 0;
  const safeLoadedArchiveCount =
    typeof loadedArchiveCount === 'number' && Number.isFinite(loadedArchiveCount)
      ? Math.max(0, Math.floor(loadedArchiveCount))
      : safeResultCount;

  const formattedCount =
    hasMoreArchive && !isFavoritesTab
      ? formatArchiveResultsCount({
          resultCount: safeResultCount,
          loadedArchiveCount: safeLoadedArchiveCount,
          hasMoreArchive,
          isFiltered: hasActiveFilters,
        })
      : formatCountLabel(safeResultCount, 'wallpaper');

  const showResultsRow = hasActiveFilters || (hasMoreArchive && !isFavoritesTab);
  const needsRetry =
    isSignedIn &&
    (favoritesSyncStatus === 'offline' ||
      favoritesSyncStatus === 'partial-error' ||
      pendingGuestFavoritesCount > 0);

  return (
    <View style={styles.listHeader}>
      {/* Guest & Account Favorites Sync Policy Banner */}
      {isFavoritesTab && (
        <View
          style={[
            styles.syncCard,
            {
              backgroundColor: needsRetry ? theme.dangerBg : theme.surface,
              borderColor: theme.border,
            },
          ]}
        >
          <View style={styles.syncCardBody}>
            <View style={styles.syncHeaderRow}>
              <Ionicons
                name={
                  !isSignedIn
                    ? 'phone-portrait-outline'
                    : needsRetry
                      ? 'cloud-offline-outline'
                      : 'cloud-done-outline'
                }
                size={15}
                color={needsRetry ? theme.danger : theme.textMuted}
              />
              <Text style={[styles.syncTitle, { color: theme.text }]}>
                {!isSignedIn
                  ? 'Saved on this device'
                  : needsRetry
                    ? 'Local favorites awaiting sync'
                    : favoritesSyncStatus === 'syncing'
                      ? 'Syncing local favorites'
                      : 'Synced to your account'}
              </Text>
            </View>
            <Text style={[styles.syncCopy, { color: theme.textMuted }]}>
              {!isSignedIn
                ? 'Local favorites stay on this device and merge automatically into your account when you sign in.'
                : favoritesSyncMessage ||
                  (favoritesSyncStatus === 'syncing'
                    ? 'Merging saved favorites into your account...'
                    : 'Your favorites are backed up and synced across devices.')}
            </Text>
          </View>

          <View style={styles.syncActions}>
            {!isSignedIn && onSignIn && (
              <Pressable
                onPress={() => {
                  hapticLight();
                  onSignIn();
                }}
                accessibilityRole="button"
                accessibilityLabel="Sign in to sync favorites"
                style={[styles.syncPrimaryBtn, { backgroundColor: theme.accentBg }]}
              >
                <Text style={[styles.syncPrimaryBtnText, { color: theme.accentText }]}>
                  Sign in to sync
                </Text>
              </Pressable>
            )}
            {!isSignedIn && safeResultCount > 0 && onClearGuestFavorites && (
              <Pressable
                onPress={() => {
                  hapticSelection();
                  onClearGuestFavorites();
                }}
                accessibilityRole="button"
                accessibilityLabel="Clear local favorites"
                style={[styles.syncSecondaryBtn, { backgroundColor: theme.surfaceElevated }]}
              >
                <Text style={[styles.syncSecondaryBtnText, { color: theme.textMuted }]}>
                  Clear local
                </Text>
              </Pressable>
            )}
            {needsRetry && onRetryFavoritesSync && (
              <Pressable
                onPress={() => {
                  hapticLight();
                  onRetryFavoritesSync();
                }}
                accessibilityRole="button"
                accessibilityLabel="Retry favorite sync"
                style={[styles.syncPrimaryBtn, { backgroundColor: theme.accentBg }]}
              >
                <Text style={[styles.syncPrimaryBtnText, { color: theme.accentText }]}>
                  Retry sync
                </Text>
              </Pressable>
            )}
          </View>
        </View>
      )}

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

      {/* Active Filter / Archive Count & Quick Reset */}
      {showResultsRow && (
        <View style={styles.resultsBar}>
          <Text style={[styles.resultsCount, { color: theme.textSubtle }]}>
            {formattedCount}
          </Text>
          {hasActiveFilters && (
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
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  listHeader: { gap: 10, marginBottom: 14 },
  syncCard: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 10,
  },
  syncCardBody: {
    gap: 3,
  },
  syncHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  syncTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  syncCopy: {
    fontSize: 12,
    lineHeight: 17,
  },
  syncActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  syncPrimaryBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
  },
  syncPrimaryBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  syncSecondaryBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
  },
  syncSecondaryBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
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
