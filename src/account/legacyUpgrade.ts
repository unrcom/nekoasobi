/**
 * U6 LegacyUpgrade（LC3。Step 24。SD15・BR11.1〜BR11.6・NFR5.16）：v0.2 からの引き継ぎ。AppState が、起動のいちばん初めに 1 回 `run()` を呼ぶ（WF1 の 1）。
 *
 * 順（BR11.2）：印（started）→ 設定（U3 の `upgradeFromV2`）→ ログイン（前のプロジェクトの「sb-…-auth-token」）→ v0.2 の記録（`discardLegacy`）→ 状態（`initForUpgrade`）→ 印（completed）。
 * どの手順も、もう一度走っても同じ結果。**起動のたびに走ってよい**（SD15：通信なし・端末の保存を数回使うだけ・回数の上限なし）。
 *
 * **印は、設定の分が終わったときだけ `completed` にする**（SD15。要件の Q2 の B〔書けなくても completed〕は使わない。U3 の SD2）：
 * `no_legacy`・`already_converted`・`converted`（U3 の `isSettingsHandoverComplete`）のとき、かつ、ログインの片付けと v0.2 の記録の片付けが済んだとき。
 * `failed`・`legacy_unreadable` のときは `started` のまま残し、次の起動でもう一度。
 * **`showLegacyNotice` は、印を初めて書くとき（started）に true で書き、やり直しでは書きかえない**（M12 が、2 回目以降に出ない。U3 のレビュー R-04）。
 * 閉じるのは `dismissLegacyNotice()`（S0 から進んだら、AppState が呼ぶ）だけ。
 *
 * **読めなかったキーには、全体の写しを書かない**（R-01）：印のキー（`nekoui.upgrade.v1`）を読めない（`failed`。2 回目の null・次の起動の null も）起動では、
 * 印を書かず（started も completed も）、設定の読み替えも片付けも走らせず、警告を 1 つ出して、U3 の `legacy_unreadable` と同じ扱いの結果を返す。
 * 印が付いた null が続く間（`suspect_lost`）は、飼い主の承認のある回復（`acknowledgeLoss('upgrade')`）まで、毎回この形（毎回走ってよい：印のキーを読むだけ）。
 *
 * ログインの片付け：「sb-…-auth-token」の形のキーのうち、**今のプロジェクトのものでないもの**だけを消す（BR11.4。サーバーには頼まない。今のプロジェクトのキーは消さない）。
 * v0.2 の記録（`nekoui.pending.v1`）は、読まず・送らずに消す（BR11.5）。投げない。時計・保存・ログは、渡されたものだけを使う。
 */
import { isSettingsHandoverComplete, NO_LEGACY_OUTCOME } from '../settings/startup';
import { LEGACY_SETTINGS_KEY_V1 } from '../settings/constants';
import type { PaddedStore } from '../settings/paddedStore';
import type { UpgradeOutcome } from '../settings/types';
import type { LegacyUpgradeResult, LegacyUpgradeService } from './accountTypes';
import type { AccountLogPort } from './logPort';
import type { ClockPort, StorageKeysPort } from './ports';
import { LEGACY_PENDING_KEY_V1, UPGRADE_KEY } from './policy';
import type { RecordSyncOwnerPort } from './recordSyncTypes';
import type { UpgradeMarker } from './types';

export type LegacyUpgradeDeps = {
  padded: PaddedStore;
  /** U3 の store の `upgradeFromV2`（AppState が作った 1 つ。自分で作らない。書き手を 1 本にする） */
  settings: { upgradeFromV2(): Promise<UpgradeOutcome> };
  /** v0.2 の記録を捨てる（`discardLegacy`） */
  records: Pick<RecordSyncOwnerPort, 'discardLegacy'>;
  /** BR11.6：保存に状態がなければ not_started で書いてもらう（状態を書くのは AccountService だけ） */
  account: { initForUpgrade(): Promise<void> };
  keys: StorageKeysPort;
  /** 今のプロジェクトのログインのキー（`sb-<今のプロジェクト>-auth-token`。消さない）。組み立てが、接続先から作る。なければ undefined（どの「sb-…-auth-token」も前のもの） */
  currentAuthKey?: string;
  clock: ClockPort;
  log: AccountLogPort;
};

