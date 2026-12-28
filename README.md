# ModFlix (Expo · TS/TSX · `libmpv` · Vega Plugin Engine)

Zero-VPS mobile streaming client powered exclusively by the **Vega-format plugin engine** (`src/plugins/vegaEngine.ts`) — **no TMDB engine and no Stremio/Nuvio addon engine**.

All 5 Vega plugins are built into `modflix-plugins/dist/` (for optional remote/local hosting) **and** auto-bundled into `src/plugins/bundledPlugins.ts` so the Android APK works immediately out of the box with zero external server required.

## Vega Plugins (`modflix-plugins/`)
- **`castle`** — AnyFilm multi-host failover, pure-JS AES-128-CBC decrypt, `okhttp/4.9.0` headers, signed-URL guard, per-resolution links
- **`anifam`** — `anifam.net` Sub/Dub HLS + Skip Intro
- **`histream`** — `histream.lol` `/enter` cookie + `/sapi/*` Direct R2 MKV/MP4 (Hindi/Dual-Audio)
- **`net77`** — NetMirror dynamic discovery + Netflix / Prime Video / Hotstar HLS
- **`moviebox`** — `h5-api` + encrypted `play/v2` + TV BFF fallback & Hindi dubs

## Player
- **Android APK**: `expo-mpv` (`libmpv`, `SurfaceView` + `mediacodec`, `user-agent` / `referrer` / `http-header-fields` via `setPropertyString`, MKV/HLS/MP4/multi-audio/ASS/SRT subtitles)
- **Localhost Web**: HTML5 `<video>` + `hls.js` via `scripts/dev-proxy.js`

## Run on Localhost Web (Zero VPS)

```bash
npm install
npm run dev:web
```

- Web UI: `http://localhost:8081`
- Local Dev Proxy: `http://localhost:3002` (serves `/api/proxy`, `/api/stream`, and optional `/plugins/manifest.json` + `/plugins/dist/*`)

## Build Android APK (`libmpv`)

Push `modflix-expo/` to GitHub and trigger `.github/workflows/android-apk.yml` (uploads `ModFlix-debug-apk`), or run `npx expo prebuild --platform android` and build with Gradle / EAS Build.
