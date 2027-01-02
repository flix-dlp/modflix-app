import React, { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Bookmark, BookmarkCheck, Film, Play, Star } from 'lucide-react-native';
import { ScrimGradient } from '@/components/ScrimGradient';
import { SmartImage } from '@/components/SmartImage';
import type { PluginPost } from '@/plugins/types';
import { useAppStore } from '@/store/useAppStore';
import { radius, useTheme } from '@/theme';

interface MediaCardProps {
  item: PluginPost;
  width?: number;
  inLibrary?: boolean;
  providerLabel?: string;
  rank?: number;
  onPress: (item: PluginPost) => void;
  onToggleSave?: (item: PluginPost) => void;
  gap?: number;
}

export function MediaCard({
  item,
  width = 142,
  inLibrary = false,
  providerLabel,
  rank,
  onPress,
  onToggleSave,
  gap = 12,
}: MediaCardProps) {
  const theme = useTheme();
  const showCardBadges = useAppStore((s) => s.appearance.showCardBadges);
  const height = Math.round(width * 1.48);
  const [hovered, setHovered] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [item.image]);

  const metaParts: string[] = [];
  if (item.year) metaParts.push(String(item.year));
  if (providerLabel) metaParts.push(providerLabel);
  else if (item.isAnime) metaParts.push('Anime');
  else if (item.type) metaParts.push(item.type === 'series' ? 'Series' : 'Movie');

  const isRanked = typeof rank === 'number' && rank >= 1 && rank <= 10;
  const rankFontSize = Math.round(height * 0.52);
  const rankOffset = isRanked ? (rank === 10 ? Math.round(width * 0.38) : Math.round(width * 0.25)) : 0;

  return (
    <Pressable
      onPress={() => onPress(item)}
      onHoverIn={Platform.OS === 'web' ? () => setHovered(true) : undefined}
      onHoverOut={Platform.OS === 'web' ? () => setHovered(false) : undefined}
      style={({ pressed }) => [
        styles.container,
        {
          width: width + rankOffset,
          marginRight: gap,
          paddingLeft: rankOffset,
          transform: [{ scale: pressed ? 0.96 : hovered ? 1.035 : 1 }],
        },
        Platform.OS === 'web'
          ? ({
              transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
              cursor: 'pointer',
            } as any)
          : null,
      ]}
    >
      {/* Signature oversized translucent rank numeral behind Top-10 posters */}
      {isRanked ? (
        <Text
          pointerEvents="none"
          style={[
            styles.rankNum,
            {
              fontSize: rankFontSize,
              lineHeight: rankFontSize,
              color: hovered ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.22)',
              left: rank === 10 ? 0 : 2,
              top: height - rankFontSize + Math.round(height * 0.06),
            },
            Platform.OS === 'web'
              ? ({
                  WebkitTextStroke: hovered
                    ? '1.5px rgba(255,255,255,0.55)'
                    : '1.5px rgba(255,255,255,0.24)',
                  color: 'rgba(0,0,0,0.45)',
                  transition: 'all 220ms ease',
                  userSelect: 'none',
                } as any)
              : null,
          ]}
        >
          {rank}
        </Text>
      ) : null}

      <View
        style={[
          styles.posterWrap,
          {
            width,
            height,
            backgroundColor: theme.card,
            borderColor: hovered ? theme.accentBorder : 'rgba(255,255,255,0.09)',
            borderTopColor: hovered ? theme.accentBorder : 'rgba(255,255,255,0.17)',
          },
          hovered && Platform.OS === 'web'
            ? ({
                boxShadow: `0 18px 36px rgba(0, 0, 0, 0.78), 0 0 0 1px ${theme.accentBorder}`,
              } as any)
            : Platform.OS === 'web'
              ? ({ boxShadow: '0 8px 20px rgba(0,0,0,0.42)' } as any)
              : styles.nativeCardShadow,
        ]}
      >
        {item.image && !imgFailed ? (
          <SmartImage
            uri={item.image}
            maxWidth={Math.max(280, Math.round(width * 2.2))}
            style={styles.poster}
            contentFit="cover"
            transition={160}
            onFinalError={() => setImgFailed(true)}
          />
        ) : (
          <View style={[styles.poster, styles.placeholder, { backgroundColor: theme.bgElevated }]}>
            <ScrimGradient
              colors={['rgba(255,255,255,0.05)', 'rgba(255,255,255,0.01)', 'rgba(0,0,0,0.25)']}
            />
            <Film size={24} color={theme.textSubtle} />
            <Text style={[styles.placeholderText, { color: theme.textMuted }]} numberOfLines={3}>
              {item.title}
            </Text>
          </View>
        )}

        <ScrimGradient
          colors={['rgba(0,0,0,0.12)', 'rgba(0,0,0,0)', 'rgba(0,0,0,0.58)']}
          offsets={[0, 0.52, 1]}
        />

        {/* Quick 1-click Bookmark on Hover (Desktop Web) or In-Library indicator */}
        {hovered && onToggleSave ? (
          <Pressable
            hitSlop={6}
            onPress={(e) => {
              e.stopPropagation?.();
              onToggleSave(item);
            }}
            style={[
              styles.libActionBtn,
              {
                backgroundColor: inLibrary ? theme.accent : 'rgba(14,14,18,0.78)',
                borderColor: inLibrary ? theme.accent : 'rgba(255,255,255,0.22)',
              },
            ]}
            accessibilityLabel={inLibrary ? 'Remove from watchlist' : 'Add to watchlist'}
          >
            {inLibrary ? (
              <BookmarkCheck size={12} color={theme.accentFg} />
            ) : (
              <Bookmark size={12} color="#FFFFFF" />
            )}
          </Pressable>
        ) : inLibrary ? (
          <View style={[styles.libBadge, { backgroundColor: theme.accent }]}>
            <Bookmark size={10} color={theme.accentFg} fill={theme.accentFg} />
          </View>
        ) : null}

        {/* Minimal frosted rating pill */}
        {showCardBadges && item.rating ? (
          <View
            style={[
              styles.ratingBadge,
              Platform.OS === 'web'
                ? ({ backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' } as any)
                : null,
            ]}
          >
            <Star size={9} color={theme.gold} fill={theme.gold} />
            <Text style={styles.ratingText}>{item.rating.toFixed(1)}</Text>
          </View>
        ) : showCardBadges && item.cornerTag ? (
          <View
            style={[
              styles.ratingBadge,
              Platform.OS === 'web'
                ? ({ backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)' } as any)
                : null,
            ]}
          >
            <Text style={styles.ratingText} numberOfLines={1}>
              {item.cornerTag}
            </Text>
          </View>
        ) : null}

        {/* Subtle bottom tag only when no rating/corner badge is competing */}
        {showCardBadges && item.tag && !item.rating && !item.cornerTag && !hovered ? (
          <View style={styles.tagPill}>
            <Text style={styles.tagPillText} numberOfLines={1}>
              {item.tag}
            </Text>
          </View>
        ) : null}

        {/* Glass hover play ring */}
        {hovered ? (
          <View style={styles.hoverPlay}>
            <View
              style={[
                styles.hoverPlayCircle,
                { backgroundColor: theme.accent },
                Platform.OS === 'web'
                  ? ({ boxShadow: '0 8px 24px rgba(0,0,0,0.55)' } as any)
                  : null,
              ]}
            >
              <Play
                size={17}
                color={theme.accentFg}
                fill={theme.accentFg}
                style={{ marginLeft: 2 }}
              />
            </View>
          </View>
        ) : null}
      </View>

      <Text
        style={[
          styles.title,
          { color: hovered ? '#FFFFFF' : theme.text },
        ]}
        numberOfLines={1}
      >
        {item.title}
      </Text>
      {metaParts.length > 0 ? (
        <Text style={[styles.meta, { color: theme.textMuted }]} numberOfLines={1}>
          {metaParts.join(' · ')}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'relative',
  },
  rankNum: {
    position: 'absolute',
    fontWeight: '900',
    letterSpacing: -4,
    zIndex: 0,
  },
  posterWrap: {
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    zIndex: 1,
  },
  nativeCardShadow: {
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
  },
  poster: {
    width: '100%',
    height: '100%',
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
    gap: 8,
  },
  placeholderText: {
    fontSize: 11.5,
    textAlign: 'center',
    fontWeight: '600',
  },
  libBadge: {
    position: 'absolute',
    top: 7,
    left: 7,
    width: 21,
    height: 21,
    borderRadius: 10.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  libActionBtn: {
    position: 'absolute',
    top: 7,
    left: 7,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 4,
  },
  ratingBadge: {
    position: 'absolute',
    top: 7,
    right: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6.5,
    paddingVertical: 2.5,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  ratingText: {
    color: '#F4F4F5',
    fontSize: 10,
    fontWeight: '700',
    maxWidth: 68,
  },
  tagPill: {
    position: 'absolute',
    bottom: 7,
    left: 7,
    maxWidth: '84%',
    paddingHorizontal: 6.5,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: 'rgba(10, 10, 14, 0.72)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  tagPillText: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  hoverPlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  hoverPlayCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 13,
    fontWeight: '600',
    marginTop: 8,
    letterSpacing: -0.15,
    zIndex: 1,
  },
  meta: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
    zIndex: 1,
  },
});
