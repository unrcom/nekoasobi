/**
 * PlaySession（U8。`src/domain/playSession.ts`）：機能の仕様 2.1・WF2〜WF5・WF7・8 章の表（U8-FT-01〜U8-FT-11）・SD4（U8-UT-14）・
 * PD4（U8-PT-03・U8-PT-04）。純粋な関数なので、時刻は引数で渡す（偽のタイマーも要らない）。
 *
 * 前の版（v0.2）のテストのうち、**消したもの**と**置きかえた先**（`code-summary.md` の 3.5 にも書いた）：
 *  - 「30 秒触らないと終わる」「29 秒で触れば続く」「触られないまま 30 秒で終わる」「選んだ秒数（idleSeconds）」「idle の秒数が正でないと投げる」
 *    → 触らない時間では終わらない（FR7.5）ので消した。置きかえ：U8-FT-01（見分けていないときの終わり方）・U8-FT-02（見分けているとき）
 *  - 「途切れの長さ（lookGraceSeconds）を選べる」系（表のテスト 3 本）→ 途切れは 5 秒で選べない（FR7.3）ので消した。置きかえ：U8-FT-04（5 秒の途切れ）
 *  - 「別の対象が戻っても前の対象に入れる」→ FR7.4 のとおり入れない（D10）ので、U8-FT-04 の逆の向きに書きかえた
 *  - 「maxDuration」の名前 → `playCap`。「idle」→ 消えた。`cameraEnabled`・`remainingIdleMs`・`maxDurationMs`・`idleAnchorAt` → 消えた
 *  - 残したもの（新しい名前に合わせて）：飼い主メニューの動き・上限ちょうどで終わる・上限なしの 120 分・記録の値・`elapsedMs`
 */
import {
  catTouch,
  catWatchedMs,
  closeMenu,
  elapsedAtMenuMs,
  elapsedMs,
  endByBackground,
  endByOwner,
  GAP_MS,
  humanWatchedMs,
  MENU_AUTO_CLOSE_MS,
  menuSecondsLeft,
  MIN_UNTOUCHED_RECORD_MS,
  noteCameraStatus,
  NO_CAMERA_LIMIT_MS,
  observeLook,
  openMenu,
  outcomeOf,
  shiftAfterPause,
  startSession,
  tick,
  type LookObservation,
  type PlayPrefs,
  type PlaySession,
} from '../../src/domain/playSession';

const S = 1000;
const MIN = 60 * S;
const T0 = 1_000_000;

const PREFS: PlayPrefs = { playCapMinutes: 5, absentEndSeconds: 30 };
const begin = (over: Partial<PlayPrefs> = {}): PlaySession => startSession(T0, { ...PREFS, ...over });
const look = (cat: LookObservation['cat'], human: LookObservation['human'] = 'absent'): LookObservation => ({ cat, human });
const seen = (s: PlaySession, at: number, cat: LookObservation['cat'], human: LookObservation['human'] = 'absent') => observeLook(s, at, look(cat, human));

describe('startSession', () => {
  it('U8-FT-01: 初めの状態：waiting・見分けていない・カメラは not_used・上限と absentEnd を受け取る', () => {
    const s = begin();
    expect(s).toMatchObject({
      phase: 'waiting',
      startedAt: T0,
      playCapMs: 5 * MIN,
      absentEndMs: 30 * S,
      lookMode: 'not_detecting',
      notDetectingSince: T0,
      absenceAnchorAt: T0,
      cameraMode: 'not_used',
      noDetectAfterLimit: false,
      endedAt: null,
      endReason: null,
    });
    expect(startSession(T0, { playCapMinutes: null, absentEndSeconds: 30 }).playCapMs).toBeNull();
  });

  it('U8-FT-01: 上限が正の数でも null（上限なし）でもなければ投げる。absentEnd が正でなければ投げる', () => {
    expect(() => begin({ playCapMinutes: 0 })).toThrow(RangeError);
    expect(() => begin({ playCapMinutes: -1 })).toThrow(RangeError);
    expect(() => begin({ playCapMinutes: Number.NaN })).toThrow(RangeError);
    expect(() => begin({ absentEndSeconds: 0 })).toThrow(RangeError);
    expect(() => begin({ absentEndSeconds: Number.POSITIVE_INFINITY })).toThrow(RangeError);
    expect(() => begin({ playCapMinutes: null })).not.toThrow();
  });
});

describe('U8-FT-01: 見分けていないときの終わり方（WF2。画面に触らない時間では終わらない。FR7.5）', () => {
  it('U8-FT-01: 上限 5 分：5 分ちょうどの tick で終わる（playCap）。4 分 59 秒では終わらない', () => {
    const s = begin();
    expect(tick(s, T0 + 5 * MIN - S).phase).toBe('waiting');
    const ended = tick(s, T0 + 5 * MIN);
    expect(ended).toMatchObject({ phase: 'ended', endReason: 'playCap', endedAt: T0 + 5 * MIN });
  });

  it('U8-FT-01: 触らなくても・30 秒たっても終わらない（上限まで続く）。触っても上限で終わる', () => {
    let s = begin();
    for (let t = T0; t < T0 + 5 * MIN; t += 10 * S) s = tick(s, t);
    expect(s.phase).toBe('waiting'); // 一度も触らなくても、上限の前に終わらない
    s = catTouch(s, T0 + 10 * S);
    expect(tick(s, T0 + 4 * MIN).phase).toBe('playing'); // 最後に触ってから何分たっても、画面に触らない時間では終わらない
    expect(tick(s, T0 + 5 * MIN).endReason).toBe('playCap');
  });

  it('U8-FT-01: 上限なし：120 分ちょうどで終わる（noCameraLimit）。119 分 59 秒では終わらない', () => {
    const s = begin({ playCapMinutes: null });
    expect(tick(s, T0 + 120 * MIN - S).phase).toBe('waiting');
    expect(tick(s, T0 + 120 * MIN)).toMatchObject({ phase: 'ended', endReason: 'noCameraLimit', endedAt: T0 + NO_CAMERA_LIMIT_MS });
  });

  it('U8-FT-01: 指が画面に触れたままなら、上限を過ぎても終わらない。離した次の tick で終わる', () => {
    const s = begin();
    expect(tick(s, T0 + 6 * MIN, true).phase).toBe('waiting');
    expect(tick(s, T0 + 6 * MIN + 250, false).endReason).toBe('playCap');
  });

  it('U8-FT-01: 触らない時間の項目（idleMs・idleAnchorAt・remainingIdleMs）は、もうない', () => {
    const s = begin() as Record<string, unknown>;
    expect(s).not.toHaveProperty('idleMs');
    expect(s).not.toHaveProperty('idleAnchorAt');
    expect(s).not.toHaveProperty('lookGraceMs');
    expect(s).not.toHaveProperty('cameraEnabled');
  });
});

