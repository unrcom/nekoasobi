/**
 * U4 `AppController` の、カメラ・回数・印の道（`setCameraOn`・`addPlayCount`・起動で印を決める道）。名前の頭の `V4U4-BR<番号>:` は、どの決まりの試験かを示す。
 * 偽物だけで動かす（`helpers/u7/services.ts`。許可の状態の偽物は `rig.cameraPermission`）。React は使わない。
 * 本物の許可の状態の値・本物の保存は、ここでは確かめられない（Build and Test の実機）。
 */
import { defaults } from '../../src/settings';
import type { DeviceSettings, SettingsReadResult } from '../../src/settings';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { createRig, flush, type TestRig } from '../helpers/u7/services';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

type Mark = 'unmarked' | 'legacy' | 'new';

function stored(options: { mark?: Mark; count?: number; cameraOn?: boolean; soundOn?: boolean } = {}): DeviceSettings {
  const base = defaults(TEST_CATALOG);
  return {
    ...base,
    playPreferences: { ...base.playPreferences, cameraOn: options.cameraOn ?? false, soundOn: options.soundOn ?? true },
    cameraInvitation: { playCount: options.count ?? 0, legacyCameraUserMark: options.mark ?? 'unmarked' },
  };
}

function rigWith(settings: DeviceSettings, view?: Parameters<TestRig['account']['setView']>[0], read?: Partial<SettingsReadResult>): TestRig {
  const rig = createRig({ viewOnBoot: view });
  rig.settings.setRead({ status: 'ok', settings, ...(read ?? {}) });
  return rig;
}

const lastSaved = (rig: TestRig): DeviceSettings => rig.settings.saved[rig.settings.saved.length - 1];
const settingsNow = (rig: TestRig): DeviceSettings => rig.controller.getState().play.settings;

