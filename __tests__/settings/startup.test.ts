/**
 * 起動の設定と知らせの決め方（LC4。SD2・SD4。T02）。結果 5 × 読んだ状態 4 の 20 通りを、表のとおりに確かめる。
 */
import { defaults } from '../../src/settings/defaults';
import { decideStartupSettings, isSettingsHandoverComplete, NO_LEGACY_OUTCOME } from '../../src/settings/startup';
import type { DeviceSettings, ReadStatus, SettingsReadResult, UpgradeOutcome, UpgradeResult } from '../../src/settings/types';
import { TEST_CATALOG } from '../helpers/settingsHarness';

/** どの設定かを見分けるため、string の数だけを変えた設定を作る */
function tagged(count: number): DeviceSettings {
  const base = defaults(TEST_CATALOG);
  return { ...base, preySetups: base.preySetups.map((s, i) => (i === 0 ? { ...s, count } : s)) };
}

function readOf(status: ReadStatus, count: number): SettingsReadResult {
  return { status, settings: tagged(count), notice: status === 'repaired' || status === 'unreadable', repairedParts: [] };
}

const STATUSES: ReadStatus[] = ['fresh', 'ok', 'repaired', 'unreadable'];
const RESULTS: UpgradeResult[] = ['no_legacy', 'already_converted', 'converted', 'failed', 'legacy_unreadable'];

function outcomeOf(result: UpgradeResult, readResult?: SettingsReadResult): UpgradeOutcome {
  return readResult ? { result, readResult, legacyRemoved: false } : { result, legacyRemoved: false };
}

/** SD4 の表（行 1〜11）をそのまま写した答え */
function expected(result: UpgradeResult, outcomeRead: SettingsReadResult, read: SettingsReadResult): { settings: DeviceSettings; notice: boolean } {
  switch (result) {
    case 'no_legacy':
      return { settings: read.settings, notice: read.status === 'repaired' || read.status === 'unreadable' };
    case 'already_converted':
      return { settings: read.settings, notice: read.status === 'fresh' ? true : read.notice };
    case 'converted':
      return { settings: outcomeRead.settings, notice: outcomeRead.notice };
    case 'failed':
      return read.status === 'fresh' || read.status === 'unreadable'
        ? { settings: outcomeRead.settings, notice: outcomeRead.notice }
        : { settings: read.settings, notice: read.notice };
    default:
      return { settings: read.settings, notice: read.status === 'fresh' ? true : read.notice };
  }
}

