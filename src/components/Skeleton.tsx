import React, { useEffect, useRef } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { radius, useTheme } from '@/theme';

function usePulse() {
  const opacity = useRef(new Animated.Value(0.32)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.68,
          duration: 780,
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(opacity, {
          toValue: 0.32,
          duration: 780,
          useNativeDriver: Platform.OS !== 'web',
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);
  return opacity;
}

export function HomeSkeleton({
  heroHeight = 460,
  cardMode = false,
}: {
  heroHeight?: number;
  cardMode?: boolean;
}) {
  const opacity = usePulse();
  const theme = useTheme();
  return (
    <View style={styles.wrap}>
      <Animated.View
        style={[
          styles.hero,
          {
            height: heroHeight,
            opacity,
            backgroundColor: theme.card,
            marginHorizontal: cardMode ? 14 : 0,
            marginTop: cardMode ? 18 : 0,
            borderRadius: cardMode ? radius.xxl : 0,
          },
        ]}
      />
      <View style={styles.chipsRow}>
        {[64, 92, 84, 78, 96].map((w, idx) => (
          <Animated.View
            key={idx}
            style={[styles.chipSkel, { width: w, opacity, backgroundColor: theme.card }]}
          />
        ))}
      </View>
      {[0, 1].map((row) => (
        <View key={row} style={styles.rowBlock}>
          <Animated.View style={[styles.rowTitle, { opacity, backgroundColor: theme.card }]} />
          <View style={styles.cardRow}>
            {[0, 1, 2, 3, 4].map((i) => (
              <View key={i} style={styles.cardWrap}>
                <Animated.View style={[styles.card, { opacity, backgroundColor: theme.card }]} />
                <Animated.View style={[styles.line, { opacity, backgroundColor: theme.card }]} />
                <Animated.View
                  style={[styles.lineShort, { opacity, backgroundColor: theme.card }]}
                />
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * Matches the new side-by-side Poster + Backdrop Details screen layout
 * so opening a title feels seamless with zero layout jump.
 */
export function DetailsSkeleton() {
  const opacity = usePulse();
  const theme = useTheme();
  return (
    <View style={styles.wrap}>
      <Animated.View style={[styles.detailsHero, { opacity, backgroundColor: theme.card }]} />
      <View style={styles.detailsBodyCenter}>
        <Animated.View style={[styles.detailsLogo, { opacity, backgroundColor: theme.cardHover }]} />
        <Animated.View style={[styles.detailsMeta, { opacity, backgroundColor: theme.card }]} />
        <View style={styles.detailsPillRow}>
          <Animated.View style={[styles.detailsPlayBtn, { opacity, backgroundColor: theme.cardHover }]} />
          <Animated.View style={[styles.detailsCircle, { opacity, backgroundColor: theme.card }]} />
          <Animated.View style={[styles.detailsCircle, { opacity, backgroundColor: theme.card }]} />
          <Animated.View style={[styles.detailsCircle, { opacity, backgroundColor: theme.card }]} />
        </View>
      </View>

      <View style={styles.detailsSynopsis}>
        <Animated.View style={[styles.detailsLine, { opacity, backgroundColor: theme.card }]} />
        <Animated.View style={[styles.detailsLine, { width: '88%', alignSelf: 'center', opacity, backgroundColor: theme.card }]} />
        <Animated.View style={[styles.detailsLine, { width: '64%', alignSelf: 'center', opacity, backgroundColor: theme.card }]} />
      </View>

      <View style={styles.detailsEpBlock}>
        <Animated.View style={[styles.rowTitle, { width: 120, opacity, backgroundColor: theme.card }]} />
        <View style={styles.detailsEpRow}>
          {[0, 1].map((i) => (
            <Animated.View key={i} style={[styles.detailsEpCard, { opacity, backgroundColor: theme.card }]} />
          ))}
        </View>
      </View>
    </View>
  );
}

export function SearchSkeleton({ count = 6 }: { count?: number }) {
  const opacity = usePulse();
  const theme = useTheme();
  return (
    <View style={styles.searchGrid}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={styles.searchSlot}>
          <Animated.View style={[styles.searchCard, { opacity, backgroundColor: theme.card }]} />
          <Animated.View style={[styles.line, { width: '82%', opacity, backgroundColor: theme.card }]} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  hero: { marginBottom: 16 },
  chipsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 22,
    overflow: 'hidden',
  },
  chipSkel: { height: 30, borderRadius: radius.pill },
  rowBlock: { marginBottom: 26, paddingHorizontal: 16 },
  rowTitle: {
    width: 140,
    height: 18,
    borderRadius: 6,
    marginBottom: 13,
  },
  cardRow: { flexDirection: 'row', gap: 11, overflow: 'hidden' },
  searchGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 14,
    paddingHorizontal: 16,
    paddingTop: 6,
  },
  searchSlot: { width: '31.5%' as any },
  searchCard: {
    width: '100%',
    aspectRatio: 0.68,
    borderRadius: radius.md,
  },
  cardWrap: { width: 126 },
  card: {
    width: 126,
    height: 186,
    borderRadius: radius.md,
  },
  line: {
    width: 98,
    height: 11,
    borderRadius: 5,
    marginTop: 8,
  },
  lineShort: {
    width: 58,
    height: 9,
    borderRadius: 4,
    marginTop: 5,
  },
  detailsHero: { height: 350 },
  detailsBodyCenter: {
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 12,
    marginTop: -76,
  },
  detailsLogo: { width: 220, height: 66, borderRadius: 14 },
  detailsMeta: { width: '58%', height: 14, borderRadius: 6 },
  detailsPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: 420,
    gap: 10,
    marginTop: 6,
  },
  detailsPlayBtn: { flex: 1, height: 52, borderRadius: 40 },
  detailsCircle: { width: 52, height: 52, borderRadius: 26 },
  detailsSynopsis: { paddingHorizontal: 16, marginTop: 22, gap: 7 },
  detailsLine: { width: '100%', height: 12, borderRadius: 6 },
  detailsEpBlock: { paddingHorizontal: 16, marginTop: 26 },
  detailsEpRow: { flexDirection: 'row', gap: 12, overflow: 'hidden' },
  detailsEpCard: { width: 236, height: 133, borderRadius: 12 },
});
