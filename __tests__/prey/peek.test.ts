import { KEDAMA_NOTE_BASE, kedamaBehavior, type KedamaState } from '../../src/prey/behaviors/kedama';
import { MOUSE_PEEK_DEPTH, mouseBehavior, type MouseAgentState } from '../../src/prey/behaviors/mouse';
import { alongOf, outermostEdge } from '../../src/prey/behaviors/peekGeometry';
import { peekModifier, readPeekParams, validatePeekParams, type PeekState } from '../../src/prey/behaviors/peek';
import { strandBehavior, type ToyAgentState } from '../../src/prey/behaviors/strand';
import type { ModifiedState, VisibleRect } from '../../src/prey/types';
import { DASH_USE, DT, FIELD, FULL, PEEK_USE, STEP_MS, ctxOf, makeNotes, seeded, seq, wrapped } from '../helpers/preyRig';

const kedama = (extra: Record<string, unknown> = {}) => wrapped(kedamaBehavior, [PEEK_USE(KEDAMA_NOTE_BASE, extra)], 'kedama');

/** けだまが、左の端の外に出きった形（次に進めると、出きったを返す）にして、peek をかぶせた獲物を返す。 */
function leavingKedama(extra: Record<string, unknown> = {}, size = 1) {
  const m = kedama(extra);
  const s = m.create(ctxOf(size)) as ModifiedState;
  const k = s.inner as KedamaState;
  k.phase = 'leave';
  k.size = size;
  k.center.x = -400;
  k.center.y = 500;
  for (let i = 0; i < k.tail.length; i += 1) {
    k.tail[i].x = -400 - 50 - i * 14 * size;
    k.tail[i].y = 500;
  }
  return { m, s, own: s.own as PeekState, k };
}

/** 出きったを返して、隠れ始めた形まで進める（見込み・回数・長さを決めた乱数で）。 */
function hide(extra: Record<string, unknown> = {}, rand = seq(0.1, 0.5, 0.5), size = 1, vis: VisibleRect = FULL) {
  const r = leavingKedama(extra, size);
  const res = r.m.step(r.s, FIELD, 1000, DT, rand, size, vis);
  return { ...r, res };
}

function drive(m: ReturnType<typeof kedama>, s: ModifiedState, seconds: number, start: number, rand = seq(0.9), dt = DT, size = 1, vis: VisibleRect = FULL) {
  let now = start;
  let done = 0;
  const phases: string[] = [];
  const own = s.own as PeekState;
  for (let i = 0; i < Math.round(seconds * 60); i += 1) {
    now += STEP_MS;
    if (m.step(s, FIELD, now, dt, rand, size, vis).done) done += 1;
    if (phases[phases.length - 1] !== own.phase) phases.push(own.phase);
  }
  return { now, done, phases };
}

describe('BR4.2: 隠れ始める時（出きったとき、6 割の見込み。1 回出ている間に 1 回まで）', () => {
  test('見込みに入ったら、出きったを知らせずに、出ていった端（左）で隠れ始める。端の上の位置は 0.1〜0.9', () => {
    const { res, own, k } = hide();
    expect(res).toEqual({ cue: null, done: false });
    expect(own.phase).toBe('hidden');
    expect(own.used).toBe(true);
    expect(own.edge).toBe('left');
    expect(own.along).toBeGreaterThanOrEqual(0.1);
    expect(own.along).toBeLessThanOrEqual(0.9);
    expect(own.peeksLeft).toBe(2);
    expect(k.phase).toBe('posed');
  });

  test('見込みに入らなければ、出きったを、そのまま世界に知らせる（隠れない）', () => {
    const { res, own } = hide({}, seq(0.9, 0.5, 0.5));
    expect(res.done).toBe(true);
    expect(own.phase).toBe('off');
    expect(own.used).toBe(false);
  });

  test('1 回出ている間に 1 回まで：もう顔を出したあとの出きったは、そのまま知らせる。出る（appear）で戻る', () => {
    const { m, s, own, k } = leavingKedama();
    own.used = true;
    expect(m.step(s, FIELD, 1000, DT, seq(0.1), 1, FULL).done).toBe(true);
    expect(own.phase).toBe('off');
    m.appear(s, FIELD, 2000, seeded(1), 1, FULL);
    expect(own.used).toBe(false);
    expect(k.phase).toBe('enter');
  });

  test('ネズミは左右の端だけ。上下では隠れない（端の選び方）', () => {
    const vis: VisibleRect = { left: 0, top: 0, width: 800, height: 1000 };
    expect(outermostEdge(400, -300, vis, true)).not.toBe('top');
    expect(outermostEdge(400, -300, vis, false)).toBe('top');
    expect(outermostEdge(-50, 500, vis, true)).toBe('left');
    expect(outermostEdge(900, 500, vis, true)).toBe('right');
    expect(alongOf('left', -50, 5, vis)).toBeCloseTo(0.1, 5);
    expect(alongOf('left', -50, 995, vis)).toBeCloseTo(0.9, 5);
  });
});

