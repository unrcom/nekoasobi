/**
 * T-N10：種類の定義のまちがいで止まる（U2-SD6・NFR11.3）。定義を作るとき（アプリを起こしたとき。JS のスレッド）に、まとめて集めて止める。
 * 遊びの途中には確かめず、まちがいも起きない。
 */
import { ballBehavior } from '../../src/prey/behaviors/ball';
import { kedamaBehavior } from '../../src/prey/behaviors/kedama';
import { definePreyKind } from '../../src/prey/kinds/define';
import { PREY_KINDS } from '../../src/prey/kinds';
import { ballKind } from '../../src/prey/kinds/ball';
import { dashUse, peekUse } from '../../src/prey/kinds/modifierUses';
import { drawBall } from '../../src/prey/render/ball';
import type { BehaviorWithExtras, ModifierUse } from '../../src/prey/types';

describe('T-N10: 全種類の定義が作れる', () => {
  it('T-N10: 7 種類の定義が、もう一度作っても、まちがいにならない（部品の求める働きがそろっている）', () => {
    expect(PREY_KINDS).toHaveLength(7);
    for (const kind of PREY_KINDS) {
      expect(() => definePreyKind({ ...kind } as never)).not.toThrow();
    }
  });
});

describe('T-N10: 範囲の外の数を入れた試しの定義は、定義を作るときにまちがいになる', () => {
  const sample = (modifiers: ModifierUse[]) => () =>
    definePreyKind({ ...ballKind, id: 'trial', baseMotion: ballBehavior as never, baseRender: drawBall as never, modifiers } as never);

  it('T-N10: 見込み 1.5・長さ −1・走り出しの倍率 0.5 の 3 つで、1 つの例外に 3 行入り、各行に種類の id と値の名前がある', () => {
    const peek: ModifierUse = { id: 'peek', params: { ...peekUse(48).params, hideProb: 1.5, hideSec: [-1, 2] } };
    const dash: ModifierUse = { id: 'dash', params: { ...dashUse(48, 1, [2, 5], [4, 8]).params, dashFactor: 0.5 } };
    let message = '';
    try {
      sample([peek, dash])();
    } catch (e) {
      message = (e as Error).message;
    }
    const rows = message.split('\n');
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row).toContain('trial');
    expect(message).toMatch(/peek\.hideProb/);
    expect(message).toMatch(/peek\.hideSec/);
    expect(message).toMatch(/dash\.dashFactor/);
  });

  it('T-N10: 正しい数は止まらない。見込み 0・1（端の値）は通る。数でない見込み（NaN）は止まる', () => {
    expect(sample([dashUse(40, 0, [2, 5], [4, 8])])).not.toThrow();
    expect(sample([dashUse(40, 1, [0, 0], [0, 0])])).not.toThrow();
    expect(sample([dashUse(40, Number.NaN, [2, 5], [4, 8])])).toThrow(/dash\.prob/);
  });
});

describe('T-N10: 部品が求める働きを 1 つ欠いた試しの動きは、定義を作るときにまちがいになる', () => {
  it('T-N10: けだまから release を抜いた動きに peek をかぶせると、種類・部品・働きの名前入りのまちがい', () => {
    const lacking = { ...kedamaBehavior, release: undefined } as unknown as BehaviorWithExtras;
    expect(() => definePreyKind({ ...ballKind, id: 'trial', baseMotion: lacking as never, modifiers: [peekUse(48)] } as never)).toThrow(/trial.*peek.*release/);
  });

  it('T-N10: ボールから stopPoint を抜いた動きに dash をかぶせても同じ', () => {
    const lacking = { ...ballBehavior, stopPoint: undefined } as unknown as BehaviorWithExtras;
    expect(() => definePreyKind({ ...ballKind, id: 'trial', baseMotion: lacking as never, modifiers: [dashUse(40, 1, [2, 5], [4, 8])] } as never)).toThrow(/trial.*dash.*stopPoint/);
  });

  it('T-N10: ボールは顔を出す働き（bodyAnchor ほか）を持たないので、peek をかぶせるとまちがいになる（BR6.3：ボールに peek は付けない）', () => {
    expect(() => definePreyKind({ ...ballKind, id: 'trial', modifiers: [peekUse(40)] } as never)).toThrow(/trial.*peek.*bodyAnchor/);
  });
});
