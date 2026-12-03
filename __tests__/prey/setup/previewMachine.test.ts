/**
 * U9 PT-01（見本の状態の決め。`previewMachine.ts`。4.5 の図の全部の移り）。
 */
import {
  advancePreview,
  decidePreview,
  initialPreviewState,
  pressPreview,
  timeUpPreview,
  type PreviewInput,
  type PreviewState,
} from '../../../src/preySetup/previewMachine';

const input = (over: Partial<PreviewInput> = {}): PreviewInput => ({ ready: true, failed: false, reduceMotion: false, visible: true, token: 0, ...over });
const at = (phase: PreviewState['phase'], over: Partial<PreviewState> = {}): PreviewState => ({ phase, token: 0, epoch: 0, ...over });

describe('U9 PT-01: decidePreview（4.5 の図）', () => {
  it('U9 PT-01: 用意している間は loading のまま。用意できたら、見えていれば動き・見えていなければ休み・動きを減らすなら止まった絵', () => {
    expect(decidePreview(initialPreviewState(), input({ ready: false })).phase).toBe('loading');
    expect(decidePreview(initialPreviewState(), input()).phase).toBe('running');
    expect(decidePreview(initialPreviewState(), input({ visible: false })).phase).toBe('hidden');
    expect(decidePreview(initialPreviewState(), input({ reduceMotion: true })).phase).toBe('still');
    expect(decidePreview(initialPreviewState(), input({ failed: true })).phase).toBe('error');
  });

  it('U9 PT-01: 動いている見本が見えなくなったら休み、見えたら続きから（世代は変えない）', () => {
    const hidden = decidePreview(at('running'), input({ visible: false }));
    expect(hidden).toMatchObject({ phase: 'hidden', epoch: 0 });
    expect(decidePreview(hidden, input())).toMatchObject({ phase: 'running', epoch: 0 });
  });

  it('U9 PT-01: 止めた見本は、見えても見えなくても止めたまま（スクロール）', () => {
    expect(decidePreview(at('stopped'), input({ visible: false })).phase).toBe('stopped');
    expect(decidePreview(at('stopped'), input({ visible: true })).phase).toBe('stopped');
  });

  it('U9 PT-01: 「また出た」（合図の数が変わる）：動いている・止めた・休んでいる、のどれからも 0 秒に戻す（世代が進む）。見えていれば動き、見えていなければ休む', () => {
    for (const phase of ['running', 'stopped', 'hidden'] as const) {
      const seen = decidePreview(at(phase), input({ token: 1 }));
      expect(seen).toMatchObject({ phase: 'running', token: 1, epoch: 1 });
      const unseen = decidePreview(at(phase), input({ token: 1, visible: false }));
      expect(unseen).toMatchObject({ phase: 'hidden', token: 1, epoch: 1 });
    }
  });

  it('U9 PT-01: 動きを減らすがオンになったら、どこからでも止まった絵。オフに戻ったら 0 秒から（世代が進む）', () => {
    for (const phase of ['running', 'stopped', 'hidden'] as const) {
      expect(decidePreview(at(phase), input({ reduceMotion: true })).phase).toBe('still');
    }
    expect(decidePreview(at('still'), input())).toMatchObject({ phase: 'running', epoch: 1 });
    expect(decidePreview(at('still'), input({ visible: false }))).toMatchObject({ phase: 'hidden', epoch: 1 });
  });

  it('U9 PT-01: 描けなかった（error）は、そのまま。入力が同じなら、同じ物を返す（描き直しを増やさない）', () => {
    expect(decidePreview(at('error'), input()).phase).toBe('error');
    const running = at('running');
    expect(decidePreview(running, input())).toBe(running);
    const hidden = at('hidden');
    expect(decidePreview(hidden, input({ visible: false }))).toBe(hidden);
  });
});

describe('U9 PT-01: 押す・5 秒・毎コマの進め方', () => {
  it('U9 PT-01: S8 の押し：動いている→止めた・止めた→動く（世代が進む）。休んでいる・止まった絵・描けなかったは何もしない', () => {
    expect(pressPreview(at('running')).phase).toBe('stopped');
    expect(pressPreview(at('stopped'))).toMatchObject({ phase: 'running', epoch: 1 });
    for (const phase of ['hidden', 'still', 'error', 'loading'] as const) {
      const s = at(phase);
      expect(pressPreview(s)).toBe(s);
    }
  });

  it('U9 PT-01: 5 秒の知らせ：世代が同じで動いているときだけ止める。古い世代・動いていないときは捨てる', () => {
    expect(timeUpPreview(at('running', { epoch: 2 }), 2).phase).toBe('stopped');
    const old = at('running', { epoch: 3 });
    expect(timeUpPreview(old, 2)).toBe(old);
    const still = at('still');
    expect(timeUpPreview(still, 0)).toBe(still);
  });

  it('U9 PT-01: advancePreview は、動いた時間を足して、止める時間に届いたかを返す。負・NaN・止めない（null）', () => {
    expect(advancePreview(4_900, 100, 5_000)).toEqual({ runMs: 5_000, timeUp: true });
    expect(advancePreview(0, 16.7, 5_000).timeUp).toBe(false);
    expect(advancePreview(100, -5, 5_000).runMs).toBe(100);
    expect(advancePreview(100, Number.NaN, 5_000).runMs).toBe(100);
    expect(advancePreview(1e9, 16, null).timeUp).toBe(false);
  });
});
