/**
 * LC3 PauseWatcher（U8。`src/play/PauseWatcher.tsx`）と LC4 の許可の頼みの時刻：実機の順の AppState（U8-UT-13 の (1)〜(9)・U8-FT-07・U8-FT-08）。
 * 遊びの状態は本物の `playSession.ts`、AppState・LookFeed・時計は偽物。後ろにいる間の時間は、タイマーを進めず時計だけ進める
 * （Android は後ろにいる間タイマーが止まる）。`finish` は、`update` が遊びの終わりに呼ぶものを数えて確かめる。
 * 本物の OS が後ろに回ったアプリを止めること・本物の許可のダイアログは、この偽物では確かめられない（Build and Test）。
 *
 * 0.3.1（B-10）：iPad・iPhone で `onAway`（仮の記録を置く頼み）がある形は、いちばん下の `B-10:` の describe。
 * `onAway` を渡さない形（上の U8-UT-13 の (9)・U8-FT-07 など）は、「その場で終える」今までの道（Android の通常の後ろ・前の形）の確かめとして残す。
 * 本物の画面（`app/play.tsx`）は、いつも `onAway` を渡す。
 */
import { act, render } from '@testing-library/react-native';
import React from 'react';
import { AppState } from 'react-native';

import { catTouch, endByOwner, openMenu, outcomeOf, startSession, tick, type PlaySession } from '../../src/domain/playSession';
import { BACKGROUND_RESUME_WINDOW_MS, createPauseState } from '../../src/play/askingNow';
import { PauseWatcher } from '../../src/play/PauseWatcher';
import { PlayLookBridge } from '../../src/play/PlayLookBridge';
import { createLogSink } from '../../src/shell/logSink';
import type { LookFeed } from '../../src/domain/lookSession';
import { createU8AppState, type DeviceKind } from '../helpers/u8/fakeAppState';
import { feed, running } from '../helpers/u8/fakeLookFeed';

const T0 = 1_700_000_000_000;

