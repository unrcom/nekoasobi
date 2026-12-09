/**
 * LC4 PlayLookBridge（U8。`src/play/PlayLookBridge.tsx`）：許可を頼む回数（U8-UT-15）・結果の時刻の整え（U8-UT-19）・
 * 知らない値（U8-UT-20）・Android のネコ（U8-FT-09）・カメラの扱い（U8-FT-10）。
 * 遊びの状態は本物の `playSession.ts`、LookFeed と時計は偽物（偽のタイマー）。
 */
import { act, render } from '@testing-library/react-native';
import React from 'react';

import { catWatchedMs, humanWatchedMs, startSession, type PlaySession } from '../../src/domain/playSession';
import { PlayLookBridge } from '../../src/play/PlayLookBridge';
import { createLogSink, type LogSink } from '../../src/shell/logSink';
import { ANDROID_CAPABILITY, feed, running } from '../helpers/u8/fakeLookFeed';
import type { LookFeed } from '../../src/domain/lookSession';

const T0 = 1_700_000_000_000;

type Box = { session: PlaySession; lines: string[]; clock: number; visibleOnly: (boolean | undefined)[]; requests: number };

function setup(prefs = { playCapMinutes: null as number | null, absentEndSeconds: 30 }) {
  const lines: string[] = [];
  const log: LogSink = createLogSink((line) => lines.push(line));
  const box: Box = { session: startSession(T0, prefs), lines, clock: T0, visibleOnly: [], requests: 0 };
  const update = (next: (s: PlaySession) => PlaySession) => {
    box.session = next(box.session);
  };
  const onCatVisibleOnlyChange = (v: boolean | undefined) => {
    box.visibleOnly.push(v);
  };
  const controls = { requestPermission: () => void (box.requests += 1) };
  const view = (look: LookFeed, c: { requestPermission: () => void } = controls) => (
    <PlayLookBridge
      look={look}
      controls={c}
      startedAt={T0}
      update={update}
      onCatVisibleOnlyChange={onCatVisibleOnlyChange}
      logSink={log}
      now={() => box.clock}
    />
  );
  return { box, view, controls, log };
}

async function advance(box: Box, ms: number) {
  box.clock += ms;
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(T0);
});
afterEach(() => {
  jest.useRealTimers();
});

describe('U8-UT-15: 許可を頼む回数（D5・NFR8.1）', () => {
  it('U8-UT-15: 出た直後に 1 回だけ頼む。状態が checking → asking → running と変わっても、頼み直さない', async () => {
    const { box, view } = setup();
    const r = await render(view(feed('checking')));
    expect(box.requests).toBe(1);
    await r.rerender(view(feed('asking')));
    await r.rerender(view(feed('running')));
    await r.rerender(view(running('looking', 'absent', T0 + 100)));
    expect(box.requests).toBe(1);
  });

  it('U8-UT-15: 断られても（denied）頼み直さず、遊びは続く（cameraMode は denied。終わらない）', async () => {
    const { box, view } = setup();
    const r = await render(view(feed('asking')));
    await r.rerender(view(feed('denied')));
    await advance(box, 10_000);
    expect(box.requests).toBe(1);
    expect(box.session.cameraMode).toBe('denied');
    expect(box.session.phase).not.toBe('ended');
  });

  it('U8-UT-15: 「今回のみ」で許されたあと（running）も、頼み直さない。controls の入れ物が変わっても 1 回', async () => {
    const { box, view } = setup();
    const r = await render(view(feed('checking')));
    await r.rerender(view(running('looking', 'looking', T0 + 100), { requestPermission: () => void (box.requests += 1) }));
    await r.rerender(view(running('looking', 'looking', T0 + 200), { requestPermission: () => void (box.requests += 1) }));
    expect(box.requests).toBe(1);
  });

  it('U8-UT-15: 頼みが投げても、描画は落ちず、camera_permission_request_failed を 1 回だけ出す', async () => {
    const { box, view, log } = setup();
    const throwing = {
      requestPermission: () => {
        throw new Error('boom');
      },
    };
    const r = await render(view(feed('checking'), throwing));
    await r.rerender(view(feed('asking'), throwing));
    expect(box.lines.filter((l) => l.includes('camera_permission_request_failed'))).toHaveLength(1);
    expect(box.lines.join('\n')).not.toContain('boom');
    expect(log).toBeDefined();
  });
});

