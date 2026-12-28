import React, { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

interface ScrimGradientProps {
  colors: string[];
  offsets?: number[];
  direction?: 'vertical' | 'horizontal' | 'diagonal';
}

/**
 * Cross-platform linear gradient overlay backed by react-native-svg.
 * Uses an explicit viewBox so gradients stretch seamlessly on Android, iOS, and mobile browsers.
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
              return <Stop key={idx} offset={String(offset)} stopColor={c} />;
            })}
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="1" height="1" fill={`url(#${gradId})`} />
      </Svg>
    </View>
  );
}
