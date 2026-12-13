/**
 * T-N7：表 NOTE_LABELS が正しい。T-N12：毛・id・色（U2-SD3・SD8・SD9。BR2.6・BR2.7・BR2.8・BR6.1・BR6.2）。
 */
import { Skia } from '@shopify/react-native-skia';

import { BALL_NOTE_BASE } from '../../src/prey/behaviors/ball';
import { KEDAMA_NOTE_BASE, kedamaStillPose, type KedamaState } from '../../src/prey/behaviors/kedama';
import { PREY_KIND_IDS, PREY_KINDS } from '../../src/prey/kinds';
import { NOTE_FIXES, NOTE_LABELS, NOTE_VALUE_NAMES } from '../../src/prey/kinds/noteLabels';
import { drawBall } from '../../src/prey/render/ball';
import { drawKedama, HAIR_COUNT, HAIR_LEN } from '../../src/prey/render/kedama';
import type { BallState } from '../../src/prey/behaviors/ball';
import type { DrawContext } from '../../src/prey/types';

describe('T-N7: 表 NOTE_LABELS が正しい', () => {
  it('T-N7: 種類の数 × 8 が、警告の入れ物の 64 個に収まる。9 種類目を足すと、その種類の範囲の外の値は黙って捨てられる（レビュー R-06）', () => {
    expect(PREY_KIND_IDS.length * NOTE_VALUE_NAMES.length).toBeLessThanOrEqual(64);
  });

  it('T-N7: 56 個すべての文が、<種類の id>.<値の名前> で始まる。種類の id は PreyCatalog の定義から引いた値と同じ', () => {
    expect(NOTE_LABELS).toHaveLength(7 * 8);
    expect(NOTE_LABELS.length).toBeLessThanOrEqual(64);
    PREY_KIND_IDS.forEach((id, k) => {
      NOTE_VALUE_NAMES.forEach((name, v) => {
        expect(NOTE_LABELS[k * 8 + v].startsWith(`${id}.${name} `)).toBe(true);
        expect(NOTE_LABELS[k * 8 + v]).toContain(NOTE_FIXES[v]);
      });
    });
    expect(NOTE_VALUE_NAMES).toHaveLength(8);
  });

  it('T-N7: 動きが使う土台（noteBase）は、種類の並びの番号 × 8。名前（name）だけを変えた試しの定義でも、文が変わらない', () => {
    expect(BALL_NOTE_BASE).toBe(PREY_KIND_IDS.indexOf('ball') * 8);
    expect(KEDAMA_NOTE_BASE).toBe(PREY_KIND_IDS.indexOf('kedama') * 8);
    for (const kind of PREY_KINDS) {
      const base = PREY_KIND_IDS.indexOf(kind.id) * 8;
      for (const use of kind.modifiers) expect([kind.id, use.params.noteBase]).toEqual([kind.id, base]);
    }
    const renamed = PREY_KINDS.map((k) => ({ ...k, name: `${k.name}（仮）` }));
    expect(renamed.map((k) => k.id)).toEqual([...PREY_KIND_IDS]);
    expect(NOTE_LABELS.every((l) => !l.includes('（仮）'))).toBe(true);
  });
});

/** 描いた呼びを覚える偽の canvas・筆。 */
function rig() {
  const builders: { moves: [number, number][]; lines: [number, number][] }[] = [];
  jest.spyOn(Skia.PathBuilder, 'Make').mockImplementation((() => {
    const b = { moves: [] as [number, number][], lines: [] as [number, number][] };
    builders.push(b);
    const builder = {
      moveTo: (x: number, y: number) => {
        b.moves.push([x, y]);
        return builder;
      },
      lineTo: (x: number, y: number) => {
        b.lines.push([x, y]);
        return builder;
      },
      detach: () => ({}),
    };
    return builder;
  }) as never);
  const circles: { x: number; y: number; r: number; color: unknown }[] = [];
  const paths: { color: unknown }[] = [];
  const canvas = {
    drawCircle: (x: number, y: number, r: number, paint: { color: unknown }) => circles.push({ x, y, r, color: paint.color }),
    drawPath: (_p: unknown, paint: { color: unknown }) => paths.push({ color: paint.color }),
  };
  const paint = () => Skia.Paint();
  const ctx = (over: Partial<DrawContext> = {}): DrawContext => ({
    color: 'BODY',
    outline: null,
    now: 5000,
    stroke: paint(),
    fill: paint(),
    contrast: 'CONTRAST',
    touchedAt: null,
    bodySize: 1,
    ...over,
  });
  return { builders, circles, paths, canvas, ctx };
}

afterEach(() => jest.restoreAllMocks());

function kedama(): KedamaState {
  return kedamaStillPose({ bodySize: 1, field: { width: 800, height: 600 } });
}

