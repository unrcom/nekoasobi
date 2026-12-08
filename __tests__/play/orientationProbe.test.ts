/**
 * 向きの診断（確かめ用）の、値を集める部分（Step 25。`src/play/orientationProbe.ts`）。
 * 偽の向きの部品で、集める順・失敗の名前・読めないときの値を確かめる。本物の端末が何を答えるかは、実機で見る。
 */
import * as ScreenOrientation from 'expo-screen-orientation';

import { errorLabel, nameOf, nextPlayNumber, PROBE_LATER_MS, probeLines, trackProbe, type ProbeValues } from '../../src/play/orientationProbe';
import { orientationProbeOn } from '../../src/play/probeFlag';

const { Orientation, OrientationLock } = ScreenOrientation;
const readLock = ScreenOrientation.getOrientationLockAsync as jest.Mock;
const read = ScreenOrientation.getOrientationAsync as jest.Mock;

describe('Step 25：診断のつけ外し（環境変数 EXPO_PUBLIC_ORIENTATION_PROBE）', () => {
  const saved = process.env.EXPO_PUBLIC_ORIENTATION_PROBE;
  afterEach(() => {
    if (saved === undefined) delete process.env.EXPO_PUBLIC_ORIENTATION_PROBE;
    else process.env.EXPO_PUBLIC_ORIENTATION_PROBE = saved;
  });

  test('立っていない・空・1 以外は、オフ（既定はオフ）', () => {
    delete process.env.EXPO_PUBLIC_ORIENTATION_PROBE;
    expect(orientationProbeOn()).toBe(false);
    for (const v of ['', '0', 'true', 'yes']) {
      process.env.EXPO_PUBLIC_ORIENTATION_PROBE = v;
      expect(orientationProbeOn()).toBe(false);
    }
  });

  test('1 のときだけ、オン', () => {
    process.env.EXPO_PUBLIC_ORIENTATION_PROBE = '1';
    expect(orientationProbeOn()).toBe(true);
  });
});

describe('Step 27：errorLabel（まちがいの名前と code。本文は出さない）', () => {
  test('名前だけ／名前と code／Error でない値は unknown', () => {
    expect(errorLabel(new TypeError('x'))).toBe('TypeError');
    expect(errorLabel(Object.assign(new Error('x'), { code: 'E_CODE' }))).toBe('Error/E_CODE');
    expect(errorLabel(Object.assign(new Error('x'), { code: 42 }))).toBe('Error');
    expect(errorLabel('text')).toBe('unknown');
  });
});

describe('Step 25：診断の値の名前と文', () => {
  test('nameOf：数から、列挙の名前を引く。知らない値は「?値」', () => {
    expect(nameOf(Orientation as unknown as Record<string, number>, Orientation.UNKNOWN)).toBe('UNKNOWN');
    expect(nameOf(OrientationLock as unknown as Record<string, number>, OrientationLock.PORTRAIT)).toBe('PORTRAIT');
    expect(nameOf(Orientation as unknown as Record<string, number>, 99)).toBe('?99');
  });

  test('probeLines：6 つの値が、決まった順の 6 行になる', () => {
    const v: ProbeValues = { play: 1, read: 'UNKNOWN', requested: 'PORTRAIT', after: 'PORTRAIT', later: 'PORTRAIT_UP', failed: 'なし' };
    expect(probeLines(v)).toEqual([
      '遊び 1 回目（起動から）',
      '部品の向き（始め）UNKNOWN',
      '頼んだ固定 PORTRAIT',
      '頼んだあとの部品の固定 PORTRAIT',
      '1 秒後の部品の向き PORTRAIT_UP',
      '失敗 なし',
    ]);
  });

  test('nextPlayNumber：呼ぶたびに 1 つずつ上がる', () => {
    const a = nextPlayNumber();
    expect(nextPlayNumber()).toBe(a + 1);
  });
});