describe('U8-FT-02: 見分けているときの終わり方（WF2・WF3。いなくなってから absentEnd）', () => {
  it('U8-FT-02: 誰もいないまま absentEnd（30 秒）がたつと、その tick の時刻で終わる（absent）', () => {
    let s = seen(begin(), T0 + 10 * S, 'absent');
    expect(s.lookMode).toBe('detecting');
    expect(tick(s, T0 + 39 * S).phase).not.toBe('ended');
    s = tick(s, T0 + 40 * S);
    expect(s).toMatchObject({ phase: 'ended', endReason: 'absent', endedAt: T0 + 40 * S });
  });

  it('U8-FT-02: ネコが見ている・映っている間、人間が映っているだけの間は、いなくなってからの数えが戻る（終わらない）', () => {
    let s = begin({ playCapMinutes: null }); // 上限（5 分）で終わらないように、上限なしにする（見分けている間は時間では終わらない）
    for (let t = T0; t <= T0 + 120 * S; t += 10 * S) s = tick(seen(s, t, 'looking'), t);
    expect(s.phase).toBe('playing');
    for (let t = T0 + 130 * S; t <= T0 + 250 * S; t += 10 * S) s = tick(seen(s, t, 'absent', 'visible'), t); // 人間が映っているだけ
    expect(s.phase).toBe('playing');
    for (let t = T0 + 260 * S; t <= T0 + 360 * S; t += 10 * S) s = tick(seen(s, t, 'visible'), t); // ネコが映っているだけ
    expect(s.phase).toBe('playing');
  });

  it('U8-FT-02: 上限なしでも、いなくなって absentEnd がたてば absent で終わる（時間では終わらない）', () => {
    let s = begin({ playCapMinutes: null });
    s = seen(s, T0, 'looking');
    s = tick(s, T0 + 3 * 60 * MIN, true); // 3 時間たっても、見分けている間は時間では終わらない（指が触れたまま。数えない）
    expect(s.phase).toBe('playing');
    s = seen(s, T0 + 3 * 60 * MIN, 'absent');
    expect(tick(s, T0 + 3 * 60 * MIN + 30 * S)).toMatchObject({ endReason: 'absent' });
  });

  it('U8-FT-02: ネコが触ったら、いなくなってからの数えも戻る（今と同じ）。メニューを閉じたときも、閉じた時刻から数え直す', () => {
    let s = seen(begin(), T0, 'absent');
    s = catTouch(s, T0 + 20 * S);
    expect(tick(s, T0 + 49 * S).phase).toBe('playing');
    expect(tick(s, T0 + 50 * S).endReason).toBe('absent');

    let m = seen(begin(), T0, 'absent');
    m = openMenu(m, T0 + 5 * S);
    for (let t = T0 + 6 * S; t <= T0 + 14 * S; t += S) m = tick(m, t); // 10 秒のあいだは終わらない
    m = closeMenu(m, T0 + 14 * S);
    expect(m.absenceAnchorAt).toBe(T0 + 14 * S);
    expect(tick(m, T0 + 43 * S).phase).not.toBe('ended');
    expect(tick(m, T0 + 44 * S).endReason).toBe('absent');
  });
});

describe('U8-FT-03: 上限なしで、見分けなしになったとき（R-04・D6）', () => {
  it('U8-FT-03: カメラで 60 分遊び、見分けなしになっても、まだ 120 分ではないので続く。遊び始めから 120 分で終わる（noDetectAfterLimit は偽）', () => {
    let s = begin({ playCapMinutes: null });
    s = seen(s, T0, 'looking');
    s = seen(s, T0 + 60 * MIN, 'looking');
    s = observeLook(s, T0 + 60 * MIN + 5 * S, null); // 5 秒の見分けなしの知らせ
    expect(s).toMatchObject({ lookMode: 'not_detecting', notDetectingSince: T0 + 60 * MIN, noDetectAfterLimit: false });
    expect(tick(s, T0 + 61 * MIN).phase).toBe('playing');
    const ended = tick(s, T0 + 120 * MIN);
    expect(ended).toMatchObject({ endReason: 'noCameraLimit', endedAt: T0 + 120 * MIN, noDetectAfterLimit: false });
  });

  it('U8-FT-03: カメラで 130 分遊んでから見分けなし：次の tick ですぐ終わる。遊んだ時間は 130 分・noDetectAfterLimit は真', () => {
    let s = begin({ playCapMinutes: null });
    s = seen(s, T0, 'looking');
    s = seen(s, T0 + 130 * MIN, 'looking');
    s = observeLook(s, T0 + 130 * MIN + 5 * S, null);
    expect(s.noDetectAfterLimit).toBe(true);
    const ended = tick(s, T0 + 130 * MIN + 6 * S);
    expect(ended).toMatchObject({ endReason: 'noCameraLimit', endedAt: T0 + 130 * MIN });
    expect(elapsedMs(ended)).toBe(130 * MIN);
    expect(catWatchedMs(ended)).toBe(130 * MIN);
    expect(outcomeOf(ended)).toMatchObject({ recorded: true, cappedAtMinutes: 120 });
  });

  it('U8-FT-03: 見分けなしのあとに結果がまた来ると、detecting に戻り、いなくなってからの数えはその時刻から（noDetectAfterLimit も偽に戻る）', () => {
    let s = begin({ playCapMinutes: null });
    s = seen(s, T0, 'looking');
    s = seen(s, T0 + 130 * MIN, 'looking');
    s = observeLook(s, T0 + 130 * MIN + 5 * S, null);
    s = seen(s, T0 + 130 * MIN + 8 * S, 'absent');
    expect(s).toMatchObject({ lookMode: 'detecting', absenceAnchorAt: T0 + 130 * MIN + 8 * S, noDetectAfterLimit: false });
    expect(tick(s, T0 + 130 * MIN + 30 * S).phase).toBe('playing'); // 見分けなしの間は、いなくなってから に数えない
    expect(tick(s, T0 + 130 * MIN + 38 * S).endReason).toBe('absent');
  });

  it('U8-FT-03: 上限（分）が決まっているときは、見分けなしになっても noDetectAfterLimit は偽のまま', () => {
    let s = begin({ playCapMinutes: 200 });
    s = seen(s, T0, 'looking');
    s = seen(s, T0 + 130 * MIN, 'looking');
    s = observeLook(s, T0 + 130 * MIN + 5 * S, null);
    expect(s.noDetectAfterLimit).toBe(false);
    expect(tick(s, T0 + 140 * MIN).phase).toBe('playing');
  });
});

