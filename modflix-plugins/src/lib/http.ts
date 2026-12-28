export function parseJsonSafe(raw: any): any {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'object') return raw;
  const s = String(raw).trim();
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

export function formatBytes(bytes: any): string {
  const n = Number(bytes);
  if (!n || !isFinite(n) || n <= 0) return '';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)} GB`;
  return `${Math.round(n / 1_000_000)} MB`;
}

export function mimeFromSubUrl(url: string): 'application/x-subrip' | 'application/ttml+xml' | 'text/vtt' {
  const u = String(url || '').toLowerCase();
  if (/\.srt(?:$|[?#])/.test(u)) return 'application/x-subrip';
  if (/\.ttml(?:$|[?#])/.test(u)) return 'application/ttml+xml';
  return 'text/vtt';
}

export function qualitySortValue(q?: string): number {
  const s = String(q || '').toLowerCase();
  if (s.includes('4k') || s.includes('2160')) return 2160;
  const m = s.match(/(\d{3,4})/);
  return m ? Number(m[1]) : 0;
}

export function normalizeQualityLabel(raw?: string | number): string {
  const s = String(raw || '').toUpperCase();
  if (/\b(?:2160P?|4K|UHD)\b/.test(s)) return '4K';
  if (/\b1440P?\b/.test(s)) return '1440p';
  if (/\b1080P?\b/.test(s)) return '1080p';
  if (/\b720P?\b/.test(s)) return '720p';
  if (/\b480P?\b/.test(s)) return '480p';
  if (/\b360P?\b/.test(s)) return '360p';
  const pm = s.match(/\b(\d{3,4})P\b/);
  return pm ? `${pm[1]}p` : 'HD';
}