describe('V4U4-BR6.1: 許可を断られたことを、上へ 1 回だけ知らせる（onPermissionDenied）', () => {
  function setupDenied(onPermissionDenied?: () => void) {
    const base = setup();
    const view = (look: LookFeed) => (
      <PlayLookBridge
        look={look}
        controls={base.controls}
        startedAt={T0}
        update={(next) => {
          base.box.session = next(base.box.session);
        }}
        onCatVisibleOnlyChange={() => undefined}
        logSink={base.log}
        now={() => base.box.clock}
        onPermissionDenied={onPermissionDenied}
      />
    );
    return { ...base, view };
  }

  it('V4U4-BR6.1: denied になると 1 回だけ呼ぶ。denied が続いても・描き直しても、2 回目は呼ばない', async () => {
    const denied = jest.fn();
    const { box, view } = setupDenied(denied);
    const r = await render(view(feed('asking')));
    expect(denied).not.toHaveBeenCalled();
    await r.rerender(view(feed('denied')));
    expect(denied).toHaveBeenCalledTimes(1);
    await r.rerender(view(feed('denied')));
    await advance(box, 5_000);
    await r.rerender(view(feed('denied', { unsupportedReason: null })));
    expect(denied).toHaveBeenCalledTimes(1);
    expect(box.session.cameraMode).toBe('denied'); // いまの道（noteCameraStatus）は、そのまま
  });

  it('V4U4-BR6.3: 部品がない（unsupported）・ほかの状態では、呼ばない（unsupported は設定を変えない）', async () => {
    const denied = jest.fn();
    const { view } = setupDenied(denied);
    const r = await render(view(feed('off')));
    for (const status of ['checking', 'ready', 'asking', 'running'] as const) await r.rerender(view(feed(status)));
    await r.rerender(view(feed('unsupported', { unsupportedReason: 'no_native_module' })));
    expect(denied).not.toHaveBeenCalled();
  });

  it('V4U4-BR6.1: 知らせる関数が投げても、遊びは止まらず（描画も落ちず）、camera_permission_request_failed を 1 回出す。本文は出さない', async () => {
    const { box, view } = setupDenied(() => {
      throw new Error('secret-body');
    });
    const r = await render(view(feed('asking')));
    await r.rerender(view(feed('denied')));
    await advance(box, 3_000);
    expect(box.session.phase).not.toBe('ended');
    expect(box.lines.filter((l) => l.includes('camera_permission_request_failed') && l.includes('denied_notice'))).toHaveLength(1);
    expect(box.lines.join('\n')).not.toContain('secret-body');
  });

  it('V4U4-BR6.1: 知らせる関数を渡さなくても、これまでどおり動く（denied は cameraMode だけ）', async () => {
    const { box, view } = setupDenied(undefined);
    const r = await render(view(feed('asking')));
    await r.rerender(view(feed('denied')));
    expect(box.session.cameraMode).toBe('denied');
  });
});

