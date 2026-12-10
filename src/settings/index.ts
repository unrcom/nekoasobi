/**
 * U3 端末の設定（画面のないコード）の外への約束。
 * 決まりの関数（純粋）：defaults・check・apply・resetKind・scaleDownTo50・decideStartupSettings
 * 保存の関数：createSettingsStore が返す loadSettings・saveSettings・upgradeFromV2・resetDeviceSettings
 * 共有の包み：createPaddedStore・padText（U6 も使う）
 *
 * v0.4.0 U1「設定の土台」で足した入り口（U2・U3・U4 が使う）：
 *   獲物の順番（DeviceSettings.preyOrder。0〜14 段・並びの順に意味がある・空も有効）
 *     U3（順番の画面）：check / apply の段の操作 7 つ（addStep・removeStep・moveStepUp・moveStepDown・setStepKind・stepStepCount・setStepSeconds）。
 *       押せない理由は step_full・step_not_found・at_edge・unknown_kind・invalid_value の 5 つだけ。押せないとき apply は同じ参照を返す。
 *       ホームの「ネコを遊ばせる」は canStartPlay で押せるかを聞く
 *     U4（遊びの画面）：遊びを始める時に 1 回だけ toPlaySequence を呼び、写し（段の並び。保存しない）を世界へ渡す
 *     U2（順番の動き）：写し（PlaySequence.steps）を読む。どの段から始めるかは決めていない（毎回、位置 0 から数える）
 *   カメラの ON / OFF（PlayPreferences.cameraOn。初め OFF）：check / apply の setCameraOn
 *   回数と印（DeviceSettings.cameraInvitation。端末に 1 つ）：check / apply の addPlayCount（上限 99,999 は at_max）・setLegacyMark（legacy か new だけ）。
 *     足す時・付ける時・見分け方・「この遊びでカメラを使うか」は U4 が決める（U1 は決めない）
 *   古い決まり（toggleSelected・stepCount・applyPreset・合計 totalOf・toPlayInput）は、U4 が消した（BR9.1）。
 * v0.4.0 U10「獲物の音」で足した入り口：
 *   音の選び（PreySetup.soundId。一覧の id か `none`。項目がない 0.3.1 までの保存は、初めの音として、知らせなしで読む）：check / apply の setSound（理由 unknown_sound）、
 *     resetKind は音も初めの音に戻す。音の id の並び（SOUND_IDS）と「音なし」（NO_SOUND）は soundIds.ts（音のファイルを持たない定数）。音のファイルを持つ表は src/prey/sounds.ts
 *   遊びを始める時の選びの写し：soundChoicesOf（toPlaySequence と同じ時に 1 回呼ぶ。保存しない）
 *   古い項目（PreySetup.selected・count）は、0.3.1 までの保存を新しい形に読み替える道（reader・legacy・orderFromSetups）のために残る。
 *   順番がある保存では、読んでも順番に使わない（BR7.5）
 *   読み手の中だけで使う関数（readOrder・orderFromSetups・readInvitation・toStoredInvitation）は、ここから出さない。
 *   保存の道（整えてから書く）を通らずに呼ばれないようにするため。試験は order.ts・invitation.ts から直接 import する
 */
export * from './constants';
export { scaleDownTo50, splitEvenly } from './countMath';
export { defaultPlayPreferences, defaultPreySetup, defaults } from './defaults';
export { defaultCameraInvitation } from './invitation';
export { createAsyncStorageAdapter } from './keyValueStorage';
export type { KeyValueStorage } from './keyValueStorage';
export { createLogPort } from './logPort';
export { canStartPlay, defaultPreyOrder, defaultPreyStep, snapStepSeconds, toPlaySequence } from './order';
export type { LogPort, LogSink } from './logPort';
export { createPaddedStore, padText } from './paddedStore';
export type { PaddedStore } from './paddedStore';
export { apply, check, resetKind } from './rules';
export { isListedSoundId, isSoundChoice, NO_SOUND, SOUND_IDS, soundChoicesOf } from './soundIds';
export type { SoundId } from './soundIds';
export { decideStartupSettings, isSettingsHandoverComplete, NO_LEGACY_OUTCOME } from './startup';
export { createSettingsStore } from './store';
export type { CreateSettingsStoreOptions, SettingsStore } from './store';
export type * from './types';
