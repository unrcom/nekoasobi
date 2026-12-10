import {
  crossingPoint,
  isAlphaStroke,
  resample,
  selfIntersections,
  StrokeTracker,
  type Point,
} from '../../src/domain/alphaGesture';
import {
  alphaStroke,
  alphaWithHookStroke,
  circleStroke,
  lineStroke,
  mirroredAlphaStroke,
  reversedStroke,
  rotatedStroke,
  scribbleStroke,
  shapedAlphaStroke,
  spiralStroke,
  tapStroke,
  zigzagStroke,
} from '../fixtures/strokes';

describe('isAlphaStroke (FR3.1, FR3.4)', () => {
  it('recognizes a one-stroke α', () => {
    expect(isAlphaStroke(alphaStroke())).toBe(true);
  });

  it('recognizes an α of any size and with a slightly shaky hand', () => {
    expect(isAlphaStroke(alphaStroke({ scale: 8 }))).toBe(true); // 小さい
    expect(isAlphaStroke(alphaStroke({ scale: 400 }))).toBe(true); // 大きい
    expect(isAlphaStroke(alphaStroke({ jitter: 4 }))).toBe(true); // 少し震える
  });

  it.each([
    ['ぐるぐる（輪が3つ）', scribbleStroke()],
    ['渦巻き', spiralStroke()],
    ['ほぼ閉じた円', circleStroke()],
    ['直線（なでる）', lineStroke()],
    ['ジグザグ（なぞる）', zigzagStroke()],
    ['たたく', tapStroke()],
    ['左右反転した α（右回りの輪）', mirroredAlphaStroke()],
  ])('does not recognize %s', (_name, stroke) => {
    expect(isAlphaStroke(stroke)).toBe(false);
  });

  it('honours an explicit minimum size when one is set', () => {
    expect(isAlphaStroke(alphaStroke({ scale: 8 }), { minSize: 100 })).toBe(false);
  });
});

// 上から書いた α：右上から書き始め、左側に右回りの輪を描いて交差し、右下へ抜ける（`alphaStroke` を逆の端から書いた線）。
const topDownAlpha = (opts: Parameters<typeof alphaStroke>[0] = {}) => reversedStroke(alphaStroke(opts));

/** 輪の点の x の平均と、交差した点の x の差（交差した点の x − 平均）。正なら、輪は交差した点より左にある。 */
function loopOffsetFromCrossing(raw: Point[]): number {
  const pts = resample(raw);
  const crossings = selfIntersections(pts);
  expect(crossings).toHaveLength(1);
  const [i, j] = crossings[0];
  const hit = crossingPoint(pts[i], pts[i + 1], pts[j], pts[j + 1]);
  expect(hit).not.toBeNull();
  const loop = pts.slice(i + 1, j + 1);
  return hit!.x - loop.reduce((sum, p) => sum + p.x, 0) / loop.length;
}

