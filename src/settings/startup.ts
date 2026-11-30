/**
 * 起動の設定と知らせの決め方（LC4。SD2・SD4）。純粋：保存に触れない・投げない・ログを出さない。
 * AppState（U7）は、LegacyUpgrade の結果（UpgradeOutcome）と loadSettings の結果（SettingsReadResult）を、そのまま渡す。
 * 読み直した結果だけから知らせを決めない（読み替えで直した知らせが消える・知らせなしの初めの値になる、のを防ぐ。R-09）。
 * 知らせなしの初めの値になるのは、表の行 1（v0.2 の保存もなく、新しい保存もない、初めて開いた起動）だけ。
 */
import type { DeviceSettings, SettingsReadResult, UpgradeOutcome } from './types';

export type StartupDecision = { settings: DeviceSettings; notice: boolean };

/** LegacyUpgrade が走らなかった起動（引き継ぎ済み）に、AppState が渡す定数 */
export const NO_LEGACY_OUTCOME: UpgradeOutcome = Object.freeze({ result: 'no_legacy', legacyRemoved: false });

/** 設定の分が終わったか（SD2）。failed・legacy_unreadable のときは、印を残さず、次の起動でもう一度読み替える */
export function isSettingsHandoverComplete(outcome: UpgradeOutcome): boolean {
  switch (outcome.result) {
    case 'no_legacy':
    case 'already_converted':
    case 'converted':
      return true;
    default:
      return false; // failed・legacy_unreadable・（型の約束に反する値）
  }
}

/** 表の行 10・11（legacy_unreadable）と、型の約束に反する入力の行き先 */
function decideLikeLegacyUnreadable(read: SettingsReadResult): StartupDecision {
  return read.status === 'fresh' ? { settings: read.settings, notice: true } : { settings: read.settings, notice: read.notice };
}

export function decideStartupSettings(outcome: UpgradeOutcome, read: SettingsReadResult): StartupDecision {
  switch (outcome.result) {
    case 'no_legacy':
      // 行 1〜4：初めて開いた（fresh）だけが、知らせなし。repaired・unreadable は知らせあり
      return { settings: read.settings, notice: read.status === 'repaired' || read.status === 'unreadable' ? true : read.notice };
    case 'already_converted':
      // 行 5・6：新しいキーがあったはずなのに見えない（fresh）は、知らせなしにしない
      return read.status === 'fresh' ? { settings: read.settings, notice: true } : { settings: read.settings, notice: read.notice };
    case 'converted':
      // 行 7：読み替えで直した知らせを、読み直しの ok で消さない。読み直した結果は見ない
      return outcome.readResult
        ? { settings: outcome.readResult.settings, notice: outcome.readResult.notice }
        : decideLikeLegacyUnreadable(read);
    case 'failed':
      // 行 8・9：書けなかったが、読み替えた値で遊べる。新しいキーがすでに読めたときは、保存が正しい元
      if (!outcome.readResult) return decideLikeLegacyUnreadable(read);
      return read.status === 'fresh' || read.status === 'unreadable'
        ? { settings: outcome.readResult.settings, notice: outcome.readResult.notice }
        : { settings: read.settings, notice: read.notice };
    case 'legacy_unreadable':
      // 行 10・11
      return decideLikeLegacyUnreadable(read);
    default:
      return decideLikeLegacyUnreadable(read);
  }
}
