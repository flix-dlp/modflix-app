import React, { useEffect, useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ExternalLink, Send, X } from 'lucide-react-native';
import { radius, useTheme } from '@/theme';

export const TELEGRAM_CHANNEL_URL = 'https://t.me/modflixOfficial';
const DISMISS_KEY = 'modflix_telegram_popup_dismissed_v1';

export function TelegramPopup() {
  const theme = useTheme();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const dismissed = await AsyncStorage.getItem(DISMISS_KEY);
        if (!cancelled && dismissed !== '1') {
          setVisible(true);
        }
      } catch {
        if (!cancelled) setVisible(true);
      }
    }, 2800);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  const dismissForever = async () => {
    setVisible(false);
    try {
      await AsyncStorage.setItem(DISMISS_KEY, '1');
    } catch {}
  };

  const handleJoin = async () => {
    setVisible(false);
    try {
      await AsyncStorage.setItem(DISMISS_KEY, '1');
    } catch {}
    try {
      await Linking.openURL(TELEGRAM_CHANNEL_URL);
    } catch {}
  };

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => setVisible(false)}
    >
      <Pressable style={styles.backdrop} onPress={() => setVisible(false)}>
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
          <Pressable
            accessibilityLabel="Close"
            onPress={() => setVisible(false)}
            style={[styles.closeBtn, { backgroundColor: theme.card }]}
          >
            <X size={16} color={theme.textMuted} />
          </Pressable>

          <View style={styles.iconRing}>
            <Send size={24} color="#229ED9" />
          </View>

          <Text style={[styles.title, { color: theme.text }]}>
            Join ModFlix on Telegram
          </Text>
          <Text style={[styles.body, { color: theme.textMuted }]}>
            Get latest updates, new Vega plugins, bug fixes, and support on{' '}
            <Text style={{ color: '#229ED9', fontWeight: '700' }}>@modflixOfficial</Text>.
          </Text>

          <Pressable style={styles.joinBtn} onPress={handleJoin}>
            <Send size={15} color="#FFFFFF" />
            <Text style={styles.joinText}>Join Channel</Text>
            <ExternalLink size={14} color="rgba(255,255,255,0.85)" />
          </Pressable>

          <View style={styles.secondaryRow}>
            <Pressable style={styles.secondaryBtn} onPress={() => setVisible(false)}>
              <Text style={[styles.secondaryText, { color: theme.textMuted }]}>Later</Text>
            </Pressable>
            <View style={styles.dot} />
            <Pressable style={styles.secondaryBtn} onPress={dismissForever}>
              <Text style={[styles.secondaryText, { color: theme.textSubtle }]}>
                Don&apos;t show again
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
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
    backgroundColor: 'rgba(34,158,217,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(34,158,217,0.38)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
    textAlign: 'center',
    marginBottom: 8,
  },
  body: {
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: 20,
    paddingHorizontal: 6,
  },
  joinBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#229ED9',
    borderRadius: radius.pill,
    paddingVertical: 13,
    paddingHorizontal: 18,
  },
  joinText: {
    color: '#FFFFFF',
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
});
