import { KEDAMA_NOTE_BASE, kedamaBehavior, kedamaStillPose, type KedamaState } from '../../src/prey/behaviors/kedama';
import type { CreateContext, Field, NoteSlots } from '../../src/prey/types';

const field: Field = { width: 800, height: 1000 };
const DT = 1 / 60;
const STEP_MS = 1000 / 60;

function seeded(seed = 7) {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  };
}

function makeNotes(): NoteSlots {
  return { seen: [0, 0], count: 0, codes: new Array(64).fill(0), got: new Array(64).fill(0) };
}

function ctx(scale = 1, notes: NoteSlots | null = null): CreateContext {
  return { field, isTablet: true, scale, now: 0, rand: () => 0.5, notes };
}

/** 動き回っている形（画面の真ん中・右向き・行き先を指定）にする。 */
function roaming(target = { x: 600, y: 500 }, size = 1, leaveAt = Number.POSITIVE_INFINITY): KedamaState {
  const s = kedamaBehavior.create(ctx(size));
  s.center.x = 400;
  s.center.y = 500;
  s.heading = 0;
  s.gaze = 0;
  s.wantHeading = 0;
  s.gazeSettledAt = 0;
  s.target.x = target.x;
  s.target.y = target.y;
  s.phase = 'roam';
  s.leaveAt = leaveAt;
  s.insideInner = true;
  s.wasOnScreen = true;
  for (let i = 0; i < s.tail.length; i += 1) {
    s.tail[i].x = 400 - 38 - i * 14;
    s.tail[i].y = 500;
  }
  return s;
}

function run(s: KedamaState, seconds: number, rand: () => number, start = 0, f: Field = field) {
  let now = start;
  const phases: string[] = [];
  const cues: Array<string | null> = [];
  let done = 0;
  for (let i = 0; i < Math.round(seconds * 60); i += 1) {
    now += STEP_MS;
    const r = kedamaBehavior.step(s, f, now, DT, rand, 1);
    if (phases[phases.length - 1] !== s.phase) phases.push(s.phase);
    if (r.cue) cues.push(r.cue);
    if (r.done) done += 1;
  }
  return { now, phases, cues, done };
}

