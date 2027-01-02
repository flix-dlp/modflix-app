import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ChevronRight, RefreshCw, Search as SearchIcon, X } from 'lucide-react-native';
import { ContinueCard } from '@/components/ContinueCard';
import { HeroSpotlight } from '@/components/HeroSpotlight';
import { MediaCard } from '@/components/MediaCard';
import { ScrimGradient } from '@/components/ScrimGradient';
import { SmartImage } from '@/components/SmartImage';
import { HomeSkeleton, SearchSkeleton } from '@/components/Skeleton';
import {
  fetchPluginCatalog,
  fetchPluginPosts,
  loadManifest,
} from '@/plugins/vegaEngine';
import type {
  PluginCatalog,
  PluginManifestEntry,
  PluginPost,
} from '@/plugins/types';
import { useAppStore } from '@/store/useAppStore';
import { radius, rgbaFromHex, useTheme } from '@/theme';

interface CatalogRow {
  key: string;
  title: string;
  filter: string;
  hero?: boolean;
  items: PluginPost[];
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * MovieBox Home Screen (AnyFilm-style built-in local engine):
 * - Loads catalog rails, hero spotlight, and genres directly from MovieBox.
 * - Zero multi-server clutter, zero remote plugin manifest, zero TMDB dependency.
 */
export default function HomeScreen() {
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const heroStyle = useAppStore((s) => s.appearance.heroStyle);

  const heroHeight =
    heroStyle === 'card'
      ? Math.min(540, Math.max(430, Math.round(height * 0.62)))
      : Math.min(600, Math.max(470, Math.round(height * 0.68)));

  const cardWidth = width >= 768 ? 148 : 126;

  const pluginSource = useAppStore((s) => s.pluginSource);
  const manifestUrl = useAppStore((s) => s.manifestUrl);
  const devProxyUrl = useAppStore((s) => s.devProxyUrl);
  const activeProviderId = useAppStore((s) => s.activeProviderId);
  const continueWatching = useAppStore((s) => s.continueWatching);
  const watchlist = useAppStore((s) => s.watchlist);

  const getEffectiveManifestUrl = useAppStore((s) => s.getEffectiveManifestUrl);
  const setActiveProviderId = useAppStore((s) => s.setActiveProviderId);
  const setManifestEntries = useAppStore((s) => s.setManifestEntries);
  const toggleWatchlist = useAppStore((s) => s.toggleWatchlist);
  const removeProgress = useAppStore((s) => s.removeProgress);

  const [activeEntry, setActiveEntry] = useState<PluginManifestEntry | null>(null);
  const [genres, setGenres] = useState<PluginCatalog[]>([]);
  const [rows, setRows] = useState<CatalogRow[]>([]);
  const [activeGenre, setActiveGenre] = useState<string>('All');
  const [genreItems, setGenreItems] = useState<PluginPost[]>([]);
  const [genreLoading, setGenreLoading] = useState(false);
  const [heroIdx, setHeroIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedRow, setExpandedRow] = useState<CatalogRow | null>(null);
  const [scrolledDown, setScrolledDown] = useState(false);

  const reqSeqRef = useRef(0);

  const watchlistKeys = useMemo(
    () => new Set(watchlist.map((w) => w.key)),
    [watchlist]
  );

  const load = useCallback(
    async (force = false, overrideProviderId?: string) => {
      const seq = ++reqSeqRef.current;
      if (force) setRefreshing(true);
      else setLoading(true);
      setError(null);
      setActiveGenre('All');
      setGenreItems([]);
      setExpandedRow(null);
      setHeroIdx(0);

      try {
        const mUrl = getEffectiveManifestUrl();
        const manifest = await withTimeout(
          loadManifest(mUrl, force),
          12000,
          'Timed out loading plugin manifest. Please retry.'
        );
        if (seq !== reqSeqRef.current) return;

        setManifestEntries(manifest);
        const chosen = manifest.find((p) => p.value === 'moviebox') || manifest[0];
        if (!chosen) {
          setActiveEntry(null);
          setRows([]);
          setGenres([]);
          setError('MovieBox catalog is currently unavailable. Please retry.');
          return;
        }
        setActiveEntry(chosen);
        if (chosen.value !== activeProviderId) {
          setActiveProviderId(chosen.value);
        }

        const { catalog, genres: pluginGenres } = await withTimeout(
          fetchPluginCatalog(mUrl, chosen),
          12000,
          `${chosen.display_name} took too long to respond.`
        );
        if (seq !== reqSeqRef.current) return;
        setGenres(pluginGenres);

        const slice = catalog.slice(0, 12);
        if (!slice.length) {
          setRows([]);
          setError(`${chosen.display_name} did not expose any catalogs.`);
          return;
        }

        let hasEmitted = false;
        let firstErrMsg = '';
        const rowResults: (CatalogRow | null)[] = new Array(slice.length).fill(null);

        const rowPromises = slice.map(async (cat, idx): Promise<void> => {
          try {
            const items = await withTimeout(
              fetchPluginPosts(mUrl, chosen, cat.filter, 1),
              18000,
              `${cat.title} timed out`
            );
            if (seq !== reqSeqRef.current || items.length === 0) return;
            rowResults[idx] = {
              key: `${chosen.value}:${cat.filter}`,
              title: cat.title,
              filter: cat.filter,
              hero: cat.hero,
              items,
            };
            hasEmitted = true;
            setRows(rowResults.filter((r): r is CatalogRow => r !== null));
            setLoading(false);
          } catch (rowErr: any) {
            if (!firstErrMsg && rowErr?.message) firstErrMsg = String(rowErr.message);
          }
        });

        await Promise.allSettled(rowPromises);
        if (seq !== reqSeqRef.current) return;

        const populated = rowResults.filter((r): r is CatalogRow => r !== null);
        setRows(populated);
        if (!hasEmitted && populated.length === 0) {
          setError(
            firstErrMsg
              ? `MovieBox: ${firstErrMsg}`
              : 'No titles returned from MovieBox. Check your connection and retry.'
          );
        }
      } catch (e: any) {
        if (seq === reqSeqRef.current) {
          setError(e?.message || 'Failed to load MovieBox');
        }
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [
      getEffectiveManifestUrl,
      setManifestEntries,
      activeProviderId,
      setActiveProviderId,
      pluginSource,
      manifestUrl,
      devProxyUrl,
    ]
  );

  useEffect(() => {
    load(false);
  }, [load]);

  const heroRow = useMemo(
    () => rows.find((r) => r.hero && r.items.length > 0) || rows[0],
    [rows]
  );
  const heroItems = useMemo(() => (heroRow?.items || []).slice(0, 6), [heroRow]);

  const autoPlaying = !scrolledDown && !expandedRow && heroItems.length > 1;
  useEffect(() => {
    if (!autoPlaying) return;
    const t = setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % heroItems.length);
    }, 7500);
    return () => clearInterval(t);
  }, [autoPlaying, heroItems.length]);

