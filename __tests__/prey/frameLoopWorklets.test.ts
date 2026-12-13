/**
 * 毎フレームの処理（PlayField.tsx の useFrameCallback）とタッチの処理（scheduleOnUI）から
 * 呼ぶ関数は、すべて 'worklet' でなければならない。付け忘れると、Node の単体テストは通るのに、
 * 実機では UI スレッドで誤りになってアプリが落ちる（v0.2 build 4 で boredMultiplierOf が落ちた）。
 *
 * Jest でも worklets の Babel プラグインが動くので、'worklet' の付いた関数には __workletHash が付く。
 * それを見て、付け忘れを見つける。
 */
import { boredMultiplierOf } from '../../src/prey/boredom';
import { innermostState, isModifiedState } from '../../src/prey/behaviors/modifiers';
import { mouseStillPose } from '../../src/prey/behaviors/mouse';
import { noteOnce } from '../../src/prey/behaviors/notes';
import { teaserStillPose } from '../../src/prey/behaviors/strand';
import { appearMouse, appearToy, setToyBodySize } from '../../src/prey/behaviors/toyMotion';
import { colorOf, drawWorld, paintGroundAndClip } from '../../src/prey/engine/drawWorld';
import { drawStill } from '../../src/prey/engine/drawStill';
import { createNoteSlots, createWarned, finiteOr, isUsableSize, pickPalette, show, warnedOf, warnOnce } from '../../src/prey/engine/guards';
import { bindNotes, drainNotes } from '../../src/prey/engine/notes';
import * as frame from '../../src/prey/engine/frame';
import * as sequence from '../../src/prey/engine/sequence';
import {
  activateStep,
  enterOperation,
  leaveOperation,
  leaveStep,
  pointWorld,
  sequenceViewOf,
  setBoredMultiplier,
  setPreviewScales,
  stepWorld,
  toWorldPoint,
  touchWorld,
  visibleRectOf,
} from '../../src/prey/engine/world';
import { PREY_KINDS } from '../../src/prey/kinds';
import { ballBehavior, ballStillPose } from '../../src/prey/behaviors/ball';
import { birdHopBehavior } from '../../src/prey/behaviors/birdHop';
import { BIRD_MOTION } from '../../src/prey/kinds/birdJoint';
import { dashModifier } from '../../src/prey/behaviors/dash';
import { peekModifier } from '../../src/prey/behaviors/peek';
import { kedamaBehavior, kedamaStillPose } from '../../src/prey/behaviors/kedama';
import * as peekGeometry from '../../src/prey/behaviors/peekGeometry';
import * as safe from '../../src/prey/behaviors/safe';
import { leaveMouse, leaveTeaser, leaveTraveler, releaseTraveler } from '../../src/prey/behaviors/toyMotion';
import { previewKindLabel } from '../../src/prey/engine/world';
import { HAIR_COS, HAIR_SIN } from '../../src/prey/render/kedama';

import { readFileSync } from 'fs';
import { join } from 'path';

type Fn = (...args: never[]) => unknown;

function isWorklet(fn: Fn): boolean {
  return typeof (fn as unknown as { __workletHash?: unknown }).__workletHash === 'number';
}

describe('毎フレーム・タッチの処理から呼ぶ関数は worklet', () => {
  const called: Record<string, Fn> = { boredMultiplierOf, stepWorld, drawWorld, touchWorld };

  it.each(Object.keys(called))('%s は worklet', (name) => {
    expect(isWorklet(called[name])).toBe(true);
  });

  it('worklet でない関数は、worklet ではないと見分けられる', () => {
    function plain() {
      return 1;
    }
    expect(isWorklet(plain)).toBe(false);
  });
});