describe('BR2.4: けだまの出方・動き方・出ていき方', () => {
  test('出る → 入る → 動き回る → 出ていく → 出きった の順で、出きったは 1 回。合図 move は初めて見えたコマの 1 回', () => {
    const s = kedamaBehavior.create(ctx());
    const rand = seeded(11);
    kedamaBehavior.appear(s, field, 0, rand, 1);
    expect(s.phase).toBe('enter');
    const r = run(s, 30, rand);
    expect(r.phases.slice(0, 4)).toEqual(['enter', 'roam', 'leave', 'offstage']);
    expect(r.done).toBe(1);
    expect(r.cues.filter((c) => c === 'move')).toHaveLength(1);
  });

  test('出るとき、玉の縁が端から 8 点外・端の長さの 0.15〜0.85 倍の所・尻尾は外へまっすぐ。4 つの端を同じ割合で選ぶ', () => {
    const edges = new Set<string>();
    for (let k = 0; k < 4; k += 1) {
      const s = kedamaBehavior.create(ctx());
      kedamaBehavior.appear(s, field, 0, (() => {
        const seq = [k / 4 + 0.01, 0.5, 0.5, 0.5, 0.5, 0.5];
        let i = 0;
        return () => seq[i++ % seq.length];
      })(), 1);
      const r = 40;
      const { x, y } = s.center;
      if (y < 0) edges.add('top');
      else if (x > field.width) edges.add('right');
      else if (y > field.height) edges.add('bottom');
      else if (x < 0) edges.add('left');
      const outside = Math.max(-x - r, x - field.width - r, -y - r, y - field.height - r);
      expect(outside).toBeCloseTo(8, 5);
      // 尻尾は玉より外（出てきた端の側）に並ぶ
      const last = s.tail[15];
      expect(Math.hypot(last.x - x, last.y - y)).toBeCloseTo(0.95 * r + 15 * 14, 3);
    }
    expect([...edges].sort()).toEqual(['bottom', 'left', 'right', 'top']);
  });

  test('行き先を 10 回変えても、roam の間は玉が画面の中にある', () => {
    const s = roaming({ x: 600, y: 500 });
    const rand = seeded(5);
    let now = 0;
    let picks = 0;
    let lastTarget = `${s.target.x},${s.target.y}`;
    for (let i = 0; i < 60 * 120 && picks < 10; i += 1) {
      now += STEP_MS;
      kedamaBehavior.step(s, field, now, DT, rand, 1);
      expect(s.phase).toBe('roam');
      expect(s.center.x - 40).toBeGreaterThanOrEqual(-1);
      expect(s.center.x + 40).toBeLessThanOrEqual(field.width + 1);
      expect(s.center.y - 40).toBeGreaterThanOrEqual(-1);
      expect(s.center.y + 40).toBeLessThanOrEqual(field.height + 1);
      const t = `${s.target.x},${s.target.y}`;
      if (t !== lastTarget) {
        picks += 1;
        lastTarget = t;
      }
    }
    expect(picks).toBe(10);
  });

  test('行き先が真後ろのとき、近づくまで着いたとされず、体が約 180 度回ってから着く', () => {
    const s = roaming({ x: 200, y: 500 }); // 後ろ（体は右向き）
    const rand = seeded(3);
    let now = 0;
    let arrivedAt = -1;
    const t0 = `${s.target.x},${s.target.y}`;
    let maxTurn = 0;
    for (let i = 0; i < 60 * 20; i += 1) {
      now += STEP_MS;
      kedamaBehavior.step(s, field, now, DT, rand, 1);
      maxTurn = Math.max(maxTurn, Math.abs(s.heading));
      if (`${s.target.x},${s.target.y}` !== t0) {
        arrivedAt = now;
        break;
      }
    }
    expect(arrivedAt).toBeGreaterThan(0);
    expect(maxTurn).toBeGreaterThan(Math.PI * 0.8); // 約 180 度回った
    expect(Math.hypot(s.target.x - s.center.x, s.target.y - s.center.y)).toBeGreaterThan(0); // 新しい行き先
  });

  test('行き先を選んだコマとその次のコマで、行き先が変わらない。近づいたあとで通り過ぎたら、そのコマで着いたとする', () => {
    const s = roaming({ x: 700, y: 500 });
    const rand = seeded(9);
    const t0 = `${s.target.x},${s.target.y}`;
    kedamaBehavior.step(s, field, 16, DT, rand, 1);
    kedamaBehavior.step(s, field, 33, DT, rand, 1);
    expect(`${s.target.x},${s.target.y}`).toBe(t0);
    // 近づいたあとで、行き先の向こうへ通り過ぎた形
    const p = roaming({ x: 420, y: 500 });
    p.approached = true;
    p.prevTargetDist = 5;
    p.center.x = 430; // 行き先を通り過ぎ（距離 10 > 前のコマの 5）
    const before = `${p.target.x},${p.target.y}`;
    kedamaBehavior.step(p, field, 16, 0, rand, 1);
    expect(`${p.target.x},${p.target.y}`).not.toBe(before);
  });

  test('roam を始めた数コマで、行き先も目玉の向いた時刻も変わらない（内側の四角の外から始まる）', () => {
    const s = kedamaBehavior.create(ctx());
    const rand = seeded(21);
    kedamaBehavior.appear(s, field, 0, rand, 1);
    let now = 0;
    let rem = 0;
    let target = '';
    for (let i = 0; i < 60 * 20; i += 1) {
      now += STEP_MS;
      kedamaBehavior.step(s, field, now, DT, rand, 1);
      if (s.phase === 'roam') {
        if (rem === 0) target = `${s.target.x},${s.target.y}`;
        rem += 1;
        if (rem === 4) break;
      }
    }
    expect(rem).toBe(4);
    expect(`${s.target.x},${s.target.y}`).toBe(target);
  });

  test('出てから 8〜14 秒で leave。近い端の外へ向かい、玉と尻尾が端から 8 点より外に出たら出きった', () => {
    const lo = kedamaBehavior.create(ctx());
    kedamaBehavior.appear(lo, field, 1000, () => 0, 1);
    expect(lo.leaveAt).toBeCloseTo(1000 + 8000, 3);
    const hi = kedamaBehavior.create(ctx());
    kedamaBehavior.appear(hi, field, 1000, () => 0.999999, 1);
    expect(hi.leaveAt).toBeLessThanOrEqual(1000 + 14_000);
    const s = roaming({ x: 600, y: 500 }, 1, 100);
    const r = run(s, 20, seeded(2), 200);
    expect(r.phases).toContain('leave');
    expect(r.done).toBe(1);
  });
});

