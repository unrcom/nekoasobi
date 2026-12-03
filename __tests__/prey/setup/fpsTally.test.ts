/**
 * U9 PT-10（数える関数の端の場合）・PT-10-R04（1.5 秒の止まり。Q-E=A：floor）・PT-11（線の表とログ 2 行）・PT-13-1〜12（測りの判定。R-01 の門 G3）。
 * 線は引数で受ける（Q-A=B）。床は 30（`FPS_FLOOR`）。平均の線・下回ってよい秒の数は仮の値。
 */
import { FPS_FLOOR, foldSecond } from '../../../src/prey/FpsMeter';
import {
  addFrame,
  classifyRun,
  closeTally,
  fpsLines,
  judgedSeconds,
  lowSecondsAt,
  nextHand,
  openTally,
  parseFpsLines,
  type MeasuredRow,
  type RunConditions,
  type Tally,
  type TallyWindow,
} from '../../../src/preySetup/fpsTally';
import { MEASURE_LINES, type MeasureLines } from '../../../src/preySetup/measureLines';

/** fps のコマ数で、durationMs のあいだ、コマを送って窓を作る */
function window(fps: number, durationMs: number, minWindowMs = MEASURE_LINES.minWindowMs, closeAt = durationMs): TallyWindow {
  let t: Tally = openTally(0);
  const step = 1000 / fps;
  for (let ts = step; ts <= durationMs + 1e-6; ts += step) t = addFrame(t, ts);
  return closeTally(t, closeAt, minWindowMs);
}

/** 1 秒ごとのコマ数を決めて作る（各秒の fps を並べる） */
function perSecond(fpsList: number[]): TallyWindow {
  let t: Tally = openTally(0);
  let base = 0;
  for (const fps of fpsList) {
    const step = 1000 / fps;
    for (let i = 1; i <= fps; i += 1) t = addFrame(t, base + (i === fps ? 1000 : i * step));
    base += 1000;
  }
  return closeTally(t, base, MEASURE_LINES.minWindowMs);
}

