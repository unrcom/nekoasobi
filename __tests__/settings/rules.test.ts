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
    // U1（v0.4.0）：カメラ（cameraOn）が足されたので見込みに足した（BR8.2）。途切れの長さの項目は、今もない
    expect(Object.keys(s.playPreferences).sort()).toEqual(['absentEndSeconds', 'background', 'boredSeconds', 'cameraOn', 'playCapMinutes', 'soundOn']);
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

// ======================================================================================
// v0.4.0 U1「設定の土台」：順番の段の操作 7 つ・カメラ・回数・印（BR1.x・BR2.x・BR5.x・BR6.x・BR8.1）
// ======================================================================================
const step = (kindId: string, count = 1, displaySeconds = 30) => ({ kindId, count, displaySeconds });
const orderOf = (...steps: ReturnType<typeof step>[]): DeviceSettings => ({ ...base(), preyOrder: steps });
const kindsOf = (s: DeviceSettings) => s.preyOrder.map((x) => x.kindId);
const FIVE_REASONS = ['step_full', 'step_not_found', 'at_edge', 'unknown_kind', 'invalid_value'];

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

describe('V4 段を足す・消す（addStep・removeStep。BR1.1・BR1.2・BR1.3・BR1.7・BR1.8）', () => {
  it('V4-BR1.8: 段を足すと、末尾に、匹数 1・見せる時間 30 秒の段ができる（ほかの段の値には左右されない）', () => {
    const s = orderOf(step('string', 5, 120), step('tail', 3, 60));
    const out = apply(s, { type: 'addStep', kindId: 'bird' });
    expect(out.preyOrder).toEqual([step('string', 5, 120), step('tail', 3, 60), step('bird', 1, 30)]);
    expect(check(s, { type: 'addStep', kindId: 'bird' })).toEqual({ allowed: true, reason: 'none' });
  });

  it('V4-BR1.8: 空の順番に足すと、その 1 段だけの順番になる', () => {
    expect(apply(orderOf(), { type: 'addStep', kindId: 'kedama' }).preyOrder).toEqual([step('kedama')]);
  });

  it('V4-BR1.1: 段が 14 のとき、足せない（段がいっぱい）。同じ参照が返る。13 段からは、足せて 14 段になる', () => {
    const thirteen = orderOf(...Array.from({ length: 13 }, (_, i) => step(TEST_CATALOG[i % 7].id)));
    const fourteen = apply(thirteen, { type: 'addStep', kindId: 'string' });
    expect(fourteen.preyOrder).toHaveLength(14);
    expect(check(fourteen, { type: 'addStep', kindId: 'string' })).toEqual({ allowed: false, reason: 'step_full' });
    expect(apply(fourteen, { type: 'addStep', kindId: 'string' })).toBe(fourteen);
  });

  it('V4-BR1.1: 7 段から足し続けると、14 段で止まる。消すと、また足せる', () => {
    let s = base();
    for (let i = 0; i < 20; i += 1) s = apply(s, { type: 'addStep', kindId: 'tail' });
    expect(s.preyOrder).toHaveLength(14);
    const less = apply(s, { type: 'removeStep', position: 13 });
    expect(check(less, { type: 'addStep', kindId: 'tail' }).allowed).toBe(true);
  });

  it('V4-BR1.7: 知らない種類は足せない（unknown_kind）。__proto__・constructor・数・null・未指定も同じ。同じ参照が返る', () => {
    const s = base();
    for (const kindId of ['ghost', '__proto__', 'constructor', 'toString', '', 7, null, undefined]) {
      const change = { type: 'addStep', kindId } as unknown as Change;
      expect(check(s, change)).toEqual({ allowed: false, reason: 'unknown_kind' });
      expect(apply(s, change)).toBe(s);
    }
  });

  it('V4-BR1.2: 同じ種類を、何度でも足せる。隣り合ってもよい', () => {
    let s = orderOf(step('string'));
    s = apply(s, { type: 'addStep', kindId: 'string' });
    s = apply(s, { type: 'addStep', kindId: 'string' });
    expect(kindsOf(s)).toEqual(['string', 'string', 'string']);
  });

  it('V4-BR1.7: 位置の段を消す。残りの位置は詰まる（最後の 1 段も消せて、空になる）', () => {
    const s = orderOf(step('string'), step('tail'), step('bird'));
    expect(kindsOf(apply(s, { type: 'removeStep', position: 1 }))).toEqual(['string', 'bird']);
    expect(kindsOf(apply(s, { type: 'removeStep', position: 0 }))).toEqual(['tail', 'bird']);
    expect(kindsOf(apply(s, { type: 'removeStep', position: 2 }))).toEqual(['string', 'tail']);
    const one = orderOf(step('mouse'));
    expect(apply(one, { type: 'removeStep', position: 0 }).preyOrder).toEqual([]);
  });

  it('V4-BR1.3: 同じ種類の段があっても、位置で見分けて消す（位置 2 の段だけが消える）', () => {
    const s = orderOf(step('string', 1), step('tail'), step('string', 2), step('string', 3));
    expect(apply(s, { type: 'removeStep', position: 2 }).preyOrder).toEqual([step('string', 1), step('tail'), step('string', 3)]);
    expect(apply(s, { type: 'removeStep', position: 0 }).preyOrder).toEqual([step('tail'), step('string', 2), step('string', 3)]);
  });

  it('V4-BR1.3: 位置が順番の外（負・段の数以上・小数・NaN・文字・null）なら、段が見つからない。同じ参照が返る。空の順番でも同じ', () => {
    const s = orderOf(step('string'), step('tail'));
    for (const position of [-1, 2, 99, 0.5, Number.NaN, Infinity, '0', null, undefined]) {
      const change = { type: 'removeStep', position } as unknown as Change;
      expect(check(s, change)).toEqual({ allowed: false, reason: 'step_not_found' });
      expect(apply(s, change)).toBe(s);
    }
    const empty = orderOf();
    expect(check(empty, { type: 'removeStep', position: 0 }).reason).toBe('step_not_found');
    expect(apply(empty, { type: 'removeStep', position: 0 })).toBe(empty);
  });
});

