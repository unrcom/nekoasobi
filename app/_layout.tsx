/**
 * アプリの根（Navigation の入口）。本物の部品を 1 回作り（`createDefaultAppServices`）、状態の provider（`AppStateProvider`）の下に、
 * 画面の振り分け（`RootNavigator`）を置く。どの画面を出すかは、`decideRoute`（ScreenContext の `route`）だけが決める。
 * ここには、時計・端末の保存・通信・ログインの値の更新を置かない（NFR3.2：ログインの値を新しくするのは U6 だけ。U6 の SessionGate）。
 * 接続先の設定が足りないとき（`SupabaseConfigError`）は、設定が足りない画面を出す（アプリを倒さない）。
 */
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useMemo } from 'react';
import { Dimensions, Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { SupabaseConfigError } from '../src/data/supabase';
import { warmUpOrientation } from '../src/play/orientationLock';
import { RootNavigator } from '../src/screens/RootNavigator';
import { createDefaultAppServices } from '../src/state/defaultServices';
import type { AppServices } from '../src/state/assemble';
import { AppStateProvider } from '../src/state/AppStateProvider';
import { colors, fontSize, spacing } from '../src/ui/theme';

function ConfigErrorScreen({ message }: { message: string }) {
  return (
    <View style={styles.center}>
      <Text accessibilityRole="header" style={styles.title}>
        設定が足りません
      </Text>
      <Text style={styles.body}>{message}</Text>
    </View>
  );
}

export default function RootLayout() {
  const created = useMemo<{ services: AppServices } | { error: string }>(() => {
    try {
      // Expo は、ビルドのとき `process.env.EXPO_PUBLIC_…` の**名前の書き方のまま**の所だけ値に置きかえる。
      // `process.env` をまるごと渡すと、本番のビルドで空になるので、使う名前を 1 つずつ書く。
      const env = {
        EXPO_PUBLIC_SUPABASE_URL: process.env.EXPO_PUBLIC_SUPABASE_URL,
        EXPO_PUBLIC_SUPABASE_ANON_KEY: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
        EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
        EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
      };
      return { services: createDefaultAppServices(env, Platform.OS === 'ios' ? 'ios' : 'android') };
    } catch (error) {
      if (error instanceof SupabaseConfigError) return { error: error.message };
      throw error;
    }
  }, []);

  // 起動して最初の遊びだけ向きが固定されなかった（iPad 実機）ため、起動して最初の 1 回、向きの部品を通しておく
  useEffect(() => {
    if ('error' in created) return;
    const { log } = created.services;
    warmUpOrientation(Platform.OS, Dimensions.get('window')).catch(() => {
      try {
        log.report('orientation_lock_failed', { place: 'launch', kind: 'lock' });
      } catch {
        // 出し口の失敗は、起動に持ち込まない
      }
    });
  }, [created]);

  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      {'error' in created ? (
        <ConfigErrorScreen message={created.error} />
      ) : (
        <AppStateProvider services={created.services}>
          <RootNavigator />
        </AppStateProvider>
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, backgroundColor: colors.surface },
  title: { fontSize: fontSize.title, fontWeight: '700', color: colors.text, marginBottom: spacing.md },
  body: { fontSize: fontSize.body, color: colors.text, textAlign: 'center' },
});