describe('U8-FT-04: 5 秒の途切れ（FR7.4。選べない。D7・D10）', () => {
  it('U8-FT-04: GAP_MS は 5000', () => {
    expect(GAP_MS).toBe(5000);
  });

  // ネコが 10 秒見て、映っているだけに外れ、gapMs 後にまた見た。20 秒後に飼い主が終える
  const catGap = (gapMs: number) => {
    let s = seen(begin(), T0, 'looking');
    s = seen(s, T0 + 10 * S, 'visible');
    s = seen(s, T0 + 10 * S + gapMs, 'looking');
    return endByOwner(s, T0 + 10 * S + gapMs + 5 * S);
  };

  it('U8-FT-04: 4.5 秒で戻ると 4.5 秒もネコの時間に入る（10 + 4.5 + 続き 5）', () => {
    expect(catWatchedMs(catGap(4500))).toBe(10 * S + 4500 + 5 * S);
  });

  it('U8-FT-04: ちょうど 5.0 秒で戻っても入る（D7）', () => {
    expect(catWatchedMs(catGap(5000))).toBe(10 * S + 5000 + 5 * S);
  });

  it('U8-FT-04: 5.5 秒で戻ると、その間は入らない（10 + 続き 5）', () => {
    expect(catWatchedMs(catGap(5500))).toBe(10 * S + 5 * S);
  });

  it('U8-FT-04: 別の対象が戻ったときは入れない（ネコが外れて 3 秒後に人間が見た。3 秒はどちらにも入れず、人間はそこから数える）', () => {
    let s = seen(begin(), T0, 'looking');
    s = seen(s, T0 + 10 * S, 'visible'); // ネコが外れる（保留）
    s = seen(s, T0 + 13 * S, 'absent', 'looking'); // 人間が見た
    s = endByOwner(s, T0 + 20 * S);
    expect(catWatchedMs(s)).toBe(10 * S);
    expect(humanWatchedMs(s)).toBe(7 * S);
  });

  it('U8-FT-04: 人間が外れて、ネコが戻ったときも、人間の途切れはネコに入れない', () => {
    let s = seen(begin(), T0, 'absent', 'looking');
    s = seen(s, T0 + 10 * S, 'absent', 'visible'); // 人間が外れる
    s = seen(s, T0 + 12 * S, 'looking'); // ネコが見た
    s = endByOwner(s, T0 + 20 * S);
    expect(humanWatchedMs(s)).toBe(10 * S);
    expect(catWatchedMs(s)).toBe(8 * S);
  });

  it('U8-FT-04: 途切れの間にメニューを開く・見分けなしになる・遊びが終わる、と入れない', () => {
    // メニュー：開いたとき保留を捨てる。閉じたあとに戻っても入らない
    let m = seen(begin(), T0, 'looking');
    m = seen(m, T0 + 10 * S, 'visible');
    m = openMenu(m, T0 + 11 * S);
    expect(m.pendingGap).toBeNull();
    m = closeMenu(m, T0 + 12 * S);
    m = seen(m, T0 + 13 * S, 'looking');
    expect(catWatchedMs(endByOwner(m, T0 + 20 * S))).toBe(10 * S + 7 * S);

    // 見分けなし：保留を捨てる
    let n = seen(begin(), T0, 'looking');
    n = seen(n, T0 + 10 * S, 'visible');
    n = observeLook(n, T0 + 15 * S, null);
    expect(n.pendingGap).toBeNull();

    // 戻らないまま終わる：最後の途切れは入れない
    let e = seen(begin(), T0, 'looking');
    e = seen(e, T0 + 10 * S, 'visible');
    e = endByOwner(e, T0 + 14 * S);
    expect(catWatchedMs(e)).toBe(10 * S);
  });

  it('U8-FT-04: 何も数えていないところから対象なしになっても、保留は作らない。ネコと人間が両方見ているときはネコだけ', () => {
    let s = seen(begin(), T0, 'visible');
    expect(s.pendingGap).toBeNull();
    s = seen(s, T0 + S, 'looking', 'looking');
    s = endByOwner(s, T0 + 11 * S);
    expect(catWatchedMs(s)).toBe(10 * S);
    expect(humanWatchedMs(s)).toBe(0);
  });
});

describe('U8-FT-05: 終わる時刻（WF2。tick が遅れても、終わるはずだった時刻）', () => {
  it('U8-FT-05: tick が 5 分 40 秒まで遅れても、endedAt は遊び始め ＋ 上限。大きい数字も上限ちょうど', () => {
    const ended = tick(catTouch(begin(), T0 + 5 * S), T0 + 5 * MIN + 40 * S);
    expect(ended.endedAt).toBe(T0 + 5 * MIN);
    expect(outcomeOf(ended)).toMatchObject({ recorded: true, durationMs: 5 * MIN, cappedAtMinutes: 5 });
  });

  it('U8-FT-05: tick が 3 時間止まっても（上限なし・見分けていない）、終わる時刻は 120 分', () => {
    const ended = tick(catTouch(begin({ playCapMinutes: null }), T0 + S), T0 + 3 * 60 * MIN);
    expect(ended).toMatchObject({ endReason: 'noCameraLimit', endedAt: T0 + 120 * MIN });
    expect(outcomeOf(ended)).toMatchObject({ durationMs: 120 * MIN, cappedAtMinutes: 120 });
  });

  it('U8-FT-05: 数えていた対象は endedAt で打ち切る（endedAt より後の時間は、ネコの時間に入らない）', () => {
    let s = seen(begin(), T0 + 4 * MIN, 'looking'); // 4 分に見始め、ずっと見ている
    s = tick(s, T0 + 5 * MIN + 30 * S); // 5 分 30 秒の tick で終わる（終わる時刻は 5 分）
    expect(s.endedAt).toBe(T0 + 5 * MIN);
    expect(catWatchedMs(s)).toBe(1 * MIN);
  });

  it('U8-FT-05: メニューを開いたまま上限を過ぎると、メニューを閉じたときに終わる。終わる時刻は遊び始め ＋ 上限（10 秒の自動の閉じ方でも）', () => {
    let s = openMenu(begin(), T0 + 4 * MIN + 55 * S);
    expect(tick(s, T0 + 5 * MIN + 2 * S).phase).toBe('menu'); // メニューの間は、tick で終わらない
    const closed = closeMenu(s, T0 + 5 * MIN + 3 * S);
    expect(closed).toMatchObject({ phase: 'ended', endReason: 'playCap', endedAt: T0 + 5 * MIN });
    // 10 秒の自動で閉じる：閉じる時刻は「開いた時刻 ＋ 10 秒」
    s = tick(s, T0 + 4 * MIN + 55 * S + MENU_AUTO_CLOSE_MS);
    expect(s).toMatchObject({ phase: 'ended', endReason: 'playCap', endedAt: T0 + 5 * MIN });
    // 上限なし・見分けていない：120 分を過ぎてメニューを閉じても、noCameraLimit・終わる時刻は 120 分
    const u = closeMenu(openMenu(begin({ playCapMinutes: null }), T0 + 119 * MIN + 55 * S), T0 + 121 * MIN);
    expect(u).toMatchObject({ endReason: 'noCameraLimit', endedAt: T0 + 120 * MIN });
  });

  it('U8-FT-05: absent は、その tick の時刻で終わる（今と同じ）。「遊びを終える」は押した時刻', () => {
    const a = tick(seen(begin(), T0, 'absent'), T0 + 31 * S);
    expect(a.endedAt).toBe(T0 + 31 * S);
    expect(endByOwner(begin(), T0 + 9 * S)).toMatchObject({ endReason: 'owner', endedAt: T0 + 9 * S });
  });
});