describe('V4 段を動かす・種類を変える（moveStepUp・moveStepDown・setStepKind。BR1.2・BR1.3・BR1.7）', () => {
  const abc = () => orderOf(step('string', 1, 10), step('tail', 2, 20), step('bird', 3, 30));

  it('V4-BR1.7: 上へ：1 つ前の段と入れかえる（匹数・時間も、段といっしょに動く）', () => {
    const out = apply(abc(), { type: 'moveStepUp', position: 2 });
    expect(out.preyOrder).toEqual([step('string', 1, 10), step('bird', 3, 30), step('tail', 2, 20)]);
    expect(kindsOf(apply(abc(), { type: 'moveStepUp', position: 1 }))).toEqual(['tail', 'string', 'bird']);
  });

  it('V4-BR1.7: 下へ：1 つ後ろの段と入れかえる', () => {
    expect(kindsOf(apply(abc(), { type: 'moveStepDown', position: 0 }))).toEqual(['tail', 'string', 'bird']);
    expect(apply(abc(), { type: 'moveStepDown', position: 1 }).preyOrder).toEqual([step('string', 1, 10), step('bird', 3, 30), step('tail', 2, 20)]);
  });

  it('V4-BR1.7: 先頭は上へ・末尾は下へ動かない（端で動かない）。同じ参照が返る。1 段だけの順番は、上へも下へも動かない', () => {
    const s = abc();
    expect(check(s, { type: 'moveStepUp', position: 0 })).toEqual({ allowed: false, reason: 'at_edge' });
    expect(apply(s, { type: 'moveStepUp', position: 0 })).toBe(s);
    expect(check(s, { type: 'moveStepDown', position: 2 })).toEqual({ allowed: false, reason: 'at_edge' });
    expect(apply(s, { type: 'moveStepDown', position: 2 })).toBe(s);
    const one = orderOf(step('string'));
    expect(check(one, { type: 'moveStepUp', position: 0 }).reason).toBe('at_edge');
    expect(check(one, { type: 'moveStepDown', position: 0 }).reason).toBe('at_edge');
  });

  it('V4-BR1.3: 位置が順番の外の上へ・下へは、段が見つからない（端で動かないとは別の理由）', () => {
    const s = abc();
    for (const type of ['moveStepUp', 'moveStepDown'] as const) {
      for (const position of [-1, 3, 1.5, Number.NaN, '1']) {
        const change = { type, position } as unknown as Change;
        expect(check(s, change)).toEqual({ allowed: false, reason: 'step_not_found' });
        expect(apply(s, change)).toBe(s);
      }
    }
    expect(check(orderOf(), { type: 'moveStepUp', position: 0 }).reason).toBe('step_not_found');
  });

  it('V4-BR1.3: 同じ種類の段が並んでいても、位置の段だけが動く（隣り合う同じ種類の入れかえも、位置で見分ける）', () => {
    const s = orderOf(step('string', 1), step('string', 2), step('tail', 3));
    expect(apply(s, { type: 'moveStepUp', position: 1 }).preyOrder).toEqual([step('string', 2), step('string', 1), step('tail', 3)]);
    expect(apply(s, { type: 'moveStepDown', position: 1 }).preyOrder).toEqual([step('string', 1), step('tail', 3), step('string', 2)]);
  });

  it('V4-BR1.7: 種類を変える：位置の段の種類だけが変わる（匹数・時間・ほかの段は変わらない）', () => {
    const out = apply(abc(), { type: 'setStepKind', position: 1, kindId: 'kedama' });
    expect(out.preyOrder).toEqual([step('string', 1, 10), step('kedama', 2, 20), step('bird', 3, 30)]);
  });

  it('V4-BR1.2: 種類を、隣の段と同じ種類にも、今と同じ種類にも変えられる', () => {
    expect(kindsOf(apply(abc(), { type: 'setStepKind', position: 1, kindId: 'string' }))).toEqual(['string', 'string', 'bird']);
    expect(check(abc(), { type: 'setStepKind', position: 1, kindId: 'tail' }).allowed).toBe(true);
  });

  it('V4-BR1.7: 種類を変えるとき、知らない種類は unknown_kind・位置の外は step_not_found（位置を先に見る）。同じ参照が返る', () => {
    const s = abc();
    for (const kindId of ['ghost', '__proto__', 'constructor', 5, null]) {
      const change = { type: 'setStepKind', position: 0, kindId } as unknown as Change;
      expect(check(s, change)).toEqual({ allowed: false, reason: 'unknown_kind' });
      expect(apply(s, change)).toBe(s);
    }
    expect(check(s, { type: 'setStepKind', position: 9, kindId: 'ghost' }).reason).toBe('step_not_found');
  });
});