describe('U3 起動の設定と知らせ（decideStartupSettings。SD4）', () => {
  it('U3-T02: 結果 5 × 読んだ状態 4 の 20 通りが、SD4 の表のとおり', () => {
    let count = 0;
    for (const result of RESULTS) {
      for (const status of STATUSES) {
        for (const outcomeNotice of [false, true]) {
          const outcomeRead: SettingsReadResult = { status: 'repaired', settings: tagged(30), notice: outcomeNotice, repairedParts: [] };
          const read = readOf(status, 40);
          const usesReadResult = result === 'converted' || result === 'failed';
          const decided = decideStartupSettings(outcomeOf(result, usesReadResult ? outcomeRead : undefined), read);
          expect(decided).toEqual(expected(result, outcomeRead, read));
        }
        count += 1;
      }
    }
    expect(count).toBe(20);
  });

  it('U3-T02: 知らせなしの初めの値になるのは、行 1（no_legacy・fresh）だけ。ほかの 19 通りで、初めの値が知らせなしで返ることはない', () => {
    const noticeFreeDefaults: string[] = [];
    for (const result of RESULTS) {
      for (const status of STATUSES) {
        const outcomeRead: SettingsReadResult = { status: 'ok', settings: tagged(30), notice: false, repairedParts: [] };
        // 保存があった（ok・repaired）ときは、保存の中身（初めの値と違う設定）。保存がない・読めなかったときだけ、初めの値
        const stored = status === 'ok' || status === 'repaired';
        const read: SettingsReadResult = {
          status,
          settings: stored ? tagged(44) : defaults(TEST_CATALOG),
          notice: status === 'repaired' || status === 'unreadable',
          repairedParts: [],
        };
        const usesReadResult = result === 'converted' || result === 'failed';
        const decided = decideStartupSettings(outcomeOf(result, usesReadResult ? outcomeRead : undefined), read);
        if (!decided.notice && JSON.stringify(decided.settings) === JSON.stringify(defaults(TEST_CATALOG))) noticeFreeDefaults.push(`${result}/${status}`);
      }
    }
    expect(noticeFreeDefaults).toEqual(['no_legacy/fresh']);
  });

  it('U3-T02: (P1) converted のとき、答えは読んだ結果によらない（読み替えで直した知らせを、読み直しの ok で消さない）', () => {
    const outcome = outcomeOf('converted', { status: 'repaired', settings: tagged(33), notice: true, repairedParts: ['mouse.count'] });
    const answers = STATUSES.map((status) => decideStartupSettings(outcome, readOf(status, 44)));
    for (const a of answers) expect(a).toEqual({ settings: tagged(33), notice: true });
  });

  it('U3-T02: (P2) failed で、読んだ結果が fresh か unreadable のとき、settings は読み替えた設定', () => {
    const outcome = outcomeOf('failed', { status: 'ok', settings: tagged(21), notice: false, repairedParts: [] });
    expect(decideStartupSettings(outcome, readOf('fresh', 50)).settings).toEqual(tagged(21));
    expect(decideStartupSettings(outcome, readOf('unreadable', 50)).settings).toEqual(tagged(21));
    expect(decideStartupSettings(outcome, readOf('ok', 50)).settings).toEqual(tagged(50)); // 保存があれば、保存が正しい元（行 9）
  });

  it('U3-T02: (P3) legacy_unreadable で、読んだ結果が fresh のとき、notice は true（知らせなしの初めの値にしない）', () => {
    expect(decideStartupSettings(outcomeOf('legacy_unreadable'), readOf('fresh', 1)).notice).toBe(true);
    expect(decideStartupSettings(NO_LEGACY_OUTCOME, readOf('fresh', 1)).notice).toBe(false);
  });

  it('U3-T02: 型の約束に反する入力（converted・failed なのに readResult がない・知らない結果）でも、投げず、知らせを残す', () => {
    for (const result of ['converted', 'failed'] as const) {
      const decided = decideStartupSettings(outcomeOf(result), readOf('fresh', 7));
      expect(decided.notice).toBe(true);
      expect(decided.settings).toEqual(tagged(7));
    }
    const odd = decideStartupSettings({ result: 'bogus' as never, legacyRemoved: false }, readOf('fresh', 7));
    expect(odd.notice).toBe(true);
  });

  it('U3-T02: 純粋：入力を書きかえず、同じ入力からいつも同じ答えを返す', () => {
    const outcome = outcomeOf('failed', { status: 'repaired', settings: tagged(12), notice: true, repairedParts: ['a'] });
    const read = readOf('unreadable', 9);
    const frozen = JSON.stringify([outcome, read]);
    const a = decideStartupSettings(outcome, read);
    const b = decideStartupSettings(outcome, read);
    expect(a).toEqual(b);
    expect(JSON.stringify([outcome, read])).toBe(frozen);
  });
});

describe('U3 設定の分が終わったか（isSettingsHandoverComplete。SD2）', () => {
  it('U3-T02: no_legacy・already_converted・converted は true。failed・legacy_unreadable は false（印を残さず、次の起動でもう一度）', () => {
    const answers = Object.fromEntries(RESULTS.map((r) => [r, isSettingsHandoverComplete(outcomeOf(r))]));
    expect(answers).toEqual({ no_legacy: true, already_converted: true, converted: true, failed: false, legacy_unreadable: false });
  });

  it('U3-T02: NO_LEGACY_OUTCOME は no_legacy で、書きかえられない', () => {
    expect(NO_LEGACY_OUTCOME.result).toBe('no_legacy');
    expect(Object.isFrozen(NO_LEGACY_OUTCOME)).toBe(true);
    expect(isSettingsHandoverComplete(NO_LEGACY_OUTCOME)).toBe(true);
  });

  it('U3-T02: 知らない結果は、終わりに数えない（false）', () => {
    expect(isSettingsHandoverComplete({ result: 'bogus' as never, legacyRemoved: false })).toBe(false);
  });
});