describe('V4U4-BR4.2: 起動で印を決める（アカウントの状態と許可の状態から）', () => {
  it('V4U4-BR4.2: アカウントがない（not_started）：印「そうでない」だけを 1 回の保存で書く。許可の状態は読まない・設定のカメラは OFF のまま', async () => {
    const rig = rigWith(stored(), { phase: 'not_started' });
    rig.cameraPermission.status = 'authorized'; // 許可ずみでも、アカウントがなければ「そうでない」
    await rig.bootReady();
    expect(rig.cameraPermission.calls).toBe(0);
    expect(rig.settings.counts.save).toBe(1);
    expect(lastSaved(rig).cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'new' });
    expect(lastSaved(rig).playPreferences.cameraOn).toBe(false);
    expect(rig.log.reports.filter((r) => r.event === 'legacy_mark_set').map((r) => r.fields?.kind)).toEqual(['new']);
  });

  it('V4U4-BR4.3: アカウントがあり許可ずみ：印「そう」と設定のカメラ ON を、1 回の保存で書く（片方だけにならない）', async () => {
    const rig = rigWith(stored(), { phase: 'anonymous' });
    rig.cameraPermission.status = 'authorized';
    await rig.bootReady();
    expect(rig.cameraPermission.calls).toBe(1);
    expect(rig.settings.counts.save).toBe(1);
    expect(lastSaved(rig).cameraInvitation.legacyCameraUserMark).toBe('legacy');
    expect(lastSaved(rig).playPreferences.cameraOn).toBe(true);
    expect(settingsNow(rig).playPreferences.cameraOn).toBe(true);
    expect(rig.log.reports.filter((r) => r.event === 'legacy_mark_set').map((r) => r.fields?.kind)).toEqual(['legacy']);
  });

  it('V4U4-BR4.2: アカウントがある 4 つの phase のどれでも、許可ずみなら「そう」（pending・anonymous・linked・gone）', async () => {
    for (const phase of ['pending', 'anonymous', 'linked', 'gone'] as const) {
      const rig = rigWith(stored(), { phase });
      rig.cameraPermission.status = 'authorized';
      await rig.bootReady();
      expect({ phase, mark: lastSaved(rig).cameraInvitation.legacyCameraUserMark }).toEqual({ phase, mark: 'legacy' });
    }
  });

  it('V4U4-BR4.2: アカウントがあり、断った・制限・まだ聞いていない：印「そうでない」だけ（設定のカメラは OFF のまま）', async () => {
    for (const permission of ['denied', 'restricted', 'not-determined'] as const) {
      const rig = rigWith(stored(), { phase: 'anonymous' });
      rig.cameraPermission.status = permission;
      await rig.bootReady();
      expect({ permission, saves: rig.settings.counts.save }).toEqual({ permission, saves: 1 });
      expect(lastSaved(rig).cameraInvitation.legacyCameraUserMark).toBe('new');
      expect(lastSaved(rig).playPreferences.cameraOn).toBe(false);
    }
  });

  it('V4U4-BR4.2: 許可の状態を読めなかったときは、何も書かず（印は「まだ決めていない」のまま）、見送りのログを 1 つ残す', async () => {
    const rig = rigWith(stored(), { phase: 'anonymous' });
    rig.cameraPermission.status = 'unreadable';
    await rig.bootReady();
    expect(rig.settings.counts.save).toBe(0);
    expect(settingsNow(rig).cameraInvitation.legacyCameraUserMark).toBe('unmarked');
    expect(rig.log.count('legacy_mark_skipped')).toBe(1);
    expect(rig.log.count('legacy_mark_set')).toBe(0);
  });

  it('V4U4-BR4.2: 次の起動でもう一度決まる：読めなかった起動のあと、次の起動（許可ずみ）で「そう」になる（保存が「まだ決めていない」のままだから）', async () => {
    const first = rigWith(stored(), { phase: 'anonymous' });
    first.cameraPermission.status = 'unreadable';
    await first.bootReady();
    expect(first.settings.counts.save).toBe(0);
    // 次の起動：保存の中身は、書かれていない（「まだ決めていない」）まま
    const second = rigWith(settingsNow(first), { phase: 'anonymous' });
    second.cameraPermission.status = 'authorized';
    await second.bootReady();
    expect(lastSaved(second).cameraInvitation.legacyCameraUserMark).toBe('legacy');
  });

  it('V4U4-BR4.1: 許可の状態を読めなかった起動では、知らせが何度来ても、読むのは 1 回・見送りのログも 1 回（その起動では決め直さない）', async () => {
    const rig = rigWith(stored(), { phase: 'anonymous' });
    rig.cameraPermission.status = 'unreadable';
    await rig.bootReady();
    rig.account.emit();
    rig.account.setView({ phase: 'linked' });
    rig.account.emit();
    await flush();
    expect(rig.cameraPermission.calls).toBe(1);
    expect(rig.log.count('legacy_mark_skipped')).toBe(1);
    expect(rig.settings.counts.save).toBe(0);
  });

  it('V4U4-BR4.2: 許可を読む口が投げても、起動は進み（ready・遊べる）、何も書かない', async () => {
    const rig = rigWith(stored(), { phase: 'anonymous' });
    rig.cameraPermission.throws = true;
    await rig.bootReady();
    expect(rig.controller.getState().screen.ready).toBe(true);
    expect(rig.settings.counts.save).toBe(0);
    expect(rig.log.count('legacy_mark_skipped')).toBe(1);
  });

  it('V4U4-BR4.1: 印がすでに「そう」「そうでない」なら、何もしない（許可の状態も読まない・書き換えない）', async () => {
    for (const mark of ['legacy', 'new'] as const) {
      const rig = rigWith(stored({ mark }), { phase: 'anonymous' });
      rig.cameraPermission.status = 'authorized';
      await rig.bootReady();
      expect({ mark, reads: rig.cameraPermission.calls, saves: rig.settings.counts.save }).toEqual({ mark, reads: 0, saves: 0 });
      expect(settingsNow(rig).cameraInvitation.legacyCameraUserMark).toBe(mark);
    }
  });
});