describe('V4 匹数・見せる時間（stepStepCount・setStepSeconds。BR1.4・BR1.7）', () => {
  it('V4-BR1.4: 匹数は ±1 で変わる（1〜5 の中）', () => {
    const s = orderOf(step('string', 3));
    expect(apply(s, { type: 'stepStepCount', position: 0, delta: 1 }).preyOrder[0].count).toBe(4);
    expect(apply(s, { type: 'stepStepCount', position: 0, delta: -1 }).preyOrder[0].count).toBe(2);
    expect(check(s, { type: 'stepStepCount', position: 0, delta: 1 })).toEqual({ allowed: true, reason: 'none' });
  });

  it('V4-BR1.4: 匹数は、1 から下へ・5 から上へは動かない（端で動かない）。同じ参照が返る。1 と 5 の端でも、反対向きには動く', () => {
    const low = orderOf(step('string', 1));
    const high = orderOf(step('string', 5));
    expect(check(low, { type: 'stepStepCount', position: 0, delta: -1 })).toEqual({ allowed: false, reason: 'at_edge' });
    expect(apply(low, { type: 'stepStepCount', position: 0, delta: -1 })).toBe(low);
    expect(check(high, { type: 'stepStepCount', position: 0, delta: 1 })).toEqual({ allowed: false, reason: 'at_edge' });
    expect(apply(high, { type: 'stepStepCount', position: 0, delta: 1 })).toBe(high);
    expect(apply(low, { type: 'stepStepCount', position: 0, delta: 1 }).preyOrder[0].count).toBe(2);
    expect(apply(high, { type: 'stepStepCount', position: 0, delta: -1 }).preyOrder[0].count).toBe(4);
  });

  it('V4-BR1.4: 匹数の操作は、±1 以外（0・2・文字・NaN）なら、おかしな値。位置の外なら、段が見つからない（位置を先に見る）', () => {
    const s = orderOf(step('string', 3));
    for (const delta of [0, 2, -2, '1', Number.NaN, null]) {
      const change = { type: 'stepStepCount', position: 0, delta } as unknown as Change;
      expect(check(s, change)).toEqual({ allowed: false, reason: 'invalid_value' });
      expect(apply(s, change)).toBe(s);
    }
    expect(check(s, { type: 'stepStepCount', position: 1, delta: 1 }).reason).toBe('step_not_found');
    expect(check(s, { type: 'stepStepCount', position: 1, delta: 5 as 1 }).reason).toBe('step_not_found');
  });

  it('V4-BR1.4: 匹数を変えても、ほかの段・同じ種類の別の段は変わらない（位置の段だけ）', () => {
    const s = orderOf(step('string', 2), step('string', 2));
    expect(apply(s, { type: 'stepStepCount', position: 1, delta: 1 }).preyOrder).toEqual([step('string', 2), step('string', 3)]);
  });

  it('V4-BR1.4: 見せる時間を決める：5〜120 秒・5 秒刻みに合わせる（47 は 45・200 は 120・1 は 5・62.5 は 65）', () => {
    const s = orderOf(step('string'));
    const secondsOf = (value: number) => apply(s, { type: 'setStepSeconds', position: 0, value }).preyOrder[0].displaySeconds;
    expect([secondsOf(47), secondsOf(200), secondsOf(1), secondsOf(62.5), secondsOf(-10), secondsOf(5), secondsOf(120)]).toEqual([45, 120, 5, 65, 5, 5, 120]);
  });

  it('V4-BR1.4: 見せる時間が数でない（NaN・無限・文字・null・まとまり）なら、おかしな値。同じ参照が返る。位置の外なら、段が見つからない', () => {
    const s = orderOf(step('string', 2, 45));
    for (const value of [Number.NaN, Infinity, -Infinity, '30', null, undefined, {}]) {
      const change = { type: 'setStepSeconds', position: 0, value } as unknown as Change;
      expect(check(s, change)).toEqual({ allowed: false, reason: 'invalid_value' });
      expect(apply(s, change)).toBe(s);
    }
    expect(check(s, { type: 'setStepSeconds', position: 3, value: 30 }).reason).toBe('step_not_found');
  });

  it('V4-BR1.4: 間（最大 30 秒）より短い見せる時間（5 秒）も、決められる。時間だけが変わる', () => {
    const out = apply(orderOf(step('string', 4, 60)), { type: 'setStepSeconds', position: 0, value: 5 });
    expect(out.preyOrder).toEqual([step('string', 4, 5)]);
  });
});

