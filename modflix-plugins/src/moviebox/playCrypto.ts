import type { ProviderContext } from '../types';
import { parseJsonSafe } from '../lib/http';

const PLAY_V2_VERSION = 1;
const SIGN_VERSION = '1';
const SESSION_PATH = '/wefeed-h5api-bff/play/crypto/session';
const PLAY_V2_PATH = '/wefeed-h5api-bff/subject/play/v2';
const FINGERPRINT_HEADER = 'X-Play-Fingerprint';
const FINGERPRINT_PAGE_ID = 'ssr-movieboxId';

const RETRY_REASONS = new Set([
  'KEY_MISSING',
  'KEY_EXPIRED_OR_NOT_FOUND',
  'IP_MISMATCH',
]);

export function utf8ToBytes(str: string): number[] {
  const out: number[] = [];
  const s = String(str ?? '');
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 128) {
      out.push(c);
    } else if (c < 2048) {
      out.push(192 | (c >> 6), 128 | (c & 63));
    } else if (c >= 55296 && c <= 56319 && i + 1 < s.length) {
      const c2 = s.charCodeAt(++i);
      const cp = 65536 + (((c & 1023) << 10) | (c2 & 1023));
      out.push(
        240 | (cp >> 18),
        128 | ((cp >> 12) & 63),
        128 | ((cp >> 6) & 63),
        128 | (cp & 63)
      );
    } else {
      out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63));
    }
  }
  return out;
}

function utf8Encode(str: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str);
  return new Uint8Array(utf8ToBytes(str));
}

function utf8Decode(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      try {
        return new TextDecoder('utf-8').decode(bytes);
      } catch {}
    }
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return decodeURIComponent(escape(bin));
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64U_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function base64DecodeBytes(input: string): number[] {
  let clean = String(input || '')
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .replace(/[^A-Za-z0-9+/=]/g, '');
  while (clean.length % 4 !== 0) clean += '=';
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const e1 = B64_CHARS.indexOf(clean.charAt(i));
    const e2 = B64_CHARS.indexOf(clean.charAt(i + 1));
    const e3 = clean.charAt(i + 2) === '=' ? -1 : B64_CHARS.indexOf(clean.charAt(i + 2));
    const e4 = clean.charAt(i + 3) === '=' ? -1 : B64_CHARS.indexOf(clean.charAt(i + 3));
    if (e1 < 0 || e2 < 0) break;
    out.push((e1 << 2) | (e2 >> 4));
    if (e3 !== -1) out.push(((e2 & 15) << 4) | (e3 >> 2));
    if (e4 !== -1) out.push(((e3 & 3) << 6) | e4);
  }
  return out;
}

export function base64EncodeBytes(bytes: number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b1 = bytes[i];
    const has2 = i + 1 < bytes.length;
    const has3 = i + 2 < bytes.length;
    const b2 = has2 ? bytes[i + 1] : 0;
    const b3 = has3 ? bytes[i + 2] : 0;
    out += B64_CHARS.charAt(b1 >> 2);
    out += B64_CHARS.charAt(((b1 & 3) << 4) | (b2 >> 4));
    out += has2 ? B64_CHARS.charAt(((b2 & 15) << 2) | (b3 >> 6)) : '=';
    out += has3 ? B64_CHARS.charAt(b3 & 63) : '=';
  }
  return out;
}

function b64uEncode(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += B64U_CHARS[b0 >> 2];
    out += B64U_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += B64U_CHARS[((b1 & 15) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) out += B64U_CHARS[b2 & 63];
  }
  return out;
}

function b64uDecode(str: string): Uint8Array {
  const clean = str.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let acc = 0;
  let bits = 0;
  let idx = 0;
  for (let i = 0; i < clean.length; i++) {
    const v = B64U_CHARS.indexOf(clean[i]);
    if (v === -1) continue;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[idx++] = (acc >> bits) & 255;
    }
  }
  return out.subarray(0, idx);
}

// MD5 + HMAC-MD5 (for TV BFF signature and X-Client-Token)
const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = [
  3614090360, 3905402710, 606105819, 3250441966, 4118548399, 1200080426, 2821735955, 4249261313,
  1770035416, 2336552879, 4294925233, 2304563134, 1804603682, 4254626195, 2792965006, 1236535329,
  4129170786, 3225465664, 643717713, 3921069994, 3593408605, 38016083, 3634488961, 3889429448,
  568446438, 3275163606, 4107603335, 1163531501, 2850285829, 4243563512, 1735328473, 2368359562,
  4294588738, 2272392833, 1839030562, 4259657740, 2763975236, 1272893353, 4139469664, 3200236656,
  681279174, 3936430074, 3572445317, 76029189, 3654602809, 3873151461, 530742520, 3299628645,
  4096336452, 1126891415, 2878612391, 4237533241, 1700485571, 2399980690, 4293915773, 2240044497,
  1873313359, 4264355552, 2734768916, 1309151649, 4149444226, 3174756917, 718787259, 3951481745,
];