describe('V4U4-BR4.1: 印を決める時（確かに読めたときだけ・1 回だけ・遊びの間は決めない）', () => {
  it('V4U4-BR4.1: アカウントの状態が読めなかった間（unreadable）・知らない状態の間は決めない。許可の状態も読まない。確かに読めた最初の知らせで 1 回決める', async () => {
    const rig = rigWith(stored(), undefined);
    rig.cameraPermission.status = 'authorized';
    await rig.controller.boot();
    rig.account.setView({ readStatus: 'unreadable', phase: 'anonymous' });
    await flush();
    rig.account.setView({ readStatus: 'ok', phase: 'weird' as never });
    await flush();
    expect(rig.cameraPermission.calls).toBe(0);
    expect(rig.settings.counts.save).toBe(0);
    rig.account.setView({ readStatus: 'ok', phase: 'anonymous' });
    await flush();
    expect(rig.cameraPermission.calls).toBe(1);
    expect(rig.settings.counts.save).toBe(1);
    expect(lastSaved(rig).cameraInvitation.legacyCameraUserMark).toBe('legacy');
  });

  it('V4U4-BR4.1: 知らせが 2 回・3 回来ても、決めるのは 1 回（保存の頼みは 1 回・許可の状態を読むのも 1 回）', async () => {
    const rig = rigWith(stored(), { phase: 'anonymous' });
    rig.cameraPermission.status = 'authorized';
    await rig.bootReady();
    rig.account.emit();
    rig.account.setView({ phase: 'linked' });
    rig.account.emit();
    await flush();
    expect(rig.settings.counts.save).toBe(1);
    expect(rig.cameraPermission.calls).toBe(1);
    expect(rig.log.count('legacy_mark_set')).toBe(1);
  });

  it('V4U4-BR4.1: 遊びの間（playing）は決めない。遊びを出たとき（leavePlay）に決める', async () => {
    const rig = rigWith(stored(), { phase: 'anonymous' });
    rig.cameraPermission.status = 'authorized';
    await rig.controller.boot();
    rig.controller.enterPlay();
    rig.account.setView({ readStatus: 'ok', phase: 'anonymous' });
    await flush();
    expect(rig.cameraPermission.calls).toBe(0);
    expect(rig.settings.counts.save).toBe(0);
    await rig.controller.leavePlay();
    await flush();
    expect(rig.cameraPermission.calls).toBe(1);
    expect(rig.settings.counts.save).toBe(1);
    expect(lastSaved(rig).cameraInvitation.legacyCameraUserMark).toBe('legacy');
  });

  it('V4U4-BR4.1: 起動で設定を読めなかった（unreadable）ときは、自動の保存（印）をしない（読めなかった保存を、初めの値で書き換えない）', async () => {
    const rig = rigWith(stored(), { phase: 'not_started' }, { status: 'unreadable', notice: true });
    await rig.bootReady();
    expect(rig.settings.counts.save).toBe(0);
    expect(rig.cameraPermission.calls).toBe(0);
    expect(rig.log.count('legacy_mark_set')).toBe(0);
  });

  it('V4U4-BR4.3: 印の保存が失敗したら、印も ON も書かれない（メモリも戻る）。その起動では決め直さず、次の起動でもう一度決まる', async () => {
    const rig = rigWith(stored(), { phase: 'anonymous' });
    rig.cameraPermission.status = 'authorized';
    rig.settings.failNextSave();
    await rig.bootReady();
    expect(rig.settings.saved).toEqual([]);
    expect(settingsNow(rig).cameraInvitation.legacyCameraUserMark).toBe('unmarked');
    expect(settingsNow(rig).playPreferences.cameraOn).toBe(false);
    expect(rig.log.count('save_failed_after_leave')).toBe(1);
    rig.account.emit();
    await flush();
    expect(rig.settings.counts.save).toBe(1); // この起動では、決め直さない
    const next = rigWith(settingsNow(rig), { phase: 'anonymous' });
    next.cameraPermission.status = 'authorized';
    await next.bootReady();
    expect(lastSaved(next).cameraInvitation.legacyCameraUserMark).toBe('legacy');
    expect(lastSaved(next).playPreferences.cameraOn).toBe(true);
  });

  it('V4U4-BR4.1: 「この端末で消した」のあと（設定が初めの値に戻る）：印「そうでない」を直接書く（許可の状態は読まない・決め直さない）。起動で「そう」だった端末でも同じ（R-01・c）', async () => {
    const rig = rigWith(stored(), { phase: 'anonymous' });
    rig.cameraPermission.status = 'authorized';
    await rig.bootReady();
    expect(lastSaved(rig).cameraInvitation.legacyCameraUserMark).toBe('legacy');
    expect(rig.cameraPermission.calls).toBe(1);
    // 消した：アカウントの状態は not_started、設定は初めの値（印は「まだ決めていない」）に戻る
    rig.account.setView({ phase: 'not_started' });
    await rig.account.deviceDeleted();
    await flush();
    expect(settingsNow(rig).cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'new' });
    expect(settingsNow(rig).playPreferences.cameraOn).toBe(false);
    expect(lastSaved(rig).cameraInvitation.legacyCameraUserMark).toBe('new');
    expect(lastSaved(rig).playPreferences.cameraOn).toBe(false);
    expect(rig.cameraPermission.calls).toBe(1); // 消したあとは、許可を読まない
  });
});

