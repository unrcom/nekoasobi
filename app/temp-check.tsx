/**
 * TEMP-U3-CHECK・TEMP-U6-CHECK：Build and Test の実機の確かめ専用の一時の画面（確かめが終わったら消す。残さない）。
 * 確かめ用の表示（版を 7 回たたく）がオンのときだけ、ホームの「実機の確かめ（一時）」から開く。
 *
 * 結果は画面の文字で見せる（Release では端末のログの行が見えないため）。
 * 状態を書きかえるボタンは置かない（U6 の CD8）：サインイン・つなぐ・消す・記録を送る確かめは、アプリの本物の画面（S0・S9・遊び）でする。
 * ここにあるのは、本物の部品に直接つながる確かめだけ：
 *   U3 G5・G6  設定の保存（本物の store・本物の AsyncStorage）
 *   U6 D0     本物の AsyncStorage（部品に直接）と、そろえる包みを通した確かめ（GR13-c・GR13-d）
 *   U6 D1・D2  SecureStore の鍵だけを消す（暗号の値は残す）
 * 画面に出さないもの：保存の中身・鍵の値・しるし・アドレス・アカウントの ID。出すのは、長さ・あるかないか・状態の名前だけ。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { createSecureStoreKeyStore } from '../src/account/adapters';
import { SESSION_CIPHER_KEY } from '../src/account/policy';
import { PREY_KINDS } from '../src/prey/kinds';
import {
  createAsyncStorageAdapter,
  createLogPort,
  createPaddedStore,
  createSettingsStore,
  defaults,
  DEBUG_FLAGS_KEY,
  READFAIL_MARK_KEY,
  SETTINGS_KEY_V2,
  type DeviceSettings,
} from '../src/settings';
import { loginRestoreLine } from '../src/shell/homeTexts';
import { useAccount } from '../src/state/AppStateProvider';
import { Button, Heading, SubHeading } from '../src/ui/controls';
import { colors, fontSize, spacing } from '../src/ui/theme';

const RECORD_KEY = 'nekoui.pending.v2';
const D0_LONG = 'u6check.k1';
const D0_SHORT = 'u6check.s';
const D0_PADDED_SHORT = 'u6check.p';
const LONG_TEXT = 'x'.repeat(3000);

/**
 * 保存の文字がいちばん長くなる設定（U4：本当の最長。BR9.2）：順番は 14 段（各 5 匹・各 120 秒）・回数は上限（99,999）・印「そう」・カメラ ON。
 * 種類ごとの設定は、間 30・ばらつき 30・2 倍・遊びの設定は最長の値（古い項目 selected・count は、0.3.1 の保存を読み替える道のために残る）。
 */
export function longestSettings(): DeviceSettings {
  const base = defaults(PREY_KINDS);
  return {
    ...base,
    preySetups: base.preySetups.map((s, i) => ({ ...s, selected: i < 2, count: 20, intervalSec: 30, spreadSec: 30, sizeScale: 2, speedScale: 2 })),
    preyOrder: Array.from({ length: 14 }, (_, i) => ({ kindId: PREY_KINDS[i % PREY_KINDS.length].id, count: 5, displaySeconds: 120 })),
    playPreferences: { playCapMinutes: 120, absentEndSeconds: 300, boredSeconds: 120, soundOn: false, background: 'light', cameraOn: true },
    cameraInvitation: { playCount: 99999, legacyCameraUserMark: 'legacy' },
  };
}

/** 保存の文字がいちばん短くなる設定（U4：本当の最短。BR9.2）：順番は空・回数 0・印「まだ決めていない」・カメラ OFF（縮むときの確かめ） */
export function shortestSettings(): DeviceSettings {
  const base = defaults(PREY_KINDS);
  return {
    ...base,
    preySetups: base.preySetups.map((s) => ({ ...s, count: 1, intervalSec: 0, spreadSec: 0, sizeScale: 0.5, speedScale: 0.5 })),
    preyOrder: [],
    playPreferences: { playCapMinutes: 1, absentEndSeconds: 30, boredSeconds: 10, soundOn: true, background: 'dark', cameraOn: false },
    cameraInvitation: { playCount: 0, legacyCameraUserMark: 'unmarked' },
  };
}

function TempButton({ label, variant, onPress }: { label: string; variant: 'secondary' | 'danger'; onPress: () => void }) {
  return <Button label={label} variant={variant} onPress={onPress} testID={`temp-${label.split(' ')[0]}`} />;
}

