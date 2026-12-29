import React from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Bookmark, Home, Search, Settings } from 'lucide-react-native';
import { ScrimGradient } from '@/components/ScrimGradient';
import { useAppStore } from '@/store/useAppStore';
import { radius, rgbaFromHex, useTheme } from '@/theme';

type TabRouteName = 'index' | 'search' | 'library' | 'settings';

const TAB_META: Record<TabRouteName, { label: string }> = {
  index: { label: 'Home' },
  search: { label: 'Search' },
  library: { label: 'Library' },
  settings: { label: 'Settings' },
};

function TabIcon({
  name,
  focused,
  color,
}: {
  name: string;
  focused: boolean;
  color: string;
}) {
  const strokeWidth = focused ? 2.4 : 1.85;
  const size = 20;
  if (name === 'index') return <Home size={size} color={color} strokeWidth={strokeWidth} />;
  if (name === 'search') return <Search size={size} color={color} strokeWidth={strokeWidth} />;
  if (name === 'library') {
    return (
      <Bookmark
        size={size}
        color={color}
        strokeWidth={strokeWidth}
        fill={focused ? color : 'none'}
      />
    );
  }
  return <Settings size={size} color={color} strokeWidth={strokeWidth} />;
}

function ModFlixMobileDock({ state, navigation }: any) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const hasWatching = useAppStore((s) => s.continueWatching.length > 0);
  const bottomPad = Math.max(insets.bottom, 12);
  const anchorHeight = bottomPad + 96;

  return (
    <View
      pointerEvents="box-none"
      collapsable={false}
      style={[styles.dockAnchor, { height: anchorHeight }]}
    >
      {/* Smooth OLED fade beneath floating dock so posters melt gracefully */}
      <View
        pointerEvents="none"
        style={[styles.dockFadeWrap, { height: anchorHeight }]}
      >
        <ScrimGradient
          colors={[rgbaFromHex(theme.bg, 0), rgbaFromHex(theme.bg, 0.72), theme.bg]}
          offsets={[0, 0.55, 1]}
        />
      </View>

      <View
        pointerEvents="box-none"
        collapsable={false}
        style={[
          styles.dockOuter,
          {
            bottom: bottomPad,
          },
        ]}
      >
        <View
          collapsable={false}
          style={[
            styles.dockPill,
            {
              backgroundColor:
                theme.surfacePresetId === 'oled'
                  ? 'rgba(13, 13, 17, 0.86)'
                  : 'rgba(17, 17, 25, 0.88)',
              borderColor: 'rgba(255, 255, 255, 0.13)',
              borderTopColor: 'rgba(255, 255, 255, 0.22)',
            },
            Platform.OS === 'web'
              ? ({
                  backdropFilter: 'blur(28px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(28px) saturate(180%)',
                  boxShadow:
                    '0 18px 42px rgba(0, 0, 0, 0.84), inset 0 1px 0 rgba(255, 255, 255, 0.12)',
                } as any)
              : styles.nativeShadow,
          ]}
        >
          {state.routes.map((route: any, index: number) => {
            const isFocused = state.index === index;
            const meta = TAB_META[route.name as TabRouteName] || { label: route.name };
            const activeColor =
              theme.accentPresetId === 'white' ? '#FFFFFF' : theme.accentBright;
            const showDot = route.name === 'library' && hasWatching && !isFocused;

            const onPress = () => {
              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!isFocused && !event.defaultPrevented) {
                navigation.navigate(route.name, route.params);
              }
            };

            const onLongPress = () => {
              navigation.emit({
                type: 'tabLongPress',
                target: route.key,
              });
            };

            return (
              <Pressable
                key={route.key}
                accessibilityRole="button"
                accessibilityState={isFocused ? { selected: true } : {}}
                accessibilityLabel={meta.label}
                hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                onPress={onPress}
                onLongPress={onLongPress}
                style={({ pressed }) => [
                  styles.dockItem,
                  isFocused && {
                    backgroundColor:
                      theme.accentPresetId === 'white'
                        ? 'rgba(255, 255, 255, 0.14)'
                        : theme.accentSoft,
                  },
                  pressed && { opacity: 0.72, transform: [{ scale: 0.94 }] },
                  Platform.OS === 'web'
                    ? ({
                        cursor: 'pointer',
                        transition: 'background-color 200ms ease, transform 150ms ease',
                      } as any)
                    : null,
                ]}
              >
                <View style={styles.iconSlot}>
                  <TabIcon
                    name={route.name}
                    focused={isFocused}
                    color={isFocused ? activeColor : theme.textMuted}
                  />
                  {showDot ? (
                    <View style={[styles.dockDot, { backgroundColor: theme.accent }]} />
                  ) : null}
                </View>
                <Text
                  style={[
                    styles.dockLabel,
                    { color: isFocused ? '#FFFFFF' : theme.textMuted },
                  ]}
                  numberOfLines={1}
                >
                  {meta.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const theme = useTheme();
  return (
    <Tabs
      tabBar={(props) => <ModFlixMobileDock {...props} />}
      screenOptions={{
        headerShown: false,
        lazy: true,
        sceneStyle: { backgroundColor: theme.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="search" options={{ title: 'Search' }} />
      <Tabs.Screen name="library" options={{ title: 'Library' }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  dockAnchor: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'flex-end',
    zIndex: 50,
    elevation: 24,
  },
  dockFadeWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 0,
  },
  dockOuter: {
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 2,
    elevation: 25,
  },
  iconSlot: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dockDot: {
    position: 'absolute',
    top: -2,
    right: -5,
    width: 5.5,
    height: 5.5,
    borderRadius: 3,
  },
  dockPill: {
    width: '100%',
    maxWidth: 376,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
    gap: 2,
  },
  nativeShadow: {
    elevation: 18,
    shadowColor: '#000',
    shadowOpacity: 0.65,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
  },
  dockItem: {
    flex: 1,
    minHeight: 50,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: radius.pill,
    gap: 3,
    overflow: 'hidden',
  },
  dockLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
});