describe('V4U4-BR4.1: 「この端末で消した」のあとは、新しく入れた端末と同じ（印「そうでない」・カメラ OFF・許可を読まない。R-01・本人の指示 2026-12-10）', () => {
  const kinds = (rig: TestRig): unknown[] => rig.log.reports.filter((r) => r.event === 'legacy_mark_set').map((r) => r.fields?.kind);

  it('V4U4-BR4.1: (a) アカウントがない（not_started）端末で消す：印「そうでない」・カメラ OFF・許可を読まない。ログは new だけ', async () => {
    const rig = rigWith(stored({ mark: 'new', count: 7 }), { phase: 'not_started' });
    rig.cameraPermission.status = 'authorized'; // 許可ずみでも、読まない
    await rig.bootReady();
    const savesBefore = rig.settings.counts.save;
    await rig.account.deviceDeleted();
    await flush();
    expect(rig.cameraPermission.calls).toBe(0);
    expect(rig.settings.counts.save).toBe(savesBefore + 1); // 印の保存が 1 回
    expect(lastSaved(rig).cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'new' });
    expect(lastSaved(rig).playPreferences.cameraOn).toBe(false);
    expect(settingsNow(rig).cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'new' });
    expect(kinds(rig)).toEqual(['new']);
  });

  it('V4U4-BR4.1: (b) 消す前から gone で許可ずみの端末で消す：印「そうでない」・カメラ OFF・許可を読まない・「そう」は書かれない', async () => {
    const rig = rigWith(stored({ mark: 'new' }), { phase: 'gone' });
    rig.cameraPermission.status = 'authorized';
    await rig.bootReady();
    const savedBefore = rig.settings.saved.length;
    await rig.account.deviceDeleted(); // アカウントの状態は gone のまま
    await flush();
    expect(rig.cameraPermission.calls).toBe(0);
    const writtenAfter = rig.settings.saved.slice(savedBefore);
    expect(writtenAfter.length).toBe(1);
    for (const written of writtenAfter) {
      expect(written.cameraInvitation.legacyCameraUserMark).toBe('new');
      expect(written.playPreferences.cameraOn).toBe(false);
    }
    expect(settingsNow(rig).cameraInvitation.legacyCameraUserMark).toBe('new');
    expect(settingsNow(rig).playPreferences.cameraOn).toBe(false);
    expect(kinds(rig)).not.toContain('legacy');
    // 同じ起動で、知らせがもう来ても、決め直さない（許可を読まない・書き足さない）
    const savesAfter = rig.settings.counts.save;
    rig.account.emit();
    await flush();
    expect(rig.cameraPermission.calls).toBe(0);
    expect(rig.settings.counts.save).toBe(savesAfter);
  });

  it('V4U4-BR4.1: (b2) 起動で「そう」と決まった gone の端末でも、消したあとは「そうでない」・カメラ OFF（許可を読むのは起動の 1 回だけ）', async () => {
    const rig = rigWith(stored(), { phase: 'gone' });
    rig.cameraPermission.status = 'authorized';
    await rig.bootReady();
    expect(lastSaved(rig).cameraInvitation.legacyCameraUserMark).toBe('legacy');
    expect(rig.cameraPermission.calls).toBe(1);
    await rig.account.deviceDeleted();
    await flush();
    expect(rig.cameraPermission.calls).toBe(1);
    expect(lastSaved(rig).cameraInvitation.legacyCameraUserMark).toBe('new');
    expect(lastSaved(rig).playPreferences.cameraOn).toBe(false);
    expect(settingsNow(rig).playPreferences.cameraOn).toBe(false);
  });

  it('V4U4-BR4.1: (c) 印が「そう」・カメラ ON・回数ありだった端末で消す：「そうでない」・カメラ OFF・回数 0 に変わる', async () => {
    const rig = rigWith(stored({ mark: 'legacy', cameraOn: true, count: 9 }), { phase: 'anonymous' });
    rig.cameraPermission.status = 'authorized';
    await rig.bootReady();
    expect(settingsNow(rig).cameraInvitation.legacyCameraUserMark).toBe('legacy');
    expect(settingsNow(rig).playPreferences.cameraOn).toBe(true);
    await rig.account.deviceDeleted();
    await flush();
    expect(settingsNow(rig).cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'new' });
    expect(settingsNow(rig).playPreferences.cameraOn).toBe(false);
    expect(lastSaved(rig).cameraInvitation.legacyCameraUserMark).toBe('new');
    expect(lastSaved(rig).playPreferences.cameraOn).toBe(false);
    expect(rig.cameraPermission.calls).toBe(0);
  });

  it('V4U4-BR4.3: (d) 印の保存が失敗しても、消す操作は止まらず（投げない）・遊びも止まらない。印は「まだ決めていない」のまま（次の起動で、アカウントの状態から決める）', async () => {
    const rig = rigWith(stored({ mark: 'legacy', cameraOn: true, count: 3 }), { phase: 'gone' });
    rig.cameraPermission.status = 'authorized';
    await rig.bootReady();
    rig.settings.failNextSave(); // 消したあとの印の保存を、失敗させる（消す保存＝リセットとは別）
    await expect(rig.account.deviceDeleted()).resolves.toBeUndefined();
    await flush();
    expect(rig.log.count('reset_failed')).toBe(0);
    expect(rig.log.count('save_failed_after_leave')).toBe(1);
    expect(rig.cameraPermission.calls).toBe(0);
    expect(settingsNow(rig).cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'unmarked' });
    expect(settingsNow(rig).playPreferences.cameraOn).toBe(false);
    // この起動では決め直さない（許可を読まない・書き足さない）
    const savesAfter = rig.settings.counts.save;
    rig.account.emit();
    await flush();
    expect(rig.cameraPermission.calls).toBe(0);
    expect(rig.settings.counts.save).toBe(savesAfter);
    // 遊びは続く：回数の保存は通る
    rig.controller.addPlayCount();
    await flush();
    expect(settingsNow(rig).cameraInvitation.playCount).toBe(1);
    expect(lastSaved(rig).cameraInvitation.playCount).toBe(1);
    // 次の起動は、いまの道（アカウントの状態から決める）に戻る：gone で許可ずみなら「そう」
    const next = rigWith(stored({ mark: 'unmarked' }), { phase: 'gone' });
    next.cameraPermission.status = 'authorized';
    await next.bootReady();
    expect(lastSaved(next).cameraInvitation.legacyCameraUserMark).toBe('legacy');
  });
});

