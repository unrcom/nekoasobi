/**
 * U3 端末の設定：決まりの数と、保存のキー（BR2〜BR5・BR13・SD9・SD14）。
 * 範囲と刻みは、ここ 1 か所に置く。純粋な部品（LC1〜LC4）が読む。
 */

/** 新しい設定の保存のキー（最後の数は保存の形の番号で、アプリの版ではない） */
export const SETTINGS_KEY_V2 = 'nekoui.settings.v2';
/** v0.2 の設定の保存のキー。読むのは読み替えの関数だけ（BR10.1） */
export const LEGACY_SETTINGS_KEY_V1 = 'nekoui.settings.v1';
/** 確かめ用の表示の保存のキー（v0.2 のまま。BR12.3） */
export const DEBUG_FLAGS_KEY = 'nekoui.debugFlags.v1';
/** 「読めなかった」の印のキー（U6 の SD4 と同じ名前と形） */
export const READFAIL_MARK_KEY = 'nekoui.readfail.v1';

/** 書く文字を、いつもこの長さ以上にそろえる（U6 の SD4 と同じ。1,024 の境目を必ず超える） */
export const PAD_MIN_LENGTH = 1100;
/** これより長い保存は、読まずに unreadable にする（SD9） */
export const MAX_STORED_LENGTH = 16384;

export const TOTAL_MAX = 50;
export const COUNT_MIN = 1;
export const COUNT_MAX = 20;

export const INTERVAL_MIN = 0;
/** 「間」の最大（秒）。v0.3.1 で 60 から 30 に（B-36・FR4.6）。「ばらつき」の最大も同じ数（間より長くならない）。読むとき、これより大きい保存の値は 30 に切りつめる */
export const INTERVAL_MAX = 30;
export const SECONDS_STEP = 0.5;

export const SCALE_MIN = 0.5;
export const SCALE_MAX = 2;
export const SCALE_STEP = 0.1;

export const PLAY_CAP_MIN = 1;
export const PLAY_CAP_MAX = 120;
export const PLAY_CAP_DEFAULT = 5;

export const ABSENT_END_OPTIONS = [30, 60, 120, 300] as const;
export const BORED_OPTIONS = [10, 30, 60, 120] as const;
export const BACKGROUND_OPTIONS = ['dark', 'light'] as const;

export const ABSENT_END_DEFAULT = 30;
export const BORED_DEFAULT = 10;

/** 獲物の順番：段の数の上限（0 段は有効。BR1.1・FD-Q1） */
export const PREY_ORDER_MAX = 14;
/** 順番の 1 段の匹数（1〜5 の整数。BR1.4） */
export const STEP_COUNT_MIN = 1;
export const STEP_COUNT_MAX = 5;
/** 順番の 1 段の見せる時間（5〜120 秒・5 秒刻み・初め 30 秒。BR1.4・BR1.8。FD-Q2） */
export const STEP_SECONDS_MIN = 5;
export const STEP_SECONDS_MAX = 120;
export const STEP_SECONDS_STEP = 5;
export const STEP_SECONDS_DEFAULT = 30;

/** 遊んだ回数の上限（0〜99,999。BR5.1。上限の数は私の案） */
export const PLAY_COUNT_MAX = 99999;
/** 「0.3.1 でカメラを使っていた人」の印の 3 つの値（BR5.2）。初めは unmarked（まだ決めていない） */
export const LEGACY_MARKS = ['unmarked', 'legacy', 'new'] as const;

/** v0.2 までの 5 種類（読み替えで v0.2 の数を読むのは、この 5 つだけ。BR10.2・BR10.5） */
export const LEGACY_KIND_IDS: readonly string[] = ['string', 'tail', 'teaser', 'mouse', 'bird'];

/** 「v0.0.0 と同じ」で「✓」・1 匹にする種類（BR7.1） */
export const PRESET_V0_KIND_IDS: readonly string[] = ['string', 'tail', 'teaser', 'mouse'];
