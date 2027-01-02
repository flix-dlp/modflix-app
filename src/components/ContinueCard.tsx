import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Play, X } from 'lucide-react-native';
import { ScrimGradient } from '@/components/ScrimGradient';
import { SmartImage } from '@/components/SmartImage';
import type { WatchProgressItem } from '@/plugins/types';
import { radius, useTheme } from '@/theme';

function formatMinutesLeft(position: number, duration: number): string {
  if (!duration || duration <= 0) return '';
  const left = Math.max(0, duration - position);
  const mins = Math.ceil(left / 60);
  if (mins <= 1) return '<1m left';
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m left` : `${h}h left`;
  }
  return `${mins}m left`;
}

interface ContinueCardProps {
  item: WatchProgressItem;
  width?: number;
  onPress: (item: WatchProgressItem) => void;
  onRemove?: (key: string) => void;
  marginRight?: number;
}

export function ContinueCard({
  item,
  width = 256,
  onPress,
  onRemove,
  marginRight = 14,
}: ContinueCardProps) {
  const theme = useTheme();
  const [hovered, setHovered] = useState(false);
  const height = Math.round(width * (9 / 16));
  const pct =
    item.duration > 0
      ? Math.max(4, Math.min(100, (item.position / item.duration) * 100))
      : 8;
  const remaining = formatMinutesLeft(item.position, item.duration);

  return (
    <Pressable
      onPress={() => onPress(item)}
      onHoverIn={Platform.OS === 'web' ? () => setHovered(true) : undefined}
      onHoverOut={Platform.OS === 'web' ? () => setHovered(false) : undefined}
      style={({ pressed }) => [
        {
          width,
          marginRight,
          transform: [{ scale: pressed ? 0.97 : hovered ? 1.02 : 1 }],
        },
        Platform.OS === 'web'
          ? ({ transition: 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)', cursor: 'pointer' } as any)
          : null,
      ]}
    >
      <View
        style={[
          styles.mediaWrap,
          {
            width,
            height,
            backgroundColor: theme.card,
            borderColor: hovered ? theme.accentBorder : theme.cardBorder,
          },
        ]}
      >
        {item.image ? (
          <SmartImage
            uri={item.image}
            maxWidth={540}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={160}
          />
        ) : null}

        <ScrimGradient
          colors={['rgba(0,0,0,0.08)', 'rgba(0,0,0,0.18)', 'rgba(0,0,0,0.88)']}
          offsets={[0, 0.45, 1]}
        />

        {onRemove ? (
          <Pressable
            hitSlop={8}
            style={styles.removeBtn}
            onPress={(e) => {
              e.stopPropagation?.();
              onRemove(item.key);
            }}
          >
            <X size={13} color="#FFF" />
          </Pressable>
        ) : null}

        <View style={styles.bottomOverlay}>
          <View style={styles.overlayTextCol}>
            <Text style={styles.overlayTitle} numberOfLines={1}>
              {item.title}
            </Text>
            <Text style={styles.overlaySub} numberOfLines={1}>
              {item.episodeTitle || item.provider.toUpperCase()}
              {remaining ? ` · ${remaining}` : ` · ${Math.round(pct)}%`}
            </Text>
          </View>
          <View
            style={[
              styles.playCircle,
              {
                backgroundColor: hovered ? theme.accent : 'rgba(255,255,255,0.2)',
                borderColor: hovered ? theme.accent : 'rgba(255,255,255,0.34)',
              },
            ]}
          >
            <Play
              size={13}
              color={hovered ? theme.accentFg : '#FFF'}
              fill={hovered ? theme.accentFg : '#FFF'}
              style={{ marginLeft: 1.5 }}
            />
          </View>
        </View>

        <View style={styles.progressTrack}>
          <View
            style={[
              styles.progressFill,
              { width: `${pct}%`, backgroundColor: theme.accent },
            ]}
          />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  mediaWrap: {
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1,
    justifyContent: 'flex-end',
  },
  removeBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomOverlay: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 12,
    paddingBottom: 12,
  },
  overlayTextCol: {
    flex: 1,
    gap: 2,
  },
  overlayTitle: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  overlaySub: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 11,
    fontWeight: '500',
  },
  playCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    height: 3,
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  progressFill: {
    height: 3,
  },
});
