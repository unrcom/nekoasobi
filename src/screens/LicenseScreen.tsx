/**
 * ライセンスの画面（LicenseScreen。1.0.0 の U1。FR3.1〜FR3.3・BR2.1〜BR2.4）。道 `/license`（`app/license.tsx` が返す）。route が home のとき、S9 の「このアプリについて」の「ライセンス」の行から開く。
 * 並び（フォーカスの順）：「< 設定」（初めのフォーカス。`LogoutConfirmScreen` ほかと同じく、開いたとき戻るの部品へ）→ 見出し「ライセンス」→ 自作の 1 行 →
 *   「ライブラリ」（見出し）→ npm の一覧 →「ネイティブの部品（iOS）」（見出し）→ ネイティブの一覧。
 * 一覧は、アプリの中に置いた物だけを読む（`src/data/licenses.npm.json`・`licenses.native.json`。`scripts/make-licenses.mjs` が作る）。外へ通信しない（NFR3.1）。
 * 一覧は長いので `FlatList`（見える分の行だけを描く）。同じ名前が両方の一覧にあっても、まとめない（TD-U1-5）。1 行は、名前 → 版 → ライセンス名の順で、1 つの読み上げのまとまり。
 * 長い名前・ライセンス名は折り返して読める（行数で切らない）。日本語の文は `src/shell/licenseTexts.ts`（ここには直に書かない）。
 * 状態を持たない（読むだけ）。操作は、戻る（`router.back()`）だけ。
 */
import { useRouter } from 'expo-router';
import React, { useCallback, useMemo, useRef } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import nativeFile from '../data/licenses.native.json';
import npmFile from '../data/licenses.npm.json';
import { LICENSE_TEXT, licenseDetailLine, licenseRowLabel } from '../shell/licenseTexts';
import { BackHeader, Heading, Screen, SubHeading } from '../ui/controls';
import { useFocusOn } from '../ui/hooks';
import { colors, fontSize, MIN_TOUCH, spacing } from '../ui/theme';

export type LicenseRowData = { name: string; version: string; license: string | null; list: 'npm' | 'native' };
export type LicenseFile = { list: string; source: string; sourceSha256: string; count: number; entries: readonly LicenseRowData[] };

/** 一覧の中の 1 つ：見出しか、1 行 */
export type LicenseItem = { kind: 'heading'; key: string; list: 'npm' | 'native'; title: string } | { kind: 'row'; key: string; row: LicenseRowData };

/** 見出し → 行（npm）→ 見出し → 行（ネイティブ）の順に並べる。行が 0 件の一覧は、見出しも出さない */
export function buildLicenseItems(npm: LicenseFile, native: LicenseFile): LicenseItem[] {
  const items: LicenseItem[] = [];
  const add = (file: LicenseFile, list: 'npm' | 'native', title: string) => {
    if (file.entries.length === 0) return;
    items.push({ kind: 'heading', key: `heading:${list}`, list, title });
    for (const row of file.entries) items.push({ kind: 'row', key: `${list}:${row.name}@${row.version}`, row });
  };
  add(npm, 'npm', LICENSE_TEXT.npmHeading);
  add(native, 'native', LICENSE_TEXT.nativeHeading);
  return items;
}

/** 初めに作る行の数（長い一覧でも、初めの描きを軽くする。NFR2） */
const INITIAL_ROWS = 20;

export type LicenseScreenProps = {
  /** 見出し・戻るへフォーカスを移すとき、端末の取っ手を取る関数（初めは `findNodeHandle`。端末の部品のないテストが差しかえる） */
  focusHandleOf?: (node: unknown) => number | null | undefined;
  /** テストが差しかえる一覧（初めは、アプリに置いた 2 つの一覧） */
  lists?: { npm: LicenseFile; native: LicenseFile };
};

export function LicenseScreen({ focusHandleOf, lists }: LicenseScreenProps) {
  const router = useRouter();
  const backRef = useRef<unknown>(null);
  useFocusOn(backRef, true, focusHandleOf);

  const npm = lists?.npm ?? (npmFile as unknown as LicenseFile);
  const native = lists?.native ?? (nativeFile as unknown as LicenseFile);
  const items = useMemo(() => buildLicenseItems(npm, native), [npm, native]);

  const renderItem = useCallback(({ item }: { item: LicenseItem }) => {
    if (item.kind === 'heading') return <SubHeading testID={`license-heading-${item.list}`}>{item.title}</SubHeading>;
    return <LicenseRow row={item.row} />;
  }, []);

  const header = (
    <View>
      <Heading testID="license-heading">{LICENSE_TEXT.heading}</Heading>
      <Text style={styles.own} testID="license-own-work">
        {LICENSE_TEXT.ownWork}
      </Text>
    </View>
  );

  return (
    <Screen testID="license">
      <BackHeader label={LICENSE_TEXT.back} onPress={() => router.back()} testID="license-back" buttonRef={backRef} />
      <View style={styles.content}>
        <FlatList
          data={items}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          ListHeaderComponent={header}
          showsVerticalScrollIndicator={false}
          accessibilityRole="list"
          testID="license-list"
          initialNumToRender={INITIAL_ROWS}
          maxToRenderPerBatch={INITIAL_ROWS}
          windowSize={7}
        />
      </View>
    </Screen>
  );
}

/** 1 行。名前（太字）・版・ライセンス名。1 つの読み上げのまとまり（名前 → 版 → ライセンス名の順）。長い文字は折り返す */
const LicenseRow = React.memo(function LicenseRow({ row }: { row: LicenseRowData }) {
  const detail = licenseDetailLine(row.version, row.license);
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={licenseRowLabel(row.name, row.version, row.license)}
      testID={`license-row-${row.list}-${row.name}-${row.version}`}
    >
      <Text style={styles.name}>{row.name}</Text>
      {detail !== '' ? <Text style={styles.detail}>{detail}</Text> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  content: { flex: 1 },
  own: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.md },
  row: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderColor: colors.surfaceAlt, minHeight: MIN_TOUCH },
  name: { fontSize: fontSize.body, fontWeight: '700', color: colors.text },
  detail: { fontSize: fontSize.caption, color: colors.textMuted, marginTop: spacing.xs },
});
