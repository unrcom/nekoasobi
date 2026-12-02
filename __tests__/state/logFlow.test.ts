/**
 * UT-16（流れ全体）：ログの出し口を、本物の `createLogSink` のまま controller に渡して、起動・つなぐ・戻す・消す・保存の失敗の流れを通す。
 * (a) 出し口が投げる偽物でも、結果が出し口がないときと同じ (b) 同じ知らない goneReason を 10 回 → ログは 1 つ
 * (c) 保存を 3 回続けて失敗・成功・また失敗 → 1 つ、成功のあとの失敗で 2 つ目 (d) 出し口を作り直す → また 1 つ
 * (e) 試しのアドレス・ID・メモの文字を持つ偽物で全部の流れを通す → 出し口の偽物に、その文字が一度も出ない
 * 出し口単体（1 回だけ・投げても投げない・40 文字）は `__tests__/shell/logSink.test.ts`（UT-16 の 11 個）。
 */
import { createLogSink } from '../../src/shell/logSink';
import { defaults } from '../../src/settings';
import type { DeviceSettings } from '../../src/settings';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { createRig, flush, type TestRig } from '../helpers/u7/services';

const next = (n: number): DeviceSettings => ({
  ...defaults(TEST_CATALOG),
  playPreferences: { ...defaults(TEST_CATALOG).playPreferences, boredSeconds: n as never },
});

const SECRETS = ['someone@example.com', 'user-secret-123', 'MEMO-SECRET-TEXT', 'ACCESS-TOKEN-SECRET'];

/** 起動・つなぐ・戻す・消す・保存の失敗・読めなかった画面の流れ。出し口の違いで、結果が変わらないことを見るため、同じ筋書きを 2 回通す */
async function flow(rig: TestRig, withSecrets = false): Promise<void> {
  await rig.bootReady({
    phase: 'anonymous',
    userId: withSecrets ? 'user-secret-123' : 'user-1',
    ...(withSecrets ? { linkedEmail: 'someone@example.com' } : {}),
  } as never);
  rig.account.setView({ phase: 'weird' as never, goneReason: 'strange' as never }); // 知らない値
  rig.account.setView({ phase: 'anonymous', goneReason: undefined });
  rig.account.nextResult('link', { kind: 'link', status: 'failed', error: { kind: 'brand_new' as never } });
  await rig.controller.link('google');
  rig.account.nextResult('restore_merge', { kind: 'restore_merge', status: 'failed', error: { kind: 'network' } });
  await rig.controller.restoreIntoLinked('google');
  rig.settings.failNextSave('save_failed');
  rig.controller.updateSettings(next(10), 'S9', 'playCap'); // S9 は出ていない → 離れたあとの失敗
  await flush();
  rig.settings.failNextSave('save_failed');
  rig.controller.updateSettings(next(20), 'S9', 'playCap');
  await flush();
  rig.settings.failResets(2);
  await rig.account.deviceDeleted().catch(() => undefined); // 2 回失敗 → 聞き手が投げる（U6 が次の起動で知らせ直す）
  rig.account.setView({ readStatus: 'unreadable' });
  await rig.controller.rereadAccountState();
  await rig.controller.start(); // 読めなかった間：U6 を呼ばず、警告
  await flush();
}

const snapshot = (rig: TestRig) => JSON.parse(JSON.stringify(rig.controller.getState()));