describe('T-N12: けだまの毛（BR2.6・BR2.7）', () => {
  it('T-N12: 毛の線の数が 0・24・0（触られていない・999 ミリ秒・1000 ミリ秒）', () => {
    const counts: number[] = [];
    for (const touchedAt of [null, 5000 - 999, 5000 - 1000]) {
      const { builders, canvas, ctx } = rig();
      drawKedama(canvas as never, kedama(), ctx({ touchedAt }));
      // 1 つ目は尻尾。2 つ目があれば毛（moveTo と lineTo の組が 24 本）
      const hair = builders[1];
      counts.push(hair ? hair.lines.length : 0);
      if (hair) expect(hair.moves).toHaveLength(HAIR_COUNT);
      jest.restoreAllMocks();
    }
    expect(counts).toEqual([0, 24, 0]);
  });

  it('T-N12: 毛の長さは、短い組（0.30・0.42）と 1.5 倍の組（0.45・0.63）が 1 本おき（× r）。同じ触られた時刻なら、毎コマ同じ（伸び縮み・揺れはない）', () => {
    const run = (now: number) => {
      const { builders, canvas, ctx } = rig();
      drawKedama(canvas as never, kedama(), ctx({ touchedAt: 4900, now }));
      jest.restoreAllMocks();
      return builders[1];
    };
    const a = run(5000);
    const r = 40;
    a.moves.forEach((m, i) => {
      const len = Math.hypot(a.lines[i][0] - m[0], a.lines[i][1] - m[1]);
      expect(len).toBeCloseTo(HAIR_LEN[i & 3] * r, 9);
    });
    const lens = a.moves.map((m, i) => Math.hypot(a.lines[i][0] - m[0], a.lines[i][1] - m[1]));
    expect(lens[0]).not.toBeCloseTo(lens[1], 3);
    expect(run(5300)).toEqual(a); // 時刻が違っても、毛の形は同じ（伸び縮みなし）
  });

  it('T-N12: けだまの色：玉・黒目は体の色、白目は反対の色。触られた時刻が数でなくても投げず、毛は出さない', () => {
    const { circles, canvas, ctx } = rig();
    drawKedama(canvas as never, kedama(), ctx());
    expect(circles).toHaveLength(5); // 玉・白目 2・黒目 2
    expect(circles[0].color).toBe('BODY');
    expect([circles[1].color, circles[2].color]).toEqual(['CONTRAST', 'CONTRAST']);
    expect([circles[3].color, circles[4].color]).toEqual(['BODY', 'BODY']);
    expect(circles[1].r).toBeCloseTo(0.21 * 40, 9);
    expect(circles[3].r).toBeCloseTo((0.21 * 40) / 2, 9);
    jest.restoreAllMocks();
    const bad = rig();
    expect(() => drawKedama(bad.canvas as never, kedama(), bad.ctx({ touchedAt: Number.NaN }))).not.toThrow();
    expect(bad.builders).toHaveLength(1); // 尻尾だけ
  });
});

describe('T-N12: ボールの描き方（BR1.6・BR1.7・BR6.5）', () => {
  const state = (phase: BallState['phase']): BallState => ({
    x: 100,
    y: 200,
    vx: 0,
    vy: 0,
    phase,
    leaveAt: 0,
    caughtUntil: 0,
    flooredThisStep: false,
    fleeDir: 1,
    size: 1,
    notes: null,
  });

  it('T-N12: 円が 1 つだけ（線は描かない）。半径は 28 × 体の大きさ。捕まえた間は 1.15 倍。色は体の色', () => {
    const a = rig();
    drawBall(a.canvas as never, state('bounce'), a.ctx({ bodySize: 2 }));
    expect(a.circles).toEqual([{ x: 100, y: 200, r: 56, color: 'BODY' }]);
    expect(a.paths).toHaveLength(0);
    jest.restoreAllMocks();
    const b = rig();
    drawBall(b.canvas as never, state('caught'), b.ctx({ bodySize: 2 }));
    expect(b.circles[0].r).toBeCloseTo(56 * 1.15, 9);
  });

  it('T-N12: 体の大きさが範囲の外（0・NaN）でも、1 として描いて、投げない', () => {
    for (const bad of [0, Number.NaN, -3]) {
      const a = rig();
      expect(() => drawBall(a.canvas as never, state('bounce'), a.ctx({ bodySize: bad }))).not.toThrow();
      expect(a.circles[0].r).toBe(28);
      jest.restoreAllMocks();
    }
  });
});

describe('T-N12: id・色（BR6.1・BR6.5）', () => {
  it('T-N12: id の並びは、紐・しっぽ・じゃらし・ネズミ・小鳥・ボール・けだま。ボールの色は 0 番、けだまは 2 番', () => {
    expect([...PREY_KIND_IDS]).toEqual(['string', 'tail', 'teaser', 'mouse', 'bird', 'ball', 'kedama']);
    expect(PREY_KINDS.find((k) => k.id === 'ball')!.color).toBe(0);
    expect(PREY_KINDS.find((k) => k.id === 'kedama')!.color).toBe(2);
  });
});
