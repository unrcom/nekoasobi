import { BALL_NOTE_BASE, ballBehavior, ballStillPose, type BallState } from '../../src/prey/behaviors/ball';
import type { CreateContext, Field, NoteSlots } from '../../src/prey/types';

const field: Field = { width: 800, height: 1000 };

function seq(...values: number[]) {
  let i = 0;
  return () => values[i++ % values.length];
}

function makeNotes(): NoteSlots {
  return { seen: [0, 0], count: 0, codes: new Array(64).fill(0), got: new Array(64).fill(0) };
}

function ctx(scale = 1, notes: NoteSlots | null = null): CreateContext {
  return { field, isTablet: true, scale, now: 0, rand: () => 0.5, notes };
}

/** 画面の中ではずんでいる形にする。 */
function bouncing(x = 400, y = 300, vx = 250, vy = 0, size = 1): BallState {
  const s = ballBehavior.create(ctx(size));
  Object.assign(s, { phase: 'bounce', x, y, vx, vy, leaveAt: Number.POSITIVE_INFINITY });
  return s;
}

describe('BR1.1: ボールの出方（端のすぐ外から、上のほうを横に入って落ち始める）', () => {
  test('左の端：x が −半径・高さが 0.2〜0.45 倍の中・横の速さが 220〜320 で右向き・縦の速さ 0・enter', () => {
    const s = ballBehavior.create(ctx());
    ballBehavior.appear(s, field, 1000, seq(0, 0.5, 0.5, 0.5, 0.5), 1);
    expect(s.phase).toBe('enter');
    expect(s.x).toBe(-28);
    expect(s.y).toBeGreaterThanOrEqual(1000 * 0.2);
    expect(s.y).toBeLessThanOrEqual(1000 * 0.45);
    expect(s.vx).toBeGreaterThanOrEqual(220);
    expect(s.vx).toBeLessThanOrEqual(320);
    expect(s.vy).toBe(0);
  });

  test('右の端：x が 幅＋半径・左向き。範囲の外（0 と 0.999）でも、幅に入る', () => {
    const s = ballBehavior.create(ctx());
    ballBehavior.appear(s, field, 1000, seq(0.9, 0.999, 0.999, 0.999, 0.999), 1);
    expect(s.x).toBe(828);
    expect(s.vx).toBeLessThan(0);
    expect(Math.abs(s.vx)).toBeLessThanOrEqual(320);
    expect(s.y).toBeLessThanOrEqual(1000 * 0.45 + 1e-6);
  });

  test('玉が全部画面の中に入ったら bounce になる（左右とも端の内側）', () => {
    const s = ballBehavior.create(ctx());
    ballBehavior.appear(s, field, 0, seq(0, 0, 0, 0, 0), 1);
    let now = 0;
    for (let i = 0; i < 120 && s.phase === 'enter'; i += 1) {
      now += 16;
      ballBehavior.step(s, field, now, 0.016, () => 0.5, 1);
    }
    expect(s.phase).toBe('bounce');
    expect(s.x - 28).toBeGreaterThanOrEqual(0);
  });

  test('出ていない（offstage）間は、何も動かず、見えず、触れない', () => {
    const s = ballBehavior.create(ctx());
    expect(ballBehavior.step(s, field, 10, 0.016, () => 0.5, 1)).toEqual({ cue: null, done: false });
    expect(ballBehavior.isVisible(s)).toBe(false);
    expect(ballBehavior.touchArea(s, 1).points).toHaveLength(0);
    expect(ballBehavior.isOnScreen(s, field)).toBe(false);
  });
});

describe('BR1.2: 重さと床ではずむ（はずむたびに少しずつ低くなる）', () => {
  test('続けてはずむ高さが、0.64 倍ずつ低くなる', () => {
    const s = bouncing(400, 100, 0, 0);
    const peaks: number[] = [];
    let minY = Number.POSITIVE_INFINITY;
    let lastVy = 0;
    let now = 0;
    for (let i = 0; i < 60 * 12 && peaks.length < 4; i += 1) {
      now += 16;
      ballBehavior.step(s, field, now, 1 / 60, () => 0.5, 1);
      minY = Math.min(minY, s.y);
      if (lastVy < 0 && s.vy >= 0) {
        peaks.push(field.height - 28 - s.y); // 頂上の、床からの高さ
        minY = Number.POSITIVE_INFINITY;
      }
      lastVy = s.vy;
    }
    expect(peaks.length).toBeGreaterThanOrEqual(3);
    // 1 つ目の頂上は、落ちた高さの 0.64 倍。2 つ目以降も 0.64 倍ずつ
    expect(peaks[1] / peaks[0]).toBeGreaterThan(0.58);
    expect(peaks[1] / peaks[0]).toBeLessThan(0.7);
    expect(peaks[2] / peaks[1]).toBeGreaterThan(0.58);
    expect(peaks[2] / peaks[1]).toBeLessThan(0.7);
  });

  test('玉は床の上（下の縁が高さ以下）に戻り、床の下には残らない（進める時間 0.75 秒の 1 コマでも）', () => {
    const s = bouncing(400, 800, 0, 900);
    ballBehavior.step(s, field, 1000, 0.75, () => 0.5, 1);
    expect(s.y + 28).toBeLessThanOrEqual(1000 + 1e-6);
  });
});