describe('UT-16: ログの流れ全体', () => {
  it('(a) 出し口が投げる偽物でも、流れ全体の結果が、出し口が働くときと同じ（状態・U6 の呼び出し・設定）', async () => {
    const normal = createRig({ logSink: createLogSink(() => undefined) });
    const throwing = createRig({
      logSink: createLogSink(() => {
        throw new Error('sink down');
      }),
    });
    await flow(normal);
    await flow(throwing);
    expect(snapshot(throwing)).toEqual(snapshot(normal));
    expect(throwing.account.counts).toEqual(normal.account.counts);
    expect(throwing.settings.counts).toEqual(normal.settings.counts);
    expect(throwing.records.counts).toEqual(normal.records.counts);
  });

  it('(b) 同じ知らない goneReason を 10 回受けても、ログは 1 つ（unknown_value の 1 つの組）', async () => {
    const lines: string[] = [];
    const rig = createRig({ logSink: createLogSink((l) => void lines.push(l)) });
    await rig.bootReady({ phase: 'gone' });
    for (let i = 0; i < 10; i += 1) rig.account.setView({ phase: 'gone', goneReason: 'strange' as never });
    expect(lines.filter((l) => l.includes('unknown_value') && l.includes('field=goneReason'))).toHaveLength(1);
  });

  it('(c) 保存を 3 回続けて失敗するとログは 1 つ。成功したあとにまた失敗させると 2 つ目', async () => {
    const lines: string[] = [];
    const rig = createRig({ logSink: createLogSink((l) => void lines.push(l)) });
    await rig.bootReady({ phase: 'anonymous' });
    const failed = async (n: number) => {
      rig.settings.failNextSave('save_failed');
      rig.controller.updateSettings(next(n), 'S9', 'playCap'); // 画面が出ていない → 離れたあとの失敗の警告
      await flush();
    };
    await failed(10);
    await failed(20);
    await failed(30);
    const count = () => lines.filter((l) => l.includes('save_failed_after_leave')).length;
    expect(count()).toBe(1);
    rig.controller.updateSettings(next(40), 'S9', 'playCap'); // 成功
    await flush();
    await failed(50);
    expect(count()).toBe(2);
  });

  it('(d) 出し口を作り直すと（アプリを起こし直したのと同じ）、同じ警告が、また 1 つ出る', async () => {
    const run = async () => {
      const lines: string[] = [];
      const rig = createRig({ logSink: createLogSink((l) => void lines.push(l)) });
      await rig.bootReady({ phase: 'gone' });
      rig.account.setView({ phase: 'gone', goneReason: 'strange' as never });
      return lines.filter((l) => l.includes('field=goneReason')).length;
    };
    expect(await run()).toBe(1);
    expect(await run()).toBe(1);
  });

  it('(e) 試しのアドレス・ID・メモの文字・アクセスの文字を持つ偽物で、全部の流れを通しても、出し口の偽物に、その文字が一度も出ない。行はすべて [app] で始まる', async () => {
    const lines: string[] = [];
    const rig = createRig({ logSink: createLogSink((l) => void lines.push(l)) });
    // 記録のメモ・アクセスの文字を、偽物の中に置く（出し口へは、渡ってはならない）
    rig.records.setRecordState('MEMO-SECRET-TEXT', 'kept');
    rig.account.setView({} as never);
    await flow(rig, true);
    expect(lines.length).toBeGreaterThan(0); // 空の確かめにならない（警告は出ている）
    const all = lines.join('\n');
    for (const secret of SECRETS) expect(all).not.toContain(secret);
    for (const line of lines) expect(line.startsWith('[app] ')).toBe(true);
    // 画面の状態の側にも、アドレスは「画面に出す所」だけ（ログに出さない決めの確かめは上）。ID は画面の状態に持たない
    expect(JSON.stringify(rig.controller.getState().account.account)).not.toContain('user-secret-123');
  });

  it('流れの中で出た警告の種類（偽物の出し口で数える）：知らない値・要求の取り下げ・離れたあとの保存の失敗・消すの失敗・読めなかった画面', async () => {
    const rig = createRig();
    await flow(rig);
    for (const event of ['unknown_value', 'request_dropped', 'save_failed_after_leave', 'reset_failed', 'state_unreadable'] as const) {
      expect({ event, n: rig.log.count(event) }).toEqual({ event, n: expect.any(Number) });
      expect(rig.log.count(event)).toBeGreaterThan(0);
    }
  });
});
