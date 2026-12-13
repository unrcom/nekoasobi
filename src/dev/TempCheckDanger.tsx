/**
 * 確かめ画面（`app/temp-check.tsx`）の、危ない部分（1.0.0 の U1。FR4.1・BR3.1〜BR3.3）。設定のキーを書く・消す・記録のキーに書く・ログインの暗号の鍵を消す操作と、つないでいる試しのプロジェクト名の表示を、
 * ここに集めた。D0 の実験のボタンは、読むだけの物も、ここに置く（本人の決め）。
 *
 * この部品は、開発用（`__DEV__`）か、診断あり（`ios-build.sh device --probe`。`EXPO_PUBLIC_ORIENTATION_PROBE=1`）のときだけ、`app/temp-check.tsx` が読み込む。
 * 配るビルド（`archive`・`--probe` なしの `device`）の成果物には入れない：ビルドの手順が、ソース（①）と成果物（②）の 2 段で検査して、破れたら失敗する（`scripts/check-no-temp-danger.mjs`）。
 * 成果物の検査（②）が探す「目印」は、分けるまとまりごとに 1 つずつ、下の `testID` に、**英数字・`-`・`/` だけの固定の文字列**として置く（実行時に組み立てない）。
 *   `tc-danger/settings-write`（U3 の設定を書く・消す）・`tc-danger/d0-keys`（D0 の実験）・`tc-danger/d09-marks`（記録のキーの実験）・`tc-danger/key-delete`（鍵を消す）・`tc-danger/project-ref`（プロジェクト名）
 * どの目印も、ほかの目印の一部（前の部分）にならない（成果物の中の文字は、区切りなしに並ぶことがあり、「`d0` が `d09` の中に見つかる」ような数え違いを防ぐため）。
 * 目印の一覧は `scripts/check-no-temp-danger.mjs` の `MARKERS`（同じ文字列。ここと食い違うと、検査の試験が落ちる）。`u6check.` で始まる鍵の名前は、このファイルだけに置く。
 * 画面に出さないもの：保存の中身・鍵の値・しるし・アドレス・アカウントの ID。出すのは、長さ・あるかないか・状態の名前だけ。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { createSecureStoreKeyStore } from '../account/adapters';
import { SESSION_CIPHER_KEY } from '../account/policy';
import { PREY_KINDS } from '../prey/kinds';
import {
  createAsyncStorageAdapter,
  createLogPort,
  createPaddedStore,
  createSettingsStore,
  DEBUG_FLAGS_KEY,
  READFAIL_MARK_KEY,
  SETTINGS_KEY_V2,
} from '../settings';
import { Button, SubHeading } from '../ui/controls';
import { colors, fontSize } from '../ui/theme';
import { longestSettings, shortestSettings } from './tempCheckSettings';

const RECORD_KEY = 'nekoui.pending.v2';
const D0_LONG = 'u6check.k1';
const D0_SHORT = 'u6check.s';
const D0_PADDED_SHORT = 'u6check.p';
const LONG_TEXT = 'x'.repeat(3000);

export type TempCheckDangerProps = {
  /** 確かめの 1 つ：押したら、`fn` の答えを結果の欄に出す（`app/temp-check.tsx` の `run`） */
  run: (label: string, fn: () => Promise<string>) => () => Promise<void>;
};

