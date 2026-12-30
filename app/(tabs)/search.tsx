import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Check,
  ChevronDown,
  Clock,
  RefreshCw,
  Search as SearchIcon,
  X,
} from 'lucide-react-native';
import { MediaCard } from '@/components/MediaCard';
import { SearchSkeleton } from '@/components/Skeleton';
import {
  fetchPluginCatalog,
  fetchPluginPosts,
  loadManifest,
  searchPluginPosts,
} from '@/plugins/vegaEngine';
import type {
  PluginCatalog,
  PluginManifestEntry,
  PluginPost,
} from '@/plugins/types';
import { useAppStore } from '@/store/useAppStore';
import { radius, rgbaFromHex, useTheme } from '@/theme';

type SheetKind = 'plugin' | 'catalog' | 'genre' | null;

interface SearchResultItem {
  providerId: string;
  providerName: string;
  post: PluginPost;
}

/**
 * Built-in Local Engine Search & Discover Screen:
 * - Discover browses catalogs & genres from Server 1 or Server 2.
 * - Search queries enabled servers simultaneously and surfaces real errors if any server fails.
 */
export default function SearchScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ q?: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const padX = 16;
  const maxW = 1000;
  const innerW = Math.min(width, maxW);

  const pluginSource = useAppStore((s) => s.pluginSource);
  const manifestUrl = useAppStore((s) => s.manifestUrl);
  const devProxyUrl = useAppStore((s) => s.devProxyUrl);
  const activeProviderId = useAppStore((s) => s.activeProviderId);
  const disabledProviderIds = useAppStore((s) => s.disabledProviderIds);
  const watchlist = useAppStore((s) => s.watchlist);
  const toggleWatchlist = useAppStore((s) => s.toggleWatchlist);
  const recentSearches = useAppStore((s) => s.recentSearches);
  const addRecentSearch = useAppStore((s) => s.addRecentSearch);
  const removeRecentSearch = useAppStore((s) => s.removeRecentSearch);
  const clearRecentSearches = useAppStore((s) => s.clearRecentSearches);
  const getEffectiveManifestUrl = useAppStore((s) => s.getEffectiveManifestUrl);

  const [enabledPlugins, setEnabledPlugins] = useState<PluginManifestEntry[]>([]);
  const [discoverPluginId, setDiscoverPluginId] = useState<string>(activeProviderId);
  const [catalogOptions, setCatalogOptions] = useState<PluginCatalog[]>([]);
  const [genreOptions, setGenreOptions] = useState<PluginCatalog[]>([]);
  const [discoverCatalogFilter, setDiscoverCatalogFilter] = useState<string>('');
  const [selectedGenre, setSelectedGenre] = useState<string>('All');
  const [activeSheet, setActiveSheet] = useState<SheetKind>(null);

  const [query, setQuery] = useState(typeof params.q === 'string' ? params.q : '');
  const [focused, setFocused] = useState(false);
  const [discoverInFocus, setDiscoverInFocus] = useState(false);
  const [searchScope, setSearchScope] = useState<string>('all');

  const [discoverItems, setDiscoverItems] = useState<PluginPost[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchStatuses, setSearchStatuses] = useState<
    { id: string; name: string; state: 'searching' | 'done' | 'error'; count: number; error?: string }[]
  >([]);
  const searchAbortRef = useRef<AbortController | null>(null);

  const watchlistKeys = useMemo(() => new Set(watchlist.map((w) => w.key)), [watchlist]);

  useEffect(() => {
    if (typeof params.q === 'string' && params.q.trim()) setQuery(params.q.trim());
  }, [params.q]);

  // Load enabled Vega plugins
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const mUrl = getEffectiveManifestUrl();
        const manifest = await loadManifest(mUrl);
        if (cancelled) return;
        const enabled = manifest.filter((p) => !disabledProviderIds.includes(p.value));
        setEnabledPlugins(enabled);
        setDiscoverPluginId((prev) =>
          enabled.some((p) => p.value === prev)
            ? prev
            : enabled.find((p) => p.value === activeProviderId)?.value || enabled[0]?.value || ''
        );
      } catch (e: any) {
        if (!cancelled) {
          setEnabledPlugins([]);
          setDiscoverError(e?.message || 'Could not load servers');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getEffectiveManifestUrl, disabledProviderIds, activeProviderId, pluginSource, manifestUrl, devProxyUrl]);

  const discoverEntry = useMemo(
    () => enabledPlugins.find((p) => p.value === discoverPluginId) || enabledPlugins[0] || null,
    [enabledPlugins, discoverPluginId]
  );

  // Load selected plugin's catalog & genres
  useEffect(() => {
    if (!discoverEntry) {
      setCatalogOptions([]);
      setGenreOptions([]);
      setDiscoverCatalogFilter('');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const { catalog, genres } = await fetchPluginCatalog(
          getEffectiveManifestUrl(),
          discoverEntry
        );
        if (cancelled) return;
        setCatalogOptions(catalog);
        setGenreOptions(genres);
        setSelectedGenre('All');
        setDiscoverCatalogFilter(catalog[0]?.filter || '');
      } catch {
        if (!cancelled) {
          setCatalogOptions([]);
          setGenreOptions([]);
          setDiscoverCatalogFilter('');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [discoverEntry, getEffectiveManifestUrl]);

  // Fetch Discover posts from the selected Vega plugin
  useEffect(() => {
    if (!discoverEntry) return;
    const activeFilter =
      selectedGenre !== 'All'
        ? genreOptions.find((g) => g.title === selectedGenre)?.filter || discoverCatalogFilter
        : discoverCatalogFilter;
    if (!activeFilter) return;

    let cancelled = false;
    (async () => {
      setDiscoverLoading(true);
      setDiscoverError(null);
      try {
        const list = await fetchPluginPosts(
          getEffectiveManifestUrl(),
          discoverEntry,
          activeFilter,
          1
        );
        if (!cancelled) setDiscoverItems(list);
      } catch (e: any) {
        if (!cancelled) {
          setDiscoverItems([]);
          setDiscoverError(e?.message || `Could not load ${discoverEntry.display_name}`);
        }
      } finally {
        if (!cancelled) setDiscoverLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    discoverEntry,
    discoverCatalogFilter,
    selectedGenre,
    genreOptions,
    getEffectiveManifestUrl,
    refreshTick,
  ]);

  // Live parallel search across ALL enabled Vega plugins
  useEffect(() => {
    const q = query.trim();
    searchAbortRef.current?.abort();
    if (q.length < 2) {
      setResults([]);
      setSearchStatuses([]);
      setSearching(false);
      return;
    }

    const targets =
      searchScope === 'all'
        ? enabledPlugins
        : enabledPlugins.filter((p) => p.value === searchScope);
    if (!targets.length) {
      setResults([]);
      setSearchStatuses([]);
      setSearching(false);
      return;
    }

    const ctrl = new AbortController();
    searchAbortRef.current = ctrl;
    setSearching(true);
    setResults([]);
    const initialStatuses = targets.map((p) => ({
      id: p.value,
      name: p.display_name,
      state: 'searching' as const,
      count: 0,
    }));
    setSearchStatuses(initialStatuses);

    const timer = setTimeout(async () => {
      const mUrl = getEffectiveManifestUrl();
      const collected: SearchResultItem[] = [];
      const liveStatuses: {
        id: string;
        name: string;
        state: 'searching' | 'done' | 'error';
        count: number;
        error?: string;
      }[] = [...initialStatuses];

      await Promise.allSettled(
        targets.map(async (plugin, idx) => {
          try {
            const posts = await searchPluginPosts(mUrl, plugin, q, 1, ctrl.signal);
            if (ctrl.signal.aborted) return;
            for (const post of posts) {
              collected.push({
                providerId: plugin.value,
                providerName: plugin.display_name,
                post,
              });
            }
            liveStatuses[idx] = {
              ...liveStatuses[idx],
              state: 'done',
              count: posts.length,
            };
          } catch (e: any) {
            if (ctrl.signal.aborted) return;
            liveStatuses[idx] = {
              ...liveStatuses[idx],
              state: 'error',
              count: 0,
              error: e?.message || 'Request failed',
            };
          }
          setResults([...collected]);
          setSearchStatuses([...liveStatuses]);
        })
      );

      if (!ctrl.signal.aborted) setSearching(false);
    }, 320);

    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, searchScope, enabledPlugins, getEffectiveManifestUrl]);

  const numColumns = innerW >= 820 ? 5 : innerW >= 600 ? 4 : 3;
  const gridGap = 10;
  const cardWidth = Math.floor(
    (innerW - padX * 2 - (numColumns - 1) * gridGap - 1) / numColumns
  );

  const openDetails = useCallback(
    (providerId: string, post: PluginPost) => {
      if (query.trim().length >= 2) addRecentSearch(query.trim());
      router.push({
        pathname: '/details',
        params: {
          provider: providerId,
          link: post.link,
          title: post.title,
        },
      });
    },
    [query, addRecentSearch, router]
  );

  const handleToggleSave = useCallback(
    (providerId: string, providerName: string, post: PluginPost) => {
      toggleWatchlist({
        key: `${providerId}:${post.link}`,
        provider: providerId,
        link: post.link,
        title: post.title,
        image: post.image || post.background || '',
        type: post.type,
        tag: providerName,
      });
    },
    [toggleWatchlist]
  );

  const isTyping = query.trim().length >= 2;
  const headerTitle = isTyping ? 'Search' : discoverInFocus ? 'Discover' : 'Search';
  const activeCatLabel =
    catalogOptions.find((c) => c.filter === discoverCatalogFilter)?.title || 'Catalog';

  const sheetData = useMemo(() => {
    if (activeSheet === 'plugin') {
      return {
        title: 'Select Server',
        selected: discoverEntry?.value || '',
        options: enabledPlugins.map((p) => ({
          key: p.value,
          label: p.display_name,
          sublabel: p.description || p.type.toUpperCase(),
        })),
        onSelect: (k: string) => {
          setDiscoverPluginId(k);
          setActiveSheet(null);
        },
      };
    }
    if (activeSheet === 'catalog') {
      return {
        title: 'Select Catalog',
        selected: discoverCatalogFilter,
        options: catalogOptions.map((c) => ({
          key: c.filter,
          label: c.title,
          sublabel: discoverEntry?.display_name,
        })),
        onSelect: (k: string) => {
          setSelectedGenre('All');
          setDiscoverCatalogFilter(k);
          setActiveSheet(null);
        },
      };
    }
    if (activeSheet === 'genre') {
      return {
        title: 'Select Genre',
        selected: selectedGenre,
        options: [
          { key: 'All', label: 'All Genres' },
          ...genreOptions.map((g) => ({ key: g.title, label: g.title })),
        ],
        onSelect: (k: string) => {
          setSelectedGenre(k);
          setActiveSheet(null);
        },
      };
    }
    return null;
  }, [
    activeSheet,
    discoverEntry,
    enabledPlugins,
    discoverCatalogFilter,
    catalogOptions,
    selectedGenre,
    genreOptions,
  ]);

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        stickyHeaderIndices={[0]}
        onScroll={(e) => {
          const past = e.nativeEvent.contentOffset.y > 76;
          if (past !== discoverInFocus) setDiscoverInFocus(past);
        }}
        scrollEventThrottle={16}
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 16) + 104,
          flexGrow: 1,
        }}
      >
        <View
          style={[
            styles.stickyHeader,
            {
              paddingTop: Math.max(insets.top, 12) + 8,
              backgroundColor: rgbaFromHex(theme.bg, 0.94),
              borderBottomColor: discoverInFocus ? theme.cardBorder : 'transparent',
            },
            Platform.OS === 'web'
              ? ({ backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' } as any)
              : null,
          ]}
        >
          <View style={[styles.inner, { maxWidth: maxW, paddingHorizontal: padX }]}>
            <Text style={[styles.screenTitle, { color: theme.text }]}>{headerTitle}</Text>
            <View
              style={[
                styles.searchBar,
                {
                  backgroundColor: focused ? theme.cardHover : theme.bgElevated,
                  borderColor: focused ? theme.accentBorder : theme.cardBorderStrong,
                },
              ]}
            >
              <SearchIcon size={18} color={focused ? theme.text : theme.textMuted} />
              <TextInput
                style={[styles.input, { color: theme.text }]}
                value={query}
                onChangeText={setQuery}
                onFocus={() => setFocused(true)}
                onBlur={() => setFocused(false)}
                onSubmitEditing={() => {
                  if (query.trim().length >= 2) addRecentSearch(query.trim());
                }}
                placeholder="Search movies, series & anime…"
                placeholderTextColor={theme.textSubtle}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
              />
              {query.length > 0 ? (
                <Pressable hitSlop={8} style={styles.clearBtn} onPress={() => setQuery('')}>
                  <X size={13} color={theme.textSecondary} />
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>

        <View style={[styles.inner, { maxWidth: maxW, marginTop: 12 }]}>
          {!isTyping ? (
            <View style={styles.idleWrap}>
              {recentSearches.length > 0 ? (
                <View style={styles.sectionBlock}>
                  <View style={styles.sectionHead}>
                    <Text style={[styles.recentHeading, { color: theme.textMuted }]}>
                      Recent Searches
                    </Text>
                    <Pressable hitSlop={8} onPress={clearRecentSearches}>
                      <Text style={[styles.clearText, { color: theme.textSubtle }]}>Clear</Text>
                    </Pressable>
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.hRail}
                  >
                    {recentSearches.map((term) => (
                      <Pressable
                        key={term}
                        style={[
                          styles.recentChip,
                          { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                        ]}
                        onPress={() => setQuery(term)}
                      >
                        <Clock size={12.5} color={theme.textMuted} />
                        <Text style={[styles.chipText, { color: theme.text }]}>{term}</Text>
                        <Pressable
                          hitSlop={6}
                          onPress={(e) => {
                            e.stopPropagation?.();
                            removeRecentSearch(term);
                          }}
                        >
                          <X size={12} color={theme.textSubtle} />
                        </Pressable>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>
              ) : null}

              <View style={styles.discoverBlock}>
                <View style={styles.discoverHeaderRow}>
                  <Text style={[styles.discoverTitle, { color: theme.text }]}>Discover</Text>
                  <Text style={[styles.discoverCount, { color: theme.textMuted }]}>
                    {discoverEntry?.display_name || 'Server'}
                    {discoverItems.length ? ` · ${discoverItems.length}` : ''}
                  </Text>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.dropdownRow}
                >
                  <Pressable
                    style={[
                      styles.dropdownChip,
                      { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder },
                    ]}
                    onPress={() => setActiveSheet('plugin')}
                  >
                    <Text style={[styles.dropdownLabel, { color: theme.text }]}>
                      {discoverEntry?.display_name || 'Server'}
                    </Text>
                    <ChevronDown size={14} color={theme.textMuted} />
                  </Pressable>
                  {catalogOptions.length > 0 ? (
                    <Pressable
                      style={[
                        styles.dropdownChip,
                        { backgroundColor: theme.bgElevated, borderColor: theme.cardBorderStrong },
                      ]}
                      onPress={() => setActiveSheet('catalog')}
                    >
                      <Text style={[styles.dropdownLabel, { color: theme.textSecondary }]}>
                        {activeCatLabel}
                      </Text>
                      <ChevronDown size={14} color={theme.textMuted} />
                    </Pressable>
                  ) : null}
                  {genreOptions.length > 0 ? (
                    <Pressable
                      style={[
                        styles.dropdownChip,
                        {
                          backgroundColor:
                            selectedGenre !== 'All' ? theme.accentSoft : theme.bgElevated,
                          borderColor:
                            selectedGenre !== 'All'
                              ? theme.accentBorder
                              : theme.cardBorderStrong,
                        },
                      ]}
                      onPress={() => setActiveSheet('genre')}
                    >
                      <Text
                        style={[
                          styles.dropdownLabel,
                          { color: selectedGenre !== 'All' ? theme.text : theme.textSecondary },
                        ]}
                      >
                        {selectedGenre === 'All' ? 'All Genres' : selectedGenre}
                      </Text>
                      <ChevronDown size={14} color={theme.textMuted} />
                    </Pressable>
                  ) : null}
                </ScrollView>

                {discoverLoading ? (
                  <SearchSkeleton count={numColumns * 2} />
                ) : discoverItems.length > 0 && discoverEntry ? (
                  <View style={[styles.gridWrap, { paddingHorizontal: padX, columnGap: gridGap }]}>
                    {discoverItems.map((post, idx) => (
                      <View key={`d-${discoverEntry.value}-${post.link}-${idx}`} style={{ marginBottom: 18 }}>
                        <MediaCard
                          item={post}
                          width={cardWidth}
                          gap={0}
                          inLibrary={watchlistKeys.has(`${discoverEntry.value}:${post.link}`)}
                          onPress={(p) => openDetails(discoverEntry.value, p)}
                          onToggleSave={(p) =>
                            handleToggleSave(discoverEntry.value, discoverEntry.display_name, p)
                          }
                        />
                      </View>
                    ))}
                  </View>
                ) : (
                  <View
                    style={[
                      styles.emptyCard,
                      {
                        marginHorizontal: padX,
                        backgroundColor: theme.bgElevated,
                        borderColor: theme.cardBorder,
                      },
                    ]}
                  >
                    <Text style={[styles.emptyTitle, { color: theme.text }]}>
                      {discoverError ? 'Could not load Discover' : 'No titles found'}
                    </Text>
                    <Pressable
                      style={[styles.allBtn, { backgroundColor: theme.accent }]}
                      onPress={() => {
                        if (discoverError) setRefreshTick((t) => t + 1);
                        else setSelectedGenre('All');
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        {discoverError ? <RefreshCw size={13} color={theme.accentFg} /> : null}
                        <Text style={[styles.allBtnText, { color: theme.accentFg }]}>
                          {discoverError ? 'Retry' : 'Reset'}
                        </Text>
                      </View>
                    </Pressable>
                  </View>
                )}
              </View>
            </View>
          ) : (
            <View style={{ gap: 14 }}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.scopeRail}
              >
                <Pressable
                  style={[
                    styles.scopeChip,
                    {
                      backgroundColor: searchScope === 'all' ? theme.accent : 'transparent',
                      borderColor: searchScope === 'all' ? theme.accent : theme.cardBorderStrong,
                    },
                  ]}
                  onPress={() => setSearchScope('all')}
                >
                  <Text
                    style={[
                      styles.scopeText,
                      { color: searchScope === 'all' ? theme.accentFg : theme.textMuted },
                    ]}
                  >
                    All Servers
                  </Text>
                </Pressable>
                {enabledPlugins.map((p) => {
                  const active = searchScope === p.value;
                  return (
                    <Pressable
                      key={p.value}
                      style={[
                        styles.scopeChip,
                        {
                          backgroundColor: active ? theme.accent : 'transparent',
                          borderColor: active ? theme.accent : theme.cardBorderStrong,
                        },
                      ]}
                      onPress={() => setSearchScope(p.value)}
                    >
                      <Text
                        style={[
                          styles.scopeText,
                          { color: active ? theme.accentFg : theme.textMuted },
                        ]}
                      >
                        {p.display_name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {searchStatuses.length > 0 ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.statusRail}
                >
                  {searchStatuses.map((st) => (
                    <View
                      key={st.id}
                      style={[
                        styles.statusPill,
                        {
                          backgroundColor:
                            st.state === 'done' && st.count > 0
                              ? theme.emeraldSoft
                              : st.state === 'error'
                                ? theme.dangerSoft
                                : theme.bgElevated,
                          borderColor:
                            st.state === 'done' && st.count > 0
                              ? 'rgba(34,211,124,0.34)'
                              : theme.cardBorder,
                        },
                      ]}
                    >
                      {st.state === 'searching' ? (
                        <ActivityIndicator size={10} color={theme.accent} />
                      ) : null}
                      <Text
                        style={[
                          styles.statusText,
                          {
                            color:
                              st.state === 'done' && st.count > 0
                                ? theme.emerald
                                : st.state === 'error'
                                  ? theme.danger
                                  : theme.textMuted,
                          },
                        ]}
                      >
                        {st.name}
                        {st.state === 'done'
                          ? ` · ${st.count}`
                          : st.state === 'error'
                            ? ' · Error'
                            : ''}
                      </Text>
                    </View>
                  ))}
                </ScrollView>
              ) : null}

              {searching && results.length === 0 ? (
                <View style={styles.searchingState}>
                  <View style={styles.searchingRow}>
                    <ActivityIndicator size="small" color={theme.accent} />
                    <Text style={[styles.searchingText, { color: theme.textMuted }]}>
                      Searching servers…
                    </Text>
                  </View>
                  <SearchSkeleton count={numColumns * 2} />
                </View>
              ) : !searching && results.length === 0 ? (
                <View
                  style={[
                    styles.emptyCard,
                    {
                      marginHorizontal: padX,
                      backgroundColor: theme.bgElevated,
                      borderColor: theme.cardBorder,
                    },
                  ]}
                >
                  <Text style={[styles.emptyTitle, { color: theme.text }]}>
                    No matches for &ldquo;{query.trim()}&rdquo;
                  </Text>
                  <Text style={[styles.emptyDesc, { color: theme.textMuted }]}>
                    {searchStatuses.some((s) => s.state === 'error' && s.error)
                      ? searchStatuses
                          .filter((s) => s.state === 'error' && s.error)
                          .map((s) => `${s.name}: ${s.error}`)
                          .join('\n')
                      : searchScope === 'all'
                        ? 'Try another spelling or a shorter keyword.'
                        : `Not found on ${enabledPlugins.find((p) => p.value === searchScope)?.display_name || 'this server'}. Try searching both servers.`}
                  </Text>
                  {searchScope !== 'all' ? (
                    <Pressable
                      style={[styles.allBtn, { backgroundColor: '#FFFFFF', marginTop: 6 }]}
                      onPress={() => setSearchScope('all')}
                    >
                      <Text style={[styles.allBtnText, { color: '#0D0D0D' }]}>
                        Search All Servers
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : (
                <>
                  <Text style={[styles.resultsCount, { color: theme.textMuted, paddingHorizontal: padX }]}>
                    {results.length} results{searching ? ' (loading more…)' : ''}
                  </Text>
                  <View style={[styles.gridWrap, { paddingHorizontal: padX, columnGap: gridGap }]}>
                    {results.map((item, idx) => (
                      <View
                        key={`r-${item.providerId}-${item.post.link}-${idx}`}
                        style={{ marginBottom: 18 }}
                      >
                        <MediaCard
                          item={item.post}
                          width={cardWidth}
                          gap={0}
                          providerLabel={item.providerName}
                          inLibrary={watchlistKeys.has(`${item.providerId}:${item.post.link}`)}
                          onPress={(p) => openDetails(item.providerId, p)}
                          onToggleSave={(p) =>
                            handleToggleSave(item.providerId, item.providerName, p)
                          }
                        />
                      </View>
                    ))}
                  </View>
                </>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      <Modal
        visible={Boolean(sheetData)}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveSheet(null)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setActiveSheet(null)}>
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
              <Text style={[styles.sheetTitle, { color: theme.text }]}>{sheetData?.title}</Text>
              <Pressable style={styles.closeBtn} onPress={() => setActiveSheet(null)}>
                <X size={17} color="#FFF" />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 8 }}>
              {sheetData?.options.map((opt) => {
                const selected = sheetData.selected === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    style={[
                      styles.optionRow,
                      {
                        backgroundColor: selected ? theme.accentSoft : theme.card,
                        borderColor: selected ? theme.accentBorder : theme.cardBorder,
                      },
                    ]}
                    onPress={() => sheetData.onSelect(opt.key)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.optionTitle, { color: theme.text }]}>{opt.label}</Text>
                      {'sublabel' in opt && opt.sublabel ? (
                        <Text style={[styles.optionSub, { color: theme.textMuted }]} numberOfLines={2}>
                          {opt.sublabel}
                        </Text>
                      ) : null}
                    </View>
                    {selected ? <Check size={18} color={theme.accentBright} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inner: { width: '100%', alignSelf: 'center' },
  stickyHeader: { paddingBottom: 12, borderBottomWidth: 1 },
  screenTitle: { fontSize: 30, fontWeight: '800', letterSpacing: -0.7, marginBottom: 12 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    height: 48,
    borderRadius: 22,
    borderWidth: 1,
  },
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontWeight: '500',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  clearBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  idleWrap: { gap: 22 },
  sectionBlock: { gap: 10 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  recentHeading: { fontSize: 12, fontWeight: '700', letterSpacing: 0.4, textTransform: 'uppercase' },
  clearText: { fontSize: 12.5, fontWeight: '600' },
  hRail: { paddingHorizontal: 16, gap: 8 },
  recentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingLeft: 12,
    paddingRight: 10,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  chipText: { fontSize: 12.5, fontWeight: '600' },
  discoverBlock: { gap: 14 },
  discoverHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  discoverTitle: { fontSize: 25, fontWeight: '800', letterSpacing: -0.6 },
  discoverCount: { fontSize: 12.5, fontWeight: '600' },
  dropdownRow: { paddingHorizontal: 16, gap: 8 },
  dropdownChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  dropdownLabel: { fontSize: 12.5, fontWeight: '700' },
  scopeRail: { paddingHorizontal: 16, gap: 7 },
  scopeChip: { paddingHorizontal: 14, paddingVertical: 6.5, borderRadius: radius.pill, borderWidth: 1 },
  scopeText: { fontSize: 12, fontWeight: '700' },
  statusRail: { paddingHorizontal: 16, gap: 6 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  statusText: { fontSize: 11, fontWeight: '700' },
  searchingState: { gap: 10 },
  searchingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  searchingText: { fontSize: 12.5, fontWeight: '600' },
  resultsCount: { fontSize: 12.5, fontWeight: '600' },
  gridWrap: { flexDirection: 'row', flexWrap: 'wrap' },
  emptyCard: {
    marginTop: 8,
    padding: 28,
    borderRadius: radius.xl,
    borderWidth: 1,
    alignItems: 'center',
    gap: 10,
  },
  emptyTitle: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptyDesc: { fontSize: 13, textAlign: 'center', maxWidth: 320, lineHeight: 19 },
  allBtn: { marginTop: 4, paddingHorizontal: 20, paddingVertical: 10, borderRadius: radius.pill },
  allBtnText: { fontSize: 13, fontWeight: '800' },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.74)',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  sheetCard: {
    width: '100%',
    maxWidth: 540,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    borderWidth: 1,
    paddingHorizontal: 18,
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
    marginBottom: 14,
  },
  sheetTitle: { fontSize: 18.5, fontWeight: '800' },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  optionTitle: { fontSize: 14, fontWeight: '700' },
  optionSub: { fontSize: 11.5, marginTop: 1 },
});