describe('BR1.3: 低くなりすぎたら、次の 1 回は高くはずむ', () => {
  test('0.8 倍にしたあとの高さが、高さの 0.15 倍より低ければ、0.55〜0.8 倍まで上がる', () => {
    const s = bouncing(400, 1000 - 28 - 1, 250, 120);
    ballBehavior.step(s, field, 100, 1 / 120, seq(0, 0.5, 0.5, 0.5), 1); // 1 回に分けると、はずんだ瞬間の速さのまま見える
    const peak = (s.vy * s.vy) / (2 * 1800);
    expect(peak).toBeGreaterThanOrEqual(1000 * 0.55 - 1);
    expect(peak).toBeLessThanOrEqual(1000 * 0.8 + 1);
    expect(s.vy).toBeLessThan(0);
  });

  test('横の速さの大きさは、220〜320 の中で選び直し、向きはそのまま', () => {
    const s = bouncing(400, 1000 - 28 - 1, -250, 120);
    ballBehavior.step(s, field, 100, 1 / 120, () => 0.9, 1);
    expect(s.vx).toBeLessThan(0);
    expect(Math.abs(s.vx)).toBeGreaterThanOrEqual(220);
    expect(Math.abs(s.vx)).toBeLessThanOrEqual(320);
  });
});

describe('BR1.4: 端ではね返る（突き抜けない）', () => {
  test('左の端に向かって進めると、右向きになって画面の中に戻る', () => {
    const s = bouncing(40, 300, -300, 0);
    ballBehavior.step(s, field, 100, 0.05, () => 0.5, 1);
    expect(s.vx).toBeGreaterThan(0);
    expect(s.x - 28).toBeGreaterThanOrEqual(0);
  });

  test('右の端・上の端でも同じ。進める時間 0.75 秒の 1 コマでも画面の外に残らない', () => {
    const r = bouncing(760, 300, 300, 0);
    ballBehavior.step(r, field, 100, 0.75, () => 0.5, 1);
    expect(r.x + 28).toBeLessThanOrEqual(800 + 1e-6);
    const t = bouncing(400, 40, 0, -2000);
    ballBehavior.step(t, field, 100, 0.75, () => 0.5, 1);
    expect(t.y - 28).toBeGreaterThanOrEqual(-1e-6);
  });

  test('進める時間を 1/120 秒ずつに分ける：10 秒でも 8 回までで、投げない・数でない値を作らない', () => {
    const s = bouncing(400, 300, 300, 100);
    ballBehavior.step(s, field, 100, 10, () => 0.5, 1);
    expect(Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.vx) && Number.isFinite(s.vy)).toBe(true);
    expect(s.x - 28).toBeGreaterThanOrEqual(-1e-6);
    expect(s.x + 28).toBeLessThanOrEqual(800 + 1e-6);
  });

  test('高さ 390 の広さでも、上の端を突き抜けない', () => {
    const small: Field = { width: 800, height: 390 };
    const s = bouncing(400, 100, 250, 0);
    let now = 0;
    for (let i = 0; i < 600; i += 1) {
      now += 16;
      ballBehavior.step(s, small, now, 1 / 60, seq(0.9, 0.5, 0.5, 0.9), 1);
      expect(s.y - 28).toBeGreaterThanOrEqual(-1e-6);
    }
  });
});

