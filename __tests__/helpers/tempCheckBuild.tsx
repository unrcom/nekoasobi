/**
 * 確かめ画面（`app/temp-check.tsx`）の、3 つのビルドの組の試験の本体（`__tests__/screens/tempCheck*.test.tsx` が使う）。
 * 条件（`__DEV__` と `EXPO_PUBLIC_ORIENTATION_PROBE`）は、画面のファイルが、読み込みのときに 1 回だけ見る。そのため、組ごとに、試験のファイルを分け、
 * 各ファイルの先頭（画面を読み込む前）で、`__DEV__` と環境変数を決める（`setBuild`）。同じファイルの中で組を切り替えない（React を 2 つ作らないため）。
 * これは、条件が正しく働くことの確かめ。成果物（Metro・Hermes の出力）の確かめではない。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

export type BuildName = '開発用' | '診断あり' | '配る物';

const PROBE = 'EXPO_PUBLIC_ORIENTATION_PROBE';

/** 危ない側の `testID`（`src/dev/TempCheckDanger.tsx` の中のボタン） */
export const DANGEROUS_BUTTONS = [
  'temp-U3-1', 'temp-U3-2', 'temp-U3-4', 'temp-U3-5',
  'temp-D0-a', 'temp-D0-b', 'temp-D0-c', 'temp-D0-d', 'temp-D0-e',
  'temp-D0-9a', 'temp-D0-9b', 'temp-D0-9c', 'temp-D0-9d', 'temp-D0-9e',
  'temp-D1-b',
];
/** 成果物の検査（②）が探す目印（`scripts/check-no-temp-danger.mjs` の `MARKERS` と同じ） */
export const MARKER_IDS = ['tc-danger/settings-write', 'tc-danger/d0-keys', 'tc-danger/d09-marks', 'tc-danger/key-delete', 'tc-danger/project-ref'];
/** 配るビルドにも残る、読み取りだけのボタン */
export const READ_ONLY_BUTTONS = ['temp-U3-3', 'temp-D1-a'];

/** ビルドの組を決める。画面を読み込む前に呼ぶ */
export function setBuild(name: BuildName): void {
  (globalThis as { __DEV__?: boolean }).__DEV__ = name === '開発用';
  if (name === '診断あり') process.env[PROBE] = '1';
  else delete process.env[PROBE];
}

/** そのビルドの組の試験を登録する（`setBuild` のあと、画面を読み込むのは、ここ） */
export function defineTempCheckBuildTests(name: BuildName): void {
  const TempCheck = require('../../app/temp-check').default as React.ComponentType;
  const storageModule = require('@react-native-async-storage/async-storage');
  const storage = (storageModule.default ?? storageModule) as {
    setItem: jest.Mock;
    removeItem: jest.Mock;
    multiRemove: jest.Mock;
    getItem: jest.Mock;
  };
  const secure = require('expo-secure-store') as { deleteItemAsync: jest.Mock; setItemAsync: jest.Mock; getItemAsync: jest.Mock };
  const dangerShown = name !== '配る物';

  async function mount() {
    await render(<TempCheck />);
    await act(async () => undefined);
  }
  const has = (id: string) => screen.queryByTestId(id) !== null;

  describe(`1.0.0 U1 確かめ画面：${name}のビルド（BR3.1〜BR3.3・NFR4.4）`, () => {
    beforeEach(() => {
      storage.setItem.mockClear();
      storage.removeItem.mockClear();
      storage.multiRemove.mockClear();
      secure.deleteItemAsync.mockClear();
      secure.setItemAsync.mockClear();
    });

    it(dangerShown ? '危ない操作の全部（書き込み・削除・D0 の実験・鍵を消す）と、プロジェクト名の表示が、今までどおり出る。読み取りだけの 2 つも出る' : '危ない操作の全部と、目印の入れ物と、プロジェクト名の表示が、1 つも出ない。読み取りだけの 2 つ（U3-3・D1-a）と入口は出る', async () => {
      await mount();
      for (const id of [...DANGEROUS_BUTTONS, ...MARKER_IDS, 'temp-danger-root']) {
        expect({ build: name, id, found: has(id) }).toEqual({ build: name, id, found: dangerShown });
      }
      for (const id of [...READ_ONLY_BUTTONS, 'temp-check-heading', 'temp-check-log', 'temp-check-back']) {
        expect({ build: name, id, found: has(id) }).toEqual({ build: name, id, found: true });
      }
      expect(screen.queryByText(/つないでいる試し/) !== null).toBe(dangerShown);
    });

    it(dangerShown ? '「temp-U」「temp-D」で始まるボタンは、危ない 15 個と読み取りだけの 2 つ（合わせて 17 個）' : '「temp-U」「temp-D」で始まるボタンは、読み取りだけの 2 つ（U3-3・D1-a）だけ', async () => {
      await mount();
      const ids = screen.queryAllByTestId(/^temp-[UD]/).map((node) => node.props.testID as string);
      const expected = dangerShown ? [...DANGEROUS_BUTTONS, ...READ_ONLY_BUTTONS] : READ_ONLY_BUTTONS;
      expect([...new Set(ids)].sort()).toEqual([...expected].sort());
    });

    it('読み取りだけの 2 つ（U3-3・D1-a）を押しても、書き込み・削除の呼び出しが 0 回。読む呼び出しは起きる（先に「動いている」を見る）', async () => {
      await mount();
      await fireEvent.press(screen.getByTestId('temp-U3-3'));
      await act(async () => undefined);
      await fireEvent.press(screen.getByTestId('temp-D1-a'));
      await act(async () => undefined);
      expect(storage.getItem).toHaveBeenCalled();
      expect(secure.getItemAsync).toHaveBeenCalled();
      expect(screen.getByTestId('temp-check-log')).toHaveTextContent(/読む →/);
      expect(screen.getByTestId('temp-check-log')).toHaveTextContent(/鍵 →/);
      expect(storage.setItem).not.toHaveBeenCalled();
      expect(storage.removeItem).not.toHaveBeenCalled();
      expect(storage.multiRemove).not.toHaveBeenCalled();
      expect(secure.deleteItemAsync).not.toHaveBeenCalled();
      expect(secure.setItemAsync).not.toHaveBeenCalled();
    });

    if (dangerShown) {
      it('危ない側の「鍵だけを消す」を押すと、鍵を消す呼び出しが 1 回。「片付け」を押すと、設定のキーを消す呼び出しがある（分けても、動きは変わらない）', async () => {
        await mount();
        await fireEvent.press(screen.getByTestId('temp-D1-b'));
        await act(async () => undefined);
        expect(secure.deleteItemAsync).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId('temp-check-log')).toHaveTextContent(/鍵だけを消す → ok/);
        await fireEvent.press(screen.getByTestId('temp-U3-5'));
        await act(async () => undefined);
        expect(storage.removeItem).toHaveBeenCalledTimes(2);
        expect(screen.getByTestId('temp-check-log')).toHaveTextContent(/片付け → ok/);
      });
    }
  });
}
