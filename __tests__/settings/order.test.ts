import { defaults } from '../../src/settings/defaults';
import { apply } from '../../src/settings/rules';
import {
  canStartPlay,
  defaultPreyOrder,
  defaultPreyStep,
  orderFromSetups,
  readOrder,
  snapStepSeconds,
  toPlaySequence,
} from '../../src/settings/order';
import type { DeviceSettings, PreySetup, PreyStep } from '../../src/settings/types';
import { TEST_CATALOG } from '../helpers/settingsHarness';

const IDS = TEST_CATALOG.map((k) => k.id);
const step = (kindId: string, count = 1, displaySeconds = 30): PreyStep => ({ kindId, count, displaySeconds });
const read = (raw: unknown) => {
  const repaired: string[] = [];
  const steps = readOrder(raw, TEST_CATALOG, repaired);
  return { steps, repaired };
};
const withOrder = (preyOrder: readonly PreyStep[]): DeviceSettings => ({ ...defaults(TEST_CATALOG), preyOrder });
const setupsWith = (marks: Record<string, { selected: boolean; count: number }>): PreySetup[] =>
  defaults(TEST_CATALOG).preySetups.map((s) => ({ ...s, ...(marks[s.kindId] ?? { selected: false, count: 1 }) }));

/** 深く凍らせる（書きかえようとすると、strict mode で投げる） */
function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

describe('V4 初めの順番・初めの段（order.ts。BR4.9・BR1.8）', () => {
  it('V4-BR4.9: 初めの順番は、カタログの全種類を、並びの順に 1 段ずつ（各 1 匹・30 秒）', () => {
    expect(defaultPreyOrder(TEST_CATALOG)).toEqual(IDS.map((id) => ({ kindId: id, count: 1, displaySeconds: 30 })));
    expect(defaultPreyOrder(TEST_CATALOG)).toHaveLength(7);
  });

  it('V4-BR4.9: 一覧が空なら、初めの順番も空（投げない）。呼ぶたびに新しい並びを返す', () => {
    expect(defaultPreyOrder([])).toEqual([]);
    const a = defaultPreyOrder(TEST_CATALOG);
    a[0].count = 5;
    a.pop();
    expect(defaultPreyOrder(TEST_CATALOG)).toHaveLength(7);
    expect(defaultPreyOrder(TEST_CATALOG)[0].count).toBe(1);
  });

  it('V4-BR4.9: 一覧が 14 種類より多くても、初めの順番は 14 段まで（段の上限を超えない）', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `k${i}`, defaultIntervalSec: 3, defaultSpreadSec: 1, defaultSoundId: 'tail' }));
    expect(defaultPreyOrder(many)).toHaveLength(14);
    expect(defaultPreyOrder(many)[13].kindId).toBe('k13');
  });

  it('V4-BR1.8: 段を足すときの初めの値は、匹数 1・見せる時間 30 秒', () => {
    expect(defaultPreyStep('bird')).toEqual({ kindId: 'bird', count: 1, displaySeconds: 30 });
  });

  it('V4-BR1.8: 初めの順番の段は、決まりの範囲（匹数 1〜5・時間 5〜120 秒の 5 秒刻み）に入っている', () => {
    for (const s of defaultPreyOrder(TEST_CATALOG)) {
      expect(s.count).toBeGreaterThanOrEqual(1);
      expect(s.count).toBeLessThanOrEqual(5);
      expect(s.displaySeconds % 5).toBe(0);
      expect(s.displaySeconds).toBeGreaterThanOrEqual(5);
      expect(s.displaySeconds).toBeLessThanOrEqual(120);
    }
  });

  it('V4-BR1.8: 呼ぶたびに新しい段を返す（前の結果を書きかえても、次は変わらない）', () => {
    const a = defaultPreyStep('mouse');
    a.count = 4;
    expect(defaultPreyStep('mouse').count).toBe(1);
  });
});

