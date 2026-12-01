/**
 * U6 LegacyUpgrade（`src/account/legacyUpgrade.ts`。Step 24。SD15・BR11.1〜BR11.6・NFR5.16）：UT-37・UT-43f・HO1-R04。
 * 保存は U3 の iOS の写し。RecordSync（`discardLegacy`）・AccountService（`initForUpgrade`）は本物。U3 の `upgradeFromV2` は、結果を作れる偽物（U3 の中身は U3 のテスト）。
 * v0.2 の保存（設定・記録・前のプロジェクトのログイン）は、直接、保存に置く。保存のキーの一覧は、偽の保存のディスクの表から作る。
 * 本物の端末の保存では未確認（Build and Test）。
 */
import { LEGACY_SETTINGS_KEY_V1 } from '../../src/settings/constants';
import { isSettingsHandoverComplete, NO_LEGACY_OUTCOME } from '../../src/settings/startup';
import type { UpgradeOutcome } from '../../src/settings/types';
import { createLegacyUpgrade } from '../../src/account/legacyUpgrade';
import { createAccountLogPort } from '../../src/account/logPort';
import { ACCOUNT_KEY, LEGACY_PENDING_KEY_V1, UPGRADE_KEY } from '../../src/account/policy';
import { NOW, createAccountHarness, reopen } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import type { IosLikeStorage } from '../helpers/iosLikeStorage';

const OLD_LOGIN = 'sb-oldprojectref-auth-token';
const OLD_LOGIN_2 = 'sb-anotherold-auth-token';
const CURRENT_LOGIN = 'sb-currentref-auth-token';
const OTHER_KEYS = ['sb-oldprojectref-auth-token-code-verifier', 'nekoui.settings.v2', 'nekoui.debugFlags.v1'];

const outcome = (result: UpgradeOutcome['result']): UpgradeOutcome => ({ result, legacyRemoved: result === 'converted' });
const unreadable = (...keys: string[]) => (storage: IosLikeStorage) => keys.forEach((key) => storage.faults.unreadableFiles.add(key));
const marker = (h: AccountHarness) => JSON.parse(h.storage.disk.file(UPGRADE_KEY) as string);
const hasKey = (h: AccountHarness, key: string) => key in h.storage.disk.manifest();
const LONG = (tag: string) => `${tag}:`.padEnd(1500, 'x');

/** v0.2 の保存を置く（設定・記録・前のプロジェクトのログイン 2 つ・今のプロジェクトのログイン・そのほかのキー） */
async function plantLegacy(h: AccountHarness, parts: { settings?: boolean; pending?: boolean; login?: boolean } = { settings: true, pending: true, login: true }) {
  if (parts.settings) await h.storage.setItem(LEGACY_SETTINGS_KEY_V1, LONG('settings-v1'));
  if (parts.pending) await h.storage.setItem(LEGACY_PENDING_KEY_V1, LONG('pending-v1'));
  if (parts.login) {
    await h.storage.setItem(OLD_LOGIN, LONG('login-old'));
    await h.storage.setItem(OLD_LOGIN_2, LONG('login-old-2'));
  }
  await h.storage.setItem(CURRENT_LOGIN, LONG('login-current'));
  for (const key of OTHER_KEYS) await h.storage.setItem(key, LONG(key));
}

type Wired = {
  upgrade: ReturnType<typeof createLegacyUpgrade>;
  settings: { upgradeFromV2: jest.Mock<Promise<UpgradeOutcome>, []> };
  lines: string[];
  h: AccountHarness;
};

/** LegacyUpgrade を、この端末の保存・RecordSync・AccountService につなぐ */
function wire(h: AccountHarness, result: () => UpgradeOutcome | Promise<UpgradeOutcome> = () => outcome('converted'), options: { keys?: () => Promise<readonly string[]> } = {}): Wired {
  const lines: string[] = [];
  const settings = { upgradeFromV2: jest.fn(async () => result()) };
  const upgrade = createLegacyUpgrade({
    padded: h.padded,
    settings,
    records: h.records,
    account: h.account,
    keys: { getAllKeys: options.keys ?? (async () => Object.keys(h.storage.disk.manifest())) },
    currentAuthKey: CURRENT_LOGIN,
    clock: h.clock,
    log: createAccountLogPort((line) => lines.push(line), () => h.clock.t),
  });
  return { upgrade, settings, lines, h };
}