function md5Bytes(inputBytes: number[]): number[] {
  const msg = inputBytes.slice();
  const origBitLen = msg.length * 8;
  msg.push(128);
  while (msg.length % 64 !== 56) msg.push(0);
  const lowBits = origBitLen >>> 0;
  const highBits = Math.floor(origBitLen / 4294967296) >>> 0;
  for (let b = 0; b < 4; b++) msg.push((lowBits >>> (b * 8)) & 255);
  for (let b = 0; b < 4; b++) msg.push((highBits >>> (b * 8)) & 255);

  let a0 = 1732584193;
  let b0 = 4023233417;
  let c0 = 2562383102;
  let d0 = 271733878;

  for (let offset = 0; offset < msg.length; offset += 64) {
    const M = new Array<number>(16);
    for (let j = 0; j < 16; j++) {
      const idx = offset + j * 4;
      M[j] = msg[idx] | (msg[idx + 1] << 8) | (msg[idx + 2] << 16) | (msg[idx + 3] << 24);
    }
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number;
      let g: number;
      if (i < 16) {
        F = (B & C) | (~B & D);
        g = i;
      } else if (i < 32) {
        F = (D & B) | (~D & C);
        g = (5 * i + 1) % 16;
      } else if (i < 48) {
        F = B ^ C ^ D;
        g = (3 * i + 5) % 16;
      } else {
        F = C ^ (B | ~D);
        g = (7 * i) % 16;
      }
      const sum = (A + F + MD5_K[i] + M[g]) | 0;
      const s = MD5_S[i];
      const rot = (sum << s) | (sum >>> (32 - s));
      A = D; D = C; C = B; B = (B + rot) | 0;
    }
    a0 = (a0 + A) | 0;
    b0 = (b0 + B) | 0;
    c0 = (c0 + C) | 0;
    d0 = (d0 + D) | 0;
  }

  const out: number[] = [];
  for (const w of [a0, b0, c0, d0]) {
    out.push(w & 255, (w >>> 8) & 255, (w >>> 16) & 255, (w >>> 24) & 255);
  }
  return out;
}

export function md5Hex(bytes: number[]): string {
  const d = md5Bytes(bytes);
  let hex = '';
  for (let i = 0; i < d.length; i++) {
    const h = d[i].toString(16);
    hex += h.length === 1 ? '0' + h : h;
  }
  return hex;
}

export function hmacMd5Bytes(keyBytes: number[], messageBytes: number[]): number[] {
  let k = keyBytes.slice();
  if (k.length > 64) k = md5Bytes(k);
  while (k.length < 64) k.push(0);
  const oPad = new Array<number>(64);
  const iPad = new Array<number>(64);
  for (let i = 0; i < 64; i++) {
    oPad[i] = k[i] ^ 92;
    iPad[i] = k[i] ^ 54;
  }
  return md5Bytes(oPad.concat(md5Bytes(iPad.concat(messageBytes))));
}

// Byte helpers + SHA-256 / HMAC-SHA256 / HKDF-SHA256
function concatBytes(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function u32be(n: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n >>> 0, false);
  return b;
}

function lenPrefixed(s: string): Uint8Array {
  const b = utf8Encode(s);
  return concatBytes(u32be(b.length), b);
}

function getWebCrypto(): Crypto | undefined {
  return typeof globalThis !== 'undefined' &&
    globalThis !== null &&
    typeof globalThis.crypto === 'object' &&
    globalThis.crypto !== null
    ? globalThis.crypto
    : undefined;
}

function randomBytes(n: number): Uint8Array {
  const out = new Uint8Array(n);
  const c = getWebCrypto();
  if (c && typeof c.getRandomValues === 'function') {
    c.getRandomValues(out);
    return out;
  }
  for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
  return out;
}

const SHA_K = new Uint32Array([
  1116352408, 1899447441, 3049323471, 3921009573, 961987163, 1508970993, 2453635748, 2870763221,
  3624381080, 310598401, 607225278, 1426881987, 1925078388, 2162078206, 2614888103, 3248222580,
  3835390401, 4022224774, 264347078, 604807628, 770255983, 1249150122, 1555081692, 1996064986,
  2554220882, 2821834349, 2952996808, 3210313671, 3336571891, 3584528711, 113926993, 338241895,
  666307205, 773529912, 1294757372, 1396182291, 1695183700, 1986661051, 2177026350, 2456956037,
  2730485921, 2820302411, 3259730800, 3345764771, 3516065817, 3600352804, 4094571909, 275423344,
  430227734, 506948616, 659060556, 883997877, 958139571, 1322822218, 1537002063, 1747873779,
  1955562222, 2024104815, 2227730452, 2361852424, 2428436474, 2756734187, 3204031479, 3329325298,
]);

function sha256Bytes(msg: Uint8Array): Uint8Array {
  const len = msg.length;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(msg);
  padded[len] = 128;
  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 4, (len * 8) >>> 0, false);
  dv.setUint32(paddedLen - 8, Math.floor((len * 8) / 4294967296), false);

  let h0 = 1779033703, h1 = 3144134277, h2 = 1013904242, h3 = 2773480762;
  let h4 = 1359893119, h5 = 2600822924, h6 = 528734635, h7 = 1541459225;
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA_K[i] + w[i]) | 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0;
      d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }

  const out = new Uint8Array(32);
  const odv = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((v, i) => odv.setUint32(i * 4, v >>> 0, false));
  return out;
}

