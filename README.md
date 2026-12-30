# ModFlix

<p align="center">
  <img src="assets/icon.png" alt="ModFlix Logo" width="100" height="100" style="border-radius: 20px;" />
</p>

<p align="center">
  <strong>Free Ad-Free Android Streaming App — Movies, Web Series, Anime &amp; Offline Downloads</strong>
</p>

<p align="center">
  <a href="https://github.com/flix-dlp/modflix-app/releases/latest/download/app-release.apk"><img src="https://img.shields.io/badge/Download_APK-v1.0.3-E50914.svg?style=for-the-badge&logo=android&logoColor=white" alt="Download ModFlix APK" /></a>
  <a href="https://flix-dlp.github.io/modflix-app/"><img src="https://img.shields.io/badge/Official_Website-ModFlix-1E88E5.svg?style=for-the-badge&logo=googlechrome&logoColor=white" alt="ModFlix Website" /></a>
  <a href="https://t.me/modflixOfficial"><img src="https://img.shields.io/badge/Telegram-@modflixOfficial-26A5E4.svg?style=for-the-badge&logo=telegram&logoColor=white" alt="Join ModFlix Telegram" /></a>
  <img src="https://img.shields.io/badge/Plugins-2_Native_Built--In-7C3AED.svg?style=for-the-badge&logo=android&logoColor=white" alt="2 Native Plugins" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Version-v1.0.3-E50914.svg?style=for-the-badge&logo=android&logoColor=white" alt="Version v1.0.3" />
  <img src="https://img.shields.io/badge/Expo-57-000020.svg?style=for-the-badge&logo=expo&logoColor=white" alt="Expo 57" />
  <img src="https://img.shields.io/badge/React_Native-0.86-61DAFB.svg?style=for-the-badge&logo=react&logoColor=black" alt="React Native 0.86" />
  <img src="https://img.shields.io/badge/TypeScript-5.9-3178C6.svg?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5.9" />
  <img src="https://img.shields.io/badge/Player-ExoPlayer-3DDC84.svg?style=for-the-badge&logo=android&logoColor=white" alt="ExoPlayer" />
</p>

---

**ModFlix** is a zero-VPS, ad-free mobile and web streaming app for watching **movies, web series, and anime** in HD/4K — with **offline downloads**, **external subtitle sync**, and **native external video player support**. Powered by **Expo**, **React Native**, **TypeScript**, **`expo-video` (ExoPlayer)**, and **2 built-in native Vega plugins** (`MovieBox` & `Castle VIP`) using each provider's own catalog & details API — **no TMDB required**.