describe('V4 順番の読み（order.ts の readOrder。BR4.3・BR4.4・BR1.x）', () => {
  it('V4-BR4.3: 読める段は、そのまま残る（並びの順のまま）。直した所はない', () => {
    const raw = [
      { kindId: 'mouse', count: 3, displaySeconds: 45 },
      { kindId: 'string', count: 1, displaySeconds: 5 },
      { kindId: 'bird', count: 5, displaySeconds: 120 },
    ];
    const { steps, repaired } = read(raw);
    expect(steps).toEqual(raw);
    expect(repaired).toEqual([]);
  });

  it('V4-BR4.3: まとまりでない段・知らない種類の段は落とし、読める段は残す（直した所の名前は order で始まる）', () => {
    const { steps, repaired } = read([{ kindId: 'string', count: 2, displaySeconds: 30 }, 'x', null, [], { kindId: 'ghost', count: 1, displaySeconds: 30 }, { kindId: 7 }, { kindId: 'tail', count: 1, displaySeconds: 30 }]);
    expect(steps.map((s) => s.kindId)).toEqual(['string', 'tail']);
    expect(repaired).toEqual(['order.1', 'order.2', 'order.3', 'order.4', 'order.5']);
    expect(repaired.every((name) => name.startsWith('order'))).toBe(true);
  });

  it('V4-BR4.3: kindId が __proto__・constructor・toString の段は、知らない種類として落ちる（Object の持ち物を種類にしない）', () => {
    const raw = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf'].map((kindId) => ({ kindId, count: 2, displaySeconds: 30 }));
    raw.push({ kindId: 'kedama', count: 2, displaySeconds: 30 });
    const { steps, repaired } = read(raw);
    expect(steps).toEqual([{ kindId: 'kedama', count: 2, displaySeconds: 30 }]);
    expect(repaired).toEqual(['order.0', 'order.1', 'order.2', 'order.3', 'order.4']);
    expect(({} as Record<string, unknown>).count).toBeUndefined();
  });

  it('V4-BR4.3: 段の中の __proto__ の見出しは、段の値にならない（自分のキーだけを読む）', () => {
    const parsed = JSON.parse('[{"__proto__":{"kindId":"tail","count":4},"kindId":"string"}]');
    const { steps } = read(parsed);
    expect(steps).toEqual([{ kindId: 'string', count: 1, displaySeconds: 30 }]);
    expect(Object.prototype).not.toHaveProperty('kindId');
  });

  it('V4-BR1.4: 匹数は 1〜5 の整数に合わせる（0 は 1・9 は 5・2.5 は 3）。数でないときは 1。合わせた所は直したに数える', () => {
    const { steps, repaired } = read([0, 9, 2.5, 'x', null, Number.NaN].map((count) => ({ kindId: 'string', count, displaySeconds: 30 })));
    expect(steps.map((s) => s.count)).toEqual([1, 5, 3, 1, 1, 1]);
    expect(repaired).toEqual(['order.0.count', 'order.1.count', 'order.2.count', 'order.3.count', 'order.4.count', 'order.5.count']);
  });

  it('V4-BR1.4: 見せる時間は 5〜120 秒・5 秒刻みに合わせる（8 は 10・200 は 120・2 は 5・62.5 は 65）。数でないときは 30', () => {
    const { steps, repaired } = read([8, 200, 2, 62.5, 'x', null, -40].map((displaySeconds) => ({ kindId: 'tail', count: 1, displaySeconds })));
    expect(steps.map((s) => s.displaySeconds)).toEqual([10, 120, 5, 65, 30, 30, 5]);
    expect(repaired).toHaveLength(7);
    expect(repaired[0]).toBe('order.0.displaySeconds');
  });

  it('V4-BR1.4: 時間の刻みの値（5・30・120）は、直したに数えない。snapStepSeconds は端と真ん中を合わせる', () => {
    expect(read([5, 30, 120].map((displaySeconds) => ({ kindId: 'tail', count: 1, displaySeconds }))).repaired).toEqual([]);
    expect([snapStepSeconds(2.5), snapStepSeconds(7.5), snapStepSeconds(122.5), snapStepSeconds(0), snapStepSeconds(1000)]).toEqual([5, 10, 120, 5, 120]);
  });

  it('V4-BR1.1: 15 段の並びは、先頭の 14 段だけを読む（直した所：order.length）。14 段ちょうどは、そのまま', () => {
    const fifteen = Array.from({ length: 15 }, (_, i) => ({ kindId: IDS[i % 7], count: 1 + (i % 5), displaySeconds: 30 }));
    const cut = read(fifteen);
    expect(cut.steps).toEqual(fifteen.slice(0, 14));
    expect(cut.repaired).toEqual(['order.length']);
    const exact = read(fifteen.slice(0, 14));
    expect(exact.steps).toHaveLength(14);
    expect(exact.repaired).toEqual([]);
  });

  it('V4-BR1.1: 落とした段があって 15 段を下回れば、切りつめない（落ちた分は order.<番号>）', () => {
    const raw = [...Array.from({ length: 14 }, () => ({ kindId: 'bird', count: 1, displaySeconds: 30 })), { kindId: 'ghost' }];
    const { steps, repaired } = read(raw);
    expect(steps).toHaveLength(14);
    expect(repaired).toEqual(['order.14']);
  });

  it('V4-BR4.4: 最初から空の並びは、空のまま読む（初めの順番に戻さない）。直した所はない', () => {
    expect(read([])).toEqual({ steps: [], repaired: [] });
  });

  it('V4-BR4.3: 1 段以上あったのに全部が落ちる並びは、壊れた保存として初めの順番にする（直した所：order）', () => {
    const { steps, repaired } = read([{ kindId: 'ghost' }, 5, null]);
    expect(steps).toEqual(defaultPreyOrder(TEST_CATALOG));
    expect(repaired).toContain('order');
    expect(repaired).toEqual(['order.0', 'order.1', 'order.2', 'order']);
  });

  it('V4-BR4.2: 並びでない値（文字・数・まとまり・null・真偽）は、初めの順番にして、直した所（order）に数える', () => {
    for (const raw of ['x', 3, { 0: { kindId: 'string' } }, null, true]) {
      const { steps, repaired } = read(raw);
      expect(steps).toEqual(defaultPreyOrder(TEST_CATALOG));
      expect(repaired).toEqual(['order']);
    }
  });

  it('V4-BR1.2: 同じ種類が、隣り合う並びも、離れた並びも、そのまま読める', () => {
    const raw = [step('string', 2, 20), step('string', 3, 40), step('tail'), step('string', 1, 60)];
    expect(read(raw)).toEqual({ steps: raw, repaired: [] });
  });

  it('V4-BR1.3: 位置は保存の項目でなく、並びの順から出る（段に position の項目はない。保存に position があっても読まない）', () => {
    const { steps } = read([{ kindId: 'bird', count: 1, displaySeconds: 30, position: 9 }, { kindId: 'string', position: 0 }]);
    expect(steps.map((s) => s.kindId)).toEqual(['bird', 'string']);
    for (const s of steps) expect(Object.keys(s).sort()).toEqual(['count', 'displaySeconds', 'kindId']);
  });

  it('V4-BR4.3: 読んだ結果は、入力と別の物（読んだあとに入力を変えても、結果は変わらない）', () => {
    const raw = [{ kindId: 'string', count: 2, displaySeconds: 30 }];
    const { steps } = read(raw);
    raw[0].count = 5;
    expect(steps[0].count).toBe(2);
  });
});