describe('U8-UT-24: ログの出し口が投げても、見分けの結果は届く（SD6・R-03）', () => {
  /** どの出し口も投げる LogSink */
  const throwingLog = (): LogSink => ({
    report: () => {
      throw new Error('sink down');
    },
  } as unknown as LogSink);

  function setupWith(log: LogSink) {
    const box: { session: PlaySession; clock: number } = { session: startSession(T0, { playCapMinutes: null, absentEndSeconds: 30 }), clock: T0 };
    const update = (next: (s: PlaySession) => PlaySession) => {
      box.session = next(box.session);
    };
    const view = (look: LookFeed, controls = { requestPermission: () => undefined }) => (
      <PlayLookBridge look={look} controls={controls} startedAt={T0} update={update} onCatVisibleOnlyChange={() => undefined} logSink={log} now={() => box.clock} />
    );
    return { box, view };
  }

  it('U8-UT-24: 時刻を整える知らせ（look_time_clamped）の出し口が投げても、その結果は observeLook に届く', async () => {
    const { box, view } = setupWith(throwingLog());
    const r = await render(view(feed('running')));
    box.clock += 1_000;
    await act(async () => jest.advanceTimersByTime(1_000));
    await r.rerender(view(running('looking', 'looking', 900_000))); // 別の起点の時刻 → 整える → 知らせる（投げる）
    box.clock += 10_000;
    await act(async () => jest.advanceTimersByTime(10_000));
    await r.rerender(view(running('looking', 'looking', 910_000)));
    expect(box.session.lastObservedAt).toBe(box.clock); // 結果が届いた（出し口が投げても止まらない）
    expect(catWatchedMs(box.session, box.clock)).toBe(10_000);
  });

  it('U8-UT-24: 許可の頼みが投げ、出し口も投げても、描画は落ちない。知らない値の知らせが投げても、数えない側に倒れて続く', async () => {
    const { box, view } = setupWith(throwingLog());
    const throwing = {
      requestPermission: () => {
        throw new Error('boom');
      },
    };
    const r = await render(view(feed('checking'), throwing));
    await r.rerender(view(running('weird' as never, 'weird' as never, T0 + 400), throwing));
    expect(box.session.phase).not.toBe('ended');
    expect(catWatchedMs(box.session, box.clock)).toBe(0);
  });
});

describe('U8-UT-19: 結果の時刻の整え（SD8・R-06）', () => {
  it('U8-UT-19: 別の起点の時計の値（端末を起動してからのミリ秒）は今の時刻に直し、遊んだ時間の合計が合う。look_time_clamped は 1 回', async () => {
    const { box, view } = setup();
    const r = await render(view(feed('running')));
    // 1 回目：起動からのミリ秒（遊びの始めより前）
    await advance(box, 1_000);
    await r.rerender(view(running('looking', 'absent', 900_000)));
    // 2 回目：また別の起点の値（前より大きい）
    await advance(box, 10_000);
    await r.rerender(view(running('looking', 'absent', 910_000)));
    expect(box.session.lastObservedAt).toBe(box.clock);
    // 1 秒目から 11 秒目まで、10 秒ぶん
    expect(catWatchedMs(box.session, box.clock)).toBe(10_000);
    expect(box.lines.filter((l) => l.includes('look_time_clamped'))).toHaveLength(1);
  });

  it('U8-UT-19: 先すぎる時刻（今 ＋ 5 秒）も今に直る。今 ＋ 1,000 ミリ秒ちょうどは、そのまま（整えない）', async () => {
    const { box, view } = setup();
    const r = await render(view(feed('running')));
    await advance(box, 1_000);
    await r.rerender(view(running('looking', 'absent', box.clock + 1_000)));
    expect(box.session.lastObservedAt).toBe(box.clock + 1_000);
    expect(box.lines.filter((l) => l.includes('look_time_clamped'))).toHaveLength(0);
    await advance(box, 1_000);
    await r.rerender(view(running('looking', 'absent', box.clock + 5_000)));
    expect(box.session.lastObservedAt).toBe(box.clock);
    expect(box.lines.filter((l) => l.includes('look_time_clamped'))).toHaveLength(1);
  });

  it('U8-UT-19: 正しい時刻の結果は整えず、ログも出さない', async () => {
    const { box, view } = setup();
    const r = await render(view(feed('running')));
    await advance(box, 500);
    await r.rerender(view(running('looking', 'looking', T0 + 400)));
    expect(box.session.lastObservedAt).toBe(T0 + 400);
    expect(box.lines).toEqual([]);
  });
});

