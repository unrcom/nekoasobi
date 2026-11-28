/**
 * 橋（modules/look-detector/index.ts）のテスト。ネイティブの部品そのものは jest では動かさず、
 * `expo-modules-core` の `requireOptionalNativeModule` を模して、橋の出口（許可リスト方式・誤りの名前）を見る。
 */
import { requireOptionalNativeModule } from 'expo-modules-core';

import { LookDetectorError, capability, detect, isLookDetectorAvailable, resetLookDetectorModuleForTest } from '../../modules/look-detector';

jest.mock('expo-modules-core', () => ({ requireOptionalNativeModule: jest.fn() }));

const mockRequire = requireOptionalNativeModule as jest.Mock;

function withNative(native: { detect?: jest.Mock; capability?: jest.Mock } | null) {
  resetLookDetectorModuleForTest();
  mockRequire.mockReturnValue(native);
}

const goodAnswer = { cat: { present: true, looking: 'unknown' }, human: { present: false, looking: 'no' }, ms: 210 };

describe('橋：モジュールがないとき', () => {
  beforeEach(() => withNative(null));

  it('isLookDetectorAvailable が false になる', () => {
    expect(isLookDetectorAvailable()).toBe(false);
  });

  it('detect は、名前だけの誤り（LookDetectorError）を投げる', async () => {
    const error = await detect('1', 'up', false).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LookDetectorError);
    expect((error as LookDetectorError).code).toBe('detector_failed');
  });

  it('capability は、no_native_module の理由を返す', async () => {
    expect(await capability()).toEqual({ ok: false, reason: 'no_native_module' });
  });
});

describe('橋：モジュールがあるとき', () => {
  it('detect は、ネイティブの答えを、決まった形で返す', async () => {
    const native = { detect: jest.fn().mockResolvedValue(goodAnswer) };
    withNative(native);
    expect(isLookDetectorAvailable()).toBe(true);
    await expect(detect('123', 'down', true)).resolves.toEqual(goodAnswer);
    expect(native.detect).toHaveBeenCalledWith('123', 'down', true);
  });

  it('ネイティブが時間を返さないとき（iOS）は、JS の側で測った時間を入れる。返すとき（Android）は、そちらを使う', async () => {
    const noMs = { cat: { present: false, looking: 'no' }, human: { present: false, looking: 'no' } };
    withNative({ detect: jest.fn().mockResolvedValue(noMs) });
    const measured = await detect('1', 'up', false);
    expect(measured.ms).not.toBeNull();
    expect(measured.ms).toBeGreaterThanOrEqual(0);
    withNative({ detect: jest.fn().mockResolvedValue({ ...noMs, ms: 321 }) });
    expect((await detect('1', 'up', false)).ms).toBe(321);
  });

  it('余分な項目（点数・位置など）つきの答えは、橋の外に出ない', async () => {
    const raw = {
      cat: { present: true, looking: 'unknown', score: 0.93, box: [1, 2, 3, 4] },
      human: { present: true, looking: 'yes', yaw: 12.5 },
      ms: 200,
      note: 'secret',
    };
    withNative({ detect: jest.fn().mockResolvedValue(raw) });
    const answer = await detect('1', 'up', false);
    const text = JSON.stringify(answer);
    for (const leaked of ['score', 'box', 'yaw', 'note', 'secret', '0.93']) expect(text).not.toContain(leaked);
    expect(Object.keys(answer).sort()).toEqual(['cat', 'human', 'ms']);
  });

  it('形が合わない答え（古い形など）は bad_answer の誤りになる', async () => {
    withNative({ detect: jest.fn().mockResolvedValue({ supported: true, cat: { present: true, looking: true }, human: { present: false, looking: false } }) });
    await expect(detect('1', 'up', false)).rejects.toMatchObject({ code: 'bad_answer' });
  });

  it('ネイティブの誤りの文は、名前に直り、文は外に出ない', async () => {
    const long = `Call to function 'LookDetector.detect' has been rejected.\n→ Caused by: frame_failed ${'x'.repeat(400)} /Users/someone/path`;
    withNative({ detect: jest.fn().mockRejectedValue(new Error(long)) });
    const error = (await detect('1', 'up', false).catch((e: unknown) => e)) as LookDetectorError;
    expect(error).toBeInstanceOf(LookDetectorError);
    expect(error.code).toBe('frame_failed');
    expect(error.message).toBe('frame_failed');
  });

  it('名前に当たらない誤りは unknown になる', async () => {
    withNative({ detect: jest.fn().mockRejectedValue(new Error('なにか')) });
    await expect(detect('1', 'up', false)).rejects.toMatchObject({ code: 'unknown' });
  });
});

describe('橋：capability', () => {
  it.each([
    ['ios', { platform: 'ios', catPresence: true, catLooking: true, humanPresence: true, humanLooking: true }],
    ['android', { platform: 'android', catPresence: true, catLooking: false, humanPresence: true, humanLooking: true }],
  ])('%s は、見分けの力を返す', async (platform, expected) => {
    withNative({ capability: jest.fn().mockResolvedValue({ ok: true, platform }) });
    expect(await capability()).toEqual({ ok: true, capability: expected });
  });

  it.each(['os_too_old', 'detector_load_failed'])('ok: false の理由 %s は、そのまま写す', async (reason) => {
    withNative({ capability: jest.fn().mockResolvedValue({ ok: false, reason }) });
    expect(await capability()).toEqual({ ok: false, reason });
  });

  it('知らない理由や形が合わない答え・誤りは、detector_load_failed にする', async () => {
    withNative({ capability: jest.fn().mockResolvedValue({ ok: false, reason: 'なにか長い文章' }) });
    expect(await capability()).toEqual({ ok: false, reason: 'detector_load_failed' });
    withNative({ capability: jest.fn().mockResolvedValue({ ok: true, platform: 'windows' }) });
    expect(await capability()).toEqual({ ok: false, reason: 'detector_load_failed' });
    withNative({ capability: jest.fn().mockRejectedValue(new Error('boom')) });
    expect(await capability()).toEqual({ ok: false, reason: 'detector_load_failed' });
  });
});