describe('U9 PT-10: 数える関数（端の場合）', () => {
  it('U9 PT-10: 窓 0.4 秒・0.999 秒・4.4 秒は valid が偽。5.0 秒・5.3 秒は真', () => {
    expect(window(60, 400).valid).toBe(false);
    expect(window(60, 999).valid).toBe(false);
    expect(window(60, 4_400).valid).toBe(false);
    expect(window(60, 5_000).valid).toBe(true);
    expect(window(60, 5_300).valid).toBe(true);
  });

  it('U9 PT-10: 5.0 秒（60 コマ／秒）は、下回った秒 0・判定した秒 5。5.3 秒の 0.3 秒は捨てて、tailMs に残る', () => {
    const w = window(60, 5_000);
    expect(lowSecondsAt(w, FPS_FLOOR)).toBe(0);
    expect(judgedSeconds(w)).toBe(5);
    const w2 = window(60, 5_300);
    expect(judgedSeconds(w2)).toBe(5);
    expect(w2.tailMs).toBeGreaterThan(250);
    expect(w2.tailMs).toBeLessThan(350);
  });

  it('U9 PT-10: 1 秒だけ 10 コマの窓は、下回った秒 1。連続 2 秒落ちる窓は 2', () => {
    expect(lowSecondsAt(perSecond([60, 60, 10, 60, 60]), FPS_FLOOR)).toBe(1);
    expect(lowSecondsAt(perSecond([60, 10, 10, 60, 60]), FPS_FLOOR)).toBe(2);
  });

  it('U9 PT-10: 3 秒の間に 1 コマだけ（span 3）は、下回った秒 3', () => {
    const w = closeTally(addFrame(openTally(0), 3_000), 3_000, 1_000);
    expect(w.rows).toEqual([{ fps: 1 / 3, seconds: 3 }]);
    expect(lowSecondsAt(w, FPS_FLOOR)).toBe(3);
  });

  it('U9 PT-10: 最後の半端な秒：0.49 秒は捨てる（tailMs が出る）・0.5 秒は判定する', () => {
    const feed = (endMs: number): TallyWindow => {
      let t: Tally = openTally(0);
      for (let ts = 20; ts <= endMs + 1e-6; ts += 20) t = addFrame(t, ts); // 50 コマ／秒。1 秒の境目が、ちょうど 1000 の倍数になる
      return closeTally(t, endMs, 1_000);
    };
    const a = feed(5_490);
    expect(judgedSeconds(a)).toBe(5);
    expect(a.tailMs).toBeCloseTo(490, 0);
    const b = feed(5_500);
    expect(judgedSeconds(b)).toBe(6);
    expect(b.tailMs).toBe(0);
  });

  it('U9 PT-10: 線ちょうど（20.0 コマ／秒）は下回りでない。19.99 は下回り', () => {
    const exact = perSecond([20]);
    expect(exact.rows[0].fps).toBe(20);
    expect(lowSecondsAt(exact, 20)).toBe(0);
    const w = closeTally(
      (() => {
        let t: Tally = openTally(0);
        for (let i = 1; i <= 20; i += 1) t = addFrame(t, i * 50.025);
        return t;
      })(),
      1_000.5,
      1_000,
    );
    expect(w.rows[0].fps).toBeLessThan(20);
    expect(lowSecondsAt(w, 20)).toBe(1);
  });

  it('U9 PT-10: iPad の線 39 でも、38.9 は下回り・39.0 は下回りでない（線は引数）', () => {
    const w: TallyWindow = { durationMs: 2000, frames: 78, avgFps: 39, rows: [{ fps: 38.9, seconds: 1 }, { fps: 39, seconds: 1 }], tailMs: 0, valid: true, lowest1s: 38.9 };
    expect(lowSecondsAt(w, 39)).toBe(1);
    expect(lowSecondsAt(w, 30)).toBe(0);
  });

  it('U9 PT-10: 時刻が戻る・NaN のコマは数えない。lowest1s は最小', () => {
    let t: Tally = openTally(0);
    t = addFrame(t, 500);
    const before = t;
    expect(addFrame(t, 100)).toBe(before);
    expect(addFrame(t, Number.NaN)).toBe(before);
    expect(addFrame(t, Number.POSITIVE_INFINITY).frames).toBe(before.frames);
    expect(perSecond([60, 10, 40]).lowest1s).toBeCloseTo(10, 5);
    expect(closeTally(openTally(0), 0, 1_000).lowest1s).toBe(-1);
  });

  it('U9 PT-10: 床 30 のとき、U1 の FpsMeter の foldSecond と同じ結果（下回った秒・最低・秒の合計）', () => {
    const pairs: Array<[number, number]> = [[60, 1000], [29.99, 1000], [30, 1000], [10, 2500], [58, 1016], [0.5, 3100]];
    const c = { windowStart: 0, windowFrames: 0, secondStart: 0, secondFrames: 0, lastAverage: -1, minFps: -1, lowSeconds: 0, totalSeconds: 0 };
    for (const [fps, ms] of pairs) foldSecond(c, fps, ms);
    const w: TallyWindow = {
      durationMs: 0,
      frames: 0,
      avgFps: 0,
      rows: pairs.map(([fps, ms]) => ({ fps, seconds: Math.max(1, Math.floor(ms / 1000)) })),
      tailMs: 0,
      valid: true,
      lowest1s: Math.min(...pairs.map(([fps]) => fps)),
    };
    expect(lowSecondsAt(w, FPS_FLOOR)).toBe(c.lowSeconds);
    expect(w.lowest1s).toBe(c.minFps);
    expect(judgedSeconds(w)).toBe(c.totalSeconds);
  });

  it('U9 PT-10: 同じ窓を、線を変えて数え直せる（関数は同じ。線だけが違う）', () => {
    const w = perSecond([35, 35, 60, 60, 60]);
    expect(lowSecondsAt(w, 30)).toBe(0);
    expect(lowSecondsAt(w, 39)).toBe(2);
  });
});