describe('BR2.2: 目玉が先に新しい向きを見て、少しあとに体が向きを変え始める', () => {
  function firstTurnFrame(speedFactor: number) {
    const s = roaming({ x: 400, y: 100 }); // 真上（90 度）
    s.gaze = 0;
    s.heading = 0;
    s.wantHeading = 0;
    const rand = seeded(1);
    let now = 0;
    let gazeSeenAt = -1;
    let bodyStartAt = -1;
    for (let i = 0; i < 60 * 3; i += 1) {
      now += STEP_MS;
      const h0 = s.heading;
      kedamaBehavior.step(s, field, now, DT * speedFactor, rand, 1);
      if (gazeSeenAt < 0 && Math.abs(s.gaze - s.wantHeading) <= 0.1) gazeSeenAt = now;
      if (bodyStartAt < 0 && Math.abs(s.heading - h0) > 1e-9) {
        bodyStartAt = now;
        return { gazeSeenAt, bodyStartAt, gazeAtBody: Math.abs(s.gaze - s.wantHeading) };
      }
    }
    return { gazeSeenAt, bodyStartAt, gazeAtBody: Number.NaN };
  }

  test('体の向きが変わり始めるコマより前に、見る向きが新しい向き（0.1 ラジアン以内）になっていて、そこから 0.25 秒あと', () => {
    const r = firstTurnFrame(1);
    expect(r.gazeSeenAt).toBeGreaterThan(0);
    expect(r.bodyStartAt).toBeGreaterThanOrEqual(r.gazeSeenAt);
    expect(r.bodyStartAt - r.gazeSeenAt).toBeGreaterThanOrEqual(250 - STEP_MS);
    expect(r.gazeAtBody).toBeLessThanOrEqual(0.1);
  });

  test('速さ 2 倍（進める時間が 2 倍）でも、目玉が先', () => {
    const r = firstTurnFrame(2);
    expect(r.gazeSeenAt).toBeGreaterThan(0);
    expect(r.bodyStartAt).toBeGreaterThanOrEqual(r.gazeSeenAt);
  });

  test('180 度向きを変えるとき・回している途中にもっと新しい向きを選んだときも、目玉からやり直す', () => {
    const s = roaming({ x: 100, y: 500 }); // 後ろ
    const rand = seeded(4);
    let now = 0;
    for (let i = 0; i < 12; i += 1) {
      now += STEP_MS;
      kedamaBehavior.step(s, field, now, DT, rand, 1);
    }
    expect(s.gazeSettledAt).not.toBeNull(); // 目玉が後ろの向きを見終えている
    // 途中で、30 度より大きく違う新しい行き先に替える
    s.target.x = 400;
    s.target.y = 900;
    now += STEP_MS;
    kedamaBehavior.step(s, field, now, DT, rand, 1);
    expect(s.gazeSettledAt === null || (s.gazeSettledAt as number) >= now - 1).toBe(true);
  });

  test('30 度以下のずれでは、目玉からやり直さず、体が回り続ける（待ちをやり直さない）', () => {
    const s = roaming({ x: 600, y: 500 });
    const rand = seeded(8);
    kedamaBehavior.step(s, field, 16, DT, rand, 1);
    const settled = s.gazeSettledAt;
    s.target.y = 520; // 約 5 度のずれ
    kedamaBehavior.step(s, field, 33, DT, rand, 1);
    expect(s.gazeSettledAt).toBe(settled);
  });
});

