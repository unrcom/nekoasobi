/**
 * 遊びの間の向きの固定の決め方（Step 26。Build and Test の戻り 2）。窓の形（縦か横か）だけで決める。
 * 片側だけの固定（縦の上・縦の逆さ・横の左・横の右）は、決して返さない。
 */
import * as ScreenOrientation from 'expo-screen-orientation';

import { Platform } from 'react-native';

import { lockFor, lockForPlay, warmUpOrientation } from '../../src/play/orientationLock';

const { OrientationLock } = ScreenOrientation;
const lock = ScreenOrientation.lockAsync as jest.Mock;
const unlock = ScreenOrientation.unlockAsync as jest.Mock;
const read = ScreenOrientation.getOrientationAsync as jest.Mock;

const ONE_SIDED = [OrientationLock.PORTRAIT_UP, OrientationLock.PORTRAIT_DOWN, OrientationLock.LANDSCAPE_LEFT, OrientationLock.LANDSCAPE_RIGHT];

describe('lockFor：窓の形だけで決める', () => {
  test.each([
    ['縦（iPhone）', { width: 390, height: 844 }, OrientationLock.PORTRAIT],
    ['横（iPhone）', { width: 844, height: 390 }, OrientationLock.LANDSCAPE],
    ['縦（iPad）', { width: 820, height: 1180 }, OrientationLock.PORTRAIT],
    ['横（iPad）', { width: 1180, height: 820 }, OrientationLock.LANDSCAPE],
    ['正方形（縦として扱う）', { width: 600, height: 600 }, OrientationLock.PORTRAIT],
  ])('%s → 縦なら PORTRAIT・横なら LANDSCAPE', (_name, size, expected) => {
    expect(lockFor(size)).toBe(expected);
  });

  test('どの窓の形でも、片側だけの固定は返さない', () => {
    for (const size of [{ width: 1, height: 2 }, { width: 2, height: 1 }, { width: 5, height: 5 }]) {
      expect(ONE_SIDED).not.toContain(lockFor(size));
    }
  });
});

/** 逆さを含む縦を断る端末（部品の isSupportedByDevice）の、偽物。iPhone でも iPad でも、同じ断り方 */
function refusePortraitBoth() {
  lock.mockImplementation((requested: number) =>
    requested === OrientationLock.PORTRAIT ? Promise.reject(Object.assign(new Error('refused'), { code: 'ERR_SCREEN_ORIENTATION_UNSUPPORTED_ORIENTATION_LOCK' })) : Promise.resolve(),
  );
}

describe('lockForPlay：断られたときだけ、縦（上）で頼み直す（R-17。端末の種類では分けない）', () => {
  beforeEach(() => {
    lock.mockReset().mockImplementation(() => Promise.resolve());
  });
  afterEach(() => {
    jest.restoreAllMocks();
    lock.mockReset().mockImplementation(() => Promise.resolve());
  });

  test('通れば、窓の形の固定を 1 回だけ頼む。頼み直さない', async () => {
    expect(await lockForPlay({ width: 390, height: 844 })).toEqual({ requested: OrientationLock.PORTRAIT, fellBack: false });
    expect(await lockForPlay({ width: 844, height: 390 })).toEqual({ requested: OrientationLock.LANDSCAPE, fellBack: false });
    expect(lock.mock.calls).toEqual([[OrientationLock.PORTRAIT], [OrientationLock.LANDSCAPE]]);
  });

  test.each([
    ['iPhone の大きさ（isPad が偽）', { width: 390, height: 844 }, false],
    ['iPad の大きさ（ホームボタンなし。isPad が真）', { width: 820, height: 1180 }, true],
    ['iPad の大きさ（isPad が偽の端末でも）', { width: 820, height: 1180 }, false],
    ['iPhone の大きさ（isPad が真の端末でも）', { width: 390, height: 844 }, true],
  ])('縦を断られたら、縦（上）で 1 回だけ頼み直して通る。%s（端末の種類で分けない）', async (_name, size, isPad) => {
    // Platform.isPad を、端末の種類として真・偽に変えても、結果は同じ（コードは、端末の種類を見ない）
    jest.spyOn(Platform as unknown as { isPad: boolean }, 'isPad', 'get').mockReturnValue(isPad);
    refusePortraitBoth();
    expect(await lockForPlay(size)).toEqual({ requested: OrientationLock.PORTRAIT_UP, fellBack: true });
    expect(lock.mock.calls).toEqual([[OrientationLock.PORTRAIT], [OrientationLock.PORTRAIT_UP]]);
  });

  test('縦（上）の頼み直しも断られたら、失敗として返す（これ以上、頼み直さない）', async () => {
    lock.mockImplementation(() => Promise.reject(new Error('refused')));
    await expect(lockForPlay({ width: 390, height: 844 })).rejects.toThrow('refused');
    expect(lock).toHaveBeenCalledTimes(2);
  });

  test('横は、断られても頼み直さない（逆さの問題がない）。失敗として返す', async () => {
    lock.mockImplementation(() => Promise.reject(new Error('refused')));
    await expect(lockForPlay({ width: 844, height: 390 })).rejects.toThrow('refused');
    expect(lock.mock.calls).toEqual([[OrientationLock.LANDSCAPE]]);
  });

  test('頼み直しでも、片側だけの固定は、縦（上）だけ（横の左・右・縦の逆さは頼まない）', async () => {
    refusePortraitBoth();
    await lockForPlay({ width: 820, height: 1180 });
    const asked = lock.mock.calls.map((c) => c[0]);
    for (const oneSided of [OrientationLock.PORTRAIT_DOWN, OrientationLock.LANDSCAPE_LEFT, OrientationLock.LANDSCAPE_RIGHT]) expect(asked).not.toContain(oneSided);
  });
});

describe('warmUpOrientation：起動して最初の 1 回（iOS だけ）', () => {
  beforeEach(() => {
    lock.mockReset().mockImplementation(() => Promise.resolve());
  });

  test('縦を断られたら、縦（上）で頼み直して、そのあと固定を解く。失敗にしない', async () => {
    refusePortraitBoth();
    unlock.mockClear();
    await expect(warmUpOrientation('ios', { width: 820, height: 1180 })).resolves.toBeUndefined();
    expect(lock.mock.calls).toEqual([[OrientationLock.PORTRAIT], [OrientationLock.PORTRAIT_UP]]);
    expect(unlock).toHaveBeenCalledTimes(1);
  });
});

describe('warmUpOrientation：起動して最初の 1 回（iOS だけ。基本）', () => {
  beforeEach(() => {
    lock.mockReset().mockImplementation(() => Promise.resolve());
    unlock.mockClear();
    read.mockClear();
  });

  test('iOS：窓の形で固定→解く。部品の向きは読まない', async () => {
    await warmUpOrientation('ios', { width: 1180, height: 820 });
    expect(lock.mock.calls).toEqual([[OrientationLock.LANDSCAPE]]);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
  });

  test('iOS 以外：何も呼ばない', async () => {
    await warmUpOrientation('android', { width: 390, height: 844 });
    await warmUpOrientation('web', { width: 390, height: 844 });
    expect(lock).not.toHaveBeenCalled();
    expect(unlock).not.toHaveBeenCalled();
  });

  test('固定が失敗しても（頼み直しも）、解く頼みは出す。失敗は呼んだ側へ返す', async () => {
    lock.mockImplementation(() => Promise.reject(new Error('lock')));
    await expect(warmUpOrientation('ios', { width: 390, height: 844 })).rejects.toThrow('lock');
    expect(unlock).toHaveBeenCalledTimes(1);
  });
});