describe('V4 遊びを始められるか（canStartPlay。BR1.6）', () => {
  it('V4-BR1.6: 順番に段が 1 つ以上あれば、始められる（理由なし）', () => {
    expect(canStartPlay(withOrder([step('string')]))).toEqual({ canStart: true, reason: 'none' });
    expect(canStartPlay(defaults(TEST_CATALOG))).toEqual({ canStart: true, reason: 'none' });
  });

  it('V4-BR1.6: 順番が空（段が 0）なら、始められない（理由：順番が空）', () => {
    expect(canStartPlay(withOrder([]))).toEqual({ canStart: false, reason: 'order_empty' });
  });

  it('V4-BR1.6: 順番が 14 段でも始められる。型の約束に反する値（並びでない）が来ても、投げずに始められないと答える', () => {
    expect(canStartPlay(withOrder(Array.from({ length: 14 }, () => step('mouse')))).canStart).toBe(true);
    expect(canStartPlay({ preyOrder: undefined as unknown as readonly PreyStep[] })).toEqual({ canStart: false, reason: 'order_empty' });
  });

  it('V4-BR1.6: 空の順番でも、写しは段が 0 の写しを返す（始められるかの答えは別）', () => {
    expect(toPlaySequence(withOrder([]))).toEqual({ steps: [] });
  });
});

