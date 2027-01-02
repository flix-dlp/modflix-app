import React, { useEffect, useState } from 'react';
import { Image, type ImageProps } from 'expo-image';

export function normalizeImageUrl(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('//')) return `https:${s}`;
  if (/^http:\/\/image\.tmdb\.org\//i.test(s)) {
    return s.replace(/^http:\/\//i, 'https://');
  }
  if (/^http:\/\/(?:pbcdnw|pbcdn|h5cdn)\.aoneroom\.com\//i.test(s)) {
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

export function buildMovieBoxFastUrl(raw?: string | null, maxWidth = 400): string {
  const clean = normalizeImageUrl(raw);
  if (!clean || !isMovieBoxCdnUrl(clean)) return '';
  // Skip if already processed or has query params
  if (clean.includes('x-oss-process=') || clean.includes('?')) return clean;
  const w = Math.max(120, Math.min(1280, Math.round(maxWidth)));
  return `${clean}?x-oss-process=image/resize,w_${w}/format,webp/quality,q_78`;
}

export function buildWsrvMirrorUrl(raw?: string | null, maxWidth = 480): string {
  const clean = normalizeImageUrl(raw);
  if (!clean || !/^https?:\/\//i.test(clean)) return '';
  if (/^https?:\/\/wsrv\.nl\//i.test(clean)) return '';
  const w = Math.max(120, Math.min(1280, Math.round(maxWidth)));
  return `https://wsrv.nl/?url=${encodeURIComponent(clean)}&output=webp&q=78&w=${w}`;
}

interface SmartImageProps extends Omit<ImageProps, 'source'> {
  uri?: string | null;
  maxWidth?: number;
  onFinalError?: () => void;
}

/**
 * Fast, ISP-resilient image loader for Android & Web:
 * - MovieBox CDN (`*.aoneroom.com`): requests native OSS WebP resize (~5x smaller & 3x+ faster!),
 *   falling back to Cloudflare `wsrv.nl` WebP, then direct raw URL if needed.
 * - TMDB images: routes through Cloudflare `wsrv.nl` WebP first (bypasses ISP DPI resets).
 * - Uses `memory-disk` cache and `recyclingKey` so list scrolling stays crisp and instant.
 */
export function SmartImage({
  uri,
  maxWidth = 420,
  onFinalError,
  onError,
  transition = 180,
  ...rest
}: SmartImageProps) {
  const normalized = normalizeImageUrl(uri);
  const isTmdb = isTmdbImageUrl(normalized);
  const isMb = isMovieBoxCdnUrl(normalized);

  let firstUri = normalized;
  let secondUri = '';
  let thirdUri = '';

  if (isMb) {
    firstUri = buildMovieBoxFastUrl(normalized, maxWidth) || normalized;
    secondUri = buildWsrvMirrorUrl(normalized, maxWidth);
    thirdUri = normalized;
  } else if (isTmdb) {
    firstUri = buildWsrvMirrorUrl(normalized, maxWidth) || normalized;
    secondUri = normalized;
  } else if (normalized) {
    secondUri = buildWsrvMirrorUrl(normalized, maxWidth);
  }

  const [stage, setStage] = useState<'first' | 'second' | 'third' | 'failed'>('first');

  useEffect(() => {
    setStage('first');
  }, [normalized, maxWidth]);

  if (!normalized || stage === 'failed') {
    return null;
  }

  const activeUri =
    stage === 'third' ? thirdUri : stage === 'second' ? secondUri : firstUri;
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
        if (stage === 'second' && thirdUri && thirdUri !== secondUri) {
          setStage('third');
          return;
        }
        setStage('failed');
        onError?.(e);
        onFinalError?.();
      }}
    />
  );
}
