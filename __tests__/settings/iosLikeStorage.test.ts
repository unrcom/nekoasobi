/**
 * 「iOS の写し」の偽物の動きと、危ない形の再現（GF。H1〜H3）。
 * 動きの出どころは `__tests__/helpers/iosLikeStorage.ts` の頭の注（RNCAsyncStorage.mm 2.2.0 の行番号）。
 * H1〜H3 は、むき出しの読み書き（そろえない・印のない）で行う。危ない形が偽物の上で本当に起きることを見せるテスト。
 */
import { createIosLikeStorage, countCalls, INLINE_LIMIT, setOrder } from '../helpers/iosLikeStorage';

const LONG = 'L'.repeat(INLINE_LIMIT + 76); // 1,100 文字（ファイルに置かれる）
const SHORT = 'S'.repeat(40); // 表の中に置かれる

describe('U3 偽物の保存の動き（M1〜M8）', () => {
  it('U3-GF-M1: 1,024 文字以下は表の中に、超えるとファイルに置かれ、表には「ファイルにある」（null）と入る', async () => {
    const s = createIosLikeStorage();
    await s.setItem('short', SHORT);
    await s.setItem('long', LONG);
    expect(s.disk.manifest()).toEqual({ short: SHORT, long: null });
    expect(s.disk.file('long')).toBe(LONG);
    expect(s.disk.file('short')).toBeUndefined();
    expect(await s.getItem('short')).toBe(SHORT);
    expect(await s.getItem('long')).toBe(LONG);
    await s.setItem('edge', 'E'.repeat(INLINE_LIMIT)); // ちょうど 1,024 は表の中
    expect(s.disk.manifest().edge).toBe('E'.repeat(INLINE_LIMIT));
  });

  it('U3-GF-M2: 縮むとき、古いファイルを先に消し、表はメモリだけを書きかえる。表をディスクに書くのは、そのあと', async () => {
    const s = createIosLikeStorage();
    await s.setItem('k', LONG);
    const writes = s.manifestWrites();
    s.faults.manifestWrite = true;
    await expect(s.setItem('k', SHORT)).rejects.toThrow();
    expect(s.disk.file('k')).toBeUndefined(); // ファイルは、もう消えている
    expect(s.disk.manifest().k).toBeNull(); // ディスクの表は「ファイルにある」のまま
    expect(s.manifestWrites()).toBe(writes);
  });

  it('U3-GF-M3: ファイルの書き込みに失敗しても、書き込みの前に覚えへ入れるので、同じ起動の読みは新しい値を返す', async () => {
    const s = createIosLikeStorage();
    s.faults.fileWrite = true;
    await expect(s.setItem('k', LONG)).rejects.toThrow();
    expect(await s.getItem('k')).toBe(null); // 表にまだ入っていない新しいキーは、読めない
    // すでに表にあるキーへの上書きでは、覚えの新しい値が読める
    s.faults.fileWrite = false;
    await s.setItem('k', LONG);
    s.faults.fileWrite = true;
    const NEXT = 'N'.repeat(INLINE_LIMIT + 200);
    await expect(s.setItem('k', NEXT)).rejects.toThrow();
    expect(await s.getItem('k')).toBe(NEXT);
    expect(s.disk.file('k')).toBe(LONG);
  });

  it('U3-GF-M4: ファイルを読めない（まちがい）と、メモリの表からキーが取り除かれ、次の読みはまちがいなしの null になる', async () => {
    const s = createIosLikeStorage();
    await s.setItem('k', LONG);
    const fresh = s.restart();
    fresh.faults.unreadableFiles.add('k');
    await expect(fresh.getItem('k')).rejects.toThrow();
    expect(fresh.memoryManifestHas('k')).toBe(false);
    expect(await fresh.getItem('k')).toBeNull();
  });

  it('U3-GF-M4: ファイルが本当にない（まちがいなし）ときも、表からキーが取り除かれて null になる', async () => {
    const s = createIosLikeStorage();
    await s.setItem('k', LONG);
    const fresh = s.restart();
    fresh.loseFile('k');
    expect(await fresh.getItem('k')).toBeNull();
    expect(fresh.memoryManifestHas('k')).toBe(false);
  });

  it('U3-GF-M5: 新しいキーの最初の書き込み・短い値・取り除きは表を書き、ファイルへの上書きは表を書かない', async () => {
    const s = createIosLikeStorage();
    await s.setItem('k', LONG); // 新しいキー
    expect(s.manifestWrites()).toBe(1);
    await s.setItem('k', LONG + 'x'); // ファイルへの上書き
    expect(s.manifestWrites()).toBe(1);
    await s.setItem('other', SHORT); // 短い値
    expect(s.manifestWrites()).toBe(2);
    await s.removeItem('other'); // 取り除き
    expect(s.manifestWrites()).toBe(3);
  });

  it('U3-GF-M6: 起こし直すと、覚えは空で、ディスクの表とファイルから始まる', async () => {
    const s = createIosLikeStorage();
    await s.setItem('k', LONG);
    expect(await s.getItem('k')).toBe(LONG); // 覚えに入る
    const fresh = s.restart();
    expect(fresh.calls).toEqual([]);
    expect(await fresh.getItem('k')).toBe(LONG); // ファイルから読む
    expect(await fresh.getItem('none')).toBeNull();
  });

  it('U3-GF-記録: コードからの呼び出しの順・キー・長さが記録され、数えられる', async () => {
    const s = createIosLikeStorage();
    await s.setItem('a', SHORT);
    await s.getItem('a');
    await s.setItem('b', LONG);
    await s.removeItem('a');
    expect(s.calls.map((c) => `${c.op}:${c.key}`)).toEqual(['setItem:a', 'getItem:a', 'setItem:b', 'removeItem:a']);
    expect(s.calls[2].length).toBe(LONG.length);
    expect(setOrder(s)).toEqual(['a', 'b']);
    expect(countCalls(s, 'getItem', 'a')).toBe(1);
  });

  it('U3-GF-止める: 止めておくと、呼び出しは、手で終わらせるまで待つ', async () => {
    const s = createIosLikeStorage();
    const release = s.hold();
    let done = false;
    const pending = s.setItem('a', SHORT).then(() => {
      done = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(done).toBe(false);
    release();
    await pending;
    expect(done).toBe(true);
  });

  it('U3-GF-投げる: すぐ投げる偽物は、約束を作る前に投げる', () => {
    const s = createIosLikeStorage();
    s.faults.throwSync = true;
    expect(() => s.getItem('a')).toThrow();
    expect(() => s.setItem('a', 'b')).toThrow();
    expect(() => s.removeItem('a')).toThrow();
  });
});

describe('U3 危ない形の再現（GF。そろえない・印のない、むき出しの読み書き）', () => {
  it('U3-H1: 1,024 文字を超える値を 1,024 文字以下に書きかえ、表の書き込みを失敗させると、起こし直したあと、そのキーが「ない」と読まれる', async () => {
    const s = createIosLikeStorage();
    await s.setItem('nekoui.settings.v2', LONG); // ファイルに置かれた長い値
    s.faults.manifestWrite = true;
    await expect(s.setItem('nekoui.settings.v2', SHORT)).rejects.toThrow(); // 縮む書きかえ。表を書けない
    const afterRestart = s.restart();
    expect(await afterRestart.getItem('nekoui.settings.v2')).toBeNull(); // 前の値も、新しい値も読めない
  });

  it('U3-H2: ファイルを読めないキーを 1 回読む（まちがい）と、2 回目はまちがいなしの null。別の短いキーを書いて起こし直すと、3 回目も null', async () => {
    const s = createIosLikeStorage();
    await s.setItem('k', LONG);
    const run = s.restart();
    run.faults.unreadableFiles.add('k');
    await expect(run.getItem('k')).rejects.toThrow(); // 1 回目：まちがい
    expect(await run.getItem('k')).toBeNull(); // 2 回目：まちがいなしの null
    await run.setItem('other', SHORT); // 表が、k を抜いたままディスクに書かれる
    const next = run.restart();
    expect(await next.getItem('k')).toBeNull(); // 3 回目（次の起動）も null
    expect(next.disk.file('k')).toBe(LONG); // ファイルは、ディスクに残っている
  });

  it('U3-H3: 書けなかった頼みのあとの読みが、書けなかった新しい値を返す（覚えに入る）', async () => {
    const s = createIosLikeStorage();
    await s.setItem('k', LONG);
    s.faults.fileWrite = true;
    const NEXT = 'W'.repeat(INLINE_LIMIT + 300);
    await expect(s.setItem('k', NEXT)).rejects.toThrow();
    expect(await s.getItem('k')).toBe(NEXT); // 同じ起動では、書けなかった値が読める
    expect(await s.restart().getItem('k')).toBe(LONG); // 起こし直すと、書けた前の値
  });
});