describe('U9 PT-10-R04: 1.5 秒の止まり（Q-E=A：floor のまま）', () => {
  it('U9 PT-10-R04: 1 秒の途中で 1.5 秒止まった所は、下回った秒 1 と数える', () => {
    const w = closeTally(addFrame(openTally(0), 1_500), 1_500, 1_000);
    expect(judgedSeconds(w)).toBe(1);
    expect(lowSecondsAt(w, FPS_FLOOR)).toBe(1);
  });
});

describe('U9 PT-11: 線の表とログ 2 行', () => {
  it('U9 PT-11: 線は表の 1 か所。床は全端末 30。平均の線はタブレット 58・それ以外 30（仮）', () => {
    expect(MEASURE_LINES.floorFps).toBe(30);
    expect(MEASURE_LINES.avgLineTablet).toBe(58);
    expect(MEASURE_LINES.avgLineOther).toBe(30);
  });

  it('U9 PT-11: ログ 2 行を作り、読み取りの形で読める（low-seconds・of・below・tail・valid・pass）', () => {
    const w = perSecond([60, 60, 60, 60, 60]);
    const [l1, l2] = fpsLines('S7', 'previews', w, 7, 'pass', MEASURE_LINES, 'release');
    const parsed = parseFpsLines(l1, l2);
    expect(parsed).toMatchObject({ screen: 'S7', label: 'previews', seconds: 5, build: 'release', lowSeconds: 0, ofSeconds: 5, floor: 30, prey: 7, valid: true, pass: true });
    expect(l2).toContain('low-seconds 0 of 5 below 30 fps (7 prey)');
    // Build and Test の数える式（cicd-pipeline.md の 7.5）が、この行を数えられる
    expect(l2).toMatch(/\[fps\] S7 previews .*low-seconds/);
    expect(l1).toBe('[fps] S7 previews 5.0s average 60.0 fps min 60.0 fps (7 prey) build release');
  });

  it('U9 PT-11（R-07）: valid no の窓（短い窓・画面を途中で離れた窓）は pass n/a。読み取りの形は null で読む。有効な窓の不合格は pass no のまま', () => {
    const short: TallyWindow = { ...perSecond([60, 60, 60]), valid: false };
    const [s1, s2] = fpsLines('S7', 'previews', short, 7, 'invalid', MEASURE_LINES, 'release');
    expect(s2).toMatch(/valid no pass n\/a$/);
    expect(parseFpsLines(s1, s2)).toMatchObject({ valid: false, pass: null });
    // 短い窓が、床を下回っていて miss の結果でも、pass は n/a（valid no が先）
    const lowShort: TallyWindow = { ...perSecond([10, 10]), valid: false };
    const [m1, m2] = fpsLines('S7', 'previews', lowShort, 7, 'miss', MEASURE_LINES, 'release');
    expect(m2).toMatch(/valid no pass n\/a$/);
    expect(parseFpsLines(m1, m2)).toMatchObject({ valid: false, pass: null });
    // 有効な窓の不合格は、pass no のまま
    const bad = perSecond([10, 10, 10, 10, 10]);
    const [b1, b2] = fpsLines('S7', 'previews', bad, 7, 'miss', MEASURE_LINES, 'release');
    expect(b2).toMatch(/valid yes pass no$/);
    expect(parseFpsLines(b1, b2)).toMatchObject({ valid: true, pass: false });
    // 有効な窓の合格は、pass yes
    const [g1, g2] = fpsLines('S7', 'previews', perSecond([60, 60, 60, 60, 60]), 7, 'pass', MEASURE_LINES, 'release');
    expect(parseFpsLines(g1, g2)).toMatchObject({ valid: true, pass: true });
  });

  it('U9 PT-11（R-07）: 判定した秒が 1 つもない窓は、1 行目の min も n/a（-1.0 と読みまちがえない）。読み取りの形は null', () => {
    const none: TallyWindow = closeTally(openTally(0), 0, 500);
    expect(judgedSeconds(none)).toBe(0);
    const [n1, n2] = fpsLines('S7', 'previews', { ...none, valid: false }, 7, 'invalid', MEASURE_LINES, 'release');
    expect(n1).toContain(' min n/a fps ');
    expect(n1).not.toContain('-1.0');
    expect(parseFpsLines(n1, n2)).toMatchObject({ lowest1s: null, ofSeconds: 0, pass: null });
  });

  it('U9 PT-11: 線を変えると、ログの below の数だけが変わる。形に合わない行は null', () => {
    const lines: MeasureLines = { ...MEASURE_LINES, floorFps: 39 };
    const [l1, l2] = fpsLines('S8', 'mouse', perSecond([35, 60, 60, 60, 60]), 1, 'miss', lines, 'debug');
    expect(parseFpsLines(l1, l2)).toMatchObject({ label: 'mouse', floor: 39, lowSeconds: 1, build: 'debug', pass: false });
    expect(l2).toMatch(/\[fps\] S8 .*low-seconds/); // S8 の行には、獲物の種類が入る
    expect(parseFpsLines('x', l2)).toBeNull();
    expect(parseFpsLines(l1, l2.replace('S8', 'S7'))).toBeNull();
  });
});

