import type { ExpoConfig } from 'expo/config';

const config: ExpoConfig = {
  name: 'ModFlix',
  slug: 'modflix',
  version: '1.0.0',
  scheme: 'modflix',
  orientation: 'default',
  userInterfaceStyle: 'dark',
  backgroundColor: '#000000',
  android: {
    package: 'com.flixdlp.modflix',
    versionCode: 1,
    adaptiveIcon: {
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
    favicon: undefined,
    name: 'ModFlix',
    backgroundColor: '#000000',
    themeColor: '#000000',
  },
  plugins: [
    'expo-router',
    'expo-mpv',
    [
      'expo-build-properties',
      {
        android: {
          minSdkVersion: 24,
          usesCleartextTraffic: true,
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
    defaultPluginSource: 'bundled',
    defaultManifestUrl:
      'https://raw.githubusercontent.com/flix-dlp/modflix-vega/main/modflix-plugins/manifest.json',
    localProxyUrl: 'http://localhost:3002',
  },
};

export default config;
