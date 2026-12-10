/**
 * U9 UT-03（種類の確かめ）・UT-04 (e)（スライダーの表と U3 の合い）・UT-05（読み込んだ値）・UT-06（保存の失敗の項目の名前）。
 * U3 の決まりの関数は本物（NFR10.4）。
 */
import { apply, defaults } from '../../../src/settings';
import type { DeviceSettings } from '../../../src/settings/types';
import { PREY_KINDS, PREY_KIND_IDS } from '../../../src/prey/kinds';
import {
  fieldKey,
  parseKindParam,
  parseSaveField,
  PREY_ITEMS,
  repairedScales,
  SLIDER_SPECS,
  spreadSpec,
  type PreySettingField,
} from '../../../src/preySetup/boundary';
import { clearedDraft, nextDraft, shownValue } from '../../../src/preySetup/draftValue';

const base = (): DeviceSettings => defaults(PREY_KINDS);
const withMouse = (patch: Record<string, number>): DeviceSettings => {
  const s = base();
  return { ...s, preySetups: s.preySetups.map((p) => (p.kindId === 'mouse' ? { ...p, ...patch } : p)) };
};
const mouseOf = (s: DeviceSettings) => s.preySetups.find((p) => p.kindId === 'mouse')!;

describe('U9 UT-03: parseKindParam', () => {
  it('U9 UT-03: 7 種類の id だけが種類（Set で確かめる）', () => {
    expect(PREY_KIND_IDS).toHaveLength(7);
    for (const id of PREY_KIND_IDS) expect(parseKindParam(id)).toBe(id);
  });

  it('U9 UT-03: 知らない種類・空・並び・ない・数・大文字・空白つき・__proto__・constructor・100 文字は null', () => {
    const bad: unknown[] = ['dragon', '', ['mouse', 'bird'], ['mouse'], undefined, null, 3, {}, 'Mouse', ' mouse', 'mouse ', '__proto__', 'constructor', 'toString', 'x'.repeat(100)];
    for (const raw of bad) expect(parseKindParam(raw)).toBeNull();
  });
});

describe('U9 UT-04: スライダーの表（SLIDER_SPECS）と U3 の決まりの合い', () => {
  it('U9 UT-04: (e) 端の外の値を U3 の apply に通すと、表の min・max に収まる（間・大きさ・速さ）', () => {
    const cases = [
      { item: 'interval', type: 'setInterval', read: (s: DeviceSettings) => mouseOf(s).intervalSec },
      { item: 'size', type: 'setSize', read: (s: DeviceSettings) => mouseOf(s).sizeScale },
      { item: 'speed', type: 'setSpeed', read: (s: DeviceSettings) => mouseOf(s).speedScale },
    ] as const;
    for (const c of cases) {
      const spec = SLIDER_SPECS[c.item];
      const low = apply(base(), { type: c.type, kindId: 'mouse', value: spec.min - spec.step });
      const high = apply(base(), { type: c.type, kindId: 'mouse', value: spec.max + spec.step });
      expect(c.read(low)).toBe(spec.min);
      expect(c.read(high)).toBe(spec.max);
    }
  });

  it('U9 UT-04: (e) ばらつきは、右の端が今の間。間の外の値は、間に収まる', () => {
    const s = withMouse({ intervalSec: 12 });
    expect(spreadSpec(12)).toEqual({ min: 0, max: 12, step: SLIDER_SPECS.spread.step });
    expect(mouseOf(apply(s, { type: 'setSpread', kindId: 'mouse', value: 12 + SLIDER_SPECS.spread.step })).spreadSec).toBe(12);
    expect(mouseOf(apply(s, { type: 'setSpread', kindId: 'mouse', value: -SLIDER_SPECS.spread.step })).spreadSec).toBe(0);
    expect(spreadSpec(-3).max).toBe(0);
  });

  it('U9 UT-04: 範囲・刻みは U3 の定数と同じ（0〜30 秒・0.5 秒刻み、0.5〜2 倍・0.1 倍刻み。0.3.1 で間の最大を 60 から 30 に）', () => {
    expect(SLIDER_SPECS.interval).toEqual({ min: 0, max: 30, step: 0.5 });
    expect(SLIDER_SPECS.spread).toEqual({ min: 0, max: 30, step: 0.5 });
    expect(SLIDER_SPECS.size).toEqual({ min: 0.5, max: 2, step: 0.1 });
    expect(SLIDER_SPECS.speed).toEqual({ min: 0.5, max: 2, step: 0.1 });
  });
});

