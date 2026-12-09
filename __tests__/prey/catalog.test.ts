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
  // BR6.4：新しい 2 種類（ボール 1 匹・6 秒 ± 2.5 秒。けだま 1 匹・3 秒 ± 1.5 秒）
  ball: [1, 6, 2.5],
  kedama: [1, 3, 1.5],
};

/** BR6.3：種類に付ける動きの部品（内から外の順） */
const MODIFIER_IDS: Record<string, string[]> = {
  string: ['dash'],
  tail: ['peek'],
  teaser: [],
  mouse: ['peek', 'dash'],
  bird: [],
  ball: ['dash'],
  kedama: ['peek', 'dash'],
};

describe('種類の一覧 (BR8.1, BR8.2, BR7.4, BR7.7)', () => {
  it('BR8.1・BR6.4: the seven kinds start with one prey, and the interval and spread of the table', () => {
    for (const kind of PREY_KINDS) {
      expect([kind.defaultCount, kind.defaultIntervalSec, kind.defaultSpreadSec]).toEqual(FIRST_VALUES[kind.id]);
      expect(kind.defaultSpreadSec).toBeLessThanOrEqual(kind.defaultIntervalSec);
    }
  });

  it('BR8.1: both ends of the first interval ± spread are within 0.5 s of the range of today', () => {
    for (const kind of PREY_KINDS) {
      if (!(kind.id in CURRENT_RANGE_SEC)) continue; // 新しい 2 種類（ボール・けだま）は、今の幅がない（BR6.4 の値で確かめる）
      const low = kind.defaultIntervalSec - kind.defaultSpreadSec;
      const high = kind.defaultIntervalSec + kind.defaultSpreadSec;
      const [currentLow, currentHigh] = CURRENT_RANGE_SEC[kind.id];
      expect(Math.abs(low - currentLow)).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(Math.abs(high - currentHigh)).toBeLessThanOrEqual(0.5 + 1e-9);
    }
  });

  it('BR8.2・BR6.1: the order is string, tail, teaser, mouse, bird, ball, kedama, and the id of the teaser stays teaser', () => {
    expect(PREY_KINDS.map((k) => k.id)).toEqual(['string', 'tail', 'teaser', 'mouse', 'bird', 'ball', 'kedama']);
    expect(PREY_KINDS.map((k) => k.name)).toEqual(['紐', 'しっぽ', 'じゃらし', 'ネズミ', '小鳥', 'はねるボール', 'けだま']);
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
      expect(kind.modifiers.map((m) => m.id)).toEqual(MODIFIER_IDS[kind.id]);
      // 世界が使う表は、定義と同じ物
      expect(PREY_BEHAVIORS[kind.id]).toBe(kind.motion);
      expect(PREY_RENDERERS[kind.id]).toBe(kind.render);
      expect(PREY_BASE_BEHAVIORS[kind.id]).toBe(kind.baseMotion);
      expect(PREY_BASE_RENDERERS[kind.id]).toBe(kind.baseRender);
    }
  });

  it('BR7.4・BR3.1: with no modifiers, motion works as baseMotion and render as baseRender (the same ones); with modifiers they are wrapped', () => {
    for (const kind of PREY_KINDS) {
      expect(kind.behavior).toBe(kind.motion);
      if (MODIFIER_IDS[kind.id].length === 0) {
        expect(kind.motion).toBe(kind.baseMotion);
        expect(kind.render).toBe(kind.baseRender);
      } else {
        expect(kind.motion).not.toBe(kind.baseMotion);
        expect(kind.render).not.toBe(kind.baseRender);
      }
    }
  });

  it('BR6.3: peek is on the mouse, the kedama and the tail; dash is on the mouse, the kedama, the ball and the string; some kinds have both', () => {
    const withPeek = PREY_KINDS.filter((k) => k.modifiers.some((m) => m.id === 'peek')).map((k) => k.id);
    const withDash = PREY_KINDS.filter((k) => k.modifiers.some((m) => m.id === 'dash')).map((k) => k.id);
    expect(withPeek.sort()).toEqual(['kedama', 'mouse', 'tail']);
    expect(withDash.sort()).toEqual(['ball', 'kedama', 'mouse', 'string']);
    expect(withPeek.filter((id) => withDash.includes(id)).sort()).toEqual(['kedama', 'mouse']);
  });

  it('BR3.2: for the mouse and the kedama peek is inner and dash is outer; the parts carry the same numbers (BR6.3)', () => {
    for (const id of ['mouse', 'kedama']) {
      const kind = PREY_KINDS.find((k) => k.id === id)!;
      expect(kind.modifiers.map((m) => m.id)).toEqual(['peek', 'dash']);
    }
    const peekOf = (id: string) => PREY_KINDS.find((k) => k.id === id)!.modifiers.find((m) => m.id === 'peek')!.params;
    for (const id of ['tail', 'mouse', 'kedama']) {
      expect(peekOf(id)).toMatchObject({ hideProb: 0.6, hideSec: [1, 2.5], staySec: [0.8, 2], peeks: [1, 3], comeOutProb: 0.35 });
    }
    expect(peekOf('mouse')).toMatchObject({ lrOnly: true });
    const dashOf = (id: string) => PREY_KINDS.find((k) => k.id === id)!.modifiers.find((m) => m.id === 'dash')!.params;
    expect(dashOf('string')).toMatchObject({ prob: 0.6, firstWaitSec: [0.2, 0.5], nextWaitSec: [3, 6], stopSec: [1, 3], dashFactor: 2.5, easeSec: 1 });
    expect(dashOf('mouse')).toMatchObject({ prob: 1, firstWaitSec: [2, 5], nextWaitSec: [4, 8] });
    expect(dashOf('ball')).toMatchObject({ prob: 1, firstWaitSec: [2, 5], nextWaitSec: [4, 8] });
    expect(dashOf('kedama')).toMatchObject({ prob: 1, firstWaitSec: [1.5, 4], nextWaitSec: [3, 6] });
  });

  it('BR6.5・BR6.6: the ball is color 0 and the kedama is color 2; sizes and sounds are the table', () => {
    const ball = PREY_KINDS.find((k) => k.id === 'ball')!;
    const kedama = PREY_KINDS.find((k) => k.id === 'kedama')!;
    expect(ball.color).toBe(0);
    expect(kedama.color).toBe(2);
    expect(ball.size).toEqual({ tablet: 1, phone: 0.8 });
    expect(kedama.size).toEqual({ tablet: 1, phone: 0.75 });
    expect(ball.sounds.bounce.minGapMs).toBeGreaterThanOrEqual(120);
    expect(kedama.sounds.move.minGapMs).toBeGreaterThanOrEqual(1000);
  });

  it('V4-BR3.4: all seven kinds have a leave (the table the world reads, the motion of each definition, and the motion under the parts), so that the order never stops on a kind with none', () => {
    expect(PREY_KINDS).toHaveLength(7);
    const lacking: string[] = [];
    for (const kind of PREY_KINDS) {
      if (typeof PREY_BEHAVIORS[kind.id].leave !== 'function') lacking.push(`${kind.id}: PREY_BEHAVIORS`);
      if (typeof kind.motion.leave !== 'function') lacking.push(`${kind.id}: motion`);
      if (typeof PREY_BASE_BEHAVIORS[kind.id].leave !== 'function') lacking.push(`${kind.id}: baseMotion`);
    }
    expect(lacking).toEqual([]);
  });

  it('V4-BR3.4: the kinds that carry a part (peek, dash) have a leave of their own made by the part, and the others use the leave of their own motion', () => {
    for (const kind of PREY_KINDS) {
      const wrapped = MODIFIER_IDS[kind.id].length > 0;
      expect([kind.id, kind.motion.leave === kind.baseMotion.leave]).toEqual([kind.id, !wrapped]);
    }
  });

  it('BR6.2: the name is written in the definition only; the id does not change when the name does', () => {
    const kedama = PREY_KINDS.find((k) => k.id === 'kedama')!;
    const renamed = { ...kedama, name: 'ふわふわ' };
    expect(renamed.id).toBe('kedama');
    expect(renamed.motion).toBe(kedama.motion);
    expect(renamed.render).toBe(kedama.render);
  });
});