describe('U6 UT-37 v0.2 からの引き継ぎ（SD15・BR11.x）', () => {
  it.each([
    ['no_legacy', true],
    ['already_converted', true],
    ['converted', true],
    ['failed', false],
    ['legacy_unreadable', false],
  ] as const)('U6-UT-37: U3 の結果「%s」：印の付き方（completed か started のまま）が決まりどおり。結果の `outcome` は U3 のものそのまま', async (result, completes) => {
    const h = createAccountHarness({ time: NOW });
    await plantLegacy(h);
    const { upgrade, settings } = wire(h, () => outcome(result));
    const out = await upgrade.run();
    expect(settings.upgradeFromV2).toHaveBeenCalledTimes(1);
    expect(out.completed).toBe(completes);
    expect(out.settingsResult).toBe(result);
    expect(out.outcome).toEqual(outcome(result));
    expect(out.showLegacyNotice).toBe(true);
    expect(marker(h)).toMatchObject({ status: completes ? 'completed' : 'started', fromVersion: '0.2', showLegacyNotice: true, settingsResult: result });
    expect(isSettingsHandoverComplete(outcome(result))).toBe(completes); // U3 の数え方と同じ
    if (completes) expect(marker(h).completedAt).toBe(NOW);
    else expect(marker(h).completedAt).toBeUndefined();
  });

  it('U6-UT-37: 型の確かめ：U3 の 5 つの結果を、取りこぼさず受けている（結果が増えると、ここが型の誤りになる）', () => {
    const describeResult = (result: UpgradeOutcome['result']): string => {
      switch (result) {
        case 'no_legacy':
        case 'converted':
        case 'already_converted':
          return 'done';
        case 'failed':
        case 'legacy_unreadable':
          return 'retry';
        default: {
          const unreachable: never = result;
          return unreachable;
        }
      }
    };
    expect(['no_legacy', 'converted', 'already_converted', 'failed', 'legacy_unreadable'].map((r) => describeResult(r as UpgradeOutcome['result']))).toEqual([
      'done',
      'done',
      'done',
      'retry',
      'retry',
    ]);
  });

  it('U6-UT-37: 印が completed の起動では、設定の読み替えを走らせず、NO_LEGACY_OUTCOME を返す。印は変わらない。片付けも走らない', async () => {
    const h = createAccountHarness({ time: NOW });
    await plantLegacy(h);
    await wire(h).upgrade.run();
    const before = h.storage.disk.file(UPGRADE_KEY);
    const next = reopen(h);
    await plantLegacy(next, { login: true }); // 前のログインがまた現れても、completed の起動では触らない
    const again = wire(next);
    const out = await again.upgrade.run();
    expect(again.settings.upgradeFromV2).not.toHaveBeenCalled();
    expect(out).toMatchObject({ completed: true, showLegacyNotice: true, settingsResult: 'converted' });
    expect(out.outcome).toBe(NO_LEGACY_OUTCOME);
    expect(next.storage.disk.file(UPGRADE_KEY)).toBe(before);
    expect(hasKey(next, OLD_LOGIN)).toBe(true);
  });

  it('U6-UT-37: 新しく入れた端末（v0.2 の保存がない）：何もしない。印も書かず、設定の読み替えも走らせない', async () => {
    const h = createAccountHarness({ time: NOW });
    await h.storage.setItem(CURRENT_LOGIN, LONG('login-current')); // 今のプロジェクトのログインだけ
    const { upgrade, settings } = wire(h);
    const out = await upgrade.run();
    expect(out).toMatchObject({ completed: false, showLegacyNotice: false, settingsResult: 'no_legacy' });
    expect(out.outcome).toBe(NO_LEGACY_OUTCOME);
    expect(settings.upgradeFromV2).not.toHaveBeenCalled();
    expect(h.storage.disk.file(UPGRADE_KEY)).toBeUndefined();
  });

  it('U6-UT-37: 前のプロジェクトのログインだけがある端末も、引き継ぐ（消す。印は completed）。今のプロジェクトのログインと、ほかのキーは消さない', async () => {
    const h = createAccountHarness({ time: NOW });
    await plantLegacy(h, { login: true });
    const { upgrade } = wire(h, () => outcome('no_legacy'));
    expect((await upgrade.run()).completed).toBe(true);
    expect(hasKey(h, OLD_LOGIN)).toBe(false);
    expect(hasKey(h, OLD_LOGIN_2)).toBe(false);
    expect(hasKey(h, CURRENT_LOGIN)).toBe(true);
    for (const key of OTHER_KEYS) expect(hasKey(h, key)).toBe(true);
  });

  it('U6-UT-37: v0.2 の記録（nekoui.pending.v1）は、送らず・読まずに消える。サーバーには何も頼まない', async () => {
    const h = createAccountHarness({ time: NOW });
    await plantLegacy(h);
    await wire(h).upgrade.run();
    expect(hasKey(h, LEGACY_PENDING_KEY_V1)).toBe(false);
    expect(h.table.inserts).toHaveLength(0);
    expect(h.ops.calls).toHaveLength(0);
    expect(h.auth.signIns).toBe(0);
  });

  it('U6-UT-37: 引き継ぎの終わりに、アカウントの状態がなければ not_started を書く（BR11.6）。すでに状態があれば書きかえない', async () => {
    const fresh = createAccountHarness({ time: NOW });
    await plantLegacy(fresh);
    await wire(fresh).upgrade.run();
    expect(JSON.parse(fresh.storage.disk.file(ACCOUNT_KEY) as string)).toMatchObject({ phase: 'not_started' });

    const existing = createAccountHarness({ time: NOW });
    await existing.putState({ phase: 'anonymous', userId: 'user-a', lastServerContactAt: NOW });
    await plantLegacy(existing);
    await wire(existing).upgrade.run();
    expect(JSON.parse(existing.storage.disk.file(ACCOUNT_KEY) as string)).toMatchObject({ phase: 'anonymous', userId: 'user-a' });
  });

  describe('各手順の間で止めて開き直す', () => {
    /** 止めたい場所で、保存を写し取る（`reopen`）。そのあと、元の流れは最後まで進む */
    async function stopAt(point: 'after_marker' | 'after_login' | 'after_records') {
      const h = createAccountHarness({ time: NOW });
      await plantLegacy(h);
      let snap: AccountHarness | undefined;
      const take = () => {
        snap ??= reopen(h);
      };
      const origDiscard = h.records.discardLegacy.bind(h.records);
      h.records.discardLegacy = async () => {
        if (point === 'after_login') take(); // ログインを消したあと・記録を消す前
        const done = await origDiscard();
        if (point === 'after_records') take(); // 記録を消したあと・印を completed にする前
        return done;
      };
      const wired = wire(h, () => {
        if (point === 'after_marker') take(); // 印を started で書いたあと・設定の読み替えの時点
        return outcome('converted');
      });
      await wired.upgrade.run();
      return snap as AccountHarness;
    }

    it.each(['after_marker', 'after_login', 'after_records'] as const)(
      'U6-UT-37: 「%s」で止めて開き直す：印は started。続きが走り、v0.2 の保存がすべて消え、印が completed になる。M12（showLegacyNotice）は true のまま',
      async (point) => {
        const snap = await stopAt(point);
        expect(marker(snap)).toMatchObject({ status: 'started', showLegacyNotice: true });
        const again = wire(snap, () => outcome('converted'));
        const out = await again.upgrade.run();
        expect(out).toMatchObject({ completed: true, showLegacyNotice: true, settingsResult: 'converted' });
        expect(marker(snap)).toMatchObject({ status: 'completed', showLegacyNotice: true });
        for (const key of [LEGACY_PENDING_KEY_V1, OLD_LOGIN, OLD_LOGIN_2]) expect(hasKey(snap, key)).toBe(false);
        expect(hasKey(snap, CURRENT_LOGIN)).toBe(true);
      },
    );

    it('U6-UT-37: v0.2 のキーを全部消したあと、印を completed にする前に閉じられても（保存に v0.2 の物が何もない）、started の印で続きが走り、M12 が出る', async () => {
      const snap = await stopAt('after_records');
      for (const key of [LEGACY_SETTINGS_KEY_V1, LEGACY_PENDING_KEY_V1, OLD_LOGIN]) expect(hasKey(snap, key) && key !== LEGACY_SETTINGS_KEY_V1).toBe(false);
      await snap.storage.removeItem(LEGACY_SETTINGS_KEY_V1); // 設定の v1 も、もうない形
      const out = await wire(snap, () => outcome('no_legacy')).upgrade.run();
      expect(out).toMatchObject({ completed: true, showLegacyNotice: true });
    });
  });

  it('U6-UT-37: 設定が failed のまま 3 回やり直しても、同じ結果（印は started のまま。M12 は true のまま。ログインと v0.2 の記録は最初に消え、あとは何も変わらない）。書ける状態になると converted で completed', async () => {
    let result: UpgradeOutcome['result'] = 'failed';
    let h = createAccountHarness({ time: NOW });
    await plantLegacy(h);
    for (let launch = 1; launch <= 3; launch += 1) {
      const wired = wire(h, () => outcome(result));
      const out = await wired.upgrade.run();
      expect(out).toMatchObject({ completed: false, showLegacyNotice: true, settingsResult: 'failed' });
      expect(marker(h)).toMatchObject({ status: 'started', showLegacyNotice: true, settingsResult: 'failed' });
      expect(hasKey(h, OLD_LOGIN) || hasKey(h, LEGACY_PENDING_KEY_V1)).toBe(false);
      expect(hasKey(h, LEGACY_SETTINGS_KEY_V1)).toBe(true); // 設定の v1 は残る（読み替えが終わるまで）
      h = reopen(h);
    }
    result = 'converted';
    const done = await wire(h, () => outcome(result)).upgrade.run();
    expect(done).toMatchObject({ completed: true, settingsResult: 'converted', showLegacyNotice: true });
    expect(marker(h)).toMatchObject({ status: 'completed' });
  });

  it('U6-UT-37: showLegacyNotice は、やり直しで true に戻らない：閉じたあと（dismissLegacyNotice）、failed のやり直しが続いても、converted で終わっても false のまま', async () => {
    let h = createAccountHarness({ time: NOW });
    await plantLegacy(h);
    await wire(h, () => outcome('failed')).upgrade.run();
    await wire(h, () => outcome('failed')).upgrade.dismissLegacyNotice();
    expect(marker(h)).toMatchObject({ status: 'started', showLegacyNotice: false });
    h = reopen(h);
    expect((await wire(h, () => outcome('failed')).upgrade.run()).showLegacyNotice).toBe(false);
    expect(marker(h).showLegacyNotice).toBe(false);
    h = reopen(h);
    const done = await wire(h, () => outcome('converted')).upgrade.run();
    expect(done).toMatchObject({ completed: true, showLegacyNotice: false });
    expect(marker(h)).toMatchObject({ status: 'completed', showLegacyNotice: false });
  });

  it('U6-UT-37: dismissLegacyNotice：印がなければ何もしない。印が読めなければ何も書かない。2 回呼んでも同じ', async () => {
    const none = createAccountHarness({ time: NOW });
    await wire(none).upgrade.dismissLegacyNotice();
    expect(none.storage.disk.file(UPGRADE_KEY)).toBeUndefined();

    const seed = createAccountHarness({ time: NOW });
    await plantLegacy(seed);
    await wire(seed).upgrade.run();
    const h = reopen(seed, unreadable(UPGRADE_KEY));
    const before = h.storage.disk.file(UPGRADE_KEY);
    await wire(h).upgrade.dismissLegacyNotice();
    expect(h.storage.disk.file(UPGRADE_KEY)).toBe(before); // 読めないので、書かない

    const ok = reopen(seed);
    const wired = wire(ok);
    await wired.upgrade.dismissLegacyNotice();
    await wired.upgrade.dismissLegacyNotice();
    expect(marker(ok)).toMatchObject({ status: 'completed', showLegacyNotice: false });
  });

  it('U6-UT-37: ログインの情報が消せなければ、印を completed にしない（次の起動でもう一度）。直ったら completed', async () => {
    const h = createAccountHarness({ time: NOW });
    await plantLegacy(h);
    h.storage.faults.rejectRemove.add(OLD_LOGIN);
    const out = await wire(h).upgrade.run();
    expect(out).toMatchObject({ completed: false, settingsResult: 'converted' });
    expect(marker(h)).toMatchObject({ status: 'started', settingsResult: 'converted' });
    expect(hasKey(h, OLD_LOGIN)).toBe(true);
    expect(hasKey(h, OLD_LOGIN_2)).toBe(false); // 消せたものは消える
    h.storage.faults.rejectRemove.delete(OLD_LOGIN);
    expect((await wire(h).upgrade.run()).completed).toBe(true);
    expect(hasKey(h, OLD_LOGIN)).toBe(false);
  });

  it('U6-UT-37: v0.2 の記録が消せなければ、印を completed にしない', async () => {
    const h = createAccountHarness({ time: NOW });
    await plantLegacy(h);
    h.storage.faults.rejectRemove.add(LEGACY_PENDING_KEY_V1);
    const out = await wire(h).upgrade.run();
    expect(out.completed).toBe(false);
    expect(marker(h).status).toBe('started');
    h.storage.faults.rejectRemove.delete(LEGACY_PENDING_KEY_V1);
    expect((await wire(h).upgrade.run()).completed).toBe(true);
  });

  it('U6-UT-37: 設定の読み替えが投げたら、legacy_unreadable と同じに扱う（started のまま）。保存のキーの一覧が読めなければ、引き継がず、印も書かない', async () => {
    const throwing = createAccountHarness({ time: NOW });
    await plantLegacy(throwing);
    const out = await wire(throwing, () => {
      throw new Error('boom');
    }).upgrade.run();
    expect(out).toMatchObject({ completed: false, settingsResult: 'legacy_unreadable' });
    expect(marker(throwing).status).toBe('started');

    const noKeys = createAccountHarness({ time: NOW });
    await plantLegacy(noKeys);
    const wired = wire(noKeys, undefined, { keys: async () => Promise.reject(new Error('no keys')) });
    expect(await wired.upgrade.run()).toMatchObject({ completed: false, settingsResult: 'legacy_unreadable' });
    expect(noKeys.storage.disk.file(UPGRADE_KEY)).toBeUndefined();
    expect(wired.settings.upgradeFromV2).not.toHaveBeenCalled();
  });

  it('U6-UT-37: 印を壊れた中身で置いた端末は、印がないものとして読む。v0.2 の保存があれば引き継ぎ、なければ何もしない', async () => {
    const withLegacy = createAccountHarness({ time: NOW });
    await withLegacy.padded.write(UPGRADE_KEY, '{ not json');
    await plantLegacy(withLegacy);
    expect((await wire(withLegacy).upgrade.run()).completed).toBe(true);
    expect(marker(withLegacy)).toMatchObject({ status: 'completed' });

    const without = createAccountHarness({ time: NOW });
    await without.padded.write(UPGRADE_KEY, '{ not json');
    const out = await wire(without).upgrade.run();
    expect(out).toMatchObject({ completed: false, settingsResult: 'no_legacy' });
  });
});

