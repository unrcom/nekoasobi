/**
 * U3 端末の設定：持つものの型（`entities.md` の yaml のとおり）。
 * 画面のないコード。種類の一覧（PreyCatalog）は、id・初めの間・初めのばらつきだけを読む（LC1）。
 */
import type { ABSENT_END_OPTIONS, BACKGROUND_OPTIONS, BORED_OPTIONS } from './constants';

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
};

export type DeviceSettings = {
  preySetups: readonly PreySetup[];
  playPreferences: PlayPreferences;
};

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
  | 'unknown_kind';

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

/** 設定を変える 8 つの変更（BR2〜BR5・BR13） */
export type Change =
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