describe('BR4.3: 隠れている間は、見えず、触れない。元の動きは止めておく', () => {
  test('見えない・今触れる所が空・体は端の外（体の先が端から 20 点外）', () => {
    const { m, s, k } = hide();
    expect(m.isVisible(s)).toBe(false);
    expect(m.touchArea(s, 1).points).toHaveLength(0);
    expect(m.isOnScreen(s, FIELD)).toBe(false);
    expect(m.distanceTo(s, { x: 0, y: 500 })).toBe(Number.POSITIVE_INFINITY);
    expect(k.center.x + 40).toBeLessThanOrEqual(-20 + 1e-6); // 玉の先が端から 20 点外
  });

  test('隠れている間は、元の動きを進めない（体の位置が変わらない）。隠れる長さがたつまで hidden', () => {
    const { m, s, own, k } = hide();
    const x = k.center.x;
    drive(m, s, 0.5, 1000);
    expect(own.phase).toBe('hidden');
    expect(k.center.x).toBe(x);
  });
});

describe('BR4.4: 顔を出す（顔を出す深さまで 1 秒 300 点。体の一部だけが見える）', () => {
  test('隠れる長さがたつと slideIn・深さが増えて peeking。深さは顔を出す深さ ＋ 6 を超えない', () => {
    const { m, s, own } = hide({}, seq(0.1, 0.5, 0));
    let now = 1000;
    let maxDepth = -Infinity;
    const phases: string[] = [];
    for (let i = 0; i < 60 * 6; i += 1) {
      now += STEP_MS;
      m.step(s, FIELD, now, DT, seq(0.9), 1, FULL);
      maxDepth = Math.max(maxDepth, own.depth);
      if (phases[phases.length - 1] !== own.phase) phases.push(own.phase);
    }
    expect(phases.slice(0, 3)).toEqual(['hidden', 'slideIn', 'peeking']);
    expect(maxDepth).toBeLessThanOrEqual(52 + 6 + 1e-9);
    expect(maxDepth).toBeGreaterThan(40);
  });

  test('顔を出している間、体の点が画面の中と外の両方にあり、中にあるのは顔を出す深さ ＋ 6 までの所だけ', () => {
    const { m, s, own, k } = hide({}, seq(0.1, 0.5, 0));
    let now = 1000;
    for (let i = 0; i < 60 * 4 && own.phase !== 'peeking'; i += 1) {
      now += STEP_MS;
      m.step(s, FIELD, now, DT, seq(0.9), 1, FULL);
    }
    expect(own.phase).toBe('peeking');
    const points = [k.center, ...k.tail];
    const inside = points.filter((p) => p.x >= 0);
    const outside = points.filter((p) => p.x < 0);
    expect(inside.length).toBeGreaterThan(0);
    expect(outside.length).toBeGreaterThan(0);
    for (const p of inside) expect(p.x).toBeLessThanOrEqual(52 + 6 + 1e-6);
  });
});

