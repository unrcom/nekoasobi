import { PREY_BASE_BEHAVIORS, PREY_BASE_RENDERERS, PREY_BEHAVIORS, PREY_KINDS, PREY_RENDERERS } from '../../src/prey/kinds';
import { toyPalette } from '../../src/prey/kinds/palette';

/** 今の（v0.2 の）出てくるまでの幅（秒）。BR8.1 の初めの値は、この幅の両端から 0.5 秒以内 */
const CURRENT_RANGE_SEC: Record<string, [number, number]> = {
  string: [0.6, 2.4],
  tail: [1, 3.5],
  teaser: [2.5, 6],
  mouse: [7, 17],
  bird: [2, 5],
};

/** BR8.1 の初めの値（数・間・ばらつき） */
const FIRST_VALUES: Record<string, [number, number, number]> = {
  string: [1, 1.5, 1],
  tail: [1, 2.5, 1],
  teaser: [1, 4.5, 2],
  mouse: [1, 12, 5],
  bird: [1, 3.5, 1.5],
};

describe('種類の一覧 (BR8.1, BR8.2, BR7.4, BR7.7)', () => {
  it('BR8.1: the five kinds start with one prey, and the interval and spread of the table', () => {
    for (const kind of PREY_KINDS) {
      expect([kind.defaultCount, kind.defaultIntervalSec, kind.defaultSpreadSec]).toEqual(FIRST_VALUES[kind.id]);
      expect(kind.defaultSpreadSec).toBeLessThanOrEqual(kind.defaultIntervalSec);
    }
  });

  it('BR8.1: both ends of the first interval ± spread are within 0.5 s of the range of today', () => {
    for (const kind of PREY_KINDS) {
      const low = kind.defaultIntervalSec - kind.defaultSpreadSec;
      const high = kind.defaultIntervalSec + kind.defaultSpreadSec;
      const [currentLow, currentHigh] = CURRENT_RANGE_SEC[kind.id];
      expect(Math.abs(low - currentLow)).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(Math.abs(high - currentHigh)).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  });

  it('BR8.2: the order is string, tail, teaser, mouse, bird, and the id of the teaser stays teaser', () => {
    expect(PREY_KINDS.map((k) => k.id)).toEqual(['string', 'tail', 'teaser', 'mouse', 'bird']);
    expect(PREY_KINDS.map((k) => k.name)).toEqual(['紐', 'しっぽ', 'じゃらし', 'ネズミ', '小鳥']);
  });

  it('BR8.2: the name of the teaser is じゃらし, not 猫じゃらし, and the id is still teaser', () => {
    const teaser = PREY_KINDS.find((k) => k.id === 'teaser')!;
    expect(teaser.name).toBe('じゃらし');
    expect(PREY_KINDS.some((k) => k.name.includes('猫'))).toBe(false);
  });

  it('BR7.7: the palette hands the contrast color, #111111 on the dark background and #F5F5F5 on the light one', () => {
    expect(toyPalette('dark').contrast).toBe('#111111');
    expect(toyPalette('light').contrast).toBe('#F5F5F5');
    // 体の色の組は、今のまま（暗い：青・黄・白、明るい：青・黄・黒）
    expect(toyPalette('dark').toys).toEqual(['#3D7BFF', '#F2C230', '#F5F5F5']);
    expect(toyPalette('light').toys).toEqual(['#3D7BFF', '#F2C230', '#111111']);
  });

  it('BR7.4: each definition has motion, render, baseMotion, baseRender, stillPose and modifiers', () => {
    for (const kind of PREY_KINDS) {
      expect(typeof kind.motion.step).toBe('function');
      expect(typeof kind.render).toBe('function');
      expect(typeof kind.baseMotion.step).toBe('function');
      expect(typeof kind.baseRender).toBe('function');
      expect(typeof kind.stillPose).toBe('function');
      expect(kind.modifiers).toEqual([]);
      // 世界が使う表は、定義と同じ物
      expect(PREY_BEHAVIORS[kind.id]).toBe(kind.motion);
      expect(PREY_RENDERERS[kind.id]).toBe(kind.render);
      expect(PREY_BASE_BEHAVIORS[kind.id]).toBe(kind.baseMotion);
      expect(PREY_BASE_RENDERERS[kind.id]).toBe(kind.baseRender);
    }
  });

  it('BR7.4: with no modifiers, motion works as baseMotion and render as baseRender (the same ones)', () => {
    for (const kind of PREY_KINDS) {
      expect(kind.motion).toBe(kind.baseMotion);
      expect(kind.render).toBe(kind.baseRender);
      expect(kind.behavior).toBe(kind.motion);
    }
  });
});