function hmacSha256(key: Uint8Array, data: Uint8Array): Uint8Array {
  const k = key.length > 64 ? sha256Bytes(key) : key;
  const ipad = new Uint8Array(64).fill(54);
  const opad = new Uint8Array(64).fill(92);
  for (let i = 0; i < k.length; i++) {
    ipad[i] ^= k[i];
    opad[i] ^= k[i];
  }
  return sha256Bytes(concatBytes(opad, sha256Bytes(concatBytes(ipad, data))));
}

function hkdfSha256(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, len = 32): Uint8Array {
  const prk = hmacSha256(salt.length ? salt : new Uint8Array(32), ikm);
  const okm = new Uint8Array(len);
  let prev: Uint8Array = new Uint8Array(0);
  let off = 0;
  for (let c = 1; off < len; c++) {
    prev = hmacSha256(prk, concatBytes(prev, info, new Uint8Array([c])));
    const take = Math.min(32, len - off);
    okm.set(prev.subarray(0, take), off);
    off += take;
  }
  return okm;
}

// Pure-JS AES-256-GCM decrypt (for Hermes / non-WebCrypto runtimes)
const AES_SBOX = new Uint8Array([
  99, 124, 119, 123, 242, 107, 111, 197, 48, 1, 103, 43, 254, 215, 171, 118,
  202, 130, 201, 125, 250, 89, 71, 240, 173, 212, 162, 175, 156, 164, 114, 192,
  183, 253, 147, 38, 54, 63, 247, 204, 52, 165, 229, 241, 113, 216, 49, 21,
  4, 199, 35, 195, 24, 150, 5, 154, 7, 18, 128, 226, 235, 39, 178, 117,
  9, 131, 44, 26, 27, 110, 90, 160, 82, 59, 214, 179, 41, 227, 47, 132,
  83, 209, 0, 237, 32, 252, 177, 91, 106, 203, 190, 57, 74, 76, 88, 207,
  208, 239, 170, 251, 67, 77, 51, 133, 69, 249, 2, 127, 80, 60, 159, 168,
  81, 163, 64, 143, 146, 157, 56, 245, 188, 182, 218, 33, 16, 255, 243, 210,
  205, 12, 19, 236, 95, 151, 68, 23, 196, 167, 126, 61, 100, 93, 25, 115,
  96, 129, 79, 220, 34, 42, 144, 136, 70, 238, 184, 20, 222, 94, 11, 219,
  224, 50, 58, 10, 73, 6, 36, 92, 194, 211, 172, 98, 145, 149, 228, 121,
  231, 200, 55, 109, 141, 213, 78, 169, 108, 86, 244, 234, 101, 122, 174, 8,
  186, 120, 37, 46, 28, 166, 180, 198, 232, 221, 116, 31, 75, 189, 139, 138,
  112, 62, 181, 102, 72, 3, 246, 14, 97, 53, 87, 185, 134, 193, 29, 158,
  225, 248, 152, 17, 105, 217, 142, 148, 155, 30, 135, 233, 206, 85, 40, 223,
  140, 161, 137, 13, 191, 230, 66, 104, 65, 153, 45, 15, 176, 84, 187, 22,
]);

function expandAes256Key(key: Uint8Array): Uint32Array {
  const rk = new Uint32Array(60);
  const dv = new DataView(key.buffer, key.byteOffset, 32);
  for (let i = 0; i < 8; i++) rk[i] = dv.getUint32(i * 4, false);
  const rcon = [0, 1, 2, 4, 8, 16, 32, 64];
  for (let i = 8; i < 60; i++) {
    let t = rk[i - 1];
    if (i % 8 === 0) {
      t =
        (((AES_SBOX[(t >>> 16) & 255] << 24) |
          (AES_SBOX[(t >>> 8) & 255] << 16) |
          (AES_SBOX[t & 255] << 8) |
          AES_SBOX[(t >>> 24) & 255]) ^
          (rcon[i / 8] << 24)) >>>
        0;
    } else if (i % 8 === 4) {
      t =
        ((AES_SBOX[(t >>> 24) & 255] << 24) |
          (AES_SBOX[(t >>> 16) & 255] << 16) |
          (AES_SBOX[(t >>> 8) & 255] << 8) |
          AES_SBOX[t & 255]) >>>
        0;
    }
    rk[i] = (rk[i - 8] ^ t) >>> 0;
  }
  return rk;
}

