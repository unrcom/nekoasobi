import {
  catTouch,
  catWatchedMs,
  closeMenu,
  elapsedMs,
  endByOwner,
  humanWatchedMs,
  MENU_AUTO_CLOSE_MS,
  menuSecondsLeft,
  observeLook,
  openMenu,
  outcomeOf,
  playedMs,
  remainingIdleMs,
  startSession,
  tick,
  type LookObservation,
  type PlaySession,
} from '../../src/domain/playSession';

const S = 1000;
const T0 = 1_000_000;

/** 時刻 from から to まで、1秒ごとに tick する。 */
function runUntil(s: PlaySession, from: number, to: number): PlaySession {
  let state = s;
  for (let now = from; now <= to && state.phase !== 'ended'; now += S) state = tick(state, now);
  return state;
}

describe('played time (FR5.1)', () => {
  it('counts only from the first to the last cat touch, but records the start-to-end elapsed time (FR4.1 ループバック2)', () => {
    // 遊び画面が始まって10秒後に最初に触り、その5分後に最後に触り、30秒後に自動で終わった
    // （上限の既定5分と重なってしまうため、ここでは明示的に「上限なし」にする）
    let s = startSession(T0, 30, { maxDurationMinutes: null });
    s = catTouch(s, T0 + 10 * S);
    for (let t = T0 + 20 * S; t <= T0 + 310 * S; t += 10 * S) s = catTouch(tick(s, t), t);
    s = runUntil(s, T0 + 311 * S, T0 + 400 * S);

    expect(s.phase).toBe('ended');
    expect(s.endedAt).toBe(T0 + 340 * S);
    // 触った時間（最初〜最後のタッチ）は 300 秒のまま
    expect(playedMs(s)).toBe(300 * S);
    // ループバック2：記録・表示の大きい数字は、始めてから終わるまでの実時間（340 秒）にそろえる。
    // カメラを使っていないので cameraUsed: false、内訳（cat/human）は入れない（FR3.3）
    expect(outcomeOf(s)).toEqual({
      recorded: true,
      playedAt: new Date(T0 + 10 * S).toISOString(),
      durationMs: 340 * S,
      cameraUsed: false,
    });
  });
});

describe('auto end (FR4.1, FR4.3, FR4.4)', () => {
  it('ends 30 s after the last touch, but continues if touched at 29 s (FR4.1)', () => {
    let s = catTouch(startSession(T0, 30), T0 + S);
    s = tick(s, T0 + 30 * S); // 最後に触ってから29秒
    expect(s.phase).toBe('playing');
    s = catTouch(s, T0 + 30 * S);
    expect(tick(s, T0 + 59 * S).phase).toBe('playing');
    const ended = tick(s, T0 + 60 * S);
    expect(ended.phase).toBe('ended');
    expect(ended.endReason).toBe('idle');
  });

  it('ends an untouched session 30 s after start and does not record it (FR4.4)', () => {
    const s = startSession(T0, 30);
    expect(tick(s, T0 + 29 * S).phase).toBe('waiting');
    const ended = tick(s, T0 + 30 * S);
    expect(ended.phase).toBe('ended');
    expect(outcomeOf(ended)).toEqual({ recorded: false });
  });

  it('uses the configured number of seconds (FR4.2)', () => {
    const s = catTouch(startSession(T0, 120), T0);
    expect(tick(s, T0 + 119 * S).phase).toBe('playing');
    expect(tick(s, T0 + 120 * S).phase).toBe('ended');
  });

  it('has no upper time limit while the cat keeps touching, when the cap is set to "unlimited" (FR4.3, FR2.3)', () => {
    // v0.1 では上限が存在しなかった。v0.2 では、飼い主が「上限なし」を選んだときだけこの動きになる
    let s = startSession(T0, 30, { maxDurationMinutes: null });
    const threeHours = 3 * 60 * 60 * S;
    for (let t = T0; t <= T0 + threeHours; t += 20 * S) s = catTouch(tick(s, t), t);
    expect(s.phase).toBe('playing');
    expect(playedMs(s)).toBe(threeHours);
  });

  it('does not end while a finger is still on the screen', () => {
    const s = catTouch(startSession(T0, 30), T0);
    expect(tick(s, T0 + 45 * S, true).phase).toBe('playing');
  });

  it('rejects a non-positive idle time', () => {
    expect(() => startSession(T0, 0)).toThrow(RangeError);
  });

  it('rejects a non-positive duration cap, but accepts null ("unlimited")', () => {
    expect(() => startSession(T0, 30, { maxDurationMinutes: 0 })).toThrow(RangeError);
    expect(() => startSession(T0, 30, { maxDurationMinutes: -1 })).toThrow(RangeError);
    expect(startSession(T0, 30, { maxDurationMinutes: null }).maxDurationMs).toBeNull();
  });
});