describe('BR1.5: ボールが出ていく（決めた時刻のあとに出きったを知らせる）', () => {
  test('決めた時刻の前は bounce のまま・過ぎたら leave・出きったら done が 1 回', () => {
    const s = ballBehavior.create(ctx());
    ballBehavior.appear(s, field, 0, seq(0, 0.5, 0.5, 0.5, 0.5), 1); // 出てから 13 秒
    s.leaveAt = 5000;
    let now = 0;
    let done = 0;
    let leftAt = -1;
    for (let i = 0; i < 60 * 40; i += 1) {
      now += 16;
      const r = ballBehavior.step(s, field, now, 1 / 60, () => 0.5, 1);
      if (now < 5000) expect(s.phase === 'leave').toBe(false);
      if (s.phase === 'leave' && leftAt < 0) leftAt = now;
      if (r.done) done += 1;
    }
    expect(leftAt).toBeGreaterThanOrEqual(5000);
    expect(done).toBe(1);
    expect(s.phase).toBe('offstage');
  });

  test('出てから 10〜16 秒の中で、出ていく時刻が決まる', () => {
    const lo = ballBehavior.create(ctx());
    ballBehavior.appear(lo, field, 2000, () => 0, 1);
    expect(lo.leaveAt).toBeCloseTo(2000 + 10_000, 3);
    const hi = ballBehavior.create(ctx());
    ballBehavior.appear(hi, field, 2000, () => 0.999999, 1);
    expect(hi.leaveAt).toBeLessThanOrEqual(2000 + 16_000);
  });
});

describe('BR1.6: ボールを捕まえた（0.4 秒止まって、離れる向きに逃げる）', () => {
  test('当てると 0.4 秒、位置も速さも変えず、そのあと触った所から離れる向きに跳ねて逃げて出きる', () => {
    const s = bouncing(400, 500, 250, 100);
    ballBehavior.startle(s, { x: 450, y: 500 }, field, 1000, () => 0.5, 1);
    expect(s.phase).toBe('caught');
    const x0 = s.x;
    const y0 = s.y;
    ballBehavior.step(s, field, 1200, 0.1, () => 0.5, 1);
    expect(s.x).toBe(x0);
    expect(s.y).toBe(y0);
    let done = false;
    let now = 1400;
    for (let i = 0; i < 600 && !done; i += 1) {
      now += 16;
      done = ballBehavior.step(s, field, now, 1 / 60, () => 0.5, 1).done;
    }
    expect(done).toBe(true);
    expect(s.fleeDir).toBe(-1); // 触った点（右）から離れる左向き
  });

  test('止まっている間にまた当てても、延ばさない', () => {
    const s = bouncing(400, 500, 250, 0);
    ballBehavior.startle(s, { x: 450, y: 500 }, field, 1000, () => 0.5, 1);
    ballBehavior.startle(s, { x: 350, y: 500 }, field, 1300, () => 0.5, 1);
    expect(s.caughtUntil).toBe(1400);
    expect(s.fleeDir).toBe(-1);
  });

  test('同じ点（または使えない点）なら、今の向きへ逃げる。使えない点は 1 回だけ知らせる', () => {
    const notes = makeNotes();
    const s = bouncing(400, 500, -250, 0);
    s.notes = notes;
    ballBehavior.startle(s, { x: Number.NaN, y: 0 }, field, 1000, () => 0.5, 1);
    expect(s.fleeDir).toBe(-1);
    expect(notes.count).toBe(1);
    expect(notes.codes[0]).toBe(BALL_NOTE_BASE + 7);
  });
});

describe('BR1.7: ボールの大きさ・当たる範囲・音', () => {
  test('大きさ 2 倍で、半径（描く）と当たる範囲がちょうど 2 倍。重さ・横の速さ・はずむ高さは同じ', () => {
    const a = bouncing(400, 300, 250, 0, 1);
    const b = bouncing(400, 300, 250, 0, 2);
    expect(ballBehavior.hitRadius(b, 2)).toBe(ballBehavior.hitRadius(a, 1) * 2);
    expect(ballBehavior.touchArea(a, 1).radius).toBe(40);
    expect(ballBehavior.touchArea(b, 2).radius).toBe(80);
    expect(ballBehavior.touchArea(a, 1).points).toHaveLength(1);
    // 横の速さは大きさで変わらない
    ballBehavior.step(a, field, 100, 0.1, () => 0.5, 1);
    ballBehavior.step(b, field, 100, 0.1, () => 0.5, 2);
    expect(b.vx).toBe(a.vx);
  });

  test('床ではずんで、玉が画面の中に見えていれば、合図 bounce を返す。はずまないコマは null', () => {
    const s = bouncing(400, 1000 - 28 - 2, 250, 300);
    const r = ballBehavior.step(s, field, 100, 1 / 60, () => 0.5, 1);
    expect(r.cue).toBe('bounce');
    const calm = bouncing(400, 300, 250, 0);
    expect(ballBehavior.step(calm, field, 100, 1 / 60, () => 0.5, 1).cue).toBeNull();
  });

  test('画面の外で床ではずんでも、音の合図を返さない', () => {
    const s = bouncing(-500, 1000 - 28 - 2, 0, 300);
    s.phase = 'leave';
    const r = ballBehavior.step(s, field, 100, 1 / 60, () => 0.5, 1);
    expect(r.cue).toBeNull();
  });
});