function DangerButton({ label, variant, onPress }: { label: string; variant: 'secondary' | 'danger'; onPress: () => void }) {
  return <Button label={label} variant={variant} onPress={onPress} testID={`temp-${label.split(' ')[0]}`} />;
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

const storedLength = async () => {
  const raw = await AsyncStorage.getItem(SETTINGS_KEY_V2);
  return raw === null ? 'なし' : `${raw.length} 文字`;
};

const readDirect = (key: string) => async () => {
  const v = await AsyncStorage.getItem(key);
  return v === null ? 'null（まちがいなし）' : `${v.length} 文字`;
};

export function TempCheckDanger({ run }: TempCheckDangerProps) {
  const settingsStore = useMemo(() => createSettingsStore(createAsyncStorageAdapter(), PREY_KINDS), []);
  const padded = useMemo(() => createPaddedStore(createAsyncStorageAdapter(), { log: createLogPort() }), []);
  const keyStore = useMemo(() => createSecureStoreKeyStore(), []);

  return (
    <View testID="temp-danger-root">
      <Text style={styles.note}>つないでいる試し：</Text>
      <Text style={styles.note} testID="tc-danger/project-ref">
        {projectRef()}
      </Text>

      <View testID="tc-danger/settings-write">
        <SubHeading>U3 設定の保存を書き換える（G5・G6）</SubHeading>
        <DangerButton label="U3-1 最長を書く" variant="secondary" onPress={run('最長を書く', async () => `ok=${(await settingsStore.saveSettings(longestSettings())).ok} 保存の文字=${await storedLength()}`)} />
        <DangerButton label="U3-2 最短を書く（縮む）" variant="secondary" onPress={run('最短を書く', async () => `ok=${(await settingsStore.saveSettings(shortestSettings())).ok} 保存の文字=${await storedLength()}`)} />
        <DangerButton
          label="U3-4 別のキーを書く（表を書く頼み）"
          variant="secondary"
          onPress={run('別のキーを書く', async () => {
            const v = (await AsyncStorage.getItem(DEBUG_FLAGS_KEY)) ?? '{}';
            await AsyncStorage.setItem(DEBUG_FLAGS_KEY, v); // 今の値をそのまま書き直す（確かめ用の表示は消えない）
            return 'ok';
          })}
        />
        <DangerButton
          label="U3-5 片付け（v2 と読めなかった印を取り除く）"
          variant="danger"
          onPress={run('片付け', async () => {
            await AsyncStorage.removeItem(SETTINGS_KEY_V2);
            await AsyncStorage.removeItem(READFAIL_MARK_KEY);
            return `ok 保存の文字=${await storedLength()}`;
          })}
        />
      </View>

      <View testID="tc-danger/d0-keys">
        <SubHeading>U6 D0 本物の AsyncStorage（部品に直接）</SubHeading>
        <DangerButton label={`D0-a ${D0_LONG} に 3,000 文字を書く`} variant="secondary" onPress={run('k1 を書く', async () => { await AsyncStorage.setItem(D0_LONG, LONG_TEXT); return 'ok'; })} />
        <DangerButton label={`D0-b ${D0_LONG} を読む`} variant="secondary" onPress={run('k1 を読む', readDirect(D0_LONG))} />
        <DangerButton label={`D0-c ${D0_SHORT} に短い値を書く`} variant="secondary" onPress={run('s を書く', async () => { await AsyncStorage.setItem(D0_SHORT, 'short'); return 'ok'; })} />
        <DangerButton label={`D0-d ${D0_SHORT} を読む`} variant="secondary" onPress={run('s を読む', readDirect(D0_SHORT))} />
        <DangerButton
          label="D0-e u6check のキーを片付ける"
          variant="danger"
          onPress={run('u6check を片付ける', async () => {
            await AsyncStorage.multiRemove([D0_LONG, D0_SHORT, D0_PADDED_SHORT]);
            return 'ok';
          })}
        />
      </View>

      <View testID="tc-danger/d09-marks">
        <SubHeading>U6 D0 印を先に作る形（GR13-d）。シミュレーターだけで行う</SubHeading>
        <Text style={styles.note}>記録のキー（nekoui.pending.v2）に書きます。シミュレーターだけで行い、実機では押さないでください。</Text>
        <DangerButton label="D0-9a 印のキーを先に作る（ensureMarkKey）" variant="secondary" onPress={run('ensureMarkKey', async () => JSON.stringify(await padded.ensureMarkKey()))} />
        <DangerButton label="D0-9b 記録のキーに長い値を書く（包みを通す）" variant="secondary" onPress={run('記録のキーを書く', async () => JSON.stringify(await padded.write(RECORD_KEY, JSON.stringify({ t: LONG_TEXT }))))} />
        <DangerButton label="D0-9c 記録のキーを読む（包みを通す）" variant="secondary" onPress={run('記録のキーを読む', async () => { const r = await padded.read(RECORD_KEY); return r.status === 'ok' ? (r.value === null ? 'ok null' : `ok ${r.value.length} 文字`) : `failed ${r.reason}`; })} />
        <DangerButton label="D0-9d 短いキーを包みで書く" variant="secondary" onPress={run('短いキーを書く', async () => JSON.stringify(await padded.write(D0_PADDED_SHORT, 'p')))} />
        <DangerButton label="D0-9e 印の様子（health）" variant="secondary" onPress={run('health', async () => JSON.stringify(padded.health()))} />
      </View>

      <View testID="tc-danger/key-delete">
        <SubHeading>U6 D1 鍵置き場（SecureStore）の鍵を消す</SubHeading>
        <DangerButton label="D1-b 鍵だけを消す（暗号の値は残す）" variant="danger" onPress={run('鍵だけを消す', async () => { await keyStore.delete(SESSION_CIPHER_KEY); return 'ok。アプリを閉じて開き直すと、ログインの復元が discarded になるはず'; })} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  note: { fontSize: fontSize.caption, color: colors.textMuted },
});