// 新しい操作と、守り・警告の小道具・動きの受け口も、UI スレッドで呼ぶので worklet（付け忘れは、実機でだけ落ちる）
describe('N-h: T-S5: 新しい操作と守りの小道具は worklet', () => {
  const added: Record<string, Fn> = {
    // 世界の操作
    pointWorld,
    setBoredMultiplier,
    setPreviewScales,
    drawStill,
    visibleRectOf,
    toWorldPoint,
    enterOperation,
    leaveOperation,
    // 守りの小道具（SD2〜SD7）
    warnOnce,
    isUsableSize,
    finiteOr,
    pickPalette,
    show,
    createWarned,
    createNoteSlots,
    warnedOf,
    // 警告の受け渡し（N3・N4）
    noteOnce,
    drainNotes,
    bindNotes,
    // 動きの部品の受け口（BR7.5）
    innermostState,
    isModifiedState,
    // 動き・描き方の道具
    setToyBodySize,
    appearToy,
    appearMouse,
    colorOf,
    paintGroundAndClip,
    teaserStillPose,
    mouseStillPose,
    // U2（獲物の順番。NFR8.3）：順番の決めと、世界の新しい操作と、毎コマの組み合わせ
    decideSequence: sequence.decideSequence,
    createSequenceCursor: sequence.createSequenceCursor,
    activateStep,
    leaveStep,
    sequenceViewOf,
    stepFrame: frame.stepFrame,
  };

  it.each(Object.keys(added))('N-h: %s は worklet', (name) => {
    expect(isWorklet(added[name])).toBe(true);
  });

  // U2：新しいファイル（engine/sequence.ts・engine/frame.ts）が持ち出す関数は、すべて毎コマ UI スレッドで呼ぶので worklet（あとで足した関数も、自動で入る）
  it.each([
    ['engine/sequence.ts', sequence],
    ['engine/frame.ts', frame],
  ] as const)('V4-NFR8.3: %s が持ち出す関数は、すべて worklet', (_file, mod) => {
    const names = Object.entries(mod as Record<string, unknown>).filter(([, v]) => typeof v === 'function');
    expect(names.length).toBeGreaterThan(0);
    for (const [name, fn] of names) expect([name, isWorklet(fn as Fn)]).toEqual([name, true]);
  });

  it('N-h: 種類の動きと描き方の操作（appear・step・touchArea など）も worklet', () => {
    for (const kind of PREY_KINDS) {
      // leave は U2（獲物の順番）が足した操作。7 種類すべてが持ち、世界が時間切れに UI スレッドで呼ぶ（BR3.4）
      for (const name of ['create', 'appear', 'step', 'startle', 'leave', 'isOnScreen', 'isVisible', 'touchArea', 'distanceTo', 'hitRadius'] as const) {
        expect([kind.id, name, isWorklet(kind.motion[name] as unknown as Fn)]).toEqual([kind.id, name, true]);
      }
      expect([kind.id, 'baseMotion.leave', isWorklet(kind.baseMotion.leave as unknown as Fn)]).toEqual([kind.id, 'baseMotion.leave', true]);
      expect(isWorklet(kind.render as unknown as Fn)).toBe(true);
      expect(isWorklet(kind.stillPose as unknown as Fn)).toBe(true);
    }
  });
});

