import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'ModFlix',
  slug: 'modflix',
  version: '1.0.1',
  scheme: 'modflix',
  orientation: 'default',
  userInterfaceStyle: 'dark',
  backgroundColor: '#000000',
  icon: './assets/icon.png',
  android: {
    package: 'com.flixdlp.modflix',
    versionCode: 2,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#000000',
    },
    permissions: [
      'INTERNET',
      'WAKE_LOCK',
      'FOREGROUND_SERVICE',
      'FOREGROUND_SERVICE_MEDIA_PLAYBACK',
    ],
  },
  web: {
    bundler: 'metro',
    output: 'single',
    favicon: './assets/favicon.png',
    name: 'ModFlix',
    backgroundColor: '#000000',
    themeColor: '#000000',
  },
  plugins: [
    'expo-router',
    './plugins/with-external-player',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#000000',
        image: './assets/adaptive-icon.png',
        imageWidth: 180,
        resizeMode: 'contain',
        dark: {
          image: './assets/adaptive-icon.png',
          backgroundColor: '#000000',
        },
      },
    ],
    [
      'expo-video',
      {
        supportsBackgroundPlayback: true,
        supportsPictureInPicture: true,
      },
    ],
    [
      'expo-build-properties',
      {
        android: {
          minSdkVersion: 24,
          usesCleartextTraffic: true,
          buildArchs: ['arm64-v8a'],
          enableMinifyInReleaseBuilds: false,
          enableShrinkResourcesInReleaseBuilds: false,
          useLegacyPackaging: true,
          enableBundleCompression: true,
        },
        ios: {
          deploymentTarget: '16.4',
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    defaultPluginSource: 'remote',
    defaultManifestUrl:
      'https://raw.githubusercontent.com/flix-dlp/vega-providers/main/manifest.json',
    updateCheckUrl:
      'https://raw.githubusercontent.com/flix-dlp/modflix-app/main/update.json',
    localProxyUrl: 'http://localhost:3002',
  },
};

export default config;
