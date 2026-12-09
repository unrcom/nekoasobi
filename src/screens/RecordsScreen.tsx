/**
 * S6 記録（RecordsScreen。WF5・Step 21）。route が home のときの、S2 から開く画面（`app/records.tsx` が返す）。
 * 並び（フォーカスの順。interaction-spec §5）：「< ホーム」（初めのフォーカス）→ 見出し「記録」→ M43 → 一覧
 * （空のときは、まだ記録がありません → ネコを遊ばせる → M13）。
 * 一覧は、U6 の `listRecords()` が返した並びのまま出す（並べ直さない・数を切らない。SD7）。端末に置いている記録は、内わけを出さず、
 * メモの編集はしない（サーバーの番号がないため。WF5 の 4）。
 * 0.3.1：「まだ送っていません」（M14。行の右・読み上げ）と、直近 3 回の平均（「3回遊ぶと平均が表示されます」を含む）は、出さない・計算しない（B-05・B-08）。
 * 一覧の上（M43）は 1 つの要素にして、`ListHeaderComponent` に渡す。行は初めに 10 行まで作る（PT-16）。
 * M43（上限のお知らせ）は、`RETENTION_NOTICE_ON` が真で、記録が 1 件以上あるときだけ（読み込み中・読めないとき・空では出さない）。数は書かない。
 * U6 を直接呼ばない：`PortsContext` の `records`（`listRecords`・`updateMemo`）だけを通す。
 */
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import type { ListedRecord } from '../account/recordSyncTypes';
import { displayDurationMs, formatDuration, formatPlayedAt, normalizeMemo } from '../domain/records';
import { canStartPlay } from '../settings';
import { HOME_TEXT } from '../shell/homeTexts';
import { cappedText, recordRowLabel, RECORDS_TEXT, splitText } from '../shell/recordsTexts';
import { usePlay, usePorts } from '../state/AppStateProvider';
import { BackHeader, Button, ErrorMessage, Heading, NoticeBanner, Screen, StatusText } from '../ui/controls';
import { useFocusOn, usePressOnce } from '../ui/hooks';
import { MemoEditor } from '../ui/MemoEditor';
import { RETENTION_NOTICE_ON, RETENTION_NOTICE_TEXT } from '../ui/retentionNotice';
import { colors, fontSize, MIN_TOUCH, spacing } from '../ui/theme';

/** 初めに作る行の数（PT-16。350 件を返す偽物でも、初めに作られる行は 10 行以下） */
const INITIAL_ROWS = 10;

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'loaded'; records: ListedRecord[] };

export type RecordsScreenProps = {
  /** 「< ホーム」へフォーカスを移すとき、端末の取っ手を取る関数（初めは `findNodeHandle`。端末の部品のないテストが差しかえる） */
  focusHandleOf?: (node: unknown) => number | null | undefined;
};