function aes256EncryptBlock(rk: Uint32Array, inp: Uint8Array): Uint8Array {
  const s = new Uint8Array(inp);
  const addRk = (round: number) => {
    for (let c = 0; c < 4; c++) {
      const w = rk[round * 4 + c];
      s[c * 4] ^= (w >>> 24) & 255;
      s[c * 4 + 1] ^= (w >>> 16) & 255;
      s[c * 4 + 2] ^= (w >>> 8) & 255;
      s[c * 4 + 3] ^= w & 255;
    }
  };
  const xtime = (x: number) => ((x << 1) ^ (x & 128 ? 27 : 0)) & 255;
  addRk(0);
  for (let r = 1; r <= 14; r++) {
    for (let i = 0; i < 16; i++) s[i] = AES_SBOX[s[i]];
    let t = s[1]; s[1] = s[5]; s[5] = s[9]; s[9] = s[13]; s[13] = t;
    t = s[2]; s[2] = s[10]; s[10] = t;
    t = s[6]; s[6] = s[14]; s[14] = t;
    t = s[15]; s[15] = s[11]; s[11] = s[7]; s[7] = s[3]; s[3] = t;
    if (r < 14) {
      for (let c = 0; c < 4; c++) {
        const i = c * 4;
        const a0 = s[i], a1 = s[i + 1], a2 = s[i + 2], a3 = s[i + 3];
        const xr = a0 ^ a1 ^ a2 ^ a3;
        s[i] = a0 ^ xr ^ xtime(a0 ^ a1);
        s[i + 1] = a1 ^ xr ^ xtime(a1 ^ a2);
        s[i + 2] = a2 ^ xr ^ xtime(a2 ^ a3);
        s[i + 3] = a3 ^ xr ^ xtime(a3 ^ a0);
      }
    }
    addRk(r);
  }
  return s;
}

function ghashMul(x: Uint8Array, h: Uint8Array): Uint8Array {
  const z = new Uint8Array(16);
  const v = new Uint8Array(h);
  for (let i = 0; i < 128; i++) {
    if ((x[i >> 3] >>> (7 - (i & 7))) & 1) {
      for (let j = 0; j < 16; j++) z[j] ^= v[j];
    }
    const lsb = v[15] & 1;
    for (let j = 15; j > 0; j--) v[j] = (v[j] >>> 1) | ((v[j - 1] & 1) << 7);
    v[0] >>>= 1;
    if (lsb) v[0] ^= 225;
  }
  return z;
}

function ghash(h: Uint8Array, aad: Uint8Array, ct: Uint8Array): Uint8Array {
  let y: Uint8Array = new Uint8Array(16);
  const feed = (buf: Uint8Array) => {
    for (let off = 0; off < buf.length; off += 16) {
      const blk = new Uint8Array(16);
      blk.set(buf.subarray(off, Math.min(off + 16, buf.length)));
      for (let j = 0; j < 16; j++) y[j] ^= blk[j];
      y = ghashMul(y, h);
    }
  };
  feed(aad);
  feed(ct);
  const lenBlk = new Uint8Array(16);
  const dv = new DataView(lenBlk.buffer);
  dv.setUint32(4, (aad.length * 8) >>> 0, false);
  dv.setUint32(12, (ct.length * 8) >>> 0, false);
  for (let j = 0; j < 16; j++) y[j] ^= lenBlk[j];
  return ghashMul(y, h);
}

function aes256GcmDecryptJs(key: Uint8Array, iv: Uint8Array, aad: Uint8Array, ctWithTag: Uint8Array): Uint8Array {
  const rk = expandAes256Key(key);
  const H = aes256EncryptBlock(rk, new Uint8Array(16));
  const ct = ctWithTag.subarray(0, ctWithTag.length - 16);
  const tag = ctWithTag.subarray(ctWithTag.length - 16);
  const j0 = new Uint8Array(16);
  j0.set(iv.subarray(0, 12), 0);
  j0[15] = 1;
  const expectedTag = ghash(H, aad, ct);
  const ej0 = aes256EncryptBlock(rk, j0);
  let diff = 0;
  for (let i = 0; i < 16; i++) diff |= expectedTag[i] ^ ej0[i] ^ tag[i];
  if (diff !== 0) throw new Error('AUTHENTICATION_FAILED');
  const plain = new Uint8Array(ct.length);
  const ctr = new Uint8Array(j0);
  const dv = new DataView(ctr.buffer);
  for (let off = 0, c = 2; off < ct.length; off += 16, c++) {
    dv.setUint32(12, c >>> 0, false);
    const ks = aes256EncryptBlock(rk, ctr);
    const take = Math.min(16, ct.length - off);
    for (let i = 0; i < take; i++) plain[off + i] = ct[off + i] ^ ks[i];
  }
  return plain;
}

// Pure-JS Solinas P-256 ECDH (zero BigInt)
const LIMBS = 16;
const P256_P_HEX = 'ffffffff00000001000000000000000000000000ffffffffffffffffffffffff';
const P256_N_HEX = 'ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551';
const P256_GX_HEX = '6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296';
const P256_GY_HEX = '4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5';
const P256_P32 = [4294967295, 4294967295, 4294967295, 0, 0, 0, 1, 4294967295];

type FE = number[];
type JacPt = [FE, FE, FE];

function feFromBytes32(b: Uint8Array): FE {
  const out = new Array<number>(LIMBS);
  for (let i = 0; i < LIMBS; i++) {
    const hi = b[31 - i * 2 - 1] || 0;
    const lo = b[31 - i * 2] || 0;
    out[i] = (hi << 8) | lo;
  }
  return out;
}