describe('owner menu (FR3.2, FR4.5)', () => {
  it('keeps the end of played time at the last cat touch when the owner draws α later (FR4.5)', () => {
    let s = catTouch(startSession(T0, 30), T0);
    s = catTouch(s, T0 + 60 * S);
    s = openMenu(tick(s, T0 + 80 * S), T0 + 80 * S); // 最後に触ってから20秒後に「α」
    expect(s.phase).toBe('menu');
    expect(playedMs(s)).toBe(60 * S);
    expect(s.lastTouchAt).toBe(T0 + 60 * S);
  });

  it('never auto-ends while the menu is open, and restarts the countdown when it closes (FR4.5)', () => {
    let s = catTouch(startSession(T0, 30), T0);
    s = openMenu(s, T0 + 25 * S);
    // 最後のタッチから30秒（T0+30s）を過ぎても、メニューを開いている間は終わらない
    for (let t = T0 + 26 * S; t <= T0 + 34 * S; t += S) s = tick(s, t);
    expect(s.phase).toBe('menu');
    expect(remainingIdleMs(s, T0 + 34 * S)).toBeNull();

    s = closeMenu(s, T0 + 34 * S);
    expect(s.phase).toBe('playing');
    expect(tick(s, T0 + 63 * S).phase).toBe('playing');
    expect(tick(s, T0 + 64 * S).phase).toBe('ended');
  });

  it('counts cat touches behind the menu without resetting the 10 s auto-close (FR4.5)', () => {
    let s = openMenu(startSession(T0, 30), T0 + 5 * S); // まだ触られていない
    s = catTouch(s, T0 + 8 * S); // メニューの後ろで最初のタッチ
    s = catTouch(s, T0 + 12 * S);
    expect(s.phase).toBe('menu');
    expect(playedMs(s)).toBe(4 * S);
    expect(menuSecondsLeft(s, T0 + 12 * S)).toBe(3);

    s = tick(s, T0 + 5 * S + MENU_AUTO_CLOSE_MS);
    expect(s.phase).toBe('playing'); // 触られていたので遊び中に戻る
    expect(s.idleAnchorAt).toBe(T0 + 15 * S);
  });

  it('returns to waiting when the menu closes before any cat touch', () => {
    const s = tick(openMenu(startSession(T0, 30), T0 + S), T0 + S + MENU_AUTO_CLOSE_MS);
    expect(s.phase).toBe('waiting');
  });

  it('ends the session when the owner chooses to end (FR3.2)', () => {
    const touched = endByOwner(openMenu(catTouch(startSession(T0, 30), T0), T0 + S), T0 + 2 * S);
    expect(touched).toMatchObject({ phase: 'ended', endReason: 'owner' });
    expect(outcomeOf(touched).recorded).toBe(true);

    const untouched = endByOwner(openMenu(startSession(T0, 30), T0 + S), T0 + 2 * S);
    expect(outcomeOf(untouched)).toEqual({ recorded: false });
  });

  it('ignores touches and menu actions after the session ended', () => {
    const ended = tick(startSession(T0, 30), T0 + 30 * S);
    expect(catTouch(ended, T0 + 31 * S)).toBe(ended);
    expect(openMenu(ended, T0 + 31 * S)).toBe(ended);
  });
});

