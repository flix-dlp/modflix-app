import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import {
  ArrowLeft,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cpu,
  FastForward,
  Film,
  Flame,
  HardDrive,
  Info,
  LayoutTemplate,
  Palette,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Subtitles,
  Trash2,
  Tv,
  Wifi,
  Wrench,
  X,
} from 'lucide-react-native';
import { getDevProxyBase, isWebPlatform, setDevProxyBase } from '@/plugins/http';
import { clearPluginCache, loadManifest } from '@/plugins/vegaEngine';
import type { PluginManifestEntry } from '@/plugins/types';
import { useAppStore, type PluginSourceMode } from '@/store/useAppStore';
import {
  ACCENT_PRESETS,
  providerTypeBadge,
  radius,
  rgbaFromHex,
  useTheme,
} from '@/theme';

type SettingsPageId =
  | 'root'
  | 'appearance'
  | 'layout'
  | 'plugins'
  | 'playback'
  | 'storage'
  | 'advanced'
  | 'about';

interface SearchIndexEntry {
  page: Exclude<SettingsPageId, 'root'>;
  title: string;
  description: string;
  keywords: string;
}

const SETTINGS_SEARCH_INDEX: SearchIndexEntry[] = [
  {
    page: 'appearance',
    title: 'Appearance',
    description: 'OLED true black, Obsidian theme & accent color',
    keywords: 'theme dark oled obsidian color accent white violet ocean emerald amber crimson',
  },
  {
    page: 'layout',
    title: 'Layout',
    description: 'Home hero banner style & poster badges',
    keywords: 'hero fullbleed card banner poster badge rating home',
  },
  {
    page: 'plugins',
    title: 'Vega Plugins',
    description: 'Enable/disable MovieBox & Castle VIP & pick Home source',
    keywords: 'plugin plugins vega source stream moviebox castle sync',
  },
  {
    page: 'playback',
    title: 'Playback',
    description: 'Hardware decoder, speed, subtitle delay & auto-skip',
    keywords: 'player exoplayer media3 hwdec decode speed subtitle delay skip intro audio',
  },
  {
    page: 'storage',
    title: 'Storage & Data',
    description: 'Watchlist, watch history & recent searches',
    keywords: 'clear history watchlist recent searches watched delete data storage',
  },
  {
    page: 'advanced',
    title: 'Advanced',
    description: 'Plugin source mode, remote manifest URL & cache',
    keywords: 'proxy url manifest local dev bundled remote cache ip port network',
  },
  {
    page: 'about',
    title: 'About ModFlix',
    description: 'Version info, Vega engine stack & player status',
    keywords: 'version about vega exoplayer media3 expo info',
  },
];

const HWDEC_OPTIONS = [
  { id: 'auto' as const, label: 'Auto', desc: 'Recommended hybrid decoding' },
  { id: 'mediacodec' as const, label: 'Hardware', desc: 'MediaCodec GPU decode' },
  { id: 'no' as const, label: 'Software', desc: 'CPU fallback for rare streams' },
];

const SOURCE_MODES: { id: PluginSourceMode; label: string; desc: string }[] = [
  { id: 'bundled', label: 'Built-in', desc: 'MovieBox & Castle VIP built into the app' },
  { id: 'remote', label: 'Remote URL', desc: 'Optional custom Vega manifest.json URL' },
  { id: 'local', label: 'Local Dev', desc: 'Load bundles from dev-proxy.js' },
];

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];

function pluginIcon(entry: PluginManifestEntry, color: string) {
  if (entry.type === 'anime') return <Sparkles size={16} color={color} />;
  if (entry.type === 'india') return <Flame size={16} color={color} />;
  if (entry.value === 'net77') return <Tv size={16} color={color} />;
  return <Film size={16} color={color} />;
}

/**
 * ModFlix Settings Screen (Pure Vega Plugin Engine):
 * - Look & Feel -> Appearance, Layout
 * - Watch & Sources -> Vega Plugins, Playback
 * - System -> Storage & Data, Advanced, About
 */
