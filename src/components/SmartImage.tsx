import React, { useEffect, useState } from 'react';
import { Image, type ImageProps } from 'expo-image';

export function normalizeImageUrl(raw?: string | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('//')) return `https:${s}`;
  if (/^http:\/\/image\.tmdb\.org\//i.test(s)) {
    return s.replace(/^http:\/\//i, 'https://');
  }
  return s;
}

export function isTmdbImageUrl(raw?: string | null): boolean {
  return /^https?:\/\/(?:image\.tmdb\.org|media\.themoviedb\.org)\//i.test(
    normalizeImageUrl(raw)
  );
}

export function buildWsrvMirrorUrl(raw?: string | null): string {
  const clean = normalizeImageUrl(raw);
  if (!clean || !/^https?:\/\//i.test(clean)) return '';
  if (/^https?:\/\/wsrv\.nl\//i.test(clean)) return '';
  return `https://wsrv.nl/?url=${encodeURIComponent(clean)}&output=jpg&q=85`;
}

interface SmartImageProps extends Omit<ImageProps, 'source'> {
  uri?: string | null;
  onFinalError?: () => void;
}

/**
 * Reliable image loader for Android & Web:
 * - Routes TMDB images through Cloudflare wsrv.nl first (avoids Jio/Airtel DPI resets
 *   on *.tmdb.org / *.themoviedb.org that stall for 30s before failing).
 * - Falls back to the alternate URL on load error and uses `key={activeUri}` so
 *   expo-image cleanly resets internal error state.
 * - Resets stage whenever `uri` prop changes (fixes recycled list card bugs).
 */
export function SmartImage({ uri, onFinalError, onError, ...rest }: SmartImageProps) {
  const normalized = normalizeImageUrl(uri);
  const preferMirror = isTmdbImageUrl(normalized);
  const firstUri = preferMirror ? buildWsrvMirrorUrl(normalized) || normalized : normalized;
  const secondUri = preferMirror ? normalized : buildWsrvMirrorUrl(normalized);

  const [stage, setStage] = useState<'first' | 'second' | 'failed'>('first');

  useEffect(() => {
    setStage('first');
  }, [normalized]);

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
      cachePolicy={rest.cachePolicy || 'memory-disk'}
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