function rig(
  os: DeviceKind,
  prefs: { playCapMinutes: number | null; absentEndSeconds: number } = { playCapMinutes: null, absentEndSeconds: 30 },
  onAway?: (endedAtAway: PlaySession) => void,
) {
  const appState = createU8AppState();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(appState.addEventListener as never);
  const box = { session: startSession(T0, prefs), clock: T0, finishes: 0 };
  const pause = createPauseState();
  const update = (next: (s: PlaySession) => PlaySession) => {
    const prev = box.session;
    box.session = next(prev);
    if (prev.phase !== 'ended' && box.session.phase === 'ended') box.finishes += 1;
  };
  const log = createLogSink(() => undefined);
  const controls = { requestPermission: () => undefined };
  const view = (look: LookFeed) => (
    <>
      <PauseWatcher platform={os} pause={pause} getSession={() => box.session} update={update} onAway={onAway} now={() => box.clock} />
      <PlayLookBridge
        look={look}
        controls={controls}
        startedAt={T0}
        update={update}
        onCatVisibleOnlyChange={() => undefined}
        logSink={log}
        pause={pause}
        now={() => box.clock}
      />
    </>
  );
  const touch = () => update((s) => catTouch(s, box.clock));
  /** 前にいる間：時計とタイマーを進める */
  const play = async (ms: number) => {
    box.clock += ms;
    await act(async () => {
      jest.advanceTimersByTime(ms);
    });
  };
  /** 後ろにいる間：時計だけ進める（タイマーは止まっている） */
  const away = (ms: number) => {
    box.clock += ms;
  };
  const send = (fn: () => void) => act(async () => fn());
  return { appState, box, pause, view, touch, play, away, send, os };
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(T0);
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('U8-UT-13: Android・許可を聞く間（実機の順 background → active → 答え）', () => {
  it('U8-UT-13: (1) requestPermission を呼んだ直後（status が asking になる前）に background → 終わらず、戻ると後ろにいた長さぶん時刻がずれる', async () => {
    const r = rig('android');
    const v = await render(r.view(feed('checking')));
    await r.play(500);
    await r.send(() => r.appState.goBackground('android'));
    expect(r.box.session.phase).not.toBe('ended');
    expect(r.box.finishes).toBe(0);
    expect(r.pause.pausedAt).toBe(T0 + 500);
    r.away(4_000);
    await r.send(() => r.appState.comeBack('android'));
    await v.rerender(r.view(feed('asking')));
    expect(r.pause.pausedAt).toBeNull();
    expect(r.box.session.startedAt).toBe(T0 + 4_000);
    expect(r.box.finishes).toBe(0);
  });

  it.each([
    ['許可', feed('running')],
    ['今回のみ', feed('running')],
    ['断る', feed('denied')],
  ])('U8-UT-13: (2) asking で background、3 秒後に active、そのあと答え（%s）→ 終わらず、3 秒ずれる', async (_name, answer) => {
    const r = rig('android');
    const v = await render(r.view(feed('asking')));
    await r.play(1_000);
    await r.send(() => r.appState.goBackground('android'));
    r.away(3_000);
    await r.send(() => r.appState.comeBack('android'));
    await v.rerender(r.view(answer));
    expect(r.box.finishes).toBe(0);
    expect(r.box.session.phase).not.toBe('ended');
    expect(r.box.session.startedAt).toBe(T0 + 3_000);
    if (answer.status === 'denied') expect(r.box.session.cameraMode).toBe('denied');
  });

  it('U8-UT-13: (3) asking で background、30 分後に active → 終わらず、遊んだ時間（durationMs）に 30 分が入らない', async () => {
    const r = rig('android');
    await render(r.view(feed('asking')));
    await r.play(1_000);
    r.touch();
    await r.send(() => r.appState.goBackground('android'));
    r.away(30 * 60_000);
    await r.send(() => r.appState.comeBack('android'));
    expect(r.box.finishes).toBe(0);
    await r.play(5_000);
    r.touch();
    const ended = endByOwner(r.box.session, r.box.clock);
    const outcome = outcomeOf(ended);
    expect(outcome.recorded && outcome.durationMs).toBe(6_000);
  });

  it('U8-UT-13: (4) 上限 1 分で、20 秒遊び、ダイアログのままホームに 50 秒、戻って続ける → durationMs = 60 秒（上限どおり）・実際の始めからは 110 秒', async () => {
    const r = rig('android', { playCapMinutes: 1, absentEndSeconds: 30 });
    const v = await render(r.view(feed('asking')));
    await r.play(20_000);
    r.touch();
    await r.send(() => r.appState.goBackground('android'));
    r.away(50_000);
    await r.send(() => r.appState.comeBack('android'));
    await v.rerender(r.view(feed('running')));
    expect(r.box.finishes).toBe(0);
    // 戻ってから 40 秒（合わせて 60 秒遊んだ）で上限
    await r.play(39_000);
    expect(r.box.session.phase).not.toBe('ended');
    await r.play(1_000);
    r.box.session = tick(r.box.session, r.box.clock);
    expect(r.box.session.phase).toBe('ended');
    expect(r.box.session.endReason).toBe('playCap');
    const outcome = outcomeOf(r.box.session);
    expect(outcome.recorded && outcome.durationMs).toBe(60_000);
    expect(r.box.session.endedAt! - T0).toBe(110_000);
  });

  it('U8-UT-13: (5) 答えて前に戻ったあと、すぐ background（status は running）→ その時刻で background として終わる', async () => {
    const r = rig('android');
    const v = await render(r.view(feed('asking')));
    await r.play(1_000);
    await r.send(() => r.appState.goBackground('android'));
    r.away(2_000);
    await r.send(() => r.appState.comeBack('android'));
    await v.rerender(r.view(feed('running')));
    await r.play(100);
    await r.send(() => r.appState.goBackground('android'));
    expect(r.box.session.phase).toBe('ended');
    expect(r.box.session.endReason).toBe('background');
    expect(r.box.session.endedAt).toBe(r.box.clock);
    expect(r.box.finishes).toBe(1);
  });

  it('U8-UT-13: (6) 頼んで 3.1 秒後に、status がまだ ready のまま background → background として終わる（asking の隙間を過ぎた）', async () => {
    const r = rig('android');
    await render(r.view(feed('ready')));
    await r.play(3_100);
    await r.send(() => r.appState.goBackground('android'));
    expect(r.box.session.endReason).toBe('background');
    expect(r.box.finishes).toBe(1);
  });

  it('U8-UT-13: (6) 頼んで 2.9 秒後で status がまだ ready なら、まだ聞いている間として終えない', async () => {
    const r = rig('android');
    await render(r.view(feed('ready')));
    await r.play(2_900);
    await r.send(() => r.appState.goBackground('android'));
    expect(r.box.finishes).toBe(0);
    expect(r.pause.pausedAt).not.toBeNull();
  });

  it('U8-UT-13: (7) 答えが先の順（偽物の順：background → 答え → active）でも、終わらず、ずれて続く', async () => {
    const r = rig('android');
    const v = await render(r.view(feed('asking')));
    await r.play(1_000);
    await r.send(() => r.appState.goBackground('android'));
    r.away(2_000);
    await v.rerender(r.view(feed('running')));
    expect(r.box.finishes).toBe(0);
    await r.send(() => r.appState.comeBack('android'));
    expect(r.box.finishes).toBe(0);
    expect(r.box.session.startedAt).toBe(T0 + 2_000);
  });

  it('U8-UT-13: (8) inactive は何もしない（終えない・pausedAt も残さない）', async () => {
    const r = rig('android');
    await render(r.view(feed('running')));
    await r.play(1_000);
    await r.send(() => r.appState.emit('inactive'));
    expect(r.box.finishes).toBe(0);
    expect(r.pause.pausedAt).toBeNull();
    expect(r.box.session.startedAt).toBe(T0);
  });
});

describe('U8-UT-13: (9) iPhone・iPad は asking でも background で終える', () => {
  it('U8-UT-13: (9) asking のまま inactive → background → その時刻で background として終わる', async () => {
    const r = rig('ios');
    await render(r.view(feed('asking')));
    await r.play(2_000);
    await r.send(() => r.appState.goBackground('ios'));
    expect(r.box.session.endReason).toBe('background');
    expect(r.box.session.endedAt).toBe(r.box.clock);
    expect(r.box.finishes).toBe(1);
  });
});

describe('U8-FT-07: 後ろに回った（WF7）', () => {
  it('U8-FT-07: 遊び中に background → その時刻で終わり、finish は 1 回。終わったあとの background・active は何もしない', async () => {
    const r = rig('ios');
    await render(r.view(running('looking', 'absent', T0 + 1)));
    await r.play(5_000);
    await r.send(() => r.appState.goBackground('ios'));
    expect(r.box.session.endReason).toBe('background');
    expect(r.box.finishes).toBe(1);
    await r.send(() => r.appState.goBackground('ios'));
    await r.send(() => r.appState.comeBack('ios'));
    expect(r.box.finishes).toBe(1);
  });

  it('U8-FT-07: 後ろに回る前に上限の時刻を過ぎていたら、playCap で「遊び始め ＋ 上限」に終わる', async () => {
    const r = rig('ios', { playCapMinutes: 1, absentEndSeconds: 30 });
    await render(r.view(feed('running')));
    await r.play(10_000);
    r.away(100_000); // tick が来ないまま 110 秒
    await r.send(() => r.appState.goBackground('ios'));
    expect(r.box.session.endReason).toBe('playCap');
    expect(r.box.session.endedAt).toBe(T0 + 60_000);
  });

  it('U8-FT-07: メニューを開いたまま後ろに回っても background で終わる。inactive だけでは終わらない', async () => {
    const r = rig('ios');
    await render(r.view(feed('running')));
    await r.play(1_000);
    r.box.session = openMenu(r.box.session, r.box.clock);
    await r.send(() => r.appState.emit('inactive'));
    expect(r.box.finishes).toBe(0);
    await r.send(() => r.appState.emit('background'));
    expect(r.box.session.endReason).toBe('background');
  });
});

describe('U8-FT-08: Android の許可（D11 を SD4 が置きかえた形。1 秒の枝はない）', () => {
  it('U8-FT-08: 答えから 1 秒を超えて active でも終えない（ずらして続ける）', async () => {
    const r = rig('android');
    const v = await render(r.view(feed('asking')));
    await r.play(1_000);
    await r.send(() => r.appState.goBackground('android'));
    r.away(500);
    await v.rerender(r.view(feed('denied'))); // 答え
    r.away(5_000); // 答えから 1 秒を超えて後ろにいた
    await r.send(() => r.appState.comeBack('android'));
    expect(r.box.finishes).toBe(0);
    expect(r.box.session.startedAt).toBe(T0 + 5_500);
    expect(r.box.session.cameraMode).toBe('denied');
  });

  it('U8-FT-08: 上限を過ぎて戻ると、次の tick が playCap で「ずらした始め ＋ 上限」に終える', async () => {
    const r = rig('android', { playCapMinutes: 1, absentEndSeconds: 30 });
    await render(r.view(feed('asking')));
    await r.play(50_000);
    await r.send(() => r.appState.goBackground('android'));
    r.away(120_000);
    await r.send(() => r.appState.comeBack('android'));
    expect(r.box.finishes).toBe(0);
    await r.play(10_000);
    r.box.session = tick(r.box.session, r.box.clock);
    expect(r.box.session.endReason).toBe('playCap');
    expect(r.box.session.endedAt).toBe(T0 + 120_000 + 60_000);
  });

  it('購読は、外れるときに remove される', async () => {
    const r = rig('android');
    const v = await render(r.view(feed('running')));
    expect(r.appState.listenerCount()).toBe(1);
    await v.unmount();
    expect(r.appState.listenerCount()).toBe(0);
  });
});

describe('B-10: iPad・iPhone で後ろに回ったとき、終えずに止めて、仮の記録を置く（onAway あり。AC1.4.1・AC1.4.2）', () => {
  const N = BACKGROUND_RESUME_WINDOW_MS;

  it('B-10: 待ち時間は 180 秒（人間の決め）', () => {
    expect(N).toBe(180_000);
  });

  it('B-10: background で、遊びを終えず、同じ呼び出しの中で onAway を 1 回（その時刻で区切った遊び）。pausedAt・pausedKind が残る', async () => {
    const away = jest.fn();
    const r = rig('ios', undefined, away);
    await render(r.view(feed('running')));
    await r.play(1_000);
    r.touch();
    let calledInside = -1;
    await r.send(() => {
      r.appState.goBackground('ios');
      calledInside = away.mock.calls.length; // タイマーも約束の解決も進めていない、同じ呼び出しの中
    });
    expect(calledInside).toBe(1);
    expect(r.box.finishes).toBe(0);
    expect(r.box.session.phase).not.toBe('ended');
    expect(r.pause.pausedAt).toBe(T0 + 1_000);
    expect(r.pause.pausedKind).toBe('away');
    const passed = away.mock.calls[0][0] as PlaySession;
    expect(passed.phase).toBe('ended');
    expect(passed.endReason).toBe('background');
    expect(passed.endedAt).toBe(T0 + 1_000);
  });

  it('B-10: inactive だけでは、何もしない。inactive → active も何もしない（onAway なし・pausedAt なし）', async () => {
    const away = jest.fn();
    const r = rig('ios', undefined, away);
    await render(r.view(feed('running')));
    await r.play(1_000);
    await r.send(() => r.appState.emit('inactive'));
    await r.send(() => r.appState.emit('active'));
    expect(away).not.toHaveBeenCalled();
    expect(r.pause.pausedAt).toBeNull();
    expect(r.box.finishes).toBe(0);
    expect(r.box.session.startedAt).toBe(T0);
  });

  it('B-10: 180 秒以内に active：終えず、後ろにいた長さぶん、遊びの時刻をずらして続ける。pausedAt・pausedKind は消える', async () => {
    const away = jest.fn();
    const r = rig('ios', undefined, away);
    await render(r.view(feed('running')));
    await r.play(1_000);
    r.touch();
    await r.send(() => r.appState.goBackground('ios'));
    r.away(100_000);
    await r.send(() => r.appState.comeBack('ios'));
    expect(r.box.finishes).toBe(0);
    expect(r.box.session.phase).not.toBe('ended');
    expect(r.box.session.startedAt).toBe(T0 + 100_000); // 後ろにいた 100 秒は、遊んだ時間に入らない
    expect(r.pause.pausedAt).toBeNull();
    expect(r.pause.pausedKind).toBeNull();
    expect(away).toHaveBeenCalledTimes(1);
  });

  it('B-10: ちょうど 180 秒で active：続く（180 秒「以内」）。180 秒と 1 ミリ秒では、続かない', async () => {
    const edge = rig('ios', undefined, jest.fn());
    await render(edge.view(feed('running')));
    await edge.play(1_000);
    edge.touch();
    await edge.send(() => edge.appState.goBackground('ios'));
    edge.away(N);
    await edge.send(() => edge.appState.comeBack('ios'));
    expect(edge.box.finishes).toBe(0);
    expect(edge.box.session.startedAt).toBe(T0 + N);
  });

  it('B-10: 180 秒を超えて active：後ろに回った時刻で終える（background）。終わるのは 1 回。後ろにいた間は入らない', async () => {
    const away = jest.fn();
    const r = rig('ios', undefined, away);
    await render(r.view(feed('running')));
    await r.play(1_000);
    r.touch();
    await r.send(() => r.appState.goBackground('ios'));
    r.away(N + 1);
    await r.send(() => r.appState.comeBack('ios'));
    expect(r.box.finishes).toBe(1);
    expect(r.box.session.endReason).toBe('background');
    expect(r.box.session.endedAt).toBe(T0 + 1_000); // 後ろに回った時刻（戻った時刻ではない）
    const outcome = outcomeOf(r.box.session);
    expect(outcome.recorded && outcome.durationMs).toBe(1_000);
    expect(r.pause.pausedAt).toBeNull();
  });

  it('B-10: background のまま（active が来ない）：終わらず、仮が 1 回置かれたまま。時計が進んでも、遊びは終わらない', async () => {
    const away = jest.fn();
    const r = rig('ios', undefined, away);
    await render(r.view(feed('running')));
    await r.play(1_000);
    r.touch();
    await r.send(() => r.appState.goBackground('ios'));
    r.away(10 * 60_000);
    await r.send(() => jest.advanceTimersByTime(10 * 60_000));
    expect(away).toHaveBeenCalledTimes(1);
    expect(r.box.finishes).toBe(0);
    expect(r.pause.pausedAt).toBe(T0 + 1_000);
  });

  it('B-10: background が続けて来ても、仮は 1 回。active と background を短い間隔で繰り返すと、そのたびに仮を置き直す（終わらない）', async () => {
    const away = jest.fn();
    const r = rig('ios', undefined, away);
    await render(r.view(feed('running')));
    await r.play(1_000);
    r.touch();
    await r.send(() => {
      r.appState.emit('inactive');
      r.appState.emit('background');
      r.appState.emit('background'); // 続けて来ても（止めている間は）無視
    });
    expect(away).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i += 1) {
      r.away(2_000);
      await r.send(() => r.appState.emit('active'));
      await r.play(500);
      await r.send(() => r.appState.goBackground('ios'));
    }
    expect(away).toHaveBeenCalledTimes(4); // 最初の 1 回＋戻って、また後ろに回った 3 回
    expect(r.box.finishes).toBe(0);
    expect(r.pause.pausedKind).toBe('away');
  });

  it('B-10: 上限をすでに過ぎていたときは、仮にせず、その上限のわけで、その場で終える', async () => {
    const away = jest.fn();
    const r = rig('ios', { playCapMinutes: 1, absentEndSeconds: 30 }, away);
    await render(r.view(feed('running')));
    await r.play(10_000);
    r.away(100_000); // tick が来ないまま 110 秒
    await r.send(() => r.appState.goBackground('ios'));
    expect(away).not.toHaveBeenCalled();
    expect(r.box.session.endReason).toBe('playCap');
    expect(r.box.session.endedAt).toBe(T0 + 60_000);
    expect(r.box.finishes).toBe(1);
  });

  it('B-10: 飼い主メニューを開いたまま後ろに回っても、止めて仮を置く。戻ると、メニューを開いた時刻も、後ろにいた長さぶんずれる', async () => {
    const away = jest.fn();
    const r = rig('ios', undefined, away);
    await render(r.view(feed('running')));
    await r.play(1_000);
    r.touch();
    r.box.session = openMenu(r.box.session, r.box.clock);
    const openedAt = r.box.session.menuOpenedAt as number;
    await r.send(() => r.appState.goBackground('ios'));
    expect(away).toHaveBeenCalledTimes(1);
    expect(r.box.finishes).toBe(0);
    r.away(60_000);
    await r.send(() => r.appState.comeBack('ios'));
    expect(r.box.session.phase).toBe('menu');
    expect(r.box.session.menuOpenedAt).toBe(openedAt + 60_000);
  });

  it('B-10: onAway が投げても、止めて待つ（遊びは終わらない・pausedAt は残る）', async () => {
    const away = jest.fn(() => {
      throw new Error('draft-threw');
    });
    const r = rig('ios', undefined, away);
    await render(r.view(feed('running')));
    await r.play(1_000);
    r.touch();
    await r.send(() => r.appState.goBackground('ios'));
    expect(away).toHaveBeenCalledTimes(1);
    expect(r.box.finishes).toBe(0);
    expect(r.pause.pausedKind).toBe('away');
  });

  it('B-10: Android は変わらない：通常の後ろは、onAway を使わず、その場で終える。許可を聞く間は終えず、180 秒を超えて戻っても続く（pausedKind は asking）', async () => {
    const away = jest.fn();
    const normal = rig('android', undefined, away);
    await render(normal.view(feed('running')));
    await normal.play(1_000);
    await normal.send(() => normal.appState.goBackground('android'));
    expect(away).not.toHaveBeenCalled();
    expect(normal.box.session.endReason).toBe('background');
    expect(normal.box.finishes).toBe(1);
  });

  it('B-10: Android・許可を聞く間：後ろにいた長さが 180 秒を超えても終えず、ずらして続ける（今までどおり。asking は長さで分けない）', async () => {
    const away = jest.fn();
    const r = rig('android', undefined, away);
    await render(r.view(feed('asking')));
    await r.play(1_000);
    await r.send(() => r.appState.goBackground('android'));
    expect(r.pause.pausedKind).toBe('asking');
    r.away(N * 3);
    await r.send(() => r.appState.comeBack('android'));
    expect(away).not.toHaveBeenCalled();
    expect(r.box.finishes).toBe(0);
    expect(r.box.session.startedAt).toBe(T0 + N * 3);
  });

  it('B-10: 触っていなくて 10 秒より短い遊び（記録にならない）でも、止めて待つ。180 秒以内に戻れば続き、超えれば background で終わる', async () => {
    const away = jest.fn();
    const r = rig('ios', undefined, away);
    await render(r.view(feed('running')));
    await r.play(1_000);
    await r.send(() => r.appState.goBackground('ios'));
    expect(r.box.finishes).toBe(0);
    r.away(N + 1);
    await r.send(() => r.appState.comeBack('ios'));
    expect(r.box.finishes).toBe(1);
    expect(outcomeOf(r.box.session).recorded).toBe(false);
    expect(outcomeOf(away.mock.calls[0][0] as PlaySession).recorded).toBe(false); // 仮にする側（onAway に渡る区切った遊び）も、同じ答え
  });

  it('B-75: 触っていなくても 10 秒以上の遊びは、止めて待つ。onAway に渡る区切った遊びも、超えて戻って終わった遊びも、記録になる（同じ決め）。10 秒より短いと、どちらもならない', async () => {
    const away = jest.fn();
    const r = rig('ios', undefined, away);
    await render(r.view(feed('running')));
    await r.play(20_000); // 触らない・見分けの結果も来ない（running だけ。カメラの結果は受け取らない）
    await r.send(() => r.appState.goBackground('ios'));
    expect(away).toHaveBeenCalledTimes(1);
    const passed = away.mock.calls[0][0] as PlaySession;
    expect(passed.firstTouchAt).toBeNull();
    expect(outcomeOf(passed)).toMatchObject({ recorded: true, durationMs: 20_000, cameraUsed: false, catDurationMs: 0, humanDurationMs: 0 });
    expect(r.box.finishes).toBe(0);
    r.away(N + 1);
    await r.send(() => r.appState.comeBack('ios'));
    expect(r.box.finishes).toBe(1);
    expect(outcomeOf(r.box.session)).toMatchObject({ recorded: true, durationMs: 20_000 });

    const short = rig('ios', undefined, jest.fn());
    await render(short.view(feed('running')));
    await short.play(9_000);
    await short.send(() => short.appState.goBackground('ios'));
    expect(outcomeOf(short.box.session).recorded).toBe(false);
    short.away(N + 1);
    await short.send(() => short.appState.comeBack('ios'));
    expect(outcomeOf(short.box.session).recorded).toBe(false);
  });
});
