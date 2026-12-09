/**
 * U3 新しい S7 の境目の関数（`src/preySetup/orderBoundary.ts`。BR1.3・BR1.7・BR1.9・BR1.10・BR4.1）：
 * 見せる時間の端の判定（5・120・途中）・保存の項目の名前の作りと読み（正しい・おかしい・負の位置）・位置をいまの設定から読む・消したあとのフォーカス。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

import {
  focusAfterRemove,
  lastPosition,
  orderField,
  parseOrderField,
  secondsAllowance,
  stepAt,
  steppedSeconds,
} from '../../../src/preySetup/orderBoundary';
import { PREY_ORDER_MAX, STEP_SECONDS_MAX, STEP_SECONDS_MIN, STEP_SECONDS_STEP } from '../../../src/settings/constants';
import type { PreyStep } from '../../../src/settings/types';

const step = (kindId: string, count = 1, displaySeconds = 30): PreyStep => ({ kindId, count, displaySeconds });
const orderOf = (...kinds: string[]) => ({ preyOrder: kinds.map((k) => step(k)) });

describe('V4U3-BR1.3: 見せる時間の「−」「＋」が押せるか（U1 の定数の端）', () => {
  it('V4U3-BR1.3: 途中の値（30 秒）は、「−」も「＋」も押せる', () => {
    expect(secondsAllowance(30)).toEqual({ canDecrease: true, canIncrease: true });
  });

  it('V4U3-BR1.3: 下の端（最小）は「−」だけ押せない。最小の 1 刻み上は押せる', () => {
    expect(secondsAllowance(STEP_SECONDS_MIN)).toEqual({ canDecrease: false, canIncrease: true });
    expect(secondsAllowance(STEP_SECONDS_MIN + STEP_SECONDS_STEP)).toEqual({ canDecrease: true, canIncrease: true });
  });

  it('V4U3-BR1.3: 上の端（最大）は「＋」だけ押せない。最大の 1 刻み下は押せる', () => {
    expect(secondsAllowance(STEP_SECONDS_MAX)).toEqual({ canDecrease: true, canIncrease: false });
    expect(secondsAllowance(STEP_SECONDS_MAX - STEP_SECONDS_STEP)).toEqual({ canDecrease: true, canIncrease: true });
  });

  it('V4U3-BR1.3: 範囲の外の値（4・121）は、外へ向かう側が押せない。数でない値（NaN）は、どちらも押せない', () => {
    expect(secondsAllowance(STEP_SECONDS_MIN - 1)).toEqual({ canDecrease: false, canIncrease: true });
    expect(secondsAllowance(STEP_SECONDS_MAX + 1)).toEqual({ canDecrease: true, canIncrease: false });
    expect(secondsAllowance(Number.NaN)).toEqual({ canDecrease: false, canIncrease: false });
  });

  it('V4U3-BR1.3: 押したときの値は、いまの値 ∓ 1 刻み（30 → 25・35）。端の合わせは U1 が行う（ここでは範囲の外の値も返す）', () => {
    expect(steppedSeconds(30, -1)).toBe(30 - STEP_SECONDS_STEP);
    expect(steppedSeconds(30, 1)).toBe(30 + STEP_SECONDS_STEP);
    expect(steppedSeconds(STEP_SECONDS_MIN, -1)).toBe(STEP_SECONDS_MIN - STEP_SECONDS_STEP);
  });
});

describe('V4U3-BR4.1: 保存の項目の名前の作りと読み', () => {
  it('V4U3-BR4.1: 作る：order.<位置>.<項目>（位置は 0 から）。読むと、段の項目は step、位置と項目が戻る', () => {
    expect(orderField(0, 'kind')).toBe('order.0.kind');
    expect(orderField(7, 'count')).toBe('order.7.count');
    expect(parseOrderField(orderField(0, 'kind'))).toEqual({ tag: 'step', position: 0, item: 'kind' });
    expect(parseOrderField(orderField(7, 'count'))).toEqual({ tag: 'step', position: 7, item: 'count' });
    expect(parseOrderField(orderField(PREY_ORDER_MAX - 1, 'seconds'))).toEqual({
      tag: 'step',
      position: PREY_ORDER_MAX - 1,
      item: 'seconds',
    });
  });

  it('V4U3-BR4.1: 足す・消す・並べ替えの名前は、読むと list（一覧の下。段の位置がずれるため）', () => {
    for (const item of ['add', 'remove', 'move'] as const) {
      expect(parseOrderField(orderField(2, item))).toEqual({ tag: 'list' });
    }
  });

  it('V4U3-BR4.1: 失敗がない（undefined・null）は none。画面は失敗の文を出さない', () => {
    expect(parseOrderField(undefined)).toEqual({ tag: 'none' });
    expect(parseOrderField(null)).toEqual({ tag: 'none' });
  });

  it('V4U3-BR4.1: 読めない名前（負の位置・小数・先頭の 0・段の上限以上の位置・知らない項目・別の形・文字でない値・長すぎる文字）は list（投げない）', () => {
    const odd: unknown[] = [
      'order.-1.count',
      'order.1.5.count',
      'order.01.count',
      `order.${PREY_ORDER_MAX}.count`,
      'order.999.count',
      'order.1.size',
      'order.count',
      'mouse.count',
      'selected',
      '',
      'order.1.count.extra',
      'ORDER.1.count',
      42,
      { field: 'order.1.count' },
      `order.1.${'x'.repeat(40)}`,
    ];
    for (const value of odd) expect({ value, parsed: parseOrderField(value) }).toEqual({ value, parsed: { tag: 'list' } });
  });

  it('V4U3-BR4.1: 作った名前をそのまま読んで元に戻る（段の項目 3 つ × 位置 0〜上限 − 1）', () => {
    for (let position = 0; position < PREY_ORDER_MAX; position += 1) {
      for (const item of ['kind', 'count', 'seconds'] as const) {
        expect(parseOrderField(orderField(position, item))).toEqual({ tag: 'step', position, item });
      }
    }
  });
});

describe('V4U3-BR1.7: 段の位置は、毎回、いまの設定から読む', () => {
  it('V4U3-BR1.7: その位置の段が返る。並べ替えたあとの設定では、同じ位置に別の段が見える（古い位置を覚えない）', () => {
    const before = { preyOrder: [step('mouse'), step('bird')] };
    const after = { preyOrder: [step('bird'), step('mouse')] };
    expect(stepAt(before, 0)?.kindId).toBe('mouse');
    expect(stepAt(after, 0)?.kindId).toBe('bird');
  });

  it('V4U3-BR1.7: 範囲の外（負・段の数と同じ・大きすぎる）・小数・NaN は undefined。空の順番はどの位置も undefined', () => {
    const settings = orderOf('mouse', 'bird');
    for (const p of [-1, 2, 99, 0.5, Number.NaN]) expect({ p, found: stepAt(settings, p) }).toEqual({ p, found: undefined });
    expect(stepAt(orderOf(), 0)).toBeUndefined();
  });

  it('V4U3-BR1.7: 最後の段の位置。段が 0 のときは -1。順番が配列でない壊れた値でも投げない', () => {
    expect(lastPosition(orderOf('mouse', 'bird', 'ball'))).toBe(2);
    expect(lastPosition(orderOf())).toBe(-1);
    expect(lastPosition({ preyOrder: undefined as unknown as PreyStep[] })).toBe(-1);
    expect(stepAt({ preyOrder: undefined as unknown as PreyStep[] }, 0)).toBeUndefined();
  });
});

describe('V4U3-BR1.9: 消したあとのフォーカスの移り先', () => {
  it('V4U3-BR1.9: 真ん中の段を消したら、詰めて来た次の段（同じ位置）', () => {
    expect(focusAfterRemove(2, 0)).toEqual({ kind: 'step', position: 0 });
    expect(focusAfterRemove(3, 1)).toEqual({ kind: 'step', position: 1 });
  });

  it('V4U3-BR1.9: いちばん後ろの段を消したら、前の段（残りの最後）', () => {
    expect(focusAfterRemove(2, 2)).toEqual({ kind: 'step', position: 1 });
    expect(focusAfterRemove(1, 1)).toEqual({ kind: 'step', position: 0 });
  });

  it('V4U3-BR1.9: 最後の 1 段を消して 0 段になったら「段を足す」', () => {
    expect(focusAfterRemove(0, 0)).toEqual({ kind: 'add' });
  });

  it('V4U3-BR1.9: おかしな値（負の段の数・小数・NaN の位置）でも投げず、範囲の中の段か「段を足す」', () => {
    expect(focusAfterRemove(-1, 0)).toEqual({ kind: 'add' });
    expect(focusAfterRemove(Number.NaN, 0)).toEqual({ kind: 'add' });
    expect(focusAfterRemove(3, -2)).toEqual({ kind: 'step', position: 0 });
    expect(focusAfterRemove(3, Number.NaN)).toEqual({ kind: 'step', position: 0 });
    expect(focusAfterRemove(3, 1.5)).toEqual({ kind: 'step', position: 0 });
  });
});

describe('V4U3-NFR8.3: 端の数（5・120・14）を、新しいファイルに直に書かない（U1 の定数を読む）', () => {
  const ROOT = join(__dirname, '../../..');
  const code = (file: string) => readFileSync(join(ROOT, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

  it('V4U3-NFR8.3: orderBoundary.ts・orderTexts.ts のコードに、5・14・120 の数がない。U1 の定数を import している', () => {
    for (const file of ['src/preySetup/orderBoundary.ts', 'src/preySetup/orderTexts.ts']) {
      expect({ file, hit: /(?<![\w.])(5|14|120)(?![\w.])/.test(code(file)) }).toEqual({ file, hit: false });
      expect({ file, imports: /settings\/constants/.test(code(file)) }).toEqual({ file, imports: true });
    }
  });

  it('V4U3-NFR8.3: この確かめ自体が、数を直に書いたファイルを見つける（見落とし防止）', () => {
    const pattern = /(?<![\w.])(5|14|120)(?![\w.])/;
    expect(pattern.test('const max = 120;')).toBe(true);
    expect(pattern.test('const max = STEP_SECONDS_MAX;')).toBe(false);
  });
});