describe('U8-FT-06: 見分けなしの打ち切り（WF3）', () => {
  it('U8-FT-06: 最後の結果が 60 秒、知らせが 65 秒：ネコの時間は 60 秒（知らせが来るまでの 5 秒は入らない）', () => {
    let s = seen(begin(), T0, 'looking');
    s = seen(s, T0 + 60 * S, 'looking');
    s = observeLook(s, T0 + 65 * S, null);
    expect(catWatchedMs(endByOwner(s, T0 + 70 * S))).toBe(60 * S);
    expect(s.activeWatch).toBeNull();
  });

  it('U8-FT-06: 途切れの保留中の見分けなし：保留を捨て、最後の結果の時刻（外れた時刻）までの時間だけ残る', () => {
    let s = seen(begin(), T0, 'looking');
    s = seen(s, T0 + 30 * S, 'visible'); // 外れる（保留）。最後の結果は 30 秒
    s = observeLook(s, T0 + 35 * S, null);
    expect(s.pendingGap).toBeNull();
    s = seen(s, T0 + 36 * S, 'looking'); // 戻っても、見分けなしの間は入らない
    expect(catWatchedMs(endByOwner(s, T0 + 40 * S))).toBe(30 * S + 4 * S);
  });

  it('U8-FT-06: 見分けていないとき（not_detecting）の見分けなしは、何もしない（同じ値を返す）。終わっているときも', () => {
    const s = begin();
    expect(observeLook(s, T0 + S, null)).toBe(s);
    const ended = endByOwner(s, T0 + S);
    expect(observeLook(ended, T0 + 2 * S, look('looking'))).toBe(ended);
    expect(observeLook(ended, T0 + 2 * S, null)).toBe(ended);
  });
});

describe('U8-FT-07: アプリが後ろに回った（WF7。endByBackground）', () => {
  it('U8-FT-07: 遊び中に後ろに回ると、その時刻で終わる（background）。数えていた対象はその時刻で打ち切る', () => {
    let s = seen(catTouch(begin(), T0 + S), T0 + 2 * S, 'looking');
    s = endByBackground(s, T0 + 20 * S);
    expect(s).toMatchObject({ phase: 'ended', endReason: 'background', endedAt: T0 + 20 * S });
    expect(catWatchedMs(s)).toBe(18 * S);
    expect(outcomeOf(s)).toMatchObject({ recorded: true, durationMs: 20 * S });
  });

  it('U8-FT-07: 後ろに回る前に上限の時刻を過ぎていたら、上限のわけで終わる（終わる時刻は遊び始め ＋ 上限）。上限なし・見分けなしは 120 分のわけ', () => {
    expect(endByBackground(catTouch(begin(), T0), T0 + 6 * MIN)).toMatchObject({ endReason: 'playCap', endedAt: T0 + 5 * MIN });
    expect(endByBackground(begin({ playCapMinutes: null }), T0 + 125 * MIN)).toMatchObject({ endReason: 'noCameraLimit', endedAt: T0 + 120 * MIN });
    // 上限なしで見分けている間は、時間の終わりがない：background
    const detecting = seen(begin({ playCapMinutes: null }), T0, 'looking');
    expect(endByBackground(detecting, T0 + 125 * MIN)).toMatchObject({ endReason: 'background', endedAt: T0 + 125 * MIN });
  });

  it('U8-FT-07: メニューを開いたままでも、後ろに回ればその時刻で終わる。終わったあとは何もしない（同じ値）', () => {
    const m = openMenu(catTouch(begin(), T0), T0 + 5 * S);
    const ended = endByBackground(m, T0 + 8 * S);
    expect(ended).toMatchObject({ endReason: 'background', endedAt: T0 + 8 * S, menuOpenedAt: null });
    expect(endByBackground(ended, T0 + 30 * S)).toBe(ended);
  });
});

describe('U8-FT-09: Android のネコ（D1。映っている・見ているかは分からない）', () => {
  it('U8-FT-09: visible_unknown はネコの時間に入れ、遊びを続ける（いなくなってからの数えが戻る）', () => {
    let s = seen(begin(), T0, 'visible_unknown');
    for (let t = T0 + 10 * S; t <= T0 + 100 * S; t += 10 * S) s = tick(seen(s, t, 'visible_unknown'), t);
    expect(s.phase).toBe('playing');
    expect(catWatchedMs(endByOwner(s, T0 + 100 * S))).toBe(100 * S);
  });

  it('U8-FT-09: ネコが visible_unknown で人間が見ているときも、ネコの時間に入れる（ネコが先）', () => {
    let s = seen(begin(), T0, 'visible_unknown', 'looking');
    s = endByOwner(s, T0 + 10 * S);
    expect(catWatchedMs(s)).toBe(10 * S);
    expect(humanWatchedMs(s)).toBe(0);
  });

  it('U8-FT-09: visible_unknown から visible に変わると途切れの保留に入り、5 秒以内に戻れば入る', () => {
    let s = seen(begin(), T0, 'visible_unknown');
    s = seen(s, T0 + 10 * S, 'visible');
    s = seen(s, T0 + 13 * S, 'visible_unknown');
    expect(catWatchedMs(endByOwner(s, T0 + 20 * S))).toBe(20 * S);
  });
});