describe('上から書いた α も通る（U7。AC1.4.1〜AC1.4.3）', () => {
  it('recognizes an α written from the top: a clockwise loop on the left of the crossing (AC1.4.2, BR1.3)', () => {
    const stroke = topDownAlpha();
    expect(stroke[0].y).toBeLessThan(stroke[stroke.length - 1].y); // 上から書き始める
    expect(loopOffsetFromCrossing(stroke)).toBeGreaterThan(0); // 輪は交差した点より左にある
    expect(isAlphaStroke(stroke)).toBe(true);
  });

  it('recognizes the top-down α of any size and with a slightly shaky hand (AC1.4.2)', () => {
    expect(isAlphaStroke(topDownAlpha({ scale: 8 }))).toBe(true); // 小さい
    expect(isAlphaStroke(topDownAlpha({ scale: 400 }))).toBe(true); // 大きい
    expect(isAlphaStroke(topDownAlpha({ jitter: 4 }))).toBe(true); // 少し震える
  });

  it.each([15, -15, 30, -30, 80, -80])('recognizes the top-down α tilted %i degrees (BR1.3)', (degrees) => {
    expect(isAlphaStroke(rotatedStroke(topDownAlpha(), degrees))).toBe(true);
  });

  it('keeps recognizing today\'s shapes: written from the lower right, and the one turned 180 degrees with its loop on the right (AC1.4.1, BR1.2)', () => {
    expect(isAlphaStroke(alphaStroke())).toBe(true);
    const turned = rotatedStroke(alphaStroke(), 180); // 輪が右側の左回り
    expect(loopOffsetFromCrossing(turned)).toBeLessThan(0); // 輪は右側にある
    expect(isAlphaStroke(turned)).toBe(true); // それでも左回りなので通る
  });

  it.each([100, -100, 135, -135, 180, -180])(
    'does not recognize the top-down α turned %i degrees, which puts the loop on the right (AC1.4.3, BR2.1)',
    (degrees) => {
      const stroke = rotatedStroke(topDownAlpha(), degrees);
      expect(loopOffsetFromCrossing(stroke)).toBeLessThan(0); // 右回りで、輪は右側
      expect(isAlphaStroke(stroke)).toBe(false);
    },
  );

  it('does not recognize a mirrored α (a clockwise loop on the right), nor any scribble drawn in either direction (AC1.4.3, BR2.1, BR2.2)', () => {
    // 左右反転した α を逆の端から書くと、180 度回した α（輪が右側の左回り）と同じ形で、いまも通る形（BR1.2）。
    // 通さないのは、書いた向きのままの左右反転（輪が右側の右回り）。
    expect(isAlphaStroke(mirroredAlphaStroke())).toBe(false);
    expect(selfIntersections(resample(alphaWithHookStroke()))).toHaveLength(2); // 見本の前提：交差が 2 回
    const notAlpha: Array<[string, Point[]]> = [
      ['α のあとにもう 1 度またぐ線（交差が 2 回）', alphaWithHookStroke()],
      ['ぐるぐる', scribbleStroke()],
      ['渦巻き', spiralStroke()],
      ['ほぼ閉じた円', circleStroke()],
      ['ジグザグ', zigzagStroke()],
      ['直線', lineStroke()],
    ];
    for (const [name, stroke] of notAlpha) {
      expect([name, isAlphaStroke(stroke)]).toEqual([name, false]);
      expect([`${name}（逆向き）`, isAlphaStroke(reversedStroke(stroke))]).toEqual([`${name}（逆向き）`, false]);
    }
    expect(isAlphaStroke(reversedStroke(tapStroke()))).toBe(false);
  });

  it.each([
    ['輪が短い（線全体の 3 割に満たない）', { from: -1.5, to: 1.5, knot: 0.3 }],
    ['書き始めのしっぽが短い（4% に満たない）', { from: -1.03, to: 1.5 }],
    ['書き終わりのしっぽが短い（4% に満たない）', { from: -1.5, to: 1.03 }],
    ['始点と終点が近い（対角線の 25% に満たない）', { from: -1.07, to: 1.07 }],
  ])('does not recognize an α whose %s, written in either direction (BR1.1)', (_name, shape) => {
    const stroke = shapedAlphaStroke(shape);
    expect(isAlphaStroke(stroke)).toBe(false);
    expect(isAlphaStroke(reversedStroke(stroke))).toBe(false);
  });

  it('still recognizes an α whose ends are only just far enough apart (about 26% of the diagonal) (BR1.1)', () => {
    const stroke = shapedAlphaStroke({ from: -1.08, to: 1.08 });
    expect(isAlphaStroke(stroke)).toBe(true);
    expect(isAlphaStroke(reversedStroke(stroke))).toBe(true);
  });

  it('is on the edge when the loop mean equals the crossing: equal is not "on the left" (BR1.4)', () => {
    // 上から書いた α を、ちょうど 90 度回す：輪の x の平均と交差した点の x が、きっかり等しい。
    for (const degrees of [90, -90]) {
      const stroke = rotatedStroke(topDownAlpha(), degrees);
      expect(loopOffsetFromCrossing(stroke)).toBe(0);
      expect(isAlphaStroke(stroke)).toBe(false);
    }
    // 1 度手前なら輪は左側（通る）、1 度向こうなら右側（通らない）。等しいときだけが、境目で偽になる。
    expect(isAlphaStroke(rotatedStroke(topDownAlpha(), 89))).toBe(true);
    expect(isAlphaStroke(rotatedStroke(topDownAlpha(), 91))).toBe(false);
  });

  it('answers "not α" without throwing for too few points, a finger that did not move, or values that are not numbers (BR1.1)', () => {
    expect(isAlphaStroke(topDownAlpha().slice(0, 7))).toBe(false);
    expect(isAlphaStroke(Array.from({ length: 20 }, (_, k) => ({ x: 300, y: 300, t: k * 16 })))).toBe(false);
    expect(isAlphaStroke([])).toBe(false);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      for (const field of ['x', 'y'] as const) {
        for (const base of [alphaStroke(), topDownAlpha()]) {
          const stroke = base.map((p, k) => (k === 30 ? { ...p, [field]: bad } : p));
          expect(() => isAlphaStroke(stroke)).not.toThrow();
          expect(isAlphaStroke(stroke)).toBe(false);
        }
      }
    }
  });

  it('is pure: the same input gives the same answer and the points of the stroke are left untouched (NFR1.2)', () => {
    const stroke = topDownAlpha({ jitter: 4 });
    const before = JSON.stringify(stroke);
    stroke.forEach((p) => Object.freeze(p));
    Object.freeze(stroke);
    const answers = [1, 2, 3].map(() => isAlphaStroke(stroke));
    expect(answers).toEqual([true, true, true]);
    expect(JSON.stringify(stroke)).toBe(before);
  });
});

