import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { getDevProxyBase } from '@/plugins/http';
import type { PluginStream } from '@/plugins/types';

export type DownloadStatus =
  | 'downloading'
  | 'paused'
  | 'remuxing'
  | 'completed'
  | 'failed';

export type DownloadMode = 'hls' | 'direct';
export type ThreadCount = 2 | 4 | 8 | 16;

export const THREAD_OPTIONS: ThreadCount[] = [2, 4, 8, 16];

export interface DownloadItem {
  id: string;
  title: string;
  episodeTitle?: string;
  providerId: string;
  providerName: string;
  quality: string;
  streamType: string;
  mode: DownloadMode;
  threads: number;
  image?: string;
  url: string;
  headers: Record<string, string>;
  filename: string;
  status: DownloadStatus;
  progress: number; // 0..1
  bytesWritten: number;
  totalBytes: number;
  speedBps?: number;
  etaSec?: number | null;
  segDone?: number;
  segTotal?: number;
  localUri?: string;
  outputExt?: string;
  error?: string;
  createdAt: number;
}

interface NativeJobCtrl {
  paused: boolean;
  cancelled: boolean;
  aborts: Set<() => void>;
  abortAll: () => void;
}

const activeResumables = new Map<string, FileSystem.DownloadResumable>();
const activeNativeControllers = new Map<string, NativeJobCtrl>();

async function downloadFileWithTimeout(
  url: string,
  destUri: string,
  headers: Record<string, string>,
  ctrl: NativeJobCtrl,
  timeoutMs = 25000
): Promise<{ status: number; size: number }> {
  const partUri = `${destUri}.part`;
  await FileSystem.deleteAsync(partUri, { idempotent: true }).catch(() => {});

  const resumable = FileSystem.createDownloadResumable(url, partUri, { headers });
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const abort = () => {
    resumable.pauseAsync().catch(() => {});
  };
  ctrl.aborts.add(abort);

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      abort();
      reject(new Error('Segment download timed out'));
    }, timeoutMs);
  });

  try {
    const dlPromise = resumable.downloadAsync();
    const res = await Promise.race([dlPromise, timeoutPromise]);
    if (timedOut) throw new Error('Segment download timed out');
    if (ctrl.paused || ctrl.cancelled) {
      await FileSystem.deleteAsync(partUri, { idempotent: true }).catch(() => {});
      return { status: 0, size: 0 };
    }
    if (!res) throw new Error('Download aborted');
    if (res.status < 200 || res.status >= 300) {
      await FileSystem.deleteAsync(partUri, { idempotent: true }).catch(() => {});
      return { status: res.status, size: 0 };
    }
    const info = await FileSystem.getInfoAsync(partUri);
    const sz = info.exists ? info.size || 0 : 0;
    if (sz <= 0) {
      await FileSystem.deleteAsync(partUri, { idempotent: true }).catch(() => {});
      throw new Error('Empty segment received');
    }
    await FileSystem.deleteAsync(destUri, { idempotent: true }).catch(() => {});
    await FileSystem.moveAsync({ from: partUri, to: destUri });
    return { status: res.status, size: sz };
  } catch (e) {
    await FileSystem.deleteAsync(partUri, { idempotent: true }).catch(() => {});
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
    ctrl.aborts.delete(abort);
  }
}