describe('U8-FT-10: カメラの扱い（cameraMode。WF4・D4）', () => {
  it('U8-FT-10: 結果を受けると used。許可を断られると denied・部品がないと unsupported（結果を受けていないとき）', () => {
    expect(begin().cameraMode).toBe('not_used');
    expect(seen(begin(), T0, 'absent').cameraMode).toBe('used');
    expect(noteCameraStatus(begin(), 'denied').cameraMode).toBe('denied');
    expect(noteCameraStatus(begin(), 'unsupported').cameraMode).toBe('unsupported');
  });

  it('U8-FT-10: used のあとに denied が来ても used のまま。denied のあとに結果が来たら used', () => {
    const used = seen(begin(), T0, 'looking');
    expect(noteCameraStatus(used, 'denied')).toBe(used);
    const denied = noteCameraStatus(begin(), 'denied');
    expect(seen(denied, T0 + S, 'looking').cameraMode).toBe('used');
  });

  it('U8-FT-10: 同じ値を渡しても・終わったあとでも、同じ値を返す。checking の間は見分けなしのまま（not_detecting）', () => {
    const denied = noteCameraStatus(begin(), 'denied');
    expect(noteCameraStatus(denied, 'denied')).toBe(denied);
    const ended = endByOwner(begin(), T0 + S);
    expect(noteCameraStatus(ended, 'unsupported')).toBe(ended);
    expect(begin().lookMode).toBe('not_detecting');
  });

  it('U8-FT-10: カメラが使えない遊び（denied）は、触らず 10 秒より短ければ記録しない・触らなくても 10 秒以上なら記録（B-75）・触れば何秒でも記録（カメラなしの値）', () => {
    const shortNoTouch = endByOwner(noteCameraStatus(begin(), 'denied'), T0 + 9 * S);
    expect(outcomeOf(shortNoTouch)).toEqual({ recorded: false });
    const noTouch = tick(noteCameraStatus(begin(), 'denied'), T0 + 5 * MIN);
    expect(outcomeOf(noTouch)).toMatchObject({ recorded: true, cameraUsed: false, catDurationMs: 0, humanDurationMs: 0, durationMs: 5 * MIN, cappedAtMinutes: 5 });
    const touched = tick(catTouch(noteCameraStatus(begin(), 'unsupported'), T0 + 10 * S), T0 + 5 * MIN);
    expect(outcomeOf(touched)).toMatchObject({ recorded: true, cameraUsed: false, catDurationMs: 0, humanDurationMs: 0, durationMs: 5 * MIN });
  });
});

describe('U8-FT-11: 記録にするか・記録の値（WF5）', () => {
  it('U8-FT-11: 触った遊び：playedAt は最初に触った時刻・durationMs = elapsedMs = endedAt − startedAt（最後のタッチではない）', () => {
    let s = catTouch(begin({ playCapMinutes: null }), T0 + 10 * S);
    s = catTouch(s, T0 + 60 * S);
    s = endByOwner(s, T0 + 100 * S);
    expect(s.lastTouchAt! - s.firstTouchAt!).toBe(50 * S); // 最初〜最後のタッチは 50 秒。大きい数字には使わない
    expect(elapsedMs(s)).toBe(100 * S);
    expect(outcomeOf(s)).toEqual({
      recorded: true,
      playedAt: new Date(T0 + 10 * S).toISOString(),
      durationMs: 100 * S,
      cameraUsed: false,
      catDurationMs: 0,
      humanDurationMs: 0,
      cappedAtMinutes: undefined,
    });
  });

  it('U8-FT-11: カメラを使っていない遊びで、一度も触っていなければ、10 秒より短いと記録しない・10 秒以上なら記録する（B-75。elapsed が 0 より大きくても短ければ記録しない）', () => {
    const short = endByOwner(begin(), T0 + 5 * S);
    expect(elapsedMs(short)).toBeGreaterThan(0);
    expect(outcomeOf(short)).toEqual({ recorded: false });
    const s = tick(begin(), T0 + 5 * MIN);
    expect(elapsedMs(s)).toBeGreaterThan(0);
    expect(outcomeOf(s)).toMatchObject({ recorded: true, cameraUsed: false, durationMs: 5 * MIN });
  });

  it('U8-FT-11: カメラを使った遊び：触っていなくても、ネコか人間の時間が 0 より大きければ記録する。両方 0 で触らなければ、10 秒より短いと記録しない・10 秒以上なら記録する（B-75）', () => {
    const watched = endByOwner(seen(begin(), T0, 'looking'), T0 + 10 * S);
    expect(outcomeOf(watched)).toMatchObject({ recorded: true, cameraUsed: true, catDurationMs: 10 * S, humanDurationMs: 0, durationMs: 10 * S });
    const humanOnly = endByOwner(seen(begin(), T0, 'absent', 'looking'), T0 + 10 * S);
    expect(outcomeOf(humanOnly)).toMatchObject({ recorded: true, catDurationMs: 0, humanDurationMs: 10 * S });
    const nothingShort = endByOwner(seen(begin(), T0, 'absent'), T0 + 9 * S);
    expect(outcomeOf(nothingShort)).toEqual({ recorded: false });
    const nothing = tick(seen(begin(), T0, 'absent'), T0 + 31 * S);
    expect(outcomeOf(nothing)).toMatchObject({ recorded: true, cameraUsed: true, catDurationMs: 0, humanDurationMs: 0, durationMs: 31 * S });
  });

  it('U8-FT-11: 触った遊びなら、見ていた時間が 0 でも記録する（FR4.7）。playedAt は最初に触った時刻', () => {
    let s = seen(begin(), T0, 'absent');
    s = catTouch(catTouch(s, T0 + 2 * S), T0 + 3 * S);
    const ended = tick(s, T0 + 40 * S);
    expect(outcomeOf(ended)).toMatchObject({ recorded: true, playedAt: new Date(T0 + 2 * S).toISOString(), catDurationMs: 0, humanDurationMs: 0 });
  });

  it('U8-FT-11: cappedAtMinutes：playCap は上限の分・noCameraLimit は 120・ほか（owner・absent・background）はなし', () => {
    const cap = tick(catTouch(begin({ playCapMinutes: 3 }), T0), T0 + 3 * MIN);
    expect(outcomeOf(cap)).toMatchObject({ durationMs: 3 * MIN, cappedAtMinutes: 3 });
    const noCap = tick(catTouch(begin({ playCapMinutes: null }), T0), T0 + 121 * MIN);
    expect(outcomeOf(noCap)).toMatchObject({ durationMs: 120 * MIN, cappedAtMinutes: 120 });
    const owner = endByOwner(catTouch(begin(), T0), T0 + S);
    expect((outcomeOf(owner) as { cappedAtMinutes?: number }).cappedAtMinutes).toBeUndefined();
    const absent = tick(seen(catTouch(begin(), T0), T0, 'absent'), T0 + 31 * S);
    expect((outcomeOf(absent) as { cappedAtMinutes?: number }).cappedAtMinutes).toBeUndefined();
  });

  it('U8-FT-11: 上限で終わったカメラの遊び：大きい数字は上限ちょうど。まだ終わっていなければ elapsedMs は 0', () => {
    let s = begin({ playCapMinutes: 1 });
    for (let t = T0; t <= T0 + MIN - S; t += 10 * S) s = tick(seen(s, t, 'looking'), t);
    expect(elapsedMs(s)).toBe(0);
    const ended = tick(seen(s, T0 + MIN, 'looking'), T0 + MIN);
    expect(ended.endReason).toBe('playCap');
    expect(outcomeOf(ended)).toMatchObject({ recorded: true, durationMs: MIN, cameraUsed: true, cappedAtMinutes: 1 });
  });
});