describe('camera-driven play (FR2, FR4.1〜FR4.5, FR4.7)', () => {
  const look = (cat: LookObservation['cat'], human: LookObservation['human']): LookObservation => ({ cat, human });

  it('does not end while the cat or the human is looking/visible, and keeps counting idle while absent (FR2.1, FR2.2)', () => {
    let s = startSession(T0, 30, { cameraEnabled: true });
    // ネコが「見ている」間は、30秒を超えても終わらない
    for (let t = T0; t <= T0 + 60 * S; t += 10 * S) s = tick(observeLook(s, t, look('looking', 'absent')), t);
    expect(s.phase).toBe('playing');
    // 誰もいなくなってから idleMs（30秒）たつと終わる（FR2.2）
    s = observeLook(s, T0 + 70 * S, null);
    s = tick(s, T0 + 70 * S);
    const ended = tick(s, T0 + 100 * S);
    expect(ended.phase).toBe('ended');
    expect(ended.endReason).toBe('idle');
  });

  it.each([
    {
      name: 'example 1: cat looking 0-10s, gap 10-40s (within grace), human looking 40-50s, then ends',
      run: (s: PlaySession) => {
        s = observeLook(s, T0, look('looking', 'absent'));
        s = observeLook(s, T0 + 10 * S, look('absent', 'absent'));
        s = observeLook(s, T0 + 40 * S, look('absent', 'looking'));
        s = observeLook(s, T0 + 50 * S, null);
        return endByOwner(s, T0 + 50 * S);
      },
      catMs: 40 * S,
      humanMs: 10 * S,
    },
    {
      name: 'example 2: gap interrupted by opening the menu drops that gap',
      run: (s: PlaySession) => {
        s = observeLook(s, T0, look('looking', 'absent'));
        s = observeLook(s, T0 + 10 * S, look('absent', 'absent'));
        s = openMenu(s, T0 + 15 * S);
        s = closeMenu(s, T0 + 25 * S);
        s = observeLook(s, T0 + 25 * S, look('looking', 'absent'));
        return endByOwner(s, T0 + 35 * S);
      },
      catMs: 20 * S,
      humanMs: 0,
    },
    {
      name: 'example 3: a gap longer than the grace period is not included',
      run: (s: PlaySession) => {
        s = observeLook(s, T0, look('looking', 'absent'));
        s = observeLook(s, T0 + 10 * S, look('absent', 'absent'));
        s = observeLook(s, T0 + 100 * S, look('looking', 'absent'));
        return endByOwner(s, T0 + 110 * S);
      },
      catMs: 20 * S,
      humanMs: 0,
    },
    {
      name: 'example 4: the final gap before the session ends is not counted',
      run: (s: PlaySession) => {
        s = observeLook(s, T0, look('looking', 'absent'));
        s = observeLook(s, T0 + 10 * S, null); // 見分けなし → 誰もいなくなって終わる
        return tick(s, T0 + 40 * S);
      },
      catMs: 10 * S,
      humanMs: 0,
    },
  ])('$name', ({ run, catMs, humanMs }) => {
    let s = startSession(T0, 30, { cameraEnabled: true, lookGraceSeconds: 60 });
    s = run(s);
    expect(s.phase).toBe('ended');
    expect(catWatchedMs(s)).toBe(catMs);
    expect(humanWatchedMs(s)).toBe(humanMs);
  });

  it('records a zero-duration session if the cat touched it at least once, even without any camera time (FR4.7, example 5)', () => {
    let s = startSession(T0, 30, { cameraEnabled: true });
    // カメラは使えるが、ネコ・人間とも映らなかった（見分けの結果は得られている＝カメラは使われた）
    s = observeLook(s, T0, look('absent', 'absent'));
    s = catTouch(s, T0);
    s = catTouch(s, T0 + S);
    s = catTouch(s, T0 + 2 * S);
    const ended = tick(s, T0 + 32 * S);
    const outcome = outcomeOf(ended);
    expect(outcome).toMatchObject({ recorded: true, catDurationMs: 0, humanDurationMs: 0 });
  });

  it('does not record a session with no touch and no camera time at all (FR4.7, example 6)', () => {
    const s = tick(startSession(T0, 30, { cameraEnabled: true }), T0 + 30 * S);
    expect(outcomeOf(s)).toEqual({ recorded: false });
  });

  it('counts the whole watched time, including a visible-only gap within the grace period (example 7)', () => {
    let s = startSession(T0, 30, { cameraEnabled: true, lookGraceSeconds: 60 });
    s = observeLook(s, T0, look('looking', 'absent'));
    s = observeLook(s, T0 + 10 * S, look('visible', 'absent'));
    s = observeLook(s, T0 + 40 * S, look('looking', 'absent'));
    s = endByOwner(s, T0 + 50 * S);
    expect(catWatchedMs(s)).toBe(50 * S);
  });

  it('counts only the cat when both the cat and the human are looking at the same time (FR4.2)', () => {
    let s = startSession(T0, 30, { cameraEnabled: true });
    s = observeLook(s, T0, look('looking', 'looking'));
    s = endByOwner(s, T0 + 10 * S);
    expect(catWatchedMs(s)).toBe(10 * S);
    expect(humanWatchedMs(s)).toBe(0);
  });

  it('ends exactly at the configured cap (30 min here), and defers to when the menu closes if it is open at that time (FR2.3)', () => {
    const CAP_MS = 30 * 60_000;
    // ネコが見続けている間、定期的に observeLook が呼ばれる想定（アイドル終了は起きない）
    let s = startSession(T0, 30, { cameraEnabled: true, maxDurationMinutes: 30 });
    for (let t = T0; t <= T0 + CAP_MS - S; t += 10 * S) s = tick(observeLook(s, t, look('looking', 'absent')), t);
    expect(s.phase).toBe('playing');
    const ended = tick(observeLook(s, T0 + CAP_MS, look('looking', 'absent')), T0 + CAP_MS);
    expect(ended.phase).toBe('ended');
    expect(ended.endReason).toBe('maxDuration');
    expect(outcomeOf(ended)).toMatchObject({ cappedAtMinutes: 30 });

    // メニューを開いたまま上限になったら、閉じた時点で終わる
    let withMenu = startSession(T0, 30, { cameraEnabled: true, maxDurationMinutes: 30 });
    for (let t = T0; t <= T0 + CAP_MS - S; t += 10 * S) withMenu = tick(observeLook(withMenu, t, look('looking', 'absent')), t);
    withMenu = openMenu(withMenu, T0 + CAP_MS - S);
    const stillInMenuPastLimit = tick(withMenu, T0 + CAP_MS + 5 * S);
    expect(stillInMenuPastLimit.phase).toBe('menu'); // tick は menu 分岐が先なので、ここでは終わらない
    const closed = closeMenu(stillInMenuPastLimit, T0 + CAP_MS + 5 * S);
    expect(closed.phase).toBe('ended');
    expect(closed.endReason).toBe('maxDuration');
  });

  it('applies the configured cap even without the camera (ループバック1：以前は上限がなかった動きの変更)', () => {
    // カメラを使わない遊び（cameraEnabled 既定の false）でも、設定の上限（ここでは2分）で終わる
    let s = startSession(T0, 9999, { maxDurationMinutes: 2 });
    s = catTouch(s, T0);
    s = tick(s, T0 + 60 * S);
    expect(s.phase).toBe('playing'); // まだ上限前
    const ended = tick(s, T0 + 120 * S);
    expect(ended.phase).toBe('ended');
    expect(ended.endReason).toBe('maxDuration');
    expect(outcomeOf(ended)).toMatchObject({ cappedAtMinutes: 2 });
  });

  it('never ends on its own when the cap is "unlimited" (null), at the 120-minute boundary (FR2.3)', () => {
    // 「上限なし」（null）は、いくら経っても maxDuration では終わらない。指を触れたままにして、
    // idle（自動で終わるまで）で終わらないようにし、上限だけを確かめる
    let s = startSession(T0, 30, { maxDurationMinutes: null });
    s = catTouch(s, T0);
    const past120Minutes = 121 * 60 * S;
    s = tick(s, T0 + past120Minutes, true);
    expect(s.phase).toBe('playing');
    expect(s.maxDurationMs).toBeNull();
  });
});