describe('BR2.3: 尻尾が後ろについてくる（長さは変わらず、持ち手につながない）', () => {
  test('玉が向きを変えても、隣の点どうしがいつも 14 × 体の大きさ。根もとは玉の後ろの 0.95 × r', () => {
    for (const size of [1, 2]) {
      const s = roaming({ x: 600, y: 300 }, size);
      for (let i = 0; i < s.tail.length; i += 1) {
        s.tail[i].x = 400 - 0.95 * 40 * size - i * 14 * size;
        s.tail[i].y = 500;
      }
      const rand = seeded(6);
      let now = 0;
      for (let k = 0; k < 400; k += 1) {
        now += STEP_MS;
        kedamaBehavior.step(s, field, now, DT, rand, size);
        for (let i = 1; i < s.tail.length; i += 1) {
          expect(Math.hypot(s.tail[i].x - s.tail[i - 1].x, s.tail[i].y - s.tail[i - 1].y)).toBeCloseTo(14 * size, 5);
        }
        const root = s.tail[0];
        expect(Math.hypot(root.x - s.center.x, root.y - s.center.y)).toBeCloseTo(0.95 * 40 * size, 5);
      }
    }
  });

  test('玉が向きを変えると、尻尾の先が玉の後ろへ回る。下の端の近くでも、尻尾は画面の下の外の持ち手につながらない', () => {
    const s = roaming({ x: 400, y: 960 });
    s.center.y = 900;
    for (let i = 0; i < s.tail.length; i += 1) s.tail[i].y = 900;
    const rand = seeded(10);
    let now = 0;
    for (let k = 0; k < 600; k += 1) {
      now += STEP_MS;
      kedamaBehavior.step(s, field, now, DT, rand, 1);
    }
    const tip = s.tail[15];
    // 先は玉の向きの反対側にある（後ろ）
    const back = (tip.x - s.center.x) * Math.cos(s.heading) + (tip.y - s.center.y) * Math.sin(s.heading);
    expect(back).toBeLessThan(0);
    // 持ち手（画面の下の外 30 点）に固定されない：先が下の端の外に張り付くことがない
    expect(tip.y).toBeLessThan(field.height + 30 - 1e-3);
  });
});

describe('BR2.5: けだまを捕まえた（0.4 秒止まり、その間に目玉が逃げる向きを見て、逃げる）', () => {
  test('当てると 0.4 秒、位置を変えず、見る向きが逃げる向きになる。そのあと 900 点で逃げて出きる', () => {
    const s = roaming({ x: 600, y: 500 });
    kedamaBehavior.startle(s, { x: 450, y: 500 }, field, 1000, () => 0.5, 1); // 玉の右から触る → 左へ逃げる
    expect(s.phase).toBe('caught');
    const x0 = s.center.x;
    let now = 1000;
    for (let i = 0; i < 20; i += 1) {
      now += STEP_MS;
      kedamaBehavior.step(s, field, now, DT, () => 0.5, 1);
    }
    expect(s.center.x).toBe(x0);
    expect(Math.abs(Math.abs(s.gaze) - Math.PI)).toBeLessThan(0.15); // 逃げる向き（左）を見ている
    const r = run(s, 6, () => 0.5, now);
    expect(r.phases).toContain('flee');
    expect(r.done).toBe(1);
  });

  test('止まっている間にまた当たっても、延ばさない。同じ点なら、体の向きの反対へ逃げる', () => {
    const s = roaming({ x: 600, y: 500 });
    kedamaBehavior.startle(s, { x: 400, y: 500 }, field, 1000, () => 0.5, 1);
    expect(s.wantHeading).toBeCloseTo(Math.PI, 5);
    kedamaBehavior.startle(s, { x: 300, y: 500 }, field, 1300, () => 0.5, 1);
    expect(s.caughtUntil).toBe(1400);
  });
});

describe('BR2.9: けだまの今触れる所（玉と尻尾。毛は入れない）', () => {
  test('点は 22（中心 1・輪 6・尻尾 15）・半径 36 × 体の大きさ。出ていなければ空', () => {
    const s = roaming();
    const a = kedamaBehavior.touchArea(s, 1);
    expect(a.points).toHaveLength(1 + 6 + 15);
    expect(a.radius).toBe(36);
    expect(kedamaBehavior.touchArea(s, 2).radius).toBe(72);
    const off = kedamaBehavior.create(ctx());
    expect(kedamaBehavior.touchArea(off, 1).points).toHaveLength(0);
  });

  test('玉の縁の 16 点外（中心から 56 点）まで当たり、尻尾から遠い向きの 60 点の所は当たらない', () => {
    const s = roaming();
    const a = kedamaBehavior.touchArea(s, 1);
    const near = (p: { x: number; y: number }) => Math.min(...a.points.map((q) => Math.hypot(q.x - p.x, q.y - p.y)));
    expect(near({ x: 400 + 55, y: 500 })).toBeLessThanOrEqual(a.radius);
    expect(near({ x: 400 + 60, y: 500 })).toBeGreaterThan(a.radius);
  });

  test('尻尾の先の近くを触っても当たる', () => {
    const s = roaming();
    const a = kedamaBehavior.touchArea(s, 1);
    const tip = s.tail[15];
    const near = Math.min(...a.points.map((q) => Math.hypot(q.x - tip.x, q.y - (tip.y + 30))));
    expect(near).toBeLessThanOrEqual(a.radius);
  });
});