function feFromHex(hex: string): FE {
  const clean = hex.length < 64 ? '0'.repeat(64 - hex.length) + hex : hex.slice(hex.length - 64);
  const b = new Uint8Array(32);
  for (let i = 0; i < 32; i++) b[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return feFromBytes32(b);
}

function feToBytes32(a: FE): Uint8Array {
  const out = new Uint8Array(32);
  for (let i = 0; i < LIMBS; i++) {
    out[31 - i * 2] = a[i] & 255;
    out[31 - i * 2 - 1] = (a[i] >>> 8) & 255;
  }
  return out;
}

function feSmall(n: number): FE {
  const out = new Array<number>(LIMBS).fill(0);
  out[0] = n & 65535;
  return out;
}

function feIsZero(a: FE): boolean {
  for (let i = 0; i < LIMBS; i++) if (a[i] !== 0) return false;
  return true;
}

function feEq(a: FE, b: FE): boolean {
  for (let i = 0; i < LIMBS; i++) if (a[i] !== b[i]) return false;
  return true;
}

function feCmp(a: FE, b: FE): number {
  for (let i = LIMBS - 1; i >= 0; i--) {
    if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  }
  return 0;
}

function feAddRaw(a: FE, b: FE): { v: FE; c: number } {
  const out = new Array<number>(LIMBS);
  let carry = 0;
  for (let i = 0; i < LIMBS; i++) {
    const s = a[i] + b[i] + carry;
    out[i] = s & 65535;
    carry = s >>> 16;
  }
  return { v: out, c: carry };
}

function feSubRaw(a: FE, b: FE): { v: FE; br: number } {
  const out = new Array<number>(LIMBS);
  let borrow = 0;
  for (let i = 0; i < LIMBS; i++) {
    const d = a[i] - b[i] - borrow;
    if (d < 0) {
      out[i] = d + 65536;
      borrow = 1;
    } else {
      out[i] = d;
      borrow = 0;
    }
  }
  return { v: out, br: borrow };
}

function feShr1(a: FE): FE {
  const out = new Array<number>(LIMBS);
  for (let i = 0; i < LIMBS; i++) {
    out[i] = (a[i] >>> 1) | (i + 1 < LIMBS ? (a[i + 1] & 1) << 15 : 0);
  }
  return out;
}

const FE_P = feFromHex(P256_P_HEX);
const FE_N = feFromHex(P256_N_HEX);
const FE_GX = feFromHex(P256_GX_HEX);
const FE_GY = feFromHex(P256_GY_HEX);
const FE_ZERO = feSmall(0);
const FE_ONE = feSmall(1);

function feAdd(a: FE, b: FE): FE {
  const r = feAddRaw(a, b);
  return r.c || feCmp(r.v, FE_P) >= 0 ? feSubRaw(r.v, FE_P).v : r.v;
}

function feSub(a: FE, b: FE): FE {
  const r = feSubRaw(a, b);
  return r.br ? feAddRaw(r.v, FE_P).v : r.v;
}

function feDouble(a: FE): FE {
  return feAdd(a, a);
}

function feMul(a: FE, b: FE): FE {
  const prod = new Array<number>(LIMBS * 2).fill(0);
  for (let i = 0; i < LIMBS; i++) {
    const ai = a[i];
    if (ai === 0) continue;
    for (let j = 0; j < LIMBS; j++) prod[i + j] += ai * b[j];
  }
  let carry = 0;
  for (let i = 0; i < LIMBS * 2; i++) {
    const v = prod[i] + carry;
    prod[i] = v & 65535;
    carry = Math.floor(v / 65536);
  }
  const c = new Array<number>(16);
  for (let i = 0; i < 16; i++) c[i] = (prod[i * 2] + prod[i * 2 + 1] * 65536) >>> 0;
  const w = [
    c[0] + c[8] + c[9] - c[11] - c[12] - c[13] - c[14],
    c[1] + c[9] + c[10] - c[12] - c[13] - c[14] - c[15],
    c[2] + c[10] + c[11] - c[13] - c[14] - c[15],
    c[3] + 2 * c[11] + 2 * c[12] + c[13] - c[15] - c[8] - c[9],
    c[4] + 2 * c[12] + 2 * c[13] + c[14] - c[9] - c[10],
    c[5] + 2 * c[13] + 2 * c[14] + c[15] - c[10] - c[11],
    c[6] + 2 * c[14] + 2 * c[15] + c[14] + c[13] - c[8] - c[9],
    c[7] + 2 * c[15] + c[15] + c[8] - c[10] - c[11] - c[12] - c[13],
  ];
  let sc = 0;
  for (let i = 0; i < 8; i++) {
    const v = w[i] + sc;
    sc = Math.floor(v / 4294967296);
    w[i] = v - sc * 4294967296;
  }
  while (sc > 0) {
    let b0 = 0;
    for (let i = 0; i < 8; i++) {
      const v = w[i] - P256_P32[i] + b0;
      b0 = Math.floor(v / 4294967296);
      w[i] = v - b0 * 4294967296;
    }
    sc += b0;
  }
  while (sc < 0) {
    let c0 = 0;
    for (let i = 0; i < 8; i++) {
      const v = w[i] + P256_P32[i] + c0;
      c0 = Math.floor(v / 4294967296);
      w[i] = v - c0 * 4294967296;
    }
    sc += c0;
  }
  const out = new Array<number>(LIMBS);
  for (let i = 0; i < 8; i++) {
    out[i * 2] = w[i] & 65535;
    out[i * 2 + 1] = Math.floor(w[i] / 65536) & 65535;
  }
  return feCmp(out, FE_P) >= 0 ? feSubRaw(out, FE_P).v : out;
}

function feHalfModP(a: FE): FE {
  if ((a[0] & 1) === 0) return feShr1(a);
  const r = feAddRaw(a, FE_P);
  const out = feShr1(r.v);
  if (r.c) out[LIMBS - 1] |= 32768;
  return out;
}

function feInv(a: FE): FE {
  let u = a.slice();
  if (feCmp(u, FE_P) >= 0) u = feSubRaw(u, FE_P).v;
  let v = FE_P.slice();
  let x1 = feSmall(1);
  let x2 = feSmall(0);
  while (!feEq(u, FE_ONE) && !feEq(v, FE_ONE)) {
    while ((u[0] & 1) === 0) {
      u = feShr1(u);
      x1 = feHalfModP(x1);
    }
    while ((v[0] & 1) === 0) {
      v = feShr1(v);
      x2 = feHalfModP(x2);
    }
    if (feCmp(u, v) >= 0) {
      u = feSubRaw(u, v).v;
      x1 = feSub(x1, x2);
    } else {
      v = feSubRaw(v, u).v;
      x2 = feSub(x2, x1);
    }
  }
  return feEq(u, FE_ONE) ? x1 : x2;
}

function jacDouble(pt: JacPt): JacPt {
  const [x, y, z] = pt;
  if (feIsZero(y) || feIsZero(z)) return [FE_ONE, FE_ONE, FE_ZERO];
  const yy = feMul(y, y);
  const s = feDouble(feDouble(feMul(x, yy)));
  const zz = feMul(z, z);
  let m = feMul(feSub(x, zz), feAdd(x, zz));
  m = feAdd(feDouble(m), m);
  const nx = feSub(feMul(m, m), feDouble(s));
  const y4 = feMul(yy, yy);
  const ny = feSub(feMul(m, feSub(s, nx)), feDouble(feDouble(feDouble(y4))));
  const nz = feDouble(feMul(y, z));
  return [nx, ny, nz];
}

function jacAdd(p1: JacPt, p2: JacPt): JacPt {
  if (feIsZero(p1[2])) return p2;
  if (feIsZero(p2[2])) return p1;
  const z1z1 = feMul(p1[2], p1[2]);
  const z2z2 = feMul(p2[2], p2[2]);
  const u1 = feMul(p1[0], z2z2);
  const u2 = feMul(p2[0], z1z1);
  const s1 = feMul(feMul(p1[1], p2[2]), z2z2);
  const s2 = feMul(feMul(p2[1], p1[2]), z1z1);
  if (feEq(u1, u2)) return feEq(s1, s2) ? jacDouble(p1) : [FE_ONE, FE_ONE, FE_ZERO];
  const h = feSub(u2, u1);
  const hh = feMul(h, h);
  const i = feDouble(feDouble(hh));
  const j = feMul(h, i);
  const r = feDouble(feSub(s2, s1));
  const v = feMul(u1, i);
  const nx = feSub(feSub(feMul(r, r), j), feDouble(v));
  const ny = feSub(feMul(r, feSub(v, nx)), feDouble(feMul(s1, j)));
  const zsum = feAdd(p1[2], p2[2]);
  const nz = feMul(h, feSub(feSub(feMul(zsum, zsum), z1z1), z2z2));
  return [nx, ny, nz];
}

function jacMul(k: FE, pt: JacPt): JacPt {
  let acc: JacPt = [FE_ONE, FE_ONE, FE_ZERO];
  let cur = pt;
  for (let bit = 0; bit < 256; bit++) {
    if ((k[bit >>> 4] >>> (bit & 15)) & 1) acc = jacAdd(acc, cur);
    cur = jacDouble(cur);
  }
  return acc;
}

interface CryptoSession {
  kid: string;
  site: string;
  expiresAt: number;
  serverTimeOffsetMs: number;
  subtleAesKey?: CryptoKey;
  subtleSignKey?: CryptoKey;
  aesKeyBytes?: Uint8Array;
  signKeyBytes?: Uint8Array;
}

const sessionCache = new Map<string, CryptoSession>();
const pendingNegotiations = new Map<string, Promise<CryptoSession | null>>();
let subtleVerified: boolean | null = null;

async function canUseSubtle(): Promise<boolean> {
  if (subtleVerified !== null) return subtleVerified;
  const subtle = getWebCrypto()?.subtle;
  if (!subtle) {
    subtleVerified = false;
    return false;
  }
  try {
    const hkdf = await subtle.importKey('raw', new Uint8Array(32), 'HKDF', false, ['deriveKey']);
    await subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: new Uint8Array(4) },
      hkdf,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    subtleVerified = true;
  } catch {
    subtleVerified = false;
  }
  return subtleVerified;
}

