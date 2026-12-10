/**
 * U3 端末の設定：持つものの型（`entities.md` の yaml のとおり）。
 * 画面のないコード。種類の一覧（PreyCatalog）は、id・初めの間・初めのばらつき・初めの音の id（0.4.0 U10）だけを読む（LC1）。
 */
import type { ABSENT_END_OPTIONS, BACKGROUND_OPTIONS, BORED_OPTIONS, LEGACY_MARKS } from './constants';

/** PreyCatalog から U3 が読む情報（名前の変更に影響されないよう、id で扱う） */
export type CatalogKind = {
  id: string;
  defaultIntervalSec: number;
  defaultSpreadSec: number;
  /** 0.4.0 U10：その種類の、初めの音の id（BR2.2）。音のファイルは持たない。一覧の id（`soundIds.ts`）のどれか */
  defaultSoundId: string;
};
export type Catalog = readonly CatalogKind[];

export type PreySetup = {
  kindId: string;
  selected: boolean;
  count: number;
  intervalSec: number;
  spreadSec: number;
  sizeScale: number;
  speedScale: number;
  /** 0.4.0 U10：その種類の主な音の選び（BR3.1）。一覧の id か、「音なし」（`none`）。0.3.1 までの保存には、この項目がない（初めの音として読む。BR3.2） */
  soundId: string;
};

export type AbsentEndSeconds = (typeof ABSENT_END_OPTIONS)[number];
export type BoredSeconds = (typeof BORED_OPTIONS)[number];
export type Background = (typeof BACKGROUND_OPTIONS)[number];
export type PlayCapMinutes = number | 'unlimited';

export type PlayPreferences = {
  playCapMinutes: PlayCapMinutes;
  absentEndSeconds: AbsentEndSeconds;
  boredSeconds: BoredSeconds;
  soundOn: boolean;
  background: Background;
  /** カメラの ON / OFF（BR6.1。初めは OFF）。「この遊びでカメラを使うか」は、これだけでは決まらない（BR6.2。U4 が決める） */
  cameraOn: boolean;
};

/** 獲物の順番の 1 段（BR1.4）。位置は持たない（並びの順から出す。BR1.3） */
export type PreyStep = {
  kindId: string;
  /** 匹数：1〜5 の整数 */
  count: number;
  /** 見せる時間（秒）：5〜120・5 秒刻み */
  displaySeconds: number;
};

/** 「0.3.1 でカメラを使っていた人」の印（BR5.2）。unmarked ＝まだ決めていない */
export type LegacyMark = (typeof LEGACY_MARKS)[number];

/** カメラの案内の決めの材料のうち、保存する物（BR5.x）。端末に 1 つ。保存の名前は playCount・legacyMark（`entities.md`） */
export type CameraInvitationState = {
  /** 遊んだ回数：0〜99,999 の整数 */
  playCount: number;
  legacyCameraUserMark: LegacyMark;
};

export type DeviceSettings = {
  /** 種類ごとの設定（カタログの全種類に 1 つずつ。`selected`・`count` はつなぎの期間だけ残る古い項目。BR8.1） */
  preySetups: readonly PreySetup[];
  /** 獲物の順番（0〜14 段。並びの順に意味がある。空も有効。BR1.1・BR4.4） */
  preyOrder: readonly PreyStep[];
  playPreferences: PlayPreferences;
  cameraInvitation: CameraInvitationState;
};

/** 遊びを始める時に世界へ渡す、順番の 1 段の写し（BR3.1）。段の 3 つの値と、その種類の 4 つの設定 */
export type PlayStep = {
  /** 写しの中の位置（0 から。段の並びの順） */
  position: number;
  kindId: string;
  count: number;
  displaySeconds: number;
  intervalSec: number;
  spreadSec: number;
  sizeScale: number;
  speedScale: number;
};

/** 遊びを始める時の 1 回の値。保存しない（BR3.2） */
export type PlaySequence = { steps: readonly PlayStep[] };

