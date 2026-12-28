import { useMemo } from 'react';
import { useAppStore } from '@/store/useAppStore';

export type AccentPresetId =
  | 'white'
  | 'ocean'
  | 'amber'
  | 'emerald'
  | 'violet'
  | 'crimson';
export type SurfacePresetId = 'oled' | 'obsidian';
export type HeroStyleId = 'fullbleed' | 'card';

export interface AccentPreset {
  id: AccentPresetId;
  label: string;
  accent: string;
  accentBright: string;
  accentFg: string;
  accentSoft: string;
  accentGlow: string;
  accentBorder: string;
}

/**
 * ModFlix accent palette.
 */
export const ACCENT_PRESETS: AccentPreset[] = [
  {
    id: 'white',
    label: 'Pure White',
    accent: '#FFFFFF',
    accentBright: '#FFFFFF',
    accentFg: '#0D0D0D',
    accentSoft: 'rgba(255, 255, 255, 0.14)',
    accentGlow: 'rgba(255, 255, 255, 0.2)',
    accentBorder: 'rgba(255, 255, 255, 0.28)',
  },
  {
    id: 'ocean',
    label: 'Arctic Blue',
    accent: '#3185F5',
    accentBright: '#4DE3FF',
    accentFg: '#FFFFFF',
    accentSoft: 'rgba(49, 133, 245, 0.18)',
    accentGlow: 'rgba(77, 227, 255, 0.28)',
    accentBorder: 'rgba(77, 227, 255, 0.42)',
  },
  {
    id: 'amber',
    label: 'Gold',
    accent: '#E8A91C',
    accentBright: '#FFD45C',
    accentFg: '#111111',
    accentSoft: 'rgba(232, 169, 28, 0.18)',
    accentGlow: 'rgba(255, 212, 92, 0.28)',
    accentBorder: 'rgba(255, 212, 92, 0.42)',
  },
  {
    id: 'emerald',
    label: 'Jade',
    accent: '#22D37C',
    accentBright: '#7BF08D',
    accentFg: '#111111',
    accentSoft: 'rgba(34, 211, 124, 0.18)',
    accentGlow: 'rgba(123, 240, 141, 0.28)',
    accentBorder: 'rgba(123, 240, 141, 0.42)',
  },
  {
    id: 'violet',
    label: 'Rose Violet',
    accent: '#8E24AA',
    accentBright: '#EC70A9',
    accentFg: '#FFFFFF',
    accentSoft: 'rgba(142, 36, 170, 0.2)',
    accentGlow: 'rgba(236, 112, 169, 0.28)',
    accentBorder: 'rgba(236, 112, 169, 0.44)',
  },
  {
    id: 'crimson',
    label: 'Crimson',
    accent: '#E53935',
    accentBright: '#FF5252',
    accentFg: '#FFFFFF',
    accentSoft: 'rgba(229, 57, 53, 0.18)',
    accentGlow: 'rgba(255, 82, 82, 0.32)',
    accentBorder: 'rgba(255, 82, 82, 0.44)',
  },
];

export interface SurfacePalette {
  bg: string;
  bgElevated: string;
  card: string;
  cardHover: string;
  glass: string;
  glassStrong: string;
  cardBorder: string;
  cardBorderStrong: string;
}

/**
 * ModFlix surface hierarchy:
 * - oled: AMOLED Pure Black #000000
 * - obsidian: Deep Dark #0D0D0D / #1A1A1A / #242424
 */
export const SURFACE_PRESETS: Record<SurfacePresetId, SurfacePalette> = {
  oled: {
    bg: '#000000',
    bgElevated: '#0F0F12',
    card: '#18181C',
    cardHover: '#222228',
    glass: 'rgba(15, 15, 18, 0.82)',
    glassStrong: 'rgba(15, 15, 18, 0.94)',
    cardBorder: 'rgba(255, 255, 255, 0.08)',
    cardBorderStrong: 'rgba(255, 255, 255, 0.14)',
  },
  obsidian: {
    bg: '#0D0D0D',
    bgElevated: '#1A1A1A',
    card: '#242424',
    cardHover: '#2E2E2E',
    glass: 'rgba(26, 26, 26, 0.84)',
    glassStrong: 'rgba(26, 26, 26, 0.95)',
    cardBorder: 'rgba(255, 255, 255, 0.08)',
    cardBorderStrong: 'rgba(255, 255, 255, 0.14)',
  },
};