async function negotiateSession(
  baseUrl: string,
  headers: Record<string, string>,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<CryptoSession | null> {
  const useSubtle = await canUseSubtle();
  const subtle = useSubtle ? getWebCrypto()?.subtle ?? null : null;

  let clientPubB64u: string;
  let subtlePrivateKey: CryptoKey | null = null;
  let jsPrivKey: FE = FE_ZERO;

  if (subtle) {
    const kp = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
    subtlePrivateKey = kp.privateKey;
    const rawPub = await subtle.exportKey('raw', kp.publicKey);
    clientPubB64u = b64uEncode(new Uint8Array(rawPub));
  } else {
    jsPrivKey = feFromBytes32(randomBytes(32));
    if (feCmp(jsPrivKey, FE_N) >= 0) jsPrivKey = feSubRaw(jsPrivKey, FE_N).v;
    if (feIsZero(jsPrivKey)) jsPrivKey = FE_ONE;
    const [jx, jy, jz] = jacMul(jsPrivKey, [FE_GX, FE_GY, FE_ONE]);
    const zi = feInv(jz);
    const zi2 = feMul(zi, zi);
    const ax = feMul(jx, zi2);
    const ay = feMul(jy, feMul(zi2, zi));
    clientPubB64u = b64uEncode(concatBytes(new Uint8Array([4]), feToBytes32(ax), feToBytes32(ay)));
  }

  const sessionUrl = `${baseUrl.replace(/\/$/, '')}${SESSION_PATH}`;
  const res = await providerContext.fetch(sessionUrl, {
    method: 'POST',
    headers: {
      ...headers,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ v: PLAY_V2_VERSION, client_public_key: clientPubB64u }),
    timeoutMs: 12000,
    signal,
  });
  if (!res.ok) return null;
  const data = parseJsonSafe(await res.text());
  if (data?.code !== 0 || data?.crypto?.status !== 'ok') return null;

  const cr = data.crypto;
  const salt = b64uDecode(cr.salt);
  const serverPubBytes = b64uDecode(cr.server_public_key);
  const aesInfo = utf8Encode(JSON.stringify(['wefeed-play', PLAY_V2_VERSION, cr.kid, cr.site]));
  const signInfo = utf8Encode(JSON.stringify(['wefeed-play-sign', PLAY_V2_VERSION, cr.kid, cr.site]));
  const serverTime = Number(cr.server_time ?? data.server_time);
  const expiresAt = Number(cr.expires_at);
  const serverTimeOffsetMs = serverTime * 1000 - Date.now();

  if (subtle && subtlePrivateKey) {
    const srvBuf = new Uint8Array(serverPubBytes);
    const saltArr = new Uint8Array(salt);
    const aesInfoArr = new Uint8Array(aesInfo);
    const signInfoArr = new Uint8Array(signInfo);
    const srvKey = await subtle.importKey(
      'raw',
      srvBuf,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );
    const sharedBits = await subtle.deriveBits({ name: 'ECDH', public: srvKey }, subtlePrivateKey, 256);
    const hkdfKey = await subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey']);
    const subtleAesKey = await subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: saltArr, info: aesInfoArr },
      hkdfKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const subtleSignKey = await subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: saltArr, info: signInfoArr },
      hkdfKey,
      { name: 'HMAC', hash: 'SHA-256', length: 256 },
      false,
      ['sign']
    );
    return { kid: cr.kid, site: cr.site, expiresAt, serverTimeOffsetMs, subtleAesKey, subtleSignKey };
  }

  const sx = feFromBytes32(serverPubBytes.subarray(1, 33));
  const sy = feFromBytes32(serverPubBytes.subarray(33, 65));
  const [rx, , rz] = jacMul(jsPrivKey, [sx, sy, FE_ONE]);
  const rzi = feInv(rz);
  const sharedBytes = feToBytes32(feMul(rx, feMul(rzi, rzi)));
  return {
    kid: cr.kid,
    site: cr.site,
    expiresAt,
    serverTimeOffsetMs,
    aesKeyBytes: hkdfSha256(sharedBytes, salt, aesInfo, 32),
    signKeyBytes: hkdfSha256(sharedBytes, salt, signInfo, 32),
  };
}