describe('U6: 触らない遊びの記録（0.4.0 の B-75。BR1.1〜BR1.5・BR5.1）', () => {
  /** 上限なしの遊びを、始めてから ms ミリ秒で飼い主が終えた状態にする（触らず・カメラなし） */
  const endedAfter = (ms: number, base: PlaySession = begin({ playCapMinutes: null })): PlaySession => endByOwner(base, T0 + ms);
  /** 終わった時刻だけを差し替える（壊れた入力の試験用。elapsedMs を通さずに作る） */
  const withEndedAt = (s: PlaySession, endedAt: number): PlaySession => ({ ...s, phase: 'ended', endedAt, endReason: 'owner' });
  const deepFreeze = <T,>(o: T): T => {
    if (o !== null && typeof o === 'object') {
      Object.values(o as object).forEach(deepFreeze);
      Object.freeze(o);
    }
    return o;
  };

  it('U6: 定数は 10,000 ミリ秒（10 秒）。値そのものを固定する（BR5.1）', () => {
    expect(MIN_UNTOUCHED_RECORD_MS).toBe(10000);
  });

  it('U6: 境目（リテラル）：触らず・カメラなし・見えた時間 0 の遊びは、9,999 ミリ秒は記録しない・10,000 と 10,001 は記録する', () => {
    expect(outcomeOf(endedAfter(9_999))).toEqual({ recorded: false });
    expect(outcomeOf(endedAfter(10_000))).toMatchObject({ recorded: true, durationMs: 10_000 });
    expect(outcomeOf(endedAfter(10_001))).toMatchObject({ recorded: true, durationMs: 10_001 });
  });

  it('U6: 境目（定数を読んで作る）：定数 − 1 は記録しない・定数ちょうどと定数 + 1 は記録する。0 ミリ秒・開始直後は記録しない', () => {
    expect(outcomeOf(endedAfter(MIN_UNTOUCHED_RECORD_MS - 1))).toEqual({ recorded: false });
    expect(outcomeOf(endedAfter(MIN_UNTOUCHED_RECORD_MS)).recorded).toBe(true);
    expect(outcomeOf(endedAfter(MIN_UNTOUCHED_RECORD_MS + 1)).recorded).toBe(true);
    expect(outcomeOf(endedAfter(0))).toEqual({ recorded: false });
    expect(outcomeOf(endedAfter(1))).toEqual({ recorded: false });
  });

  it('U6: 触れた遊びは、とても短くても記録する（FD-Q2。10 秒の決めは当てない）。playedAt は最初に触った時刻', () => {
    const touched = endByOwner(catTouch(begin(), T0 + 100), T0 + 200);
    expect(elapsedMs(touched)).toBe(200);
    expect(outcomeOf(touched)).toMatchObject({ recorded: true, playedAt: new Date(T0 + 100).toISOString(), durationMs: 200, cameraUsed: false });
    const touchedAtEnd = endByOwner(catTouch(begin(), T0 + 9_999), T0 + 9_999);
    expect(outcomeOf(touchedAtEnd).recorded).toBe(true);
  });

  it('U6: 見えた時間がある短い遊び（ネコだけ・人間だけ）は、触らなくても記録する（カメラを使った。10 秒の決めは当てない）', () => {
    const catOnly = endByOwner(seen(begin(), T0, 'looking'), T0 + 2 * S);
    expect(outcomeOf(catOnly)).toMatchObject({ recorded: true, cameraUsed: true, catDurationMs: 2 * S, humanDurationMs: 0, durationMs: 2 * S });
    const humanOnly = endByOwner(seen(begin(), T0, 'absent', 'looking'), T0 + 2 * S);
    expect(outcomeOf(humanOnly)).toMatchObject({ recorded: true, cameraUsed: true, catDurationMs: 0, humanDurationMs: 2 * S, durationMs: 2 * S });
    const oneMs = endByOwner(seen(begin(), T0, 'looking'), T0 + 1);
    expect(outcomeOf(oneMs)).toMatchObject({ recorded: true, catDurationMs: 1 });
  });

  it('U6: カメラを使った遊びで、触らず・見えた時間が両方 0：10 秒以上なら記録（内わけ 0・cameraUsed true）・10 秒より短いと記録しない', () => {
    const base = seen(begin({ playCapMinutes: null }), T0, 'absent');
    expect(base.cameraMode).toBe('used');
    expect(outcomeOf(endByOwner(base, T0 + MIN_UNTOUCHED_RECORD_MS - 1))).toEqual({ recorded: false });
    expect(outcomeOf(endByOwner(base, T0 + MIN_UNTOUCHED_RECORD_MS))).toMatchObject({
      recorded: true,
      cameraUsed: true,
      catDurationMs: 0,
      humanDurationMs: 0,
      durationMs: MIN_UNTOUCHED_RECORD_MS,
    });
  });

  it('U6: カメラを使わなかった（not_used）・許可を断られた（denied）・部品がない（unsupported）、触らない遊びも、10 秒以上なら記録する（cameraUsed false・内わけ 0）', () => {
    const modes: PlaySession[] = [
      begin({ playCapMinutes: null }),
      noteCameraStatus(begin({ playCapMinutes: null }), 'denied'),
      noteCameraStatus(begin({ playCapMinutes: null }), 'unsupported'),
    ];
    expect(modes.map((m) => m.cameraMode)).toEqual(['not_used', 'denied', 'unsupported']);
    for (const m of modes) {
      expect(outcomeOf(endByOwner(m, T0 + 30 * S))).toMatchObject({ recorded: true, cameraUsed: false, catDurationMs: 0, humanDurationMs: 0, durationMs: 30 * S });
      expect(outcomeOf(endByOwner(m, T0 + 9 * S))).toEqual({ recorded: false });
    }
  });

  it('U6: 時間が数でない・負・無限は 0 として比べる（記録にしない）。触った遊び・見えた遊びは、時間が壊れていても記録する', () => {
    const base = begin({ playCapMinutes: null });
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, T0 - 5 * S]) {
      expect(outcomeOf(withEndedAt(base, bad))).toEqual({ recorded: false });
    }
    expect(outcomeOf(withEndedAt(catTouch(base, T0 + S), Number.NaN)).recorded).toBe(true);
    expect(outcomeOf(withEndedAt(seen(base, T0, 'looking'), Number.POSITIVE_INFINITY)).recorded).toBe(true);
    // elapsedMs 自体は直していない：負は 0、終わっていなければ 0（今までどおり）
    expect(elapsedMs(withEndedAt(base, T0 - 5 * S))).toBe(0);
  });

  it('U6: まだ終わっていない遊び（endedAt なし）は、いくら時間が進んでいても elapsed は 0 なので、触らなければ記録しない', () => {
    const waiting = begin({ playCapMinutes: null });
    expect(waiting.endedAt).toBeNull();
    expect(outcomeOf(waiting)).toEqual({ recorded: false });
    const later = tick(waiting, T0 + 60 * MIN); // 上限なしの見分けなし：120 分までは終わらない
    expect(later.endedAt).toBeNull();
    expect(outcomeOf(later)).toEqual({ recorded: false });
  });

  it('U6: 上限で終わった触らない遊びは記録になる（上限の分が入る）。上限なし・見分けなしの 120 分も', () => {
    const cap = tick(begin({ playCapMinutes: 1 }), T0 + MIN);
    expect(cap).toMatchObject({ phase: 'ended', endReason: 'playCap', firstTouchAt: null });
    expect(outcomeOf(cap)).toEqual({
      recorded: true,
      playedAt: new Date(T0).toISOString(),
      durationMs: MIN,
      cameraUsed: false,
      catDurationMs: 0,
      humanDurationMs: 0,
      cappedAtMinutes: 1,
    });
    const noCap = tick(begin({ playCapMinutes: null }), T0 + 121 * MIN);
    expect(outcomeOf(noCap)).toMatchObject({ recorded: true, durationMs: 120 * MIN, cappedAtMinutes: 120 });
  });

  it('U6: 触らず記録になる遊びの値：playedAt は始めた時刻・durationMs は elapsedMs と同じ・cameraUsed false・内わけ 0。ほかの項目は増えない', () => {
    const s = endedAfter(25 * S);
    const o = outcomeOf(s);
    expect(o).toEqual({
      recorded: true,
      playedAt: new Date(T0).toISOString(),
      durationMs: 25 * S,
      cameraUsed: false,
      catDurationMs: 0,
      humanDurationMs: 0,
      cappedAtMinutes: undefined,
    });
    expect(o.recorded && o.durationMs).toBe(elapsedMs(s));
    expect(Object.keys(o).sort()).toEqual(['cameraUsed', 'cappedAtMinutes', 'catDurationMs', 'durationMs', 'humanDurationMs', 'playedAt', 'recorded']);
  });

  it('U6: 同じ入力からは同じ答え。入力の状態は書きかえない（凍らせても投げない）', () => {
    for (const s of [endedAfter(9_999), endedAfter(10_000), endByOwner(catTouch(begin(), T0), T0 + 1), withEndedAt(begin(), Number.NaN)]) {
      const frozen = deepFreeze({ ...s });
      const copy = JSON.stringify(frozen);
      expect(outcomeOf(frozen)).toEqual(outcomeOf(frozen));
      expect(JSON.stringify(frozen)).toBe(copy);
    }
  });
});

