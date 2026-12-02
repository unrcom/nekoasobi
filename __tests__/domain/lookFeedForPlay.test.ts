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

describe('lookFeedForPlay（BR6.4・U8 の WF3・WF4・SD8）', () => {
  it('U8-UT-19: visible_unknown（Android のネコ）は、そのまま渡す（visible にしない。D1）', () => {
    const result = lookFeedForPlay(feed({ capability: capabilityFor('android'), observation: obs('visible_unknown', 'looking') }));
    expect(result.observation).toEqual({ cat: 'visible_unknown', human: 'looking' });
    expect(result.observedAt).toBe(5_000);
    expect(result.unknownValue).toBe(false);
  });

  it('looking と absent は、そのまま渡す', () => {
    const result = lookFeedForPlay(feed({ observation: obs('looking', 'absent') }));
    expect(result.observation).toEqual({ cat: 'looking', human: 'absent' });
  });

  it('今の結果が空なら、見分けなしとして（結果なしで）渡す', () => {
    const result = lookFeedForPlay(feed({ observation: null }));
    expect(result).toEqual({
      observation: null,
      observedAt: null,
      catVisibleOnly: undefined,
      permissionDenied: false,
      unsupported: false,
      unknownValue: false,
    });
  });

  it('許可を断られた（denied）と、部品がない（unsupported）は分かれて渡る', () => {
    expect(lookFeedForPlay(feed({ status: 'denied' }))).toMatchObject({ observation: null, permissionDenied: true, unsupported: false });
    expect(lookFeedForPlay(feed({ status: 'unsupported', capability: null, unsupportedReason: 'no_native_module' }))).toMatchObject({
      observation: null,
      permissionDenied: false,
      unsupported: true,
    });
  });

  it('ネコの「見ている」を見分ける端末（iOS）では、映っているだけかを渡す。見分けない端末（Android）では未定にする（D2）', () => {
    expect(lookFeedForPlay(feed({ observation: obs('visible', 'absent') })).catVisibleOnly).toBe(true);
    expect(lookFeedForPlay(feed({ observation: obs('looking', 'absent') })).catVisibleOnly).toBe(false);
    expect(lookFeedForPlay(feed({ capability: capabilityFor('android'), observation: obs('visible_unknown', 'absent') })).catVisibleOnly).toBeUndefined();
  });

  it('running でないとき（調べている・許可を待つ・聞いている）は、今の結果があっても渡さない', () => {
    for (const status of ['off', 'checking', 'ready', 'asking'] as const) {
      expect(lookFeedForPlay(feed({ status, observation: obs('looking', 'looking') })).observation).toBeNull();
    }
  });

  it('debug と unsupportedReason は、遊びの入力に入らない', () => {
    const result = lookFeedForPlay(
      feed({ status: 'unsupported', unsupportedReason: 'check_timeout', debug: { ...INITIAL_LOOK_DEBUG, errorCount: 3, lastError: 'busy' } }),
    );
    expect(Object.keys(result).sort()).toEqual(['catVisibleOnly', 'observation', 'observedAt', 'permissionDenied', 'unknownValue', 'unsupported']);
    const text = JSON.stringify(result);
    expect(text).not.toContain('check_timeout');
    expect(text).not.toContain('busy');
  });

  it('U8-UT-20: 知らない LookState は absent（数えない側）に倒し、unknownValue を真にする', () => {
    const weird = { observedAt: 5_000, cat: 'weird', human: 'looking' } as unknown as LookObservation;
    const result = lookFeedForPlay(feed({ observation: weird }));
    expect(result.observation).toEqual({ cat: 'absent', human: 'looking' });
    expect(result.unknownValue).toBe(true);
    const weirdHuman = { observedAt: 5_000, cat: 'looking', human: 7 } as unknown as LookObservation;
    expect(lookFeedForPlay(feed({ observation: weirdHuman })).observation).toEqual({ cat: 'looking', human: 'absent' });
  });

  it('U8-UT-20: 知らない status は off と同じ（結果も、断られた・部品がないも渡さない）で、unknownValue を真にする', () => {
    const result = lookFeedForPlay(feed({ status: 'weird' as never, observation: obs('looking', 'looking') }));
    expect(result).toEqual({
      observation: null,
      observedAt: null,
      catVisibleOnly: undefined,
      permissionDenied: false,
      unsupported: false,
      unknownValue: true,
    });
  });
});
