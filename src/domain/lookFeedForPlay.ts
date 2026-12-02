/**
 * LookFeed（U4 が渡す形）を、遊びのきまり（`playSession.ts` の `observeLook`・`noteCameraStatus`）が受け取る形に直す純粋な関数（BR6.4・U8 の WF3・WF4・SD8）。
 *
 * - `visible_unknown`（映っている。見ているかは分からない。Android のネコ）は、そのまま渡す（D1。`playSession` が、ネコと同じに数える）
 * - 今の結果が空（見分けなし）は、結果なし（null）として渡す。5 秒の見張りは持たない（D6。U4 が決めて空にする）
 * - 部品がない（`unsupported`）と、許可を断られた（`denied`）は分ける（FR13.2。`noteCameraStatus` に渡す）
 * - ネコの「見ている」を見分けない端末（`capability.catLooking` が false）では、「飽きてきたときの動き」を出さない
 *   （`catVisibleOnly` を未定のまま渡す。FR6.2・D2）
 * - 型にない値（実行時に知らない status・LookState）は、数えない側に倒す：status は `off`（何もしない）、LookState は `absent`。
 *   倒したときは `unknownValue` を真にする（ログは呼び手が 1 回だけ出す。SD8）
 * - 確かめ用の値（`debug`・`unsupportedReason`）は、遊びの入力に入れない
 */
import type { LookState } from './lookDetection';
import type { LookFeed, LookStatus } from './lookSession';
import type { LookObservation as PlayLookObservation } from './playSession';

export type PlayLook = Readonly<{
  /** 遊びのきまりに渡す結果。空は見分けなし */
  observation: PlayLookObservation | null;
  /** 今の結果の時刻（見分けなしのときは null）。整える前の値 */
  observedAt: number | null;
  /** ネコが「映っている」だけか（FR6.1）。見ているかが分からない端末・見分けなしの間は未定（undefined。FR6.2） */
  catVisibleOnly: boolean | undefined;
  /** 許可を断られた（FR3.3）。部品がない（unsupported）は含まない */
  permissionDenied: boolean;
  /** 見分けの部品がない（FR13.2。U4 の status が unsupported） */
  unsupported: boolean;
  /** 知らない status か LookState が来て、数えない側に倒した（SD8） */
  unknownValue: boolean;
}>;

const KNOWN_STATUS: ReadonlySet<string> = new Set<LookStatus>(['off', 'checking', 'unsupported', 'ready', 'asking', 'denied', 'running']);
const KNOWN_STATE: ReadonlySet<string> = new Set<LookState>(['looking', 'visible', 'visible_unknown', 'absent']);

/** 知らない LookState は absent（数えない側）に倒す */
function playStateOf(state: LookState): { state: PlayLookObservation['cat']; known: boolean } {
  return KNOWN_STATE.has(state) ? { state, known: true } : { state: 'absent', known: false };
}

export function lookFeedForPlay(feed: LookFeed): PlayLook {
  const statusKnown = KNOWN_STATUS.has(feed.status);
  // 知らない status は off と同じ（何もしない）。running として読まない
  const status: LookStatus = statusKnown ? feed.status : 'off';
  const permissionDenied = status === 'denied';
  const unsupported = status === 'unsupported';
  const latest = status === 'running' ? feed.observation : null;
  if (latest === null) {
    return { observation: null, observedAt: null, catVisibleOnly: undefined, permissionDenied, unsupported, unknownValue: !statusKnown };
  }
  const cat = playStateOf(latest.cat);
  const human = playStateOf(latest.human);
  const observation: PlayLookObservation = { cat: cat.state, human: human.state };
  const catLookingKnown = feed.capability?.catLooking === true;
  return {
    observation,
    observedAt: latest.observedAt,
    catVisibleOnly: catLookingKnown ? observation.cat === 'visible' : undefined,
    permissionDenied,
    unsupported,
    unknownValue: !cat.known || !human.known,
  };
}