const cond = (over: Partial<RunConditions> = {}): RunConditions => ({ crossedAtMs: [], build: 'release', enoughRunning: true, windowStartMs: 1_000_000, ...over });
const win = (over: Partial<TallyWindow> = {}): TallyWindow => ({
  durationMs: 5_000,
  frames: 300,
  avgFps: 60,
  rows: [1, 2, 3, 4, 5].map(() => ({ fps: 60, seconds: 1 })),
  tailMs: 0,
  valid: true,
  lowest1s: 60,
  ...over,
});
const lowRows = (n: number) => [...Array(n).fill({ fps: 10, seconds: 1 }), ...Array(5 - n).fill({ fps: 60, seconds: 1 })];
const row = (id: string, seq: number, result: MeasuredRow['result'], afterHand: MeasuredRow['afterHand'] = null): MeasuredRow => ({ id, seq, result, afterHand });

describe('U9 PT-13: classifyRun と nextHand（R-01 の門 G3。12 のケース）', () => {
  it('U9 PT-13-1: 条件票がすべて ○。平均が線未満 → miss。次の手は 2a', () => {
    expect(classifyRun(win({ avgFps: 40 }), cond(), MEASURE_LINES, true)).toBe('miss');
    expect(nextHand([row('S7-1', 1, 'miss')]).next).toBe('2a');
  });

  it('U9 PT-13-2: 条件票に × が 1 つ（窓の 60 秒以上前に書いた）→ invalid。同じ回を測り直す（手 1）', () => {
    expect(classifyRun(win(), cond({ crossedAtMs: [1_000_000 - 60_000] }), MEASURE_LINES, true)).toBe('invalid');
    expect(nextHand([row('S7-1', 1, 'invalid')])).toMatchObject({ next: '1', remeasure: ['S7-1'] });
  });

  it('U9 PT-13-3: ログが build debug → invalid（値で直せない）', () => {
    expect(classifyRun(win({ avgFps: 10 }), cond({ build: 'debug' }), MEASURE_LINES, true)).toBe('invalid');
  });

  it('U9 PT-13-4: 窓が短い（valid 偽）。判定した秒に下回った秒が 2 以上 → miss（invalid にしない）', () => {
    expect(classifyRun(win({ valid: false, rows: lowRows(2) }), cond(), MEASURE_LINES, true)).toBe('miss');
  });

  it('U9 PT-13-5: 窓が短い。判定した秒の平均が線未満 → miss', () => {
    expect(classifyRun(win({ valid: false, avgFps: 20 }), cond(), MEASURE_LINES, true)).toBe('miss');
  });

  it('U9 PT-13-6: 窓が短い。値は悪くない → invalid。動いた見本の数が足りないときも invalid', () => {
    expect(classifyRun(win({ valid: false }), cond(), MEASURE_LINES, true)).toBe('invalid');
    expect(classifyRun(win(), cond({ enoughRunning: false }), MEASURE_LINES, true)).toBe('invalid');
  });

  it('U9 PT-13-7: × の書いた時刻が窓のあと（または窓の 60 秒より前でない）。値が悪い → × を使わず値で判定する（miss）', () => {
    expect(classifyRun(win({ avgFps: 20 }), cond({ crossedAtMs: [1_000_000 + 5_000] }), MEASURE_LINES, true)).toBe('miss');
    expect(classifyRun(win({ avgFps: 20 }), cond({ crossedAtMs: [1_000_000 - 59_999] }), MEASURE_LINES, true)).toBe('miss');
  });

  it('U9 PT-13-8: miss の回を、手を入れずに測り直したら合格 → miss が残る。次の手は 2a のまま', () => {
    const rows = [row('S7-1', 1, 'miss'), row('S7-1', 2, 'pass')];
    expect(nextHand(rows)).toMatchObject({ next: '2a', screenOk: false });
  });

  it('U9 PT-13-9: 同じ round に、回 A が miss・回 B が invalid → remeasure は B。そのあとの手は 2a', () => {
    expect(nextHand([row('A', 1, 'miss'), row('B', 2, 'invalid')])).toMatchObject({ remeasure: ['B'], next: '2a' });
  });

  it('U9 PT-13-10: 2a のあとの round がすべて pass → 画面は合格（古い miss の行は残る）。2a と 2b のあとでも miss → stop-ask', () => {
    const ok = nextHand([row('A', 1, 'miss'), row('A', 2, 'pass', '2a')]);
    expect(ok).toMatchObject({ next: 'done', screenOk: true });
    expect(nextHand([row('A', 1, 'miss'), row('A', 2, 'miss', '2a')]).next).toBe('2b');
    expect(nextHand([row('A', 1, 'miss'), row('A', 2, 'miss', '2a'), row('A', 3, 'miss', '2b')]).next).toBe('stop-ask');
  });

  it('U9 PT-13-11: 同じ回が 3 回続けて invalid → stop-report（測るのをやめて、本人に知らせる）。2 回ならまだ手 1', () => {
    expect(nextHand([row('A', 1, 'invalid'), row('A', 2, 'invalid'), row('A', 3, 'invalid')]).next).toBe('stop-report');
    expect(nextHand([row('A', 1, 'invalid'), row('A', 2, 'invalid')]).next).toBe('1');
  });

  it('U9 PT-13-12: pass の回を、あとで測り直したら悪かった → 先の pass が残る', () => {
    expect(nextHand([row('A', 1, 'pass'), row('A', 2, 'miss')])).toMatchObject({ next: 'done', screenOk: true });
  });

  it('U9 PT-13: 線を変えると、同じ窓の判定だけが変わる（関数は作り直さない。Q-A=B）', () => {
    const w = win({ rows: lowRows(2), avgFps: 55 });
    expect(classifyRun(w, cond(), MEASURE_LINES, true)).toBe('miss'); // 下回った秒 2 > 許す 1
    expect(classifyRun(w, cond(), { ...MEASURE_LINES, lowSecondsAllowed: 2, avgLineTablet: 50 }, true)).toBe('pass');
    expect(classifyRun(win({ avgFps: 45 }), cond(), { ...MEASURE_LINES, avgLineOther: 40 }, false)).toBe('pass');
  });

  it('U9 PT-13: 回が 1 つもない・空は done にしない（screenOk は偽）', () => {
    expect(nextHand([])).toMatchObject({ next: 'done', screenOk: false });
  });
});