/** v0.2 のログインの情報のキーの形（supabase-js の既定の置き場の名前） */
const LEGACY_AUTH_KEY = /^sb-.+-auth-token$/;

const SETTINGS_RESULTS: ReadonlySet<string> = new Set(['no_legacy', 'converted', 'already_converted', 'failed', 'legacy_unreadable']);

function decodeMarker(text: string): UpgradeMarker | undefined {
  try {
    const raw = JSON.parse(text) as Partial<UpgradeMarker> | null;
    if (!raw || typeof raw !== 'object') return undefined;
    if (raw.status !== 'started' && raw.status !== 'completed') return undefined;
    if (typeof raw.showLegacyNotice !== 'boolean') return undefined;
    if (typeof raw.settingsResult !== 'string' || !SETTINGS_RESULTS.has(raw.settingsResult)) return undefined;
    if (raw.completedAt !== undefined && typeof raw.completedAt !== 'number') return undefined;
    return { status: raw.status, completedAt: raw.completedAt, fromVersion: '0.2', showLegacyNotice: raw.showLegacyNotice, settingsResult: raw.settingsResult };
  } catch {
    return undefined; // 壊れている：印がないものとして読む（v0.2 の保存がなければ、何も起きない。あれば、もう一度引き継ぐ。どちらも同じ結果になる手順）
  }
}

const UNREADABLE_OUTCOME: UpgradeOutcome = Object.freeze({ result: 'legacy_unreadable', legacyRemoved: false });