describe('BR5.5: ボールは、宙で止まらず、床ではずんだ時に止まる', () => {
  test('動き回っている ＝ bounce。止まるのによい時 ＝ bounce で、このコマで床ではずんだ', () => {
    const s = bouncing(400, 300, 250, 0);
    expect(ballBehavior.roaming(s)).toBe(true);
    expect(ballBehavior.stopPoint(s)).toBe(false);
    const floor = bouncing(400, 1000 - 28 - 2, 250, 300);
    ballBehavior.step(floor, field, 100, 1 / 60, () => 0.5, 1);
    expect(ballBehavior.stopPoint(floor)).toBe(true);
    const leaving = bouncing(400, 300, 250, 0);
    leaving.phase = 'leave';
    expect(ballBehavior.roaming(leaving)).toBe(false);
  });
});

describe('BR6.7: ボールの止まった形', () => {
  test('玉の中心が世界の真ん中・速さ 0・体の点がすべて世界の広さの中。notes は持たない', () => {
    const s = ballStillPose({ bodySize: 2, field });
    expect(s.x).toBe(400);
    expect(s.y).toBe(500);
    expect(s.vx).toBe(0);
    expect(s.vy).toBe(0);
    expect(s.notes).toBeNull();
    const r = 28 * 2;
    expect(s.x - r).toBeGreaterThanOrEqual(0);
    expect(s.x + r).toBeLessThanOrEqual(field.width);
    expect(s.y - r).toBeGreaterThanOrEqual(0);
    expect(s.y + r).toBeLessThanOrEqual(field.height);
  });
});

describe('T-N5: ボールの範囲の外の値は、直して続ける（投げない・数でない値を状態に入れない）', () => {
  test('体の大きさ 0・NaN・−3 は 1 として計算し、ログは 1 回だけ（code ＝ 土台 ＋ 0）', () => {
    const notes = makeNotes();
    const s = bouncing(400, 300, 250, 0);
    s.notes = notes;
    for (const bad of [0, Number.NaN, -3, 0, Number.NaN]) {
      expect(() => ballBehavior.step(s, field, 100, 0.016, () => 0.5, bad)).not.toThrow();
      expect(s.size).toBe(1);
    }
    expect(notes.count).toBe(1);
    expect(notes.codes[0]).toBe(BALL_NOTE_BASE + 0);
  });

  test('進める時間 −1・NaN・Infinity は 0 として扱う（そのコマは進めない）。広さが使えないときは状態を変えない', () => {
    const notes = makeNotes();
    const s = bouncing(400, 300, 250, 0);
    s.notes = notes;
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const x = s.x;
      ballBehavior.step(s, field, 100, bad, () => 0.5, 1);
      expect(s.x).toBe(x);
    }
    expect(notes.codes[0]).toBe(BALL_NOTE_BASE + 1);
    const before = { ...s };
    for (const bad of [{ width: 0, height: 100 }, { width: Number.NaN, height: 100 }, { width: 100, height: -5 }]) {
      expect(ballBehavior.step(s, bad, 100, 0.016, () => 0.5, 1)).toEqual({ cue: null, done: false });
    }
    expect({ ...s, notes: null }).toEqual({ ...before, notes: null });
    expect(notes.count).toBe(2);
    expect(notes.codes[1]).toBe(BALL_NOTE_BASE + 4);
  });

  test('今の時刻が数でないとき、状態を変えない。乱数が範囲の外でも、0〜1 に収めて、数でない値を作らない', () => {
    const notes = makeNotes();
    const s = ballBehavior.create(ctx(1, notes));
    ballBehavior.appear(s, field, 0, () => Number.NaN, 1);
    for (const v of [s.x, s.y, s.vx, s.vy, s.leaveAt]) expect(Number.isFinite(v)).toBe(true);
    const p = bouncing(400, 300, 250, 0);
    p.notes = notes;
    const x = p.x;
    ballBehavior.step(p, field, Number.NaN, 0.016, () => 0.5, 1);
    expect(p.x).toBe(x);
    expect(notes.codes.slice(0, notes.count)).toEqual(expect.arrayContaining([BALL_NOTE_BASE + 2, BALL_NOTE_BASE + 6]));
  });
});