describe('V4U4-BR6.1: setCameraOn（設定のカメラを書く小さい道）', () => {
  it('V4U4-BR5.2: setCameraOn(true)：設定がすぐ変わり、保存を 1 回頼む。回数と印は変わらない', async () => {
    const rig = rigWith(stored({ mark: 'new', count: 12 }), { phase: 'anonymous' });
    await rig.bootReady();
    rig.controller.setCameraOn(true);
    expect(settingsNow(rig).playPreferences.cameraOn).toBe(true); // 保存を待たずに変わる
    await flush();
    expect(lastSaved(rig).playPreferences.cameraOn).toBe(true);
    expect(lastSaved(rig).cameraInvitation).toEqual({ playCount: 12, legacyCameraUserMark: 'new' });
  });

  it('V4U4-BR6.1: 書く時の元は、呼ばれた時点のいちばん新しい設定（ほかの変更を消さない）', async () => {
    const rig = rigWith(stored({ mark: 'new' }), { phase: 'anonymous' });
    await rig.bootReady();
    rig.controller.updateSettings({ ...settingsNow(rig), playPreferences: { ...settingsNow(rig).playPreferences, soundOn: false } }, 'S9', 'sound');
    rig.controller.setCameraOn(true);
    rig.controller.addPlayCount();
    await flush();
    const saved = lastSaved(rig);
    expect(saved.playPreferences).toMatchObject({ soundOn: false, cameraOn: true });
    expect(saved.cameraInvitation.playCount).toBe(1);
  });

  it('V4U4-BR6.1: すでに同じ値なら、保存しない（OFF のまま OFF を頼んでも書かない）', async () => {
    const rig = rigWith(stored({ mark: 'new' }), { phase: 'anonymous' });
    await rig.bootReady();
    const before = rig.settings.counts.save;
    rig.controller.setCameraOn(false);
    await flush();
    expect(rig.settings.counts.save).toBe(before);
  });
});

