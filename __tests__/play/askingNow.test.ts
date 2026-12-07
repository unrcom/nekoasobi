import { ASKING_GAP_MS, askingNow, createPauseState } from '../../src/play/askingNow';

const T = 1_700_000_000_000;

describe('askingNow（SD4・D11。Android だけ）', () => {
  it('U8-UT-13: status が asking なら真（Android）', () => {
    expect(askingNow('android', 'asking', null, T)).toBe(true);
    expect(askingNow('android', 'asking', T - 60_000, T)).toBe(true);
  });

  it('U8-UT-13: 頼んで 3 秒以内の off・checking・ready は真。3 秒ちょうどまで真、3.001 秒で偽（R-04）', () => {
    for (const status of ['off', 'checking', 'ready']) {
      expect(askingNow('android', status, T, T)).toBe(true);
      expect(askingNow('android', status, T - ASKING_GAP_MS, T)).toBe(true);
      expect(askingNow('android', status, T - ASKING_GAP_MS - 1, T)).toBe(false);
    }
  });

  it('U8-UT-13: まだ頼んでいない（requestedAt が null）off・checking・ready は偽。時計が戻った（頼んだ時刻より前）も偽', () => {
    for (const status of ['off', 'checking', 'ready']) {
      expect(askingNow('android', status, null, T)).toBe(false);
      expect(askingNow('android', status, T + 1, T)).toBe(false);
    }
  });

  it('U8-UT-13: 答えがある（running・denied・unsupported）は、頼んですぐでも偽', () => {
    for (const status of ['running', 'denied', 'unsupported']) {
      expect(askingNow('android', status, T, T)).toBe(false);
    }
  });

  it('U8-UT-13: iPhone・iPad は、asking でも頼んですぐでも、いつも偽', () => {
    expect(askingNow('ios', 'asking', T, T)).toBe(false);
    expect(askingNow('ios', 'checking', T, T)).toBe(false);
  });

  it('U8-UT-13: 知らない status は off と同じ（頼んで 3 秒以内だけ真）', () => {
    expect(askingNow('android', 'weird', T, T)).toBe(true);
    expect(askingNow('android', 'weird', T - 5_000, T)).toBe(false);
  });

  it('createPauseState：頼んでいない・off・後ろに回っていない、から始まる（呼ぶたびに別の物）', () => {
    expect(createPauseState()).toEqual({ requestedAt: null, status: 'off', pausedAt: null, pausedKind: null });
    expect(createPauseState()).not.toBe(createPauseState());
  });
});