function errorText(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message}`;
  return String(e);
}

/** つないでいる試しのプロジェクトの名前（URL の先頭の部分だけ） */
function projectRef(): string {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  if (!url) return '（なし）';
  try {
    return new URL(url).hostname.split('.')[0];
  } catch {
    return '（読めない）';
  }
}

export default function TempCheck() {
  const router = useRouter();
  const account = useAccount();
  const [lines, setLines] = useState<string[]>([]);
  const settingsStore = useMemo(() => createSettingsStore(createAsyncStorageAdapter(), PREY_KINDS), []);
  const padded = useMemo(() => createPaddedStore(createAsyncStorageAdapter(), { log: createLogPort() }), []);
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

  const readDirect = (key: string) => async () => {
    const v = await AsyncStorage.getItem(key);
    return v === null ? 'null（まちがいなし）' : `${v.length} 文字`;
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Heading testID="temp-check-heading">実機の確かめ（一時）</Heading>
        <Text style={styles.note}>
          TEMP-U3-CHECK・TEMP-U6-CHECK。確かめが終わったら消します。{Platform.OS} / つないでいる試し：{projectRef()}
        </Text>
        <Text style={styles.note}>
          状態：{account.account.phase} / {loginRestoreLine(account.loginRestore) ?? 'ログインの復元：—'}
        </Text>

        <SubHeading>結果（新しいものが上）</SubHeading>
        <View style={styles.log} testID="temp-check-log">
          {lines.length === 0 ? <Text style={styles.line}>（まだ何もしていません）</Text> : lines.map((l) => <Text key={l} style={styles.line}>{l}</Text>)}
        </View>

        <SubHeading>U3 設定の保存（G5・G6）</SubHeading>
        <TempButton label="U3-1 最長を書く" variant="secondary" onPress={run('最長を書く', async () => `ok=${(await settingsStore.saveSettings(longestSettings())).ok} 保存の文字=${await storedLength()}`)} />
        <TempButton label="U3-2 最短を書く（縮む）" variant="secondary" onPress={run('最短を書く', async () => `ok=${(await settingsStore.saveSettings(shortestSettings())).ok} 保存の文字=${await storedLength()}`)} />
        <TempButton label="U3-3 読む" variant="secondary" onPress={run('読む', async () => `${describeRead(await settingsStore.loadSettings())} 保存の文字=${await storedLength()}`)} />
        <TempButton
          label="U3-4 別のキーを書く（表を書く頼み）"
          variant="secondary"
          onPress={run('別のキーを書く', async () => {
            const v = (await AsyncStorage.getItem(DEBUG_FLAGS_KEY)) ?? '{}';
            await AsyncStorage.setItem(DEBUG_FLAGS_KEY, v); // 今の値をそのまま書き直す（確かめ用の表示は消えない）
            return 'ok';
          })}
        />
        <TempButton
          label="U3-5 片付け（v2 と読めなかった印を取り除く）"
          variant="danger"
          onPress={run('片付け', async () => {
            await AsyncStorage.removeItem(SETTINGS_KEY_V2);
            await AsyncStorage.removeItem(READFAIL_MARK_KEY);
            return `ok 保存の文字=${await storedLength()}`;
          })}
        />

        <SubHeading>U6 D0 本物の AsyncStorage（部品に直接）</SubHeading>
        <TempButton label={`D0-a ${D0_LONG} に 3,000 文字を書く`} variant="secondary" onPress={run('k1 を書く', async () => { await AsyncStorage.setItem(D0_LONG, LONG_TEXT); return 'ok'; })} />
        <TempButton label={`D0-b ${D0_LONG} を読む`} variant="secondary" onPress={run('k1 を読む', readDirect(D0_LONG))} />
        <TempButton label={`D0-c ${D0_SHORT} に短い値を書く`} variant="secondary" onPress={run('s を書く', async () => { await AsyncStorage.setItem(D0_SHORT, 'short'); return 'ok'; })} />
        <TempButton label={`D0-d ${D0_SHORT} を読む`} variant="secondary" onPress={run('s を読む', readDirect(D0_SHORT))} />
        <TempButton
          label="D0-e u6check のキーを片付ける"
          variant="danger"
          onPress={run('u6check を片付ける', async () => {
            await AsyncStorage.multiRemove([D0_LONG, D0_SHORT, D0_PADDED_SHORT]);
            return 'ok';
          })}
        />

        <SubHeading>U6 D0 印を先に作る形（GR13-d）。シミュレーターだけで行う</SubHeading>
        <Text style={styles.note}>記録のキー（nekoui.pending.v2）に書きます。シミュレーターだけで行い、実機では押さないでください。</Text>
        <TempButton label="D0-9a 印のキーを先に作る（ensureMarkKey）" variant="secondary" onPress={run('ensureMarkKey', async () => JSON.stringify(await padded.ensureMarkKey()))} />
        <TempButton label="D0-9b 記録のキーに長い値を書く（包みを通す）" variant="secondary" onPress={run('記録のキーを書く', async () => JSON.stringify(await padded.write(RECORD_KEY, JSON.stringify({ t: LONG_TEXT }))))} />
        <TempButton label="D0-9c 記録のキーを読む（包みを通す）" variant="secondary" onPress={run('記録のキーを読む', async () => { const r = await padded.read(RECORD_KEY); return r.status === 'ok' ? (r.value === null ? 'ok null' : `ok ${r.value.length} 文字`) : `failed ${r.reason}`; })} />
        <TempButton label="D0-9d 短いキーを包みで書く" variant="secondary" onPress={run('短いキーを書く', async () => JSON.stringify(await padded.write(D0_PADDED_SHORT, 'p')))} />
        <TempButton label="D0-9e 印の様子（health）" variant="secondary" onPress={run('health', async () => JSON.stringify(padded.health()))} />

        <SubHeading>U6 D1・D2 鍵置き場（SecureStore）</SubHeading>
        <Text style={styles.note}>鍵の値は出しません。あるかないかだけ見ます。</Text>
        <TempButton label="D1-a ログインの暗号の鍵が、あるか" variant="secondary" onPress={run('鍵', async () => ((await keyStore.get(SESSION_CIPHER_KEY)) === null ? 'なし' : 'あり'))} />
        <TempButton label="D1-b 鍵だけを消す（暗号の値は残す）" variant="danger" onPress={run('鍵だけを消す', async () => { await keyStore.delete(SESSION_CIPHER_KEY); return 'ok。アプリを閉じて開き直すと、ログインの復元が discarded になるはず'; })} />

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
