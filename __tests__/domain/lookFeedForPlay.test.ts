import { INITIAL_LOOK_DEBUG, capabilityFor, type LookObservation } from '../../src/domain/lookDetection';
import { lookFeedForPlay } from '../../src/domain/lookFeedForPlay';
import type { LookFeed } from '../../src/domain/lookSession';

function feed(overrides: Partial<LookFeed> = {}): LookFeed {
  return {
    status: 'running',
    capability: capabilityFor('ios'),
    observation: null,
    unsupportedReason: null,
    debug: INITIAL_LOOK_DEBUG,
    ...overrides,
  };
}
const obs = (cat: LookObservation['cat'], human: LookObservation['human'], observedAt = 5_000): LookObservation => ({ observedAt, cat, human });

describe('lookFeedForPlay（BR6.4）', () => {
  it('visible_unknown（Android のネコ）は、visible として渡す', () => {
    const result = lookFeedForPlay(feed({ capability: capabilityFor('android'), observation: obs('visible_unknown', 'looking') }));
    expect(result.observation).toEqual({ cat: 'visible', human: 'looking' });
    expect(result.observedAt).toBe(5_000);
  });

  it('looking と absent は、そのまま渡す', () => {
    const result = lookFeedForPlay(feed({ observation: obs('looking', 'absent') }));
    expect(result.observation).toEqual({ cat: 'looking', human: 'absent' });
  });

  it('今の結果が空なら、見分けなしとして（結果なしで）渡す', () => {
    const result = lookFeedForPlay(feed({ observation: null }));
    expect(result).toEqual({ observation: null, observedAt: null, catVisibleOnly: undefined, permissionDenied: false });
  });

  it('許可を断られた（denied）と、部品がない（unsupported）は分かれて渡る', () => {
    expect(lookFeedForPlay(feed({ status: 'denied' }))).toMatchObject({ observation: null, permissionDenied: true });
    expect(lookFeedForPlay(feed({ status: 'unsupported', capability: null, unsupportedReason: 'no_native_module' }))).toMatchObject({
      observation: null,
      permissionDenied: false,
    });
  });

  it('ネコの「見ている」を見分ける端末（iOS）では、映っているだけかを渡す。見分けない端末（Android）では未定にする', () => {
    expect(lookFeedForPlay(feed({ observation: obs('visible', 'absent') })).catVisibleOnly).toBe(true);
    expect(lookFeedForPlay(feed({ observation: obs('looking', 'absent') })).catVisibleOnly).toBe(false);
    expect(lookFeedForPlay(feed({ capability: capabilityFor('android'), observation: obs('visible_unknown', 'absent') })).catVisibleOnly).toBeUndefined();
  });

  it('running でないとき（調べている・許可を待つ）は、今の結果があっても渡さない', () => {
    expect(lookFeedForPlay(feed({ status: 'checking', observation: obs('looking', 'looking') })).observation).toBeNull();
  });

  it('debug と unsupportedReason は、遊びの入力に入らない', () => {
    const result = lookFeedForPlay(
      feed({ status: 'unsupported', unsupportedReason: 'check_timeout', debug: { ...INITIAL_LOOK_DEBUG, errorCount: 3, lastError: 'busy' } }),
    );
    expect(Object.keys(result).sort()).toEqual(['catVisibleOnly', 'observation', 'observedAt', 'permissionDenied']);
    const text = JSON.stringify(result);
    expect(text).not.toContain('check_timeout');
    expect(text).not.toContain('busy');
  });
});
