import type { Point } from '../../src/domain/alphaGesture';

/**
 * 「α」の判定のテスト用の軌跡（画面の座標：x は右向き、y は下向き）。
 */

type Options = { scale?: number; offsetX?: number; offsetY?: number; steps?: number; jitter?: number };

function sample(fn: (u: number) => { x: number; y: number }, opts: Options = {}): Point[] {
  const { scale = 100, offsetX = 400, offsetY = 300, steps = 80, jitter = 0 } = opts;
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 2147483647 - 0.5) * 2;
  };
  return Array.from({ length: steps + 1 }, (_, k) => {
    const { x, y } = fn(k / steps);
    return {
      x: offsetX + x * scale + rand() * jitter,
      y: offsetY + y * scale + rand() * jitter,
      t: k * 16,
    };
  });
}

/**
 * 一筆の「α」：右下から書き始め、左側に左回りの輪を描いて交差し、右上へ抜ける。
 * 結節点のある3次曲線 x = s²−1, y = s(s²−1) を、見た目が「α」になるよう y を反転して使う。
 */
export function alphaStroke(opts: Options = {}): Point[] {
  return sample((u) => {
    const s = -1.5 + 3 * u;
    return { x: s * s - 1, y: -(s * (s * s - 1)) };
  }, opts);
}

/**
 * 形を変えた「α」（`alphaStroke` と同じ 3 次曲線 x = s²−k, y = −s(s²−k) の、s の範囲と結節点 k を変える）。
 * 数値の線（輪の長さ・しっぽ・始点と終点の離れ具合）のそれぞれ 1 つだけを満たさない見本を作るのに使う。
 * 輪は s が −√k〜√k の間。s の範囲が √k より外へ出る長さが、しっぽの長さ。
 */
export function shapedAlphaStroke(shape: { from: number; to: number; knot?: number }, opts: Options = {}): Point[] {
  const { from, to, knot = 1 } = shape;
  return sample((u) => {
    const s = from + (to - from) * u;
    return { x: s * s - knot, y: -(s * (s * s - knot)) };
  }, opts);
}

/** 左右を反転した「α」（輪が右回り）。 */
export function mirroredAlphaStroke(opts: Options = {}): Point[] {
  return alphaStroke(opts).map((p) => ({ ...p, x: 2 * (opts.offsetX ?? 400) - p.x }));
}

/**
 * 逆の端から書いた線（点の並びを逆にする）。`alphaStroke` に使うと、上から書いた「α」
 * （右上から書き始め、左側に右回りの輪を描いて交差し、右下へ抜ける）になる。
 * 入力の点は書きかえず、新しい配列を返す。時刻は書き始めから 16 ミリ秒ごとに付け直す。
 */
export function reversedStroke(points: readonly Point[]): Point[] {
  return points
    .map((p) => ({ ...p }))
    .reverse()
    .map((p, k) => ({ ...p, t: k * 16 }));
}

/**
 * 点の並びを、画面の中心（既定は見本の原点 (400, 300)）を軸に、見た目で右へ degrees 度回す
 * （画面は y が下向き）。90 度・180 度のような角は、cos・sin を丸めて、ずれが出ない値にする。
 * 入力の点は書きかえず、新しい配列を返す。
 */
export function rotatedStroke(
  points: readonly Point[],
  degrees: number,
  center: { x: number; y: number } = { x: 400, y: 300 },
): Point[] {
  const radians = (degrees * Math.PI) / 180;
  const exact = (v: number) => (Math.abs(v) < 1e-12 ? 0 : Math.abs(v - 1) < 1e-12 ? 1 : Math.abs(v + 1) < 1e-12 ? -1 : v);
  const cos = exact(Math.cos(radians));
  const sin = exact(Math.sin(radians));
  return points.map((p) => {
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    return { ...p, x: center.x + dx * cos - dy * sin, y: center.y + dx * sin + dy * cos };
  });
}

/**
 * 「α」のあとに、書き終わりの線をもう 1 度またぐ短いかぎ（右へ出て、左へ戻る）を足した線。
 * 交差が 2 回になる。最初の交差の輪だけを見れば「α」に見える（輪の長さ・しっぽ・始点と終点の離れ具合は満たす）ので、
 * 交差の数の条件だけで落ちる見本。
 */
export function alphaWithHookStroke(opts: Options = {}): Point[] {
  const { scale = 100, offsetX = 400, offsetY = 300 } = opts;
  const base = alphaStroke(opts);
  const last = base[base.length - 1];
  const corners = [
    { x: 1.4, y: -1.3 },
    { x: 0.6, y: -1.15 },
  ].map(({ x, y }) => ({ x: offsetX + x * scale, y: offsetY + y * scale }));
  const hook: Point[] = [];
  let from = { x: last.x, y: last.y };
  let t = last.t;
  for (const corner of corners) {
    for (let k = 1; k <= 10; k += 1) {
      t += 16;
      hook.push({ x: from.x + ((corner.x - from.x) * k) / 10, y: from.y + ((corner.y - from.y) * k) / 10, t });
    }
    from = corner;
  }
  return [...base, ...hook];
}

/** ぐるぐる：輪が3つ続く（交差が2回以上）。 */
export function scribbleStroke(opts: Options = {}): Point[] {
  return sample((u) => {
    const theta = u * 6 * Math.PI;
    return { x: Math.cos(theta) * 0.6 + theta * 0.12, y: Math.sin(theta) * 0.6 };
  }, { steps: 160, ...opts });
}

/** 渦巻き（交差なし）。 */
export function spiralStroke(opts: Options = {}): Point[] {
  return sample((u) => {
    const theta = u * 6 * Math.PI;
    const r = 0.1 + theta * 0.05;
    return { x: Math.cos(theta) * r, y: Math.sin(theta) * r };
  }, { steps: 160, ...opts });
}

/** ほぼ閉じた円（始点と終点が近い）。 */
export function circleStroke(opts: Options = {}): Point[] {
  return sample((u) => {
    const theta = u * (2 * Math.PI + 0.2);
    return { x: Math.cos(theta), y: Math.sin(theta) };
  }, opts);
}

/** 直線（なでる）。 */
export function lineStroke(opts: Options = {}): Point[] {
  return sample((u) => ({ x: -1.5 + 3 * u, y: 0.4 * u }), opts);
}

/** ジグザグ（なぞる）。 */
export function zigzagStroke(opts: Options = {}): Point[] {
  return sample((u) => ({ x: -1.5 + 3 * u, y: ((Math.floor(u * 8) % 2 === 0 ? u * 8 % 1 : 1 - (u * 8 % 1)) - 0.5) * 0.6 }), opts);
}

/** たたく（ほとんど動かない）。 */
export function tapStroke(): Point[] {
  return [
    { x: 300, y: 300, t: 0 },
    { x: 301, y: 300, t: 16 },
    { x: 301, y: 301, t: 32 },
  ];
}
