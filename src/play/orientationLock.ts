/**
 * 遊びの間の向きの固定（B-11・B-12。FR3.2）。画面の幅と高さから、縦か横かを決めて固定する
 * （縦は上下どちらでも、横は左右どちらでもよい）。「向きが変わらない」は、縦と横が入れかわらないこと
 * （人間の決め。2026-12-08。遊びの間に 180 度回して、上下・左右が入れかわるのは受け入れる）。
 *
 * 部品が答える向き（`getOrientationAsync`）は、固定を決めるのに使わない（Build and Test の戻り 2）。
 * 起動直後、部品の「いまの向き」は「不明」で、「不明」のまま固定を頼まれると、本当の向きを見ずに、
 * 頼んだ範囲の既定の向き（横は左）を、いまの向きとして書きこむ（部品のソースを読んだ見込み）。それを読んで片側だけに固定すると、
 * 反対側に持った iPad は、遊びの始めに 180 度回った（実機。カメラが上の横始め）。
 */
import * as ScreenOrientation from 'expo-screen-orientation';

export function lockFor(window: { width: number; height: number }): ScreenOrientation.OrientationLock {
  return window.width > window.height ? ScreenOrientation.OrientationLock.LANDSCAPE : ScreenOrientation.OrientationLock.PORTRAIT;
}

export type PlayLock = {
  /** 実際に通った固定 */
  requested: ScreenOrientation.OrientationLock;
  /** 「縦（上下どちらも可）」を断られて、「縦（上）」で頼み直したか */
  fellBack: boolean;
};

/**
 * 遊びの固定を頼む（窓の形から決める。`lockFor`）。「縦（上下どちらも可）」を、この端末が断ったときだけ、「縦（上）」で 1 回頼み直す
 * （確認の指摘 R-17）。
 *
 * 部品（`ScreenOrientationModule.swift` の `lockAsync`）は、画面の下の安全な余白がある端末では、逆さを含む頼みを
 * `UnsupportedOrientationLockException` で断るように読める（`isSupportedByDevice`。読んだ見込み。実機では未確認）。
 * その印は、iPhone の切り欠きだけでなく、ホームボタンのない iPad にも当たりうる。だから、端末の種類（iPhone か iPad か）では分けず、
 * **断られたかどうか**だけで分ける。断る端末では、部品が、アプリ全体の許しからも逆さを外す
 * （`requiredOrientationMask` が `allButUpsideDown` との共通部分を取る）ので、「縦（上）」だけで頼み直しても、動きは同じ（逆さには、もともと回らない。読んだ見込み）。
 * 横は、逆さの問題がないので、頼み直さない。頼み直しも断られたら、そのまま失敗として返す（呼んだ側が記録する）。
 */
export async function lockForPlay(window: { width: number; height: number }): Promise<PlayLock> {
  const first = lockFor(window);
  try {
    await ScreenOrientation.lockAsync(first);
    return { requested: first, fellBack: false };
  } catch (error) {
    if (first !== ScreenOrientation.OrientationLock.PORTRAIT) throw error;
    await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP);
    return { requested: ScreenOrientation.OrientationLock.PORTRAIT_UP, fellBack: true };
  }
}

/**
 * 起動して最初の 1 回だけ、遊びの始めと同じ頼み（窓の形で固定。断られたら縦（上））をして、すぐ固定を解く（iOS だけ。Build and Test の戻り 1）。
 * 実機（iPad）で、起動して最初の遊びだけ固定が効かなかった。部品の中の状態（解く頼みがまだ 1 度もない）が、
 * 2 回目以降と違うため。ここで 1 度通しておいて、最初の遊びを 2 回目と同じ状態から始める。
 * 裸の `unlockAsync` にしないのは、向きが「不明」のとき、部品が「全部可」に対して縦を選んで強制するおそれがあるため
 * （横で持って起動した iPad が、起動時に縦へ動く。読んだだけの見込み）。窓の形で固定してから解く。
 * 固定が失敗しても、解く頼みは必ず出す。失敗は、呼んだ側へ返す（起動は止めない）。Android では何もしない。
 */
export async function warmUpOrientation(os: string, window: { width: number; height: number }): Promise<void> {
  if (os !== 'ios') return;
  try {
    await lockForPlay(window);
  } finally {
    await ScreenOrientation.unlockAsync();
  }
}