describe('V4U4-BR3.1: addPlayCount（回数を 1 足す小さい道）', () => {
  it('V4U4-BR3.1: 回数が 1 増え、保存を 1 回頼む。印・設定のカメラは変わらない', async () => {
    const rig = rigWith(stored({ mark: 'new', count: 4, cameraOn: true }), { phase: 'anonymous' });
    await rig.bootReady();
    rig.controller.addPlayCount();
    expect(settingsNow(rig).cameraInvitation.playCount).toBe(5);
    await flush();
    expect(lastSaved(rig).cameraInvitation).toEqual({ playCount: 5, legacyCameraUserMark: 'new' });
    expect(lastSaved(rig).playPreferences.cameraOn).toBe(true);
  });

  it('V4U4-BR3.1: 上限（99,999）では足さず、保存もしない', async () => {
    const rig = rigWith(stored({ mark: 'new', count: 99999 }), { phase: 'anonymous' });
    await rig.bootReady();
    const before = rig.settings.counts.save;
    rig.controller.addPlayCount();
    await flush();
    expect(settingsNow(rig).cameraInvitation.playCount).toBe(99999);
    expect(rig.settings.counts.save).toBe(before);
  });

  it('V4U4-BR3.4: 保存が失敗しても、投げず、画面の知らせ（M22・読み上げ・M56）を出さない。ログは 1 つ。メモリは保存できた最後の値に戻る', async () => {
    const rig = rigWith(stored({ mark: 'new', count: 3 }), { phase: 'anonymous' });
    await rig.bootReady();
    rig.controller.addPlayCount(); // 3 → 4（保存できる）
    await flush();
    rig.settings.failNextSave();
    rig.controller.addPlayCount(); // 4 → 5（保存が失敗する）
    await flush();
    expect(settingsNow(rig).cameraInvitation.playCount).toBe(4); // 保存できた最後の値
    expect(rig.controller.getState().screen.saveError).toEqual({});
    expect(rig.controller.getState().screen.saveBlocked).toBe(false);
    expect(rig.spoken).toEqual([]);
    expect(rig.log.reports.filter((r) => r.event === 'save_failed_after_leave').map((r) => r.fields)).toEqual([{ place: 'play', kind: 'count' }]);
  });

  it('V4U4-BR3.4: 失敗が続いても、ログは同じ組で 1 回だけ（二重にしない）。保存が通ると、覚えを消す', async () => {
    const rig = rigWith(stored({ mark: 'new' }), { phase: 'anonymous' });
    await rig.bootReady();
    rig.settings.failNextSave();
    rig.controller.addPlayCount();
    await flush();
    rig.settings.failNextSave();
    rig.controller.addPlayCount();
    await flush();
    expect(rig.log.count('save_failed_after_leave')).toBe(2); // 出し口（本物）が、同じ組を 1 回にする
    rig.controller.addPlayCount();
    await flush();
    expect(rig.log.cleared).toContain('save_failed_after_leave');
  });

  it('V4U4-BR3.4: 失敗の結果が、あとから来た新しい変更（メモリ）を消さない', async () => {
    const rig = rigWith(stored({ mark: 'new' }), { phase: 'anonymous' });
    await rig.bootReady();
    const hold = rig.settings.holdNextSave();
    rig.controller.addPlayCount(); // 0 → 1（保存が止まっている）
    rig.controller.addPlayCount(); // 1 → 2（別の保存。止めていない）
    await flush();
    hold.finish({ ok: false, error: 'save_failed' });
    await flush();
    expect(settingsNow(rig).cameraInvitation.playCount).toBe(2); // 新しい変更が残る
  });
});

