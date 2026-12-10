/**
 * S6 記録（`src/screens/RecordsScreen.tsx`。Step 21）：UT-13（M43・一覧をそのまま出す・平均・文）・UT-14 の S6 の側（`RETENTION_NOTICE_ON` が偽のとき M43 を出さない）・
 * UT-15 の S6 の側（確かめられないメモの記録は、一覧に出ない）・UT-29（メモの入力）・PT-16（350 件でも初めに作る行は 10 行以下）。
 * 偽物の U6・U3・通信だけで、本物の provider・controller を動かす。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo } from 'react-native';

import type { ListedRecord, ListRecordsResult } from '../../src/account/recordSyncTypes';
import { MEMO_MAX_LENGTH, type PlayRecord } from '../../src/domain/records';
import { defaults } from '../../src/settings';
import { HOME_TEXT } from '../../src/shell/homeTexts';
import { RECORDS_TEXT, recordRowLabel } from '../../src/shell/recordsTexts';
import { RecordsScreen } from '../../src/screens/RecordsScreen';
import { AppStateProvider } from '../../src/state/AppStateProvider';
import * as notice from '../../src/ui/retentionNotice';
import { RETENTION_NOTICE_TEXT } from '../../src/ui/retentionNotice';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { createRig, flush, type TestRig } from '../helpers/u7/services';

jest.mock('expo-router', () => require('../helpers/routerMock'));

// `RETENTION_NOTICE_ON` を、テストの中で入れかえる（UT-14 の S6 の側）。入れかえられる、ふつうの値の入れ物にしておく
jest.mock('../../src/ui/retentionNotice', () => ({
  __esModule: true,
  ...jest.requireActual('../../src/ui/retentionNotice'),
  RETENTION_NOTICE_ON: true,
}));
const setNoticeOn = (on: boolean) => {
  (notice as { RETENTION_NOTICE_ON: boolean }).RETENTION_NOTICE_ON = on;
};

beforeEach(() => {
  resetRouter();
  setNoticeOn(true);
});

function rec(id: string, day: number, durationMs: number, memo: string | null = null): PlayRecord {
  return {
    id,
    playedAt: new Date(2026, 10, day, 20, 15).toISOString(),
    durationMs,
    elapsedMs: durationMs,
    cameraUsed: true,
    catDurationMs: durationMs,
    humanDurationMs: 0,
    isLegacyRecord: false,
    tapCount: 0,
    hitCounts: {},
    cappedAtMinutes: null,
    memo,
    clientId: `c-${id}`,
  };
}
const sent = (record: PlayRecord): ListedRecord => ({ record, pendingOnDevice: false });
const onDevice = (record: PlayRecord): ListedRecord => ({ record, pendingOnDevice: true });

/** 日にちを変えて n 件（新しい順に並べて返す）。day は 1〜28 をくり返す */
function many(n: number, prefix: string, pending: boolean): ListedRecord[] {
  return Array.from({ length: n }, (_, i) => {
    const r = rec(`${prefix}${i}`, 1 + (i % 28), 60_000 + i);
    return pending ? onDevice(r) : sent(r);
  });
}

const ok = (records: ListedRecord[]): ListRecordsResult => ({ ok: true, records });

const three = [rec('r3', 3, 750_000, 'ミケとトラ'), rec('r2', 2, 365_000), rec('r1', 1, 445_000)];

async function mount(rig: TestRig, list: ListRecordsResult | (() => Promise<ListRecordsResult>) = ok([])) {
  rig.records.setList(list);
  const rendered = await render(
    <AppStateProvider
      services={rig.services}
      speak={(t) => void rig.spoken.push(t)}
      appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
    >
      <RecordsScreen focusHandleOf={() => 3} />
    </AppStateProvider>,
  );
  await act(async () => undefined);
  await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
  await flush();
  return rendered;
}

const rows = () => screen.queryAllByTestId(/^records-item-/);
const rowData = () => screen.getByTestId('records-list').props.data as ListedRecord[];