describe('Step 25：trackProbe（値を集める。投げない）', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    readLock.mockReset().mockImplementation(() => Promise.resolve(OrientationLock.PORTRAIT));
    read.mockReset().mockImplementation(() => Promise.resolve(Orientation.PORTRAIT_UP));
  });
  afterEach(() => jest.useRealTimers());

  const start = { play: 1, reading: Promise.resolve(Orientation.UNKNOWN), requested: OrientationLock.PORTRAIT };
  const passed = (fellBack = false, requested: ScreenOrientation.OrientationLock = OrientationLock.PORTRAIT) => Promise.resolve({ requested, fellBack });

  test('始めは、読んだ向き・頼んだ固定だけが分かり、残りは「?」。頼みが済むと失敗なし・頼んだあとが入り、1 秒後に向きが入る', async () => {
    const seen: ProbeValues[] = [];
    trackProbe(start, passed(), (v) => seen.push(v));
    expect(seen[0]).toEqual({ play: 1, read: '?', requested: 'PORTRAIT', after: '?', later: '?', failed: '?' });
    await jest.advanceTimersByTimeAsync(0);
    expect(seen[seen.length - 1]).toMatchObject({ read: 'UNKNOWN', failed: 'なし', after: 'PORTRAIT', later: '?' });
    await jest.advanceTimersByTimeAsync(PROBE_LATER_MS);
    expect(seen[seen.length - 1]).toEqual({ play: 1, read: 'UNKNOWN', requested: 'PORTRAIT', after: 'PORTRAIT', later: 'PORTRAIT_UP', failed: 'なし' });
  });

  test('固定の頼みが失敗したら、失敗の名前だけを入れる（本文は入れない）', async () => {
    const seen: ProbeValues[] = [];
    const error = new Error('secret detail');
    error.name = 'UnsupportedOrientationLockException';
    trackProbe(start, Promise.reject(error), (v) => seen.push(v));
    await jest.advanceTimersByTimeAsync(PROBE_LATER_MS);
    const last = seen[seen.length - 1];
    expect(last.failed).toBe('UnsupportedOrientationLockException');
    expect(JSON.stringify(seen)).not.toContain('secret detail');
  });

  test('頼んだあとの固定・1 秒後の向きが読めなくても、投げず、「読めない」にする', async () => {
    readLock.mockImplementation(() => Promise.reject(new Error('x')));
    read.mockImplementation(() => Promise.reject(new Error('y')));
    const seen: ProbeValues[] = [];
    trackProbe(start, passed(), (v) => seen.push(v));
    await jest.advanceTimersByTimeAsync(PROBE_LATER_MS);
    expect(seen[seen.length - 1]).toMatchObject({ after: '読めない', later: '読めない', failed: 'なし' });
  });

  test('始めの部品の向きが読めなくても、投げず、「読めない」にする。固定の頼みの結果は、そのまま入る', async () => {
    const seen: ProbeValues[] = [];
    trackProbe({ ...start, reading: Promise.reject(new Error('read')) }, passed(), (v) => seen.push(v));
    await jest.advanceTimersByTimeAsync(PROBE_LATER_MS);
    expect(seen[seen.length - 1]).toMatchObject({ read: '読めない', failed: 'なし', requested: 'PORTRAIT' });
  });

  test('縦（上下どちらも可）を断られて縦（上）で頼み直したら、頼んだ固定に「A→B」、失敗の行に頼み直した旨を出す', async () => {
    const seen: ProbeValues[] = [];
    trackProbe(start, passed(true, OrientationLock.PORTRAIT_UP), (v) => seen.push(v));
    await jest.advanceTimersByTimeAsync(PROBE_LATER_MS);
    expect(seen[seen.length - 1]).toMatchObject({ requested: 'PORTRAIT→PORTRAIT_UP', failed: '断られ、頼み直した（縦（上））' });
  });

  test('失敗したときは、まちがいの名前に code も付ける（本文は出さない）', async () => {
    const seen: ProbeValues[] = [];
    const error = Object.assign(new Error('secret detail'), { code: 'ERR_SCREEN_ORIENTATION_UNSUPPORTED' });
    trackProbe(start, Promise.reject(error), (v) => seen.push(v));
    await jest.advanceTimersByTimeAsync(PROBE_LATER_MS);
    expect(seen[seen.length - 1].failed).toBe('Error/ERR_SCREEN_ORIENTATION_UNSUPPORTED');
    expect(JSON.stringify(seen)).not.toContain('secret detail');
  });

  test('表示の側（onValues）が投げても、集めるのは続き、外へ投げない', async () => {
    let calls = 0;
    expect(() =>
      trackProbe(start, passed(), () => {
        calls += 1;
        throw new Error('render');
      }),
    ).not.toThrow();
    await jest.advanceTimersByTimeAsync(PROBE_LATER_MS);
    expect(calls).toBeGreaterThanOrEqual(4);
  });
});