  const hero = heroItems[heroIdx % Math.max(1, heroItems.length)];
  const heroKey = hero && activeEntry ? `${activeEntry.value}:${hero.link}` : '';
  const heroSaved = Boolean(hero && activeEntry && watchlistKeys.has(heroKey));

  const onSelectGenre = async (genreTitle: string, filter?: string) => {
    setActiveGenre(genreTitle);
    if (genreTitle === 'All' || !filter || !activeEntry) {
      setGenreItems([]);
      return;
    }
    const seq = reqSeqRef.current;
    setGenreLoading(true);
    try {
      const list = await fetchPluginPosts(getEffectiveManifestUrl(), activeEntry, filter, 1);
      if (seq === reqSeqRef.current) setGenreItems(list);
    } catch {
      if (seq === reqSeqRef.current) setGenreItems([]);
    } finally {
      if (seq === reqSeqRef.current) setGenreLoading(false);
    }
  };

  const openDetails = useCallback(
    (post: PluginPost) => {
      if (!activeEntry) return;
      setExpandedRow(null);
      router.push({
        pathname: '/details',
        params: {
          provider: activeEntry.value,
          link: post.link,
          title: post.title,
        },
      });
    },
    [activeEntry, router]
  );

  const handleToggleSave = useCallback(
    (post: PluginPost) => {
      if (!activeEntry) return;
      const key = `${activeEntry.value}:${post.link}`;
      toggleWatchlist({
        key,
        provider: activeEntry.value,
        link: post.link,
        title: post.title,
        image: post.image || post.background || '',
        type: post.type,
        tag: activeEntry.display_name,
      });
    },
    [activeEntry, toggleWatchlist]
  );