describe('UT-13: S6 の表示（FR6.1〜FR6.3・FR8.8）', () => {
  it('見出し「記録」・「< ホーム」。「< ホーム」に初めのフォーカス。押すと戻る', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => undefined);
    await mount(createRig(), ok(three.map(sent)));
    expect(screen.getByRole('header', { name: '記録' })).toBeTruthy();
    expect(focus).toHaveBeenCalledWith(3);
    await fireEvent.press(screen.getByRole('button', { name: 'ホーム' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    focus.mockRestore();
  });

  it('(d) 一覧は、U6 の返した並びのまま。メモと内わけが出る（0.3.1 から、直近 3 回の平均は出さない）', async () => {
    const rig = createRig();
    // 並びをわざと崩して返す：画面は並べ直さない（SD7）
    await mount(rig, ok([sent(three[1]), sent(three[0]), sent(three[2])]));
    expect(rows().map((r) => r.props.testID)).toEqual(['records-item-r2', 'records-item-r3', 'records-item-r1']);
    expect(screen.queryByTestId('records-average')).toBeNull();
    expect(screen.getByText('メモ：ミケとトラ')).toBeTruthy();
    expect(screen.getByTestId('records-split-r3')).toHaveTextContent(/ネコ.*12分.*人間/);
    expect(rig.records.reads.listRecords).toBe(1);
  });

  it('3 回に満たないときも、「3回遊ぶと平均が表示されます」は出ない（0.3.1。B-08）', async () => {
    await mount(createRig(), ok([sent(three[0])]));
    expect(screen.queryByText(/3回遊ぶと|平均/)).toBeNull();
    expect(screen.getByTestId('records-item-r3')).toBeTruthy();
  });

  it('前の版の記録は「前の版（触った時間）」。カメラなしは「分けていません」。上限で終わった記録は「上限（○分）まで遊んだ」', async () => {
    const legacy: PlayRecord = { ...rec('legacy', 1, 300_000), isLegacyRecord: true, elapsedMs: null, cameraUsed: null, catDurationMs: 0, humanDurationMs: 0 };
    const off: PlayRecord = { ...rec('off', 3, 131_000), elapsedMs: 180_000, cameraUsed: false, catDurationMs: 0, humanDurationMs: 0 };
    const capped: PlayRecord = { ...rec('capped', 4, 300_000), cappedAtMinutes: 5, catDurationMs: 200_000, humanDurationMs: 100_000 };
    await mount(createRig(), ok([sent(capped), sent(off), sent(legacy)]));
    expect(screen.getByTestId('records-legacy-legacy')).toHaveTextContent('前の版（触った時間）');
    expect(screen.queryByTestId('records-split-legacy')).toBeNull();
    expect(screen.getByTestId('records-no-split-off')).toHaveTextContent('カメラを使わなかったので、ネコと人間は分けていません');
    expect(screen.getByText('3分00秒')).toBeTruthy();
    expect(screen.getByTestId('records-capped-capped')).toHaveTextContent('上限（5分）まで遊んだ');
    expect(screen.getByTestId('records-split-capped')).toHaveTextContent(/ネコ.*3分20秒.*人間.*1分40秒/);
  });

  it('端末に置いている記録は、内わけを出さず、編集の頼みもない。0.3.1 から、行の右の「まだ送っていません」も、読み上げの M14 も出ない', async () => {
    const waiting = rec('w1', 5, 600_000);
    await mount(createRig(), ok([onDevice(waiting), ...three.map(sent)]));
    expect(screen.queryByTestId('records-pending-w1')).toBeNull();
    expect(screen.queryByText(/まだ送っていません/)).toBeNull();
    expect(screen.queryByLabelText(/まだ送っていません/)).toBeNull();
    expect(screen.queryByTestId('records-split-w1')).toBeNull();
    expect(screen.queryByTestId('records-no-split-w1')).toBeNull();
    expect(screen.queryByTestId('records-edit-w1')).toBeNull();
    expect(screen.getAllByText(RECORDS_TEXT.memoAdd)).toHaveLength(2); // メモのない送れた行（r2・r1）にだけ「メモを追加」。端末の行には出ない
    expect(screen.queryByTestId('records-average')).toBeNull();
    // 送れた行には編集がある
    expect(screen.getByTestId('records-edit-r2')).toBeTruthy();
  });

  // 0.4.0（B-75）：触らなかった遊びも記録になる。触った回数 0・当たった数が空の記録は、触った遊びの行と同じ形で並ぶ（区別しない。BR3.1）
  const noCamera = (id: string, day: number, over: Partial<PlayRecord>): PlayRecord => ({
    ...rec(id, day, 95_000),
    cameraUsed: false,
    catDurationMs: 0,
    humanDurationMs: 0,
    ...over,
  });

  it('B-75: 触った回数 0・当たった数が空の記録は、一覧に 1 行出る。触った遊び（カメラなし）の行と、同じ形（同じ要素・同じ文・読み上げ）で、「触らなかった」の文はない', async () => {
    const touched = noCamera('t1', 2, { tapCount: 12, hitCounts: { mouse: 3 } });
    const untouched = noCamera('u1', 2, { tapCount: 0, hitCounts: {} });
    await mount(createRig(), ok([sent(untouched), sent(touched)]));
    expect(rows().map((r) => r.props.testID)).toEqual(['records-item-u1', 'records-item-t1']);

    const shape = (id: string, record: PlayRecord) => {
      const label = recordRowLabel(record, false);
      return {
        label,
        ids: [`records-no-split-${id}`, `records-split-${id}`, `records-legacy-${id}`, `records-capped-${id}`, `records-edit-${id}`].map((t) => screen.queryByTestId(t) !== null),
        noSplit: screen.getByTestId(`records-no-split-${id}`).props.children,
      };
    };
    const shapeU = shape('u1', untouched);
    expect(shapeU).toEqual(shape('t1', touched));
    expect(screen.getAllByLabelText(shapeU.label)).toHaveLength(2); // 画面に出ている読み上げは、2 行とも同じ文
    expect(shapeU.ids).toEqual([true, false, false, false, true]);
    expect(shapeU.noSplit).toBe('カメラを使わなかったので、ネコと人間は分けていません');
    expect(screen.getByTestId('records-no-split-u1')).toHaveTextContent('カメラを使わなかったので、ネコと人間は分けていません');
    expect(screen.queryByText(/触らなかった|触っていない|触らず/)).toBeNull();
    expect(screen.queryByLabelText(/触らなかった|触っていない|触らず/)).toBeNull();
  });

  it('B-75: 触った回数の項目がない記録（tapCount・hitCounts が欠けた値）でも、画面は落ちず、普通の行になる', async () => {
    const broken = { ...noCamera('b1', 3, {}), tapCount: undefined, hitCounts: undefined } as unknown as PlayRecord;
    await mount(createRig(), ok([sent(broken)]));
    expect(screen.getByTestId('records-item-b1')).toBeTruthy();
    expect(screen.getByTestId('records-no-split-b1')).toBeTruthy();
    expect(screen.getByText('1分35秒')).toBeTruthy();
  });

  it('(f) 空：まだ記録がありません → ネコを遊ばせる → M13。M43 は出ない', async () => {
    await mount(createRig(), ok([]));
    expect(screen.getByText(RECORDS_TEXT.empty)).toBeTruthy();
    expect(screen.getByTestId('records-M13')).toHaveTextContent(RECORDS_TEXT.M13);
    expect(screen.queryByText(RETENTION_NOTICE_TEXT)).toBeNull();
    await fireEvent.press(screen.getByTestId('records-play-button'));
    expect(mockRouter.push).toHaveBeenCalledWith('/guide');
  });

  describe('V4U3-BR3.1: 記録が 0 件のときの「遊ぶ」は、順番が空なら押せない（ホームと同じ答え・同じ理由の行）', () => {
    const withOrder = (kinds: string[]) => ({
      ...defaults(TEST_CATALOG),
      preyOrder: kinds.map((kindId) => ({ kindId, count: 1, displaySeconds: 30 })),
    });
    const rigWith = (kinds: string[]) => {
      const rig = createRig();
      rig.settings.setRead({ status: 'ok', notice: false, settings: withOrder(kinds) });
      return rig;
    };

    it('V4U3-BR3.1: 順番が空のとき、「遊ぶ」は押せない見た目で、押しても /guide へ進まない。理由の行が出る', async () => {
      await mount(rigWith([]), ok([]));
      const play = screen.getByTestId('records-play-button');
      expect(play.props.accessibilityState.disabled).toBe(true);
      expect(screen.getByTestId('records-play-blocked')).toHaveTextContent(HOME_TEXT.playBlocked);
      await fireEvent.press(play);
      expect(mockRouter.push).not.toHaveBeenCalled();
      expect(screen.getByText(RECORDS_TEXT.empty)).toBeTruthy(); // ほかの出し方は変えない
      expect(screen.getByTestId('records-M13')).toBeTruthy();
    });

    it('V4U3-BR3.1: 段が 1 つでもあれば、押せる（理由の行は出ない）。押すと /guide へ', async () => {
      await mount(rigWith(['mouse']), ok([]));
      expect(screen.getByTestId('records-play-button').props.accessibilityState.disabled).toBe(false);
      expect(screen.queryByTestId('records-play-blocked')).toBeNull();
      await fireEvent.press(screen.getByTestId('records-play-button'));
      expect(mockRouter.push).toHaveBeenCalledWith('/guide');
    });

    it('V4U3-BR3.1: 記録があるときは、順番が空でも、「遊ぶ」も理由の行も出ない（一覧の出し方は変えない）', async () => {
      await mount(rigWith([]), ok(three.map(sent)));
      expect(screen.queryByTestId('records-play-button')).toBeNull();
      expect(screen.queryByTestId('records-play-blocked')).toBeNull();
      expect(rows()).toHaveLength(3);
    });
  });

  it('(f) 読み込み中は M43 も文も出ない（止めておく）。読めない（ok が偽）ときは、サーバーを読めず端末の記録だけでも、読めないときと同じ出し方で M43 も出ない', async () => {
    let finish: (r: ListRecordsResult) => void = () => undefined;
    const rig = createRig();
    await mount(rig, () => new Promise<ListRecordsResult>((resolve) => (finish = resolve)));
    expect(screen.getByTestId('records-loading')).toBeTruthy();
    expect(screen.queryByText(RETENTION_NOTICE_TEXT)).toBeNull();
    await act(async () => finish({ ok: false, reason: 'network', pendingOnly: [onDevice(rec('w', 1, 1000))] }));
    expect(screen.getByText(RECORDS_TEXT.loadError)).toBeTruthy();
    expect(screen.queryByTestId('records-list')).toBeNull();
    expect(screen.queryByText(RETENTION_NOTICE_TEXT)).toBeNull();
  });

  it('読めなかったあとの「再試行」：続けて押しても読み直しは 1 回。読めたら一覧になる', async () => {
    const rig = createRig();
    await mount(rig, { ok: false, reason: 'server_error', pendingOnly: [] });
    expect(screen.getByText(RECORDS_TEXT.loadError)).toBeTruthy();
    let finish: (r: ListRecordsResult) => void = () => undefined;
    rig.records.setList(() => new Promise<ListRecordsResult>((resolve) => (finish = resolve)));
    const before = rig.records.reads.listRecords;
    await fireEvent.press(screen.getByTestId('records-retry-button'));
    await flush();
    expect(rig.records.reads.listRecords - before).toBe(1);
    await act(async () => finish(ok(three.map(sent))));
    expect(screen.getByTestId('records-list')).toBeTruthy();
  });
});

describe('UT-13: S6 の M43（NFR4.4・NFR6.15）', () => {
  it('(a) 記録 300 件：行は 300 件で、M43 が 1 つ（平均の下）。数字も上限の言い方もない', async () => {
    await mount(createRig(), ok(many(300, 's', false)));
    expect(rowData()).toHaveLength(300);
    expect(screen.getAllByText(RETENTION_NOTICE_TEXT)).toHaveLength(1);
  });

  it('(b) 記録 300 件と、まだ送っていない 2 件：行は 302 件（切らない）で、M14 の行が 2 件', async () => {
    const list = [...many(2, 'p', true), ...many(300, 's', false)];
    await mount(createRig(), ok(list));
    expect(rowData()).toHaveLength(302);
    expect(rowData().filter((r) => r.pendingOnDevice)).toHaveLength(2);
    expect(screen.getAllByText(RETENTION_NOTICE_TEXT)).toHaveLength(1);
  });

  it('(c) 開き直したら古い 1 件が消えていた：まちがいの文も「読み込めませんでした」も出ず、M43 のまま', async () => {
    const rig = createRig();
    const first = await mount(rig, ok(many(300, 's', false)));
    await first.unmount();
    await mount(rig, ok(many(299, 's', false)));
    expect(rowData()).toHaveLength(299);
    expect(screen.queryByText(RECORDS_TEXT.loadError)).toBeNull();
    expect(screen.getAllByText(RETENTION_NOTICE_TEXT)).toHaveLength(1);
  });

  it('(e) 文は「これまで」「全部で」「すべての記録」を含まない。M43 の文に数字がない', async () => {
    await mount(createRig(), ok(three.map(sent)));
    expect(RETENTION_NOTICE_TEXT).not.toMatch(/[0-9０-９]/);
    expect(screen.queryByText(/これまで|全部で|すべての記録/)).toBeNull();
  });

  it('M43 は、押せない文（ボタンでも帯でもない）で、一覧の上の 1 つのまとまりの中にある（0.3.1 から、平均は同じまとまりにない）', async () => {
    await mount(createRig(), ok(three.map(sent)));
    const notice = screen.getByTestId('records-M43');
    expect(screen.queryByRole('button', { name: RETENTION_NOTICE_TEXT })).toBeNull();
    expect(screen.getByTestId('records-header')).toContainElement(notice);
    expect(screen.queryByTestId('records-average')).toBeNull();
  });
});

describe('UT-14: S6 の側（RETENTION_NOTICE_ON が偽のとき）', () => {
  it('M43 を出さず、上限のことを書いた文もない', async () => {
    setNoticeOn(false);
    await mount(createRig(), ok(three.map(sent)));
    expect(screen.getByTestId('records-list')).toBeTruthy();
    expect(screen.queryByTestId('records-M43')).toBeNull();
    expect(screen.queryByText(/上限|古い記録から消え/)).toBeNull();
  });
});

describe('UT-15: （S6 の側）確かめられないメモの記録は、S6 に出ない', () => {
  it('件数（PendingStatus）には入るが、一覧（listRecords）に入らない記録は、行にも「まだ送っていません」にも出ない', async () => {
    const rig = createRig();
    rig.records.setStatus({ count: 3, hasFailed: false, blocked: false });
    await mount(rig, ok([]));
    expect(rows()).toHaveLength(0);
    expect(screen.queryByText(/まだ送っていません/)).toBeNull();
    expect(screen.getByText(RECORDS_TEXT.empty)).toBeTruthy();
  });
});

describe('UT-29: S6 のメモの入力（FR6.2）', () => {
  it('入力は上限（MEMO_MAX_LENGTH）で切れる設定。保存すると、サーバーの番号でなく clientId で頼み、一覧に出て、閉じる', async () => {
    const rig = createRig();
    await mount(rig, ok(three.map(sent)));
    await fireEvent.press(screen.getByTestId('records-edit-r2'));
    expect(screen.getByTestId('memo-input').props.maxLength).toBe(MEMO_MAX_LENGTH);
    await fireEvent.changeText(screen.getByTestId('memo-input'), '  シロ  ');
    await fireEvent.press(screen.getByTestId('memo-save-button'));
    await flush();
    expect(rig.records.reads.updateMemo).toEqual([{ id: 'c-r2', memo: 'シロ' }]);
    expect(screen.getByText('メモ：シロ')).toBeTruthy();
    expect(screen.queryByTestId('memo-input')).toBeNull();
  });

  it('空にして保存すると、メモが消える（null を頼む）', async () => {
    const rig = createRig();
    await mount(rig, ok(three.map(sent)));
    await fireEvent.press(screen.getByTestId('records-edit-r3'));
    await fireEvent.changeText(screen.getByTestId('memo-input'), '   ');
    await fireEvent.press(screen.getByTestId('memo-save-button'));
    await flush();
    expect(rig.records.reads.updateMemo).toEqual([{ id: 'c-r3', memo: null }]);
    expect(screen.queryByText('メモ：ミケとトラ')).toBeNull();
  });

  it('保存できなかった（ok が偽）ときは、文で知らせ、入力を開いたままにする。もう一度押せる', async () => {
    const rig = createRig();
    rig.records.setUpdateMemo({ ok: false });
    await mount(rig, ok(three.map(sent)));
    await fireEvent.press(screen.getByTestId('records-edit-r1'));
    await fireEvent.changeText(screen.getByTestId('memo-input'), 'クロ');
    await fireEvent.press(screen.getByTestId('memo-save-button'));
    await flush();
    expect(screen.getByTestId('memo-error')).toHaveTextContent(`!${RECORDS_TEXT.memoSaveFailed}`);
    expect(screen.getByTestId('memo-input')).toBeTruthy();
    expect(screen.queryByText('メモ：クロ')).toBeNull();
    rig.records.setUpdateMemo({ ok: true });
    await fireEvent.press(screen.getByTestId('memo-save-button'));
    await flush();
    expect(screen.getByText('メモ：クロ')).toBeTruthy();
  });

  it('頼みが投げても、画面は壊れず、同じ文を出す。保存の間の 2 度目の押しは、頼みにならない', async () => {
    const rig = createRig();
    await mount(rig, ok(three.map(sent)));
    let finish: (r: { ok: boolean }) => void = () => undefined;
    rig.records.setUpdateMemo(() => new Promise((resolve) => (finish = resolve)));
    await fireEvent.press(screen.getByTestId('records-edit-r2'));
    await fireEvent.changeText(screen.getByTestId('memo-input'), 'シロ');
    await fireEvent.press(screen.getByTestId('memo-save-button'));
    await fireEvent.press(screen.getByTestId('memo-save-button'));
    await flush();
    expect(rig.records.reads.updateMemo).toHaveLength(1);
    await act(async () => finish({ ok: false }));
    expect(screen.getByTestId('memo-error')).toBeTruthy();
    rig.records.setUpdateMemo(async () => {
      throw new Error('boom');
    });
    await fireEvent.press(screen.getByTestId('memo-save-button'));
    await flush();
    expect(screen.getByTestId('memo-error')).toHaveTextContent(`!${RECORDS_TEXT.memoSaveFailed}`);
  });

  it('「やめる」で閉じる。頼みは出さない', async () => {
    const rig = createRig();
    await mount(rig, ok(three.map(sent)));
    await fireEvent.press(screen.getByTestId('records-edit-r2'));
    await fireEvent.press(screen.getByTestId('memo-cancel-button'));
    expect(screen.queryByTestId('memo-input')).toBeNull();
    expect(rig.records.reads.updateMemo).toHaveLength(0);
  });
});

describe('PT-16: S6 の行の数（NFR6.13）', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('記録 300 件とまだ送っていない 50 件（350 件）で開く：初めに作る行は 10 行以下。時計を進めても 350 より少ない（0.3.1：平均を出す関数をなくしたので、その回数の確かめは外した）', async () => {
    const list = [...many(50, 'p', true), ...many(300, 's', false)];
    await mount(createRig(), ok(list));
    expect(rowData()).toHaveLength(350);
    expect(rows().length).toBeLessThanOrEqual(10);
    expect(rows().length).toBeGreaterThan(0);
    await act(async () => void jest.advanceTimersByTime(10_000));
    expect(rows().length).toBeLessThan(350);
  });
});