describe('BR6.7: けだまの止まった形', () => {
  test('玉と尻尾の点がすべて世界の広さの中。尻尾は玉の下へまっすぐ垂れる。部品の状態も notes も持たない', () => {
    const s = kedamaStillPose({ bodySize: 1, field });
    expect(s.notes).toBeNull();
    expect(s.heading).toBe(0);
    for (const p of s.tail) {
      expect(p.x).toBeCloseTo(field.width / 2, 5);
      expect(p.y).toBeGreaterThan(s.center.y);
      expect(p.y).toBeLessThanOrEqual(field.height);
    }
    expect(s.center.y).toBeCloseTo(field.height * 0.4, 5);
  });
});

describe('T-N5: けだまの範囲の外の値は、直して続ける', () => {
  test('体の大きさ（0・NaN・−3）は 1 として計算し、ログは 1 回', () => {
    const notes = makeNotes();
    const s = roaming();
    s.notes = notes;
    for (const bad of [0, Number.NaN, -3]) {
      expect(() => kedamaBehavior.step(s, field, 100, DT, () => 0.5, bad)).not.toThrow();
      expect(s.size).toBe(1);
    }
    expect(notes.count).toBe(1);
    expect(notes.codes[0]).toBe(KEDAMA_NOTE_BASE + 0);
  });

  test('進める時間（−1・NaN・Infinity）は 0 として扱い、位置は変わらず、数でない値が状態に入らない', () => {
    const notes = makeNotes();
    const s = roaming();
    s.notes = notes;
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      kedamaBehavior.step(s, field, 100, bad, () => 0.5, 1);
      expect(s.center.x).toBe(400);
      for (const v of [s.center.x, s.center.y, s.heading, s.gaze, s.wantHeading]) expect(Number.isFinite(v)).toBe(true);
    }
    expect(notes.codes[0]).toBe(KEDAMA_NOTE_BASE + 1);
  });

  test('広さが使えない（幅 0・NaN・高さ負）ときは、そのコマは状態を変えずに返す。出るときは数でない値を作らない', () => {
    const notes = makeNotes();
    const s = roaming();
    s.notes = notes;
    const x = s.center.x;
    for (const bad of [{ width: 0, height: 100 }, { width: Number.NaN, height: 100 }, { width: 100, height: -2 }]) {
      expect(kedamaBehavior.step(s, bad, 100, DT, () => 0.5, 1)).toEqual({ cue: null, done: false });
    }
    expect(s.center.x).toBe(x);
    const a = kedamaBehavior.create(ctx(1, notes));
    kedamaBehavior.appear(a, { width: 0, height: Number.NaN }, 0, () => 0.5, 1);
    for (const v of [a.center.x, a.center.y, a.target.x, a.target.y, a.heading, a.leaveAt]) expect(Number.isFinite(v)).toBe(true);
    expect(notes.codes.slice(0, notes.count)).toContain(KEDAMA_NOTE_BASE + 4);
  });

  test('乱数が範囲の外（NaN・負・1 以上）でも、0 以上 1 未満に収めて、数でない値を作らない', () => {
    const notes = makeNotes();
    const s = kedamaBehavior.create(ctx(1, notes));
    for (const bad of [Number.NaN, -1, 2]) {
      kedamaBehavior.appear(s, field, 0, () => bad, 1);
      for (const v of [s.center.x, s.center.y, s.target.x, s.target.y, s.leaveAt]) expect(Number.isFinite(v)).toBe(true);
    }
    expect(notes.codes.slice(0, notes.count)).toContain(KEDAMA_NOTE_BASE + 6);
  });

  test('触った点が数でないとき、体の向きの反対へ逃げる（ログ 1 回）', () => {
    const notes = makeNotes();
    const s = roaming();
    s.notes = notes;
    kedamaBehavior.startle(s, { x: Number.NaN, y: 3 }, field, 1000, () => 0.5, 1);
    expect(s.wantHeading).toBeCloseTo(Math.PI, 5);
    expect(notes.codes[0]).toBe(KEDAMA_NOTE_BASE + 7);
  });
});