describe('BR4.5: また隠れるか、出てくる（顔を出すのは 1〜3 回）', () => {
  test('とどまる長さ（0.8〜2 秒）がたつと、見込み 0.35 で出てくる：元の動きに release して off に戻る。この出ている間は、もう隠れない', () => {
    const { m, s, own, k } = hide({ comeOutProb: 1 }, seq(0.1, 0.5, 0));
    let now = 1000;
    let sawPeeking = false;
    for (let i = 0; i < 60 * 8 && !(sawPeeking && own.phase === 'off'); i += 1) {
      now += STEP_MS;
      m.step(s, FIELD, now, DT, seq(0.9, 0.1), 1, FULL);
      if (own.phase === 'peeking') sawPeeking = true;
    }
    expect(sawPeeking).toBe(true);
    expect(own.phase).toBe('off');
    expect(k.phase).toBe('enter'); // 元の動きが、中の行き先へ入り始める
    expect(own.used).toBe(true);
  });

  test('出てこなければ引っ込み、回数が残っていれば hidden に戻り、最後の回なら出きったを 1 回知らせる', () => {
    const { m, s, own } = hide({ comeOutProb: 0, peeks: [2, 2] }, seq(0.1, 0.5, 0.5));
    const r = drive(m, s, 40, 1000, seq(0.5));
    expect(r.phases.filter((p) => p === 'hidden').length).toBeGreaterThanOrEqual(2); // 2 回目の隠れ
    expect(r.done).toBe(1);
    expect(own.phase).toBe('exited');
  });

  test('どの乱数でも、顔を出す回数は 1〜3 回（隠れる回数が 3 を超えない）', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const rand = seeded(seed);
      const { m, s } = hide({ comeOutProb: 0 }, rand);
      const r = drive(m, s, 60, 1000, rand);
      expect(r.phases.filter((p) => p === 'peeking').length).toBeLessThanOrEqual(3);
      expect(r.done).toBe(1);
    }
  });
});

describe('BR4.6・BR4.9: 顔を出している間に触れる所（見えている所だけ）。拡大の間も見えている広さの端で顔を出す', () => {
  function peeking(vis: VisibleRect) {
    const r = hide({}, seq(0.1, 0.5, 0), 1, vis);
    let now = 1000;
    for (let i = 0; i < 60 * 4 && r.own.phase !== 'peeking'; i += 1) {
      now += STEP_MS;
      r.m.step(r.s, FIELD, now, DT, seq(0.9), 1, vis);
    }
    return { ...r, now };
  }

  test('点は端の上から内側へ向かう線の上の 3 点（深さの 0.15・0.5・0.9 倍）。半径は 36 と今の深さの小さいほう。顔の上を触ると当たる', () => {
    const { m, s, own } = peeking(FULL);
    const a = m.touchArea(s, 1);
    expect(a.points).toHaveLength(3);
    expect(a.radius).toBeLessThanOrEqual(36);
    expect(a.radius).toBeLessThanOrEqual(own.depth);
    expect(a.points[0].x).toBeCloseTo(own.depth * 0.15, 5);
    expect(a.points[2].x).toBeCloseTo(own.depth * 0.9, 5);
    expect(Math.min(...a.points.map((q) => Math.hypot(q.x - 10, q.y - a.points[0].y)))).toBeLessThanOrEqual(a.radius);
    // 端の外の体の位置を触っても当たらない
    expect(Math.min(...a.points.map((q) => Math.hypot(q.x - -150, q.y - a.points[0].y)))).toBeGreaterThan(a.radius);
  });

  test('深さが 0 以下の間は触れない（顔を出す途中）', () => {
    const { m, s, own } = hide({}, seq(0.1, 0.5, 0));
    own.phase = 'slideIn';
    own.depth = -5;
    expect(m.touchArea(s, 1).points).toHaveLength(0);
  });

  test('飽きの大きさ 1.5：見えている広さの中に顔を出し、触ると当たる。拡大が終わると、次のコマで新しい端に置き直す', () => {
    const zoom: VisibleRect = { left: 133, top: 167, width: 533, height: 667 };
    const { m, s, own, k } = peeking(zoom);
    const a = m.touchArea(s, 1);
    for (const q of a.points) {
      expect(q.x).toBeGreaterThanOrEqual(zoom.left);
      expect(q.x).toBeLessThanOrEqual(zoom.left + zoom.width);
    }
    expect(Math.min(...a.points.map((q) => Math.hypot(q.x - (zoom.left + 20), q.y - a.points[0].y)))).toBeLessThanOrEqual(a.radius);
    // 拡大が終わった：次のコマで、世界の広さの端へ置き直す
    m.step(s, FIELD, 5000, DT, seq(0.9), 1, FULL);
    expect(own.lastVisible).toEqual(FULL);
    expect(k.center.x).toBeLessThan(zoom.left);
  });
});

