import React, { useEffect, useState } from 'react';
import {
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { ArrowUpCircle, Download, ExternalLink, X } from 'lucide-react-native';
import { radius, useTheme } from '@/theme';

export const DEFAULT_UPDATE_CHECK_URL =
  'https://raw.githubusercontent.com/flix-dlp/modflix-app/main/update.json';

const SKIP_VERSION_KEY = 'modflix_skipped_update_version_v1';

interface RemoteUpdatePayload {
  version: string;
  versionCode?: number;
  force?: boolean;
  title?: string;
  changelog?: string;
  downloadUrl: string;
}

export function compareVersions(a: string, b: string): number {
  const pa = String(a || '0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function getCurrentAppVersion(): { version: string; versionCode: number } {
  const cfg = Constants.expoConfig;
  const version = String(cfg?.version || '1.0.0');
  const versionCode = Number(cfg?.android?.versionCode || 1);
  return { version, versionCode };
}

export function UpdatePopup() {
  const theme = useTheme();
  const [update, setUpdate] = useState<RemoteUpdatePayload | null>(null);
  const [visible, setVisible] = useState(false);
  const current = getCurrentAppVersion();

  useEffect(() => {
    let cancelled = false;
    const checkUrl =
      String((Constants.expoConfig?.extra as any)?.updateCheckUrl || '').trim() ||
      DEFAULT_UPDATE_CHECK_URL;

    const timer = setTimeout(async () => {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const abortTimer = setTimeout(() => {
        try {
          ctrl?.abort();
        } catch {}
      }, 8000);

      try {
        const sep = checkUrl.includes('?') ? '&' : '?';
        const res = await fetch(`${checkUrl}${sep}t=${Date.now()}`, {
          headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
          signal: ctrl?.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as Partial<RemoteUpdatePayload>;
        if (!data || !data.version || !data.downloadUrl) return;
        if (!/^https?:\/\//i.test(String(data.downloadUrl).trim())) return;

        const remoteVer = String(data.version).trim();
        const remoteCode = Number(data.versionCode || 0);
        const isNewer =
          compareVersions(remoteVer, current.version) > 0 ||
          (Platform.OS === 'android' && remoteCode > current.versionCode);
        if (!isNewer) return;

        const force = Boolean(data.force);
        if (!force) {
          const skipped = await AsyncStorage.getItem(SKIP_VERSION_KEY).catch(() => null);
          if (skipped === remoteVer) return;
        }

        if (!cancelled) {
          setUpdate({
            version: remoteVer,
            versionCode: remoteCode > 0 ? remoteCode : undefined,
            force,
            title: data.title ? String(data.title).trim() : 'New Update Available',
            changelog: data.changelog ? String(data.changelog).trim() : undefined,
            downloadUrl: String(data.downloadUrl).trim(),
          });
          setVisible(true);
        }
      } catch {
        // Silent failure when offline or update manifest is not yet published
      } finally {
        clearTimeout(abortTimer);
      }
    }, 800);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [current.version, current.versionCode]);

  if (!visible || !update) return null;

  const isForce = Boolean(update.force);

  const handleClose = () => {
    if (!isForce) setVisible(false);
  };

  const handleSkip = async () => {
    if (isForce) return;
    setVisible(false);
    try {
      await AsyncStorage.setItem(SKIP_VERSION_KEY, update.version);
    } catch {}
  };

  const handleUpdate = async () => {
    try {
      await Linking.openURL(update.downloadUrl);
    } catch {}
    if (!isForce) setVisible(false);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <Pressable style={styles.backdrop} onPress={handleClose}>
        <Pressable
          style={[
            styles.card,
            {
              backgroundColor: theme.bgElevated,
              borderColor: theme.cardBorderStrong,
            },
          ]}
          onPress={(e) => e.stopPropagation?.()}
        >
          {!isForce ? (
            <Pressable
              accessibilityLabel="Close"
              onPress={handleClose}
              style={[styles.closeBtn, { backgroundColor: theme.card }]}
            >
              <X size={16} color={theme.textMuted} />
            </Pressable>
          ) : null}

          <View
            style={[
              styles.iconRing,
              {
                backgroundColor: theme.accentSoft,
                borderColor: theme.accentBorder,
              },
            ]}
          >
            <ArrowUpCircle size={26} color={theme.accentBright} />
          </View>

          <Text style={[styles.title, { color: theme.text }]}>
            {update.title || 'New Update Available'}
          </Text>

          <View
            style={[
              styles.versionPill,
              {
                backgroundColor: theme.card,
                borderColor: theme.cardBorderStrong,
              },
            ]}
          >
            <Text style={[styles.versionText, { color: theme.textMuted }]}>
              v{current.version} →{' '}
              <Text style={{ color: theme.accentBright, fontWeight: '800' }}>
                v{update.version}
              </Text>
            </Text>
          </View>

          {update.changelog ? (
            <Text style={[styles.changelog, { color: theme.textMuted }]}>
              {update.changelog}
            </Text>
          ) : null}

          <Pressable
            style={[styles.updateBtn, { backgroundColor: theme.accent }]}
            onPress={handleUpdate}
          >
            <Download size={15} color={theme.accentFg} />
            <Text style={[styles.updateText, { color: theme.accentFg }]}>
              Update Now
            </Text>
            <ExternalLink size={14} color={theme.accentFg} />
          </Pressable>

          {!isForce ? (
            <View style={styles.secondaryRow}>
              <Pressable style={styles.secondaryBtn} onPress={handleClose}>
                <Text style={[styles.secondaryText, { color: theme.textMuted }]}>
                  Later
                </Text>
              </Pressable>
              <View style={styles.dot} />
              <Pressable style={styles.secondaryBtn} onPress={handleSkip}>
                <Text style={[styles.secondaryText, { color: theme.textSubtle }]}>
                  Skip this version
                </Text>
              </Pressable>
            </View>
          ) : (
            <Text style={[styles.forceNote, { color: theme.textSubtle }]}>
              This update is required to continue using ModFlix.
            </Text>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.74)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 18,
    alignItems: 'center',
  },
  closeBtn: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconRing: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
    textAlign: 'center',
    marginBottom: 10,
  },
  versionPill: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    marginBottom: 14,
  },
  versionText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  changelog: {
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 20,
    paddingHorizontal: 6,
  },
  updateBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: radius.pill,
    paddingVertical: 13,
    paddingHorizontal: 18,
  },
  updateText: {
    fontSize: 14.5,
    fontWeight: '800',
    letterSpacing: 0.1,
  },
  secondaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
    gap: 10,
  },
  secondaryBtn: {
    paddingVertical: 6,
    paddingHorizontal: 6,
  },
  secondaryText: {
    fontSize: 12.5,
    fontWeight: '600',
  },
  dot: {
    width: 3,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  forceNote: {
    marginTop: 12,
    fontSize: 12,
    textAlign: 'center',
  },
});
