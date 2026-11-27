/**
 * `canTakeFrame`（カメラの側の worklet がコマを取るかを決める関数）が、UI スレッドで動く形になっていることの見張り
 * （U1 のビルド 13 の落ち：worklet の引数の初めの値が、閉じ込みの変数を読んでいた）。
 * Jest では worklet がふつうの関数として動き、これが見えない。そこで、アプリと同じ babel の設定で変換し、
 * UI スレッドへ渡る文字を読む。
 */
import { join } from 'path';

import { APP_DIR, closureNamesInParams, workletsOfFile } from '../helpers/workletSource';

const SESSION_FILE = join(APP_DIR, 'src/domain/lookSession.ts');

describe('canTakeFrame は worklet（BR3.1〜BR3.3）', () => {
  const worklets = workletsOfFile(SESSION_FILE);
  const target = worklets.find((w) => w.name.startsWith('canTakeFrame'));

  it('lookSession.ts の変換のあとに、canTakeFrame の worklet がある', () => {
    expect(target).toBeDefined();
  });

  it('閉じ込みの変数を読まない（引数だけで決める）', () => {
    expect(target?.closure).toEqual([]);
  });

  it('引数の初めの値に、閉じ込みの変数がない（lookSession.ts の worklet 全部）', () => {
    const bad = worklets.filter((w) => closureNamesInParams(w).length > 0).map((w) => w.name);
    expect(bad).toEqual([]);
  });
});