describe('飼い主メニュー（FR3.2・FR4.5）', () => {
  it('U8-FT-02: 最後に触ってから時間がたって「α」を描いても、遊んだ時間は始めてからメニューを開くまで（B-14）。メニューを開いている間は終わらない', () => {
    let s = catTouch(begin(), T0);
    s = catTouch(s, T0 + 60 * S);
    s = openMenu(tick(s, T0 + 80 * S), T0 + 80 * S);
    expect(s.phase).toBe('menu');
    expect(elapsedAtMenuMs(s, T0 + 80 * S)).toBe(80 * S);
    expect(s.lastTouchAt).toBe(T0 + 60 * S);
    for (let t = T0 + 81 * S; t <= T0 + 85 * S; t += S) s = tick(s, t);
    expect(s.phase).toBe('menu');
  });

  it('U8-FT-02: メニューの後ろのタッチは、メニューの遊んだ時間（開いた時刻で止まる）を変えず、10 秒の自動の閉じ方も戻さない。閉じると、触っていれば遊び中に戻る', () => {
    let s = openMenu(begin(), T0 + 5 * S); // まだ触られていない
    s = catTouch(s, T0 + 8 * S);
    s = catTouch(s, T0 + 12 * S);
    expect(s.phase).toBe('menu');
    expect(elapsedAtMenuMs(s, T0 + 12 * S)).toBe(5 * S);
    expect(menuSecondsLeft(s, T0 + 12 * S)).toBe(3);
    s = tick(s, T0 + 5 * S + MENU_AUTO_CLOSE_MS);
    expect(s.phase).toBe('playing');
    expect(s.absenceAnchorAt).toBe(T0 + 15 * S);
  });

  it('U8-FT-02: 触らずにメニューが閉じたら waiting に戻る', () => {
    const s = tick(openMenu(begin(), T0 + S), T0 + S + MENU_AUTO_CLOSE_MS);
    expect(s.phase).toBe('waiting');
  });

  it('U8-FT-02: 飼い主が終えると owner。触っていれば記録・触っていなくて（カメラなし）10 秒より短ければ記録しない・10 秒以上なら記録する（B-75）', () => {
    const touched = endByOwner(openMenu(catTouch(begin(), T0), T0 + S), T0 + 2 * S);
    expect(touched).toMatchObject({ phase: 'ended', endReason: 'owner' });
    expect(outcomeOf(touched).recorded).toBe(true);
    const untouched = endByOwner(openMenu(begin(), T0 + S), T0 + 2 * S);
    expect(outcomeOf(untouched)).toEqual({ recorded: false });
    const untouchedLong = endByOwner(openMenu(begin(), T0 + S), T0 + 20 * S);
    expect(outcomeOf(untouchedLong)).toMatchObject({ recorded: true, durationMs: 20 * S, cameraUsed: false });
  });

  it('U8-FT-02: 終わったあとのタッチ・メニューの操作・終える・tick は、何もしない（同じ値）', () => {
    const ended = endByOwner(begin(), T0 + S);
    expect(catTouch(ended, T0 + 2 * S)).toBe(ended);
    expect(openMenu(ended, T0 + 2 * S)).toBe(ended);
    expect(closeMenu(ended, T0 + 2 * S)).toBe(ended);
    expect(endByOwner(ended, T0 + 3 * S)).toBe(ended);
    expect(tick(ended, T0 + 9 * MIN)).toBe(ended);
    expect(menuSecondsLeft(ended, T0 + 2 * S)).toBe(0);
  });
});

