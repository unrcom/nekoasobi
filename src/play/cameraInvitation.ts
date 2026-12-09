/**
 * カメラの案内の決め（U4。BR1.1〜BR1.4・BR2.1・BR3.3・BR4.2・BR5.5）。純粋：保存・時計・ログ・通信・OS に触れず、投げない。同じ入力から、いつも同じ答え。
 * 画面（案内の画面・遊びの画面）は、「案内を出すか」「この遊びでカメラを使うか」「印」「回数を足すか」を、自分で計算せず、ここを呼ぶ。
 * 押せるか・範囲・変更の中身は、U1 の `check`・`apply`（`setCameraOn`・`addPlayCount`・`setLegacyMark`）が正で、ここでは計算しない。
 *
 * 入り口（U5・U6 が使うときの手引き）：
 *   decideInvitation(settings)      案内を出すか・この遊びでカメラを使うか・カウントダウンの秒数（S2a が開いた時と S3 が開いた時に呼ぶ。保存しない）
 *   decideLegacyMark(input)         「0.3.1 でカメラを使っていた人」の印を付けるか（起動で 1 回。`AppController` が呼ぶ。画面は呼ばない）
 *   shouldCountPlay(settings)       S3 が開いた時に回数を 1 足すか
 *   INVITE_FROM_PLAY_COUNT・INVITE_COUNTDOWN_SECONDS・NO_INVITE_COUNTDOWN_SECONDS   数は、ここ 1 か所（画面・決めの中に直に書かない）
 * 回数・印はアカウントの操作で変わらない（U1 BR5.5）。U5（ログアウト・切り替え）・U6（記録の画面）は、ここを呼ばず、回数・印に触れない。
 */
import { PLAY_COUNT_MAX } from '../settings/constants';
import type { DeviceSettings } from '../settings/types';

/** 案内を出す回数：遊んだ回数が、これ以上のとき（10 回遊んだ人の 11 回目の S2a で出る。BR1.1） */
export const INVITE_FROM_PLAY_COUNT = 10;
/** 案内がある回のカウントダウン（秒）。仮の値（BR5.5。本人は確かめていない） */
export const INVITE_COUNTDOWN_SECONDS = 10;
/** 案内がない回のカウントダウン（秒）。いまの S2a のまま（BR5.1） */
export const NO_INVITE_COUNTDOWN_SECONDS = 5;

/** 決めに使う設定の部分（カメラの ON / OFF・回数・印） */
export type InvitationInput = Pick<DeviceSettings, 'playPreferences' | 'cameraInvitation'>;

/** 案内の決め（保存しない。S2a が開いた時に 1 回作り、その画面の間は変えない。BR5.1） */
export type InvitationVerdict = {
  /** 案内の枠を出すか */
  invite: boolean;
  /** この遊びでカメラを使うか（設定のカメラと同じ値。設定が勝つ。BR2.1） */
  useCamera: boolean;
  /** カウントダウンの秒数（案内あり 10・なし 5） */
  countdownSeconds: number;
};

function playCountOf(settings: InvitationInput): number {
  const n: unknown = settings?.cameraInvitation?.playCount;
  return typeof n === 'number' && Number.isFinite(n) ? n : 0;
}

/** 「カメラを使っていた人」の印が「そう」か。「まだ決めていない」「そうでない」は、「そう」でない扱い（BR1.2） */
function isLegacy(settings: InvitationInput): boolean {
  return settings?.cameraInvitation?.legacyCameraUserMark === 'legacy';
}

/**
 * 案内を出すか・この遊びでカメラを使うか（BR1.1〜BR1.4・BR2.1）。
 *   設定のカメラが ON  → 出さない・使う
 *   OFF・印「そう」     → 出す・使わない（回数は見ない）
 *   OFF・回数 10 以上   → 出す・使わない
 *   OFF・回数 9 以下    → 出さない・使わない
 */
export function decideInvitation(settings: InvitationInput): InvitationVerdict {
  const useCamera = settings?.playPreferences?.cameraOn === true;
  if (useCamera) return { invite: false, useCamera: true, countdownSeconds: NO_INVITE_COUNTDOWN_SECONDS };
  const invite = isLegacy(settings) || playCountOf(settings) >= INVITE_FROM_PLAY_COUNT;
  return { invite, useCamera: false, countdownSeconds: invite ? INVITE_COUNTDOWN_SECONDS : NO_INVITE_COUNTDOWN_SECONDS };
}

/** 端末（OS）のカメラの許可の状態。前の 4 つは OS の答えのまま。`unreadable` ＝読めない（「まだ聞いていない」とは別。BR4.2） */
export type CameraPermissionStatus = 'authorized' | 'denied' | 'restricted' | 'not-determined' | 'unreadable';

/** 印の決めの答え。markLegacy＝印「そう」と設定のカメラ ON／markNew＝印「そうでない」／leave＝何も書かない（次の起動で、もう一度決める） */
export type LegacyMarkAction = 'markLegacy' | 'markNew' | 'leave';

export type LegacyMarkInput = {
  /** アカウントの状態の読み（`readStatus` が `ok` のときだけ、決める） */
  readStatus: unknown;
  /** アカウントの状態（5 つのどれかのときだけ、決める） */
  phase: unknown;
  /** OS の許可の状態（アカウントがあるときだけ読まれる。なければ `unreadable` と同じ扱いでよい） */
  permission: unknown;
};

/**
 * 「0.3.1 でカメラを使っていた人」の印を付けるか（BR4.2・NFR4.2）。
 * 確かに読めたとき（`readStatus` が `ok` で、`phase` が 5 つのどれか）だけ決める。読み込み中・読めなかった・知らない状態は、決めずに見送る
 * （「読めなかった」を「アカウントがない」と読んで、使っていた人に「そうでない」を付けると、書き換えないので、ずっと戻らない）。
 *   not_started                         → markNew（新しく入れた人・消した人）
 *   gone・pending・anonymous・linked    → すでにアカウントがあった端末。許可の状態で決める
 *                                          authorized → markLegacy／denied・restricted・not-determined → markNew／読めない・知らない値 → leave
 *   `gone` は、コードでは「ほかの端末で消された・長く使われなかった・まとめられた・ログインの値を失った」で、「この端末で消した人」ではない
 *   （この端末で消したあとは `not_started`。`code-summary.md`）。
 */
export function decideLegacyMark(input: LegacyMarkInput): LegacyMarkAction {
  if (input?.readStatus !== 'ok') return 'leave';
  switch (input.phase) {
    case 'not_started':
      return 'markNew';
    case 'gone':
    case 'pending':
    case 'anonymous':
    case 'linked':
      switch (input.permission) {
        case 'authorized':
          return 'markLegacy';
        case 'denied':
        case 'restricted':
        case 'not-determined':
          return 'markNew';
        default:
          return 'leave';
      }
    default:
      return 'leave';
  }
}

/** 回数を 1 足すか（BR3.1・BR3.3）：印が「そう」でなく、上限（99,999）でないとき */
export function shouldCountPlay(settings: InvitationInput): boolean {
  return !isLegacy(settings) && playCountOf(settings) < PLAY_COUNT_MAX;
}