describe('V4U4-BR6.1: 設定の画面（S9）の保存の失敗を、小さい道が捨てない', () => {
  it('V4U4-BR6.1: S9 の保存が止まっている間に、回数の保存が通っても、S9 の保存が失敗したら M22 が出る（最後の頼みの番号に触れない）', async () => {
    const rig = rigWith(stored({ mark: 'new' }), { phase: 'anonymous' });
    await rig.bootReady();
    rig.controller.setScreenPresence('S9', true);
    const hold = rig.settings.holdNextSave();
    rig.controller.updateSettings({ ...settingsNow(rig), playPreferences: { ...settingsNow(rig).playPreferences, soundOn: false } }, 'S9', 'sound');
    rig.controller.addPlayCount(); // S9 の保存の途中に、別の小さい保存が通る
    await flush();
    hold.finish({ ok: false, error: 'save_failed' });
    await flush();
    expect(rig.controller.getState().screen.saveError.S9).toBe('sound');
    expect(rig.spoken.length).toBe(1);
  });

  it('V4U4-BR6.1: 回数の保存が失敗しても、S9 の M22 の項目・M56 の印には触れない', async () => {
    const rig = rigWith(stored({ mark: 'new' }), { phase: 'anonymous' });
    await rig.bootReady();
    rig.controller.setScreenPresence('S9', true);
    rig.controller.updateSettings({ ...settingsNow(rig), playPreferences: { ...settingsNow(rig).playPreferences, soundOn: false } }, 'S9', 'sound');
    await flush();
    rig.settings.failNextSave();
    rig.controller.addPlayCount();
    await flush();
    expect(rig.controller.getState().screen.saveError).toEqual({});
    expect(rig.controller.getState().screen.notices.S9).toBe(false);
  });
});

describe('V4U4-BR3.4: 消す前の頼みの結果は、消したあとの設定に触れない', () => {
  it('V4U4-BR3.4: 回数の保存が止まっている間に「この端末で消した」が済み、そのあとに保存の失敗が届いても、設定（初めの値・印「そうでない」）は変わらない・ログも出さない', async () => {
    const rig = rigWith(stored({ mark: 'new', count: 5 }), { phase: 'anonymous' });
    await rig.bootReady();
    const hold = rig.settings.holdNextSave();
    rig.controller.addPlayCount(); // 5 → 6（保存が止まっている）
    rig.account.setView({ phase: 'not_started' });
    await rig.account.deviceDeleted(); // 消した：設定は初めの値に戻り、印は「そうでない」に決め直される
    await flush();
    const afterDelete = settingsNow(rig);
    expect(afterDelete.cameraInvitation.playCount).toBe(0);
    const failures = rig.log.count('save_failed_after_leave');
    hold.finish({ ok: false, error: 'save_failed' }); // 消す前の頼みの失敗が、あとから届く
    await flush();
    expect(settingsNow(rig)).toBe(afterDelete);
    expect(rig.log.count('save_failed_after_leave')).toBe(failures);
  });
});

describe('V4U4-BR3.4: 「この端末で消した」の途中は、小さい道の頼みを捨てる', () => {
  it('V4U4-BR3.4: 消している途中の setCameraOn・addPlayCount は保存されず、設定も変わらない（update_dropped_during_reset を残す）', async () => {
    const rig = rigWith(stored({ mark: 'new' }), { phase: 'anonymous' });
    await rig.bootReady();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    rig.settings.resetDeviceSettings = async () => {
      await gate;
      return { ok: true, lastSaved: defaults(TEST_CATALOG) };
    };
    const deleting = rig.account.deviceDeleted();
    await flush();
    const before = rig.settings.counts.save;
    rig.controller.setCameraOn(true);
    rig.controller.addPlayCount();
    await flush();
    expect(rig.settings.counts.save).toBe(before);
    expect(rig.log.count('update_dropped_during_reset')).toBeGreaterThanOrEqual(1);
    release();
    await deleting;
  });
});
