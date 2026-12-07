/**
 * 「許可を聞いている間」か（Android だけ。U8 の SD4・D11・R-04）を決める純粋な関数。時計は引数で受け取る（時計を待つタイマーは使わない。
 * Android は後ろにいる間、タイマーが止まるため）。
 *
 *   asking(now) = Android かつ 許可の答えがまだない かつ
 *                 ( status が asking
 *                   または  requestedAt から 3 秒以内で status が off・checking・ready )
 *   答えがある = status が running・denied・unsupported
 *
 * 3 秒は、`requestPermission()` を頼んでから、U4 の status が asking に変わって U8 に届くまでの隙間を埋める長さ（R-04）。
 * iPhone・iPad は、いつも「聞いている間」ではない（asking でも background で終える。WF7 の 1）。
 */
import type { LookStatus } from '../domain/lookSession';

/** 頼んでから asking に変わるまでの隙間（ミリ秒） */
export const ASKING_GAP_MS = 3000;

export type AskingPlatform = 'ios' | 'android';

/**
 * 遊びの間だけ持つ、許可と後ろに回ることの共有の値（PlayFlow が 1 つ持ち、PlayLookBridge と PauseWatcher が読み書きする）。
 * React の状態にしない（変わっても描きなおさない。PD2）。
 */
export type PauseState = {
  /** 許可を頼んだ時刻（頼んでいなければ null。1 回だけ残す） */
  requestedAt: number | null;
  /** 今の LookFeed の status（知らない値は off のつもりで読む） */
  status: LookStatus;
  /** 後ろに回った時刻（いなければ null。ある間は tick が何もしない）。許可を聞いている間（Android）と、iPad・iPhone の後ろに回った間 */
  pausedAt: number | null;
  /**
   * 止めた理由。`asking`：許可を聞いている間（Android。戻ったら、いつでも続ける）／`away`：iPad・iPhone で後ろに回った間
   * （戻るまでが `BACKGROUND_RESUME_WINDOW_MS` 以内なら続け、超えたら `pausedAt` で終える。仮の記録を置いてある。B-10）
   */
  pausedKind: 'asking' | 'away' | null;
};

/** iPad・iPhone で後ろに回ったあと、この長さ以内に前面に戻ったら、遊びを続ける（ミリ秒。人間の決め：180 秒 = 3 分。B-10・0.3.1） */
export const BACKGROUND_RESUME_WINDOW_MS = 180_000;

export function createPauseState(): PauseState {
  return { requestedAt: null, status: 'off', pausedAt: null, pausedKind: null };
}

export function askingNow(platform: AskingPlatform, status: string, requestedAt: number | null, now: number): boolean {
  if (platform !== 'android') return false;
  if (status === 'running' || status === 'denied' || status === 'unsupported') return false;
  if (status === 'asking') return true;
  // off・checking・ready（と、知らない値）：頼んで 3 秒以内だけ
  if (requestedAt === null) return false;
  const elapsed = now - requestedAt;
  return elapsed >= 0 && elapsed <= ASKING_GAP_MS;
}