describe('BR4.7: 顔を出している間に触られた（0.4 秒止まって、素早く引っ込み、もう顔を出さずに出きる）', () => {
  test('peeking で当てると caught・0.4 秒・深さが変わらず、そのあと fleeOut で端の外へ戻って出きったを 1 回', () => {
    const { m, s, own } = hide({}, seq(0.1, 0.5, 0));
    let now = 1000;
    for (let i = 0; i < 60 * 4 && own.phase !== 'peeking'; i += 1) {
      now += STEP_MS;
      m.step(s, FIELD, now, DT, seq(0.9), 1, FULL);
    }
    const depth = own.depth;
    m.startle(s, { x: 20, y: 500 }, FIELD, now, seeded(1), 1);
    expect(own.phase).toBe('caught');
    for (let i = 0; i < 20; i += 1) {
      now += STEP_MS;
      m.step(s, FIELD, now, DT, seq(0.9), 1, FULL);
    }
    expect(own.depth).toBe(depth);
    const r = drive(m, s, 3, now);
    expect(r.phases).toContain('fleeOut');
    expect(r.done).toBe(1);
    expect(own.phase).toBe('exited');
  });

  test('止まっている間にまた当たっても延ばさない。引っ込む途中（fleeOut）に当たると、もう一度 0.4 秒止まる', () => {
    const { m, s, own } = hide({}, seq(0.1, 0.5, 0));
    own.phase = 'peeking';
    own.depth = 52;
    m.startle(s, { x: 20, y: 500 }, FIELD, 2000, seeded(1), 1);
    const until = own.phaseUntil;
    m.startle(s, { x: 20, y: 500 }, FIELD, 2200, seeded(1), 1);
    expect(own.phaseUntil).toBe(until);
    own.phase = 'fleeOut';
    m.startle(s, { x: 20, y: 500 }, FIELD, 3000, seeded(1), 1);
    expect(own.phase).toBe('caught');
    expect(own.phaseUntil).toBe(3400);
  });
});

