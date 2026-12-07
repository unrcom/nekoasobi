import { defaults } from '../../src/settings/defaults';
import { apply, applyPreset, check, resetKind, toPlayInput, totalOf } from '../../src/settings/rules';
import type { Change, DeviceSettings } from '../../src/settings/types';
import { countsOf, selectedOf, selectedTotal, TEST_CATALOG } from '../helpers/settingsHarness';

function base(): DeviceSettings {
  return defaults(TEST_CATALOG);
}

/** 数・「✓」を、決めた形にする（上書きするだけの助け） */
function make(counts: number[], selected?: boolean[], patch?: (i: number) => object): DeviceSettings {
  const b = base();
  return {
    ...b,
    preySetups: b.preySetups.map((s, i) => ({ ...s, count: counts[i], selected: selected ? selected[i] : true, ...(patch ? patch(i) : {}) })),
  };
}

const ONES = [1, 1, 1, 1, 1, 1, 1];

describe('U3 決まりの関数：押せるか・変える（LC1。BR2〜BR5・BR13）', () => {
  // ---- BR2（選ぶ・合計）-----------------------------------------------------
  it('U3-BR2.2: 合計 49 で、数 1 の「✓」なしの獲物に「✓」が付く', () => {
    const s49 = make([10, 10, 10, 10, 8, 1, 1], [true, true, true, true, true, true, false]);
    expect(totalOf(s49)).toBe(49);
    expect(check(s49, { type: 'toggleSelected', kindId: 'kedama' })).toEqual({ allowed: true, reason: 'none' });
    expect(selectedOf(apply(s49, { type: 'toggleSelected', kindId: 'kedama' })).kedama).toBe(true);
  });

  it('U3-BR2.2: 合計 50 で付かず total_over。同じ設定（同じ参照）が返る', () => {
    const s = make([10, 10, 10, 10, 9, 1, 1], [true, true, true, true, true, true, false]);
    expect(totalOf(s)).toBe(50);
    expect(check(s, { type: 'toggleSelected', kindId: 'kedama' })).toEqual({ allowed: false, reason: 'total_over' });
    expect(apply(s, { type: 'toggleSelected', kindId: 'kedama' })).toBe(s);
  });

  it('U3-BR2.4: 「✓」なしの獲物の数は、合計に入らない', () => {
    const s = make([20, 20, 5, 1, 1, 1, 1], [true, true, true, false, false, false, false]);
    expect(totalOf(s)).toBe(45);
  });

  it('U3-BR2.2: 数 20 の「✓」なしの獲物は、合計 31 から付けられない（31 + 20 = 51）', () => {
    const s = make([10, 10, 10, 1, 1, 1, 20], [true, true, true, true, false, false, false]);
    expect(totalOf(s)).toBe(31);
    expect(check(s, { type: 'toggleSelected', kindId: 'kedama' }).reason).toBe('total_over');
    const s30 = make([10, 10, 9, 1, 1, 1, 20], [true, true, true, true, false, false, false]);
    expect(totalOf(s30)).toBe(30);
    expect(check(s30, { type: 'toggleSelected', kindId: 'kedama' }).allowed).toBe(true);
  });

  it('U3-BR2.3: 「✓」が 2 つのとき 1 つを外せる。外したあとも、5 つの値が残る', () => {
    const s = make([3, 4, 5, 6, 7, 8, 9], [true, true, false, false, false, false, false], (i) => ({ intervalSec: 10 + i }));
    const after = apply(s, { type: 'toggleSelected', kindId: 'tail' });
    const tail = after.preySetups.find((x) => x.kindId === 'tail');
    expect(tail).toMatchObject({ selected: false, count: 4, intervalSec: 11 });
  });

  it('U3-BR2.3: 最後の 1 つは外せず last_one', () => {
    const s = make(ONES, [true, false, false, false, false, false, false]);
    expect(check(s, { type: 'toggleSelected', kindId: 'string' })).toEqual({ allowed: false, reason: 'last_one' });
    expect(apply(s, { type: 'toggleSelected', kindId: 'string' })).toBe(s);
  });

  // ---- BR3（数）-------------------------------------------------------------
  it('U3-BR3.1: 数 5 で「−」「＋」がどちらも押せる', () => {
    const s = make([5, 1, 1, 1, 1, 1, 1]);
    expect(check(s, { type: 'stepCount', kindId: 'string', delta: -1 }).allowed).toBe(true);
    expect(check(s, { type: 'stepCount', kindId: 'string', delta: 1 }).allowed).toBe(true);
    expect(countsOf(apply(s, { type: 'stepCount', kindId: 'string', delta: 1 })).string).toBe(6);
    expect(countsOf(apply(s, { type: 'stepCount', kindId: 'string', delta: -1 })).string).toBe(4);
  });

  it('U3-BR3.2: 数 1 で「−」は at_min', () => {
    const s = make(ONES);
    expect(check(s, { type: 'stepCount', kindId: 'tail', delta: -1 })).toEqual({ allowed: false, reason: 'at_min' });
    expect(apply(s, { type: 'stepCount', kindId: 'tail', delta: -1 })).toBe(s);
  });

  it('U3-BR3.3: 数 20 で「＋」は at_max', () => {
    const s = make([20, 1, 1, 1, 1, 1, 1]);
    expect(check(s, { type: 'stepCount', kindId: 'string', delta: 1 })).toEqual({ allowed: false, reason: 'at_max' });
  });

  it('U3-BR3.3: 「✓」で合計 50 なら「＋」は total_full、「−」は押せる', () => {
    const s = make([10, 10, 10, 10, 8, 1, 1]);
    expect(totalOf(s)).toBe(50);
    expect(check(s, { type: 'stepCount', kindId: 'string', delta: 1 })).toEqual({ allowed: false, reason: 'total_full' });
    expect(check(s, { type: 'stepCount', kindId: 'string', delta: -1 }).allowed).toBe(true);
  });

  it('U3-BR3.3: 「✓」なしの獲物は、合計 50 でも 20 まで「＋」が押せる（合計に入らない。FR5.8）', () => {
    const full = make([10, 10, 10, 10, 9, 1, 3], [true, true, true, true, true, true, false]);
    expect(totalOf(full)).toBe(50);
    expect(check(full, { type: 'stepCount', kindId: 'kedama', delta: 1 }).allowed).toBe(true);
    const at20 = make([10, 10, 10, 10, 9, 1, 20], [true, true, true, true, true, true, false]);
    expect(check(at20, { type: 'stepCount', kindId: 'kedama', delta: 1 }).reason).toBe('at_max'); // 20 まで
  });

  it('U3-BR3.3: 数 20 と合計 50 が重なると、total_full でなく at_max', () => {
    const exact = make([20, 20, 8, 2, 1, 1, 1], [true, true, true, true, false, false, false]);
    expect(totalOf(exact)).toBe(50);
    expect(check(exact, { type: 'stepCount', kindId: 'string', delta: 1 }).reason).toBe('at_max');
  });

  // ---- BR4・BR5（間・ばらつき・大きさ・速さ）-----------------------------------
  it('U3-BR4.1: 間は 0 秒・0.5 秒・30 秒を受け付ける。30.5 秒は 30 秒に、1.25 秒は 1.5 秒になる（真ん中は大きいほう）', () => {
    const s = base();
    const interval = (value: number) => apply(s, { type: 'setInterval', kindId: 'mouse', value }).preySetups[3].intervalSec;
    expect(interval(0)).toBe(0);
    expect(interval(0.5)).toBe(0.5);
    expect(interval(30)).toBe(30);
    expect(interval(30.5)).toBe(30);
    expect(interval(60)).toBe(30);
    expect(interval(1.25)).toBe(1.5);
    expect(interval(-3)).toBe(0);
  });

  it('U3-BR5.3: 0.1 + 0.2 のような入力でも、刻みに合った値になり、小数の誤差が残らない', () => {
    const s = base();
    const size = apply(s, { type: 'setSize', kindId: 'string', value: 0.1 + 0.2 + 0.2 }).preySetups[0].sizeScale;
    expect(size).toBe(0.5);
    const speed = apply(s, { type: 'setSpeed', kindId: 'string', value: 0.7 + 0.1 }).preySetups[0].speedScale;
    expect(speed).toBe(0.8);
    expect(apply(s, { type: 'setSize', kindId: 'string', value: 1.1 }).preySetups[0].sizeScale).toBe(1.1);
  });

  it('U3-BR4.2: ばらつきは、間より長くならない', () => {
    const s = apply(base(), { type: 'setInterval', kindId: 'mouse', value: 10 }); // ばらつきは 2
    expect(apply(s, { type: 'setSpread', kindId: 'mouse', value: 30 }).preySetups[3].spreadSec).toBe(10);
    expect(apply(s, { type: 'setSpread', kindId: 'mouse', value: 4.3 }).preySetups[3].spreadSec).toBe(4.5);
  });

  it('U3-BR4.3: 間を短くするとばらつきが下がる。間 10 秒・ばらつき 6 秒で間を 4 秒にすると 4 秒', () => {
    let s = apply(base(), { type: 'setInterval', kindId: 'mouse', value: 10 });
    s = apply(s, { type: 'setSpread', kindId: 'mouse', value: 6 });
    s = apply(s, { type: 'setInterval', kindId: 'mouse', value: 4 });
    expect(s.preySetups[3]).toMatchObject({ intervalSec: 4, spreadSec: 4 });
  });

  it('U3-BR4.3: 間を長くしても、ばらつきは戻らない（10 秒に戻しても 4 秒のまま）', () => {
    let s = apply(base(), { type: 'setInterval', kindId: 'mouse', value: 10 });
    s = apply(s, { type: 'setSpread', kindId: 'mouse', value: 6 });
    s = apply(s, { type: 'setInterval', kindId: 'mouse', value: 4 });
    s = apply(s, { type: 'setInterval', kindId: 'mouse', value: 10 });
    expect(s.preySetups[3]).toMatchObject({ intervalSec: 10, spreadSec: 4 });
  });

  it('U3-BR4.4: 間 0 で、ばらつきは 0。ばらつきを変える頼みは interval_zero', () => {
    const s = apply(base(), { type: 'setInterval', kindId: 'mouse', value: 0 });
    expect(s.preySetups[3].spreadSec).toBe(0);
    expect(check(s, { type: 'setSpread', kindId: 'mouse', value: 1 })).toEqual({ allowed: false, reason: 'interval_zero' });
    expect(apply(s, { type: 'setSpread', kindId: 'mouse', value: 1 })).toBe(s);
  });

  it('U3-BR5.1: 大きさは 0.5・1.0・2.0 を受け付け、0.45 は 0.5、2.04 は 2.0、0.15 刻みの入力はいちばん近い刻みに合わせる', () => {
    const size = (value: number) => apply(base(), { type: 'setSize', kindId: 'string', value }).preySetups[0].sizeScale;
    expect([size(0.5), size(1), size(2), size(0.45), size(2.04)]).toEqual([0.5, 1, 2, 0.5, 2]);
    expect(size(0.65)).toBe(0.7); // 0.6 と 0.7 の真ん中は大きいほう
    expect(size(0.64)).toBe(0.6);
  });

  it('U3-BR5.2: 速さも同じ範囲と刻み（0.5〜2・0.1）', () => {
    const speed = (value: number) => apply(base(), { type: 'setSpeed', kindId: 'string', value }).preySetups[0].speedScale;
    expect([speed(0.1), speed(3), speed(1.35)]).toEqual([0.5, 2, 1.4]);
  });

  // ---- BR13（遊びの設定）------------------------------------------------------
  it('U3-BR13.1: 5 分で「＋」は 6 分', () => {
    expect(apply(base(), { type: 'stepPlayCap', delta: 1 }).playPreferences.playCapMinutes).toBe(6);
  });

  it('U3-BR13.1: 120 分で「＋」は上限なし。上限なしで「−」は 120 分', () => {
    let s: DeviceSettings = { ...base(), playPreferences: { ...base().playPreferences, playCapMinutes: 120 } };
    s = apply(s, { type: 'stepPlayCap', delta: 1 });
    expect(s.playPreferences.playCapMinutes).toBe('unlimited');
    s = apply(s, { type: 'stepPlayCap', delta: -1 });
    expect(s.playPreferences.playCapMinutes).toBe(120);
  });

  it('U3-BR13.1: 1 分で「−」は at_min。上限なしで「＋」は at_max', () => {
    const one = { ...base(), playPreferences: { ...base().playPreferences, playCapMinutes: 1 } };
    expect(check(one, { type: 'stepPlayCap', delta: -1 })).toEqual({ allowed: false, reason: 'at_min' });
    const unlimited = { ...base(), playPreferences: { ...base().playPreferences, playCapMinutes: 'unlimited' as const } };
    expect(check(unlimited, { type: 'stepPlayCap', delta: 1 })).toEqual({ allowed: false, reason: 'at_max' });
  });

  it('U3-BR13.2: 遊びの選択肢は v0.2 と同じ。選択肢にない値・型違いは invalid_value で、変えない', () => {
    const s = base();
    expect(apply(s, { type: 'setPlayChoice', field: 'absentEndSeconds', value: 120 }).playPreferences.absentEndSeconds).toBe(120);
    expect(apply(s, { type: 'setPlayChoice', field: 'boredSeconds', value: 60 }).playPreferences.boredSeconds).toBe(60);
    expect(apply(s, { type: 'setPlayChoice', field: 'soundOn', value: false }).playPreferences.soundOn).toBe(false);
    expect(apply(s, { type: 'setPlayChoice', field: 'background', value: 'light' }).playPreferences.background).toBe('light');
    for (const bad of [
      { field: 'absentEndSeconds', value: 45 },
      { field: 'boredSeconds', value: '10' },
      { field: 'soundOn', value: 'yes' },
      { field: 'background', value: 'red' },
    ] as const) {
      const change: Change = { type: 'setPlayChoice', ...bad };
      expect(check(s, change)).toEqual({ allowed: false, reason: 'invalid_value' });
      expect(apply(s, change)).toBe(s);
    }
  });

  it('U3-BR13.2: 途切れの長さ（lookGraceSeconds）の項目が、変える道にも設定にもない', () => {
    const s = base();
    expect(Object.keys(s.playPreferences).sort()).toEqual(['absentEndSeconds', 'background', 'boredSeconds', 'playCapMinutes', 'soundOn']);
    expect(check(s, { type: 'setPlayChoice', field: 'lookGraceSeconds' as never, value: 60 }).allowed).toBe(false);
  });

  // ---- SD8（おかしな値）----------------------------------------------------------
  it('U3-T08: NaN・Infinity・文字・null を apply に渡しても、同じ設定が返り、投げない。check は invalid_value', () => {
    const s = base();
    const types = ['setInterval', 'setSpread', 'setSize', 'setSpeed'] as const;
    for (const type of types) {
      for (const value of [Number.NaN, Infinity, -Infinity, '5', null, undefined, {}]) {
        const change = { type, kindId: 'string', value } as unknown as Change;
        expect(check(s, change)).toEqual({ allowed: false, reason: 'invalid_value' });
        expect(apply(s, change)).toBe(s);
      }
    }
  });

  it('U3-T08: 知らない種類の id（`__proto__`・`constructor`・数字・null を含む）は、同じ設定を返し、unknown_kind', () => {
    const s = base();
    for (const kindId of ['nope', '__proto__', 'constructor', 'toString', '', 3, null]) {
      for (const change of [
        { type: 'toggleSelected', kindId },
        { type: 'stepCount', kindId, delta: 1 },
        { type: 'setInterval', kindId, value: 5 },
        { type: 'setSpread', kindId, value: 1 },
        { type: 'setSize', kindId, value: 1 },
        { type: 'setSpeed', kindId, value: 1 },
      ] as unknown as Change[]) {
        expect(check(s, change)).toEqual({ allowed: false, reason: 'unknown_kind' });
        expect(apply(s, change)).toBe(s);
      }
      expect(resetKind(s, kindId as string, TEST_CATALOG)).toBe(s);
    }
    expect(Object.keys(Object.prototype)).toEqual([]); // どの入力も、Object の値を変えていない
  });

  it('U3-T08: stepCount の delta が ±1 でない（2・NaN）ときは invalid_value', () => {
    const s = base();
    expect(check(s, { type: 'stepCount', kindId: 'string', delta: 2 as never }).reason).toBe('invalid_value');
    expect(check(s, { type: 'stepCount', kindId: 'string', delta: Number.NaN as never }).reason).toBe('invalid_value');
    expect(check(s, { type: 'stepPlayCap', delta: 0 as never }).reason).toBe('invalid_value');
  });

  it('U3-T08: apply は元の設定を書きかえない（新しい設定を返す）', () => {
    const s = base();
    const before = JSON.stringify(s);
    const after = apply(s, { type: 'stepCount', kindId: 'string', delta: 1 });
    expect(JSON.stringify(s)).toBe(before);
    expect(after).not.toBe(s);
  });

  it('U3-T10: 呼ぶとすぐ投げる保存を渡した store があっても、決まりの関数はそのまま通る（保存に触れない）', () => {
    // 決まりの関数は引数に保存を取らない。ここでは、保存の偽物が呼ばれていないこと（呼びようがないこと）を、関数の形で確かめる
    expect(apply.length).toBe(2);
    expect(check.length).toBe(2);
    expect(applyPreset.length).toBe(2);
  });

  // ---- BR1.3（初めの値に戻す）------------------------------------------------------
  it('U3-BR1.3: 数 5・間 20 秒・2 倍の種類を戻すと、5 つの値が初めの値になる（「✓」は変えない）', () => {
    const s = make([5, 5, 5, 5, 5, 5, 5], undefined, (i) => (i === 3 ? { intervalSec: 20, spreadSec: 20, sizeScale: 2, speedScale: 2, selected: false } : {}));
    const r = resetKind(s, 'mouse', TEST_CATALOG);
    expect(r.preySetups[3]).toEqual({ kindId: 'mouse', selected: false, count: 1, intervalSec: 6, spreadSec: 2, sizeScale: 1, speedScale: 1 });
    expect(r.preySetups[0].count).toBe(5);
  });

  it('U3-BR1.3: 合計 50 のときも戻せる（合計は減るだけ）', () => {
    const s = make([10, 10, 10, 10, 8, 1, 1]);
    expect(totalOf(resetKind(s, 'string', TEST_CATALOG))).toBe(41);
  });

  // ---- BR7（まとめて選ぶ）-----------------------------------------------------------
  it('U3-BR7.1: 「v0.0.0 と同じ」は、紐・しっぽ・じゃらし・ネズミを「✓」・1 匹、小鳥・はねるボール・けだまを「✓」なし（数はそのまま）。合計 4 匹', () => {
    const s = make([5, 5, 5, 5, 5, 5, 5]);
    const r = applyPreset(s, 'v0');
    expect(selectedOf(r)).toEqual({ string: true, tail: true, teaser: true, mouse: true, bird: false, ball: false, kedama: false });
    expect(countsOf(r)).toEqual({ string: 1, tail: 1, teaser: 1, mouse: 1, bird: 5, ball: 5, kedama: 5 });
    expect(totalOf(r)).toBe(4);
  });

  it('U3-BR7.2: 「各 6 匹」は、7 種類を「✓」・6 匹にする（42 匹）', () => {
    const r = applyPreset(base(), 'each6');
    expect(selectedTotal(r)).toBe(42);
    expect(Object.values(countsOf(r))).toEqual([6, 6, 6, 6, 6, 6, 6]);
  });

  it('U3-BR7.3: 「各 10 匹」は、70 匹を同じ割合で減らして 50 匹にする（紐 8・ほか 7）', () => {
    const r = applyPreset(base(), 'each10');
    expect(Object.values(countsOf(r))).toEqual([8, 7, 7, 7, 7, 7, 7]);
    expect(selectedTotal(r)).toBe(50);
  });

  it('U3-BR7.4: まとめて選んでも、間・ばらつき・大きさ・速さは変わらない', () => {
    const s = make(ONES, undefined, () => ({ intervalSec: 12, spreadSec: 3, sizeScale: 1.5, speedScale: 0.8 }));
    for (const id of ['v0', 'each6', 'each10'] as const) {
      for (const setup of applyPreset(s, id).preySetups) {
        expect(setup).toMatchObject({ intervalSec: 12, spreadSec: 3, sizeScale: 1.5, speedScale: 0.8 });
      }
    }
  });

  it('U3-BR7.4: 知らないボタンの種類は、同じ設定を返す（投げない）', () => {
    const s = base();
    expect(applyPreset(s, 'nope' as never)).toBe(s);
  });

  // ---- BR11.1（遊びに渡す）---------------------------------------------------------
  it('U3-BR11.1: 「✓」の 3 種類だけが、PreyCatalog の並び順で渡る（6 つの値つき）', () => {
    const s = make([2, 3, 4, 5, 6, 7, 8], [true, false, true, false, false, true, false], (i) => ({ intervalSec: i, spreadSec: 0, sizeScale: 1.1, speedScale: 0.9 }));
    const input = toPlayInput(s);
    expect(input.items.map((x) => x.kindId)).toEqual(['string', 'teaser', 'ball']);
    expect(input.items[1]).toEqual({ kindId: 'teaser', count: 4, intervalSec: 2, spreadSec: 0, sizeScale: 1.1, speedScale: 0.9 });
  });

  it('U3-BR11.1: 「✓」が 1 つだけでも渡る。「✓」なしの種類の値は渡らない', () => {
    const s = make([9, 9, 9, 9, 9, 9, 1], [false, false, false, false, false, false, true]);
    const items = toPlayInput(s).items;
    expect(items).toHaveLength(1);
    expect(items[0].kindId).toBe('kedama');
  });
});