describe('V4 0.3.1 までの「✓」と数から順番を作る（orderFromSetups。BR7.1・BR7.3）', () => {
  it('V4-BR7.1: 「✓」の種類を、並びの順に 1 段ずつ。匹数は今の数・時間は 30 秒', () => {
    const setups = setupsWith({ mouse: { selected: true, count: 3 }, string: { selected: true, count: 2 }, kedama: { selected: true, count: 1 } });
    expect(orderFromSetups(setups)).toEqual([step('string', 2), step('mouse', 3), step('kedama', 1)]);
  });

  it('V4-BR7.1: 7 種類とも「✓」なら 7 段（今の数のまま）。全部の数が 1 の初めの保存は、初めの順番と同じ', () => {
    expect(orderFromSetups(defaults(TEST_CATALOG).preySetups)).toEqual(defaultPreyOrder(TEST_CATALOG));
    const all = defaults(TEST_CATALOG).preySetups.map((s, i) => ({ ...s, count: i + 1 }));
    expect(orderFromSetups(all).map((s) => s.count)).toEqual([1, 2, 3, 4, 5, 5, 5]);
  });

  it('V4-BR7.1: 数が 6 以上は 5 に切りつめる（20 でも 5）。数が 0 以下・数でないときは 1', () => {
    const setups = setupsWith({ string: { selected: true, count: 6 }, tail: { selected: true, count: 20 }, teaser: { selected: true, count: 0 }, mouse: { selected: true, count: Number.NaN } });
    expect(orderFromSetups(setups).map((s) => s.count)).toEqual([5, 5, 1, 1]);
  });

  it('V4-BR7.1: 「✓」が 1 つもない入力からは、空の順番を作る（全部を「✓」にする手当ては、呼ぶ側が先に当てる）', () => {
    expect(orderFromSetups(setupsWith({}))).toEqual([]);
    expect(orderFromSetups([])).toEqual([]);
  });

  it('V4-BR7.3: 同じ入力からは、いつも同じ順番を作る。入力を変えない', () => {
    const setups = deepFreeze(setupsWith({ bird: { selected: true, count: 4 }, ball: { selected: true, count: 2 } }));
    const a = orderFromSetups(setups);
    expect(orderFromSetups(setups)).toEqual(a);
    expect(a).toEqual([step('bird', 4), step('ball', 2)]);
  });

  it('V4-BR7.3: 作った順番は、入力と別の物（作ったあとに書きかえても、次の結果は変わらない）', () => {
    const setups = setupsWith({ bird: { selected: true, count: 4 } });
    const a = orderFromSetups(setups);
    a[0].count = 1;
    expect(orderFromSetups(setups)[0].count).toBe(4);
  });
});