export default function SettingsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  const pluginSource = useAppStore((s) => s.pluginSource);
  const manifestUrl = useAppStore((s) => s.manifestUrl);
  const devProxyUrl = useAppStore((s) => s.devProxyUrl);
  const activeProviderId = useAppStore((s) => s.activeProviderId);
  const disabledProviderIds = useAppStore((s) => s.disabledProviderIds);
  const appearance = useAppStore((s) => s.appearance);
  const playerPrefs = useAppStore((s) => s.playerPrefs);
  const watchlistCount = useAppStore((s) => s.watchlist.length);
  const historyCount = useAppStore((s) => s.continueWatching.length);
  const recentCount = useAppStore((s) => s.recentSearches.length);
  const watchedCount = useAppStore((s) => Object.keys(s.watchedKeys || {}).length);

  const setPluginSource = useAppStore((s) => s.setPluginSource);
  const setManifestUrl = useAppStore((s) => s.setManifestUrl);
  const setDevProxyUrl = useAppStore((s) => s.setDevProxyUrl);
  const setActiveProviderId = useAppStore((s) => s.setActiveProviderId);
  const setManifestEntries = useAppStore((s) => s.setManifestEntries);
  const toggleProvider = useAppStore((s) => s.toggleProvider);
  const setAppearance = useAppStore((s) => s.setAppearance);
  const setPlayerPrefs = useAppStore((s) => s.setPlayerPrefs);
  const clearHistory = useAppStore((s) => s.clearHistory);
  const clearRecentSearches = useAppStore((s) => s.clearRecentSearches);
  const getEffectiveManifestUrl = useAppStore((s) => s.getEffectiveManifestUrl);

  const [page, setPage] = useState<SettingsPageId>('root');
  const [searchQuery, setSearchQuery] = useState('');
  const [entries, setEntries] = useState<PluginManifestEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'history' | 'searches' | null>(null);
  const [status, setStatus] = useState<{ text: string; isError?: boolean } | null>(null);
  const [proxyHealth, setProxyHealth] = useState<'checking' | 'online' | 'offline'>('checking');
  const [proxyLatency, setProxyLatency] = useState<number | null>(null);

  const switchTrackTrue = theme.accent === '#FFFFFF' ? '#52525B' : theme.accent;
  const activeAccentLabel =
    ACCENT_PRESETS.find((p) => p.id === appearance.accent)?.label || 'Pure White';
  const enabledEntries = useMemo(
    () => entries.filter((e) => !disabledProviderIds.includes(e.value)),
    [entries, disabledProviderIds]
  );
  const activePluginsCount = enabledEntries.length;
  const activeProviderEntry = useMemo(
    () =>
      enabledEntries.find((e) => e.value === activeProviderId) ||
      enabledEntries[0] ||
      entries.find((e) => e.value === activeProviderId) ||
      null,
    [enabledEntries, entries, activeProviderId]
  );

  const sourceModeLabel =
    SOURCE_MODES.find((m) => m.id === pluginSource)?.label || 'Built-in';
  const showProxyPill =
    (isWebPlatform() || pluginSource === 'local') &&
    (page === 'root' || page === 'advanced');

  const appVersion = Constants.expoConfig?.version || '1.0.3';
  const handleToggleProvider = useCallback(
    (entry: PluginManifestEntry) => {
      const currentlyEnabled = !disabledProviderIds.includes(entry.value);
      if (currentlyEnabled && activePluginsCount <= 1) {
        setStatus({ text: 'At least 1 plugin must stay enabled', isError: true });
        return;
      }
      toggleProvider(entry.value);
      if (currentlyEnabled && entry.value === activeProviderId) {
        const next = entries.find(
          (e) => e.value !== entry.value && !disabledProviderIds.includes(e.value)
        );
        if (next) setActiveProviderId(next.value);
      }
    },
    [disabledProviderIds, toggleProvider, activeProviderId, activePluginsCount, entries, setActiveProviderId]
  );

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page !== 'root') {
        setPage('root');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [page]);

  const checkProxy = useCallback(async () => {
    if (!isWebPlatform() && pluginSource !== 'local') {
      setProxyHealth('online');
      setProxyLatency(null);
      return;
    }
    setDevProxyBase(devProxyUrl);
    const base = getDevProxyBase().replace(/\/+$/, '');
    if (!base) {
      setProxyHealth('offline');
      setProxyLatency(null);
      return;
    }
    setProxyHealth('checking');
    const t0 = Date.now();
    try {
      const res = await fetch(`${base}/health`);
      setProxyHealth(res.ok ? 'online' : 'offline');
      setProxyLatency(res.ok ? Date.now() - t0 : null);
    } catch {
      setProxyHealth('offline');
      setProxyLatency(null);
    }
  }, [devProxyUrl, pluginSource]);

  const sync = useCallback(
    async (force = false) => {
      setLoading(true);
      setStatus(null);
      try {
        const list = await loadManifest(getEffectiveManifestUrl(), force);
        setEntries(list);
        setManifestEntries(list);
        if (force) setStatus({ text: `Synced ${list.length} Vega plugins` });
      } catch (e: any) {
        setStatus({ text: e?.message || 'Could not load Vega manifest', isError: true });
      } finally {
        setLoading(false);
      }
    },
    [getEffectiveManifestUrl, setManifestEntries]
  );

  useEffect(() => {
    sync(false);
    checkProxy();
  }, [sync, checkProxy, pluginSource, manifestUrl]);

  const filteredSearchHits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return SETTINGS_SEARCH_INDEX.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.keywords.includes(q)
    );
  }, [searchQuery]);

  const pageTitleMap: Record<SettingsPageId, string> = {
    root: 'Settings',
    appearance: 'Appearance',
    layout: 'Layout',
    plugins: 'Vega Plugins',
    playback: 'Playback',
    storage: 'Storage & Data',
    advanced: 'Advanced',
    about: 'About',
  };

  const getNavTileColors = (id: Exclude<SettingsPageId, 'root'>): { bg: string; fg: string } => {
    if (id === 'appearance') return { bg: 'rgba(139,92,246,0.18)', fg: '#C4B5FD' };
    if (id === 'layout') return { bg: 'rgba(56,189,248,0.18)', fg: '#7DD3FC' };
    if (id === 'plugins') return { bg: 'rgba(34,211,124,0.18)', fg: '#6EE7B7' };
    if (id === 'playback') return { bg: 'rgba(251,191,36,0.18)', fg: '#FCD34D' };
    if (id === 'storage') return { bg: 'rgba(244,63,94,0.18)', fg: '#FDA4AF' };
    if (id === 'advanced') return { bg: 'rgba(148,163,184,0.18)', fg: '#CBD5E1' };
    return { bg: 'rgba(99,102,241,0.18)', fg: '#A5B4FC' };
  };

  const renderNavIcon = (id: Exclude<SettingsPageId, 'root'>) => {
    const { fg } = getNavTileColors(id);
    if (id === 'appearance') return <Palette size={17} color={fg} />;
    if (id === 'layout') return <LayoutTemplate size={17} color={fg} />;
    if (id === 'plugins') return <Play size={16} color={fg} />;
    if (id === 'playback') return <Cpu size={16} color={fg} />;
    if (id === 'storage') return <HardDrive size={17} color={fg} />;
    if (id === 'advanced') return <Wrench size={17} color={fg} />;
    return <Info size={17} color={fg} />;
  };

  const NavRow = ({
    target,
    title,
    description,
    value,
    badgeColor,
  }: {
    target: Exclude<SettingsPageId, 'root'>;
    title: string;
    description: string;
    value?: string;
    badgeColor?: string;
  }) => {
    const tile = getNavTileColors(target);
    return (
      <Pressable
        style={({ pressed }) => [styles.navRow, pressed && { opacity: 0.72 }]}
        onPress={() => {
          setStatus(null);
          setPage(target);
        }}
      >
        <View style={[styles.navIconTile, { backgroundColor: tile.bg }]}>
          {renderNavIcon(target)}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.rowTitle, { color: theme.text }]}>{title}</Text>
          <Text style={[styles.rowSub, { color: theme.textMuted }]} numberOfLines={1}>
            {description}
          </Text>
        </View>
        {value ? (
          <Text
            style={[styles.navValue, { color: badgeColor || theme.textMuted }]}
            numberOfLines={1}
          >
            {value}
          </Text>
        ) : null}
        <ChevronRight size={17} color={theme.textSubtle} />
      </Pressable>
    );
  };

  const DividerInset = () => (
    <View style={[styles.dividerInset, { backgroundColor: theme.cardBorder }]} />
  );

  const DividerPlain = () => (
    <View style={[styles.dividerPlain, { backgroundColor: theme.cardBorder }]} />
  );

  return (
    <View style={[styles.root, { backgroundColor: theme.bg }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={[0]}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 16) + 104,
        }}
      >
        <View
          style={[
            styles.stickyHeader,
            {
              paddingTop: Math.max(insets.top, 12) + 8,
              backgroundColor: rgbaFromHex(theme.bg, 0.94),
              borderBottomColor: page === 'root' ? 'transparent' : theme.cardBorder,
            },
            Platform.OS === 'web'
              ? ({ backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' } as any)
              : null,
          ]}
        >
          <View style={[styles.inner, styles.headerRow]}>
            {page !== 'root' ? (
              <Pressable
                style={[
                  styles.backOrb,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorderStrong },
                ]}
                onPress={() => {
                  setStatus(null);
                  setPage('root');
                }}
                accessibilityLabel="Back to Settings"
              >
                <ArrowLeft size={18} color={theme.text} />
              </Pressable>
            ) : null}
            <Text
              style={[
                page === 'root' ? styles.heading : styles.subHeading,
                { color: theme.text, flex: 1 },
              ]}
              numberOfLines={1}
            >
              {pageTitleMap[page]}
            </Text>
            {showProxyPill ? (
              <View
                style={[
                  styles.healthPill,
                  {
                    backgroundColor:
                      proxyHealth === 'online'
                        ? theme.emeraldSoft
                        : proxyHealth === 'offline'
                          ? theme.dangerSoft
                          : theme.goldSoft,
                  },
                ]}
              >
                <View
                  style={[
                    styles.healthDot,
                    {
                      backgroundColor:
                        proxyHealth === 'online'
                          ? theme.emerald
                          : proxyHealth === 'offline'
                            ? theme.danger
                            : theme.gold,
                    },
                  ]}
                />
                <Text style={[styles.healthText, { color: theme.text }]}>
                  {proxyHealth === 'online'
                    ? 'Proxy OK'
                    : proxyHealth === 'offline'
                      ? 'Proxy Off'
                      : '…'}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        <View style={[styles.inner, { paddingHorizontal: 16, paddingTop: 6 }]}>
          {status ? (
            <Pressable
              onPress={() => setStatus(null)}
              style={[
                styles.statusToast,
                {
                  backgroundColor: status.isError ? theme.dangerSoft : theme.emeraldSoft,
                  borderColor: status.isError
                    ? 'rgba(244,63,94,0.32)'
                    : 'rgba(52,211,153,0.32)',
                },
              ]}
            >
              <Text
                style={[
                  styles.statusText,
                  { color: status.isError ? theme.danger : theme.emerald },
                ]}
              >
                {status.text}
              </Text>
            </Pressable>
          ) : null}

          {/* ==================== ROOT HUB ==================== */}
          {page === 'root' ? (
            <>
              <View
                style={{
                  flexDirection: 'row',
                  gap: 8,
                  marginBottom: 14,
                }}
              >
                {[
                  { label: 'Plugins', val: `${activePluginsCount}/${entries.length || 2}`, tint: '#6EE7B7' },
                  { label: 'Saved', val: String(watchlistCount), tint: '#7DD3FC' },
                  { label: 'Watched', val: String(watchedCount), tint: '#FCD34D' },
                ].map((stat) => (
                  <View
                    key={stat.label}
                    style={{
                      flex: 1,
                      backgroundColor: 'rgba(255,255,255,0.035)',
                      borderWidth: 1,
                      borderColor: 'rgba(255,255,255,0.09)',
                      borderRadius: 14,
                      paddingVertical: 11,
                      alignItems: 'center',
                      gap: 2,
                    }}
                  >
                    <Text style={{ color: stat.tint, fontSize: 17, fontWeight: '800' }}>
                      {stat.val}
                    </Text>
                    <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '600' }}>
                      {stat.label}
                    </Text>
                  </View>
                ))}
              </View>

              <View
                style={[
                  styles.searchBar,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorderStrong },
                ]}
              >
                <Search size={17} color={theme.textMuted} />
                <TextInput
                  style={[styles.searchInput, { color: theme.text }]}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Search settings…"
                  placeholderTextColor={theme.textSubtle}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {searchQuery.length > 0 ? (
                  <Pressable hitSlop={8} onPress={() => setSearchQuery('')}>
                    <X size={15} color={theme.textMuted} />
                  </Pressable>
                ) : null}
              </View>

              {searchQuery.trim().length > 0 ? (
                <View style={{ marginTop: 14 }}>
                  <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                    RESULTS ({filteredSearchHits.length})
                  </Text>
                  {filteredSearchHits.length === 0 ? (
                    <View
                      style={[
                        styles.groupBox,
                        {
                          backgroundColor: theme.bgElevated,
                          borderColor: theme.cardBorder,
                          padding: 20,
                        },
                      ]}
                    >
                      <Text style={[styles.rowSub, { color: theme.textMuted, textAlign: 'center' }]}>
                        No settings match &ldquo;{searchQuery.trim()}&rdquo;
                      </Text>
                    </View>
                  ) : (
                    <View
                      style={[
                        styles.groupBox,
                        { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                      ]}
                    >
                      {filteredSearchHits.map((hit, idx) => (
                        <View key={hit.page}>
                          {idx > 0 ? <DividerInset /> : null}
                          <NavRow
                            target={hit.page}
                            title={hit.title}
                            description={hit.description}
                          />
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              ) : (
                <>
                  <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                    LOOK & FEEL
                  </Text>
                  <View
                    style={[
                      styles.groupBox,
                      { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                    ]}
                  >
                    <NavRow
                      target="appearance"
                      title="Appearance"
                      description="Theme surface & accent color"
                      value={`${appearance.surface.toUpperCase()} · ${activeAccentLabel.split(' ')[0]}`}
                    />
                    <DividerInset />
                    <NavRow
                      target="layout"
                      title="Layout"
                      description="Home hero style & poster badges"
                      value={appearance.heroStyle === 'fullbleed' ? 'Full' : 'Card'}
                    />
                  </View>

                  <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                    WATCH & SOURCES
                  </Text>
                  <View
                    style={[
                      styles.groupBox,
                      { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                    ]}
                  >
                    <NavRow
                      target="plugins"
                      title="Vega Plugins"
                      description="Catalogs, search, details & streams"
                      value={`${activePluginsCount}/${entries.length || 0}`}
                    />
                    <DividerInset />
                    <NavRow
                      target="playback"
                      title="Playback"
                      description="Decoder, speed, subtitles & auto-skip"
                      value={`${playerPrefs.defaultSpeed}x`}
                    />
                  </View>

                  <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                    SYSTEM
                  </Text>
                  <View
                    style={[
                      styles.groupBox,
                      { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                    ]}
                  >
                    <NavRow
                      target="storage"
                      title="Storage & Data"
                      description="Watchlist, history & recent searches"
                      value={`${watchlistCount + historyCount}`}
                    />
                    <DividerInset />
                    <NavRow
                      target="advanced"
                      title="Advanced"
                      description="Plugin source mode, manifest & cache"
                      value={sourceModeLabel}
                    />
                    <DividerInset />
                    <NavRow
                      target="about"
                      title="About"
                      description={`ModFlix v${appVersion} · MovieBox & Castle`}
                    />
                  </View>
                </>
              )}

              <Text style={[styles.footerNote, { color: theme.textSubtle }]}>
                ModFlix  •  Pure Vega Plugin Engine
              </Text>
            </>
          ) : null}

          {/* ==================== SUB-PAGE: APPEARANCE ==================== */}
          {page === 'appearance' ? (
            <View style={styles.subPageBody}>
              <View
                style={[
                  styles.previewCard,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorderStrong },
                ]}
              >
                <View
                  style={[
                    styles.previewPoster,
                    { backgroundColor: theme.cardHover, borderColor: theme.cardBorder },
                  ]}
                >
                  {appearance.showCardBadges ? (
                    <View style={styles.previewRating}>
                      <Star size={8} color={theme.gold} fill={theme.gold} />
                      <Text style={styles.previewRatingText}>8.9</Text>
                    </View>
                  ) : null}
                  <View style={styles.previewProgTrack}>
                    <View style={[styles.previewProgFill, { backgroundColor: theme.accent }]} />
                  </View>
                </View>
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={[styles.previewEyebrow, { color: theme.accentBright }]}>
                    {appearance.surface.toUpperCase()}  •  {activeAccentLabel.toUpperCase()}
                  </Text>
                  <Text style={[styles.previewTitle, { color: theme.text }]}>
                    Live Theme Preview
                  </Text>
                  <View style={styles.previewBtns}>
                    <View style={[styles.previewPlay, { backgroundColor: theme.accent }]}>
                      <Play size={10} color={theme.accentFg} fill={theme.accentFg} />
                      <Text style={[styles.previewPlayText, { color: theme.accentFg }]}>
                        Play
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.previewChip,
                        { backgroundColor: theme.accentSoft, borderColor: theme.accentBorder },
                      ]}
                    >
                      <Text style={[styles.previewChipText, { color: theme.accentBright }]}>
                        Watchlist
                      </Text>
                    </View>
                  </View>
                </View>
              </View>

              <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                BACKGROUND SURFACE
              </Text>
              <View style={styles.twoColCards}>
                {(
                  [
                    { id: 'oled' as const, title: 'OLED Black', sub: 'Pure #000000', swatch: '#000000' },
                    { id: 'obsidian' as const, title: 'Obsidian', sub: 'Deep #0D0D0D', swatch: '#0D0D0D' },
                  ] as const
                ).map((opt) => {
                  const active = appearance.surface === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      style={[
                        styles.surfaceCard,
                        {
                          backgroundColor: theme.bgElevated,
                          borderColor: active ? theme.accent : theme.cardBorder,
                        },
                      ]}
                      onPress={() => setAppearance({ surface: opt.id })}
                    >
                      <View
                        style={[
                          styles.surfaceSwatch,
                          { backgroundColor: opt.swatch, borderColor: theme.cardBorderStrong },
                        ]}
                      >
                        {active ? <Check size={14} color={theme.accentBright} /> : null}
                      </View>
                      <Text style={[styles.rowTitle, { color: theme.text }]}>{opt.title}</Text>
                      <Text style={[styles.rowSub, { color: theme.textMuted }]}>{opt.sub}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                ACCENT COLOR
              </Text>
              <View
                style={[
                  styles.groupBox,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                ]}
              >
                {ACCENT_PRESETS.map((preset, idx) => {
                  const selected = appearance.accent === preset.id;
                  return (
                    <View key={preset.id}>
                      {idx > 0 ? <DividerInset /> : null}
                      <Pressable
                        style={styles.navRow}
                        onPress={() => setAppearance({ accent: preset.id })}
                      >
                        <View
                          style={[styles.colorRowDot, { backgroundColor: preset.accent }]}
                        >
                          {selected ? (
                            <Check size={14} color={preset.accentFg} strokeWidth={3} />
                          ) : null}
                        </View>
                        <Text style={[styles.rowTitle, { color: theme.text, flex: 1 }]}>
                          {preset.label}
                        </Text>
                        <Text style={[styles.navValue, { color: theme.textSubtle }]}>
                          {preset.accent.toUpperCase()}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}
              </View>

              <Pressable
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorderStrong },
                ]}
                onPress={() => {
                  setAppearance({ surface: 'oled', accent: 'white' });
                  setStatus({ text: 'Reset to OLED White default' });
                }}
              >
                <RotateCcw size={14} color={theme.textSecondary} />
                <Text style={[styles.secondaryBtnText, { color: theme.textSecondary }]}>
                  Reset to Default Theme
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* ==================== SUB-PAGE: LAYOUT ==================== */}
          {page === 'layout' ? (
            <View style={styles.subPageBody}>
              <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                HOME HERO STYLE
              </Text>
              <View style={styles.twoColCards}>
                {(
                  [
                    { id: 'fullbleed' as const, title: 'Full-Bleed', sub: 'Edge-to-edge backdrop' },
                    { id: 'card' as const, title: 'Framed Card', sub: 'Rounded inset hero' },
                  ] as const
                ).map((opt) => {
                  const active = appearance.heroStyle === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      style={[
                        styles.surfaceCard,
                        {
                          backgroundColor: theme.bgElevated,
                          borderColor: active ? theme.accent : theme.cardBorder,
                        },
                      ]}
                      onPress={() => setAppearance({ heroStyle: opt.id })}
                    >
                      <View
                        style={[
                          styles.heroWire,
                          {
                            backgroundColor: theme.card,
                            borderColor: theme.cardBorderStrong,
                            padding: opt.id === 'card' ? 8 : 0,
                          },
                        ]}
                      >
                        <View
                          style={[
                            styles.heroWireInner,
                            {
                              backgroundColor: active
                                ? theme.accentSoft
                                : 'rgba(255,255,255,0.08)',
                              borderRadius: opt.id === 'card' ? 8 : 0,
                            },
                          ]}
                        />
                      </View>
                      <Text style={[styles.rowTitle, { color: theme.text }]}>{opt.title}</Text>
                      <Text style={[styles.rowSub, { color: theme.textMuted }]}>{opt.sub}</Text>
                    </Pressable>
                  );
                })}
              </View>

              <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                POSTER CARDS
              </Text>
              <View
                style={[
                  styles.groupBox,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                ]}
              >
                <View style={styles.listRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>
                      Poster Badges
                    </Text>
                    <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                      Show rating stars & corner tags on posters
                    </Text>
                  </View>
                  <Switch
                    value={appearance.showCardBadges}
                    onValueChange={(v) => setAppearance({ showCardBadges: v })}
                    trackColor={{ false: theme.cardBorderStrong, true: switchTrackTrue }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              </View>
            </View>
          ) : null}

          {/* ==================== SUB-PAGE: VEGA PLUGINS ==================== */}
          {page === 'plugins' ? (
            <View style={styles.subPageBody}>
              <View style={styles.summaryStrip}>
                <View
                  style={[
                    styles.summaryChip,
                    { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                  ]}
                >
                  <Text style={[styles.summaryNum, { color: theme.text }]}>
                    {activePluginsCount}
                  </Text>
                  <Text style={[styles.summaryLbl, { color: theme.textMuted }]}>Enabled</Text>
                </View>
                <View
                  style={[
                    styles.summaryChip,
                    { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                  ]}
                >
                  <Text style={[styles.summaryNum, { color: theme.text }]}>
                    {entries.length}
                  </Text>
                  <Text style={[styles.summaryLbl, { color: theme.textMuted }]}>Installed</Text>
                </View>
                <Pressable
                  style={[styles.summarySyncBtn, { backgroundColor: theme.accent }]}
                  onPress={() => {
                    sync(true);
                    checkProxy();
                  }}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator size="small" color={theme.accentFg} />
                  ) : (
                    <>
                      <RefreshCw size={14} color={theme.accentFg} />
                      <Text style={[styles.summarySyncText, { color: theme.accentFg }]}>
                        Sync
                      </Text>
                    </>
                  )}
                </Pressable>
              </View>

              <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                VEGA SOURCES ({sourceModeLabel.toUpperCase()})
              </Text>
              <View
                style={[
                  styles.groupBox,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                ]}
              >
                {entries.length === 0 ? (
                  <View style={{ padding: 20, alignItems: 'center' }}>
                    <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                      {loading ? 'Loading Vega plugins…' : 'No plugins found. Tap Sync.'}
                    </Text>
                  </View>
                ) : (
                  entries.map((entry, idx) => {
                    const enabled = !disabledProviderIds.includes(entry.value);
                    const isActive = activeProviderEntry?.value === entry.value;
                    const badge = providerTypeBadge(entry.type);
                    return (
                      <View key={entry.value}>
                        {idx > 0 ? <DividerInset /> : null}
                        <View style={styles.listRow}>
                          <View
                            style={[
                              styles.pluginIconTile,
                              {
                                backgroundColor: isActive
                                  ? theme.accentSoft
                                  : enabled
                                    ? theme.cardHover
                                    : theme.card,
                                borderColor: isActive ? theme.accentBorder : theme.cardBorder,
                              },
                            ]}
                          >
                            {pluginIcon(
                              entry,
                              isActive
                                ? theme.accentBright
                                : enabled
                                  ? theme.text
                                  : theme.textSubtle
                            )}
                          </View>
                          <View style={{ flex: 1, gap: 3 }}>
                            <View style={styles.pluginNameRow}>
                              <Text
                                style={[
                                  styles.rowTitle,
                                  { color: enabled ? theme.text : theme.textMuted },
                                ]}
                              >
                                {entry.display_name}
                              </Text>
                              <View style={[styles.typeBadge, { backgroundColor: badge.bg }]}>
                                <Text style={[styles.typeBadgeText, { color: badge.fg }]}>
                                  {badge.label}
                                </Text>
                              </View>
                            </View>
                            <Text
                              style={[styles.rowSub, { color: theme.textMuted }]}
                              numberOfLines={2}
                            >
                              v{entry.version}
                              {entry.description ? ` · ${entry.description}` : ''}
                            </Text>
                            {enabled ? (
                              <Pressable
                                hitSlop={4}
                                onPress={() => {
                                  setActiveProviderId(entry.value);
                                  setStatus({
                                    text: `Home plugin set to ${entry.display_name}`,
                                  });
                                }}
                                style={[
                                  styles.setActivePill,
                                  {
                                    backgroundColor: isActive
                                      ? theme.accent
                                      : 'rgba(255,255,255,0.06)',
                                    borderColor: isActive
                                      ? theme.accent
                                      : theme.cardBorderStrong,
                                  },
                                ]}
                              >
                                {isActive ? (
                                  <Check size={10} color={theme.accentFg} strokeWidth={3} />
                                ) : null}
                                <Text
                                  style={[
                                    styles.setActiveText,
                                    { color: isActive ? theme.accentFg : theme.textSecondary },
                                  ]}
                                >
                                  {isActive ? 'Active on Home' : 'Set Active'}
                                </Text>
                              </Pressable>
                            ) : null}
                          </View>
                          <Switch
                            value={enabled}
                            onValueChange={() => handleToggleProvider(entry)}
                            trackColor={{ false: theme.cardBorderStrong, true: switchTrackTrue }}
                            thumbColor="#FFFFFF"
                          />
                        </View>
                      </View>
                    );
                  })
                )}
              </View>

              <Pressable
                style={[
                  styles.secondaryBtn,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorderStrong },
                ]}
                onPress={async () => {
                  await clearPluginCache();
                  setStatus({ text: 'Vega plugin cache cleared' });
                }}
              >
                <Trash2 size={14} color={theme.textSecondary} />
                <Text style={[styles.secondaryBtnText, { color: theme.textSecondary }]}>
                  Clear Plugin Cache
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* ==================== SUB-PAGE: PLAYBACK ==================== */}
          {page === 'playback' ? (
            <View style={styles.subPageBody}>
              <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                DECODER (EXOPLAYER / MEDIA3)
              </Text>
              <View
                style={[
                  styles.groupBox,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                ]}
              >
                {HWDEC_OPTIONS.map((opt, idx) => {
                  const active = playerPrefs.hwdec === opt.id;
                  return (
                    <View key={opt.id}>
                      {idx > 0 ? <DividerInset /> : null}
                      <Pressable
                        style={styles.navRow}
                        onPress={() => setPlayerPrefs({ hwdec: opt.id })}
                      >
                        <View
                          style={[
                            styles.miniIconTile,
                            { backgroundColor: active ? theme.accentSoft : theme.card },
                          ]}
                        >
                          <Cpu
                            size={15}
                            color={active ? theme.accentBright : theme.textMuted}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.rowTitle, { color: theme.text }]}>
                            {opt.label}
                          </Text>
                          <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                            {opt.desc}
                          </Text>
                        </View>
                        {active ? <Check size={18} color={theme.accentBright} /> : null}
                      </Pressable>
                    </View>
                  );
                })}
              </View>

              <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                DEFAULT SPEED
              </Text>
              <View
                style={[
                  styles.groupBox,
                  {
                    backgroundColor: theme.bgElevated,
                    borderColor: theme.cardBorder,
                    padding: 14,
                  },
                ]}
              >
                <View style={styles.speedRow}>
                  {SPEEDS.map((rate) => {
                    const active = playerPrefs.defaultSpeed === rate;
                    return (
                      <Pressable
                        key={rate}
                        style={[
                          styles.speedPill,
                          {
                            backgroundColor: active ? theme.accent : theme.card,
                            borderColor: active ? theme.accent : theme.cardBorder,
                          },
                        ]}
                        onPress={() => setPlayerPrefs({ defaultSpeed: rate })}
                      >
                        <Text
                          style={[
                            styles.segText,
                            { color: active ? theme.accentFg : theme.textSecondary },
                          ]}
                        >
                          {rate}x
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                SUBTITLES & SKIP
              </Text>
              <View
                style={[
                  styles.groupBox,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                ]}
              >
                <View style={styles.listRow}>
                  <View style={[styles.miniIconTile, { backgroundColor: theme.skySoft }]}>
                    <Subtitles size={15} color={theme.sky} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>
                      Subtitle Delay
                    </Text>
                    <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                      {playerPrefs.subtitleDelay.toFixed(1)}s sync offset
                    </Text>
                  </View>
                  <View style={styles.stepper}>
                    <Pressable
                      style={[
                        styles.stepBtn,
                        { backgroundColor: theme.card, borderColor: theme.cardBorder },
                      ]}
                      onPress={() =>
                        setPlayerPrefs({
                          subtitleDelay: Number((playerPrefs.subtitleDelay - 0.5).toFixed(1)),
                        })
                      }
                    >
                      <Text style={[styles.stepText, { color: theme.text }]}>−0.5</Text>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.stepBtn,
                        { backgroundColor: theme.card, borderColor: theme.cardBorder },
                      ]}
                      onPress={() => setPlayerPrefs({ subtitleDelay: 0 })}
                    >
                      <Text style={[styles.stepText, { color: theme.textMuted }]}>0</Text>
                    </Pressable>
                    <Pressable
                      style={[
                        styles.stepBtn,
                        { backgroundColor: theme.card, borderColor: theme.cardBorder },
                      ]}
                      onPress={() =>
                        setPlayerPrefs({
                          subtitleDelay: Number((playerPrefs.subtitleDelay + 0.5).toFixed(1)),
                        })
                      }
                    >
                      <Text style={[styles.stepText, { color: theme.text }]}>+0.5</Text>
                    </Pressable>
                  </View>
                </View>

                <DividerInset />

                <View style={styles.listRow}>
                  <View style={[styles.miniIconTile, { backgroundColor: theme.violetSoft }]}>
                    <FastForward size={15} color={theme.violet} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>
                      Auto-skip Intro
                    </Text>
                    <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                      When skip timestamps are available
                    </Text>
                  </View>
                  <Switch
                    value={playerPrefs.autoSkipIntro}
                    onValueChange={(v) => setPlayerPrefs({ autoSkipIntro: v })}
                    trackColor={{ false: theme.cardBorderStrong, true: switchTrackTrue }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              </View>
            </View>
          ) : null}

          {/* ==================== SUB-PAGE: STORAGE ==================== */}
          {page === 'storage' ? (
            <View style={styles.subPageBody}>
              <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                LIBRARY & ACTIVITY
              </Text>
              <View
                style={[
                  styles.groupBox,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                ]}
              >
                <View style={styles.listRow}>
                  <View style={[styles.miniIconTile, { backgroundColor: theme.card }]}>
                    <Bookmark size={15} color={theme.textSecondary} />
                  </View>
                  <Text style={[styles.rowTitle, { color: theme.text, flex: 1 }]}>
                    Watchlist
                  </Text>
                  <Text style={[styles.navValue, { color: theme.textMuted }]}>
                    {watchlistCount} saved
                  </Text>
                </View>
                <DividerInset />
                <View style={styles.listRow}>
                  <View style={[styles.miniIconTile, { backgroundColor: theme.emeraldSoft }]}>
                    <CheckCircle2 size={15} color={theme.emerald} />
                  </View>
                  <Text style={[styles.rowTitle, { color: theme.text, flex: 1 }]}>
                    Watched Marks
                  </Text>
                  <Text style={[styles.navValue, { color: theme.textMuted }]}>
                    {watchedCount} marked
                  </Text>
                </View>
              </View>

              <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                MANAGE DATA
              </Text>
              <View
                style={[
                  styles.groupBox,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                ]}
              >
                <Pressable
                  disabled={historyCount === 0}
                  style={styles.listRow}
                  onPress={() => setConfirmAction('history')}
                >
                  <View style={[styles.miniIconTile, { backgroundColor: theme.card }]}>
                    <Clock size={15} color={theme.textSecondary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>
                      Watch History
                    </Text>
                    <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                      {historyCount} continue items
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.destructiveLink,
                      { color: historyCount > 0 ? theme.danger : theme.textSubtle },
                    ]}
                  >
                    Clear
                  </Text>
                </Pressable>
                <DividerInset />
                <Pressable
                  disabled={recentCount === 0}
                  style={styles.listRow}
                  onPress={() => setConfirmAction('searches')}
                >
                  <View style={[styles.miniIconTile, { backgroundColor: theme.card }]}>
                    <Search size={15} color={theme.textSecondary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowTitle, { color: theme.text }]}>
                      Recent Searches
                    </Text>
                    <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                      {recentCount} saved terms
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.destructiveLink,
                      { color: recentCount > 0 ? theme.danger : theme.textSubtle },
                    ]}
                  >
                    Clear
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* ==================== SUB-PAGE: ADVANCED ==================== */}
          {page === 'advanced' ? (
            <View style={styles.subPageBody}>
              <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                VEGA PLUGIN SOURCE
              </Text>
              <View
                style={[
                  styles.groupBox,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                ]}
              >
                {SOURCE_MODES.map((opt, idx) => {
                  const active = pluginSource === opt.id;
                  return (
                    <View key={opt.id}>
                      {idx > 0 ? <DividerInset /> : null}
                      <Pressable
                        style={styles.navRow}
                        onPress={() => setPluginSource(opt.id)}
                      >
                        <View
                          style={[
                            styles.miniIconTile,
                            { backgroundColor: active ? theme.accentSoft : theme.card },
                          ]}
                        >
                          <Wrench
                            size={15}
                            color={active ? theme.accentBright : theme.textMuted}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.rowTitle, { color: theme.text }]}>
                            {opt.label}
                          </Text>
                          <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                            {opt.desc}
                          </Text>
                        </View>
                        {active ? <Check size={18} color={theme.accentBright} /> : null}
                      </Pressable>
                    </View>
                  );
                })}
              </View>

              {pluginSource === 'remote' ? (
                <>
                  <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                    REMOTE VEGA MANIFEST
                  </Text>
                  <View
                    style={[
                      styles.groupBox,
                      { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                    ]}
                  >
                    <View style={styles.advInputBlock}>
                      <Text style={[styles.inputLabel, { color: theme.textMuted }]}>
                        Manifest URL (manifest.json)
                      </Text>
                      <TextInput
                        style={[
                          styles.input,
                          {
                            backgroundColor: theme.card,
                            borderColor: theme.cardBorder,
                            color: theme.text,
                          },
                        ]}
                        value={manifestUrl}
                        onChangeText={setManifestUrl}
                        autoCapitalize="none"
                        autoCorrect={false}
                        placeholder="https://.../manifest.json"
                        placeholderTextColor={theme.textSubtle}
                      />
                    </View>
                  </View>
                </>
              ) : null}

              {isWebPlatform() || pluginSource === 'local' ? (
                <>
                  <Text style={[styles.sectionHeader, { color: theme.textMuted }]}>
                    LOCAL DEV PROXY (WEB TESTING)
                  </Text>
                  <View
                    style={[
                      styles.groupBox,
                      { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                    ]}
                  >
                    <View style={styles.advInputBlock}>
                      <Text style={[styles.inputLabel, { color: theme.textMuted }]}>
                        Proxy URL (not needed on Android APK)
                      </Text>
                      <TextInput
                        style={[
                          styles.input,
                          {
                            backgroundColor: theme.card,
                            borderColor: theme.cardBorder,
                            color: theme.text,
                          },
                        ]}
                        value={devProxyUrl}
                        onChangeText={setDevProxyUrl}
                        autoCapitalize="none"
                        autoCorrect={false}
                        placeholderTextColor={theme.textSubtle}
                      />
                    </View>
                  </View>
                </>
              ) : null}

              <View style={styles.advBtnsRow}>
                {isWebPlatform() || pluginSource === 'local' ? (
                  <Pressable
                    style={[
                      styles.secondaryBtn,
                      {
                        flex: 1,
                        backgroundColor: theme.bgElevated,
                        borderColor: theme.cardBorderStrong,
                      },
                    ]}
                    onPress={checkProxy}
                  >
                    <Wifi size={14} color={theme.textSecondary} />
                    <Text style={[styles.secondaryBtnText, { color: theme.textSecondary }]}>
                      {proxyHealth === 'online' && proxyLatency !== null
                        ? `Proxy ${proxyLatency}ms`
                        : 'Test Proxy'}
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  style={[
                    styles.secondaryBtn,
                    {
                      flex: 1,
                      backgroundColor: theme.bgElevated,
                      borderColor: theme.cardBorderStrong,
                    },
                  ]}
                  onPress={async () => {
                    await clearPluginCache();
                    setStatus({ text: 'Vega plugin cache cleared' });
                  }}
                >
                  <Trash2 size={14} color={theme.textSecondary} />
                  <Text style={[styles.secondaryBtnText, { color: theme.textSecondary }]}>
                    Clear Cache
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* ==================== SUB-PAGE: ABOUT ==================== */}
          {page === 'about' ? (
            <View style={styles.subPageBody}>
              <View
                style={[
                  styles.aboutHero,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorderStrong },
                ]}
              >
                <View style={[styles.aboutLogo, { backgroundColor: theme.accent }]}>
                  <Play size={22} color={theme.accentFg} fill={theme.accentFg} />
                </View>
                <Text style={[styles.aboutName, { color: theme.text }]}>ModFlix</Text>
                <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                  Version {appVersion}  •  Mobile Streaming Client
                </Text>
              </View>

              <View
                style={[
                  styles.groupBox,
                  { backgroundColor: theme.bgElevated, borderColor: theme.cardBorder },
                ]}
              >
                <View style={styles.listRow}>
                  <Text style={[styles.rowTitle, { color: theme.text, flex: 1 }]}>
                    Plugin Engine
                  </Text>
                  <Text style={[styles.navValue, { color: theme.textMuted }]}>
                    Vega Only
                  </Text>
                </View>
                <DividerPlain />
                <View style={styles.listRow}>
                  <Text style={[styles.rowTitle, { color: theme.text, flex: 1 }]}>
                    Plugin Source
                  </Text>
                  <Text style={[styles.navValue, { color: theme.textMuted }]}>
                    {sourceModeLabel}
                  </Text>
                </View>
                <DividerPlain />
                <View style={styles.listRow}>
                  <Text style={[styles.rowTitle, { color: theme.text, flex: 1 }]}>
                    Video Player
                  </Text>
                  <Text style={[styles.navValue, { color: theme.textMuted }]}>
                    {Platform.OS === 'web' ? 'HLS.js / HTML5' : 'ExoPlayer (Media3)'}
                  </Text>
                </View>
                <DividerPlain />
                <View style={styles.listRow}>
                  <Text style={[styles.rowTitle, { color: theme.text, flex: 1 }]}>
                    Active Plugins
                  </Text>
                  <Text style={[styles.navValue, { color: theme.textMuted }]}>
                    {activePluginsCount} enabled
                  </Text>
                </View>
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* Safe Confirmation Modal */}
      <Modal
        visible={Boolean(confirmAction)}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmAction(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setConfirmAction(null)}>
          <Pressable
            style={[
              styles.confirmCard,
              { backgroundColor: theme.bgElevated, borderColor: theme.cardBorderStrong },
            ]}
            onPress={(e) => e.stopPropagation?.()}
          >
            <Text style={[styles.confirmTitle, { color: theme.text }]}>
              {confirmAction === 'history' ? 'Clear watch history?' : 'Clear recent searches?'}
            </Text>
            <Text style={[styles.confirmDesc, { color: theme.textMuted }]}>
              {confirmAction === 'history'
                ? `This removes all ${historyCount} Continue Watching items.`
                : `This removes all ${recentCount} saved search terms.`}
            </Text>
            <View style={styles.confirmBtns}>
              <Pressable
                style={[
                  styles.confirmCancel,
                  { backgroundColor: theme.card, borderColor: theme.cardBorder },
                ]}
                onPress={() => setConfirmAction(null)}
              >
                <Text style={[styles.confirmCancelText, { color: theme.text }]}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.confirmDelete, { backgroundColor: theme.danger }]}
                onPress={() => {
                  if (confirmAction === 'history') {
                    clearHistory();
                    setStatus({ text: 'Watch history cleared' });
                  } else {
                    clearRecentSearches();
                    setStatus({ text: 'Recent searches cleared' });
                  }
                  setConfirmAction(null);
                }}
              >
                <Text style={styles.confirmDeleteText}>Clear</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  inner: { width: '100%', maxWidth: 680, alignSelf: 'center' },
  stickyHeader: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backOrb: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heading: { fontSize: 30, fontWeight: '800', letterSpacing: -0.7 },
  subHeading: { fontSize: 22, fontWeight: '800', letterSpacing: -0.45 },
  healthPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  healthDot: { width: 6.5, height: 6.5, borderRadius: 3.5 },
  healthText: { fontSize: 11, fontWeight: '700' },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    height: 44,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 4,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    fontWeight: '500',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  statusToast: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.lg,
    borderWidth: 1,
    marginBottom: 12,
  },
  statusText: { fontSize: 12.5, fontWeight: '700', textAlign: 'center' },
  sectionHeader: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.75,
    marginTop: 18,
    marginBottom: 8,
    paddingHorizontal: 6,
  },
  groupBox: {
    borderRadius: 18,
    borderWidth: 1,
    overflow: 'hidden',
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  navIconTile: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  navValue: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  dividerInset: {
    height: 1,
    marginLeft: 62,
  },
  dividerPlain: {
    height: 1,
    marginLeft: 14,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  rowTitle: { fontSize: 14.5, fontWeight: '600', letterSpacing: -0.1 },
  rowSub: { fontSize: 12, marginTop: 1 },
  subPageBody: { gap: 4 },
  previewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 15,
    borderRadius: 18,
    borderWidth: 1,
    marginTop: 8,
  },
  previewPoster: {
    width: 52,
    height: 76,
    borderRadius: 9,
    borderWidth: 1,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  previewRating: {
    position: 'absolute',
    top: 4,
    right: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 4,
    paddingVertical: 1.5,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.72)',
  },
  previewRatingText: { color: '#FFF', fontSize: 7.5, fontWeight: '800' },
  previewProgTrack: { height: 3, backgroundColor: 'rgba(255,255,255,0.2)' },
  previewProgFill: { width: '64%', height: 3 },
  previewEyebrow: { fontSize: 9.5, fontWeight: '800', letterSpacing: 0.7 },
  previewTitle: { fontSize: 16, fontWeight: '800', letterSpacing: -0.25 },
  previewBtns: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 2 },
  previewPlay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  previewPlayText: { fontSize: 11.5, fontWeight: '800' },
  previewChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  previewChipText: { fontSize: 10.5, fontWeight: '700' },
  twoColCards: {
    flexDirection: 'row',
    gap: 10,
  },
  surfaceCard: {
    flex: 1,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    gap: 6,
  },
  surfaceSwatch: {
    width: '100%',
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  heroWire: {
    width: '100%',
    height: 60,
    borderRadius: 10,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 4,
  },
  heroWireInner: { flex: 1 },
  colorRowDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtn: {
    marginTop: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  secondaryBtnText: { fontSize: 13, fontWeight: '700' },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 8,
  },
  summaryChip: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
  },
  summaryNum: { fontSize: 19, fontWeight: '800' },
  summaryLbl: { fontSize: 11, fontWeight: '600', marginTop: 1 },
  summarySyncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 20,
    height: 62,
    borderRadius: 16,
  },
  summarySyncText: { fontSize: 13.5, fontWeight: '800' },
  pluginIconTile: {
    width: 36,
    height: 36,
    borderRadius: 11,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniIconTile: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pluginNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  typeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: radius.pill,
  },
  typeBadgeText: { fontSize: 8.5, fontWeight: '800', letterSpacing: 0.4 },
  speedRow: { flexDirection: 'row', gap: 7 },
  speedPill: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  segText: { fontSize: 12, fontWeight: '700' },
  stepper: { flexDirection: 'row', gap: 5 },
  stepBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6.5,
    borderRadius: radius.sm,
    borderWidth: 1,
  },
  stepText: { fontSize: 11.5, fontWeight: '700' },
  destructiveLink: { fontSize: 13, fontWeight: '700' },
  advInputBlock: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 6,
  },
  inputLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 12.5,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  advBtnsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  aboutHero: {
    marginTop: 8,
    marginBottom: 16,
    padding: 26,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    gap: 8,
  },
  aboutLogo: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  aboutName: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4 },
  footerNote: {
    textAlign: 'center',
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 24,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.74)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 360,
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: 20,
    gap: 10,
  },
  confirmTitle: { fontSize: 17.5, fontWeight: '800' },
  confirmDesc: { fontSize: 13, lineHeight: 19 },
  confirmBtns: { flexDirection: 'row', justifyContent: 'flex-end', gap: 9, marginTop: 8 },
  confirmCancel: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  confirmCancelText: { fontSize: 13, fontWeight: '700' },
  confirmDelete: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: radius.pill,
  },
  confirmDeleteText: { color: '#FFF', fontSize: 13, fontWeight: '800' },
  setActivePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  setActiveText: { fontSize: 10.5, fontWeight: '700' },
});