describe('V4-BR3.7: ボールの去る動き（出ていく時刻が来たときと同じ「出ていく」の局面に入る）', () => {
  const leave = (s: BallState, now = 1000, bodySize?: number) => ballBehavior.leave!(s, field, now, () => 0.5, bodySize);

  test('V4-BR3.7: a ball that enters or bounces goes into the leave phase at once, with no sound and without waiting for its own leave time', () => {
    for (const phase of ['enter', 'bounce'] as const) {
      const s = bouncing(400, 300, 250, 0);
      s.phase = phase;
      s.leaveAt = Number.POSITIVE_INFINITY;
      expect([phase, leave(s)]).toEqual([phase, null]);
      expect([phase, s.phase]).toEqual([phase, 'leave']);
    }
  });

  test('V4-BR3.7: caught, flee, leave and offstage are not changed (a caught ball is not freed, a flying ball keeps flying)', () => {
    for (const phase of ['caught', 'flee', 'leave', 'offstage'] as const) {
      const s = bouncing();
      s.phase = phase;
      s.caughtUntil = 1500;
      const before = { ...s, notes: null };
      expect([phase, leave(s)]).toEqual([phase, null]);
      expect({ ...s, notes: null }).toEqual(before);
    }
  });

  test('V4-BR3.7: the ball in the leave phase does not bounce back at the sides, goes out of the field on the side it was going to, and is done once', () => {
    const s = bouncing(700, 300, 250, 0);
    leave(s);
    let now = 1000;
    let done = 0;
    let maxX = 0;
    for (let i = 0; i < 60 * 20 && done === 0; i += 1) {
      now += 16;
      const r = ballBehavior.step(s, field, now, 0.016, () => 0.5, 1);
      maxX = Math.max(maxX, s.x);
      if (r.done) done += 1;
    }
    expect(done).toBe(1);
    expect(maxX).toBeGreaterThan(field.width); // 右の端ではね返らず、外へ出た
    expect(s.phase).toBe('offstage');
    expect(ballBehavior.isVisible(s)).toBe(false);
  });

  test('V4-BR3.7: a ball that was told to leave goes out much sooner than its own leave time (10 to 16 s), and a ball that was not goes on bouncing in the same time', () => {
    const early = bouncing(400, 300, 250, 0);
    early.leaveAt = 1000 + 12_000;
    leave(early);
    const stay = bouncing(400, 300, 250, 0);
    stay.leaveAt = 1000 + 12_000;
    let now = 1000;
    let earlyDone = 0;
    let stayDone = 0;
    for (let i = 0; i < 60 * 6; i += 1) {
      now += 16;
      if (ballBehavior.step(early, field, now, 0.016, () => 0.5, 1).done) earlyDone += 1;
      if (ballBehavior.step(stay, field, now, 0.016, () => 0.5, 1).done) stayDone += 1;
    }
    expect(earlyDone).toBe(1);
    expect(stayDone).toBe(0);
    expect(stay.phase).toBe('bounce');
  });

  test('V4-BR3.7: a touch while leaving is caught for 0.4 s as before (the leave phase is not a state that cannot be touched)', () => {
    const s = bouncing();
    leave(s);
    ballBehavior.startle(s, { x: 0, y: 0 }, field, 2000, () => 0.5, 1);
    expect(s.phase).toBe('caught');
    expect(s.caughtUntil).toBe(2400);
  });

  test('V4-BR3.7: the body size handed to leave is kept, and a size or a time that is out of range is fixed without throwing (log codes of the ball)', () => {
    const notes = makeNotes();
    const s = bouncing();
    s.notes = notes;
    leave(s, 1000, 2.5);
    expect(s.size).toBe(2.5);
    leave(bouncing(), 1000, -3);
    const t = bouncing();
    t.notes = notes;
    leave(t, 1000, Number.NaN);
    expect(t.size).toBe(1);
    expect(notes.codes.slice(0, notes.count)).toContain(BALL_NOTE_BASE + 0);
    const u = bouncing();
    u.notes = notes;
    expect(() => leave(u, Number.NaN)).not.toThrow();
    expect(u.phase).toBe('bounce'); // 時刻が使えないときは、状態を変えない
    expect(notes.codes.slice(0, notes.count)).toContain(BALL_NOTE_BASE + 2);
  });
});