// U2（T-N13・BR3.8・U2-SD10）：ボール・けだま・2 つの部品・守りの小道具・端の計算・元の動きに足した働きも、UI スレッドで毎コマ呼ぶので worklet
describe('T-N13: U2 の毎コマの関数は worklet（持ち物を数え上げて見張る）', () => {
  const fns = (mod: Record<string, unknown>): Record<string, Fn> =>
    Object.fromEntries(Object.entries(mod).filter(([, v]) => typeof v === 'function')) as Record<string, Fn>;

  it.each(Object.keys(fns(safe)))('T-N13: 守りの小道具 %s は worklet', (name) => {
    expect(isWorklet(fns(safe)[name])).toBe(true);
  });

  it.each(Object.keys(fns(peekGeometry)))('T-N13: 端の計算 %s は worklet', (name) => {
    expect(isWorklet(fns(peekGeometry)[name])).toBe(true);
  });

  it('T-N13: ボールとけだまの動きの操作・止まった形・部品の timeOffset・世界とトイの足しの関数は worklet', () => {
    const extra: Record<string, Fn> = {
      ballStillPose: ballStillPose as unknown as Fn,
      kedamaStillPose: kedamaStillPose as unknown as Fn,
      dashTimeOffset: dashModifier.timeOffset as unknown as Fn,
      releaseTraveler: releaseTraveler as unknown as Fn,
      previewKindLabel: previewKindLabel as unknown as Fn,
      // U2（獲物の順番）：去る動きの道具（紐・しっぽ・猫じゃらし・ネズミ。BR3.3・BR3.7）
      leaveTraveler: leaveTraveler as unknown as Fn,
      leaveTeaser: leaveTeaser as unknown as Fn,
      leaveMouse: leaveMouse as unknown as Fn,
      // 関節のある小鳥が中で呼ぶ、位置の動きの去る動き（BR3.2）
      birdHopLeave: birdHopBehavior(BIRD_MOTION).leave as unknown as Fn,
    };
    for (const [name, fn] of Object.entries(extra)) expect([name, isWorklet(fn)]).toEqual([name, true]);
    for (const behavior of [ballBehavior, kedamaBehavior] as unknown as Record<string, unknown>[]) {
      for (const [name, fn] of Object.entries(behavior)) {
        if (typeof fn === 'function') expect([name, isWorklet(fn as Fn)]).toEqual([name, true]);
      }
    }
  });

  it('T-N13: 元の動きに足した働き（roaming・stopPoint・bodyAnchor・peekDepth・placePeek・release）も worklet', () => {
    const extras = ['roaming', 'stopPoint', 'bodyAnchor', 'peekDepth', 'placePeek', 'release'];
    let seen = 0;
    for (const kind of PREY_KINDS) {
      const base = kind.baseMotion as unknown as Record<string, unknown>;
      for (const name of extras) {
        if (typeof base[name] !== 'function') continue;
        seen += 1;
        expect([kind.id, name, isWorklet(base[name] as Fn)]).toEqual([kind.id, name, true]);
      }
    }
    expect(seen).toBe(2 + 4 + 6 + 2); // 紐 2・しっぽ 4・ネズミ 6・ボール 2（けだまは部品を付けないので持たない）
  });

  it('T-N13: かぶせた動きの各操作（部品の中身）も worklet。部品をかぶせた種類すべてで見る', () => {
    for (const kind of PREY_KINDS) {
      if (kind.modifiers.length === 0) continue;
      for (const name of ['create', 'appear', 'step', 'startle', 'leave', 'isOnScreen', 'isVisible', 'touchArea', 'distanceTo', 'hitRadius']) {
        expect([kind.id, name, isWorklet((kind.motion as unknown as Record<string, Fn>)[name])]).toEqual([kind.id, name, true]);
      }
    }
  });

  it('T-N13: けだまの毛の向きの表は、読み込んだときに 1 回だけ作った 24 組の数', () => {
    expect(HAIR_COS).toHaveLength(24);
    expect(HAIR_SIN).toHaveLength(24);
    for (let i = 0; i < 24; i += 1) expect(Math.hypot(HAIR_COS[i], HAIR_SIN[i])).toBeCloseTo(1, 9);
  });

  it('T-N13: 印のない関数を 1 つ入れると、見張りが見つける（偽の持ち物）', () => {
    const fake: Record<string, Fn> = { ...fns(safe), plain: (() => 1) as unknown as Fn };
    const missing = Object.entries(fake)
      .filter(([, fn]) => !isWorklet(fn))
      .map(([name]) => name);
    expect(missing).toEqual(['plain']);
  });
});