describe('V4-BR3.7: けだまの去る動き（出ていく時刻が来たときと同じ「出ていく」の局面と行き先）', () => {
  const leave = (s: KedamaState, now = 1000, f: Field = field, bodySize?: number) => kedamaBehavior.leave!(s, f, now, () => 0.5, bodySize);

  test('V4-BR3.7: a kedama that roams goes into the leave phase and gets the goal outside the nearest edge (the same goal as when its own time comes), with no sound', () => {
    const own = roaming({ x: 600, y: 500 }, 1, 1000);
    const timed = roaming({ x: 600, y: 500 }, 1, 1000);
    kedamaBehavior.step(timed, field, 1000, DT, () => 0.5, 1); // 出ていく時刻（leaveAt）が来た
    expect(timed.phase).toBe('leave');
    own.center.x = timed.center.x; // 同じ位置（時刻が来たコマで 4 点進んだ所）から、同じ行き先を選ぶ
    own.center.y = timed.center.y;
    expect(leave(own)).toBeNull();
    expect(own.phase).toBe('leave');
    expect(own.target).toEqual(timed.target);
    expect(own.prevTargetDist).toBeNull();
    expect(own.approached).toBe(false);
    expect(own.target.x < 0 || own.target.x > field.width || own.target.y < 0 || own.target.y > field.height).toBe(true);
  });

  test('V4-BR3.7: the goal is outside the edge nearest to the centre of the body (left, right, top, bottom)', () => {
    const cases: [number, number, (t: { x: number; y: number }) => boolean][] = [
      [50, 500, (t) => t.x < 0],
      [750, 500, (t) => t.x > field.width],
      [400, 40, (t) => t.y < 0],
      [400, 960, (t) => t.y > field.height],
    ];
    for (const [x, y, outside] of cases) {
      const s = roaming();
      s.center.x = x;
      s.center.y = y;
      leave(s);
      expect([x, y, outside(s.target)]).toEqual([x, y, true]);
    }
  });

  test('V4-BR3.7: a kedama that enters also goes into the leave phase (and does not turn into roam on the way)', () => {
    const s = roaming();
    s.phase = 'enter';
    leave(s);
    expect(s.phase).toBe('leave');
    run(s, 0.5, () => 0.5);
    expect(s.phase).not.toBe('roam');
  });

  test('V4-BR3.7: caught, flee, leave, posed and offstage are not changed', () => {
    for (const phase of ['caught', 'flee', 'leave', 'posed', 'offstage'] as const) {
      const s = roaming();
      s.phase = phase;
      s.target.x = 123;
      const before = JSON.stringify({ ...s, notes: null });
      expect([phase, leave(s)]).toEqual([phase, null]);
      expect(JSON.stringify({ ...s, notes: null })).toBe(before);
    }
  });

  test('V4-BR3.7: a kedama that was told to leave goes out of the screen, is done once, much sooner than its own leave time (8 to 14 s)', () => {
    const s = roaming({ x: 600, y: 500 }, 1, 1000 + 12_000);
    leave(s, 0);
    const r = run(s, 10, seeded(3)); // 出ていく時刻（13 秒）の前に、出きる
    expect(r.done).toBe(1);
    expect(r.phases).toEqual(['leave', 'offstage']);
  });

  test('V4-BR3.7: a touch while leaving is caught for 0.4 s as before', () => {
    const s = roaming();
    leave(s);
    kedamaBehavior.startle(s, { x: 0, y: 0 }, field, 2000, () => 0.5, 1);
    expect(s.phase).toBe('caught');
    expect(s.caughtUntil).toBe(2400);
  });

  test('V4-BR3.7: the body size handed to leave is kept; a size, a time or a field that is out of range is fixed or ignored without throwing (log codes of the kedama)', () => {
    const notes = makeNotes();
    const s = roaming();
    s.notes = notes;
    leave(s, 1000, field, 2);
    expect(s.size).toBe(2);
    const t = roaming();
    t.notes = notes;
    expect(() => leave(t, Number.NaN)).not.toThrow();
    expect(t.phase).toBe('roam');
    const u = roaming();
    u.notes = notes;
    expect(() => leave(u, 1000, { width: 0, height: Number.NaN })).not.toThrow();
    expect(u.phase).toBe('roam');
    const codes = notes.codes.slice(0, notes.count);
    expect(codes).toContain(KEDAMA_NOTE_BASE + 2);
    expect(codes).toContain(KEDAMA_NOTE_BASE + 4);
  });
});
