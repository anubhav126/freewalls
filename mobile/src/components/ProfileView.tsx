import React, { useMemo } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import type { User } from 'firebase/auth';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as AppleAuthentication from 'expo-apple-authentication';
import { Ionicons } from '@expo/vector-icons';
import type { AppTheme } from '../theme';
import type { ThemePreference, WallpaperItem } from '../types/wallpaper';
import { formatFileSize } from '../utils/wallpaperFilters';
import {
  hapticLight,
  hapticSelection,
  hapticWarning,
} from '../utils/haptics';
import { WallpaperCard } from './WallpaperCard';
import { BrandLogo } from './BrandLogo';

interface ProfileViewProps {
  user: User | null;
  authLoading: boolean;
  appleAvailable: boolean;
  myUploads: WallpaperItem[];
  favoriteIds: ReadonlySet<string>;
  pullRefreshing: boolean;
  headerOffset: number;
  theme: AppTheme;
  themePreference: ThemePreference;
  hapticsEnabled: boolean;
  onPullRefresh: () => void;
  onSignIn: () => void;
  onSignInApple: () => void;
  onSignOut: () => void;
  onOpenUpload: () => void;
  onSelectWallpaper: (wallpaper: WallpaperItem) => void;
  onToggleFavorite: (wallpaper: WallpaperItem) => void;
  onChangeThemePreference: (pref: ThemePreference) => void;
  onToggleHaptics: (enabled: boolean) => void;
  onClearGuestFavorites: () => void;
  onShowToast: (message: string) => void;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}

function formatDateLabel(raw?: string): string {
  if (!raw) return '—';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed);
}

function truncateUid(uid: string): string {
  if (uid.length <= 14) return uid;
  return `${uid.slice(0, 6)}…${uid.slice(-6)}`;
}