// U2 のレビュー R-05（U8 の Code Generation で広げた見張り。持ち越し 8）：かぶせた動きが返す物の関数の持ち物を、すべて数え上げる。
// 部品の中の小さな関数（peek の rnd・place・showing・startHide、dash の endStop など）は、外から数えられないので、ソースの文字で見る
describe('T-N13（R-05）：かぶせた動きの持ち物と、部品の中の小さな関数も worklet', () => {
  const behaviorsDir = join(__dirname, '../../src/prey/behaviors');

  /** 関数の頭（`=> {`・`function …{`・`名前(…) {` の行）のうち、次の行が `'worklet';` でないものの行番号と文字 */
  function headsWithoutWorklet(source: string, fromLine: number): { checked: number; missing: string[] } {
    const lines = source.split('\n');
    const missing: string[] = [];
    let checked = 0;
    for (let i = fromLine; i < lines.length; i += 1) {
      const line = lines[i];
      const isHead =
        /=>\s*\{\s*$/.test(line) || /function\s*\w*\(.*\)\s*(:\s*[^{]+)?\{\s*$/.test(line) || /^\s*\w+\(.*\)\s*(:\s*[^{]+)?\{\s*$/.test(line);
      if (!isHead || /^\s*(if|for|while|switch|catch)\b/.test(line)) continue;
      checked += 1;
      if ((lines[i + 1] ?? '').trim() !== "'worklet';") missing.push(`${i + 1}: ${line.trim().slice(0, 60)}`);
    }
    return { checked, missing };
  }

  /** `wrap(` の頭の行（JS スレッドで 1 回呼ぶ。worklet でなくてよい）の次の行から数える */
  function afterWrapHead(source: string): number {
    return source.split('\n').findIndex((l) => /^\s*wrap\(/.test(l)) + 1;
  }

  it.each(['peek', 'dash'])('R-05: %s の wrap の中の関数（小さな関数・返す物の働き）は、すべて先頭が \'worklet\'', (name) => {
    const source = readFileSync(join(behaviorsDir, `${name}.ts`), 'utf8');
    const { checked, missing } = headsWithoutWorklet(source, afterWrapHead(source));
    expect(checked).toBeGreaterThanOrEqual(12); // 空の見張りにしない（peek は 17・dash は 12 見つかる）
    expect(missing).toEqual([]);
  });

  it.each([
    ['peek', 'newPeekState'],
    ['dash', 'newDashState'],
  ])('R-05: %s の %s（create から呼ぶ初めの状態）は worklet', (file, fn) => {
    const lines = readFileSync(join(behaviorsDir, `${file}.ts`), 'utf8').split('\n');
    const at = lines.findIndex((l) => new RegExp(`^function ${fn}\\(`).test(l));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(lines[at + 1].trim()).toBe("'worklet';");
  });

  it('R-05: 部品をかぶせた種類の動きの持ち物（roaming・stopPoint・react・watch・通した追加の働きを含む）の関数は、すべて worklet', () => {
    let seen = 0;
    const names = new Set<string>();
    for (const kind of PREY_KINDS) {
      if (kind.modifiers.length === 0) continue;
      for (const [name, value] of Object.entries(kind.motion as unknown as Record<string, unknown>)) {
        if (typeof value !== 'function') continue;
        seen += 1;
        names.add(name);
        expect([kind.id, name, isWorklet(value as Fn)]).toEqual([kind.id, name, true]);
      }
    }
    expect(seen).toBeGreaterThan(0);
    for (const needed of ['roaming', 'stopPoint', 'bodyAnchor', 'peekDepth', 'placePeek', 'release']) expect(names.has(needed)).toBe(true);
  });

  it('R-05: react・watch を持つ内側にかぶせたとき、wrap が返す物の react・watch を含む全部の関数が worklet', () => {
    const react = (() => {
      'worklet';
      return null;
    }) as unknown as Fn;
    const watch = (() => {
      'worklet';
    }) as unknown as Fn;
    const mouse = PREY_KINDS.find((k) => k.id === 'mouse');
    expect(mouse).toBeDefined();
    const base = { ...(mouse!.baseMotion as unknown as Record<string, unknown>), react, watch };
    for (const modifier of [peekModifier, dashModifier]) {
      const wrapped = modifier.wrap(base as never, {}) as unknown as Record<string, unknown>;
      expect(typeof wrapped.react).toBe('function');
      expect(typeof wrapped.watch).toBe('function');
      let seen = 0;
      for (const [name, value] of Object.entries(wrapped)) {
        if (typeof value !== 'function') continue;
        seen += 1;
        expect([modifier.id, name, isWorklet(value as Fn)]).toEqual([modifier.id, name, true]);
      }
      expect(seen).toBeGreaterThanOrEqual(11); // 標準の操作 9 つ ＋ react・watch（＋ peek は roaming・stopPoint）
    }
  });

  it('R-05: peekModifier・dashModifier の持ち物の関数（validate を除く。JS スレッドで 1 回だけ使う）も worklet', () => {
    for (const modifier of [dashModifier, peekModifier] as unknown as Record<string, unknown>[]) {
      for (const [name, value] of Object.entries(modifier)) {
        if (typeof value !== 'function' || name === 'wrap' || name === 'validate') continue;
        expect([modifier.id, name, isWorklet(value as Fn)]).toEqual([modifier.id, name, true]);
      }
    }
  });

  it('R-05: 印のない関数が 1 つあると、ソースの見張りが見つける（偽のソース）', () => {
    const fake = ['wrap(inner) {', '  const a = (x: number) => {', "    'worklet';", '    return x;', '  };', '  const b = (x: number) => {', '    return x;', '  };', '}'].join('\n');
    expect(headsWithoutWorklet(fake, 1)).toEqual({ checked: 2, missing: ['6:   const b = (x: number) => {'.replace('6:   ', '6: ')] });
  });
});
