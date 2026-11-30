/**
 * 範囲の外の値の知らせ（NFR11.1・NFR11.2。U2-SD1〜SD4）を、世界を通して確かめる（T-N1〜T-N6・T-N8）。
 * 種類の動きは本物（けだま・ボール。部品つき）で、進める（step）の引数のうち 1 つだけを範囲の外の値にする試しの種類（helpers/u2Probe.ts）で動かす。
 * 端末のログ（console.warn）は、世界の操作の終わりに、U1 の drainNotes が出す。
 */
import { drawStill } from '../../src/prey/engine/drawStill';
import { drawWorld } from '../../src/prey/engine/drawWorld';
import { createWorld, setBoredMultiplier, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { NOTE_LABELS } from '../../src/prey/kinds/noteLabels';
import type { Field, World } from '../../src/prey/types';
import { specsOf } from '../helpers/preyCounts';
import { withProbedKinds } from '../helpers/u2Probe';

const field: Field = { width: 800, height: 600 };
const STEP_MS = 1000 / 60;
const half = () => 0.5;

let warn: jest.SpyInstance;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

function world(counts: Record<string, number>, f: Field = field, extra: Record<string, unknown> = {}): World {
  return createWorld({ specs: specsOf(counts), field: f, isTablet: true, now: 0, rand: half, ...extra });
}

function run(w: World, frames: number, from = 0, f: Field = field): number {
  let now = from;
  for (let i = 0; i < frames; i += 1) {
    now += STEP_MS;
    stepWorld(w, f, now, half);
  }
  return now;
}

const lines = (): string[] => warn.mock.calls.map((c) => String(c[0]));

describe('T-N1: 同じ値の名前の範囲の外が続いても、ログが 1 回（NFR11.1）', () => {
  it('T-N1: けだま 10 匹（広さ 800 × 600）で、体の大きさだけ NaN を 100 コマ続けても、ログは 1 回。種類の id と値の名前が入る', () => {
    withProbedKinds({ kedama: { bodySize: Number.NaN } }, () => {
      const w = world({ kedama: 10 });
      run(w, 100);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(lines()[0]).toContain('kedama.bodyScale');
      expect(lines()[0]).toContain('受け取った値=NaN');
      expect(lines()[0].startsWith(NOTE_LABELS[48 + 0])).toBe(true);
    });
  });

  it('T-N1: 動き（けだま）が受け取った数は 1 として計算され、状態に数でない値が入らない', () => {
    withProbedKinds({ kedama: { bodySize: Number.NaN } }, () => {
      const w = world({ kedama: 10 });
      run(w, 100);
      for (const a of w.agents) {
        const json = JSON.stringify(a.state);
        expect(json).not.toContain('null,null'); // NaN は JSON で null になる
        const s = (a.state as { inner: { inner: { center: { x: number; y: number }; size: number } } }).inner.inner;
        expect(Number.isFinite(s.center.x) && Number.isFinite(s.center.y) && s.size === 1).toBe(true);
      }
    });
  });
});

describe('T-N2: 値の名前ごと・種類ごとに別に 1 回', () => {
  it('T-N2: けだまの bodyScale・けだまの dt・ボールの bodyScale を 100 コマ続けて範囲の外にすると、ちょうど 3 回で、文が 3 つとも違う', () => {
    let toggle = 0;
    withProbedKinds(
      {
        // けだまは、体の大きさと進める時間を、コマごとに交互に範囲の外にする（2 つの値の名前）。ボールは体の大きさ
        kedama: () => {
          toggle += 1;
          return toggle % 2 === 0 ? { bodySize: Number.NaN } : { dt: Number.NaN };
        },
        ball: { bodySize: Number.NaN },
      },
      () => {
        const w = world({ kedama: 3, ball: 3 });
        run(w, 100);
        expect(warn).toHaveBeenCalledTimes(3);
        const text = lines().join('\n');
        expect(text).toContain('kedama.bodyScale');
        expect(text).toContain('kedama.dt');
        expect(text).toContain('ball.bodyScale');
        expect(new Set(lines()).size).toBe(3);
      },
    );
  });
});

describe('T-N3: 世界ごとに戻る', () => {
  it('T-N3: 別の世界（作り直した世界）で同じ範囲の外が続くと、また 1 回。遊びの世界と見本の世界を同時に作っても、互いの印に影響しない', () => {
    withProbedKinds({ kedama: { bodySize: Number.NaN } }, () => {
      const first = world({ kedama: 2 });
      run(first, 100);
      expect(warn).toHaveBeenCalledTimes(1);
      const second = world({ kedama: 2 });
      run(second, 100);
      expect(warn).toHaveBeenCalledTimes(2);
      // 見本の世界と遊びの世界を同時に：それぞれ 1 回ずつ
      warn.mockClear();
      const play = world({ kedama: 1 });
      const preview = world({ kedama: 1 }, field, { preview: { boxWidth: 358, boxHeight: 160, motionVariant: 'full' } });
      run(play, 50);
      run(preview, 50, 0, { width: 0, height: 0 });
      expect(warn).toHaveBeenCalledTimes(2);
      run(play, 50, 1000);
      run(preview, 50, 1000, { width: 0, height: 0 });
      expect(warn).toHaveBeenCalledTimes(2);
    });
  });
});

describe('T-N4: 範囲の内では、ログがない', () => {
  it('T-N4: ふつうの値を 100 コマ続けて、ログが 0 回。触られた時刻が null（まだ触られていない）で、毎コマ描いても 0 回', () => {
    const w = world({ kedama: 5, ball: 5, mouse: 2, tail: 2, string: 2 });
    let now = 0;
    for (let i = 0; i < 100; i += 1) {
      now += STEP_MS;
      stepWorld(w, field, now, half);
      drawWorld(w, 'dark', now, field);
    }
    expect(warn).not.toHaveBeenCalled();
    expect(w.agents.every((a) => a.lastTouchedAt === null || Number.isFinite(a.lastTouchedAt))).toBe(true);
  });

  it('T-N4: 体の大きさ 3.0（2 倍 × 飽きの 1.5）・進める時間 0.75 秒の 1 コマでも 0 回（範囲の内）', () => {
    const w = createWorld({
      specs: [
        { kindId: 'kedama', count: 5, intervalSec: 0, spreadSec: 0, sizeScale: 2, speedScale: 2 },
        { kindId: 'ball', count: 5, intervalSec: 0, spreadSec: 0, sizeScale: 2, speedScale: 2 },
      ],
      field,
      isTablet: true,
      now: 0,
      rand: half,
    });
    setBoredMultiplier(w, 2, 1.5);
    stepWorld(w, field, 16, half);
    for (let i = 0; i < 60; i += 1) stepWorld(w, field, 16 + 750 * (i + 1), half); // 進める時間が大きいコマ
    drawWorld(w, 'dark', 50_000, field);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('T-N6: 毎コマ新しい物を作らない', () => {
  it('T-N6: 範囲の外の値を 10,000 回渡したあとも、codes・got が同じ配列で、長さが 64 のまま。count は 1 以下', () => {
    withProbedKinds({ kedama: { bodySize: Number.NaN, dt: Number.NaN } }, () => {
      const w = world({ kedama: 1 });
      const n = w.warned!.notes;
      const { codes, got, seen } = n;
      run(w, 10_000);
      expect(w.warned!.notes.codes).toBe(codes);
      expect(w.warned!.notes.got).toBe(got);
      expect(w.warned!.notes.seen).toBe(seen);
      expect(codes).toHaveLength(64);
      expect(got).toHaveLength(64);
      expect(w.warned!.notes.count).toBeLessThanOrEqual(1);
    });
  });
});

describe('T-N8: 見本の状態（notes が null）は、投げず、ログを書かない', () => {
  it('T-N8: 止まった形（BR6.7）から描いても投げない。範囲の外の値（体の大きさ NaN・広さ 0）で描いても、直るだけでログは書かない（drawStill のたびの警告を除く）', () => {
    for (const kindId of ['ball', 'kedama']) {
      expect(() => drawStill({ kindId, boxWidth: 358, boxHeight: 160, background: 'dark', sizeScale: 1 })).not.toThrow();
      expect(() => drawStill({ kindId, boxWidth: 358, boxHeight: 160, background: 'dark', sizeScale: Number.NaN })).not.toThrow();
    }
    // U2 の守りが書く note（範囲の外の値の受け渡し）は、見本の状態では書かれない：U2 の note の文（'範囲の外'）は出ない
    expect(lines().some((l) => l.includes('範囲の外 →'))).toBe(false);
  });
});

describe('T-N5: 世界を通した範囲の外の値（時刻・広さ・触った所・見えている広さ）', () => {
  it('T-N5: 広さが使えないとき、世界は何もせず（U1 の入口）、U2 の note も出さない。触った所が数でなくても投げない', () => {
    const w = world({ kedama: 2, ball: 2 });
    run(w, 30);
    warn.mockClear();
    expect(() => stepWorld(w, { width: 0, height: 0 }, 5000, half)).not.toThrow();
    expect(() => touchWorld(w, { x: Number.NaN, y: Number.NaN }, field, 6000, half)).not.toThrow();
    expect(lines().every((l) => !l.includes('範囲の外 →'))).toBe(true);
  });
});