describe('V4 段の操作の全体（BR1.7・BR1.3・BR2.5）', () => {
  const OPS: Change[] = [
    { type: 'addStep', kindId: 'bird' },
    { type: 'removeStep', position: 1 },
    { type: 'moveStepUp', position: 1 },
    { type: 'moveStepDown', position: 1 },
    { type: 'setStepKind', position: 1, kindId: 'ball' },
    { type: 'stepStepCount', position: 1, delta: 1 },
    { type: 'setStepSeconds', position: 1, value: 45 },
  ];

  it('V4-BR1.7: 押せるかの答え（check）と実際の変更（apply）は同じ決まり：押せるなら新しい設定・押せないなら同じ参照', () => {
    const s = orderOf(step('string'), step('tail'), step('mouse'));
    for (const change of OPS) {
      expect(check(s, change).allowed).toBe(true);
      expect(apply(s, change)).not.toBe(s);
    }
    const refused: Change[] = [{ type: 'removeStep', position: 9 }, { type: 'moveStepUp', position: 0 }, { type: 'addStep', kindId: 'ghost' }, { type: 'stepStepCount', position: 0, delta: -1 }];
    for (const change of refused) {
      expect(check(s, change).allowed).toBe(false);
      expect(apply(s, change)).toBe(s);
    }
  });

  it('V4-BR1.7: 押せない理由は 5 つだけ（段がいっぱい・段が見つからない・端で動かない・知らない種類・おかしな値）。ほかの理由を返さない', () => {
    const seen = new Set<string>();
    const full = orderOf(...Array.from({ length: 14 }, () => step('string', 1, 30)));
    const cases: [DeviceSettings, Change][] = [
      [full, { type: 'addStep', kindId: 'tail' }],
      [full, { type: 'removeStep', position: 14 }],
      [full, { type: 'moveStepUp', position: 0 }],
      [full, { type: 'setStepKind', position: 0, kindId: 'ghost' }],
      [full, { type: 'setStepSeconds', position: 0, value: Number.NaN }],
      [full, { type: 'stepStepCount', position: 0, delta: -1 }],
      [full, { type: 'stepStepCount', position: 0, delta: 3 as 1 }],
      [full, { type: 'moveStepDown', position: 13 }],
      [orderOf(), { type: 'moveStepUp', position: 0 }],
    ];
    for (const [s, change] of cases) {
      const result = check(s, change);
      expect(result.allowed).toBe(false);
      seen.add(result.reason);
    }
    expect([...seen].sort()).toEqual([...FIVE_REASONS].sort());
  });

  it('V4-BR1.7: 操作は設定を書きかえない（凍らせた設定でも動く）。種類ごとの設定・遊びの設定・回数と印は、同じ参照のまま', () => {
    const s = deepFreeze(orderOf(step('string'), step('tail'), step('mouse')));
    for (const change of OPS) {
      const out = apply(s, change);
      expect(out.preySetups).toBe(s.preySetups);
      expect(out.playPreferences).toBe(s.playPreferences);
      expect(out.cameraInvitation).toBe(s.cameraInvitation);
    }
  });

  it('V4-BR1.3: 操作を続けて当てると、位置は、そのつど並びの順から決まる（消したあとの位置は詰める）', () => {
    let s = orderOf(step('string', 1), step('tail', 2), step('mouse', 3), step('bird', 4));
    s = apply(s, { type: 'removeStep', position: 1 }); // tail が消える
    s = apply(s, { type: 'moveStepUp', position: 2 }); // bird が mouse の前へ
    s = apply(s, { type: 'stepStepCount', position: 1, delta: -1 }); // 今の位置 1 は bird
    expect(s.preyOrder).toEqual([step('string', 1), step('bird', 3), step('mouse', 3)]);
  });

  it('V4-BR2.5: 段の操作は、「✓」・数・合計の上限を見ない（合計が 50 でも、「✓」なしの種類も、足せる・匹数を増やせる）', () => {
    const b = base();
    const full: DeviceSettings = {
      ...b,
      preySetups: b.preySetups.map((s, i) => ({ ...s, count: 20, selected: i < 3 })),
      preyOrder: [step('kedama', 4)],
    };
    expect(totalOf(full)).toBe(60);
    expect(check(full, { type: 'addStep', kindId: 'bird' })).toEqual({ allowed: true, reason: 'none' }); // bird は「✓」なし
    expect(apply(full, { type: 'stepStepCount', position: 0, delta: 1 }).preyOrder[0].count).toBe(5);
  });

  it('V4-BR2.5: 「✓」と数を変える古い操作は、順番を変えない（順番が正）', () => {
    const s = orderOf(step('tail', 2, 20));
    expect(apply(s, { type: 'toggleSelected', kindId: 'tail' }).preyOrder).toBe(s.preyOrder);
    expect(apply(s, { type: 'stepCount', kindId: 'tail', delta: 1 }).preyOrder).toBe(s.preyOrder);
    expect(applyPreset(s, 'each10').preyOrder).toBe(s.preyOrder);
  });

  it('V4-BR2.5: 順番に出す匹数は、種類ごとの数（古い項目）とは別（数が 1 でも、段は 5 匹にできる）', () => {
    const s = orderOf(step('string', 4));
    expect(s.preySetups[0].count).toBe(1);
    expect(apply(s, { type: 'stepStepCount', position: 0, delta: 1 }).preySetups[0].count).toBe(1);
  });
});