describe('V4 遊びを始める時の写し（toPlaySequence。BR3.1〜BR3.4）', () => {
  const custom = (): DeviceSettings => {
    const base = defaults(TEST_CATALOG);
    return {
      ...base,
      preySetups: base.preySetups.map((s) => (s.kindId === 'mouse' ? { ...s, intervalSec: 9, spreadSec: 2.5, sizeScale: 1.5, speedScale: 0.8 } : s)),
      preyOrder: [step('mouse', 3, 45), step('string', 1, 5), step('mouse', 2, 120)],
    };
  };

  it('V4-BR3.1: 順番の各段に、その種類の 4 つの設定を合わせて、段の並びを返す（段の数は順番と同じ・位置は 0 から）', () => {
    const seq = toPlaySequence(custom());
    expect(seq.steps).toEqual([
      { position: 0, kindId: 'mouse', count: 3, displaySeconds: 45, intervalSec: 9, spreadSec: 2.5, sizeScale: 1.5, speedScale: 0.8 },
      { position: 1, kindId: 'string', count: 1, displaySeconds: 5, intervalSec: 3, spreadSec: 1, sizeScale: 1, speedScale: 1 },
      { position: 2, kindId: 'mouse', count: 2, displaySeconds: 120, intervalSec: 9, spreadSec: 2.5, sizeScale: 1.5, speedScale: 0.8 },
    ]);
  });

  it('V4-BR3.1: 初めの値の設定からは、7 種類 7 段の写しができる', () => {
    const seq = toPlaySequence(defaults(TEST_CATALOG));
    expect(seq.steps.map((s) => s.kindId)).toEqual(IDS);
    expect(seq.steps.map((s) => s.position)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('V4-BR3.1: 順番が空なら、段が 0 の写し（投げない）', () => {
    expect(toPlaySequence(withOrder([])).steps).toEqual([]);
  });

  it('V4-BR3.2: 同じ設定からは、いつも同じ写し。呼ぶたびに新しい物を返す', () => {
    const settings = custom();
    const a = toPlaySequence(settings);
    const b = toPlaySequence(settings);
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    expect(a.steps[0]).not.toBe(b.steps[0]);
  });

  it('V4-BR3.2: 設定を変えない（凍らせた設定でも動く）。写しを書きかえても、設定は変わらない', () => {
    const settings = deepFreeze(custom());
    const seq = toPlaySequence(settings);
    (seq.steps as unknown as { count: number }[])[0].count = 5;
    expect(settings.preyOrder[0].count).toBe(3);
    expect(toPlaySequence(settings).steps[0].count).toBe(3);
  });

  it('V4-BR3.2: 写しを作ったあとで設定を変えても、その写しは変わらない', () => {
    const settings = custom();
    const seq = toPlaySequence(settings);
    const before = JSON.stringify(seq);
    const changed: DeviceSettings = {
      ...settings,
      preySetups: settings.preySetups.map((s) => ({ ...s, intervalSec: 1 })),
      preyOrder: [step('bird')],
    };
    expect(toPlaySequence(changed).steps).toHaveLength(1);
    expect(JSON.stringify(seq)).toBe(before);
  });

  it('V4-BR3.3: 種類ごとの設定がない種類の段は、写しに入れない（投げない）。位置は、残った段で 0 から詰める', () => {
    const settings = withOrder([step('string'), step('ghost'), step('tail')]);
    const seq = toPlaySequence(settings);
    expect(seq.steps.map((s) => [s.position, s.kindId])).toEqual([[0, 'string'], [1, 'tail']]);
  });

  it('V4-BR3.3: 全部の段の種類がない順番は、段が 0 の写し。__proto__ を種類にした段も入らない', () => {
    expect(toPlaySequence(withOrder([step('ghost'), step('__proto__'), step('constructor')])).steps).toEqual([]);
  });

  it('V4-BR3.4: 順番の全体を、並びの順に渡す（どの段から始めるかは決めない。先頭は位置 0）', () => {
    const settings = withOrder([step('bird'), step('string'), step('bird'), step('kedama')]);
    const seq = toPlaySequence(settings);
    expect(seq.steps.map((s) => s.kindId)).toEqual(['bird', 'string', 'bird', 'kedama']);
    expect(seq.steps[0].position).toBe(0);
    expect(Object.keys(seq)).toEqual(['steps']);
  });

  it('V4-BR3.4: 14 段の順番も、全部を渡す', () => {
    const fourteen = Array.from({ length: 14 }, (_, i) => step(IDS[i % 7], 1 + (i % 5), 5 + i * 5));
    expect(toPlaySequence(withOrder(fourteen)).steps).toHaveLength(14);
  });

  it('V4-BR1.5: 順番にない種類は、写しに入らない（種類ごとの設定があっても）', () => {
    const seq = toPlaySequence(withOrder([step('string'), step('bird')]));
    expect(seq.steps.map((s) => s.kindId)).toEqual(['string', 'bird']);
    expect(seq.steps.some((s) => s.kindId === 'mouse')).toBe(false);
  });

  it('V4-BR1.5: 順番に 1 種類だけなら、その 1 種類だけが写しに出る', () => {
    expect(toPlaySequence(withOrder([step('kedama', 5, 15)])).steps).toEqual([
      { position: 0, kindId: 'kedama', count: 5, displaySeconds: 15, intervalSec: 4, spreadSec: 1, sizeScale: 1, speedScale: 1 },
    ]);
  });

  it('V4-BR2.3: 同じ種類の段は、その種類の 1 組の設定（間・ばらつき・大きさ・速さ）を同じ値で持つ', () => {
    const seq = toPlaySequence(custom());
    const [a, , c] = seq.steps;
    expect([a.intervalSec, a.spreadSec, a.sizeScale, a.speedScale]).toEqual([c.intervalSec, c.spreadSec, c.sizeScale, c.speedScale]);
    expect(a.count).not.toBe(c.count);
  });

  it('V4-BR2.3: 種類ごとの設定を変えると、同じ種類のどの段の写しにも届く', () => {
    const settings = custom();
    const changed: DeviceSettings = { ...settings, preySetups: settings.preySetups.map((s) => (s.kindId === 'mouse' ? { ...s, sizeScale: 2 } : s)) };
    expect(toPlaySequence(changed).steps.filter((s) => s.kindId === 'mouse').map((s) => s.sizeScale)).toEqual([2, 2]);
  });

  it('V4-BR2.5: 写しは「✓」と数を見ない（「✓」なし・数 20 の種類の段も、段の匹数で写しに入る）', () => {
    const base = defaults(TEST_CATALOG);
    const settings: DeviceSettings = {
      ...base,
      preySetups: base.preySetups.map((s) => (s.kindId === 'tail' ? { ...s, selected: false, count: 20 } : s)),
      preyOrder: [step('tail', 2, 10)],
    };
    expect(toPlaySequence(settings).steps).toEqual([expect.objectContaining({ kindId: 'tail', count: 2, displaySeconds: 10 })]);
  });

  it('V4-BR1.5: 順番から段を消すと、その種類は、次の写しに出ない（種類ごとの設定は残る）。足すと、また出る', () => {
    const s = withOrder([step('string'), step('bird'), step('mouse')]);
    const removed = apply(s, { type: 'removeStep', position: 1 });
    expect(toPlaySequence(removed).steps.map((x) => x.kindId)).toEqual(['string', 'mouse']);
    expect(removed.preySetups.some((x) => x.kindId === 'bird')).toBe(true);
    expect(toPlaySequence(apply(removed, { type: 'addStep', kindId: 'bird' })).steps.map((x) => x.kindId)).toEqual(['string', 'mouse', 'bird']);
  });

  it('V4-BR3.3: 種類ごとの設定が空の設定（型の約束に反する物）でも、投げずに、段が 0 の写しを返す', () => {
    const odd = { preySetups: [], preyOrder: [step('string'), step('tail')] } as Pick<DeviceSettings, 'preySetups' | 'preyOrder'>;
    expect(() => toPlaySequence(odd)).not.toThrow();
    expect(toPlaySequence(odd)).toEqual({ steps: [] });
  });

  it('V4-BR3.4: 写しの段の数は、種類がそろっていれば順番の段の数と同じ。同じ種類が続いても、まとめずに、段ごとに写す', () => {
    for (const n of [0, 1, 7, 14]) {
      const order = Array.from({ length: n }, (_, i) => step(IDS[i % 7], 1 + (i % 5)));
      expect(toPlaySequence(withOrder(order)).steps).toHaveLength(n);
    }
    expect(toPlaySequence(withOrder([step('bird'), step('bird'), step('bird')])).steps.map((x) => x.position)).toEqual([0, 1, 2]);
  });
});
