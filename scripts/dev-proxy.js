/**
 * ModFlix Local Dev Proxy + 1DM Multi-Connection Download Engine
 *
 * Strictly for testing the Expo Web build in a browser at http://localhost:8081.
 * The Android APK (with libmpv / expo-mpv) runs all HTTP calls and native 1DM
 * multi-threaded HLS/MP4 downloads directly on-device without this proxy.
 *
 * Endpoints:
 *   GET  /health
 *   GET  /plugins/manifest.json        -> serves ../modflix-plugins/manifest.json
 *   GET  /plugins/dist/:provider/:file -> serves ../modflix-plugins/dist/:provider/:file
 *   POST /api/proxy                    -> CORS-free fetch proxy (custom headers & binary body)
 *   GET  /api/stream?url=...&headers=  -> media + HLS playlist rewriter (with Range support)
 *
 *   1DM Download Engine Endpoints:
 *   POST /api/dl/start                 -> { id, url, headers, filename, threads, qualityHint, streamType }
 *   POST /api/dl/pause                 -> { id }
 *   POST /api/dl/resume                -> { id }
 *   POST /api/dl/cancel                -> { id }
 *   GET  /api/dl/status[?id=...]       -> live progress, speedBps, etaSec, segDone/segTotal, threads, remuxing
 *   GET  /api/dl/file?id=...[&download=1] -> stream finished MP4/MKV/TS (Range + attachment supported)
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { Readable } = require('stream');

const PORT = Number(process.env.PROXY_PORT || 3002);
const PLUGINS_ROOT = path.resolve(__dirname, '..', 'modflix-plugins');
const PLUGINS_DIST = path.join(PLUGINS_ROOT, 'dist');
const MANIFEST_PATH = path.join(PLUGINS_ROOT, 'manifest.json');
const DL_ROOT = path.join(os.tmpdir(), 'modflix-1dm-downloads');
fs.mkdirSync(DL_ROOT, { recursive: true });

let HAS_FFMPEG = false;
try {
  execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  HAS_FFMPEG = true;
} catch {
  HAS_FFMPEG = false;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
};

function sendJson(res, status, data) {
  const body = Buffer.from(JSON.stringify(data));
  res.writeHead(status, {
    ...CORS_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function rewriteM3u8(content, baseUrl, encodedHeaders, proxyOrigin) {
  const makeProxied = (absUrl) => {
    const qs =
      'url=' +
      encodeURIComponent(absUrl) +
      (encodedHeaders ? '&headers=' + encodeURIComponent(encodedHeaders) : '');
    return proxyOrigin + '/api/stream?' + qs;
  };

  const resolveUrl = (raw) => {
    try {
      return new URL(raw, baseUrl).toString();
    } catch {
      return raw;
    }
  };

  return content
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith('#')) {
        if (/URI="/i.test(trimmed)) {
          return trimmed.replace(/URI="([^"]+)"/gi, (_, uri) => {
            return 'URI="' + makeProxied(resolveUrl(uri)) + '"';
          });
        }
        return line;
      }
      return makeProxied(resolveUrl(trimmed));
    })
    .join('\n');
}

function sanitizeHeadersForUpstream(rawHeaders) {
  const out = {};
  if (!rawHeaders || typeof rawHeaders !== 'object') return out;
  for (const [k, v] of Object.entries(rawHeaders)) {
    if (v === undefined || v === null) continue;
    const lower = k.toLowerCase();
    if (lower === 'host' || lower === 'content-length' || lower === 'connection') continue;
    out[k] = String(v);
  }
  return out;
}

function sanitizeId(raw) {
  const s = String(raw || '').trim();
  return /^[a-zA-Z0-9_-]{3,48}$/.test(s) ? s : '';
}

function sanitizeFilename(raw, fallbackExt = 'mp4') {
  const clean = String(raw || '')
    .replace(/[^a-zA-Z0-9._\- ]+/g, '')
    .trim()
    .slice(0, 120);
  if (!clean) return `modflix-video.${fallbackExt}`;
  return /\.[a-z0-9]{2,4}$/i.test(clean) ? clean : `${clean}.${fallbackExt}`;
}

function resolveAbs(raw, baseUrl) {
  try {
    return new URL(raw, baseUrl).toString();
  } catch {
    return raw;
  }
}

function parseAttrList(line) {
  const attrs = {};
  const body = line.includes(':') ? line.slice(line.indexOf(':') + 1) : '';
  const re = /([A-Z0-9-]+)=("([^"]*)"|[^,]*)/gi;
  let m;
  while ((m = re.exec(body)) !== null) {
    attrs[m[1].toUpperCase()] = m[3] !== undefined ? m[3] : m[2];
  }
  return attrs;
}

function pickBestVariant(masterText, baseUrl, qualityHint) {
  const lines = masterText.split(/\r?\n/);
  const variants = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
    const attrs = parseAttrList(line);
    let uri = '';
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j].trim();
      if (!next) continue;
      if (next.startsWith('#')) continue;
      uri = next;
      i = j;
      break;
    }
    if (!uri) continue;
    const bandwidth = Number(attrs.BANDWIDTH || attrs['AVERAGE-BANDWIDTH'] || 0);
    const res = String(attrs.RESOLUTION || '');
    const h = Number(res.split('x')[1] || 0);
    variants.push({
      url: resolveAbs(uri, baseUrl),
      bandwidth,
      height: h,
    });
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

function parseMediaPlaylist(text, baseUrl) {
  const lines = text.split(/\r?\n/);
  let mediaSeq = 0;
  let currentKey = null;
  let initMap = null;
  const segments = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
      mediaSeq = parseInt(line.split(':')[1] || '0', 10) || 0;
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const attrs = parseAttrList(line);
      if (attrs.URI) {
        initMap = {
          url: resolveAbs(attrs.URI, baseUrl),
          key: currentKey ? { ...currentKey } : null,
        };
      }
    } else if (line.startsWith('#EXT-X-KEY:')) {
      const attrs = parseAttrList(line);
      const method = String(attrs.METHOD || 'NONE').toUpperCase();
      if (method === 'NONE') {
        currentKey = null;
      } else if (method === 'AES-128' && attrs.URI) {
        currentKey = {
          method,
          url: resolveAbs(attrs.URI, baseUrl),
          iv: attrs.IV ? String(attrs.IV) : null,
        };
      } else if (method !== 'AES-128') {
        throw new Error(`Unsupported HLS encryption: ${method}`);
      }
    } else if (!line.startsWith('#')) {
      segments.push({
        index: segments.length,
        seq: mediaSeq + segments.length,
        url: resolveAbs(line, baseUrl),
        key: currentKey ? { ...currentKey } : null,
      });
    }
  }
  return { initMap, segments };
}

function ivForSegment(keySpec, seq) {
  if (keySpec && keySpec.iv) {
    const hex = keySpec.iv.replace(/^0x/i, '').padStart(32, '0').slice(-32);
    return Buffer.from(hex, 'hex');
  }
  const buf = Buffer.alloc(16, 0);
  buf.writeUInt32BE(seq >>> 0, 12);
  return buf;
}

function runFfmpeg(args, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', ['-nostdin', '-loglevel', 'error', ...args], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        proc.kill('SIGKILL');
      } catch {}
      reject(new Error(`ffmpeg timed out after ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
    proc.stderr.on('data', (d) => {
      if (stderr.length < 4000) stderr += d.toString();
    });
    proc.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exit ${code}: ${stderr.slice(-300)}`));
    });
  });
}

// ======================= 1DM JOB MANAGER =======================
const dlJobs = new Map();

function publicJob(job) {
  return {
    id: job.id,
    url: job.url,
    filename: job.filename,
    mode: job.mode, // 'hls' | 'direct'
    status: job.status, // 'downloading' | 'paused' | 'remuxing' | 'completed' | 'failed'
    progress: Number((job.progress || 0).toFixed(4)),
    bytesWritten: job.bytesWritten || 0,
    totalBytes: job.totalBytes || 0,
    speedBps: Math.round(job.speedBps || 0),
    etaSec: Number.isFinite(job.etaSec) ? Math.max(0, Math.round(job.etaSec)) : null,
    segDone: job.segDone || 0,
    segTotal: job.segTotal || 0,
    threads: job.threads || 8,
    outputSize: job.outputSize || 0,
    outputExt: job.outputExt || 'mp4',
    hasFfmpeg: HAS_FFMPEG,
    error: job.error || undefined,
    updatedAt: job.updatedAt || Date.now(),
  };
}

function recordSpeed(job, deltaBytes) {
  const now = Date.now();
  job.samples.push({ t: now, b: deltaBytes });
  const cutoff = now - 2800;
  while (job.samples.length > 0 && job.samples[0].t < cutoff) {
    job.samples.shift();
  }
  const sum = job.samples.reduce((acc, s) => acc + s.b, 0);
  const span = Math.max(0.5, (now - (job.samples[0]?.t || now)) / 1000);
  job.speedBps = sum / span;
  job.bytesWritten += deltaBytes;

  if (job.mode === 'hls' && job.segTotal > 0) {
    job.progress = Math.min(0.99, job.segDone / job.segTotal);
    const estTotalBytes =
      job.segDone > 0 ? Math.round((job.bytesWritten / job.segDone) * job.segTotal) : 0;
    job.totalBytes = estTotalBytes;
    if (job.speedBps > 0 && estTotalBytes > job.bytesWritten) {
      job.etaSec = (estTotalBytes - job.bytesWritten) / job.speedBps;
    } else {
      job.etaSec = null;
    }
  } else if (job.totalBytes > 0) {
    job.progress = Math.min(0.99, job.bytesWritten / job.totalBytes);
    job.etaSec =
      job.speedBps > 0 && job.totalBytes > job.bytesWritten
        ? (job.totalBytes - job.bytesWritten) / job.speedBps
        : null;
  }
  job.updatedAt = now;
}

async function fetchBufferWithRetry(url, headers, signal, attempts = 3, timeoutMs = 25000) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    if (signal.aborted) throw new Error('ABORTED');
    const localCtrl = new AbortController();
    const onAbort = () => localCtrl.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => localCtrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers,
        redirect: 'follow',
        signal: localCtrl.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) {
      lastErr = e;
      if (signal.aborted) throw new Error('ABORTED');
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 350 * (i + 1)));
      }
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
    }
  }
  throw lastErr || new Error('Segment download failed');
}

async function stitchFiles(paths, destPath) {
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(destPath);
    out.on('error', reject);
    let idx = 0;
    const next = () => {
      if (idx >= paths.length) {
        out.end(() => resolve());
        return;
      }
      const src = paths[idx++];
      if (!fs.existsSync(src)) {
        next();
        return;
      }
      const inp = fs.createReadStream(src);
      inp.on('error', reject);
      inp.on('end', next);
      inp.pipe(out, { end: false });
    };
    next();
  });
}

async function runHlsJob(job) {
  const signal = job.ctrl.signal;
  const dir = job.dir;
  const headers = job.headers;
  fs.mkdirSync(dir, { recursive: true });

  // 1. Fetch playlist (and resolve master -> best media variant)
  let playlistUrl = job.url;
  let playlistBuf = await fetchBufferWithRetry(playlistUrl, headers, signal, 3, 18000);
  let playlistText = playlistBuf.toString('utf8');
  if (!playlistText.includes('#EXTM3U')) {
    throw new Error('URL is not a valid HLS (.m3u8) playlist');
  }
  if (playlistText.includes('#EXT-X-STREAM-INF:')) {
    const best = pickBestVariant(playlistText, playlistUrl, job.qualityHint);
    if (!best) throw new Error('No playable variant found in master playlist');
    playlistUrl = best;
    playlistBuf = await fetchBufferWithRetry(playlistUrl, headers, signal, 3, 18000);
    playlistText = playlistBuf.toString('utf8');
  }

  const { initMap, segments } = parseMediaPlaylist(playlistText, playlistUrl);
  if (!segments.length) {
    throw new Error('HLS playlist contains 0 segments');
  }

  job.segTotal = segments.length;
  job.segDone = 0;
  job.bytesWritten = 0;
  job.samples = [];

  const isFmp4 = Boolean(initMap);
  const segExt = isFmp4 ? 'm4s' : 'ts';

  // Fetch AES-128 keys (cached)
  const keyCache = new Map();
  const getKeyBytes = async (keyUrl) => {
    if (keyCache.has(keyUrl)) return keyCache.get(keyUrl);
    const kb = await fetchBufferWithRetry(keyUrl, headers, signal, 3, 15000);
    keyCache.set(keyUrl, kb);
    return kb;
  };

  // Optional fMP4 init segment
  const initPath = isFmp4 ? path.join(dir, 'init.mp4') : null;
  if (initMap && (!fs.existsSync(initPath) || fs.statSync(initPath).size === 0)) {
    let ib = await fetchBufferWithRetry(initMap.url, headers, signal, 3, 20000);
    if (initMap.key && initMap.key.method === 'AES-128') {
      const kb = await getKeyBytes(initMap.key.url);
      const dec = crypto.createDecipheriv('aes-128-cbc', kb, ivForSegment(initMap.key, 0));
      ib = Buffer.concat([dec.update(ib), dec.final()]);
    }
    fs.writeFileSync(initPath, ib);
  }

  // Count already downloaded segments for instant Resume
  const segPaths = segments.map((s) => path.join(dir, `seg_${String(s.index).padStart(5, '0')}.${segExt}`));
  const pending = [];
  for (let i = 0; i < segments.length; i++) {
    const p = segPaths[i];
    if (fs.existsSync(p)) {
      const st = fs.statSync(p);
      if (st.size > 0) {
        job.segDone++;
        job.bytesWritten += st.size;
        continue;
      }
    }
    pending.push(segments[i]);
  }
  job.progress = Math.min(0.99, job.segDone / job.segTotal);

  // 2. Multi-threaded parallel segment download (1DM style!)
  let cursor = 0;
  let fatalErr = null;
  const workerCount = Math.min(Math.max(1, job.threads), Math.max(1, pending.length));

  const worker = async () => {
    while (!signal.aborted && !fatalErr) {
      const idx = cursor++;
      if (idx >= pending.length) break;
      const seg = pending[idx];
      const outPath = segPaths[seg.index];
      const tmpPath = outPath + '.part';
      try {
        let raw = await fetchBufferWithRetry(seg.url, headers, signal, 3, 28000);
        if (seg.key && seg.key.method === 'AES-128') {
          const kb = await getKeyBytes(seg.key.url);
          const dec = crypto.createDecipheriv('aes-128-cbc', kb, ivForSegment(seg.key, seg.seq));
          raw = Buffer.concat([dec.update(raw), dec.final()]);
        }
        if (signal.aborted) break;
        fs.writeFileSync(tmpPath, raw);
        fs.renameSync(tmpPath, outPath);
        job.segDone++;
        recordSpeed(job, raw.length);
      } catch (e) {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {}
        if (!signal.aborted) {
          fatalErr = e;
          job.ctrl.abort();
        }
        break;
      }
    }
  };

  if (pending.length > 0) {
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  }
  if (signal.aborted && !fatalErr) {
    job.status = 'paused';
    job.speedBps = 0;
    job.etaSec = null;
    return;
  }
  if (fatalErr) throw fatalErr;

  // 3. Stitch & remux into a clean playable .mp4 via ffmpeg
  job.status = 'remuxing';
  job.speedBps = 0;
  job.etaSec = null;
  job.progress = 0.99;

  const baseName = job.filename.replace(/\.[a-z0-9]{2,4}$/i, '');
  const finalMp4 = path.join(dir, `${baseName}.mp4`);

  if (HAS_FFMPEG) {
    try {
      if (isFmp4) {
        const rawCombined = path.join(dir, 'combined.mp4');
        await stitchFiles([initPath, ...segPaths], rawCombined);
        await runFfmpeg(['-y', '-i', rawCombined, '-c', 'copy', '-movflags', '+faststart', finalMp4]);
        try { fs.unlinkSync(rawCombined); } catch {}
      } else {
        const listPath = path.join(dir, 'concat.txt');
        const listContent = segPaths
          .map((p) => `file '${p.replace(/'/g, "'\\''")}'`)
          .join('\n');
        fs.writeFileSync(listPath, listContent, 'utf8');
        try {
          await runFfmpeg([
            '-y',
            '-f', 'concat',
            '-safe', '0',
            '-i', listPath,
            '-c', 'copy',
            '-bsf:a', 'aac_adtstoasc',
            '-movflags', '+faststart',
            finalMp4,
          ]);
        } catch {
          await runFfmpeg([
            '-y',
            '-f', 'concat',
            '-safe', '0',
            '-i', listPath,
            '-c', 'copy',
            '-movflags', '+faststart',
            finalMp4,
          ]);
        }
        try { fs.unlinkSync(listPath); } catch {}
      }
      job.outputPath = finalMp4;
      job.outputExt = 'mp4';
      job.filename = `${baseName}.mp4`;
    } catch {
      // Remove any partial remuxed file before falling back to raw concatenated TS/MP4
      try {
        if (fs.existsSync(finalMp4)) fs.unlinkSync(finalMp4);
      } catch {}
      const fallbackPath = path.join(dir, `${baseName}.${isFmp4 ? 'mp4' : 'ts'}`);
      await stitchFiles(isFmp4 ? [initPath, ...segPaths] : segPaths, fallbackPath);
      job.outputPath = fallbackPath;
      job.outputExt = isFmp4 ? 'mp4' : 'ts';
      job.filename = `${baseName}.${job.outputExt}`;
    }
  } else {
    const fallbackPath = path.join(dir, `${baseName}.${isFmp4 ? 'mp4' : 'ts'}`);
    await stitchFiles(isFmp4 ? [initPath, ...segPaths] : segPaths, fallbackPath);
    job.outputPath = fallbackPath;
    job.outputExt = isFmp4 ? 'mp4' : 'ts';
    job.filename = `${baseName}.${job.outputExt}`;
  }

  // Cleanup temp segment files after final output is safely written
  for (const p of segPaths) {
    try { fs.unlinkSync(p); } catch {}
  }
  if (initPath) {
    try { fs.unlinkSync(initPath); } catch {}
  }

  const stat = fs.statSync(job.outputPath);
  job.outputSize = stat.size;
  job.totalBytes = stat.size;
  job.bytesWritten = stat.size;
  job.progress = 1;
  job.status = 'completed';
  job.speedBps = 0;
  job.etaSec = 0;
  job.updatedAt = Date.now();
}

async function runDirectJob(job) {
  const signal = job.ctrl.signal;
  const dir = job.dir;
  const headers = job.headers;
  fs.mkdirSync(dir, { recursive: true });

  // Probe Range support + Content-Length
  let total = 0;
  let supportsRanges = false;
  try {
    const head = await fetch(job.url, {
      method: 'HEAD',
      headers,
      redirect: 'follow',
      signal,
    });
    if (head.ok) {
      total = Number(head.headers.get('content-length') || 0) || 0;
      supportsRanges = /bytes/i.test(String(head.headers.get('accept-ranges') || ''));
    }
  } catch {}

  const outExt = job.filename.match(/\.([a-z0-9]{2,4})$/i)?.[1]?.toLowerCase() || 'mp4';
  const finalPath = path.join(dir, job.filename);
  job.outputExt = outExt;
  job.totalBytes = total;
  job.bytesWritten = 0;
  job.samples = [];

  const minSplitSize = 2 * 1024 * 1024;
  if (supportsRanges && total >= minSplitSize && job.threads > 1) {
    const numParts = Math.min(job.threads, 16);
    job.segTotal = numParts;
    job.segDone = 0;
    const chunkSize = Math.ceil(total / numParts);
    const parts = Array.from({ length: numParts }, (_, idx) => ({
      idx,
      start: idx * chunkSize,
      end: Math.min(total - 1, (idx + 1) * chunkSize - 1),
      path: path.join(dir, `part_${String(idx).padStart(2, '0')}.bin`),
    }));

    // Resume support: count already downloaded bytes across parts
    for (const p of parts) {
      const expected = p.end - p.start + 1;
      if (fs.existsSync(p.path)) {
        const sz = fs.statSync(p.path).size;
        if (sz >= expected) {
          job.bytesWritten += expected;
          job.segDone++;
        } else {
          job.bytesWritten += sz;
        }
      }
    }

    let fatalErr = null;
    await Promise.all(
      parts.map(async (p) => {
        const expected = p.end - p.start + 1;
        let existing = fs.existsSync(p.path) ? fs.statSync(p.path).size : 0;
        if (existing >= expected) return;
        const rangeStart = p.start + existing;
        try {
          const res = await fetch(job.url, {
            headers: { ...headers, Range: `bytes=${rangeStart}-${p.end}` },
            redirect: 'follow',
            signal,
          });
          if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
          const ws = fs.createWriteStream(p.path, { flags: existing > 0 ? 'a' : 'w' });
          const rs = Readable.fromWeb(res.body);
          await new Promise((resolve, reject) => {
            let idleTimer = null;
            const clearIdle = () => {
              if (idleTimer) {
                clearTimeout(idleTimer);
                idleTimer = null;
              }
            };
            const bumpIdle = () => {
              clearIdle();
              idleTimer = setTimeout(() => {
                rs.destroy();
                ws.end();
                reject(new Error('Chunk stalled (45s inactivity)'));
              }, 45000);
            };
            const onAbort = () => {
              clearIdle();
              rs.destroy();
              ws.end();
              reject(new Error('ABORTED'));
            };
            bumpIdle();
            signal.addEventListener('abort', onAbort, { once: true });
            rs.on('data', (chunk) => {
              bumpIdle();
              recordSpeed(job, chunk.length);
            });
            rs.on('error', (err) => {
              clearIdle();
              signal.removeEventListener('abort', onAbort);
              ws.end();
              reject(err);
            });
            ws.on('error', (err) => {
              clearIdle();
              signal.removeEventListener('abort', onAbort);
              rs.destroy();
              reject(err);
            });
            ws.on('finish', () => {
              clearIdle();
              signal.removeEventListener('abort', onAbort);
              resolve();
            });
            rs.pipe(ws);
          });
          job.segDone++;
        } catch (e) {
          if (!signal.aborted) {
            fatalErr = e;
            job.ctrl.abort();
          }
        }
      })
    );

    if (signal.aborted && !fatalErr) {
      job.status = 'paused';
      job.speedBps = 0;
      job.etaSec = null;
      return;
    }
    if (fatalErr) throw fatalErr;

    job.status = 'remuxing';
    await stitchFiles(parts.map((p) => p.path), finalPath);
    for (const p of parts) {
      try { fs.unlinkSync(p.path); } catch {}
    }
  } else {
    // Single-stream resumable download fallback
    job.segTotal = 1;
    job.segDone = 0;
    const tmpPath = finalPath + '.part';
    const existing = fs.existsSync(tmpPath) ? fs.statSync(tmpPath).size : 0;
    const reqHdrs = existing > 0 ? { ...headers, Range: `bytes=${existing}-` } : headers;
    const res = await fetch(job.url, {
      headers: reqHdrs,
      redirect: 'follow',
      signal,
    });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const append = res.status === 206 && existing > 0;
    if (append) job.bytesWritten = existing;
    if (!job.totalBytes) {
      const cl = Number(res.headers.get('content-length') || 0) || 0;
      job.totalBytes = append ? existing + cl : cl;
    }

    const ws = fs.createWriteStream(tmpPath, { flags: append ? 'a' : 'w' });
    const rs = Readable.fromWeb(res.body);
    try {
      await new Promise((resolve, reject) => {
        let idleTimer = null;
        const clearIdle = () => {
          if (idleTimer) {
            clearTimeout(idleTimer);
            idleTimer = null;
          }
        };
        const bumpIdle = () => {
          clearIdle();
          idleTimer = setTimeout(() => {
            rs.destroy();
            ws.end();
            reject(new Error('Download stalled (45s inactivity)'));
          }, 45000);
        };
        const onAbort = () => {
          clearIdle();
          rs.destroy();
          ws.end();
          reject(new Error('ABORTED'));
        };
        bumpIdle();
        signal.addEventListener('abort', onAbort, { once: true });
        rs.on('data', (chunk) => {
          bumpIdle();
          recordSpeed(job, chunk.length);
        });
        rs.on('error', (err) => {
          clearIdle();
          signal.removeEventListener('abort', onAbort);
          ws.end();
          reject(err);
        });
        ws.on('error', (err) => {
          clearIdle();
          signal.removeEventListener('abort', onAbort);
          rs.destroy();
          reject(err);
        });
        ws.on('finish', () => {
          clearIdle();
          signal.removeEventListener('abort', onAbort);
          resolve();
        });
        rs.pipe(ws);
      });
    } catch (e) {
      if (signal.aborted) {
        job.status = 'paused';
        job.speedBps = 0;
        job.etaSec = null;
        return;
      }
      throw e;
    }
    fs.renameSync(tmpPath, finalPath);
    job.segDone = 1;
  }

  const stat = fs.statSync(finalPath);
  job.outputPath = finalPath;
  job.outputSize = stat.size;
  job.totalBytes = stat.size;
  job.bytesWritten = stat.size;
  job.progress = 1;
  job.status = 'completed';
  job.speedBps = 0;
  job.etaSec = 0;
  job.updatedAt = Date.now();
}

function launchJob(job) {
  job.ctrl = new AbortController();
  job.status = 'downloading';
  job.error = undefined;
  job.samples = [];
  job.updatedAt = Date.now();

  const runner = job.mode === 'hls' ? runHlsJob(job) : runDirectJob(job);
  runner.catch((err) => {
    if (job.status === 'paused' || job.cancelled) return;
    if (err && err.message === 'ABORTED') {
      job.status = 'paused';
      job.speedBps = 0;
      job.etaSec = null;
      return;
    }
    job.status = 'failed';
    job.speedBps = 0;
    job.etaSec = null;
    job.error = err && err.message ? err.message : 'Download failed';
    job.updatedAt = Date.now();
  });
}

// ======================= HTTP SERVER =======================
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS_HEADERS);
    res.end();
    return;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(req.url || '/', 'http://' + (req.headers.host || 'localhost:' + PORT));
  } catch {
    sendJson(res, 400, { error: 'Invalid URL' });
    return;
  }

  const pathname = parsedUrl.pathname;

  if (pathname === '/health') {
    sendJson(res, 200, {
      ok: true,
      name: 'modflix-dev-proxy',
      pluginsBuilt: fs.existsSync(PLUGINS_DIST),
      dlEngine: '1dm-v1',
      ffmpeg: HAS_FFMPEG,
    });
    return;
  }

  // ---- 1DM Download Engine Routes ----
  if (pathname === '/api/dl/start' && req.method === 'POST') {
    try {
      const body = await readJsonBody(req);
      const id = sanitizeId(body.id) || `dl_${crypto.randomBytes(6).toString('hex')}`;
      const targetUrl = String(body.url || '').trim();
      if (!/^https?:\/\//i.test(targetUrl)) {
        sendJson(res, 400, { error: 'Invalid download URL' });
        return;
      }

      const prev = dlJobs.get(id);
      if (prev && prev.status === 'downloading') {
        sendJson(res, 200, publicJob(prev));
        return;
      }

      const rawType = String(body.streamType || '').toLowerCase();
      const isHls =
        rawType === 'm3u8' || rawType.includes('hls') || /\.m3u8(?:$|[?#])/i.test(targetUrl);
      const threads = Math.min(16, Math.max(1, Number(body.threads || 8)));
      const filename = sanitizeFilename(body.filename || 'modflix-video', isHls ? 'mp4' : (rawType && ['mp4', 'mkv', 'webm'].includes(rawType) ? rawType : 'mp4'));
      const headers = sanitizeHeadersForUpstream(body.headers);
      const dir = path.join(DL_ROOT, id);

      const job = {
        id,
        url: targetUrl,
        headers,
        filename,
        qualityHint: body.qualityHint ? String(body.qualityHint) : '',
        mode: isHls ? 'hls' : 'direct',
        threads,
        dir,
        status: 'downloading',
        progress: 0,
        bytesWritten: 0,
        totalBytes: 0,
        speedBps: 0,
        etaSec: null,
        segDone: 0,
        segTotal: 0,
        outputPath: null,
        outputSize: 0,
        outputExt: isHls ? 'mp4' : 'mp4',
        samples: [],
        cancelled: false,
        ctrl: null,
        updatedAt: Date.now(),
      };
      dlJobs.set(id, job);
      launchJob(job);
      sendJson(res, 200, publicJob(job));
    } catch (e) {
      sendJson(res, 500, { error: e?.message || 'Failed to start download' });
    }
    return;
  }

  if (pathname === '/api/dl/pause' && req.method === 'POST') {
    const body = await readJsonBody(req).catch(() => ({}));
    const id = sanitizeId(body.id);
    const job = dlJobs.get(id);
    if (!job) {
      sendJson(res, 404, { error: 'Job not found' });
      return;
    }
    if (job.status === 'downloading') {
      job.status = 'paused';
      job.speedBps = 0;
      job.etaSec = null;
      job.ctrl?.abort();
    }
    sendJson(res, 200, publicJob(job));
    return;
  }

  if (pathname === '/api/dl/resume' && req.method === 'POST') {
    const body = await readJsonBody(req).catch(() => ({}));
    const id = sanitizeId(body.id);
    const job = dlJobs.get(id);
    if (!job) {
      sendJson(res, 404, { error: 'Job not found' });
      return;
    }
    if (job.status === 'paused' || job.status === 'failed') {
      if (body.threads) job.threads = Math.min(16, Math.max(1, Number(body.threads)));
      launchJob(job);
    }
    sendJson(res, 200, publicJob(job));
    return;
  }

  if (pathname === '/api/dl/cancel' && req.method === 'POST') {
    const body = await readJsonBody(req).catch(() => ({}));
    const id = sanitizeId(body.id);
    const job = dlJobs.get(id);
    if (job) {
      job.cancelled = true;
      job.ctrl?.abort();
      dlJobs.delete(id);
      try {
        fs.rmSync(job.dir, { recursive: true, force: true });
      } catch {}
    } else if (id) {
      try {
        fs.rmSync(path.join(DL_ROOT, id), { recursive: true, force: true });
      } catch {}
    }
    sendJson(res, 200, { ok: true, id });
    return;
  }

  if (pathname === '/api/dl/status' && req.method === 'GET') {
    const id = sanitizeId(parsedUrl.searchParams.get('id'));
    if (id) {
      const job = dlJobs.get(id);
      if (!job) {
        sendJson(res, 404, { error: 'Job not found' });
        return;
      }
      sendJson(res, 200, publicJob(job));
      return;
    }
    sendJson(res, 200, {
      ffmpeg: HAS_FFMPEG,
      jobs: Array.from(dlJobs.values()).map(publicJob),
    });
    return;
  }

  if (pathname === '/api/dl/file' && (req.method === 'GET' || req.method === 'HEAD')) {
    const id = sanitizeId(parsedUrl.searchParams.get('id'));
    const job = dlJobs.get(id);
    if (!job || !job.outputPath || !fs.existsSync(job.outputPath)) {
      sendJson(res, 404, { error: 'Completed file not found' });
      return;
    }
    const stat = fs.statSync(job.outputPath);
    const total = stat.size;
    const ext = job.outputExt || 'mp4';
    const contentType =
      ext === 'mkv' ? 'video/x-matroska' : ext === 'ts' ? 'video/mp2t' : ext === 'webm' ? 'video/webm' : 'video/mp4';
    const asDownload = parsedUrl.searchParams.get('download') === '1';

    const outHeaders = {
      ...CORS_HEADERS,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes',
    };
    if (asDownload) {
      outHeaders['Content-Disposition'] = `attachment; filename="${sanitizeFilename(job.filename, ext)}"`;
    }

    const range = req.headers.range;
    if (range) {
      const m = String(range).match(/bytes=(\d*)-(\d*)/);
      if (m) {
        const start = m[1] ? parseInt(m[1], 10) : 0;
        const end = m[2] ? Math.min(total - 1, parseInt(m[2], 10)) : total - 1;
        if (start >= total || start > end) {
          res.writeHead(416, { ...CORS_HEADERS, 'Content-Range': `bytes */${total}` });
          res.end();
          return;
        }
        outHeaders['Content-Range'] = `bytes ${start}-${end}/${total}`;
        outHeaders['Content-Length'] = end - start + 1;
        res.writeHead(206, outHeaders);
        if (req.method === 'HEAD') return res.end();
        fs.createReadStream(job.outputPath, { start, end }).pipe(res);
        return;
      }
    }

    outHeaders['Content-Length'] = total;
    res.writeHead(200, outHeaders);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(job.outputPath).pipe(res);
    return;
  }

  // ---- Vega Plugins Routes ----
  if (pathname === '/plugins/manifest.json') {
    if (!fs.existsSync(MANIFEST_PATH)) {
      sendJson(res, 404, { error: 'manifest.json not found. Run npm run build:plugins' });
      return;
    }
    const content = fs.readFileSync(MANIFEST_PATH);
    res.writeHead(200, {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(content);
    return;
  }

  if (pathname.startsWith('/plugins/dist/')) {
    const rel = pathname.slice('/plugins/dist/'.length).split('/').filter(Boolean);
    if (rel.length !== 2 || !rel[1].endsWith('.js')) {
      sendJson(res, 400, { error: 'Expected /plugins/dist/:provider/:module.js' });
      return;
    }
    const provider = path.basename(decodeURIComponent(rel[0]));
    const file = path.basename(decodeURIComponent(rel[1]));
    const target = path.join(PLUGINS_DIST, provider, file);
    if (!target.startsWith(PLUGINS_DIST) || !fs.existsSync(target)) {
      sendJson(res, 404, { error: 'Plugin module not found: ' + provider + '/' + file });
      return;
    }
    const content = fs.readFileSync(target);
    res.writeHead(200, {
      ...CORS_HEADERS,
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(content);
    return;
  }

  // CORS-free fetch proxy for Vega JS plugins running on localhost web
  if (pathname === '/api/proxy' && req.method === 'POST') {
    try {
      const payload = await readJsonBody(req);
      const targetUrl = String(payload.url || '');
      if (!/^https?:\/\//i.test(targetUrl)) {
        sendJson(res, 400, { error: 'Invalid target url' });
        return;
      }

      const method = String(payload.method || 'GET').toUpperCase();
      const headers = sanitizeHeadersForUpstream(payload.headers);
      const redirect = payload.redirect === 'manual' ? 'manual' : 'follow';
      const timeoutMs = Math.min(20000, Math.max(1000, Number(payload.timeoutMs || 12000)));
      const fetchOpts = {
        method,
        headers,
        redirect,
        signal: AbortSignal.timeout(timeoutMs),
      };
      if (payload.body !== undefined && payload.body !== null && method !== 'GET' && method !== 'HEAD') {
        fetchOpts.body =
          payload.bodyEncoding === 'base64'
            ? Buffer.from(payload.body, 'base64')
            : typeof payload.body === 'string'
              ? payload.body
              : JSON.stringify(payload.body);
      }

      const upstream = await fetch(targetUrl, fetchOpts);
      const respHeaders = {};
      upstream.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'content-encoding' || key.toLowerCase() === 'content-length') return;
        respHeaders[key] = value;
      });
      const buf = method === 'HEAD' ? Buffer.alloc(0) : Buffer.from(await upstream.arrayBuffer());

      sendJson(res, 200, {
        status: upstream.status,
        statusText: upstream.statusText,
        url: upstream.url || targetUrl,
        redirected: upstream.redirected,
        headers: respHeaders,
        bodyBase64: buf.toString('base64'),
      });
    } catch (err) {
      sendJson(res, 502, {
        error: err && err.message ? err.message : 'Proxy fetch failed',
      });
    }
    return;
  }

  // Streaming + HLS playlist rewriting proxy for localhost web video playback
  if (pathname === '/api/stream') {
    const targetUrl = parsedUrl.searchParams.get('url') || '';
    const encodedHeaders = parsedUrl.searchParams.get('headers') || '';
    const asDownload = parsedUrl.searchParams.get('download') === '1';
    const rawFilename = parsedUrl.searchParams.get('filename') || '';
    if (!/^https?:\/\//i.test(targetUrl)) {
      sendJson(res, 400, { error: 'Invalid stream url' });
      return;
    }

    let customHeaders = {};
    if (encodedHeaders) {
      try {
        customHeaders = sanitizeHeadersForUpstream(JSON.parse(encodedHeaders));
      } catch {
        customHeaders = {};
      }
    }
    if (req.headers.range) {
      customHeaders.Range = req.headers.range;
    }

    try {
      const upstream = await fetch(targetUrl, {
        method: req.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: customHeaders,
        redirect: 'follow',
        signal: asDownload ? undefined : AbortSignal.timeout(25000),
      });

      const contentType = String(upstream.headers.get('content-type') || '');
      const effectiveUrl = upstream.url || targetUrl;
      const isM3u8 =
        /\.m3u8(?:$|[?#])/i.test(targetUrl) ||
        /\.m3u8(?:$|[?#])/i.test(effectiveUrl) ||
        /mpegurl/i.test(contentType);

      if (isM3u8 && upstream.ok && req.method !== 'HEAD') {
        const text = await upstream.text();
        if (text.trimStart().startsWith('#EXTM3U')) {
          const proxyOrigin = 'http://' + (req.headers.host || 'localhost:' + PORT);
          const rewritten = rewriteM3u8(text, effectiveUrl, encodedHeaders, proxyOrigin);
          const buf = Buffer.from(rewritten, 'utf8');
          res.writeHead(upstream.status, {
            ...CORS_HEADERS,
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'Content-Length': buf.length,
            'Cache-Control': 'no-store',
          });
          res.end(buf);
          return;
        }
        const raw = Buffer.from(text, 'utf8');
        res.writeHead(upstream.status, {
          ...CORS_HEADERS,
          'Content-Type': contentType || 'text/plain; charset=utf-8',
          'Content-Length': raw.length,
        });
        res.end(raw);
        return;
      }

      const outHeaders = { ...CORS_HEADERS };
      // Some HLS hosts serve TS video segments with image/jpeg content-type; hls.js handles raw TS bytes best as video/mp2t.
      if (/^image\//i.test(contentType) && /hls_mps|\/hls\/|\.(?:jpg|jpeg)(?:$|\?)/i.test(effectiveUrl)) {
        outHeaders['Content-Type'] = 'video/mp2t';
      } else if (contentType) {
        outHeaders['Content-Type'] = contentType;
      }
      for (const h of ['content-length', 'content-range', 'accept-ranges']) {
        const val = upstream.headers.get(h);
        if (val) outHeaders[h] = val;
      }
      if (asDownload) {
        const safeName = sanitizeFilename(rawFilename, 'mp4');
        outHeaders['Content-Disposition'] = `attachment; filename="${safeName}"`;
      }

      res.writeHead(upstream.status, outHeaders);
      if (req.method === 'HEAD' || !upstream.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(upstream.body);
      req.on('close', () => {
        try {
          nodeStream.destroy();
        } catch {}
      });
      nodeStream.on('error', () => {
        try {
          res.end();
        } catch {}
      });
      nodeStream.pipe(res);
    } catch (err) {
      sendJson(res, 502, {
        error: err && err.message ? err.message : 'Stream proxy error',
      });
    }
    return;
  }

  sendJson(res, 404, { error: 'Not found', pathname });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('[ModFlix Dev Proxy + 1DM Engine] Listening on http://localhost:' + PORT);
  console.log('  ffmpeg remux:      ' + (HAS_FFMPEG ? 'AVAILABLE (MP4 lossless remux)' : 'not found (TS fallback)'));
  console.log('  1DM downloads dir: ' + DL_ROOT);
  console.log('  Plugins manifest:  http://localhost:' + PORT + '/plugins/manifest.json');
  console.log('  1DM API:           POST /api/dl/start | /pause | /resume | /cancel  |  GET /api/dl/status | /file');
});