  const padX = 16;
  const gridGap = 10;
  const gridCols = width >= 900 ? 5 : width >= 620 ? 4 : 3;
  const gridCardW = Math.floor(
    (Math.min(width, 1200) - padX * 2 - (gridCols - 1) * gridGap - 1) / gridCols
  );

  const sheetInnerW = Math.min(width, 760);
  const sheetCols = sheetInnerW >= 560 ? 4 : 3;
  const sheetCardW = Math.floor((sheetInnerW - 32 - (sheetCols - 1) * 10 - 1) / sheetCols);
  const ambientUri = hero?.background || hero?.image;

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      {ambientUri ? (
        <View pointerEvents="none" style={[styles.ambientWrap, { height: heroHeight + 220 }]}>
          <SmartImage
            key={`amb-${ambientUri}`}
            uri={ambientUri}
            maxWidth={360}
            style={[StyleSheet.absoluteFill, { opacity: heroStyle === 'card' ? 0.36 : 0.2 }]}
            contentFit="cover"
            blurRadius={Platform.OS === 'web' ? 50 : 28}
            transition={350}
          />
          <ScrimGradient
            colors={[rgbaFromHex(theme.bg, 0.14), rgbaFromHex(theme.bg, 0.72), theme.bg]}
            offsets={[0, 0.65, 1]}
          />
        </View>
      ) : null}