describe('BR4.8: 1 回の隠れて顔を出す間の長さには上限がある', () => {
  function longest(size: number, dt: number) {
    let worst = 0;
    for (let seed = 1; seed <= 60; seed += 1) {
      const rand = seeded(seed);
      const r = hide({ comeOutProb: 0, hideSec: [2.5, 2.5], staySec: [2, 2], peeks: [3, 3] }, seq(0.1, 0.99, 0.5), size);
      let now = 1000;
      let end = -1;
      for (let i = 0; i < 60 * 40 && end < 0; i += 1) {
        now += STEP_MS;
        if (r.m.step(r.s, FIELD, now, dt, rand, size, FULL).done) end = now;
      }
      // 38 秒の間に出きらないときは、無限に長いとして数える（上の線のテストが落ちる。終わらない誤りを見逃さない。レビュー R-01）
      worst = Math.max(worst, end < 0 ? Number.POSITIVE_INFINITY : (end - 1000) / 1000);
    }
    return worst;
  }

  test('倍率 1 で、約 15 秒（設計の「約 15 秒」。1 コマごとの切りかえの分の 0.2 秒を足して 15.2 秒以下）', () => {
    // いちばん長い組み合わせ（隠れる 2.5 秒・とどまる 2 秒・3 回）は、3 ×（2.5 ＋ 0.24 ＋ 2 ＋ 0.26）＝ 15.0 秒に、コマの区切りの分が足される
    const worst = longest(1, DT);
    expect(worst).toBeGreaterThan(14.5);
    expect(worst).toBeLessThanOrEqual(15.2);
  });

  test('速さ 0.5 倍・大きさ 2 倍でも 20 秒以下（終わること。倍率 1 より長いこと）', () => {
    const worst = longest(2, DT * 0.5);
    expect(Number.isFinite(worst)).toBe(true);
    expect(worst).toBeGreaterThan(15);
    expect(worst).toBeLessThanOrEqual(20);
  });

  test('隠れている間も、世界から見ると out のまま（出きったは最後の 1 回だけ。隠れ始めたときと出てきたときに来ない）', () => {
    const { m, s } = hide({ comeOutProb: 1 });
    const r = drive(m, s, 12, 1000);
    expect(r.done).toBe(0);
  });
});

describe('BR3.3・BR3.7: 部品の状態の戻し方と、使う働き', () => {
  test('requires は 4 つ。働きを 1 つ欠いた動きにかぶせると、種類・部品・働きの名前入りのまちがい', () => {
    expect(peekModifier.requires).toEqual(['bodyAnchor', 'peekDepth', 'placePeek', 'release']);
    const lacking = { ...kedamaBehavior, release: undefined } as never;
    expect(() => wrapped(lacking, [PEEK_USE(48)], 'kedama')).toThrow(/kedama.*peek.*release/);
  });

  test('隠れている間（hidden）・exited は、走り出す部品が使う roaming・stopPoint に「いいえ」を返す。off なら中の答え', () => {
    const m = wrapped(kedamaBehavior, [PEEK_USE(48), DASH_USE(48)], 'kedama');
    const s = m.create(ctxOf()) as ModifiedState;
    const peek = (s.inner as ModifiedState).own as PeekState;
    const k = (s.inner as ModifiedState).inner as KedamaState;
    const roaming = m.roaming as (...a: unknown[]) => boolean;
    const stopPoint = m.stopPoint as (...a: unknown[]) => boolean;
    k.phase = 'roam';
    expect(roaming(s, 1, FIELD, 0)).toBe(true); // 外側の走り出す部品は、顔を出す部品の答えを通す
    peek.phase = 'hidden';
    expect(roaming(s, 1, FIELD, 0)).toBe(false);
    expect(stopPoint(s, 1, FIELD, 0)).toBe(false);
    peek.phase = 'exited';
    expect(roaming(s, 1, FIELD, 0)).toBe(false);
  });

  test('数のまちがい（見込み 1.5・長さが負）を、まとめて返す。正しい数は空', () => {
    const errors = validatePeekParams({ hideProb: 1.5, hideSec: [-1, 2], comeOutProb: 0.35 });
    expect(errors.length).toBeGreaterThanOrEqual(2);
    expect(errors.join('\n')).toMatch(/hideProb/);
    expect(errors.join('\n')).toMatch(/hideSec/);
    expect(validatePeekParams({})).toEqual([]);
    expect(readPeekParams({ lrOnly: true }).lrOnly).toBe(true);
  });
});

