import React from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Bookmark, BookmarkCheck, Info, Play, Star } from 'lucide-react-native';
import { ScrimGradient } from '@/components/ScrimGradient';
import { SmartImage } from '@/components/SmartImage';
import type { PluginPost } from '@/plugins/types';
import { radius, rgbaFromHex, useTheme } from '@/theme';

export interface HeroItem extends PluginPost {
  logo?: string;
}

interface HeroSpotlightProps {
  items: HeroItem[];
  activeIndex: number;
  providerName?: string;
  heroStyle: 'fullbleed' | 'card';
  heroHeight: number;
  topInset?: number;
  isSaved: boolean;
  autoPlaying?: boolean;
  onSelectIndex: (idx: number) => void;
  onWatch: (item: PluginPost) => void;
  onInfo?: (item: PluginPost) => void;
  onToggleSave: (item: PluginPost) => void;
}

/**
 * ModFlix Home Hero Spotlight:
 * - Dramatic vertical mobile hero with 28px bottom rounded corners
 * - Transparent clearlogo PNG or bold editorial title
 * - Inline metadata row: `Movie • Sci-Fi • 2014 • ★ 8.7`
 * - Action row: wide solid white Play pill + circular Bookmark + circular Info
 * - Invisible left/right edge tap zones to flip featured slides
 */
