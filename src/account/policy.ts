/**
 * U6 端末のアカウントと記録：決まりの数（LC11。SD2・SD4・SD8・SD10・NFR5.14）。定数はここ 1 か所に置く。
 * 純粋な部品：保存・時計・乱数・通信・ログに触れず、ほかの部品を呼ばない。
 */
import { PAD_MIN_LENGTH } from '../settings/constants';
import type { AccountPhase } from './types';

/** 1 回の頼みを打ち切る時間（SD10。TS5） */
export const REQUEST_TIMEOUT_MS = 30_000;
/** 自動の送り直しの間隔（今の `pendingQueue.ts` と同じ） */
export const RETRY_INTERVAL_MS = 30_000;
/** 自動の送り直しが続けて失敗したら「保存できていない」にする回数 */
export const MAX_RETRY_FAILURES = 3;
/**
 * ログアウト・切り替えの前の「送れるだけ送る」を待つ上限（U5。BR1.2・BR2.2。本人の決め `[NFR-Q1]`＝10 秒。NFR6.2）。
 * 着いたら、送れなかった分は元のアカウントの持ち物のまま端末に残して先に進む（送りは取り消さない。結果で状態を書き換えない。NFR6.3）。
 * サインインの画面を開いている間（飼い主が選ぶ時間）は数えない（NFR6.5）
 */
export const FLUSH_WAIT_LIMIT_MS = 10_000;

/**
 * 更新の幅：auth-js が自分で更新を始める幅（EXPIRY_MARGIN_MS ＝ 90 秒。`auth-js` 2.118.0 の `constants.js:13`）に 30 秒を足す。
 * アクセスの鍵の残りがこの幅より短ければ、`ensureFresh` が先に更新する（SD2）。
 */
export const REFRESH_MARGIN_MS = 120_000;
/** 同じ更新の値につき、最初の頼みから、2 つ目の更新の頼みを送らない窓（SD2 の守り 2） */
export const REFRESH_SUPPRESS_WINDOW_MS = 30_000;
/** 包みが 2 つ目の更新の頼みに返す、作った返事（auth-js の送り直しを止める。SD2） */
export const REFRESH_SUPPRESSED_STATUS = 499;
export const REFRESH_SUPPRESSED_CODE = 'nekoui_refresh_suppressed';

/** 使われないアカウントを消すまでの期間（U5 の NFR3.11 と同じ「2 年」。730 日。1 か所。NFR5.14） */
export const INACTIVE_PERIOD_MS = 730 * 24 * 60 * 60 * 1000;

/** 作れる数の上限に当たったあと、次に作ってみるまで（FR8.10） */
export const RECREATE_AFTER_MS = 60 * 60 * 1000;

/** 書く文字を、いつもこの長さ以上にそろえる（U3 の定数と同じ 1 つ。SD4） */
export const PADDED_MIN_LENGTH = PAD_MIN_LENGTH;

/**
 * 記録の送り先の表の列の許可の一覧（SD11。映像・画像・コマを持たない。`camera_used` を含む）。
 * `user_id`（U5・BR3.11）：記録の持ち主を、行の持ち主として入れる。送る時のログインの持ち主と食い違えば、サーバーの今の決め（`with check (auth.uid() = user_id)`）が断る
 */
export const RECORD_COLUMNS = [
  'user_id',
  'client_id',
  'played_at',
  'duration_ms',
  'elapsed_ms',
  'camera_used',
  'cat_duration_ms',
  'human_duration_ms',
  'tap_count',
  'hit_counts',
  'capped_at_minutes',
] as const;

/** 保存のキー（決めた分だけ。UT-35） */
export const ACCOUNT_KEY = 'nekoui.account.v1';
export const PENDING_KEY_V2 = 'nekoui.pending.v2';
export const UPGRADE_KEY = 'nekoui.upgrade.v1';
export const SESSION_KEY = 'nekoui.session.v1';
/** 暗号の鍵（SecureStore のキー） */
export const SESSION_CIPHER_KEY = 'nekoui.session.key.v1';
/** v0.2 の送れていない記録（LegacyUpgrade が片付ける） */
export const LEGACY_PENDING_KEY_V1 = 'nekoui.pending.v1';

/**
 * 状態（phase）の移り方（BR1.2。`functional-spec.md` の 4.1 の表と図）。phase が変わる組だけをここに書く（同じ phase のままの書きかえは、いつも許す）。
 * ここにない組は、AccountService が状態を書かず、警告を 1 つ記録する（作りの誤り）。
 * **4.1 の表（凍結）より 3 行多い**：linked → anonymous と pending → linked（BR1.4：Auth のつながりの答えに従う）、pending → not_started（消した・まとめたあと S0 に戻す。M54 の形 (b)）。わけと決めは `nfr-design-carryover.md`。
 * 表を変えるときは、この 1 か所を直し、`nfr-design-carryover.md` に書く
 */
const PHASE_CHANGES: Readonly<Record<AccountPhase, readonly AccountPhase[]>> = {
  not_started: ['anonymous', 'pending', 'linked'],
  pending: ['anonymous', 'linked', 'not_started'], // pending → linked：コードの表に足した行（BR1.4。Auth のつながりの答えに従う。本人の決め (b)：メッセージ 3cc98850）。pending → not_started：足した行（消した・まとめたあと S0 に戻す。M54 の形 (b)。本人の決め：メッセージ 1bc88625）
  anonymous: ['linked', 'not_started', 'pending', 'gone'],
  linked: ['not_started', 'gone', 'anonymous'], // linked → anonymous：同じ（BR1.4。Auth が「つながっていない」と返したとき）
  gone: ['anonymous', 'pending', 'linked'],
};

export function isAllowedPhaseChange(from: AccountPhase, to: AccountPhase): boolean {
  return from === to || PHASE_CHANGES[from].includes(to);
}