> [!WARNING]
> **Official Sources & Security Notice:**
> Our official GitHub repository ([`flix-dlp/modflix-app`](https://github.com/flix-dlp/modflix-app)), our official plugin repository ([`flix-dlp/vega-providers`](https://github.com/flix-dlp/vega-providers)), and our official Telegram channel (**[@modflixOfficial](https://t.me/modflixOfficial)**) are the **only official sources** for ModFlix. APKs downloaded from third-party websites or mirrors may be modified and could contain **viruses or malware**. Always download directly from [GitHub Releases](https://github.com/flix-dlp/modflix-app/releases/latest) or **[@modflixOfficial](https://t.me/modflixOfficial)**.

---

## 🌟 Key Features

### 🎬 2 Built-In Native Vega Plugins (Zero TMDB)
* **Native Provider Catalog & Details**: Works directly out of the box inside the APK (`bundled://modflix-plugins`) using each provider's own catalog, search, details, and episodes — zero external server or TMDB dependency.
* **Strict Single-Provider Filtering**: Selecting a provider keeps Streams and Downloads locked strictly to that provider — no unwanted mixing from other sources.
* **Sandboxed Execution**: Runs plugin modules inside `vegaEngine.ts` with `kvStore` and scoped `fetch`.

| Provider | ID | Highlights |
| :--- | :--- | :--- |
| **MovieBox** | `moviebox` | Native `h5-api` + encrypted `play/v2` + TV BFF fallback & Hindi dubs (up to 4K MP4) |
| **Castle VIP** | `castle` | Multi-host HLS failover, AES-128 decrypt, Hindi/English & Marvel/Disney titles |

### ⚡ Advanced Video Player & External Player Support
* **Android Playback (`expo-video` / ExoPlayer)**: Smooth hardware-accelerated playback with **Picture-in-Picture (PiP)** and background playback support.
* **Web Playback (`hls.js`)**: HTML5 `<video>` + `hls.js` routed via the local dev proxy (`scripts/dev-proxy.js`).
* **External Subtitles Overlay**: Parses external **SRT/VTT** subtitle tracks with live sync-delay adjustment (`currentTime - subtitleDelay`), disabling embedded tracks when an external track is active.
* **Native External Player Chooser**: Custom Android native module (`ExternalPlayerModule.kt`) launches `ACTION_VIEW` with `video/*` MIME type and `Intent.createChooser` so streams open directly in **VLC, MX Player, mpv**, etc. instead of a browser.

### 📥 Reliable Offline Downloads & Library
* **Resilient Download Engine**: Timeout-protected HLS and Direct downloads with atomic `.part` file moves, stall watchdogs, and clean offline playlist finalization.
* **Watchlist & History**: Persistent Watchlist, Continue Watching progress, and offline library powered by **Zustand** + **AsyncStorage**.

### 🖼️ Smart Image Mirror & Dark Cinematic UI
* **ISP-Resilient Artwork (`SmartImage`)**: Routes TMDB artwork through Cloudflare `wsrv.nl` first with automatic direct fallback and `memory-disk` caching so posters/backdrops load reliably even when `image.tmdb.org` or `media.themoviedb.org` is blocked.
* **OLED Dark Theme**: Pure black cinematic theme with Hero Spotlight, skeleton loading states, and clean bottom navigation.
* **In-App Updates & Community Alerts**: Checks [`update.json`](https://raw.githubusercontent.com/flix-dlp/modflix-app/main/update.json) automatically to notify older APK versions, plus quick access to **[@modflixOfficial](https://t.me/modflixOfficial)**.

---

## 🛠️ Technology Stack

| Layer | Technologies |
| :--- | :--- |
| **Framework & Language** | Expo ~57, React Native 0.86, React 19, TypeScript 5.9, Expo Router |
| **Media & Playback** | `expo-video` (Android ExoPlayer), `hls.js` (Web), custom SRT/VTT subtitle overlay |
| **Native Android** | Kotlin `ExternalPlayerModule` (`ACTION_VIEW` `video/*` chooser) via Expo config plugin |
| **State & Storage** | Zustand 5, `@react-native-async-storage/async-storage`, `expo-file-system` |
| **Images & UI** | `expo-image` (`SmartImage` Cloudflare mirror), `lucide-react-native`, Reanimated 4 |
| **Plugin Engine** | Sandboxed Vega Engine (`src/plugins/vegaEngine.ts`) · Remote + bundled fallback |

---

## 🔌 Official Plugin & Update URLs

- **Vega Manifest URL:**
  ```text
  https://raw.githubusercontent.com/flix-dlp/vega-providers/main/manifest.json
  ```
- **In-App Update Feed:**
  ```text
  https://raw.githubusercontent.com/flix-dlp/modflix-app/main/update.json
  ```

---

## 🚀 Setup & Installation

### Android APK (`v1.0.3` · `arm64-v8a`)
1. Download directly: **[app-release.apk](https://github.com/flix-dlp/modflix-app/releases/latest/download/app-release.apk)** — or visit **[GitHub Releases](https://github.com/flix-dlp/modflix-app/releases/latest)** / **[@modflixOfficial](https://t.me/modflixOfficial)**.
2. Enable *"Install from unknown sources"* in your Android settings if prompted.
3. Install, open **ModFlix**, and start streaming.

| Field | Value |
| :--- | :--- |
| **Version** | `1.0.3` (`versionCode: 4`) |
| **Package ID** | `com.flixdlp.modflix` |
| **Architecture** | `arm64-v8a` (Android 7.0+ / API 24–36) |
| **Signature** | Verified · APK Signature Scheme v2 (`CN=Android Debug` — in-place upgrade over `v1.0.0`–`v1.0.2`) |

**What's New in `v1.0.3`:**
- Streamlined to **2 built-in native plugins** (`MovieBox` & `Castle VIP`) — zero TMDB for catalog, details, or episodes
- Upgraded **Streams & 1DM Download** sheet with instant `Stream` | `1DM Download` segmented toggle + `BEST` / `HINDI` / `SUB` / `SKIP` tags
- Upgraded **In-Player Sources** sheet and redesigned **Settings** hub (live stats bar, color-coded icon tiles, dynamic version, min-1-plugin guard)
- Progressive **Home** row loading (no blank timeout wipes) + 1-tap `Search All Plugins` button on empty single-plugin searches
- Removed bottom `Details` table from the Details page

### Run on Localhost Web (Zero VPS)
```bash
npm install
npm run dev:web
```
- **Web UI:** `http://localhost:8081`
- **Local Dev Proxy:** `http://localhost:3002` (serves `/api/proxy`, `/api/stream`, and optional `/plugins/manifest.json` + `/plugins/dist/*`)

---

## 🔨 Build from Source (Generate APK)

### Prerequisites
* **Node.js 22+**
* **JDK 17 or 21**
* **Android SDK** (API 36)

### 1. Clone the Repository
```bash
git clone https://github.com/flix-dlp/modflix-app.git
cd modflix-app
npm ci
```

### 2. Build Plugins & Prebuild Android Project
```bash
npm run build:plugins
npm run typecheck
npx expo prebuild --platform android
```

### 3. Generate `arm64-v8a` Release APK
* **Linux / macOS:**
  ```bash
  cd android
  ./gradlew assembleRelease -x lintVitalRelease -x lintVitalAnalyzeRelease
  ```
* **Windows (PowerShell):**
  ```powershell
  cd android
  .\gradlew.bat assembleRelease -x lintVitalRelease -x lintVitalAnalyzeRelease
  ```

The generated APK will be at:
```text
android/app/build/outputs/apk/release/app-release.apk
```

> [!NOTE]
> By default, `android/app/build.gradle` signs release builds with `debug.keystore`. For production distribution, configure a custom release keystore (`.jks` / `.keystore`) via `signingConfigs.release` or GitHub Actions Secrets — never commit keystores or passwords to Git.

### GitHub Actions Automated Build
Push to `main` or push a `v*` tag to trigger `.github/workflows/android-apk.yml`:
- Builds standalone `arm64-v8a` release APK and uploads **`ModFlix-arm64-release-apk`** as a workflow artifact.
- Automatically creates a **GitHub Release** with the APK attached when pushing a `v*` tag (e.g., `v1.0.1`).

---

## 📊 Star History

<a href="https://www.star-history.com/?repos=flix-dlp%2Fmodflix-app&type=date&legend=top-left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=flix-dlp/modflix-app&type=date&theme=dark&legend=top-left" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=flix-dlp/modflix-app&type=date&legend=top-left" />
    <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=flix-dlp/modflix-app&type=date&legend=top-left" />
  </picture>
</a>

---

<p align="center">
  Made with ❤️ by <a href="https://github.com/flix-dlp">flix-dlp</a> · Join <a href="https://t.me/modflixOfficial">@modflixOfficial</a>
</p>