export function HeroSpotlight({
  items,
  activeIndex,
  heroStyle,
  heroHeight,
  topInset = 0,
  isSaved,
  autoPlaying = true,
  onSelectIndex,
  onWatch,
  onInfo,
  onToggleSave,
}: HeroSpotlightProps) {
  const theme = useTheme();
  if (!items.length) return null;

  const idx = activeIndex % items.length;
  const hero = items[idx];
  const isCard = heroStyle === 'card';
  const bgSolid = theme.bg;

  const typeLabel = hero.isAnime ? 'Anime' : hero.type === 'series' ? 'Series' : 'Movie';
  const metaChunks: string[] = [typeLabel];
  if (hero.genres && hero.genres[0]) metaChunks.push(hero.genres[0]);
  if (hero.year) metaChunks.push(String(hero.year));

  return (
    <View
      style={
        isCard
          ? [styles.cardOuter, { paddingTop: Math.max(topInset, 12) + 8 }]
          : styles.bleedOuter
      }
    >
      <View
        style={[
          styles.heroFrame,
          { height: heroHeight, backgroundColor: theme.bgElevated },
          isCard
            ? {
                borderRadius: 24,
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,0.12)',
              }
            : {
                borderBottomLeftRadius: 28,
                borderBottomRightRadius: 28,
              },
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => onWatch(hero)}
          accessibilityLabel={`Open ${hero.title}`}
        >
          {hero.background || hero.image ? (
            <SmartImage
              key={hero.link}
              uri={hero.background || hero.image}
              maxWidth={960}
              priority="high"
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              transition={260}
            />
          ) : null}
        </Pressable>

        {/* Vertical fade gradient */}
        <ScrimGradient
          direction="vertical"
          colors={[
            rgbaFromHex(bgSolid, 0.04),
            rgbaFromHex(bgSolid, 0.14),
            rgbaFromHex(bgSolid, 0.42),
            rgbaFromHex(bgSolid, 0.86),
            bgSolid,
          ]}
          offsets={[0, 0.3, 0.56, 0.82, 1]}
        />

        {/* Soft top scrim so the floating brand header stays legible over bright posters */}
        <View pointerEvents="none" style={styles.topScrim}>
          <ScrimGradient
            direction="vertical"
            colors={[rgbaFromHex(bgSolid, 0.62), rgbaFromHex(bgSolid, 0)]}
            offsets={[0, 1]}
          />
        </View>

        {/* Invisible prev/next tap zones */}
        {items.length > 1 ? (
          <>
            <Pressable
              accessibilityLabel="Previous featured"
              style={styles.tapLeft}
              onPress={() => onSelectIndex((idx - 1 + items.length) % items.length)}
            />
            <Pressable
              accessibilityLabel="Next featured"
              style={styles.tapRight}
              onPress={() => onSelectIndex((idx + 1) % items.length)}
            />
          </>
        ) : null}

        <View pointerEvents="box-none" style={styles.contentStage}>
          {/* Clearlogo PNG or bold editorial title */}
          {hero.logo ? (
            <SmartImage
              key={`logo-${hero.link}`}
              uri={hero.logo}
              style={styles.heroLogo}
              contentFit="contain"
              transition={320}
            />
          ) : (
            <Text
              key={`t-${hero.link}`}
              style={[
                styles.title,
                Platform.OS === 'web'
                  ? ({ animation: 'modflixFadeUp 320ms ease' } as any)
                  : null,
              ]}
              numberOfLines={2}
            >
              {hero.title}
            </Text>
          )}

          {/* Inline metadata row: Movie • Genre • Year • ★ 8.7 */}
          <View style={styles.metaRow}>
            {metaChunks.map((part, i) => (
              <React.Fragment key={part}>
                {i > 0 ? <View style={styles.metaDot} /> : null}
                <Text style={styles.metaText}>{part}</Text>
              </React.Fragment>
            ))}
            {hero.rating ? (
              <>
                <View style={styles.metaDot} />
                <View style={styles.imdbWrap}>
                  <Star size={11.5} color="#F5C518" fill="#F5C518" />
                  <Text style={styles.imdbScore}>{hero.rating.toFixed(1)}</Text>
                </View>
              </>
            ) : null}
          </View>

          {hero.description ? (
            <Text style={styles.heroDesc} numberOfLines={2}>
              {hero.description}
            </Text>
          ) : null}

          {/* Hero action pill row */}
          <View style={styles.ctaRow}>
            <Pressable
              style={({ pressed }) => [
                styles.playPill,
                { backgroundColor: '#FFFFFF' },
                pressed && { opacity: 0.88, transform: [{ scale: 0.98 }] },
                Platform.OS === 'web'
                  ? ({ cursor: 'pointer', boxShadow: '0 8px 24px rgba(0,0,0,0.45)' } as any)
                  : null,
              ]}
              onPress={() => onWatch(hero)}
            >
              <Play size={16} color="#0D0D0D" fill="#0D0D0D" style={{ marginLeft: 1 }} />
              <Text style={styles.playText}>Play</Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.circleBtn,
                isSaved && { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
                pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
                Platform.OS === 'web'
                  ? ({
                      backdropFilter: 'blur(16px)',
                      WebkitBackdropFilter: 'blur(16px)',
                      cursor: 'pointer',
                    } as any)
                  : null,
              ]}
              onPress={() => onToggleSave(hero)}
              accessibilityLabel={isSaved ? 'Remove from watchlist' : 'Add to watchlist'}
            >
              {isSaved ? (
                <BookmarkCheck size={19} color="#0D0D0D" />
              ) : (
                <Bookmark size={19} color="#FFFFFF" />
              )}
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.circleBtn,
                pressed && { opacity: 0.78, transform: [{ scale: 0.94 }] },
                Platform.OS === 'web'
                  ? ({
                      backdropFilter: 'blur(16px)',
                      WebkitBackdropFilter: 'blur(16px)',
                      cursor: 'pointer',
                    } as any)
                  : null,
              ]}
              onPress={() => (onInfo ? onInfo(hero) : onWatch(hero))}
              accessibilityLabel="Details"
            >
              <Info size={19} color="#FFFFFF" />
            </Pressable>
          </View>

          {/* Minimal indicator dots */}
          {items.length > 1 ? (
            <View style={styles.dotsRow}>
              {items.map((item, i) => {
                const active = i === idx;
                return (
                  <Pressable
                    key={item.link}
                    hitSlop={12}
                    onPress={() => onSelectIndex(i)}
                    style={[styles.dotTrack, { width: active ? 24 : 6 }]}
                  >
                    {active ? (
                      <View
                        key={`p-${idx}-${autoPlaying}`}
                        style={[
                          styles.dotFill,
                          { backgroundColor: '#FFFFFF' },
                          Platform.OS === 'web' && autoPlaying
                            ? ({
                                transformOrigin: 'left center',
                                animation: 'modflixHeroProgress 7500ms linear forwards',
                              } as any)
                            : null,
                        ]}
                      />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bleedOuter: { width: '100%' },
  cardOuter: { paddingHorizontal: 14, paddingBottom: 6, width: '100%' },
  heroFrame: { width: '100%', overflow: 'hidden', justifyContent: 'flex-end' },
  topScrim: { position: 'absolute', top: 0, left: 0, right: 0, height: 112, zIndex: 1 },
  tapLeft: { position: 'absolute', top: 0, left: 0, bottom: 180, width: '32%', zIndex: 2 },
  tapRight: { position: 'absolute', top: 0, right: 0, bottom: 180, width: '32%', zIndex: 2 },
  contentStage: {
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 20,
    gap: 11,
    zIndex: 3,
  },
  heroLogo: {
    width: 260,
    height: 82,
    ...(Platform.OS === 'web'
      ? ({ filter: 'drop-shadow(0 6px 20px rgba(0,0,0,0.8))' } as any)
      : null),
  },
  title: {
    color: '#FFFFFF',
    fontSize: 32,
    lineHeight: 37,
    fontWeight: '800',
    letterSpacing: -0.8,
    textAlign: 'center',
    maxWidth: 420,
    textShadowColor: 'rgba(0,0,0,0.72)',
    textShadowOffset: { width: 0, height: 3 },
    textShadowRadius: 16,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  metaText: {
    color: 'rgba(255,255,255,0.84)',
    fontSize: 12.5,
    fontWeight: '600',
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  imdbWrap: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  imdbTag: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
    backgroundColor: '#F5C518',
  },
  imdbTagText: { color: '#000', fontSize: 9.5, fontWeight: '900', letterSpacing: -0.2 },
  imdbScore: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' },
  heroDesc: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 12.5,
    lineHeight: 18,
    textAlign: 'center',
    maxWidth: 420,
    paddingHorizontal: 6,
  },
  ctaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: 380,
    gap: 10,
    marginTop: 4,
  },
  playPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 40,
  },
  playText: { color: '#0D0D0D', fontSize: 15, fontWeight: '800' },
  circleBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 4,
  },
  dotTrack: {
    height: 3.5,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.24)',
    overflow: 'hidden',
  },
  dotFill: { width: '100%', height: '100%', borderRadius: 2 },
});
