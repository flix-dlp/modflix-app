import React, { useEffect, useState } from 'react';
import { Image, type ImageProps } from 'expo-image';

export function normalizeImageUrl(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('//')) return `https:${s}`;
  if (/^http:\/\/image\.tmdb\.org\//i.test(s)) {
    return s.replace(/^http:\/\//i, 'https://');
  }
  if (/^http:\/\/[a-z0-9.-]*aoneroom\.com\//i.test(s)) {
    return s.replace(/^http:\/\//i, 'https://');
  }
  return s;
}

export function isTmdbImageUrl(raw?: string | null): boolean {
  return /^https?:\/\/(?:image\.tmdb\.org|media\.themoviedb\.org)\//i.test(
    normalizeImageUrl(raw)
  );
}

export function isMovieBoxCdnUrl(raw?: string | null): boolean {
  return /^https?:\/\/[a-z0-9.-]*aoneroom\.com\//i.test(normalizeImageUrl(raw));
}

export function buildWsrvMirrorUrl(raw?: string | null, maxWidth = 380): string {
  const clean = normalizeImageUrl(raw);
  if (!clean || !/^https?:\/\//i.test(clean)) return '';
  if (/^https?:\/\/wsrv\.nl\//i.test(clean)) return '';
  const w = Math.max(120, Math.min(1080, Math.round(maxWidth)));
  return `https://wsrv.nl/?url=${encodeURIComponent(clean)}&output=webp&q=76&w=${w}&il`;
}

interface SmartImageProps extends Omit<ImageProps, 'source'> {
  uri?: string | null;
  maxWidth?: number;
  onFinalError?: () => void;
}

/**
 * Fast, reliable image loader for Android & Web:
 * - MovieBox CDN (`*.aoneroom.com`) raw posters can be 200KB–600KB+ each and stall on mobile data.
 *   Routing through Cloudflare `wsrv.nl` WebP resize shrinks them 10x–25x (~20–30KB) and caches
 *   at the edge globally, with instant fallback to the raw `aoneroom.com` URL on error.
 * - TMDB images also route through Cloudflare `wsrv.nl` first (bypasses ISP DPI resets).
 * - Uses `memory-disk` cache and `recyclingKey` so scrolling stays instant and flicker-free.
 */
export function SmartImage({
  uri,
  maxWidth = 360,
  onFinalError,
  onError,
  transition = 150,
  ...rest
}: SmartImageProps) {
  const normalized = normalizeImageUrl(uri);
  const preferMirror = isMovieBoxCdnUrl(normalized) || isTmdbImageUrl(normalized);
  const mirrorUri = buildWsrvMirrorUrl(normalized, maxWidth);

  const firstUri = preferMirror && mirrorUri ? mirrorUri : normalized;
  const secondUri = preferMirror && mirrorUri ? normalized : mirrorUri;

  const [stage, setStage] = useState<'first' | 'second' | 'failed'>('first');

  useEffect(() => {
    setStage('first');
  }, [normalized, maxWidth]);

  if (!normalized || stage === 'failed') {
    return null;
  }

  const activeUri = stage === 'second' ? secondUri : firstUri;
  if (!activeUri) return null;

  return (
    <Image
      {...rest}
      key={activeUri}
      source={{ uri: activeUri }}
      recyclingKey={rest.recyclingKey || normalized}
      cachePolicy={rest.cachePolicy || 'memory-disk'}
      transition={transition}
      onError={(e) => {
        if (stage === 'first' && secondUri && secondUri !== firstUri) {
          setStage('second');
          return;
        }
        setStage('failed');
        onError?.(e);
        onFinalError?.();
      }}
    />
  );
}