export function createLegacyUpgrade(deps: LegacyUpgradeDeps): LegacyUpgradeService {
  const { padded, settings, records, account, keys, currentAuthKey, clock, log } = deps;
  let current: UpgradeMarker | undefined;

  /** 印のキーを読めない・書けない起動の答え：何も書かず、何も片付けず、設定は U3 の `legacy_unreadable` と同じ扱い（SD15） */
  const unreadable = (kind: string, detail?: string): LegacyUpgradeResult => {
    // 続く間は 1 つ（NFR11.4）：種類（どの形で読めないか）ごとに 1 回。理由の細かい違い（`storage_failed`・`unreadable_this_launch`）は、種類にしない
    log.emitWhileFailing('upgrade_unreadable', kind, { reason: detail ?? kind });
    return { completed: false, showLegacyNotice: false, settingsResult: 'legacy_unreadable', outcome: UNREADABLE_OUTCOME };
  };

  const writeMarker = async (marker: UpgradeMarker): Promise<boolean> => {
    const result = await padded.write(UPGRADE_KEY, JSON.stringify(marker));
    if (result.status !== 'ok') {
      log.emitWhileFailing('upgrade_step_failed', 'marker', { reason: 'marker_write', outcome: result.status === 'failed' ? result.cause : result.reason });
      return false;
    }
    current = marker;
    return true;
  };

  const legacyAuthKeys = (all: readonly string[]): string[] => all.filter((key) => LEGACY_AUTH_KEY.test(key) && key !== currentAuthKey);

  /** ログインの情報（前のプロジェクト）を、端末から消す（BR11.4）。1 つでも消せなければ false（印を完了にせず、次の起動でもう一度） */
  const removeLegacyLogin = async (all: readonly string[]): Promise<boolean> => {
    let ok = true;
    for (const key of legacyAuthKeys(all)) {
      const removed = await padded.remove(key);
      if (removed.status !== 'ok') {
        ok = false;
        log.emitWhileFailing('upgrade_step_failed', 'login', { reason: 'login_remove', outcome: removed.status === 'failed' ? removed.cause : removed.reason });
      }
    }
    return ok;
  };

  const listKeys = async (): Promise<readonly string[] | undefined> => {
    try {
      return await keys.getAllKeys();
    } catch {
      return undefined;
    }
  };

  const settingsOutcome = async (): Promise<UpgradeOutcome> => {
    try {
      return await settings.upgradeFromV2();
    } catch {
      return UNREADABLE_OUTCOME; // 投げたら、読めなかったのと同じ（BR11.3 の violation）
    }
  };

  return {
    async run() {
      try {
        const stored = await padded.read(UPGRADE_KEY);
        if (stored.status === 'failed') return unreadable('marker_read', stored.reason); // 印を読めない（`suspect_lost` を含む）：何も書かない
        log.clearFailing('upgrade_unreadable');
        const existing = stored.value === null ? undefined : decodeMarker(stored.value);
        current = existing;

        // BR11.1：completed なら何もしない。設定の分は、U3 の定数を返す（読み替えを走らせない）
        if (existing?.status === 'completed') {
          return { completed: true, showLegacyNotice: existing.showLegacyNotice, settingsResult: existing.settingsResult, outcome: NO_LEGACY_OUTCOME };
        }

        const all = await listKeys();
        if (all === undefined) return unreadable('keys_unreadable'); // 保存のキーを読めない：引き継がずに、次の起動でまた見る

        let marker = existing;
        if (!marker) {
          const legacyPresent =
            all.includes(LEGACY_SETTINGS_KEY_V1) || all.includes(LEGACY_PENDING_KEY_V1) || legacyAuthKeys(all).length > 0;
          if (!legacyPresent) {
            // 新しく入れた端末：何もしない。印も書かない（BR11.1）
            return { completed: false, showLegacyNotice: false, settingsResult: 'no_legacy', outcome: NO_LEGACY_OUTCOME };
          }
          // 印を started で、先に書く。v0.2 のキーを全部消したあと、completed にする前に閉じられても、次に開いたとき続きができる（M12 も出る）
          const started: UpgradeMarker = { status: 'started', fromVersion: '0.2', showLegacyNotice: true, settingsResult: 'legacy_unreadable' };
          if (!(await writeMarker(started))) return unreadable('marker_write');
          marker = started;
        }

        // 1. 設定（U3）。結果が何でも次へ進む。完了の数え方は、あとで
        const outcome = await settingsOutcome();
        // 2. ログイン（前のプロジェクト）。3. v0.2 の記録。どちらも、何度走っても同じ結果。投げない
        const loginDone = await removeLegacyLogin(all);
        let recordsDone = false;
        try {
          recordsDone = (await records.discardLegacy()).ok;
        } catch {
          recordsDone = false;
        }
        if (!recordsDone) log.emitWhileFailing('upgrade_step_failed', 'records', { reason: 'legacy_records' });

        const complete = isSettingsHandoverComplete(outcome) && loginDone && recordsDone;
        if (complete) {
          await account.initForUpgrade(); // 状態がなければ not_started（BR11.6）
          const done: UpgradeMarker = { ...marker, status: 'completed', completedAt: clock.now(), settingsResult: outcome.result };
          if (await writeMarker(done)) {
            log.clearFailing('upgrade_step_failed');
            return { completed: true, showLegacyNotice: done.showLegacyNotice, settingsResult: outcome.result, outcome };
          }
          // 印を書けなかった：次の起動でもう一度（済んだ手順は何もしないで終わる）
          return { completed: false, showLegacyNotice: marker.showLegacyNotice, settingsResult: outcome.result, outcome };
        }
        // 設定の分が終わっていない・片付けが終わっていない：started のまま。`showLegacyNotice` は書きかえず、結果だけ変える
        await writeMarker({ ...marker, status: 'started', settingsResult: outcome.result });
        return { completed: false, showLegacyNotice: marker.showLegacyNotice, settingsResult: outcome.result, outcome };
      } catch (e) {
        log.emit('operation_failed', { reason: 'legacy_upgrade', cause: e instanceof Error ? e.name : typeof e });
        return unreadable('threw');
      }
    },

    /** S0 から進んだら、M12 を閉じる（AppState の頼み）。印がなければ、何もしない。読めなければ、何も書かない */
    async dismissLegacyNotice() {
      try {
        const stored = await padded.read(UPGRADE_KEY);
        if (stored.status === 'failed' || stored.value === null) return;
        const marker = decodeMarker(stored.value);
        if (!marker || !marker.showLegacyNotice) return;
        await writeMarker({ ...marker, showLegacyNotice: false });
      } catch {
        log.emit('operation_failed', { reason: 'dismiss_legacy_notice' });
      }
    },

    marker: () => current,
  };
}