export function RecordsScreen({ focusHandleOf }: RecordsScreenProps) {
  const router = useRouter();
  const { records: sync } = usePorts();
  // v0.4.0（U3）：記録が 0 件のときの「遊ぶ」も、順番が空なら押せない（ホームと同じ答え。U1 の `canStartPlay`。BR3.1）
  const { settings } = usePlay();
  const playBlocked = !canStartPlay(settings).canStart;
  const backRef = useRef<unknown>(null);
  useFocusOn(backRef, true, focusHandleOf);

  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [editing, setEditing] = useState<ListedRecord | null>(null);
  const alive = useRef(true);
  const latest = useRef(0);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    const mine = (latest.current += 1);
    setState({ kind: 'loading' });
    let next: LoadState = { kind: 'error' };
    try {
      const result = await sync.listRecords();
      // サーバーを読めず、端末の記録だけが返ったときも、読めないときと同じ出し方にする（mockups の S6）
      if (result.ok) {
        next = { kind: 'loaded', records: result.records };
      }
    } catch {
      next = { kind: 'error' };
    }
    if (alive.current && mine === latest.current) setState(next);
  }, [sync]);

  useEffect(() => {
    void load();
  }, [load]);

  const { press: retry, pressing: retrying } = usePressOnce(load);

  const saveMemo = useCallback(
    async (target: ListedRecord, memo: string): Promise<boolean> => {
      const normalized = normalizeMemo(memo);
      const result = await sync.updateMemo(target.record.clientId, normalized);
      if (!result.ok) return false;
      if (alive.current) {
        setState((s) =>
          s.kind === 'loaded'
            ? {
                ...s,
                records: s.records.map((r) => (r.record.clientId === target.record.clientId ? { ...r, record: { ...r.record, memo: normalized } } : r)),
              }
            : s,
        );
        setEditing(null);
      }
      return true;
    },
    [sync],
  );

  const showNotice = state.kind === 'loaded' && state.records.length >= 1 && RETENTION_NOTICE_ON;

  // 一覧の上の部分（M43。出すときだけ）：作り直さない 1 つの要素
  const header = useMemo(
    () => (
      <View testID="records-header">
        {showNotice ? <NoticeBanner muted text={RETENTION_NOTICE_TEXT} testID="records-M43" /> : null}
      </View>
    ),
    [showNotice],
  );

  const renderItem = useCallback(
    ({ item }: { item: ListedRecord }) => <RecordRow item={item} onEdit={() => setEditing(item)} />,
    [],
  );

  function body() {
    if (state.kind === 'loading') {
      return (
        <View testID="records-loading" accessible accessibilityLabel={RECORDS_TEXT.loading}>
          {[0, 1, 2].map((k) => (
            <View key={k} style={styles.skeletonRow}>
              <View style={[styles.skeletonBlock, { width: '45%' }]} />
              <View style={[styles.skeletonBlock, { width: '25%' }]} />
            </View>
          ))}
        </View>
      );
    }
    if (state.kind === 'error') {
      return (
        <View style={styles.center} testID="records-error">
          <ErrorMessage message={RECORDS_TEXT.loadError} />
          <Button label={RECORDS_TEXT.retry} onPress={() => retry()} variant="secondary" disabled={retrying} testID="records-retry-button" />
        </View>
      );
    }
    if (state.records.length === 0) {
      return (
        <View style={styles.center} testID="records-empty">
          <Text style={styles.body}>{RECORDS_TEXT.empty}</Text>
          <Button label={RECORDS_TEXT.play} onPress={() => router.push('/guide')} disabled={playBlocked} testID="records-play-button" />
          {playBlocked ? <StatusText text={HOME_TEXT.playBlocked} testID="records-play-blocked" /> : null}
          <NoticeBanner muted text={RECORDS_TEXT.M13} testID="records-M13" />
        </View>
      );
    }
    return (
      <FlatList
        data={state.records}
        keyExtractor={(r) => r.record.clientId}
        renderItem={renderItem}
        ListHeaderComponent={header}
        showsVerticalScrollIndicator={false}
        accessibilityRole="list"
        testID="records-list"
        initialNumToRender={INITIAL_ROWS}
        maxToRenderPerBatch={INITIAL_ROWS}
        windowSize={5}
      />
    );
  }

  return (
    <Screen testID="records">
      <BackHeader label={RECORDS_TEXT.back} onPress={() => router.back()} testID="records-back" buttonRef={backRef} />
      <Heading testID="records-heading">{RECORDS_TEXT.heading}</Heading>
      <View style={styles.content}>{body()}</View>
      {editing ? (
        <MemoEditor initial={editing.record.memo ?? ''} onCancel={() => setEditing(null)} onSave={(memo) => saveMemo(editing, memo)} />
      ) : null}
    </Screen>
  );
}

/** 1 行。端末に置いている記録は、内わけも右の文も出さず、編集もない（0.3.1 から、右の「まだ送っていません」はない） */
const RecordRow = React.memo(function RecordRow({ item, onEdit }: { item: ListedRecord; onEdit: () => void }) {
  const { record, pendingOnDevice } = item;
  const capped = cappedText(record);
  return (
    <View style={styles.row} testID={`records-item-${record.id}`}>
      <View style={styles.rowText} accessible accessibilityLabel={recordRowLabel(record, pendingOnDevice)}>
        <View style={styles.rowTop}>
          <Text style={styles.body}>{formatPlayedAt(record.playedAt)}</Text>
          <Text style={[styles.body, styles.strong]}>{formatDuration(displayDurationMs(record))}</Text>
        </View>
        {pendingOnDevice ? null : record.isLegacyRecord ? (
          <Text style={styles.sub} testID={`records-legacy-${record.id}`}>
            {splitText(record)}
          </Text>
        ) : record.cameraUsed === true ? (
          <Text style={styles.sub} testID={`records-split-${record.id}`}>
            {splitText(record)}
          </Text>
        ) : (
          <Text style={styles.sub} testID={`records-no-split-${record.id}`}>
            {splitText(record)}
          </Text>
        )}
        {capped ? (
          <Text style={styles.sub} testID={`records-capped-${record.id}`}>
            {capped}
          </Text>
        ) : null}
        {record.memo ? <Text style={styles.memo}>{`メモ：${record.memo}`}</Text> : pendingOnDevice ? null : <Text style={styles.memo}>{RECORDS_TEXT.memoAdd}</Text>}
      </View>
      {pendingOnDevice ? null : (
        <Button label={RECORDS_TEXT.edit} onPress={onEdit} variant="link" testID={`records-edit-${record.id}`} accessibilityHint={RECORDS_TEXT.editHint} />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  content: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: spacing.md },
  body: { fontSize: fontSize.body, color: colors.text },
  strong: { fontWeight: '700' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderColor: colors.surfaceAlt,
    minHeight: MIN_TOUCH + spacing.md,
  },
  rowText: { flex: 1 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', paddingRight: spacing.md },
  sub: { fontSize: fontSize.caption, color: colors.textMuted, marginTop: spacing.xs },
  memo: { fontSize: fontSize.caption + 1, color: colors.textMuted, marginTop: spacing.xs },
  skeletonRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: spacing.md },
  skeletonBlock: { height: 18, borderRadius: 4, backgroundColor: colors.surfaceAlt },
});