export function ProfileView({
  user,
  authLoading,
  appleAvailable,
  myUploads,
  favoriteIds,
  pullRefreshing,
  headerOffset,
  theme,
  themePreference,
  hapticsEnabled,
  onPullRefresh,
  onSignIn,
  onSignInApple,
  onSignOut,
  onOpenUpload,
  onSelectWallpaper,
  onToggleFavorite,
  onChangeThemePreference,
  onToggleHaptics,
  onClearGuestFavorites,
  onShowToast,
  onScroll,
}: ProfileViewProps) {
  const insets = useSafeAreaInsets();

  const stats = useMemo(() => {
    let publishedCount = 0;
    let totalLikes = 0;
    let totalDownloads = 0;
    let totalBytes = 0;
    const gearCounts = new Map<string, number>();

    for (const item of myUploads) {
      if (item.status !== 'processing' && item.status !== 'failed') {
        publishedCount += 1;
      }
      totalLikes += item.favoritesCount;
      totalDownloads += item.downloadsCount;
      totalBytes += item.fileSizeBytes;
      if (item.deviceModel) {
        gearCounts.set(item.deviceModel, (gearCounts.get(item.deviceModel) ?? 0) + 1);
      }
    }

    let topGear: string | null = null;
    let topCount = 0;
    for (const [model, count] of gearCounts.entries()) {
      if (count > topCount) {
        topCount = count;
        topGear = model;
      }
    }

    return {
      uploadsCount: publishedCount,
      totalLikes,
      totalDownloads,
      totalBytes,
      topGear,
    };
  }, [myUploads]);

  const displayName = user?.displayName?.trim() || 'Photographer';
  const initials = displayName.charAt(0).toUpperCase();

  const handleConfirmSignOut = () => {
    hapticWarning();
    Alert.alert('Sign Out', 'Sign out of your Free Walls account?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => onSignOut(),
      },
    ]);
  };

  const handleConfirmClearGuestFavs = () => {
    hapticWarning();
    Alert.alert(
      'Clear Local Favorites',
      `Remove all ${favoriteIds.size} saved local favorites from this device?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => onClearGuestFavorites(),
        },
      ],
    );
  };

  const handleShareApp = async () => {
    hapticLight();
    try {
      await Share.share({
        message: 'Check out Free Walls — full-resolution wallpapers with real camera EXIF metadata: https://freewalls.vercel.app',
        url: 'https://freewalls.vercel.app',
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleOpenExternal = async (url: string, fallbackLabel: string) => {
    hapticLight();
    try {
      await Linking.openURL(url);
    } catch {
      onShowToast(`Could not open ${fallbackLabel}`);
    }
  };

  const uploadRows = useMemo(() => {
    const rows: WallpaperItem[][] = [];
    for (let i = 0; i < myUploads.length; i += 2) {
      rows.push(myUploads.slice(i, i + 2));
    }
    return rows;
  }, [myUploads]);

  return (
    <ScrollView
      contentContainerStyle={[
        styles.scrollContent,
        {
          paddingTop: 16 + headerOffset,
          paddingBottom: 96 + Math.max(insets.bottom, 12),
        },
      ]}
      showsVerticalScrollIndicator={false}
      contentInsetAdjustmentBehavior="never"
      automaticallyAdjustContentInsets={false}
      onScroll={onScroll}
      scrollEventThrottle={16}
      refreshControl={
        <RefreshControl
          refreshing={pullRefreshing}
          onRefresh={onPullRefresh}
          progressViewOffset={headerOffset}
          tintColor={theme.text}
        />
      }
    >
      {/* Account Hero Card */}
      <View
        style={[
          styles.heroCard,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        {user ? (
          <>
            <View style={styles.heroTopRow}>
              {user.photoURL ? (
                <Image source={{ uri: user.photoURL }} style={styles.avatarImage} />
              ) : (
                <View style={[styles.avatarFallback, { backgroundColor: theme.accentBg }]}>
                  <Text style={[styles.avatarInitial, { color: theme.accentText }]}>{initials}</Text>
                </View>
              )}

              <View style={styles.heroIdentity}>
                <View style={styles.nameBadgeRow}>
                  <Text numberOfLines={1} style={[styles.heroName, { color: theme.text }]}>
                    {displayName}
                  </Text>
                  <View style={[styles.verifiedPill, { backgroundColor: theme.successBg }]}>
                    <Ionicons name="checkmark-circle" size={11} color={theme.success} />
                    <Text style={[styles.verifiedText, { color: theme.success }]}>Synced</Text>
                  </View>
                </View>

                <Text numberOfLines={1} style={[styles.heroEmail, { color: theme.textMuted }]}>
                  {user.email || 'Connected Account'}
                </Text>
                <Text style={[styles.heroSub, { color: theme.textSubtle }]}>
                  Member since {formatDateLabel(user.metadata?.creationTime)}
                </Text>
              </View>
            </View>

            {stats.topGear && (
              <View style={[styles.gearStrip, { backgroundColor: theme.surfaceElevated }]}>
                <Ionicons name="aperture-outline" size={14} color={theme.textMuted} />
                <Text numberOfLines={1} style={[styles.gearStripText, { color: theme.textMuted }]}>
                  Primary gear: <Text style={{ color: theme.text, fontWeight: '600' }}>{stats.topGear}</Text>
                  {stats.totalBytes > 0 ? ` · ${formatFileSize(stats.totalBytes)} shared` : ''}
                </Text>
              </View>
            )}
          </>
        ) : (
          <View style={styles.guestHero}>
            <View style={styles.guestHeader}>
              <View style={[styles.avatarFallback, { backgroundColor: theme.surfaceElevated }]}>
                <Ionicons name="person-outline" size={24} color={theme.textMuted} />
              </View>
              <View style={styles.heroIdentity}>
                <Text style={[styles.heroName, { color: theme.text }]}>Guest Photographer</Text>
                <Text style={[styles.heroEmail, { color: theme.textMuted }]}>
                  Sign in to sync favorites across iPhone &amp; web and publish full-resolution wallpapers.
                </Text>
              </View>
            </View>

            <View style={styles.authButtonsStack}>
              {appleAvailable && (
                <AppleAuthentication.AppleAuthenticationButton
                  buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
                  buttonStyle={
                    theme.isDark
                      ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
                      : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK
                  }
                  cornerRadius={12}
                  style={styles.appleBtn}
                  onPress={onSignInApple}
                />
              )}

              <Pressable
                onPress={() => {
                  hapticLight();
                  onSignIn();
                }}
                disabled={authLoading}
                accessibilityRole="button"
                accessibilityLabel="Continue with Google"
                style={[styles.googleBtn, { backgroundColor: theme.accentBg }]}
              >
                {authLoading ? (
                  <ActivityIndicator size="small" color={theme.accentText} />
                ) : (
                  <Ionicons name="logo-google" size={16} color={theme.accentText} />
                )}
                <Text style={[styles.googleBtnText, { color: theme.accentText }]}>
                  {authLoading ? 'Signing in...' : 'Continue with Google'}
                </Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>

      {/* Stats & My Uploads (hidden for guests) */}
      {user && (
        <>
          <View style={styles.statsGrid}>
            <StatTile
              icon="images-outline"
              label="Published"
              value={String(stats.uploadsCount)}
              theme={theme}
            />
            <StatTile
              icon="heart-outline"
              label="Favorites"
              value={String(stats.totalLikes)}
              theme={theme}
            />
            <StatTile
              icon="arrow-down-outline"
              label="Downloads"
              value={String(stats.totalDownloads)}
              theme={theme}
            />
            <StatTile
              icon="heart"
              label="My Favorites"
              value={String(favoriteIds.size)}
              theme={theme}
            />
          </View>

          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                My Uploads ({myUploads.length})
              </Text>
              <Pressable
                onPress={() => {
                  hapticLight();
                  onOpenUpload();
                }}
                style={[styles.sectionActionBtn, { backgroundColor: theme.surfaceElevated }]}
              >
                <Ionicons name="add" size={14} color={theme.text} />
                <Text style={[styles.sectionActionText, { color: theme.text }]}>Upload</Text>
              </Pressable>
            </View>

            {myUploads.length > 0 ? (
              <View style={styles.uploadsGrid}>
                {uploadRows.map((row) => (
                  <View key={row.map((r) => r.id).join('-')} style={styles.uploadsRow}>
                    {row.map((item) => (
                      <WallpaperCard
                        key={item.id}
                        wallpaper={item}
                        isFavorited={favoriteIds.has(item.id)}
                        theme={theme}
                        onPress={() => onSelectWallpaper(item)}
                        onToggleFavorite={() => onToggleFavorite(item)}
                      />
                    ))}
                    {row.length === 1 && <View style={{ flex: 1 }} />}
                  </View>
                ))}
              </View>
            ) : (
              <View
                style={[
                  styles.emptyUploadsCard,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <Ionicons name="camera-outline" size={26} color={theme.textSubtle} />
                <Text style={[styles.emptyUploadsTitle, { color: theme.text }]}>
                  No wallpapers published yet
                </Text>
                <Text style={[styles.emptyUploadsSub, { color: theme.textSubtle }]}>
                  Share a full-resolution shot from your iPhone or camera with automatic EXIF metadata.
                </Text>
                <Pressable
                  onPress={() => {
                    hapticLight();
                    onOpenUpload();
                  }}
                  style={[styles.emptyUploadCta, { backgroundColor: theme.accentBg }]}
                >
                  <Text style={[styles.emptyUploadCtaText, { color: theme.accentText }]}>
                    Upload First Shot
                  </Text>
                </Pressable>
              </View>
            )}
          </View>
        </>
      )}

      {/* Account Details (when signed in) */}
      {user && (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Account Details</Text>
          <View
            style={[
              styles.groupedCard,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <DetailRow label="Name" value={displayName} theme={theme} />
            <DetailRow label="Email" value={user.email || 'Connected Account'} theme={theme} />
            <DetailRow
              label="Account ID"
              value={truncateUid(user.uid)}
              mono
              theme={theme}
              onPress={() => {
                hapticLight();
                onShowToast(`UID: ${user.uid}`);
              }}
            />
            <DetailRow
              label="Last Sign-In"
              value={formatDateLabel(user.metadata?.lastSignInTime)}
              theme={theme}
            />
            <DetailRow label="Database" value="Cloud Firestore · Live" theme={theme} />
            <DetailRow label="Media Storage" value="Vercel Blob · Original Quality" isLast theme={theme} />
          </View>
        </View>
      )}

      {/* Preferences */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: theme.text }]}>Preferences</Text>
        <View
          style={[
            styles.groupedCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <View style={[styles.prefBlockRow, { borderBottomColor: theme.border }]}>
            <View style={styles.prefLabelWrap}>
              <Ionicons name="contrast-outline" size={18} color={theme.textMuted} />
              <Text style={[styles.rowLabel, { color: theme.text }]}>Appearance</Text>
            </View>
            <View style={[styles.segmentWrap, { backgroundColor: theme.surfaceElevated }]}>
              {(['system', 'light', 'dark'] as const).map((mode) => {
                const active = themePreference === mode;
                return (
                  <Pressable
                    key={mode}
                    onPress={() => {
                      if (mode !== themePreference) {
                        hapticSelection();
                        onChangeThemePreference(mode);
                      }
                    }}
                    style={[
                      styles.segmentItem,
                      active && { backgroundColor: theme.surface },
                    ]}
                  >
                    <Text
                      style={[
                        styles.segmentText,
                        { color: active ? theme.text : theme.textSubtle },
                      ]}
                    >
                      {mode === 'system' ? 'Auto' : mode === 'light' ? 'Light' : 'Dark'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View
            style={[
              styles.prefRow,
              {
                borderBottomColor: theme.border,
                borderBottomWidth: !user && favoriteIds.size > 0 ? StyleSheet.hairlineWidth : 0,
              },
            ]}
          >
            <View style={styles.prefLabelWrap}>
              <Ionicons name="pulse-outline" size={18} color={theme.textMuted} />
              <View>
                <Text style={[styles.rowLabel, { color: theme.text }]}>Haptic Feedback</Text>
                <Text style={[styles.rowSub, { color: theme.textSubtle }]}>
                  Tactile response on taps, saves, and filters
                </Text>
              </View>
            </View>
            <Switch
              value={hapticsEnabled}
              onValueChange={(next) => onToggleHaptics(next)}
              trackColor={{ false: theme.border, true: theme.accentBg }}
              thumbColor={theme.isDark && hapticsEnabled ? '#09090B' : '#FFFFFF'}
            />
          </View>

          {!user && favoriteIds.size > 0 && (
            <Pressable onPress={handleConfirmClearGuestFavs} style={styles.actionRow}>
              <View style={styles.prefLabelWrap}>
                <Ionicons name="trash-outline" size={18} color={theme.danger} />
                <View>
                  <Text style={[styles.rowLabel, { color: theme.danger }]}>
                    Clear Local Favorites
                  </Text>
                  <Text style={[styles.rowSub, { color: theme.textSubtle }]}>
                    {favoriteIds.size} saved on this device
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={16} color={theme.textSubtle} />
            </Pressable>
          )}
        </View>
      </View>

      {/* Free Walls & Legal Info */}
      <View style={styles.section}>
        <View style={styles.brandSectionTitleRow}>
          <BrandLogo size={24} theme={theme} />
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Free Walls</Text>
        </View>
        <View
          style={[
            styles.groupedCard,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
        >
          <Pressable
            onPress={() => void handleOpenExternal('https://freewalls.vercel.app', 'freewalls.vercel.app')}
            style={[
              styles.actionRow,
              { borderBottomColor: theme.border, borderBottomWidth: StyleSheet.hairlineWidth },
            ]}
          >
            <View style={styles.prefLabelWrap}>
              <Ionicons name="globe-outline" size={18} color={theme.textMuted} />
              <Text style={[styles.rowLabel, { color: theme.text }]}>Visit freewalls.vercel.app</Text>
            </View>
            <Ionicons name="open-outline" size={16} color={theme.textSubtle} />
          </Pressable>

          <Pressable
            onPress={() => void handleShareApp()}
            style={[
              styles.actionRow,
              { borderBottomColor: theme.border, borderBottomWidth: StyleSheet.hairlineWidth },
            ]}
          >
            <View style={styles.prefLabelWrap}>
              <Ionicons name="share-outline" size={18} color={theme.textMuted} />
              <Text style={[styles.rowLabel, { color: theme.text }]}>Share Free Walls</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={theme.textSubtle} />
          </Pressable>

          <Pressable
            onPress={() => void handleOpenExternal('https://freewalls.vercel.app/privacy', 'Privacy Policy')}
            style={[
              styles.actionRow,
              { borderBottomColor: theme.border, borderBottomWidth: StyleSheet.hairlineWidth },
            ]}
          >
            <View style={styles.prefLabelWrap}>
              <Ionicons name="shield-checkmark-outline" size={18} color={theme.textMuted} />
              <Text style={[styles.rowLabel, { color: theme.text }]}>Privacy Policy</Text>
            </View>
            <Ionicons name="open-outline" size={16} color={theme.textSubtle} />
          </Pressable>

          <Pressable
            onPress={() => void handleOpenExternal('https://freewalls.vercel.app/terms', 'Terms of Service')}
            style={[
              styles.actionRow,
              { borderBottomColor: theme.border, borderBottomWidth: StyleSheet.hairlineWidth },
            ]}
          >
            <View style={styles.prefLabelWrap}>
              <Ionicons name="document-text-outline" size={18} color={theme.textMuted} />
              <Text style={[styles.rowLabel, { color: theme.text }]}>Terms of Service</Text>
            </View>
            <Ionicons name="open-outline" size={16} color={theme.textSubtle} />
          </Pressable>

          <DetailRow label="App Version" value="1.0.0 · Expo SDK 58" isLast theme={theme} />
        </View>
      </View>

      {/* Sign Out CTA */}
      {user && (
        <Pressable
          onPress={handleConfirmSignOut}
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          style={[
            styles.signOutBtn,
            { backgroundColor: theme.dangerBg, borderColor: theme.border },
          ]}
        >
          <Ionicons name="log-out-outline" size={18} color={theme.danger} />
          <Text style={[styles.signOutText, { color: theme.danger }]}>Sign Out</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

function StatTile({
  icon,
  label,
  value,
  theme,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  theme: AppTheme;
}) {
  return (
    <View
      style={[
        styles.statTile,
        { backgroundColor: theme.surface, borderColor: theme.border },
      ]}
    >
      <Ionicons name={icon} size={16} color={theme.textSubtle} />
      <Text style={[styles.statValue, { color: theme.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: theme.textSubtle }]}>{label}</Text>
    </View>
  );
}

function DetailRow({
  label,
  value,
  mono,
  isLast,
  theme,
  onPress,
}: {
  label: string;
  value: string;
  mono?: boolean;
  isLast?: boolean;
  theme: AppTheme;
  onPress?: () => void;
}) {
  const content = (
    <View
      style={[
        styles.detailRow,
        !isLast && {
          borderBottomColor: theme.border,
          borderBottomWidth: StyleSheet.hairlineWidth,
        },
      ]}
    >
      <Text style={[styles.detailLabel, { color: theme.textSubtle }]}>{label}</Text>
      <Text
        numberOfLines={1}
        style={[
          styles.detailValue,
          { color: theme.text },
          mono && { fontVariant: ['tabular-nums'] },
        ]}
      >
        {value}
      </Text>
    </View>
  );

  if (onPress) {
    return <Pressable onPress={onPress}>{content}</Pressable>;
  }
  return content;
}

const styles = StyleSheet.create({
  scrollContent: {
    padding: 16,
    paddingBottom: 168,
    gap: 18,
  },
  heroCard: {
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 16,
    gap: 14,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarImage: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  avatarFallback: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontSize: 24,
    fontWeight: '700',
  },
  heroIdentity: {
    flex: 1,
    gap: 3,
  },
  nameBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroName: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 99,
  },
  verifiedText: {
    fontSize: 10,
    fontWeight: '700',
  },
  heroEmail: {
    fontSize: 13,
    lineHeight: 18,
  },
  heroSub: {
    fontSize: 11.5,
  },
  gearStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
  },
  gearStripText: {
    fontSize: 12,
    flex: 1,
  },
  guestHero: {
    gap: 14,
  },
  guestHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  googleBtn: {
    height: 46,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  authButtonsStack: {
    gap: 10,
  },
  appleBtn: {
    width: '100%',
    height: 46,
  },
  googleBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  statTile: {
    flex: 1,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 4,
  },
  statValue: {
    fontSize: 17,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  statLabel: {
    fontSize: 10.5,
    fontWeight: '500',
  },
  section: {
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandSectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  sectionActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
  },
  sectionActionText: {
    fontSize: 12,
    fontWeight: '600',
  },
  uploadsGrid: {
    gap: 2,
  },
  uploadsRow: {
    flexDirection: 'row',
    gap: 14,
  },
  emptyUploadsCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 26,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 7,
  },
  emptyUploadsTitle: {
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyUploadsSub: {
    fontSize: 12.5,
    textAlign: 'center',
    lineHeight: 18,
  },
  emptyUploadCta: {
    marginTop: 6,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
  },
  emptyUploadCtaText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  groupedCard: {
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  detailLabel: {
    fontSize: 13,
  },
  detailValue: {
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'right',
  },
  prefBlockRow: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  prefLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  rowLabel: {
    fontSize: 13.5,
    fontWeight: '600',
  },
  rowSub: {
    fontSize: 11.5,
    marginTop: 1,
  },
  segmentWrap: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 10,
    gap: 3,
  },
  segmentItem: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: {
    fontSize: 12,
    fontWeight: '600',
  },
  signOutBtn: {
    height: 48,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  signOutText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
