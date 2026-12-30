import React, { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

interface ScrimGradientProps {
  colors: string[];
  offsets?: number[];
  direction?: 'vertical' | 'horizontal' | 'diagonal';
}

function parseStopColor(raw: string): { color: string; opacity: number } {
  const s = String(raw || '').trim();
  if (!s || s.toLowerCase() === 'transparent') {
    return { color: '#000000', opacity: 0 };
  }

  const rgbaMatch = s.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i
  );
  if (rgbaMatch) {
    const r = Math.max(0, Math.min(255, Math.round(Number(rgbaMatch[1]))));
    const g = Math.max(0, Math.min(255, Math.round(Number(rgbaMatch[2]))));
    const b = Math.max(0, Math.min(255, Math.round(Number(rgbaMatch[3]))));
    const a =
      rgbaMatch[4] !== undefined
        ? Math.max(0, Math.min(1, Number(rgbaMatch[4])))
        : 1;
    return { color: `rgb(${r},${g},${b})`, opacity: a };
  }

  const hex = s.startsWith('#') ? s.slice(1) : '';
  if (hex.length === 8) {
    const rgb = `#${hex.slice(0, 6)}`;
    const a = Math.max(0, Math.min(1, parseInt(hex.slice(6, 8), 16) / 255));
    return { color: rgb, opacity: Number.isFinite(a) ? a : 1 };
  }
  if (hex.length === 4) {
    const r = hex[0] + hex[0];
    const g = hex[1] + hex[1];
    const b = hex[2] + hex[2];
    const a = Math.max(0, Math.min(1, parseInt(hex[3] + hex[3], 16) / 255));
    return { color: `#${r}${g}${b}`, opacity: Number.isFinite(a) ? a : 1 };
  }

  return { color: s, opacity: 1 };
}

/**
 * Cross-platform linear gradient overlay backed by react-native-svg.
 * Extracts alpha into explicit `stopOpacity` because react-native-svg strips
 * alpha from `stopColor` (extractGradient.ts masks color & 0x00ffffff),
 * which otherwise renders rgba(0,0,0,0) as solid opaque black on Android.
 */
export function ScrimGradient({
  colors,
  offsets,
  direction = 'vertical',
}: ScrimGradientProps) {
  const rawId = useId();
  const gradId = `g_${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const x2 = direction === 'horizontal' ? '1' : direction === 'diagonal' ? '0.6' : '0';
  const y2 = direction === 'horizontal' ? '0' : '1';

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        style={StyleSheet.absoluteFill}
      >
        <Defs>
          <LinearGradient id={gradId} x1="0" y1="0" x2={x2} y2={y2}>
            {colors.map((c, idx) => {
              const offset =
                offsets?.[idx] ?? (colors.length === 1 ? 0 : idx / (colors.length - 1));
              const parsed = parseStopColor(c);
              return (
                <Stop
                  key={idx}
                  offset={String(offset)}
                  stopColor={parsed.color}
                  stopOpacity={parsed.opacity}
                />
              );
            })}
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="1" height="1" fill={`url(#${gradId})`} />
      </Svg>
    </View>
  );
}