export function isHlsStream(stream: Pick<PluginStream, 'type' | 'link'>): boolean {
  const t = String(stream.type || '').toLowerCase();
  return t === 'm3u8' || t.includes('hls') || /\.m3u8(?:$|[?#])/i.test(stream.link);
}

export function isDirectDownloadable(stream: Pick<PluginStream, 'type' | 'link'>): boolean {
  if (isHlsStream(stream)) return false;
  const t = String(stream.type || '').toLowerCase();
  return t === 'mp4' || t === 'mkv' || t === 'webm' || /\.(?:mp4|mkv|webm)(?:$|[?#])/i.test(stream.link);
}

/**
 * 1DM engine supports BOTH Direct (MP4/MKV/WebM) AND HLS (.m3u8) streams
 * (Castle, AniFam, Net77, MovieBox, HiStream).
 */
export function isDownloadSupported(stream: Pick<PluginStream, 'type' | 'link'>): boolean {
  const t = String(stream.type || '').toLowerCase();
  if (t === 'mpd' || /\.mpd(?:$|[?#])/i.test(stream.link)) return false;
  return /^https?:\/\//i.test(stream.link);
}

export function sanitizeFileName(base: string, ext = 'mp4'): string {
  const cleanBase =
    base
      .replace(/[^a-zA-Z0-9._\- ]+/g, '')
      .trim()
      .replace(/\s+/g, '.')
      .slice(0, 90) || 'ModFlix';
  const cleanExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4';
  return cleanBase.toLowerCase().endsWith(`.${cleanExt}`) ? cleanBase : `${cleanBase}.${cleanExt}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function formatSpeed(bps?: number): string {
  if (!bps || !Number.isFinite(bps) || bps <= 0) return '';
  if (bps >= 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(2)} MB/s`;
  if (bps >= 1024) return `${Math.round(bps / 1024)} KB/s`;
  return `${Math.round(bps)} B/s`;
}

export function formatEta(sec?: number | null): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec <= 0) return '';
  const s = Math.round(sec);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const remS = s % 60;
  if (m < 60) return `${m}m ${String(remS).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  const remM = m % 60;
  return `${h}h ${String(remM).padStart(2, '0')}m`;
}

export function getWebJobFileUrl(id: string, asAttachment = false): string {
  const base = getDevProxyBase().replace(/\/+$/, '');
  return `${base}/api/dl/file?id=${encodeURIComponent(id)}${asAttachment ? '&download=1' : ''}`;
}

export function triggerWebFileSave(item: Pick<DownloadItem, 'id' | 'filename' | 'localUri'>): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const href = getWebJobFileUrl(item.id, true);
  const a = document.createElement('a');
  a.href = href;
  a.download = item.filename || 'modflix-video.mp4';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export function buildFfmpegCommand(stream: PluginStream, filename: string): string {
  const safeOut = filename.replace(/\.m3u8$/i, '.mp4');
  const headerLines = Object.entries(stream.headers || {})
    .filter(([k, v]) => k && v)
    .map(([k, v]) => `${k}: ${String(v).replace(/[\r\n]+/g, ' ')}`)
    .join('\\r\\n');
  const hdrArg = headerLines ? `-headers "${headerLines}\\r\\n" ` : '';
  return `ffmpeg ${hdrArg}-i "${stream.link}" -c copy "${safeOut}"`;
}

export function createDownloadRecord(
  title: string,
  stream: PluginStream,
  opts?: { episodeTitle?: string; image?: string; threads?: number }
): DownloadItem {
  const hashSrc = `${stream.providerId}:${stream.link}`;
  let h = 2166136261;
  for (let i = 0; i < hashSrc.length; i++) {
    h ^= hashSrc.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hls = isHlsStream(stream);
  const ext = hls
    ? 'mp4'
    : stream.type && ['mp4', 'mkv', 'webm'].includes(stream.type.toLowerCase())
      ? stream.type.toLowerCase()
      : stream.link.match(/\.(mp4|mkv|webm)(?:$|[?#])/i)?.[1]?.toLowerCase() || 'mp4';
  const label = opts?.episodeTitle ? `${title} ${opts.episodeTitle}` : title;
  const filename = sanitizeFileName(`${label} ${stream.quality || ''}`, ext);

  return {
    id: `dl_${(h >>> 0).toString(36)}`,
    title,
    episodeTitle: opts?.episodeTitle,
    providerId: stream.providerId,
    providerName: stream.providerName,
    quality: stream.quality || 'Auto',
    streamType: stream.type || (hls ? 'm3u8' : 'mp4'),
    mode: hls ? 'hls' : 'direct',
    threads: Math.min(16, Math.max(1, opts?.threads || 8)),
    image: opts?.image,
    url: stream.link,
    headers: stream.headers || {},
    filename,
    status: 'downloading',
    progress: 0,
    bytesWritten: 0,
    totalBytes: 0,
    speedBps: 0,
    etaSec: null,
    segDone: 0,
    segTotal: 0,
    createdAt: Date.now(),
  };
}

// ==================== WEB 1DM ENGINE (via dev-proxy.js) ====================

function applyServerJob(
  id: string,
  job: any,
  onUpdate: (patch: Partial<DownloadItem> & { id: string }) => void
) {
  const status: DownloadStatus = job.status || 'downloading';
  onUpdate({
    id,
    status,
    mode: job.mode || undefined,
    progress: Number(job.progress || 0),
    bytesWritten: Number(job.bytesWritten || 0),
    totalBytes: Number(job.totalBytes || 0),
    speedBps: Number(job.speedBps || 0),
    etaSec: job.etaSec ?? null,
    segDone: Number(job.segDone || 0),
    segTotal: Number(job.segTotal || 0),
    threads: Number(job.threads || 8),
    filename: job.filename || undefined,
    outputExt: job.outputExt || undefined,
    localUri: status === 'completed' ? getWebJobFileUrl(id, false) : undefined,
    error: job.error || undefined,
  });
}

export async function pollWebDownloads(
  existingIds: string[],
  onUpdate: (patch: Partial<DownloadItem> & { id: string }) => void
): Promise<boolean> {
  if (Platform.OS !== 'web' || existingIds.length === 0) return false;
  try {
    const base = getDevProxyBase().replace(/\/+$/, '');
    const res = await fetch(`${base}/api/dl/status`);
    if (!res.ok) return false;
    const data = await res.json();
    const jobs: any[] = Array.isArray(data?.jobs) ? data.jobs : [];
    const wanted = new Set(existingIds);
    let anyActive = false;
    for (const job of jobs) {
      if (!job?.id || !wanted.has(job.id)) continue;
      applyServerJob(job.id, job, onUpdate);
      if (job.status === 'downloading' || job.status === 'remuxing') {
        anyActive = true;
      }
    }
    return anyActive;
  } catch {
    return false;
  }
}

// ==================== NATIVE 1DM ENGINE (Android / iOS) ====================

function resolveAbsUrl(raw: string, baseUrl: string): string {
  if (/^https?:\/\//i.test(raw)) return raw;
  try {
    return new URL(raw, baseUrl).toString();
  } catch {
    const origin = baseUrl.match(/^(https?:\/\/[^/?#]+)/i)?.[1] || '';
    if (raw.startsWith('/')) return `${origin}${raw}`;
    const dir = baseUrl.replace(/[?#].*$/, '').replace(/[^/]+$/, '');
    return `${dir}${raw}`;
  }
}

function parseAttrList(line: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const body = line.includes(':') ? line.slice(line.indexOf(':') + 1) : '';
  const re = /([A-Z0-9-]+)=("([^"]*)"|[^,]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    attrs[m[1].toUpperCase()] = m[3] !== undefined ? m[3] : m[2];
  }
  return attrs;
}

function pickBestNativeVariant(masterText: string, baseUrl: string, qualityHint?: string): string | null {
  const lines = masterText.split(/\r?\n/);
  const variants: { url: string; bandwidth: number; height: number }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
    const attrs = parseAttrList(line);
    let uri = '';
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j].trim();
      if (!next || next.startsWith('#')) continue;
      uri = next;
      i = j;
      break;
    }
    if (!uri) continue;
    const bandwidth = Number(attrs.BANDWIDTH || attrs['AVERAGE-BANDWIDTH'] || 0);
    const h = Number(String(attrs.RESOLUTION || '').split('x')[1] || 0);
    variants.push({ url: resolveAbsUrl(uri, baseUrl), bandwidth, height: h });
  }
  if (!variants.length) return null;
  const hintNum = Number(String(qualityHint || '').replace(/[^\d]/g, '')) || 0;
  if (hintNum >= 360) {
    const exact = variants
      .filter((v) => v.height > 0 && Math.abs(v.height - hintNum) <= 80)
      .sort((a, b) => b.bandwidth - a.bandwidth)[0];
    if (exact) return exact.url;
  }
  variants.sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth);
  return variants[0].url;
}

interface NativeHlsSegment {
  index: number;
  url: string;
  duration: string;
  keyUrl?: string;
  keyIv?: string;
  discontinuity?: boolean;
}

async function runNativeHlsJob(params: {
  item: DownloadItem;
  threads: number;
  onUpdate: (patch: Partial<DownloadItem> & { id: string }) => void;
}) {
  const { item, threads, onUpdate } = params;
  const ctrl: NativeJobCtrl = {
    paused: false,
    cancelled: false,
    aborts: new Set(),
    abortAll() {
      for (const fn of Array.from(this.aborts)) {
        try {
          fn();
        } catch {}
      }
      this.aborts.clear();
    },
  };
  activeNativeControllers.set(item.id, ctrl);

  const safeId = item.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  const jobDir = `${FileSystem.documentDirectory}downloads/${safeId}/`;
  await FileSystem.makeDirectoryAsync(jobDir, { intermediates: true }).catch(() => {});

  try {
    // 1. Fetch master/media playlist
    let playlistUrl = item.url;
    let res = await fetch(playlistUrl, { headers: item.headers });
    if (!res.ok) throw new Error(`Playlist HTTP ${res.status}`);
    let text = await res.text();
    if (!text.includes('#EXTM3U')) throw new Error('Invalid HLS (.m3u8) playlist');

    if (text.includes('#EXT-X-STREAM-INF:')) {
      const best = pickBestNativeVariant(text, playlistUrl, item.quality);
      if (!best) throw new Error('No playable variant found');
      playlistUrl = best;
      res = await fetch(playlistUrl, { headers: item.headers });
      if (!res.ok) throw new Error(`Variant HTTP ${res.status}`);
      text = await res.text();
    }

    // 2. Parse media segments + optional AES-128 keys + optional fMP4 init map
    const lines = text.split(/\r?\n/);
    let targetDur = '6';
    let mediaSeq = '0';
    let currentKey: { url: string; iv?: string } | null = null;
    let pendingDur = '6';
    let pendingDiscont = false;
    let initMapUrl: string | null = null;
    const segments: NativeHlsSegment[] = [];

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith('#EXT-X-TARGETDURATION:')) {
        targetDur = line.split(':')[1] || '6';
      } else if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
        mediaSeq = line.split(':')[1] || '0';
      } else if (line.startsWith('#EXT-X-DISCONTINUITY')) {
        pendingDiscont = true;
      } else if (line.startsWith('#EXT-X-MAP:')) {
        const attrs = parseAttrList(line);
        if (attrs.URI) initMapUrl = resolveAbsUrl(attrs.URI, playlistUrl);
      } else if (line.startsWith('#EXT-X-KEY:')) {
        const attrs = parseAttrList(line);
        const method = String(attrs.METHOD || 'NONE').toUpperCase();
        if (method === 'NONE') currentKey = null;
        else if (method === 'AES-128' && attrs.URI) {
          currentKey = { url: resolveAbsUrl(attrs.URI, playlistUrl), iv: attrs.IV };
        }
      } else if (line.startsWith('#EXTINF:')) {
        pendingDur = (line.slice(8).split(',')[0] || '6').trim();
      } else if (!line.startsWith('#')) {
        segments.push({
          index: segments.length,
          url: resolveAbsUrl(line, playlistUrl),
          duration: pendingDur,
          keyUrl: currentKey?.url,
          keyIv: currentKey?.iv,
          discontinuity: pendingDiscont,
        });
        pendingDiscont = false;
      }
    }

    if (!segments.length) throw new Error('Playlist contains 0 segments');

    // Download unique AES-128 keys locally so libmpv plays offline seamlessly
    const localKeyMap = new Map<string, string>();
    const uniqueKeyUrls = Array.from(
      new Set(segments.map((s) => s.keyUrl).filter((u): u is string => Boolean(u)))
    );
    for (let i = 0; i < uniqueKeyUrls.length; i++) {
      const kUrl = uniqueKeyUrls[i];
      const keyFile = `key_${i}.bin`;
      const keyUri = `${jobDir}${keyFile}`;
      const info = await FileSystem.getInfoAsync(keyUri);
      if (!info.exists || !info.size) {
        const kRes = await downloadFileWithTimeout(kUrl, keyUri, item.headers, ctrl, 20000);
        if (kRes.status < 200 || kRes.status >= 300 || kRes.size <= 0) {
          throw new Error(`AES key HTTP ${kRes.status}`);
        }
      }
      localKeyMap.set(kUrl, keyFile);
    }

    // Optional fMP4 init segment
    const segExt = initMapUrl ? 'm4s' : 'ts';
    if (initMapUrl) {
      const initUri = `${jobDir}init.mp4`;
      const info = await FileSystem.getInfoAsync(initUri);
      if (!info.exists || !info.size) {
        const iRes = await downloadFileWithTimeout(initMapUrl, initUri, item.headers, ctrl, 25000);
        if (iRes.status < 200 || iRes.status >= 300 || iRes.size <= 0) {
          throw new Error(`Init segment HTTP ${iRes.status}`);
        }
      }
    }

    // Resume support: skip already downloaded segments
    let segDone = 0;
    let bytesWritten = 0;
    const pending: NativeHlsSegment[] = [];
    for (const seg of segments) {
      const segUri = `${jobDir}seg_${String(seg.index).padStart(5, '0')}.${segExt}`;
      const info = await FileSystem.getInfoAsync(segUri);
      if (info.exists && (info.size || 0) > 0) {
        segDone++;
        bytesWritten += info.size || 0;
      } else {
        pending.push(seg);
      }
    }

    const samples: { t: number; b: number }[] = [];
    let lastEmit = 0;
    const emit = (delta = 0, force = false) => {
      const now = Date.now();
      if (delta > 0) {
        bytesWritten += delta;
        samples.push({ t: now, b: delta });
      }
      const cutoff = now - 3000;
      while (samples.length && samples[0].t < cutoff) samples.shift();
      if (!force && now - lastEmit < 350) return;
      lastEmit = now;

      const sum = samples.reduce((a, x) => a + x.b, 0);
      const span = Math.max(0.5, (now - (samples[0]?.t || now)) / 1000);
      const speedBps = sum / span;
      const totalEst = segDone > 0 ? Math.round((bytesWritten / segDone) * segments.length) : 0;
      const etaSec = speedBps > 0 && totalEst > bytesWritten ? (totalEst - bytesWritten) / speedBps : null;

      onUpdate({
        id: item.id,
        status: 'downloading',
        mode: 'hls',
        threads,
        segDone,
        segTotal: segments.length,
        bytesWritten,
        totalBytes: totalEst,
        speedBps: Math.round(speedBps),
        etaSec: etaSec !== null ? Math.round(etaSec) : null,
        progress: Math.min(0.99, segDone / segments.length),
      });
    };

    emit(0, true);

    // 3. Multi-threaded parallel segment download (1DM style!)
    let cursor = 0;
    let fatalErr: any = null;
    const workerCount = Math.min(Math.max(1, threads), Math.max(1, pending.length));

    const worker = async () => {
      while (!ctrl.paused && !ctrl.cancelled && !fatalErr) {
        const idx = cursor++;
        if (idx >= pending.length) break;
        const seg = pending[idx];
        const segUri = `${jobDir}seg_${String(seg.index).padStart(5, '0')}.${segExt}`;
        let ok = false;
        let lastErr: any;
        for (let attempt = 0; attempt < 3; attempt++) {
          if (ctrl.paused || ctrl.cancelled || fatalErr) return;
          try {
            const dl = await downloadFileWithTimeout(seg.url, segUri, item.headers, ctrl, 25000);
            if (ctrl.paused || ctrl.cancelled) return;
            if (dl.status >= 200 && dl.status < 300 && dl.size > 0) {
              segDone++;
              emit(dl.size);
              ok = true;
              break;
            }
            lastErr = new Error(`Segment HTTP ${dl.status}`);
          } catch (e) {
            lastErr = e;
          }
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
        }
        if (!ok && !ctrl.paused && !ctrl.cancelled) {
          fatalErr = lastErr || new Error('Segment failed');
          ctrl.abortAll();
          break;
        }
      }
    };

    if (pending.length > 0) {
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
    }

    if (ctrl.cancelled) {
      await FileSystem.deleteAsync(jobDir, { idempotent: true }).catch(() => {});
      return;
    }
    if (ctrl.paused) {
      onUpdate({ id: item.id, status: 'paused', speedBps: 0, etaSec: null });
      return;
    }
    if (fatalErr) throw fatalErr;

    // 4. Write local VOD playlist — libmpv plays it offline instantly with zero RAM copy!
    const m3u8Lines: string[] = [
      '#EXTM3U',
      '#EXT-X-VERSION:3',
      `#EXT-X-TARGETDURATION:${Math.ceil(Number(targetDur) || 6)}`,
      `#EXT-X-MEDIA-SEQUENCE:${mediaSeq}`,
      '#EXT-X-PLAYLIST-TYPE:VOD',
    ];
    if (initMapUrl) m3u8Lines.push('#EXT-X-MAP:URI="init.mp4"');

    let lastKeySig = '';
    for (const seg of segments) {
      if (seg.discontinuity) m3u8Lines.push('#EXT-X-DISCONTINUITY');
      const localKey = seg.keyUrl ? localKeyMap.get(seg.keyUrl) : undefined;
      const keySig = localKey ? `${localKey}|${seg.keyIv || ''}` : '';
      if (keySig !== lastKeySig) {
        lastKeySig = keySig;
        if (!localKey) {
          m3u8Lines.push('#EXT-X-KEY:METHOD=NONE');
        } else {
          m3u8Lines.push(
            `#EXT-X-KEY:METHOD=AES-128,URI="${localKey}"${seg.keyIv ? `,IV=${seg.keyIv}` : ''}`
          );
        }
      }
      m3u8Lines.push(`#EXTINF:${seg.duration},`);
      m3u8Lines.push(`seg_${String(seg.index).padStart(5, '0')}.${segExt}`);
    }
    m3u8Lines.push('#EXT-X-ENDLIST');

    const localPlaylistUri = `${jobDir}index.m3u8`;
    await FileSystem.writeAsStringAsync(localPlaylistUri, m3u8Lines.join('\n'), {
      encoding: FileSystem.EncodingType.UTF8,
    });
    const plInfo = await FileSystem.getInfoAsync(localPlaylistUri);
    if (!plInfo.exists || (plInfo.size || 0) <= 0) {
      throw new Error('Failed to finalize offline playlist');
    }

    onUpdate({
      id: item.id,
      status: 'completed',
      mode: 'hls',
      progress: 1,
      segDone: segments.length,
      segTotal: segments.length,
      bytesWritten,
      totalBytes: bytesWritten,
      speedBps: 0,
      etaSec: 0,
      localUri: localPlaylistUri,
      outputExt: 'm3u8',
      error: undefined,
    });
  } catch (e: any) {
    if (!ctrl.cancelled && !ctrl.paused) {
      onUpdate({
        id: item.id,
        status: 'failed',
        speedBps: 0,
        etaSec: null,
        error: e?.message || 'HLS download failed',
      });
    }
  } finally {
    activeNativeControllers.delete(item.id);
  }
}

async function runNativeDirectJob(params: {
  item: DownloadItem;
  onUpdate: (patch: Partial<DownloadItem> & { id: string }) => void;
}) {
  const { item, onUpdate } = params;
  const dir = `${FileSystem.documentDirectory}downloads/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
  const targetUri = `${dir}${item.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28)}-${item.filename}`;

  const startTs = Date.now();
  let lastBytes = 0;
  let lastTs = startTs;
  let lastProgressTs = startTs;
  let stalled = false;

  const resumable = FileSystem.createDownloadResumable(
    item.url,
    targetUri,
    { headers: item.headers || {} },
    (p) => {
      const now = Date.now();
      if (p.totalBytesWritten > lastBytes) lastProgressTs = now;
      const dt = (now - lastTs) / 1000;
      const total = p.totalBytesExpectedToWrite > 0 ? p.totalBytesExpectedToWrite : 0;
      const ratio = total > 0 ? Math.max(0, Math.min(0.99, p.totalBytesWritten / total)) : 0;
      let speedBps = 0;
      if (dt >= 0.4) {
        speedBps = Math.max(0, (p.totalBytesWritten - lastBytes) / dt);
        lastBytes = p.totalBytesWritten;
        lastTs = now;
      }
      const etaSec = speedBps > 0 && total > p.totalBytesWritten ? (total - p.totalBytesWritten) / speedBps : null;
      onUpdate({
        id: item.id,
        status: 'downloading',
        mode: 'direct',
        progress: ratio,
        bytesWritten: p.totalBytesWritten,
        totalBytes: total,
        speedBps: speedBps > 0 ? Math.round(speedBps) : undefined,
        etaSec: etaSec !== null ? Math.round(etaSec) : null,
      });
    }
  );
  activeResumables.set(item.id, resumable);
  let watchdog: ReturnType<typeof setInterval> | null = null;
  const stallPromise = new Promise<never>((_, reject) => {
    watchdog = setInterval(() => {
      if (Date.now() - lastProgressTs > 60000) {
        stalled = true;
        resumable.pauseAsync().catch(() => {});
        reject(new Error('Download stalled — tap Resume to continue'));
      }
    }, 5000);
  });

  try {
    const res = await Promise.race([resumable.downloadAsync(), stallPromise]);
    activeResumables.delete(item.id);
    if (stalled) throw new Error('Download stalled — tap Resume to continue');
    if (!res) return; // paused
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`);
    }
    const finalInfo = await FileSystem.getInfoAsync(res.uri);
    const finalSize = finalInfo.exists ? finalInfo.size || 0 : 0;
    onUpdate({
      id: item.id,
      status: 'completed',
      mode: 'direct',
      progress: 1,
      bytesWritten: finalSize > 0 ? finalSize : lastBytes,
      totalBytes: finalSize > 0 ? finalSize : lastBytes,
      speedBps: 0,
      etaSec: 0,
      localUri: res.uri,
      error: undefined,
    });
  } catch (e: any) {
    activeResumables.delete(item.id);
    onUpdate({
      id: item.id,
      status: 'failed',
      speedBps: 0,
      etaSec: null,
      error: e?.message || 'Download failed',
    });
  } finally {
    if (watchdog) clearInterval(watchdog);
  }
}