describe('U8-UT-20: 知らない値（SD8）', () => {
  it('U8-UT-20: 知らない LookState は数えない側（absent）に倒れ、unknown_look_value は 1 回だけ', async () => {
    const { box, view } = setup();
    const r = await render(view(feed('running')));
    await advance(box, 500);
    await r.rerender(view(running('weird' as never, 'weird' as never, T0 + 400)));
    await advance(box, 500);
    await r.rerender(view(running('weird' as never, 'weird' as never, T0 + 900)));
    expect(catWatchedMs(box.session, box.clock)).toBe(0);
    expect(humanWatchedMs(box.session, box.clock)).toBe(0);
    expect(box.lines.filter((l) => l.includes('unknown_look_value'))).toHaveLength(1);
  });

  it('U8-UT-20: 知らない status は off と同じ（何もしない：cameraMode が変わらない・結果を数えない）で、unknown_look_value は 1 回だけ', async () => {
    const { box, view } = setup();
    const r = await render(view(feed('weird' as never, { observation: { cat: 'looking', human: 'looking', observedAt: T0 + 100 } })));
    await r.rerender(view(feed('weird' as never)));
    await advance(box, 1_000);
    expect(box.session.cameraMode).toBe('not_used');
    expect(catWatchedMs(box.session, box.clock)).toBe(0);
    expect(box.lines.filter((l) => l.includes('unknown_look_value'))).toHaveLength(1);
  });
});

describe('U8-FT-09: Android のネコ（D1・D2）', () => {
  it('U8-FT-09: visible_unknown はネコの時間に入る。飽きの合図は「分からない」のまま（undefined）', async () => {
    const { box, view } = setup();
    const r = await render(view(feed('running', { capability: ANDROID_CAPABILITY })));
    await advance(box, 1_000);
    await r.rerender(view(running('visible_unknown', 'absent', T0 + 1_000, ANDROID_CAPABILITY)));
    await advance(box, 4_000);
    await r.rerender(view(running('visible_unknown', 'absent', T0 + 5_000, ANDROID_CAPABILITY)));
    expect(catWatchedMs(box.session, box.clock)).toBe(4_000);
    expect(box.visibleOnly.at(-1)).toBeUndefined();
    expect(box.session.cameraMode).toBe('used');
  });

  it('U8-FT-09: iOS（見ているかを見分ける端末）のネコが映っているだけのときは true、見ているときは false', async () => {
    const { box, view } = setup();
    const r = await render(view(feed('running')));
    await advance(box, 500);
    await r.rerender(view(running('visible', 'absent', T0 + 400)));
    expect(box.visibleOnly.at(-1)).toBe(true);
    await advance(box, 500);
    await r.rerender(view(running('looking', 'absent', T0 + 900)));
    expect(box.visibleOnly.at(-1)).toBe(false);
  });
});

describe('U8-FT-10: カメラの扱い（WF4・D4）', () => {
  it('U8-FT-10: off・checking・ready・asking の間は何もしない（not_used のまま）。unsupported で unsupported', async () => {
    const { box, view } = setup();
    const r = await render(view(feed('off')));
    for (const status of ['checking', 'ready', 'asking'] as const) await r.rerender(view(feed(status)));
    expect(box.session.cameraMode).toBe('not_used');
    await r.rerender(view(feed('unsupported', { unsupportedReason: 'no_native_module' })));
    expect(box.session.cameraMode).toBe('unsupported');
  });

  it('U8-FT-10: 結果を受けたあとに denied が来ても used のまま', async () => {
    const { box, view } = setup();
    const r = await render(view(feed('running')));
    await advance(box, 500);
    await r.rerender(view(running('looking', 'absent', T0 + 400)));
    expect(box.session.cameraMode).toBe('used');
    await r.rerender(view(feed('denied')));
    expect(box.session.cameraMode).toBe('used');
  });

  it('U8-FT-10: 見分けなし（running で結果が空）の間は、tick ごとに見分けなしを渡す。その間もネコの時間は増えない', async () => {
    const { box, view } = setup({ playCapMinutes: null, absentEndSeconds: 30 });
    const r = await render(view(feed('running')));
    await advance(box, 500);
    await r.rerender(view(running('looking', 'absent', T0 + 400)));
    await advance(box, 2_000);
    await r.rerender(view(feed('running', { observation: null })));
    await advance(box, 10_000);
    expect(box.session.notDetectingSince).not.toBeNull();
    expect(box.session.lookMode).toBe('not_detecting');
    expect(box.visibleOnly.at(-1)).toBeUndefined();
  });
});