describe('U6 UT-43f 引き継ぎの印のキーが読めない（記録のキーと同じ形。SD4・SD15）', () => {
  async function seedCompleted() {
    const seed = createAccountHarness({ time: NOW });
    await plantLegacy(seed);
    await seed.padded.ensureMarkKey(); // 起動の初めに、空の印のキーを作る（U7 の約束）
    await wire(seed).upgrade.run();
    await plantLegacy(seed); // v0.2 のキーが、また現れた形（誤って、もう一度走ると消える）
    return seed;
  }

  it('U6-UT-43f: 起動 1：印のキーの読みが失敗する。印を書かず、設定の読み替えも片付けも走らせず、警告 1 つ。結果は legacy_unreadable と同じ扱い。storageHealth に upgrade が出る', async () => {
    const seed = await seedCompleted();
    const before = seed.storage.disk.file(UPGRADE_KEY);
    const h = reopen(seed, unreadable(UPGRADE_KEY));
    await h.padded.ensureMarkKey();
    const wired = wire(h);
    const out = await wired.upgrade.run();
    expect(out).toMatchObject({ completed: false, showLegacyNotice: false, settingsResult: 'legacy_unreadable' });
    expect(out.outcome.result).toBe('legacy_unreadable');
    expect(wired.settings.upgradeFromV2).not.toHaveBeenCalled();
    expect(h.storage.disk.file(UPGRADE_KEY)).toBe(before); // 印のファイルは、書きかわっていない
    for (const key of [LEGACY_PENDING_KEY_V1, OLD_LOGIN, OLD_LOGIN_2, LEGACY_SETTINGS_KEY_V1]) expect(hasKey(h, key)).toBe(true); // 片付けは走っていない
    expect(wired.lines.filter((l) => l.includes('upgrade_unreadable'))).toHaveLength(1);
    expect(h.account.storageHealth().kinds.map((k) => k.kind)).toEqual(['upgrade']);
  });

  it('U6-UT-43f: 同じ起動で、run を 2 回呼んでも、警告は 1 つ（続く間は繰り返さない）', async () => {
    const seed = await seedCompleted();
    const h = reopen(seed, unreadable(UPGRADE_KEY));
    await h.padded.ensureMarkKey();
    const wired = wire(h);
    await wired.upgrade.run();
    await wired.upgrade.run();
    expect(wired.lines.filter((l) => l.includes('upgrade_unreadable'))).toHaveLength(1);
  });

  it('U6-UT-43f: 起動 2：ファイルは読めるが、表からキーが抜けた形（まちがいなしの null）でも、保存した印のため、読めなかったまま（suspect_lost）。印を書かず、片付けも走らせない', async () => {
    const seed = await seedCompleted();
    const first = reopen(seed, unreadable(UPGRADE_KEY));
    await first.padded.ensureMarkKey();
    await wire(first).upgrade.run(); // 起動 1：読めない。表（メモリ）から印のキーが抜ける
    await first.storage.setItem('foreign.short', 'v'); // 包みの外の書き手が、短い値を書く：いまの表が、ディスクに書かれる（印のキーが抜けたまま。UT-43 (ii)）
    const second = reopen(first); // 起動 2：ファイルは読める状態に戻ったが、ディスクの表に印のキーがない
    const wired = wire(second);
    const out = await wired.upgrade.run();
    expect(out).toMatchObject({ completed: false, settingsResult: 'legacy_unreadable' });
    expect(wired.settings.upgradeFromV2).not.toHaveBeenCalled();
    expect(hasKey(second, OLD_LOGIN)).toBe(true);
    expect(wired.lines.filter((l) => l.includes('upgrade_unreadable'))).toHaveLength(1);
    expect(second.account.storageHealth().kinds.map((k) => k.kind)).toEqual(['upgrade']);
  });

  it('U6-UT-43f: 承認のある回復（acknowledgeLoss(upgrade)）のあとは、印がないものとして、次の起動で引き継ぎが走る。回数・日数では、読めるようにならない', async () => {
    const seed = await seedCompleted();
    let h = reopen(seed, unreadable(UPGRADE_KEY));
    await h.padded.ensureMarkKey();
    await wire(h).upgrade.run();
    await h.storage.setItem('foreign.short', 'v'); // 印のキーが、ディスクの表から抜ける（次の起動の null が、読めたものとして扱われない形）
    for (let launch = 1; launch <= 3; launch += 1) {
      h = reopen(h, undefined, { time: NOW + launch * 400 * 24 * 60 * 60 * 1000 });
      const out = await wire(h).upgrade.run();
      expect(out.settingsResult).toBe('legacy_unreadable'); // 日数がたっても、読めるようにならない
    }
    expect(await h.account.acknowledgeLoss('upgrade')).toEqual({ ok: true, kind: 'upgrade' });
    const next = reopen(h);
    const wired = wire(next, () => outcome('converted'));
    expect(await wired.upgrade.run()).toMatchObject({ completed: true, settingsResult: 'converted', showLegacyNotice: true });
    expect(wired.settings.upgradeFromV2).toHaveBeenCalledTimes(1);
  });
});

