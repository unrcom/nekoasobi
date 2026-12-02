/**
 * 遊び画面から結果画面へ、終わった遊びの結果を渡す（画面の引数に記録を載せないため。U8 の LC5）。
 * 結果は 1 件だけ持つ。`saveRecord` の返事は、返ってきたときに `settleResult` で書く（書かれた clientId が今の結果と同じときだけ受ける。SD9）。
 * 結果の変わり目は `subscribeResult` で知らせる（S5 が受ける）。記録の中身・clientId をログに出さない（ここは何も出さない）。
 */
import type { SaveOutcome } from '../account/types';
import type { NewRecord } from '../domain/records';
import type { CameraMode, EndReason } from '../domain/playSession';

/** `saveRecord` の返事。投げた・失敗した約束は `threw`（S5 では failed と同じ文にする。SD5） */
export type SaveReply = SaveOutcome | 'threw';

/** 結果の画面が読む、遊びの終わり方の様子（U8 の WF5）。古い形の結果（テスト）は、省いてよい */
type EndInfo = {
  endReason?: EndReason;
  cameraMode?: CameraMode;
  /** 上限なしで、120 分を過ぎてから「見分けていない」に入ったか（D6） */
  noDetectAfterLimit?: boolean;
};

export type SessionResult =
  | ({ recorded: true; record: NewRecord; save?: SaveReply } & EndInfo)
  | ({ recorded: false; cameraPermissionDenied?: boolean } & EndInfo);

let latest: SessionResult | null = null;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // 聞き手が投げても、ほかの聞き手と結果は変えない
    }
  }
}

export function setLatestResult(result: SessionResult): void {
  latest = result;
  notify();
}

export function getLatestResult(): SessionResult | null {
  return latest;
}

export function clearLatestResult(): void {
  latest = null;
  notify();
}

/**
 * `saveRecord` の返事を、その記録の結果に書く。clientId が今の結果と同じでなければ（前の遊びの遅い返事・結果が消えたあと）、書かずに false。
 * 最初の返事だけを受ける（`replace: false`）か、あとの返事で書きかえる（既定）かは、呼び手が決める。
 */
export function settleResult(clientId: string, reply: SaveReply, options: { keepFirst?: boolean } = {}): boolean {
  if (latest === null || !latest.recorded || latest.record.clientId !== clientId) return false;
  if (options.keepFirst && latest.save !== undefined) return true;
  latest = { ...latest, save: reply };
  notify();
  return true;
}

/** 結果の変わり目（置く・消す・返事が書かれた）を知らせてもらう。返す関数で外す（何度呼んでも落ちない） */
export function subscribeResult(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