export const colors = {
  ...SURFACE_PRESETS.obsidian,
  text: '#FFFFFF',
  textSecondary: '#D4D4D8',
  textMuted: '#9999A1',
  textSubtle: '#62626B',
  accent: '#FFFFFF',
  accentBright: '#FFFFFF',
  accentFg: '#0D0D0D',
  accentSoft: 'rgba(255, 255, 255, 0.14)',
  accentGlow: 'rgba(255, 255, 255, 0.2)',
  accentBorder: 'rgba(255, 255, 255, 0.28)',
  gold: '#F5C518',
  goldSoft: 'rgba(245, 197, 24, 0.15)',
  emerald: '#22D37C',
  emeraldSoft: 'rgba(34, 211, 124, 0.15)',
  sky: '#4DE3FF',
  skySoft: 'rgba(77, 227, 255, 0.15)',
  violet: '#EC70A9',
  violetSoft: 'rgba(236, 112, 169, 0.16)',
  amber: '#FFD45C',
  amberSoft: 'rgba(255, 212, 92, 0.16)',
  danger: '#FF5252',
  dangerSoft: 'rgba(255, 82, 82, 0.16)',
  overlay: 'rgba(0, 0, 0, 0.82)',
};

export interface AppThemeColors extends SurfacePalette {
  text: string;
  textSecondary: string;
  textMuted: string;
  textSubtle: string;
  accent: string;
  accentBright: string;
  accentFg: string;
  accentSoft: string;
  accentGlow: string;
  accentBorder: string;
  gold: string;
  goldSoft: string;
  emerald: string;
  emeraldSoft: string;
  sky: string;
  skySoft: string;
  violet: string;
  violetSoft: string;
  amber: string;
  amberSoft: string;
  danger: string;
  dangerSoft: string;
  overlay: string;
  accentPresetId: AccentPresetId;
  surfacePresetId: SurfacePresetId;
}

export function getThemeColors(
  surfaceId: SurfacePresetId = 'oled',
  accentId: AccentPresetId = 'white'
): AppThemeColors {
  const surface = SURFACE_PRESETS[surfaceId] || SURFACE_PRESETS.obsidian;
  const preset = ACCENT_PRESETS.find((p) => p.id === accentId) || ACCENT_PRESETS[0];
  return {
    ...colors,
    ...surface,
    accent: preset.accent,
    accentBright: preset.accentBright,
    accentFg: preset.accentFg,
    accentSoft: preset.accentSoft,
    accentGlow: preset.accentGlow,
    accentBorder: preset.accentBorder,
    accentPresetId: preset.id,
    surfacePresetId: surfaceId,
  };
}

export function useTheme(): AppThemeColors {
  const surface = useAppStore((s) => s.appearance.surface);
  const accent = useAppStore((s) => s.appearance.accent);
  return useMemo(() => getThemeColors(surface, accent), [surface, accent]);
}

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
};

// Shared radius tokens
export const radius = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  pill: 999,
};

export function qualityColor(q?: string): { fg: string; bg: string; border: string } {
  const s = String(q || '').toUpperCase();
  if (s.includes('4K') || s.includes('2160')) {
    return {
      fg: '#FFD45C',
      bg: 'rgba(232, 169, 28, 0.16)',
      border: 'rgba(255, 212, 92, 0.36)',
    };
  }
  if (s.includes('1080')) {
    return {
      fg: '#7BF08D',
      bg: 'rgba(34, 211, 124, 0.15)',
      border: 'rgba(123, 240, 141, 0.34)',
    };
  }
  if (s.includes('720')) {
    return {
      fg: '#4DE3FF',
      bg: 'rgba(49, 133, 245, 0.16)',
      border: 'rgba(77, 227, 255, 0.34)',
    };
  }
  return {
    fg: '#D4D4D8',
    bg: 'rgba(255, 255, 255, 0.08)',
    border: 'rgba(255, 255, 255, 0.14)',
  };
}

export function providerTypeBadge(type: 'global' | 'india' | 'anime'): {
  label: string;
  fg: string;
  bg: string;
} {
  if (type === 'anime') {
    return { label: 'ANIME', fg: '#FFD45C', bg: 'rgba(232, 169, 28, 0.16)' };
  }
  if (type === 'india') {
    return { label: 'INDIA', fg: '#7BF08D', bg: 'rgba(34, 211, 124, 0.15)' };
  }
  return { label: 'GLOBAL', fg: '#4DE3FF', bg: 'rgba(49, 133, 245, 0.16)' };
}

export function rgbaFromHex(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(0,0,0,${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