describe('BR4.1: しっぽ・ネズミの「顔を出す形に置く」「そこから中へ出ていく」', () => {
  test('しっぽ：頭を端から深さだけ内に、ほかの点を端の外へまっすぐ。release で中へ動き出す（出ていく端を選び直す）', () => {
    const b = strandBehavior('tail');
    const s = b.create(ctxOf()) as ToyAgentState;
    const place = b.placePeek as (...a: unknown[]) => void;
    place(s, 'left', 0.5, 45, 1, FULL);
    expect(s.toy.points[0].x).toBeCloseTo(45, 5);
    expect(s.toy.points[0].y).toBeCloseTo(500, 5);
    for (let i = 1; i < s.toy.points.length; i += 1) expect(s.toy.points[i].x).toBeLessThan(s.toy.points[i - 1].x);
    expect(s.toy.points[s.toy.points.length - 1].x).toBeLessThan(0);
    (b.release as (...a: unknown[]) => void)(s, 'left', 0.5, 1, FULL, FIELD, 1000, seq(0.1, 0.5));
    expect(s.toy.travel?.visible).toBe(true);
    expect(s.toy.travel?.hasBeenInside).toBe(true);
    expect((b.peekDepth as (...a: unknown[]) => number)(s, 1)).toBeCloseTo(45 * 1, 5);
  });

  test('ネズミ：端に直角に内向きに置き、頭の先を深さだけ内に。足は止める。release で走り出し、出ていく時刻を決め直す', () => {
    const s = mouseBehavior.create(ctxOf(2)) as MouseAgentState;
    const m = s.mouse;
    (mouseBehavior.placePeek as (...a: unknown[]) => void)(s, 'right', 0.5, 44, 2, FULL);
    expect(m.vx).toBe(0);
    expect(m.mode).toBe('stop');
    expect(m.dir).toBe(-1);
    expect(m.x).toBeCloseTo(800 + (30 * 2 - 44), 5); // 玉の中心は端の外。頭の先（中心から 60 点内向き）が端から 44 点内
    (mouseBehavior.release as (...a: unknown[]) => void)(s, 'right', 0.5, 2, FULL, FIELD, 5000, seq(0.5));
    expect(m.mode).toBe('run');
    expect(m.vx).toBeLessThan(0);
    expect(m.hasBeenInside).toBe(false);
    expect(m.leaveAt).toBeGreaterThan(5000);
    expect((mouseBehavior.peekDepth as (...a: unknown[]) => number)(s, 2)).toBe(MOUSE_PEEK_DEPTH * 2);
    expect((mouseBehavior.roaming as (...a: unknown[]) => boolean)(s)).toBe(true);
    expect((mouseBehavior.stopPoint as (...a: unknown[]) => boolean)(s)).toBe(false); // 入る前（hasBeenInside が false）
  });
});

describe('T-N5: 顔を出す部品の範囲の外の値（見えている広さ・世界の広さ）', () => {
  test('見えている広さが使えない（幅 0・世界の外にはみ出す）ときは、世界の広さを使い、ログは 1 回（code ＝ 土台 ＋ 5）', () => {
    const notes = makeNotes();
    const { m, s, own } = hide({}, seq(0.1, 0.5, 0));
    own.notes = notes;
    for (const bad of [{ left: 0, top: 0, width: 0, height: 100 }, { left: -10, top: 0, width: 900, height: 1000 }]) {
      expect(() => m.step(s, FIELD, 1100, DT, seq(0.9), 1, bad)).not.toThrow();
      expect(own.lastVisible).toEqual(FULL);
    }
    expect(notes.count).toBe(1);
    expect(notes.codes[0]).toBe(KEDAMA_NOTE_BASE + 5);
  });

  test('広さが使えないとき、そのコマは状態を変えずに返す。今の時刻が数でないときも', () => {
    const { m, s, own } = hide();
    const phase = own.phase;
    expect(m.step(s, { width: 0, height: 5 }, 1100, DT, seq(0.9), 1, FULL)).toEqual({ cue: null, done: false });
    expect(m.step(s, FIELD, Number.NaN, DT, seq(0.9), 1, FULL)).toEqual({ cue: null, done: false });
    expect(own.phase).toBe(phase);
  });
});

