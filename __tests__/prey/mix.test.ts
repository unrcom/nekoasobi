/**
 * `src/prey/mix.ts` の `countOf`・`totalOf`（と、使う側が頼る `splitEvenly`・`toPreyCounts` の形）。
 * Step 24 で、古い `mix.test.ts` を消したとき、`countOf`・`totalOf` を確かめるテストがなくなった。使う側（`PlayField.tsx`・`playSpecs.ts`）が残るので、
 * 作り直した（本人の決め：メッセージ ac8aa73f）。`lineUpPrey` の分は `lineUp.test.ts`。
 */
import { PREY_KIND_IDS } from '../../src/prey/kinds';
import { countOf, splitEvenly, toPreyCounts, totalOf } from '../../src/prey/mix';

describe('countOf：一つの種類の数を、0 以上の整数として読む', () => {
  it('whole positive numbers are read as they are', () => {
    expect(countOf({ string: 1, mouse: 20 }, 'string')).toBe(1);
    expect(countOf({ string: 1, mouse: 20 }, 'mouse')).toBe(20);
  });

  it('a kind that is missing, or 0, is 0', () => {
    expect(countOf({ string: 1 }, 'tail')).toBe(0);
    expect(countOf({ string: 0 }, 'string')).toBe(0);
    expect(countOf({}, 'string')).toBe(0);
  });

  it('values that are not valid counts are 0: negative, NaN, infinity, not a number', () => {
    const bad = { a: -1, b: Number.NaN, c: Number.POSITIVE_INFINITY, d: '3', e: null, f: undefined } as unknown as Record<string, number>;
    for (const kind of Object.keys(bad)) expect({ kind, count: countOf(bad, kind) }).toEqual({ kind, count: 0 });
  });

  it('a fraction is rounded down to a whole number (1.7 → 1; 0.9 → 0)', () => {
    expect(countOf({ mouse: 1.7 }, 'mouse')).toBe(1);
    expect(countOf({ mouse: 0.9 }, 'mouse')).toBe(0);
  });
});

describe('totalOf：種類ごとの数の合計（一覧にある種類だけを数える）', () => {
  it('adds up the kinds in the list, using the same reading as countOf', () => {
    expect(totalOf({ string: 2, tail: 1, mouse: 1.7 }, ['string', 'tail', 'mouse'])).toBe(4);
  });

  it('ignores kinds that are not in the list', () => {
    expect(totalOf({ string: 2, snake: 4, mouse: 1 })).toBe(3);
    expect(totalOf({ snake: 4 })).toBe(0);
  });

  it('skips invalid counts (negative, NaN) instead of letting them change the total', () => {
    expect(totalOf({ string: 2, tail: -1, teaser: Number.NaN, mouse: 1 } as Record<string, number>)).toBe(3);
  });

  it('is 0 for no counts and for an empty list', () => {
    expect(totalOf({})).toBe(0);
    expect(totalOf({ string: 5 }, [])).toBe(0);
  });
});

describe('splitEvenly・toPreyCounts：前の版の合計を種類ごとの数に直す（FR5.4。`playSpecs`・テストの助けが頼る形）', () => {
  it('splits evenly, adds the remainder from the top of the list, and the counts add up to the total', () => {
    const counts = toPreyCounts(splitEvenly(7, ['a', 'b', 'c']));
    expect(counts).toEqual({ a: 3, b: 2, c: 2 });
    expect(totalOf(counts, ['a', 'b', 'c'])).toBe(7);
  });

  it('with the real kind list, the split covers every kind in order', () => {
    expect(splitEvenly(PREY_KIND_IDS.length).map((m) => m.kind)).toEqual(PREY_KIND_IDS);
  });
});