// ==================== UNIFIED PUBLIC API ====================

export async function startStreamDownload(params: {
  record: DownloadItem;
  onUpdate: (patch: Partial<DownloadItem> & { id: string }) => void;
}): Promise<void> {
  const { record, onUpdate } = params;

  if (Platform.OS === 'web') {
    const base = getDevProxyBase().replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/api/dl/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: record.id,
          url: record.url,
          headers: record.headers,
          filename: record.filename,
          threads: record.threads,
          qualityHint: record.quality,
          streamType: record.streamType,
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || `Proxy HTTP ${res.status}`);
      }
      applyServerJob(record.id, data, onUpdate);
    } catch (e: any) {
      onUpdate({
        id: record.id,
        status: 'failed',
        error: e?.message || 'Ensure dev-proxy.js is running on :3002',
      });
    }
    return;
  }

  if (record.mode === 'hls') {
    runNativeHlsJob({ item: record, threads: record.threads, onUpdate });
  } else {
    runNativeDirectJob({ item: record, onUpdate });
  }
}

export async function pauseDownload(
  item: DownloadItem,
  onUpdate: (patch: Partial<DownloadItem> & { id: string }) => void
): Promise<void> {
  if (Platform.OS === 'web') {
    const base = getDevProxyBase().replace(/\/+$/, '');
    const res = await fetch(`${base}/api/dl/pause`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: item.id }),
    }).catch(() => null);
    if (res?.ok) applyServerJob(item.id, await res.json(), onUpdate);
    else onUpdate({ id: item.id, status: 'paused', speedBps: 0, etaSec: null });
    return;
  }

  const hlsCtrl = activeNativeControllers.get(item.id);
  if (hlsCtrl) {
    hlsCtrl.paused = true;
    hlsCtrl.abortAll();
    onUpdate({ id: item.id, status: 'paused', speedBps: 0, etaSec: null });
    return;
  }
  const active = activeResumables.get(item.id);
  if (active) {
    await active.pauseAsync().catch(() => {});
    activeResumables.delete(item.id);
    onUpdate({ id: item.id, status: 'paused', speedBps: 0, etaSec: null });
  }
}