      <ScrollView
        showsVerticalScrollIndicator={false}
        onScroll={(e) => {
          const down = e.nativeEvent.contentOffset.y > 100;
          if (down !== scrolledDown) setScrolledDown(down);
        }}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 104 }}
        refreshControl={
          loading ? undefined : (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => load(true)}
              tintColor={theme.accent}
              colors={[theme.accentBright]}
              progressBackgroundColor={theme.bgElevated}
              progressViewOffset={insets.top + 12}
            />
          )
        }
      >
        {loading ? (
          <HomeSkeleton heroHeight={heroHeight} cardMode={heroStyle === 'card'} />
        ) : error ? (
          <View style={[styles.errorWrap, { paddingTop: insets.top + 112 }]}>
            <View
              style={[
                styles.errorCard,
                { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
              ]}
            >
              <Text style={[styles.errorTitle, { color: theme.text }]}>
                Couldn&apos;t load MovieBox
              </Text>
              <Text style={[styles.errorText, { color: theme.textMuted }]}>{error}</Text>
              <Pressable
                style={[styles.retryBtn, { backgroundColor: theme.accent, marginTop: 8 }]}
                onPress={() => load(true)}
              >
                <RefreshCw size={14} color={theme.accentFg} />
                <Text style={[styles.retryText, { color: theme.accentFg }]}>Retry</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <HeroSpotlight
              items={heroItems}
              activeIndex={heroIdx}
              providerName="MovieBox"
              heroStyle={heroStyle}
              heroHeight={heroHeight}
              topInset={insets.top + 48}
              isSaved={heroSaved}
              autoPlaying={autoPlaying}
              onSelectIndex={setHeroIdx}
              onWatch={openDetails}
              onInfo={openDetails}
              onToggleSave={handleToggleSave}
            />

            <View style={styles.content}>
              {/* Genre Filter Pills */}
              {genres.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.genreRail}
                >
                  <Pressable
                    onPress={() => onSelectGenre('All')}
                    style={[
                      styles.genreChip,
                      {
                        backgroundColor: activeGenre === 'All' ? theme.accentSoft : 'transparent',
                        borderColor: activeGenre === 'All' ? theme.accentBorder : theme.cardBorder,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.genreText,
                        { color: activeGenre === 'All' ? theme.text : theme.textMuted },
                      ]}
                    >
                      All
                    </Text>
                  </Pressable>
                  {genres.map((g) => {
                    const active = activeGenre === g.title;
                    return (
                      <Pressable
                        key={g.filter}
                        onPress={() => onSelectGenre(g.title, g.filter)}
                        style={[
                          styles.genreChip,
                          {
                            backgroundColor: active ? theme.accentSoft : 'transparent',
                            borderColor: active ? theme.accentBorder : theme.cardBorder,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.genreText,
                            { color: active ? theme.text : theme.textMuted },
                          ]}
                        >
                          {g.title}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null}

              {activeGenre !== 'All' ? (
                <View style={styles.section}>
                  <View style={styles.sectionHead}>
                    <View style={styles.sectionTitleGroup}>
                      <Text style={[styles.sectionTitle, { color: theme.text }]}>
                        {activeGenre}
                      </Text>
                      <Text style={[styles.sectionCount, { color: theme.textMuted }]}>
                        {genreItems.length}
                      </Text>
                    </View>
                    <Pressable onPress={() => onSelectGenre('All')}>
                      <Text style={[styles.clearLink, { color: theme.textSecondary }]}>
                        Reset
                      </Text>
                    </Pressable>
                  </View>

                  {genreLoading ? (
                    <SearchSkeleton count={gridCols * 2} />
                  ) : genreItems.length === 0 ? (
                    <View
                      style={[
                        styles.errorCard,
                        {
                          marginHorizontal: padX,
                          alignSelf: 'center',
                          backgroundColor: theme.bgElevated,
                          borderColor: theme.cardBorder,
                        },
                      ]}
                    >
                      <Text style={[styles.errorTitle, { color: theme.text }]}>
                        No titles found
                      </Text>
                      <Text style={[styles.errorText, { color: theme.textMuted }]}>
                        Try another genre or reset to browse all MovieBox rows.
                      </Text>
                      <Pressable
                        style={[styles.retryBtn, { backgroundColor: theme.accent, marginTop: 4 }]}
                        onPress={() => onSelectGenre('All')}
                      >
                        <Text style={[styles.retryText, { color: theme.accentFg }]}>
                          Show All
                        </Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View style={[styles.wrapGrid, { paddingHorizontal: padX, columnGap: gridGap }]}>
                      {genreItems.map((post, idx) => (
                        <View key={`${post.link}-${idx}`} style={{ marginBottom: 18 }}>
                          <MediaCard
                            item={post}
                            width={gridCardW}
                            gap={0}
                            inLibrary={Boolean(
                              activeEntry && watchlistKeys.has(`${activeEntry.value}:${post.link}`)
                            )}
                            onPress={openDetails}
                            onToggleSave={handleToggleSave}
                          />
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              ) : (
                <>
                  {continueWatching.length > 0 ? (
                    <View style={styles.section}>
                      <View style={styles.sectionHead}>
                        <View style={styles.sectionTitleGroup}>
                          <Text style={[styles.sectionTitle, { color: theme.text }]}>
                            Continue Watching
                          </Text>
                          <Text style={[styles.sectionCount, { color: theme.textMuted }]}>
                            {continueWatching.length}
                          </Text>
                        </View>
                        <Pressable
                          hitSlop={8}
                          style={styles.seeAllBtn}
                          onPress={() => router.push('/library')}
                        >
                          <Text style={[styles.seeAllText, { color: theme.textMuted }]}>
                            Library
                          </Text>
                          <ChevronRight size={14} color={theme.textMuted} />
                        </Pressable>
                      </View>
                      <FlatList
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.rail}
                        data={continueWatching}
                        keyExtractor={(item) => item.key}
                        renderItem={({ item }) => (
                          <ContinueCard
                            item={item}
                            width={236}
                            marginRight={12}
                            onPress={(it) =>
                              router.push({
                                pathname: '/details',
                                params: {
                                  provider: it.provider,
                                  link: it.link,
                                  title: it.title,
                                },
                              })
                            }
                            onRemove={removeProgress}
                          />
                        )}
                      />
                    </View>
                  ) : null}

                  {rows.map((row, rowIndex) => {
                    const isTopTen = rowIndex === 0 && row.items.length >= 3;
                    const displayItems = isTopTen ? row.items.slice(0, 10) : row.items;
                    const displayTitle = isTopTen
                      ? `Top ${displayItems.length} Today`
                      : row.title;
                    return (
                      <View key={row.key} style={styles.section}>
                        <View style={styles.sectionHead}>
                          <Text style={[styles.sectionTitle, { color: theme.text }]}>
                            {displayTitle}
                          </Text>

                          <Pressable
                            hitSlop={8}
                            style={styles.seeAllBtn}
                            onPress={() =>
                              setExpandedRow(
                                isTopTen
                                  ? { ...row, title: displayTitle, items: displayItems }
                                  : row
                              )
                            }
                          >
                            <Text style={[styles.seeAllText, { color: theme.textMuted }]}>
                              See All
                            </Text>
                            <ChevronRight size={14} color={theme.textMuted} />
                          </Pressable>
                        </View>

                        <FlatList
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={[styles.rail, isTopTen && { paddingLeft: 18 }]}
                          data={displayItems}
                          keyExtractor={(item, idx) => `${row.key}-${item.link}-${idx}`}
                          renderItem={({ item, index }) => (
                            <MediaCard
                              item={item}
                              width={cardWidth}
                              rank={isTopTen ? index + 1 : undefined}
                              gap={isTopTen ? 10 : 11}
                              inLibrary={Boolean(
                                activeEntry && watchlistKeys.has(`${activeEntry.value}:${item.link}`)
                              )}
                              onPress={openDetails}
                              onToggleSave={handleToggleSave}
                            />
                          )}
                        />
                      </View>
                    );
                  })}

                  <View style={styles.homeFooter}>
                    <View style={[styles.footerDot, { backgroundColor: theme.emerald }]} />
                    <Text style={[styles.homeFooterText, { color: theme.textSubtle }]}>
                      ModFlix · Powered by MovieBox
                    </Text>
                  </View>
                </>
              )}
            </View>
          </>
        )}
      </ScrollView>

      {/* Floating Top Bar */}
      <View
        pointerEvents="box-none"
        style={[
          styles.topBar,
          {
            paddingTop: Math.max(insets.top, 10) + 6,
            backgroundColor: scrolledDown ? rgbaFromHex(theme.bg, 0.88) : 'transparent',
            borderBottomColor: scrolledDown ? theme.cardBorder : 'transparent',
          },
          scrolledDown && Platform.OS === 'web'
            ? ({ backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' } as any)
            : null,
        ]}
      >
        <View style={styles.brandRow}>
          <Text style={styles.brandText}>ModFlix</Text>
          <View style={styles.sourcePill}>
            <View style={[styles.sourceDot, { backgroundColor: theme.emerald }]} />
            <Text style={styles.sourcePillText}>MovieBox</Text>
          </View>
        </View>
        <View style={styles.topActions}>
          {Platform.OS === 'web' ? (
            <Pressable
              accessibilityLabel="Refresh MovieBox catalog"
              hitSlop={8}
              style={({ pressed }) => [
                styles.topIconBtn,
                pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
                ({ backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)', cursor: 'pointer' } as any),
              ]}
              onPress={() => load(true)}
            >
              <RefreshCw size={15} color="#FFFFFF" />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityLabel="Search MovieBox"
            hitSlop={8}
            style={({ pressed }) => [
              styles.topIconBtn,
              pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
              Platform.OS === 'web'
                ? ({ backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)', cursor: 'pointer' } as any)
                : null,
            ]}
            onPress={() => router.push('/search')}
          >
            <SearchIcon size={17} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      <Modal
        visible={Boolean(expandedRow)}
        transparent
        animationType="slide"
        onRequestClose={() => setExpandedRow(null)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setExpandedRow(null)}>
          <Pressable
            style={[
              styles.sheetCard,
              {
                backgroundColor: theme.bgElevated,
                borderColor: theme.cardBorderStrong,
                paddingBottom: Math.max(insets.bottom, 16) + 12,
              },
            ]}
            onPress={(e) => e.stopPropagation?.()}
          >
            <View style={styles.grabHandle} />
            <View style={styles.sheetHeader}>
              <View>
                <Text style={[styles.sheetTitle, { color: theme.text }]}>
                  {expandedRow?.title}
                </Text>
                <Text style={[styles.sheetSub, { color: theme.textMuted }]}>
                  {expandedRow?.items.length || 0} titles
                </Text>
              </View>
              <Pressable style={styles.closeBtn} onPress={() => setExpandedRow(null)}>
                <X size={17} color="#FFF" />
              </Pressable>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetGrid}>
              {(expandedRow?.items || []).map((post, idx) => (
                <View key={`ex-${post.link}-${idx}`} style={{ marginBottom: 16 }}>
                  <MediaCard
                    item={post}
                    width={sheetCardW}
                    gap={0}
                    inLibrary={Boolean(
                      activeEntry && watchlistKeys.has(`${activeEntry.value}:${post.link}`)
                    )}
                    onPress={openDetails}
                    onToggleSave={handleToggleSave}
                  />
                </View>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  ambientWrap: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  brandText: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -0.6,
    textShadowColor: 'rgba(0,0,0,0.65)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 10,
  },
  sourcePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.48)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  sourceDot: { width: 6, height: 6, borderRadius: 3 },
  sourcePillText: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  topIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.48)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { width: '100%', maxWidth: 1200, alignSelf: 'center', paddingTop: 12 },
  genreRail: { paddingHorizontal: 16, paddingTop: 2, paddingBottom: 20, gap: 7 },
  genreChip: { paddingHorizontal: 13, paddingVertical: 6.5, borderRadius: radius.pill, borderWidth: 1 },
  genreText: { fontSize: 12, fontWeight: '700' },
  section: { marginBottom: 26 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  sectionTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { fontSize: 18.5, fontWeight: '800', letterSpacing: -0.35 },
  sectionCount: { fontSize: 12, fontWeight: '600' },
  clearLink: { fontSize: 12.5, fontWeight: '700' },
  seeAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 1 },
  seeAllText: { fontSize: 12.5, fontWeight: '600' },
  rail: { paddingHorizontal: 16, paddingVertical: 2 },
  wrapGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  errorWrap: { paddingHorizontal: 18, alignItems: 'center' },
  errorCard: {
    width: '100%',
    maxWidth: 420,
    padding: 26,
    borderRadius: radius.xl,
    borderWidth: 1,
    alignItems: 'center',
    gap: 10,
  },
  errorTitle: { fontSize: 17, fontWeight: '800', textAlign: 'center' },
  errorText: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: radius.pill,
  },
  retryText: { fontSize: 13.5, fontWeight: '800' },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.74)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheetCard: {
    width: '100%',
    maxWidth: 760,
    maxHeight: '86%',
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  grabHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.22)',
    alignSelf: 'center',
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  sheetTitle: { fontSize: 19, fontWeight: '800', letterSpacing: -0.3 },
  sheetSub: { fontSize: 12, marginTop: 2 },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetGrid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, paddingBottom: 12 },
  homeFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingTop: 4,
    paddingBottom: 10,
  },
  footerDot: { width: 5, height: 5, borderRadius: 2.5, opacity: 0.85 },
  homeFooterText: { fontSize: 11.5, fontWeight: '600', letterSpacing: 0.25 },
});
