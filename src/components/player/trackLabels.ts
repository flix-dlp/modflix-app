import type { PluginSubtitle } from '@/plugins/types';
import type { PlayerTrack } from './types';

const LANG_NAMES: Record<string, string> = {
  hi: 'Hindi', hin: 'Hindi', hindi: 'Hindi',
  en: 'English', eng: 'English', english: 'English',
  ta: 'Tamil', tam: 'Tamil', tamil: 'Tamil',
  te: 'Telugu', tel: 'Telugu', telugu: 'Telugu',
  ml: 'Malayalam', mal: 'Malayalam', malayalam: 'Malayalam',
  kn: 'Kannada', kan: 'Kannada', kannada: 'Kannada',
  bn: 'Bengali', ben: 'Bengali', bengali: 'Bengali',
  mr: 'Marathi', mar: 'Marathi', marathi: 'Marathi',
  gu: 'Gujarati', guj: 'Gujarati', gujarati: 'Gujarati',
  pa: 'Punjabi', pan: 'Punjabi', punjabi: 'Punjabi',
  ur: 'Urdu', urd: 'Urdu', urdu: 'Urdu',
  ja: 'Japanese', jpn: 'Japanese', japanese: 'Japanese',
  ko: 'Korean', kor: 'Korean', korean: 'Korean',
  zh: 'Chinese', zho: 'Chinese', chi: 'Chinese', chinese: 'Chinese',
  es: 'Spanish', spa: 'Spanish', spanish: 'Spanish',
  fr: 'French', fra: 'French', fre: 'French', french: 'French',
  de: 'German', deu: 'German', ger: 'German', german: 'German',
  it: 'Italian', ita: 'Italian', italian: 'Italian',
  pt: 'Portuguese', por: 'Portuguese', portuguese: 'Portuguese',
  ru: 'Russian', rus: 'Russian', russian: 'Russian',
  ar: 'Arabic', ara: 'Arabic', arabic: 'Arabic',
  tr: 'Turkish', tur: 'Turkish', turkish: 'Turkish',
  id: 'Indonesian', ind: 'Indonesian', indonesian: 'Indonesian',
  th: 'Thai', tha: 'Thai', thai: 'Thai',
  vi: 'Vietnamese', vie: 'Vietnamese', vietnamese: 'Vietnamese',
};

function isUnknownLabel(val?: string | null): boolean {
  const s = String(val || '').trim().toLowerCase();
  return !s || s === 'und' || s === 'unk' || s === 'unknown' || s === 'none' || s === 'null';
}

export function formatLanguageName(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (isUnknownLabel(clean)) return '';
  const lower = clean.toLowerCase();
  if (LANG_NAMES[lower]) return LANG_NAMES[lower];
  const prefix = lower.split(/[-_\s]/)[0];
  if (LANG_NAMES[prefix]) return LANG_NAMES[prefix];
  return clean.length <= 3 ? clean.toUpperCase() : clean;
}

export function formatTrackDisplay(track: PlayerTrack, fallbackIdx: number): string {
  const rawTitle = String(track.title || '').replace(/^(?:\[\d+\]|\d+\.)\s*/, '').trim();
  const prettyLang = formatLanguageName(track.lang);
  const prettyTitle = formatLanguageName(rawTitle);

  if (prettyTitle && !/^(audio|subtitle)\s*#?\d+$/i.test(rawTitle)) {
    return prettyTitle;
  }
  if (prettyLang) {
    return prettyLang;
  }
  if (!isUnknownLabel(rawTitle)) {
    return rawTitle;
  }
  return track.type === 'audio' ? `Audio ${fallbackIdx + 1}` : `Subtitle ${fallbackIdx + 1}`;
}

export function formatTrackChipLabel(track: PlayerTrack | null, fallback: string): string {
  if (!track) return fallback;
  const label = formatTrackDisplay(track, 0);
  if (label.length <= 12) return label;
  return `${label.slice(0, 11)}…`;
}

export interface ParsedHlsManifestTracks {
  audios: { name: string; lang?: string }[];
  subtitles: PluginSubtitle[];
}

function resolveUri(rawUri: string, baseUrl: string): string {
  if (!rawUri || /^https?:\/\//i.test(rawUri) || !baseUrl) return rawUri;
  try {
    return new URL(rawUri, baseUrl).href;
  } catch {
    if (rawUri.startsWith('/')) {
      const m = baseUrl.match(/^(https?:\/\/[^/]+)/);
      return m ? `${m[1]}${rawUri}` : rawUri;
    }
    return `${baseUrl.replace(/\/[^/]*$/, '/')}${rawUri}`;
  }
}

export function parseHlsMasterTracks(m3u8Text: string, baseUrl: string): ParsedHlsManifestTracks {
  const audios: { name: string; lang?: string }[] = [];
  const subtitles: PluginSubtitle[] = [];
  const seenSub = new Set<string>();
  const lines = String(m3u8Text || '').split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('#EXT-X-MEDIA:TYPE=AUDIO')) {
      const rawName = line.match(/NAME="([^"]+)"/)?.[1]?.replace(/^(?:\[\d+\]|\d+\.)\s*/, '').trim() || '';
      const rawLang = line.match(/LANGUAGE="([^"]+)"/)?.[1]?.trim() || '';
      const name = formatLanguageName(rawName) || formatLanguageName(rawLang) || `Audio ${audios.length + 1}`;
      audios.push({ name, lang: isUnknownLabel(rawLang) ? undefined : rawLang });
    } else if (line.startsWith('#EXT-X-MEDIA:TYPE=SUBTITLES')) {
      const rawName = line.match(/NAME="([^"]+)"/)?.[1]?.replace(/^(?:\[\d+\]|\d+\.)\s*/, '').trim() || '';
      const rawLang = line.match(/LANGUAGE="([^"]+)"/)?.[1]?.trim() || '';
      const uri = line.match(/URI="([^"]+)"/)?.[1]?.trim();
      if (!uri) continue;
      const directVtt = resolveUri(uri.replace(/\.m3u8(?=\?|$)/i, '.vtt'), baseUrl);
      if (!directVtt || seenSub.has(directVtt)) continue;
      seenSub.add(directVtt);
      subtitles.push({
        url: directVtt,
        language: isUnknownLabel(rawLang) ? 'en' : rawLang,
        name: formatLanguageName(rawName) || formatLanguageName(rawLang) || `Subtitle ${subtitles.length + 1}`,
      });
    }
  }

  return { audios, subtitles };
}
