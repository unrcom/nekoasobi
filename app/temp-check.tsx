/**
 * TEMP-U3-CHECK・TEMP-U6-CHECK：Build and Test の実機の確かめ専用の一時の画面（確かめが終わったら消す。残さない）。
 * 確かめ用の表示（版を 7 回たたく）がオンのときだけ、ホームの「実機の確かめ（一時）」から開く。
 *
 * 結果は画面の文字で見せる（Release では端末のログの行が見えないため）。
 * ここに残るのは、読み取りだけの確かめ（配るビルドにも入る）：
 *   U3-3  設定の読み取り（本物の store・本物の AsyncStorage）
 *   D1-a  ログインの暗号の鍵が、あるかないか（SecureStore。鍵の値は出さない）
 * 書き込み・削除の操作と、つないでいる試しのプロジェクト名の表示は、1.0.0（U1。FR4.1）で `src/dev/TempCheckDanger.tsx` に分けた。
 * 開発用（`__DEV__`）か、診断あり（`EXPO_PUBLIC_ORIENTATION_PROBE=1`）のときだけ読み込む（配るビルドの成果物には入れない。ビルドの手順が検査する）。
 * 画面に出さないもの：保存の中身・鍵の値・しるし・アドレス・アカウントの ID。出すのは、長さ・あるかないか・状態の名前だけ。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createSecureStoreKeyStore } from '../src/account/adapters';
import { SESSION_CIPHER_KEY } from '../src/account/policy';
import type { TempCheckDangerProps } from '../src/dev/TempCheckDanger';
import { PREY_KINDS } from '../src/prey/kinds';
import { createAsyncStorageAdapter, createSettingsStore, SETTINGS_KEY_V2, type DeviceSettings } from '../src/settings';
import { loginRestoreLine } from '../src/shell/homeTexts';
import { useAccount } from '../src/state/AppStateProvider';
import { Button, Heading, SubHeading } from '../src/ui/controls';
import { colors, fontSize, spacing } from '../src/ui/theme';

/**
 * 危ない部分（`src/dev/TempCheckDanger.tsx`）は、開発用か、診断ありのときだけ読み込む。配るビルドでは、下の条件が偽に決まる：
 * Metro が、`__DEV__`（配るビルドでは偽）と `process.env.EXPO_PUBLIC_ORIENTATION_PROBE`（`--probe` のときだけ 1。そうでなければ値なし）を、その場の値に置き換え、
 * 偽に決まった分かれ道を消してから、読み込む先を集める（metro-transform-worker）。条件は、この 1 行のなかに、そのまま書く（関数や別のファイルに出さない。出すと、置き換えが効かない）。
 * 実際の成果物で落ちているかは、`scripts/check-no-temp-danger.mjs --artifact` が検査する（落ちていなければ、ビルドが失敗する）。
 */
const TempCheckDanger: React.ComponentType<TempCheckDangerProps> | null =
  __DEV__ || process.env.EXPO_PUBLIC_ORIENTATION_PROBE === '1' ? require('../src/dev/TempCheckDanger').TempCheckDanger : null;

function TempButton({ label, variant, onPress }: { label: string; variant: 'secondary' | 'danger'; onPress: () => void }) {
  return <Button label={label} variant={variant} onPress={onPress} testID={`temp-${label.split(' ')[0]}`} />;
}

function errorText(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  return String(e);
}

export default function TempCheck() {
  const router = useRouter();
  const account = useAccount();
  const [lines, setLines] = useState<string[]>([]);
  const settingsStore = useMemo(() => createSettingsStore(createAsyncStorageAdapter(), PREY_KINDS), []);
  const keyStore = useMemo(() => createSecureStoreKeyStore(), []);

  const say = (text: string) => setLines((prev) => [`${prev.length + 1}. ${text}`, ...prev].slice(0, 40));
  const run = (label: string, fn: () => Promise<string>) => async () => {
    try {
      say(`${label} → ${await fn()}`);
    } catch (e) {
      say(`${label} → 投げた：${errorText(e)}`);
    }
  };
  const storedLength = async () => {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY_V2);
    return raw === null ? 'なし' : `${raw.length} 文字`;
  };
  const describeRead = (r: { status: string; settings: DeviceSettings; notice: boolean }) =>
    `status=${r.status} notice=${r.notice} 順番=${r.settings.preyOrder.length}段 カメラ=${r.settings.playPreferences.cameraOn ? 'ON' : 'OFF'} 回数=${r.settings.cameraInvitation.playCount} 印=${r.settings.cameraInvitation.legacyCameraUserMark}`;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Heading testID="temp-check-heading">実機の確かめ（一時）</Heading>
        <Text style={styles.note}>TEMP-U3-CHECK・TEMP-U6-CHECK。確かめが終わったら消します。{Platform.OS}</Text>
        <Text style={styles.note}>
          状態：{account.account.phase} / {loginRestoreLine(account.loginRestore) ?? 'ログインの復元：—'}
        </Text>

        <SubHeading>結果（新しいものが上）</SubHeading>
        <View style={styles.log} testID="temp-check-log">
          {lines.length === 0 ? <Text style={styles.line}>（まだ何もしていません）</Text> : lines.map((l) => <Text key={l} style={styles.line}>{l}</Text>)}
        </View>

        <SubHeading>U3 設定の読み取り（G5・G6）</SubHeading>
        <TempButton label="U3-3 読む" variant="secondary" onPress={run('読む', async () => `${describeRead(await settingsStore.loadSettings())} 保存の文字=${await storedLength()}`)} />

        <SubHeading>U6 D1 鍵置き場（SecureStore）</SubHeading>
        <Text style={styles.note}>鍵の値は出しません。あるかないかだけ見ます。</Text>
        <TempButton label="D1-a ログインの暗号の鍵が、あるか" variant="secondary" onPress={run('鍵', async () => ((await keyStore.get(SESSION_CIPHER_KEY)) === null ? 'なし' : 'あり'))} />

        {TempCheckDanger ? <TempCheckDanger run={run} /> : null}

        <Button label="戻る" variant="link" onPress={() => router.back()} testID="temp-check-back" />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, gap: spacing.md },
  note: { fontSize: fontSize.caption, color: colors.textMuted },
  log: { gap: 4, padding: spacing.md, borderWidth: 1, borderColor: colors.textMuted },
  line: { fontSize: fontSize.caption, color: colors.text },
});
