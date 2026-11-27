/**
 * LookFeed（U4 が渡す形）を、遊びのきまり（`playSession.ts` の `observeLook`）が受け取る形に直す純粋な関数（BR6.4）。
 * U8 が作られるまでの、遊びの画面のつなぎ（`app/play.tsx` の `PlayLookBridge`）が使う。U8 の作る段で、置きかえる。
 *
 * - `visible_unknown`（映っている。見ているかは分からない。Android のネコ）は、U8 が決めるまで `visible` として渡す。
 *   「ネコの時間」には入らない（`looking` ではないため）が、遊びは続く（H2・H3 は U8 で決める）
 * - 今の結果が空（見分けなし）は、結果なし（null）として渡す。5 秒の見張りは持たない（D6。U4 が決めて空にする）
 * - 部品がない（`unsupported`）と、許可を断られた（`denied`）は分ける。結果の画面で「許可を断られた」と書くのは `denied` のときだけ（FR3.3）
 * - ネコの「見ている」を見分けない端末（`capability.catLooking` が false）では、「飽きてきたときの動き」を出さない
 *   （`catVisibleOnly` を未定のまま渡す。FR6.2。今の iOS 17 未満と同じ扱い）
 * - 確かめ用の値（`debug`・`unsupportedReason`）は、遊びの入力に入れない
 */
import type { LookState } from './lookDetection';
import type { LookFeed } from './lookSession';
import type { LookObservation as PlayLookObservation } from './playSession';

type PlayLookState = PlayLookObservation['cat'];

export type PlayLook = Readonly<{
  /** 遊びのきまりに渡す結果。空は見分けなし */
  observation: PlayLookObservation | null;
  /** 今の結果の時刻（見分けなしのときは null） */
  observedAt: number | null;
  /** ネコが「映っている」だけか（FR6.1）。見ているかが分からない端末・見分けなしの間は未定（undefined。FR6.2） */
  catVisibleOnly: boolean | undefined;
  /** 許可を断られた（結果の画面で、誰もいなかったと区別するため。FR3.3）。部品がない（unsupported）は含まない */
  permissionDenied: boolean;
}>;

function playStateOf(state: LookState): PlayLookState {
  return state === 'visible_unknown' ? 'visible' : state;
}

export function lookFeedForPlay(feed: LookFeed): PlayLook {
  const permissionDenied = feed.status === 'denied';
  const latest = feed.status === 'running' ? feed.observation : null;
  if (latest === null) {
    return { observation: null, observedAt: null, catVisibleOnly: undefined, permissionDenied };
  }
  const observation: PlayLookObservation = { cat: playStateOf(latest.cat), human: playStateOf(latest.human) };
  const catLookingKnown = feed.capability?.catLooking === true;
  return {
    observation,
    observedAt: latest.observedAt,
    catVisibleOnly: catLookingKnown ? observation.cat === 'visible' : undefined,
    permissionDenied,
  };
}