describe('start-to-end elapsed time in the outcome (FR4.1, FR9.1, ループバック2)', () => {
  const look = (cat: LookObservation['cat'], human: LookObservation['human']): LookObservation => ({ cat, human });

  it('records the start-to-end elapsed time and the cat/human breakdown for a camera session', () => {
    // 開始から 50 秒後に飼い主が終える。ネコ 40 秒・人間 10 秒（内訳）。大きい数字は開始→終了の 50 秒
    let s = startSession(T0, 30, { cameraEnabled: true, lookGraceSeconds: 60 });
    s = observeLook(s, T0, look('looking', 'absent'));
    s = observeLook(s, T0 + 40 * S, look('absent', 'looking'));
    s = endByOwner(s, T0 + 50 * S);
    const outcome = outcomeOf(s);
    expect(outcome).toEqual({
      recorded: true,
      playedAt: new Date(T0).toISOString(),
      durationMs: 50 * S, // 始めてから終わるまで
      cameraUsed: true,
      catDurationMs: 40 * S,
      humanDurationMs: 10 * S,
    });
  });

  it('reports elapsed exactly equal to the cap when the session ends at the duration limit (camera on)', () => {
    const CAP_MS = 60_000; // 1 分
    let s = startSession(T0, 30, { cameraEnabled: true, maxDurationMinutes: 1 });
    for (let t = T0; t <= T0 + CAP_MS - S; t += 10 * S) s = tick(observeLook(s, t, look('looking', 'absent')), t);
    const ended = tick(observeLook(s, T0 + CAP_MS, look('looking', 'absent')), T0 + CAP_MS);
    expect(ended.endReason).toBe('maxDuration');
    const outcome = outcomeOf(ended);
    // 大きい数字（durationMs）は上限ちょうど（60 秒）。cappedAtMinutes も入る
    expect(outcome).toMatchObject({ recorded: true, durationMs: CAP_MS, cameraUsed: true, cappedAtMinutes: 1 });
  });

  it('reports elapsed exactly equal to the cap for a camera-off session, with cameraUsed false', () => {
    const CAP_MS = 3 * 60_000; // 3 分
    let s = startSession(T0, 9999, { maxDurationMinutes: 3 });
    s = catTouch(s, T0 + 5 * S); // 開始 5 秒後に最初のタッチ
    const ended = tick(s, T0 + CAP_MS);
    expect(ended.endReason).toBe('maxDuration');
    const outcome = outcomeOf(ended);
    // 大きい数字は開始→終了＝上限ちょうど（180 秒）。カメラなしなので内訳は入れず cameraUsed: false
    expect(outcome).toEqual({
      recorded: true,
      playedAt: new Date(T0 + 5 * S).toISOString(),
      durationMs: CAP_MS,
      cameraUsed: false,
      cappedAtMinutes: 3,
    });
  });

  it('does not record a camera-off session that was never touched, even though elapsed > 0 (FR4.7)', () => {
    // カメラなしで一度も触らずに終わった遊びは、elapsed が 0 より大きくても記録しない
    const s = tick(startSession(T0, 30), T0 + 30 * S);
    expect(elapsedMs(s)).toBeGreaterThan(0);
    expect(outcomeOf(s)).toEqual({ recorded: false });
  });

  it('elapsedMs is 0 before the session ends', () => {
    const s = catTouch(startSession(T0, 30), T0 + 5 * S);
    expect(elapsedMs(s)).toBe(0);
  });
});