describe('V4 種類ごとの設定は、順番に左右されない（BR2.1・BR2.2・BR2.4。今のまま）', () => {
  it('V4-BR2.1: 間・大きさ・速さを変えても、範囲に合わせる決まりは今のまま。順番は同じ参照で残る', () => {
    const s = orderOf(step('string'), step('string', 2));
    const out = apply(apply(apply(s, { type: 'setInterval', kindId: 'string', value: 99 }), { type: 'setSize', kindId: 'string', value: 0.1 }), { type: 'setSpeed', kindId: 'string', value: 1.34 });
    expect(out.preySetups[0]).toMatchObject({ intervalSec: 30, sizeScale: 0.5, speedScale: 1.3 });
    expect(out.preyOrder).toBe(s.preyOrder);
  });

  it('V4-BR2.2: 間を短くしたらばらつきを下げ、間を長くしてもばらつきは戻さない（順番は変わらない）', () => {
    const s = orderOf(step('mouse'));
    const shorter = apply(s, { type: 'setInterval', kindId: 'mouse', value: 1 });
    expect(shorter.preySetups[3]).toMatchObject({ intervalSec: 1, spreadSec: 1 });
    const longer = apply(shorter, { type: 'setInterval', kindId: 'mouse', value: 20 });
    expect(longer.preySetups[3]).toMatchObject({ intervalSec: 20, spreadSec: 1 });
    expect(longer.preyOrder).toBe(s.preyOrder);
  });

  it('V4-BR2.2: ばらつきは、間が 0 のとき決められない（interval_zero）。今の理由のまま', () => {
    const s = apply(orderOf(step('mouse')), { type: 'setInterval', kindId: 'mouse', value: 0 });
    expect(check(s, { type: 'setSpread', kindId: 'mouse', value: 1 })).toEqual({ allowed: false, reason: 'interval_zero' });
  });

  it('V4-BR2.4: 種類ごとの「初めの値に戻す」は、間・ばらつき・大きさ・速さを戻し、順番は変えない（同じ参照）', () => {
    const s0 = orderOf(step('mouse', 3, 45), step('mouse', 1, 10));
    const changed = apply(apply(s0, { type: 'setInterval', kindId: 'mouse', value: 12 }), { type: 'setSize', kindId: 'mouse', value: 2 });
    const reset = resetKind(changed, 'mouse', TEST_CATALOG);
    expect(reset.preySetups[3]).toMatchObject({ intervalSec: 6, spreadSec: 2, sizeScale: 1, speedScale: 1 });
    expect(reset.preyOrder).toBe(changed.preyOrder);
  });

  it('V4-BR2.1: 間・ばらつきは 0.5 秒刻み、大きさ・速さは 0.1 刻みに合わせる（範囲と刻みは今のまま）', () => {
    const s = orderOf(step('tail'));
    const out = apply(apply(s, { type: 'setInterval', kindId: 'tail', value: 7.74 }), { type: 'setSpread', kindId: 'tail', value: 3.26 });
    expect(out.preySetups[1]).toMatchObject({ intervalSec: 7.5, spreadSec: 3.5 });
    expect(apply(s, { type: 'setSize', kindId: 'tail', value: 1.04 }).preySetups[1].sizeScale).toBe(1);
    expect(apply(s, { type: 'setSpeed', kindId: 'tail', value: 1.06 }).preySetups[1].speedScale).toBe(1.1);
  });

  it('V4-BR2.1: 間・大きさ・速さの操作に、数でない値（NaN・文字・null）が来たら、おかしな値。同じ参照が返る（順番があっても）', () => {
    const s = orderOf(step('tail'), step('bird'));
    for (const type of ['setInterval', 'setSpread', 'setSize', 'setSpeed'] as const) {
      for (const value of [Number.NaN, 'x', null]) {
        const change = { type, kindId: 'tail', value } as unknown as Change;
        expect(check(s, change).reason).toBe('invalid_value');
        expect(apply(s, change)).toBe(s);
      }
    }
  });

  it('V4-BR2.2: 同じ種類の段が 2 つあっても、間を短くすると、その種類の 1 組のばらつきだけが下がる（段は変わらない）', () => {
    const s = orderOf(step('mouse'), step('mouse', 2), step('tail'));
    const out = apply(s, { type: 'setInterval', kindId: 'mouse', value: 0.5 });
    expect(out.preySetups[3]).toMatchObject({ intervalSec: 0.5, spreadSec: 0.5 });
    expect(out.preySetups[1]).toEqual(s.preySetups[1]); // 別の種類は変わらない
    expect(out.preyOrder).toBe(s.preyOrder);
  });

  it('V4-BR2.3: 同じ種類の段は、種類の 1 組の設定を共有する：設定は 1 つだけで、段ごとに持たない（段の型に間・ばらつきがない）', () => {
    const s = orderOf(step('mouse'), step('mouse', 2));
    expect(s.preySetups.filter((x) => x.kindId === 'mouse')).toHaveLength(1);
    for (const x of s.preyOrder) expect(Object.keys(x).sort()).toEqual(['count', 'displaySeconds', 'kindId']);
    const changed = apply(s, { type: 'setSize', kindId: 'mouse', value: 2 });
    expect(changed.preyOrder).toBe(s.preyOrder);
    expect(changed.preySetups.find((x) => x.kindId === 'mouse')?.sizeScale).toBe(2);
  });

  it('V4-BR2.4: 種類ごとの「初めの値に戻す」は、その種類だけ。ほかの種類・順番・回数と印は、同じ参照のまま', () => {
    const s0 = { ...orderOf(step('tail')), cameraInvitation: { playCount: 5, legacyCameraUserMark: 'new' as const } };
    const edited = apply(apply(s0, { type: 'setSize', kindId: 'tail', value: 2 }), { type: 'setSize', kindId: 'bird', value: 2 });
    const reset = resetKind(edited, 'tail', TEST_CATALOG);
    expect(reset.preySetups[1].sizeScale).toBe(1);
    expect(reset.preySetups[4].sizeScale).toBe(2); // bird はそのまま
    expect(reset.cameraInvitation).toBe(edited.cameraInvitation);
    expect(reset.preyOrder).toBe(edited.preyOrder);
  });

  it('V4-BR2.4: 知らない種類の「初めの値に戻す」は、何も変えない（同じ参照）。順番の中にあっても同じ', () => {
    const s = orderOf(step('mouse'));
    expect(resetKind(s, 'ghost', TEST_CATALOG)).toBe(s);
    expect(resetKind(s, '__proto__', TEST_CATALOG)).toBe(s);
  });
});