describe('U9 UT-05: 読み込んだ値（repairedScales）', () => {
  it('U9 UT-05: 範囲の外 3.5 は 2.0、0.25 は 0.5、刻みに乗らない 1.23 は 1.2。直したことが分かる', () => {
    expect(repairedScales(withMouse({ sizeScale: 3.5 }), 'mouse', PREY_KINDS)).toMatchObject({ sizeScale: 2, repaired: ['size'] });
    expect(repairedScales(withMouse({ sizeScale: 0.25 }), 'mouse', PREY_KINDS)).toMatchObject({ sizeScale: 0.5, repaired: ['size'] });
    expect(repairedScales(withMouse({ sizeScale: 1.23 }), 'mouse', PREY_KINDS)).toMatchObject({ sizeScale: 1.2, repaired: ['size'] });
  });

  it('U9 UT-05: 数でない値（NaN）は、U3 の resetKind が返す初めの値。無限も', () => {
    const r = repairedScales(withMouse({ speedScale: Number.NaN }), 'mouse', PREY_KINDS);
    expect(r.speedScale).toBe(1);
    expect(r.repaired).toEqual(['speed']);
    expect(repairedScales(withMouse({ sizeScale: Number.POSITIVE_INFINITY }), 'mouse', PREY_KINDS)).toMatchObject({ sizeScale: 1, repaired: ['size'] });
  });

  it('U9 UT-05: 正しい値は直さず、直したことにもしない', () => {
    expect(repairedScales(withMouse({ sizeScale: 1.5, speedScale: 0.7 }), 'mouse', PREY_KINDS)).toEqual({ sizeScale: 1.5, speedScale: 0.7, repaired: [] });
  });
});

describe('U9 UT-06: fieldKey・parseSaveField（Q-B=A：U9 が型を持つ）', () => {
  it('U9 UT-06: mouse.size は item、別の獲物は other-kind、null・undefined は none', () => {
    expect(parseSaveField('mouse.size', 'mouse')).toEqual({ tag: 'item', item: 'size' });
    expect(parseSaveField('bird.size', 'mouse')).toEqual({ tag: 'other-kind' });
    expect(parseSaveField(null, 'mouse')).toEqual({ tag: 'none' });
    expect(parseSaveField(undefined, 'mouse')).toEqual({ tag: 'none' });
  });

  it('U9 UT-06: 決めた形でないものは malformed（size・mouse.・.size・mouse.size.x・__proto__.size・mouse.__proto__・Mouse.size・100 文字・数）', () => {
    const bad: unknown[] = ['size', 'mouse.', '.size', 'mouse.size.x', '__proto__.size', 'mouse.__proto__', 'Mouse.size', 'x'.repeat(100), 7, {}, 'mouse.selected'];
    for (const f of bad) expect(parseSaveField(f, 'mouse')).toEqual({ tag: 'malformed' });
  });

  it('V4U3-BR2.2: 「同時に出る数」（count）は S8 の項目ではない。mouse.count は決めた形でない（malformed）。項目は 6 つ（0.4.0 U10 で、音の選び sound を足した）', () => {
    expect(PREY_ITEMS).toEqual(['interval', 'spread', 'size', 'speed', 'sound', 'reset']);
    expect(parseSaveField('mouse.count', 'mouse')).toEqual({ tag: 'malformed' });
    expect(parseSaveField('bird.count', 'mouse')).toEqual({ tag: 'malformed' });
  });

  it('U9 UT-06: 7 種類 × 6 項目の全部の組が、今の獲物のとき item になる（数は積から作る。積が 0 でない）', () => {
    const product = PREY_KIND_IDS.length * PREY_ITEMS.length;
    expect(product).toBeGreaterThan(0);
    expect(product).toBe(42);
    let passed = 0;
    for (const kind of PREY_KIND_IDS) {
      for (const item of PREY_ITEMS) {
        expect(parseSaveField(fieldKey(kind, item), kind)).toEqual({ tag: 'item', item });
        passed += 1;
      }
    }
    expect(passed).toBe(product);
  });

  it('U9 UT-06: PreySettingField は string に代入できる（型の確かめ。npm run typecheck でも落ちる）', () => {
    const f: PreySettingField = fieldKey('mouse', 'size');
    const asString: string = f;
    expect(asString).toBe('mouse.size');
  });
});

describe('U9 PT-08 (下書き): shownValue・nextDraft', () => {
  it('U9 PT-08: 下書きは、設定の値が動かし始めの値のままのときだけ見せる。指を離したら消す', () => {
    const draft = nextDraft(null, 1, 1.3);
    expect(shownValue(1, draft)).toBe(1.3);
    expect(shownValue(1.5, draft)).toBe(1.5); // 設定が変わったら、下書きは見せない
    expect(shownValue(1, clearedDraft())).toBe(1);
  });

  it('U9 PT-08: 続けて動かしている間、base は変えない。設定の値が変わったら、新しい base で始める', () => {
    const a = nextDraft(null, 1, 1.3);
    const b = nextDraft(a, 1, 1.7);
    expect(b).toEqual({ base: 1, value: 1.7 });
    expect(nextDraft(b, 1.7, 1.9)).toEqual({ base: 1.7, value: 1.9 });
  });
});
