/**
 * U9 数と間の文（`rowText.ts`）・行が見えているか（PT-06 の純粋な部分）・ログの出し口（UT-10 の出し口の分）。
 */
import { isRowInView } from '../../../src/preySetup/isRowInView';
import { createSetupLog, showReceived, type SetupLogSink } from '../../../src/preySetup/setupLog';
import {
  intervalText,
  reappearText,
  rowLabel,
  rowSummary,
  scaleValueText,
  secondsText,
  spreadValueText,
  intervalValueText,
} from '../../../src/preySetup/rowText';

describe('U9 FT-WF1-text: 数と間の文（interaction-spec §2）', () => {
  it('U9 FT-WF1-text: 「3 匹・12 秒 ± 5 秒」「3 匹・12 秒」「3 匹・すぐ」', () => {
    expect(rowSummary(3, 12, 5)).toBe('3 匹・12 秒 ± 5 秒');
    expect(rowSummary(3, 12, 0)).toBe('3 匹・12 秒');
    expect(rowSummary(3, 0, 0)).toBe('3 匹・すぐ');
  });

  it('U9 FT-WF1-text: 秒は整数なら小数を書かず、半端なときだけ小数 1 桁（0.5・12.5）', () => {
    expect(secondsText(12)).toBe('12');
    expect(secondsText(0.5)).toBe('0.5');
    expect(secondsText(12.5)).toBe('12.5');
    expect(rowSummary(1, 0.5, 0)).toBe('1 匹・0.5 秒');
  });

  it('U9 FT-WF1-text: 行の読み上げ（選んでいる・選んでいない）と、S8 の「再び出てくるまで」は同じ書き方', () => {
    expect(rowLabel('ネズミ', true, 3, 12, 5)).toBe('ネズミ、選んでいます、3 匹、12 秒 ± 5 秒');
    expect(rowLabel('じゃらし', false, 3, 12, 5)).toBe('じゃらし、選んでいません');
    expect(reappearText(12, 5)).toBe('再び出てくるまで：12 秒 ± 5 秒');
    expect(reappearText(0, 0)).toBe('再び出てくるまで：すぐ');
    expect(intervalText(0, 3)).toBe('すぐ');
  });

  it('U9 FT-WF6-text: スライダーの値の文（間：すぐ／○ 秒、ばらつき：± ○ 秒、倍率：○.○ 倍）', () => {
    expect(intervalValueText(0)).toBe('すぐ');
    expect(intervalValueText(30)).toBe('30 秒');
    expect(spreadValueText(10)).toBe('± 10 秒');
    expect(scaleValueText(1)).toBe('1.0 倍');
    expect(scaleValueText(1.5)).toBe('1.5 倍');
  });
});

describe('U9 PT-06: isRowInView（見えているかの関数）', () => {
  const g = (top: number | undefined, height = 56, scrollY: number | undefined = 0, viewHeight: number | undefined = 400) => ({ top, height, scrollY, viewHeight });

  it('U9 PT-06: 中に入っている・上に外れる・下に外れる', () => {
    expect(isRowInView(g(100))).toBe(true);
    expect(isRowInView(g(100, 56, 300))).toBe(false); // 上に外れた
    expect(isRowInView(g(500))).toBe(false); // 下に外れた
  });

  it('U9 PT-06: 1 pt だけ重なれば真。ちょうど接するだけは偽', () => {
    expect(isRowInView(g(399))).toBe(true);
    expect(isRowInView(g(400))).toBe(false);
    expect(isRowInView(g(-55, 56, 0))).toBe(true);
    expect(isRowInView(g(-56, 56, 0))).toBe(false);
  });

  it('U9 PT-06: 位置がまだ分からない・数でない・高さ 0 は偽（動かさない側に倒す）', () => {
    expect(isRowInView(g(undefined))).toBe(false);
    expect(isRowInView({ top: 0, height: 56, scrollY: undefined, viewHeight: 400 })).toBe(false);
    expect(isRowInView({ top: 0, height: 56, scrollY: 0, viewHeight: undefined })).toBe(false);
    expect(isRowInView(g(Number.NaN))).toBe(false);
    expect(isRowInView(g(100, 0))).toBe(false);
  });
});

describe('U9 UT-10: ログの出し口（setupLog）', () => {
  const sink = () => {
    const out: { level: 'warn' | 'error'; message: string }[] = [];
    const s: SetupLogSink = { warn: (m) => void out.push({ level: 'warn', message: m }), error: (m) => void out.push({ level: 'error', message: m }) };
    return { out, s };
  };

  it('U9 UT-10: 同じ（出来事・場所・種類・項目）は 1 回だけ。別の種類は別に 1 回', () => {
    const { out, s } = sink();
    const log = createSetupLog(s);
    for (let i = 0; i < 10; i += 1) log.report('unknown_kind', { place: 'S8', received: 'dragon' });
    log.report('unknown_kind', { place: 'S8', kind: 'mouse' });
    expect(out).toHaveLength(2);
  });

  it('U9 UT-10: 世界を作れない・描けないは error、ほかは warn', () => {
    const { out, s } = sink();
    const log = createSetupLog(s);
    log.report('world_create_failed', { kind: 'mouse' });
    log.report('value_repaired', { place: 'S8', kind: 'mouse', item: 'size' });
    expect(out.map((o) => o.level)).toEqual(['error', 'warn']);
  });

  it('U9 UT-10: 長い値は 32 文字に切れる。並びは array(長さ)。settings の全体は出ない', () => {
    expect(showReceived('x'.repeat(100))).toBe(JSON.stringify(`${'x'.repeat(32)}…`));
    expect(showReceived(['mouse', 'bird'])).toBe('array(2)');
    expect(showReceived({ big: 'x'.repeat(1000) })).toBe('object');
    const { out, s } = sink();
    createSetupLog(s).report('unknown_kind', { place: 'S8', received: { preySetups: [] } });
    expect(out[0].message).not.toContain('preySetups');
  });

  it('U9 UT-10: (d) 出し口が投げても、投げない（結果を変えない）', () => {
    const log = createSetupLog({ warn: () => { throw new Error('x'); }, error: () => { throw new Error('y'); } });
    expect(() => log.report('unknown_kind', { place: 'S8' })).not.toThrow();
    expect(() => log.report('render_failed', { place: 'S7' })).not.toThrow();
  });
});