describe('V4 カメラ・回数・印の操作（BR5.1・BR5.3・BR5.4・BR5.5・BR6.1〜BR6.3）', () => {
  const withCount = (playCount: number, mark: 'unmarked' | 'legacy' | 'new' = 'unmarked'): DeviceSettings => ({
    ...base(),
    cameraInvitation: { playCount, legacyCameraUserMark: mark },
  });

  it('V4-BR6.1: カメラを ON・OFF に切り替える（真偽を渡す）', () => {
    const off = base();
    const on = apply(off, { type: 'setCameraOn', value: true });
    expect(on.playPreferences.cameraOn).toBe(true);
    expect(apply(on, { type: 'setCameraOn', value: false }).playPreferences.cameraOn).toBe(false);
    expect(check(off, { type: 'setCameraOn', value: true })).toEqual({ allowed: true, reason: 'none' });
  });

  it('V4-BR6.1: カメラの値が真偽でない（文字・数・null・未指定・まとまり）なら、おかしな値。同じ参照が返る', () => {
    const s = base();
    for (const value of ['true', 'on', 1, 0, null, undefined, {}, []]) {
      const change = { type: 'setCameraOn', value } as Change;
      expect(check(s, change)).toEqual({ allowed: false, reason: 'invalid_value' });
      expect(apply(s, change)).toBe(s);
    }
  });

  it('V4-BR6.1: カメラを切り替えても、遊びの設定のほかの 5 つの値は変わらない', () => {
    const s = base();
    const on = apply(s, { type: 'setCameraOn', value: true });
    expect({ ...on.playPreferences, cameraOn: false }).toEqual(s.playPreferences);
  });

  it('V4-BR6.3: カメラの切り替えは、回数と印を変えない（同じ参照）。順番・種類ごとの設定も変えない', () => {
    const s = withCount(30, 'legacy');
    const on = apply(s, { type: 'setCameraOn', value: true });
    expect(on.cameraInvitation).toBe(s.cameraInvitation);
    expect(on.preyOrder).toBe(s.preyOrder);
    expect(on.preySetups).toBe(s.preySetups);
    expect(apply(on, { type: 'setCameraOn', value: false }).cameraInvitation).toEqual({ playCount: 30, legacyCameraUserMark: 'legacy' });
  });

  it('V4-BR6.3: 回数を足す・印を付ける操作は、カメラの値を変えない', () => {
    const on = apply(withCount(3), { type: 'setCameraOn', value: true });
    expect(apply(on, { type: 'addPlayCount' }).playPreferences.cameraOn).toBe(true);
    expect(apply(on, { type: 'setLegacyMark', value: 'new' }).playPreferences.cameraOn).toBe(true);
    const off = withCount(3);
    expect(apply(off, { type: 'setLegacyMark', value: 'legacy' }).playPreferences.cameraOn).toBe(false);
  });

  it('V4-BR6.2: 部品は「この遊びでカメラを使うか」を決めない：印を「そう」にしても、回数が 11 以上でも、カメラの値は自動では変わらない', () => {
    const s = apply(withCount(10), { type: 'addPlayCount' });
    expect(s.cameraInvitation.playCount).toBe(11);
    expect(s.playPreferences.cameraOn).toBe(false);
    expect(apply(s, { type: 'setLegacyMark', value: 'legacy' }).playPreferences.cameraOn).toBe(false);
  });

  it('V4-BR6.2: 設定の部品の入り口に、「この遊びでカメラを使うか」を決める関数がない（決めるのは U4 の 1 か所）', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const names = Object.keys(require('../../src/settings'));
    expect(names.filter((n) => /camera/i.test(n) && /use|should|decide|invite/i.test(n))).toEqual([]);
  });

  it('V4-BR5.3: 回数を 1 足す。続けて足すと 1 ずつ増える。足したあとも、ほかの項目は同じ参照', () => {
    const s = withCount(0);
    const one = apply(s, { type: 'addPlayCount' });
    expect(one.cameraInvitation.playCount).toBe(1);
    expect(apply(apply(one, { type: 'addPlayCount' }), { type: 'addPlayCount' }).cameraInvitation.playCount).toBe(3);
    expect(one.preyOrder).toBe(s.preyOrder);
    expect(one.preySetups).toBe(s.preySetups);
    expect(one.playPreferences).toBe(s.playPreferences);
  });

  it('V4-BR5.3: 回数は 99,999 で止まる（上限）。99,998 からは 1 つ足せる。上限では同じ参照が返り、理由は at_max', () => {
    const top = withCount(99999);
    expect(check(top, { type: 'addPlayCount' })).toEqual({ allowed: false, reason: 'at_max' });
    expect(apply(top, { type: 'addPlayCount' })).toBe(top);
    const below = withCount(99998);
    expect(check(below, { type: 'addPlayCount' }).allowed).toBe(true);
    expect(apply(below, { type: 'addPlayCount' }).cameraInvitation.playCount).toBe(99999);
  });

  it('V4-BR5.1: 足し続けても、99,999 を超えない（範囲 0〜99,999 の整数）', () => {
    let s = withCount(99995);
    for (let i = 0; i < 20; i += 1) s = apply(s, { type: 'addPlayCount' });
    expect(s.cameraInvitation.playCount).toBe(99999);
    expect(Number.isInteger(s.cameraInvitation.playCount)).toBe(true);
  });

  it('V4-BR5.1: 回数を足すとき、印は変わらない（回数の操作は回数だけ）', () => {
    const s = withCount(5, 'new');
    expect(apply(s, { type: 'addPlayCount' }).cameraInvitation).toEqual({ playCount: 6, legacyCameraUserMark: 'new' });
  });

  it('V4-BR5.4: 印を「そう」「そうでない」に付ける。書き直せる（何度でも）', () => {
    let s = withCount(2);
    s = apply(s, { type: 'setLegacyMark', value: 'legacy' });
    expect(s.cameraInvitation).toEqual({ playCount: 2, legacyCameraUserMark: 'legacy' });
    s = apply(s, { type: 'setLegacyMark', value: 'new' });
    expect(s.cameraInvitation.legacyCameraUserMark).toBe('new');
    s = apply(s, { type: 'setLegacyMark', value: 'legacy' });
    expect(s.cameraInvitation.legacyCameraUserMark).toBe('legacy');
  });

  it('V4-BR5.4: 「まだ決めていない」には、操作では戻せない（おかしな値）。同じ参照が返る。知らない値・null も同じ', () => {
    const s = withCount(2, 'legacy');
    for (const value of ['unmarked', 'maybe', '', null, undefined, 1, true]) {
      const change = { type: 'setLegacyMark', value } as unknown as Change;
      expect(check(s, change)).toEqual({ allowed: false, reason: 'invalid_value' });
      expect(apply(s, change)).toBe(s);
    }
  });

  it('V4-BR5.2: 初めの印は「まだ決めていない」。印を付けるまで、回数を足しても「まだ決めていない」のまま', () => {
    let s = base();
    expect(s.cameraInvitation.legacyCameraUserMark).toBe('unmarked');
    s = apply(apply(s, { type: 'addPlayCount' }), { type: 'addPlayCount' });
    expect(s.cameraInvitation).toEqual({ playCount: 2, legacyCameraUserMark: 'unmarked' });
  });

  it('V4-BR5.5: 回数と印は、設定の操作（種類・順番・遊びの設定・カメラの切り替え）では変わらない（端末の持ち物）', () => {
    const s = withCount(9, 'legacy');
    const ops: Change[] = [
      { type: 'toggleSelected', kindId: 'tail' },
      { type: 'setInterval', kindId: 'string', value: 5 },
      { type: 'stepPlayCap', delta: 1 },
      { type: 'setPlayChoice', field: 'soundOn', value: false },
      { type: 'addStep', kindId: 'bird' },
      { type: 'setCameraOn', value: true },
    ];
    for (const change of ops) expect(apply(s, change).cameraInvitation).toBe(s.cameraInvitation);
    expect(resetKind(s, 'tail', TEST_CATALOG).cameraInvitation).toBe(s.cameraInvitation);
    expect(applyPreset(s, 'v0').cameraInvitation).toBe(s.cameraInvitation);
  });

  it('V4-BR5.3: 回数を足す操作は、設定を書きかえない（凍らせた設定でも動く）。足した設定の、回数以外の項目は同じ', () => {
    const s = deepFreeze(withCount(3, 'new'));
    const out = apply(s, { type: 'addPlayCount' });
    expect(out.cameraInvitation).toEqual({ playCount: 4, legacyCameraUserMark: 'new' });
    expect(s.cameraInvitation.playCount).toBe(3);
  });

  it('V4-BR5.4: 印を付けても、回数は変わらない。印を付ける操作は、設定を書きかえない（凍らせた設定でも動く）', () => {
    const s = deepFreeze(withCount(42));
    const out = apply(s, { type: 'setLegacyMark', value: 'legacy' });
    expect(out.cameraInvitation).toEqual({ playCount: 42, legacyCameraUserMark: 'legacy' });
    expect(s.cameraInvitation.legacyCameraUserMark).toBe('unmarked');
  });

  it('V4-BR6.2: カメラを切り替える操作は、カメラの値を書くだけ（回数・印を見て決めない：回数が 0 でも 10 万近くでも、同じ結果）', () => {
    for (const playCount of [0, 10, 11, 99999]) {
      const out = apply(withCount(playCount, 'legacy'), { type: 'setCameraOn', value: false });
      expect(out.playPreferences.cameraOn).toBe(false);
      expect(apply(withCount(playCount, 'new'), { type: 'setCameraOn', value: true }).playPreferences.cameraOn).toBe(true);
    }
  });

  it('V4-BR6.3: カメラを ON にしても OFF にしても、回数と印の値は変わらない（回数 99,999・印「そう」でも）', () => {
    const s = withCount(99999, 'legacy');
    const on = apply(s, { type: 'setCameraOn', value: true });
    expect(apply(on, { type: 'setCameraOn', value: false }).cameraInvitation).toEqual({ playCount: 99999, legacyCameraUserMark: 'legacy' });
  });

  it('V4-BR5.5: 回数と印を変える操作は、アカウントの項目を持たない（Change の形に userId・email・session がない）', () => {
    const changes: Change[] = [{ type: 'addPlayCount' }, { type: 'setLegacyMark', value: 'legacy' }, { type: 'setCameraOn', value: true }];
    expect(JSON.stringify(changes)).not.toMatch(/user|email|session|account|token/i);
    const out = apply(withCount(1), changes[0]);
    expect(Object.keys(out.cameraInvitation).sort()).toEqual(['legacyCameraUserMark', 'playCount']);
  });
});