describe('U6 HO1-R04 印が残り続ける端末で、毎回走ってよい（R-04・R-06。SD15）', () => {
  it('U6-HO1-R04: 印のキー自体が読めない形が 3 回の起動で続く：毎回 legacy_unreadable。v0.2 の記録・設定・ログインのキーが残り、storageHealth に upgrade が出る（null の数は増える）。設定の読み替えは呼ばれない', async () => {
    const seed = createAccountHarness({ time: NOW });
    await plantLegacy(seed);
    await seed.padded.ensureMarkKey();
    await wire(seed, () => outcome('legacy_unreadable')).upgrade.run(); // 初めの起動：印は started（設定が読めない）。印のキーを、これから読めなくする
    let h = reopen(seed, unreadable(UPGRADE_KEY));
    await h.padded.ensureMarkKey();
    let lastNulls = -1;
    for (let launch = 1; launch <= 3; launch += 1) {
      // 戻した v0.2 の保存を置き直す（片付けが走れば、消える）
      await plantLegacy(h);
      const wired = wire(h, () => outcome('legacy_unreadable'));
      const out = await wired.upgrade.run();
      if (launch === 1) await h.storage.setItem('foreign.short', 'v'); // 起動 1 の読みの失敗のあと、表がディスクに書かれ、印のキーが抜ける（起動 2 からは、まちがいなしの null＝suspect_lost）
      expect(out.settingsResult).toBe('legacy_unreadable');
      expect(wired.settings.upgradeFromV2).not.toHaveBeenCalled();
      for (const key of [LEGACY_PENDING_KEY_V1, LEGACY_SETTINGS_KEY_V1, OLD_LOGIN, OLD_LOGIN_2]) expect(hasKey(h, key)).toBe(true);
      const health = h.account.storageHealth().kinds.find((k) => k.kind === 'upgrade');
      expect(health).toBeDefined();
      if (launch > 1) expect(health?.nulls).toBeGreaterThan(lastNulls);
      lastNulls = health?.nulls ?? -1;
      h = reopen(h, undefined, { time: NOW + launch * 24 * 60 * 60 * 1000 });
    }
  });

  it('U6-HO1-R04: 設定だけが読めない形が 3 回の起動で続く（印のキーは読める）：毎回走る。ログインと v0.2 の記録は最初の起動で片付き、設定の v1 は残る。印は started のまま、storageHealth に upgrade は出ない', async () => {
    let h = createAccountHarness({ time: NOW });
    await plantLegacy(h);
    for (let launch = 1; launch <= 3; launch += 1) {
      const wired = wire(h, () => outcome('legacy_unreadable'));
      const out = await wired.upgrade.run();
      expect(out).toMatchObject({ completed: false, settingsResult: 'legacy_unreadable', showLegacyNotice: true });
      expect(wired.settings.upgradeFromV2).toHaveBeenCalledTimes(1); // 毎回走る
      expect(hasKey(h, LEGACY_PENDING_KEY_V1) || hasKey(h, OLD_LOGIN) || hasKey(h, OLD_LOGIN_2)).toBe(false);
      expect(hasKey(h, LEGACY_SETTINGS_KEY_V1)).toBe(true);
      expect(marker(h)).toMatchObject({ status: 'started', settingsResult: 'legacy_unreadable' });
      expect(h.account.storageHealth().kinds).toEqual([]);
      h = reopen(h);
    }
  });
});