export async function resumeDownload(
  item: DownloadItem,
  threads: number,
  onUpdate: (patch: Partial<DownloadItem> & { id: string }) => void
): Promise<void> {
  onUpdate({ id: item.id, status: 'downloading', threads, error: undefined });

  if (Platform.OS === 'web') {
    const base = getDevProxyBase().replace(/\/+$/, '');
    try {
      const res = await fetch(`${base}/api/dl/resume`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, threads }),
      });
      if (res.ok) {
        applyServerJob(item.id, await res.json(), onUpdate);
        return;
      }
      // Proxy restarted -> cleanly re-start job from saved URL/headers
      await startStreamDownload({ record: { ...item, threads }, onUpdate });
    } catch {
      onUpdate({ id: item.id, status: 'failed', error: 'Proxy unreachable on :3002' });
    }
    return;
  }

  await startStreamDownload({ record: { ...item, threads }, onUpdate });
}

export async function cancelAndDeleteDownload(item: DownloadItem): Promise<void> {
  if (Platform.OS === 'web') {
    const base = getDevProxyBase().replace(/\/+$/, '');
    await fetch(`${base}/api/dl/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: item.id }),
    }).catch(() => {});
    return;
  }

  const hlsCtrl = activeNativeControllers.get(item.id);
  if (hlsCtrl) {
    hlsCtrl.cancelled = true;
    hlsCtrl.abortAll();
    activeNativeControllers.delete(item.id);
  }
  const active = activeResumables.get(item.id);
  if (active) {
    await active.pauseAsync().catch(() => {});
    activeResumables.delete(item.id);
  }
  const safeId = item.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  if (item.mode === 'hls') {
    await FileSystem.deleteAsync(`${FileSystem.documentDirectory}downloads/${safeId}/`, {
      idempotent: true,
    }).catch(() => {});
  } else if (item.localUri) {
    await FileSystem.deleteAsync(item.localUri, { idempotent: true }).catch(() => {});
  }
}
