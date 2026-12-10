/**
 * U6 端末のアカウントと記録：持つものの形（`entities.md`。BR1.1・BR14.1）。
 * 型だけを置く（実行時のコードはない）。時刻はすべて、渡された時計の「ミリ秒」（Date を使わない）。
 * 秘密（サーバーの鍵・Apple の鍵・ID のしるし・Apple の印）は、どの型にも持たない（NFR3）。
 * アドレス（linkedEmail）は保存の形に置かない（SD6。画面に出す分は、メモリの状態だけが持つ）。
 */
import type { NewRecord } from '../domain/records';
import type { UpgradeOutcome } from '../settings/types';

export type Provider = 'apple' | 'google';

/** not_started：始めていない（S0）。pending：始めたがアカウントがまだない。gone：アカウントがなくなった（S0） */
export type AccountPhase = 'not_started' | 'pending' | 'anonymous' | 'linked' | 'gone';

/**
 * S0 で 1 行のわけを出すのに使う（phase が gone か not_started のときだけある）。
 * `logged_out`（U5・0.4.0。BR1.4）：つないだ人が、自分でログアウトした（not_started のときだけ。記録は受けない）
 */
export type GoneReason = 'other_device' | 'inactive' | 'merged' | 'session_lost' | 'logged_out';

/** まとめる（merge）・消す（delete）の途中のメモ。頼む前に書き、終わったら消す（SD7） */
export type OperationNote = {
  kind: 'merge' | 'delete';
  state: 'running' | 'unsettled';
  startedAt: number;
  /** merge のときだけ */
  provider?: Provider;
  /** 頼んだときのアカウント（まとめる元・消すアカウント） */
  fromUserId: string;
  /** メモを書いた起動の印（それ自体は保存しない値。メモには持つ） */
  launchId: string;
  /** サーバーで消えた・まとめた、と分かったあと（SD7 の「消せた」の印） */
  serverConfirmed?: boolean;
  /** まとめが `incomplete` で終わり、続きが要る（NFR5.6） */
  needsContinue?: boolean;
};

/** 確かめられない「消している」メモ（SD8）。`kind` は delete だけ */
export type UnverifiedNote = {
  fromUserId: string;
  startedAt: number;
  accountKind: 'anonymous' | 'linked';
};

/** 端末に保存する状態（`nekoui.account.v1`）。アドレスは置かない */
export type DeviceAccount = {
  phase: AccountPhase;
  /** anonymous と linked のときだけある */
  userId?: string;
  /** linked のときだけある */
  linkedProvider?: Provider;
  goneReason?: GoneReason;
  /** pending で、作れる数の上限に当たったときの、次に作ってみる時刻 */
  retryAfter?: number;
  lastActivityReportedAt?: number;
  lastServerContactAt?: number;
  operationNote?: OperationNote;
  unverifiedNote?: UnverifiedNote;
};

/** U5 の 2.2 の種類に、端末だけのもの（network・cancelled・busy）を足したもの */
export type AccountErrorKind =
  | 'not_authenticated'
  | 'rate_limited'
  | 'already_linked'
  | 'not_linked'
  | 'apple_reauth_required'
  | 'apple_revoke_failed'
  | 'incomplete'
  | 'account_gone'
  | 'invalid_request'
  | 'server_error'
  /** 同じメールのアカウントが、別のサインイン（Apple・Google）で、もうある（Auth の `email_exists`。0.3.1 の B-02） */
  | 'email_exists'
  | 'network'
  | 'cancelled'
  | 'busy';

export type AccountError = { kind: AccountErrorKind };

/** `logout`・`switch`（U5・0.4.0）：つないだ人の、ログアウトとアカウントの切り替え（BR1.1・BR2.1） */
export type AccountOperationKind = 'start' | 'link' | 'restore_welcome' | 'restore_merge' | 'delete' | 'logout' | 'switch';

/**
 * 操作の結果の知らせ。
 * - linked_no_records：まとめる先がなく、つないだ（M6）
 * - restored：サインインして、記録をまとめた（M29）
 * - unfinished_delete：置いていた記録のアカウントに入り直したら、消すのが済んでいなかった（SD8 の (b)。文は U7）
 * - same_account：切り替えで入った先が、いまのアカウントと同じだった（U5。BR2.5。何も替えない）
 */
export type AccountNotice = 'none' | 'linked_no_records' | 'restored' | 'unfinished_delete' | 'same_account';

export type AccountOperation = {
  kind: AccountOperationKind;
  status: 'running' | 'succeeded' | 'failed';
  error?: AccountError;
  notice?: AccountNotice;
};

/** 送れていない記録（`nekoui.pending.v2` の 1 件）。持ち主がまだないときは ownerUserId が空 */
export type PendingRecord = NewRecord & {
  ownerUserId?: string;
  /** 自動の送り直しが続けて失敗した数。3 以上で「保存できていない」 */
  failures: number;
  /**
   * 仮の記録（B-10・0.3.1）：遊びが後ろに回ったとき、遊びが続くかもしれないので、先に端末に置いた記録。**送らない**
   * （サーバーは、先に入った行を残すので、短い記録が残ってしまう）。同じ clientId の本物（`saveRecord`）に置き換わるか、
   * 次の起動で印が外れて、本物として送られる。
   */
  draft?: true;
};

/** 遊びの記録を保存した結果（U8 が文を決める） */
export type SaveOutcome = 'sent' | 'kept' | 'failed' | 'discarded';
export type SaveResult = { clientId: string; outcome: SaveOutcome };

/** v0.2 からの引き継ぎの印（`nekoui.upgrade.v1`） */
export type UpgradeMarker = {
  status: 'started' | 'completed';
  completedAt?: number;
  fromVersion: '0.2';
  /** true の間、S0 に M12 を出す */
  showLegacyNotice: boolean;
  /** U3 の読み替えの結果（5 つ） */
  settingsResult: UpgradeOutcome['result'];
};

/** 読めなかった印が付き得る 4 つの種類（受ける値は、保存のキーの文字ではなく、この名前。GR14-a） */
export type StorageKind = 'state' | 'session' | 'records' | 'upgrade';

/** ログインの値の、最後の `read()` の結果（C-A7。SD1） */
export type LoginRestore = 'none' | 'decrypted' | 'discarded';