describe('V4 古い項目・古い決まりは、消さずに、今のまま動く（BR8.1）', () => {
  it('V4-BR8.1: 古い「✓」と数の変更・まとめて選ぶ・合計・古い写しが、今のとおり動く（古い項目 selected・count も残る）', () => {
    const s = make([2, 3, 4, 5, 6, 7, 8], [true, true, false, false, false, true, true]);
    expect(s.preySetups.every((p) => typeof p.selected === 'boolean' && typeof p.count === 'number')).toBe(true);
    expect(totalOf(s)).toBe(2 + 3 + 7 + 8);
    expect(toPlayInput(s).items.map((i) => i.kindId)).toEqual(['string', 'tail', 'ball', 'kedama']);
    expect(selectedOf(apply(s, { type: 'toggleSelected', kindId: 'teaser' })).teaser).toBe(true);
    expect(countsOf(apply(s, { type: 'stepCount', kindId: 'string', delta: 1 })).string).toBe(3);
    expect(selectedTotal(applyPreset(s, 'each6'))).toBe(42);
  });

  it('V4-BR8.1: 古い「✓」と数の操作の理由（last_one・total_over・at_min・at_max・total_full）は、今のまま返る', () => {
    const one = make(ONES, [true, false, false, false, false, false, false]);
    expect(check(one, { type: 'toggleSelected', kindId: 'string' }).reason).toBe('last_one');
    expect(check(one, { type: 'stepCount', kindId: 'string', delta: -1 }).reason).toBe('at_min');
    const top = make([20, 1, 1, 1, 1, 1, 1], [true, false, false, false, false, false, false]);
    expect(check(top, { type: 'stepCount', kindId: 'string', delta: 1 }).reason).toBe('at_max');
    const full = make([20, 20, 10, 1, 1, 1, 1], [true, true, true, false, false, false, false]);
    expect(check(full, { type: 'stepCount', kindId: 'tail', delta: 1 }).reason).toBe('at_max');
    expect(check(make([10, 10, 10, 10, 10, 1, 1], [true, true, true, true, true, false, false]), { type: 'toggleSelected', kindId: 'ball' }).reason).toBe('total_over');
    expect(check(make([10, 10, 10, 10, 10, 1, 1], [true, true, true, true, true, false, false]), { type: 'stepCount', kindId: 'string', delta: 1 }).reason).toBe('total_full');
  });

  it('V4-BR8.1: 古い写し（toPlayInput）は、順番を見ない（「✓」の種類を、今のとおり並べる）', () => {
    const s: DeviceSettings = { ...make(ONES), preyOrder: [step('bird', 5, 120)] };
    expect(toPlayInput(s).items).toHaveLength(7);
    expect(toPlayInput({ ...s, preyOrder: [] }).items).toHaveLength(7);
  });
});
