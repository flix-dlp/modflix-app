import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { TelegramPopup } from '@/components/TelegramPopup';
import { UpdatePopup } from '@/components/UpdatePopup';
import { setDevProxyBase } from '@/plugins/http';
import { useAppStore } from '@/store/useAppStore';
import { useTheme } from '@/theme';

if (Platform.OS !== 'web') {
  SplashScreen.preventAutoHideAsync().catch(() => {});
  try {
    SplashScreen.setOptions({ duration: 350, fade: true });
  } catch {}
}

const WEB_STYLE_ID = 'modflix-vega-global-css';

export default function RootLayout() {
  const devProxyUrl = useAppStore((s) => s.devProxyUrl);
  const theme = useTheme();

  useEffect(() => {
    setDevProxyBase(devProxyUrl);
  }, [devProxyUrl]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const t = setTimeout(() => {
      SplashScreen.hideAsync().catch(() => {});
    }, 220);
    return () => clearTimeout(t);
  }, []);

  // Inject crisp OLED font smoothing & minimal dark scrollbars on Web
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    let el = document.getElementById(WEB_STYLE_ID) as HTMLStyleElement | null;
    if (!el) {
      el = document.createElement('style');
      el.id = WEB_STYLE_ID;
      document.head.appendChild(el);
    }
    el.textContent = `
      *, *::before, *::after {
        box-sizing: border-box;
        -webkit-tap-highlight-color: transparent;
        touch-action: manipulation;
      }
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        overflow-x: hidden;
        background-color: ${theme.bg} !important;
        color: #FAFAFA;
        -webkit-font-smoothing: antialiased;
        -moz-osx-font-smoothing: grayscale;
        overscroll-behavior: none;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", "Segoe UI", Roboto, sans-serif;
      }
      #root {
        width: 100%;
        height: 100dvh;
        max-height: 100dvh;
        background-color: ${theme.bg} !important;
        overflow: hidden;
      }
      input, textarea {
        min-width: 0;
        font-family: inherit;
        outline: none;
      }
      button, [role="button"] {
        user-select: none;
        -webkit-user-select: none;
      }
      *:focus-visible {
        outline: 1.5px solid ${theme.accentBorder};
        outline-offset: 2px;
      }
      * {
        scrollbar-width: none;
      }
      *::-webkit-scrollbar {
        width: 0px;
        height: 0px;
        display: none;
      }
      ::selection {
        background: ${theme.accentSoft};
        color: #FFFFFF;
      }
      @keyframes modflixHeroProgress {
        from { transform: scaleX(0); }
        to { transform: scaleX(1); }
      }
      @keyframes modflixFadeUp {
        from { opacity: 0; transform: translateY(8px); }
        to { opacity: 1; transform: translateY(0); }
      }
    `;
  }, [theme.bg, theme.accentSoft]);

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: theme.bg }}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: theme.bg },
            animation: 'fade',
          }}
        >
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="details" options={{ animation: 'fade_from_bottom' }} />
          <Stack.Screen name="player" options={{ animation: 'slide_from_bottom' }} />
        </Stack>
        <TelegramPopup />
        <UpdatePopup />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