async function getSession(
  baseUrl: string,
  headers: Record<string, string>,
  providerContext: ProviderContext,
  _signal?: AbortSignal
): Promise<CryptoSession | null> {
  const existing = sessionCache.get(baseUrl);
  if (existing && existing.expiresAt * 1000 > Date.now() + existing.serverTimeOffsetMs + 10000) {
    return existing;
  }
  let pending = pendingNegotiations.get(baseUrl);
  if (!pending) {
    // Do NOT bind a single caller's AbortSignal to shared session negotiation
    pending = negotiateSession(baseUrl, headers, providerContext)
      .then((sess) => {
        if (sess) sessionCache.set(baseUrl, sess);
        return sess;
      })
      .catch(() => null)
      .finally(() => {
        pendingNegotiations.delete(baseUrl);
      });
    pendingNegotiations.set(baseUrl, pending);
  }
  return pending;
}

function buildSignPayload(entries: [string, string][], kid: string, requestId: string, timestamp: string): Uint8Array {
  const sorted = [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const parts: Uint8Array[] = [utf8Encode('wefeed-play-sign-v1'), u32be(sorted.length)];
  for (const [k, v] of sorted) parts.push(lenPrefixed(k), lenPrefixed(v));
  parts.push(lenPrefixed(kid), lenPrefixed(requestId), lenPrefixed(SIGN_VERSION), lenPrefixed(timestamp));
  return concatBytes(...parts);
}

function buildPlayFingerprint(pageUrl: string): string {
  const nav: any = typeof navigator !== 'undefined' ? navigator : undefined;
  const d: Record<string, any> = {};
  const e: Record<string, string> = {};
  const read = (key: string, fn: () => any) => {
    try {
      const value = fn();
      if (value === undefined || value === null || value === '') e[key] = 'u';
      else d[key] = value;
    } catch {
      e[key] = 'e';
    }
  };
  read('c', () => undefined);
  read('g', () => undefined);
  read('h', () => nav?.hardwareConcurrency);
  read('m', () => nav?.deviceMemory);
  read('s', () => (typeof screen !== 'undefined' ? [screen.width, screen.height] : undefined));
  read('t', () => Intl.DateTimeFormat().resolvedOptions().timeZone);
  read('l', () =>
    nav?.languages?.length ? Array.from(nav.languages).slice(0, 3) : nav?.language ? [nav.language] : undefined
  );
  read('a', () => undefined);
  read('p', () => nav?.platform);
  read('w', () => nav?.webdriver);
  const payload: any = { v: 1, d };
  if (Object.keys(e).length) payload.e = e;
  payload.url = pageUrl;
  payload.pId = FINGERPRINT_PAGE_ID;
  return b64uEncode(utf8Encode(JSON.stringify(payload)));
}

export async function fetchPlayV2(
  apiBase: string,
  entriesInput: [string, string][],
  headers: Record<string, string>,
  providerContext: ProviderContext,
  signal?: AbortSignal
): Promise<{ status: number; data: any }> {
  const entries = entriesInput.slice();
  if (!entries.some(([k]) => k === 'streamSignType')) {
    entries.push(['streamSignType', '1']);
  }
  const qs = entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const playUrl = `${apiBase.replace(/\/$/, '')}${PLAY_V2_PATH}?${qs}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const session = await getSession(apiBase, headers, providerContext, signal);
    if (!session) return { status: 500, data: null };

    const requestId = b64uEncode(randomBytes(16));
    const timestamp = String(Math.floor((Date.now() + session.serverTimeOffsetMs) / 1000));
    const signPayload = buildSignPayload(entries, session.kid, requestId, timestamp);

    let signature: string;
    const subtle = getWebCrypto()?.subtle;
    if (session.subtleSignKey && subtleVerified && subtle) {
      const sigBuf = await subtle.sign('HMAC', session.subtleSignKey, new Uint8Array(signPayload));
      signature = b64uEncode(new Uint8Array(sigBuf));
    } else if (session.signKeyBytes) {
      signature = b64uEncode(hmacSha256(session.signKeyBytes, signPayload));
    } else {
      return { status: 500, data: null };
    }

    const res = await providerContext.fetch(playUrl, {
      method: 'GET',
      headers: {
        ...headers,
        [FINGERPRINT_HEADER]: headers[FINGERPRINT_HEADER] || buildPlayFingerprint(headers.Referer || apiBase),
        'X-Play-Key-Id': session.kid,
        'X-Play-Request-Id': requestId,
        'X-Play-Sign-Version': SIGN_VERSION,
        'X-Play-Timestamp': timestamp,
        'X-Play-Signature': signature,
      },
      timeoutMs: 15000,
      signal,
    });

    const body = parseJsonSafe(await res.text());
    if (
      attempt === 0 &&
      (!res.ok || body?.code !== 0 || RETRY_REASONS.has(body?.reason || body?.message || ''))
    ) {
      sessionCache.delete(apiBase);
      continue;
    }
    if (!res.ok || body?.code !== 0) {
      return { status: res.status, data: body };
    }

    const enc = body.data;
    if (enc?.iv && enc?.ciphertext) {
      try {
        const iv = b64uDecode(enc.iv);
        const ct = b64uDecode(enc.ciphertext);
        const aad = utf8Encode(JSON.stringify([PLAY_V2_VERSION, session.kid, session.site, requestId]));
        let plain: Uint8Array;
        const decSubtle = getWebCrypto()?.subtle;
        if (session.subtleAesKey && subtleVerified && decSubtle) {
          const decBuf = await decSubtle.decrypt(
            { name: 'AES-GCM', iv: new Uint8Array(iv), additionalData: new Uint8Array(aad), tagLength: 128 },
            session.subtleAesKey,
            new Uint8Array(ct)
          );
          plain = new Uint8Array(decBuf);
        } else if (session.aesKeyBytes) {
          plain = aes256GcmDecryptJs(session.aesKeyBytes, iv, aad, ct);
        } else {
          return { status: 500, data: null };
        }
        return { status: res.status, data: { ...body, data: JSON.parse(utf8Decode(plain)) } };
      } catch {
        if (attempt === 0) {
          sessionCache.delete(apiBase);
          continue;
        }
        return { status: 500, data: null };
      }
    }
    return { status: res.status, data: body };
  }
  return { status: 500, data: null };
}