describe('V4-BR3.5: 去らせる印（leave）のあとは、顔を出さずに去る（局面ごと）', () => {
  const ask = (r: { m: ReturnType<typeof kedama>; s: ModifiedState }, now = 1000, rand = seeded(1)) => r.m.leave!(r.s, FIELD, now, rand, 1);

  /** 顔を出している途中（peeking・slideIn・slideOut）の形にする。 */
  function showing(phase: 'peeking' | 'slideIn' | 'slideOut', extra: Record<string, unknown> = {}) {
    const r = hide({ comeOutProb: 1, ...extra }, seq(0.1, 0.5, 0));
    r.own.phase = phase;
    r.own.depth = phase === 'slideIn' ? 10 : 40;
    r.own.peeksLeft = 2;
    r.own.phaseUntil = 1000;
    return r;
  }

  test('V4-BR3.5: in the original motion (off) it marks the prey and calls the leave of the inside; the inside kedama goes into its leave phase', () => {
    const { m, s, own, k } = leavingKedama();
    k.phase = 'roam';
    expect(own.leaving).toBe(false);
    expect(m.leave!(s, FIELD, 1000, seeded(1), 1)).toBeNull();
    expect(own.leaving).toBe(true);
    expect(own.phase).toBe('off');
    expect(k.phase).toBe('leave');
  });

  test('V4-BR3.5: the cue of the inside leave is returned in the original motion, and only there', () => {
    const talking = wrapped({ ...kedamaBehavior, leave: () => 'tick' } as never, [PEEK_USE(KEDAMA_NOTE_BASE)], 'kedama');
    const s = talking.create(ctxOf()) as ModifiedState;
    expect(talking.leave!(s, FIELD, 1000, seeded(1), 1)).toBe('tick');
    (s.own as PeekState).phase = 'peeking';
    expect(talking.leave!(s, FIELD, 1000, seeded(1), 1)).toBeNull();
  });

  test('V4-BR3.5: when the original motion finishes after the mark, it does not hide (the same random numbers make it hide without the mark), and no random number is used for it', () => {
    const marked = leavingKedama();
    ask(marked);
    let used = 0;
    const counting = () => {
      used += 1;
      return 0.1;
    };
    const res = marked.m.step(marked.s, FIELD, 1000, DT, counting, 1, FULL);
    expect(res.done).toBe(true);
    expect(marked.own.phase).toBe('off');
    expect(marked.own.used).toBe(false);
    expect(used).toBe(0);
    // 比べる：印のない同じ形は、同じ乱数で隠れる
    const plain = leavingKedama();
    expect(plain.m.step(plain.s, FIELD, 1000, DT, seq(0.1, 0.5, 0.5), 1, FULL).done).toBe(false);
    expect(plain.own.phase).toBe('hidden');
  });

  test('V4-BR3.5: hidden: it only gets the mark, and finishes (done once) in the next frame, with the body outside the edge', () => {
    const r = hide();
    expect(r.own.phase).toBe('hidden');
    expect(ask(r)).toBeNull();
    expect(r.own.leaving).toBe(true);
    expect(r.own.phase).toBe('hidden'); // その場では動かない
    const res = r.m.step(r.s, FIELD, 1016, DT, seq(0.9), 1, FULL);
    expect(res).toEqual({ cue: null, done: true });
    expect(r.own.phase).toBe('exited');
    expect(r.k.center.x + 40).toBeLessThanOrEqual(-20 + 1e-6);
    // 比べる：印がなければ、隠れる長さがたつまで、done は返らない
    const plain = hide();
    expect(plain.m.step(plain.s, FIELD, 1016, DT, seq(0.9), 1, FULL).done).toBe(false);
  });

  test('V4-BR3.5: slideIn and peeking: it draws back (slideOut), the rest of the peeks is 0, and it finishes without coming out, even with the chance of coming out of 1', () => {
    for (const phase of ['slideIn', 'peeking'] as const) {
      const r = showing(phase);
      expect([phase, ask(r)]).toEqual([phase, null]);
      expect(r.own.phase).toBe('slideOut');
      expect(r.own.peeksLeft).toBe(0);
      expect(r.own.leaving).toBe(true);
      const d = drive(r.m, r.s, 3, 1000, seq(0, 0));
      expect([phase, d.done]).toEqual([phase, 1]);
      expect(d.phases).not.toContain('hidden');
      expect(d.phases).not.toContain('peeking');
      expect(r.k.phase).not.toBe('enter'); // 元の動きに release されていない（出てこない）
      expect(r.own.phase).toBe('exited');
    }
  });

  test('V4-BR3.5: slideOut: the rest of the peeks goes to 0, so after drawing back it finishes (without it, it would hide again)', () => {
    const marked = showing('slideOut');
    ask(marked);
    expect(marked.own.peeksLeft).toBe(0);
    expect(marked.own.phase).toBe('slideOut');
    const d = drive(marked.m, marked.s, 3, 1000, seq(0.5));
    expect(d.done).toBe(1);
    expect(d.phases).not.toContain('hidden');
    // 比べる：印がなければ、引っ込んだあと、また隠れる
    const plain = showing('slideOut');
    expect(drive(plain.m, plain.s, 1, 1000, seq(0.5)).phases).toContain('hidden');
  });

  test('V4-BR3.5: caught, fleeOut, exited: nothing is changed (they finish as they did before), and no mark is made', () => {
    for (const phase of ['caught', 'fleeOut', 'exited'] as const) {
      const r = showing('peeking');
      r.own.phase = phase;
      const before = JSON.stringify(r.own);
      expect([phase, ask(r)]).toEqual([phase, null]);
      expect(JSON.stringify(r.own)).toBe(before);
      expect([phase, r.own.leaving]).toEqual([phase, false]);
    }
  });

  test('V4-BR3.5: the mark is taken away when the prey comes out again (appear), so the next step of the same kind hides as before', () => {
    const r = leavingKedama();
    ask(r);
    expect(r.own.leaving).toBe(true);
    r.m.appear(r.s, FIELD, 5000, seeded(1), 1, FULL);
    expect(r.own.leaving).toBe(false);
    expect(r.own.phase).toBe('off');
  });

  test('V4-BR3.4: an inside with no leave is not a failure: the mark is made, nothing is called, and the answer is null', () => {
    const bare = wrapped({ ...kedamaBehavior, leave: undefined } as never, [PEEK_USE(KEDAMA_NOTE_BASE)], 'kedama');
    const s = bare.create(ctxOf()) as ModifiedState;
    expect(() => bare.leave!(s, FIELD, 1000, seeded(1), 1)).not.toThrow();
    expect(bare.leave!(s, FIELD, 1000, seeded(1), 1)).toBeNull();
    expect((s.own as PeekState).leaving).toBe(true);
  });

  test('V4-BR3.5: the tail and the mouse (the other prey with peek) are asked to leave in the same way: the inside leave is called while the state is off', () => {
    const tail = wrapped(strandBehavior('tail'), [PEEK_USE(0)], 'tail');
    const ts = tail.create(ctxOf()) as ModifiedState;
    tail.appear(ts, FIELD, 0, seeded(3), 1, FULL);
    tail.leave!(ts, FIELD, 100, seeded(1), 1);
    expect(((ts.inner as ToyAgentState).toy.startledUntil)).toBeGreaterThan(100);
    const mouse = wrapped(mouseBehavior, [PEEK_USE(0, { lrOnly: true })], 'mouse');
    const ms = mouse.create(ctxOf()) as ModifiedState;
    mouse.appear(ms, FIELD, 0, seeded(3), 1, FULL);
    mouse.leave!(ms, FIELD, 100, seeded(1), 1);
    expect((ms.inner as MouseAgentState).mouse.mode).toBe('leave');
  });
});