describe('crossingPoint（交差した 2 本の線分が交わる点）', () => {
  it('returns the point where two crossing segments meet', () => {
    const hit = crossingPoint({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 });
    expect(hit).toEqual({ x: 5, y: 5 });
    const off = crossingPoint({ x: 0, y: 2 }, { x: 8, y: 2 }, { x: 3, y: 0 }, { x: 3, y: 6 });
    expect(off).toEqual({ x: 3, y: 2 });
  });

  it('returns null for parallel segments and for points that are not numbers', () => {
    expect(crossingPoint({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 5 }, { x: 10, y: 5 })).toBeNull();
    expect(crossingPoint({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 0 })).toBeNull();
    expect(crossingPoint({ x: Number.NaN, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toBeNull();
  });
});

function feed(tracker: StrokeTracker, id: string, points: Point[]) {
  tracker.begin(id, points[0]);
  points.slice(1, -1).forEach((p) => tracker.move(id, p));
  return () => tracker.end(id, points[points.length - 1]);
}

describe('StrokeTracker (each finger judged separately)', () => {
  it('recognizes α when one of two simultaneous fingers draws it (FR3.1)', () => {
    const tracker = new StrokeTracker();
    const endPaw = feed(tracker, 'paw', lineStroke({ offsetX: 200 }));
    const endOwner = feed(tracker, 'owner', alphaStroke({ offsetX: 600 }));
    expect(tracker.activeCount).toBe(2);

    expect(endPaw()?.isAlpha).toBe(false);
    expect(endOwner()?.isAlpha).toBe(true);
    expect(tracker.activeCount).toBe(0);
  });

  it('does not mix the points of interleaved fingers', () => {
    const tracker = new StrokeTracker();
    const alpha = alphaStroke();
    const paw = zigzagStroke({ offsetX: 100 });
    tracker.begin('a', alpha[0]);
    tracker.begin('b', paw[0]);
    for (let k = 1; k < alpha.length - 1; k += 1) {
      tracker.move('a', alpha[k]);
      if (paw[k]) tracker.move('b', paw[k]);
    }
    expect(tracker.end('a', alpha[alpha.length - 1])?.isAlpha).toBe(true);
    expect(tracker.end('b', paw[paw.length - 1])?.isAlpha).toBe(false);
  });

  it('ignores the end of a finger it never saw begin', () => {
    expect(new StrokeTracker().end('ghost', { x: 0, y: 0, t: 0 })).toBeNull();
  });
});