describe('U8-UT-14: shiftAfterPause（SD4。後ろにいた長さぶん、起点の時刻をずらす）', () => {
  /** 遊び中（ネコを見ていて、途切れの保留もある）の状態を作る */
  const rich = (): PlaySession => {
    let s = begin({ playCapMinutes: null });
    s = catTouch(s, T0 + 2 * S);
    s = seen(s, T0 + 3 * S, 'looking');
    s = seen(s, T0 + 9 * S, 'visible'); // 外れる（保留）
    s = seen(s, T0 + 10 * S, 'absent', 'looking'); // 人間が見る（別の対象）
    return s;
  };

  it('U8-UT-14: 起点の時刻（startedAt・notDetectingSince・absenceAnchorAt）が deltaMs ぶん後ろへ。firstTouchAt・lastTouchAt・lastObservedAt は変わらない', () => {
    const s = rich();
    const shifted = shiftAfterPause(s, 50 * S);
    expect(shifted.startedAt).toBe(s.startedAt + 50 * S);
    expect(shifted.notDetectingSince).toBe(s.notDetectingSince + 50 * S);
    expect(shifted.absenceAnchorAt).toBe(s.absenceAnchorAt + 50 * S);
    expect(shifted.firstTouchAt).toBe(s.firstTouchAt);
    expect(shifted.lastTouchAt).toBe(s.lastTouchAt);
    expect(shifted.lastObservedAt).toBe(s.lastObservedAt);
  });

  it('U8-UT-14: 数えている対象の始めの時刻・途切れの保留の時刻・メニューを開いた時刻（開いているとき）も、ずれる', () => {
    let s = seen(begin(), T0, 'looking');
    s = seen(s, T0 + 4 * S, 'visible'); // 外れる：保留 lostAt = T0+4s
    expect(s.pendingGap).toEqual({ owner: 'cat', lostAt: T0 + 4 * S });
    const a = shiftAfterPause(s, 30 * S);
    expect(a.pendingGap).toEqual({ owner: 'cat', lostAt: T0 + 34 * S });
    const b = shiftAfterPause(seen(begin(), T0, 'looking'), 30 * S);
    expect(b.activeWatch).toEqual({ subject: 'cat', since: T0 + 30 * S });
    const m = shiftAfterPause(openMenu(begin(), T0 + 5 * S), 30 * S);
    expect(m.menuOpenedAt).toBe(T0 + 35 * S);
    expect(shiftAfterPause(begin(), 30 * S).menuOpenedAt).toBeNull();
  });

  it('U8-UT-14: 終わっているとき・deltaMs が 0 以下・数でないときは、同じ値を返す', () => {
    const ended = endByOwner(begin(), T0 + S);
    expect(shiftAfterPause(ended, 10 * S)).toBe(ended);
    const s = begin();
    expect(shiftAfterPause(s, 0)).toBe(s);
    expect(shiftAfterPause(s, -5 * S)).toBe(s);
    expect(shiftAfterPause(s, Number.NaN)).toBe(s);
    expect(shiftAfterPause(s, Number.POSITIVE_INFINITY)).toBe(s);
  });

  it('U8-UT-14: ずらしたあとも durationMs = endedAt − startedAt。上限 1 分で、20 秒遊び、ホームに 50 秒、戻って続ける（上限は 60 秒のまま）', () => {
    let s = begin({ playCapMinutes: 1 });
    s = catTouch(s, T0 + 5 * S);
    s = tick(s, T0 + 20 * S); // 20 秒遊んで、ここで後ろに回る（pausedAt = T0 + 20 秒）
    s = shiftAfterPause(s, 50 * S); // 70 秒に前に戻った
    expect(tick(s, T0 + 70 * S).phase).toBe('playing');
    expect(tick(s, T0 + 109 * S).phase).toBe('playing'); // ずらさなければ、とうに上限（60 秒）を過ぎている
    const ended = tick(s, T0 + 110 * S);
    expect(ended).toMatchObject({ endReason: 'playCap', endedAt: T0 + 110 * S });
    expect(elapsedMs(ended)).toBe(60 * S); // 上限どおり。実際の始めからは 110 秒
    expect(outcomeOf(ended)).toMatchObject({ durationMs: 60 * S, cappedAtMinutes: 1 });
  });

  it('U8-UT-14: 後ろにいた時間（30 分）は、ネコの時間にも durationMs にも入らない（見ていた対象も、ずれたぶん始めがあとになる）', () => {
    let s = begin({ playCapMinutes: null });
    s = seen(s, T0, 'looking');
    s = shiftAfterPause(s, 30 * MIN); // 30 分後に戻った（見ていた対象の始めも 30 分後ろへ）
    s = endByOwner(s, T0 + 30 * MIN + 10 * S);
    expect(catWatchedMs(s)).toBe(10 * S);
    expect(elapsedMs(s)).toBe(10 * S);
  });
});

describe('U8-PT-03・U8-PT-04: 状態に配列を持たない（PD4）', () => {
  it('U8-PT-03: 120 分ぶんの tick と 1 秒ごとの observeLook を回しても、状態の項目の数が最初と同じで、配列の値が 0', () => {
    let s = begin({ playCapMinutes: null });
    const keys = Object.keys(s).sort();
    for (let t = T0; t < T0 + 120 * MIN; t += S) {
      const cat = (Math.floor((t - T0) / S) % 7 === 0 ? 'visible' : 'looking') as LookObservation['cat'];
      s = tick(seen(s, t, cat), t, true);
      if (Math.floor((t - T0) / (10 * S)) % 50 === 0) s = catTouch(s, t);
    }
    expect(Object.keys(s).sort()).toEqual(keys);
    expect(Object.values(s).filter((v) => Array.isArray(v))).toHaveLength(0);
    expect(s.phase).not.toBe('ended');
  });

  it('U8-PT-04: 型の確かめ：PlaySession に配列の型の項目がない（配列の項目を足すと tsc が落ちる）', () => {
    type ArrayKeys = { [K in keyof PlaySession]: PlaySession[K] extends readonly unknown[] ? K : never }[keyof PlaySession];
    const noArrays: [ArrayKeys] extends [never] ? true : false = true;
    expect(noArrays).toBe(true);
  });
});
