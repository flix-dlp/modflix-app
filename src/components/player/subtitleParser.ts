export interface SubtitleCue {
  start: number; // seconds
  end: number; // seconds
  text: string;
}

function parseTimestamp(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    const h = parseFloat(parts[0]) || 0;
    const m = parseFloat(parts[1]) || 0;
    const s = parseFloat(parts[2]) || 0;
    return h * 3600 + m * 60 + s;
  }
  if (parts.length === 2) {
    const m = parseFloat(parts[0]) || 0;
    const s = parseFloat(parts[1]) || 0;
    return m * 60 + s;
  }
  return NaN;
}

function cleanCueText(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/\{\\[^}]*\}/g, '') // strip ASS inline override tags if present
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

/**
 * Parses SRT or WebVTT subtitle content into sorted cues.
 */
export function parseSubtitleText(input: string): SubtitleCue[] {
  if (!input) return [];
  const normalized = input
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  const blocks = normalized.split(/\n{2,}/);
  const cues: SubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    if (lines.length === 0) continue;

    // Skip WEBVTT / NOTE / STYLE header blocks
    const firstTrim = lines[0].trim();
    if (/^(WEBVTT|NOTE\b|STYLE\b|REGION\b)/i.test(firstTrim)) continue;

    let timeIdx = -1;
    for (let i = 0; i < Math.min(lines.length, 3); i++) {
      if (lines[i].includes('-->')) {
        timeIdx = i;
        break;
      }
    }
    if (timeIdx === -1) continue;

    const timeParts = lines[timeIdx].split('-->');
    if (timeParts.length < 2) continue;

    const start = parseTimestamp(timeParts[0]);
    const endRaw = timeParts[1].trim().split(/\s+/)[0];
    const end = parseTimestamp(endRaw);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;

    const text = cleanCueText(lines.slice(timeIdx + 1).join('\n'));
    if (!text) continue;
    cues.push({ start, end, text });
  }

  cues.sort((a, b) => a.start - b.start);
  return cues;
}

/**
 * Finds the currently active subtitle cue text at `timeSec` via binary search.
 */
export function findActiveCueText(cues: SubtitleCue[], timeSec: number): string {
  if (!cues.length || !Number.isFinite(timeSec)) return '';
  let lo = 0;
  let hi = cues.length - 1;
  let candidate = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].start <= timeSec) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (candidate < 0) return '';
  const active: string[] = [];
  // Scan slightly backward for overlapping cues
  for (let i = candidate; i >= Math.max(0, candidate - 4); i--) {
    const c = cues[i];
    if (c.start <= timeSec && c.end >= timeSec) {
      active.unshift(c.text);
    }
  }
  return active.join('\n');
}