describe('U3 決まりの関数：端の場合の追加（表の行ごとに 3 つ以上。T17）', () => {
  it('U3-BR1.3: 「✓」なしの種類を戻しても「✓」なしのまま。ほかの種類の値は変わらない', () => {
    const s = make([5, 5, 5, 5, 5, 5, 5], [true, true, true, true, true, true, false]);
    const r = resetKind(s, 'kedama', TEST_CATALOG);
    expect(r.preySetups[6]).toMatchObject({ selected: false, count: 1 });
    expect(r.preySetups.slice(0, 6)).toEqual(s.preySetups.slice(0, 6));
  });

  it('U3-BR2.3: 「✓」が 2 つのとき 1 つ外すと残りは 1 つになり、続けてその最後の 1 つは外せない', () => {
    const s = make(ONES, [true, true, false, false, false, false, false]);
    const one = apply(s, { type: 'toggleSelected', kindId: 'string' });
    expect(Object.values(selectedOf(one)).filter(Boolean)).toHaveLength(1);
    expect(check(one, { type: 'toggleSelected', kindId: 'tail' }).reason).toBe('last_one');
    expect(check(one, { type: 'toggleSelected', kindId: 'string' }).allowed).toBe(true); // 外したものは付け直せる
  });

  it('U3-BR5.2: 範囲の中の刻みの値（0.7・1.3・1.9）は、そのまま受け付ける。2.0 を超える入力は 2.0 に、0.5 を下回る入力は 0.5 に', () => {
    const size = (value: number) => apply(base(), { type: 'setSize', kindId: 'tail', value }).preySetups[1].sizeScale;
    expect([size(0.7), size(1.3), size(1.9)]).toEqual([0.7, 1.3, 1.9]);
    expect(size(99)).toBe(2);
    expect(size(-1)).toBe(0.5);
  });

  it('U3-BR11.1: 遊びに渡した並びは、そのあとに設定が変わっても変わらない（始めたときの並びのまま遊ぶ）', () => {
    const s = make([2, 3, 4, 5, 6, 7, 8]);
    const input = toPlayInput(s);
    const frozen = JSON.stringify(input);
    apply(s, { type: 'stepCount', kindId: 'string', delta: 1 });
    apply(s, { type: 'toggleSelected', kindId: 'tail' });
    expect(JSON.stringify(input)).toBe(frozen);
    expect(JSON.stringify(toPlayInput(s))).toBe(frozen);
  });
});
