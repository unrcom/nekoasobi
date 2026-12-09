/**
 * U3 端末の設定：持つものの型（`entities.md` の yaml のとおり）。
 * 画面のないコード。種類の一覧（PreyCatalog）は、id・初めの間・初めのばらつきだけを読む（LC1）。
 */
import type { ABSENT_END_OPTIONS, BACKGROUND_OPTIONS, BORED_OPTIONS, LEGACY_MARKS } from './constants';

/** PreyCatalog から U3 が読む情報（名前の変更に影響されないよう、id で扱う） */
export type CatalogKind = {
  id: string;
  defaultIntervalSec: number;
  defaultSpreadSec: number;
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
  | 'last_one'
  | 'total_over'
  | 'at_min'
  | 'at_max'
  | 'total_full'
  | 'interval_zero'
  | 'invalid_value'
  | 'unknown_kind'
  // 順番の段の操作で足した理由（BR1.7）。回数の上限は今の at_max を使う
  | 'step_full'
  | 'step_not_found'
  | 'at_edge';

export type ChangeCheck = { allowed: boolean; reason: ChangeReason };

export type CountPresetId = 'v0' | 'each6' | 'each10';
export type CountPreset = { id: CountPresetId };

/** 遊びを始めるときに世界へ渡す、選んだ獲物 1 種類の出し方（U1 の PreySpawnSpec と同じ形） */
export type PlayInputItem = {
  kindId: string;
  count: number;
  intervalSec: number;
  spreadSec: number;
  sizeScale: number;
  speedScale: number;
};
export type PlayInput = { items: readonly PlayInputItem[] };

/** 設定を変える変更。最初の 8 つは今の物（BR2〜BR5・BR13）。順番の段の 7 つ・カメラ・回数・印は U1 で足した物（BR1.7・BR5.3・BR5.4・BR6.1） */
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
  | { type: 'toggleSelected'; kindId: string }
  | { type: 'stepCount'; kindId: string; delta: 1 | -1 }
  | { type: 'setInterval'; kindId: string; value: number }
  | { type: 'setSpread'; kindId: string; value: number }
  | { type: 'setSize'; kindId: string; value: number }
  | { type: 'setSpeed'; kindId: string; value: number }
  | { type: 'stepPlayCap'; delta: 1 | -1 }
  | { type: 'setPlayChoice'; field: 'absentEndSeconds' | 'boredSeconds' | 'soundOn' | 'background'; value: unknown };

/** 同じ割合で減らした結果（SD11）。overflowTrimmed は、1 匹に上げた分で 50 を超え BR6.4 で減らしたとき true */
export type ScaleDownResult = { settings: DeviceSettings; overflowTrimmed: boolean };