/**
 * 遊びを始める時の、種類ごとの音の選びの写し（0.4.0 U10。BR4.1。種類の id → 音の id か `none`）。保存しない。
 * 遊びの間は、同じ物を鳴らす部品に渡す（変えない）。
 */
export type PlaySoundChoices = ReadonlyMap<string, string>;

/** 遊びを始められるかの答え（BR1.6） */
export type StartCheck = { canStart: boolean; reason: 'none' | 'order_empty' };

export type ReadStatus = 'fresh' | 'ok' | 'repaired' | 'unreadable';

export type SettingsReadResult = {
  status: ReadStatus;
  settings: DeviceSettings;
  notice: boolean;
  /** 直した所の名前（例 "mouse.intervalSec"）。ログに使い、画面には出さない */
  repairedParts: readonly string[];
};

export type UpgradeResult = 'no_legacy' | 'converted' | 'already_converted' | 'failed' | 'legacy_unreadable';

export type UpgradeOutcome = {
  result: UpgradeResult;
  /** converted と failed のときだけある */
  readResult?: SettingsReadResult;
  /** converted のときだけ意味がある（ほかは false） */
  legacyRemoved: boolean;
};

export type SaveOutcome = {
  ok: boolean;
  /** ok が false のとき、最後に書けた設定（まだ書けていなければなし）。ok が true のときは書いた設定 */
  lastSaved?: DeviceSettings;
  error?: string;
};

export type ChangeReason =
  | 'none'
  | 'at_min'
  | 'at_max'
  | 'interval_zero'
  | 'invalid_value'
  | 'unknown_kind'
  // 0.4.0 U10：音を変える操作（setSound）で、一覧にも「音なし」にもない値が来た（BR3.3）
  | 'unknown_sound'
  // 順番の段の操作で足した理由（BR1.7）。回数の上限は今の at_max を使う
  | 'step_full'
  | 'step_not_found'
  | 'at_edge';

export type ChangeCheck = { allowed: boolean; reason: ChangeReason };

/** 設定を変える変更。種類ごとの設定・遊びの設定は今の物（BR4・BR5・BR13）。順番の段の 7 つ・カメラ・回数・印は U1 で足した物（BR1.7・BR5.3・BR5.4・BR6.1）。古い「✓」と数の変更は、U4 が消した */
export type Change =
  // 順番の段の操作（位置で段を指す。BR1.3）
  | { type: 'addStep'; kindId: string }
  | { type: 'removeStep'; position: number }
  | { type: 'moveStepUp'; position: number }
  | { type: 'moveStepDown'; position: number }
  | { type: 'setStepKind'; position: number; kindId: string }
  | { type: 'stepStepCount'; position: number; delta: 1 | -1 }
  | { type: 'setStepSeconds'; position: number; value: number }
  // カメラ・回数・印（BR5・BR6）
  | { type: 'setCameraOn'; value: unknown }
  | { type: 'addPlayCount' }
  | { type: 'setLegacyMark'; value: LegacyMark }
  | { type: 'setInterval'; kindId: string; value: number }
  | { type: 'setSpread'; kindId: string; value: number }
  | { type: 'setSize'; kindId: string; value: number }
  | { type: 'setSpeed'; kindId: string; value: number }
  // 0.4.0 U10：種類の主な音を選ぶ（BR3.3）。値は一覧の id か `none`。ほかは受けない（理由 unknown_sound）
  | { type: 'setSound'; kindId: string; value: unknown }
  | { type: 'stepPlayCap'; delta: 1 | -1 }
  | { type: 'setPlayChoice'; field: 'absentEndSeconds' | 'boredSeconds' | 'soundOn' | 'background'; value: unknown };

/** 同じ割合で減らした結果（SD11）。overflowTrimmed は、1 匹に上げた分で 50 を超え BR6.4 で減らしたとき true */
export type ScaleDownResult = { settings: DeviceSettings; overflowTrimmed: boolean };
