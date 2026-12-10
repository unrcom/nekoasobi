/**
 * 遊び1回の状態と時間の数え方（U8。機能の仕様 2.1・WF2〜WF5・WF7。SD4）。
 * 時刻（ミリ秒）はすべて引数で受け取る。状態は変更せず、新しい状態を返す。
 *
 * 状態：
 *   waiting  … 始まったが、まだネコが触っていない／カメラで見分けられていない
 *   playing  … ネコが一度でも触った、またはカメラでネコ・人間が見えた
 *   menu     … 飼い主メニューを開いている（自動で終わる判定は止める）
 *   ended    … 終わった
 *
 * 見分けの 2 つの状態（lookMode）：
 *   not_detecting … 見分けていない（始めはこちら。許可の確かめ中・許可を断られた・部品がない・5 秒の見分けなしのあと）
 *   detecting     … 見分けている（結果を受け取っている間）
 *
 * 終わり方（WF2。画面に触らない時間では終わらない。FR7.5）：
 *   - playCap        … 上限（分。選べる）に達した。遊び始めから数える。終わる時刻は「遊び始め ＋ 上限」
 *   - noCameraLimit  … 上限なしで、見分けていない間に 120 分に達した。終わる時刻は「遊び始め ＋ 120 分」と、
 *                      見分けなしになった区切りの時刻の遅いほう
 *   - absent         … 見分けている間に、ネコも人間もいないまま absentEnd（秒。選べる）がたった
 *   - owner          … 飼い主が「遊びを終える」を押した
 *   - background     … アプリが後ろに回った時刻（WF7）
 *   メニューを開いたまま上限になったときは、メニューを閉じた時点で終わる（終わる時刻は遊び始め ＋ 上限）。
 *
 * ネコ・人間の時間（FR7.4。5 秒の途切れ。選べない）：
 *   - ネコが「見ている」か「映っている（見ているかは分からない）」なら、ネコを数える（D1。Android のネコ。ネコと人間の両方が見ているときもネコ）
 *   - そうでなく、人間が「見ている」なら、人間を数える
 *   - どちらでもなければ（映っているだけ・誰もいない）対象なし。数えていた対象は、外れた時刻と一緒に「途切れの保留」に入る
 *   - 5 秒以内（ちょうど 5 秒を含む）に、**同じ対象**が戻ったときだけ、途切れの間をその対象の時間に入れる。
 *     5 秒を超えて戻った・別の対象が見ている・見分けなし・メニューを開いた・戻らずに終わった、のときは入れない
 *   - 見分けなしは、最後に結果を受けた時刻で打ち切る（知らせが来るまでの 5 秒は入れない）
 *   - メニューを開いている間は数えない
 *
 * 後ろに回った時間（SD4。Android で許可を聞いている間）：`shiftAfterPause` で、数える起点の時刻を後ろへずらす。
 */

export type PlayPhase = 'waiting' | 'playing' | 'menu' | 'ended';
export type EndReason = 'owner' | 'playCap' | 'noCameraLimit' | 'absent' | 'background';
/** カメラの扱い（D4）。結果を一度でも受け取ると used。許可を断られたら denied・部品がなければ unsupported。何もなければ not_used */
export type CameraMode = 'used' | 'not_used' | 'denied' | 'unsupported';
export type LookMode = 'detecting' | 'not_detecting';

export const MENU_AUTO_CLOSE_MS = 10_000;
/** 途切れを入れる長さ（FR7.4。選べない）。ちょうど 5.0 秒は入れる（D7） */
export const GAP_MS = 5000;
/** 上限なしで、見分けていないときの終わり（`mockups.md` の Q14） */
export const NO_CAMERA_LIMIT_MS = 120 * 60_000;

/** 見分けの対象。 */
export type LookSubject = 'cat' | 'human';

/**
 * 対象ひとつぶんの、現在の見ている状態（カメラから）。見分けなしは null（呼び出し側が渡す）。
 * `visible_unknown`（映っている。見ているかは分からない）は Android のネコだけ（U4 の BR1.3）。
 */
export type LookObservation = Readonly<{
  cat: 'looking' | 'visible' | 'visible_unknown' | 'absent';
  human: 'looking' | 'visible' | 'visible_unknown' | 'absent';
}>;

/** 遊びを始めるときの設定（U3 の遊びの設定から。`playCapMinutes` の null は上限なし） */
export type PlayPrefs = Readonly<{
  playCapMinutes: number | null;
  absentEndSeconds: number;
}>;

/**
 * 確定した対象（ネコ／人間）の、現在数えている区間。確定している対象がなければ null。
 * ネコ・人間とも「見ている」のときはネコだけが確定する（FR4.2）。
 */
type ActiveWatch = Readonly<{ subject: LookSubject; since: number }> | null;

/** 途切れの保留（対象なしの間）。数えていた対象がなければ null（＝そもそも入れようがない）。 */
type PendingGap = Readonly<{ owner: LookSubject; lostAt: number }> | null;

export type PlaySession = Readonly<{
  phase: PlayPhase;
  /** S3 を開いた時刻。上限と 120 分は、ここから数える（`shiftAfterPause` で後ろへずれる） */
  startedAt: number;
  /** 遊びの長さの上限（ミリ秒）。null は上限なし */
  playCapMs: number | null;
  /** ネコも人間もいなくなってから終わるまで（ミリ秒）。見分けている間だけ使う */
  absentEndMs: number;
  lookMode: LookMode;
  /** 見分けていない間に入った時刻 */
  notDetectingSince: number;
  /** 「いなくなってから」を数える起点 */
  absenceAnchorAt: number;
  cameraMode: CameraMode;
  firstTouchAt: number | null;
  lastTouchAt: number | null;
  menuOpenedAt: number | null;
  /** ネコ・人間それぞれに、これまで確定して積算した時間（ミリ秒）。 */
  catAccumulatedMs: number;
  humanAccumulatedMs: number;
  /** 今、確定して数えている区間（なければ null）。 */
  activeWatch: ActiveWatch;
  /** 途切れの保留中の情報（なければ null）。 */
  pendingGap: PendingGap;
  /** 見分けの結果を最後に受け取った時刻（なければ null。見分けなしを渡されたときは更新しない）。本物の時刻なので、ずらさない */
  lastObservedAt: number | null;
  /** 上限なしで、120 分を過ぎてから「見分けていない」に入ったか（D6。結果の上限の行を M21 にする） */
  noDetectAfterLimit: boolean;
  endedAt: number | null;
  endReason: EndReason | null;
}>;

export type SessionOutcome =
  | {
      recorded: true;
      playedAt: string;
      /**
       * 記録・表示の大きい数字（FR4.1・FR9.1）。始めてから終わるまでの実時間（startedAt 〜 endedAt）。
       * 終わった理由に関わらず同じ出し方にそろえる。上限で終わったときは上限ちょうど。
       */
      durationMs: number;
      /** カメラを使ったか（結果を一度でも受け取った遊びだけ true） */
      cameraUsed: boolean;
      /** ネコ・人間の見ていた時間（endedAt まで。最後の途切れは入れない）。カメラを使っていない遊びは 0 */
      catDurationMs: number;
      humanDurationMs: number;
      /** 上限に達して終わったとき（playCap は上限の分、noCameraLimit は 120）だけ入る */
      cappedAtMinutes?: number;
    }
  | { recorded: false };

export function startSession(now: number, prefs: PlayPrefs): PlaySession {
  const { playCapMinutes, absentEndSeconds } = prefs;
  if (!Number.isFinite(absentEndSeconds) || absentEndSeconds <= 0) {
    throw new RangeError(`absentEndSeconds must be positive: ${absentEndSeconds}`);
  }
  if (playCapMinutes !== null && (!Number.isFinite(playCapMinutes) || playCapMinutes <= 0)) {
    throw new RangeError(`playCapMinutes must be positive or null: ${playCapMinutes}`);
  }
  return {
    phase: 'waiting',
    startedAt: now,
    playCapMs: playCapMinutes === null ? null : playCapMinutes * 60_000,
    absentEndMs: absentEndSeconds * 1000,
    lookMode: 'not_detecting',
    notDetectingSince: now,
    absenceAnchorAt: now,
    cameraMode: 'not_used',
    firstTouchAt: null,
    lastTouchAt: null,
    menuOpenedAt: null,
    catAccumulatedMs: 0,
    humanAccumulatedMs: 0,
    activeWatch: null,
    pendingGap: null,
    lastObservedAt: null,
    noDetectAfterLimit: false,
    endedAt: null,
    endReason: null,
  };
}

/** ネコが触った（「α」でなかった指の動き）。見分けている間は、ネコがいる印として「いなくなってから」の数えも戻す（今と同じ）。 */
export function catTouch(s: PlaySession, now: number): PlaySession {
  if (s.phase === 'ended') return s;
  const firstTouchAt = s.firstTouchAt ?? now;
  const lastTouchAt = Math.max(s.lastTouchAt ?? now, now);
  if (s.phase === 'menu') {
    // 自動で終わる判定は止めたまま。起点は閉じたときに決める。
    return { ...s, firstTouchAt, lastTouchAt };
  }
  return {
    ...s,
    phase: 'playing',
    firstTouchAt,
    lastTouchAt,
    absenceAnchorAt: Math.max(s.absenceAnchorAt, now),
  };
}

type Accumulated = Pick<PlaySession, 'catAccumulatedMs' | 'humanAccumulatedMs' | 'activeWatch'>;

/** 確定した対象の区間を at の時点までで打ち切り、積算する。 */
function settleActive(s: PlaySession, at: number): Accumulated {
  if (s.activeWatch === null) return { catAccumulatedMs: s.catAccumulatedMs, humanAccumulatedMs: s.humanAccumulatedMs, activeWatch: null };
  const elapsed = Math.max(0, at - s.activeWatch.since);
  if (s.activeWatch.subject === 'cat') {
    return { catAccumulatedMs: s.catAccumulatedMs + elapsed, humanAccumulatedMs: s.humanAccumulatedMs, activeWatch: null };
  }
  return { catAccumulatedMs: s.catAccumulatedMs, humanAccumulatedMs: s.humanAccumulatedMs + elapsed, activeWatch: null };
}

/** 終わらせる（endedAt で数えている区間を打ち切り、途切れの保留を捨てる。最後の途切れは入れない。FR4.5） */
function endSession(s: PlaySession, reason: EndReason, endedAt: number): PlaySession {
  return { ...s, ...settleActive(s, endedAt), pendingGap: null, phase: 'ended', endedAt, endReason: reason, menuOpenedAt: null };
}

/**
 * 時間の終わり（上限・120 分）に達していれば、そのわけと「終わる時刻」を返す（WF2 の 3・4。メニューを閉じたとき・後ろに回ったときも同じ）。
 * 終わる時刻は処理した時刻ではなく、終わるはずだった時刻（tick が遅れても、後ろにいた時間や 5 秒の待ちが遊んだ時間に入らない）。
 */
function timeLimitEnd(s: PlaySession, now: number): { reason: 'playCap' | 'noCameraLimit'; at: number } | null {
  if (s.playCapMs !== null) {
    if (now - s.startedAt >= s.playCapMs) return { reason: 'playCap', at: s.startedAt + s.playCapMs };
    return null;
  }
  if (s.lookMode === 'not_detecting' && now - s.startedAt >= NO_CAMERA_LIMIT_MS) {
    return { reason: 'noCameraLimit', at: Math.max(s.startedAt + NO_CAMERA_LIMIT_MS, s.notDetectingSince) };
  }
  return null;
}

/**
 * カメラの見分け結果を受け取る（WF3。`observation` が null のときは見分けなし）。
 *
 * 見分けなし：見分けている間だけ働く。not_detecting にし、notDetectingSince を最後に結果を受けた時刻にする。
 * 数えていた対象を最後に結果を受けた時刻で打ち切り、途切れの保留を捨てる（見分けなしの間と、知らせが来るまでの 5 秒は入れない）。
 * 上限なしで、最後に結果を受けた時刻が遊び始めから 120 分以上なら noDetectAfterLimit（D6）。
 */
export function observeLook(s: PlaySession, now: number, observation: LookObservation | null): PlaySession {
  if (s.phase === 'ended') return s;

  if (observation === null) {
    if (s.lookMode === 'not_detecting') return s;
    const lastAt = s.lastObservedAt ?? now;
    return {
      ...s,
      ...settleActive(s, lastAt),
      pendingGap: null,
      lookMode: 'not_detecting',
      notDetectingSince: lastAt,
      noDetectAfterLimit: s.playCapMs === null && lastAt - s.startedAt >= NO_CAMERA_LIMIT_MS,
    };
  }

  // 結果を受け取った：used・lastObservedAt・detecting（戻ったときは、見分けていなかった間を「いなくなってから」に数えない）
  const returning = s.lookMode === 'not_detecting';
  const base: PlaySession = {
    ...s,
    cameraMode: 'used',
    lastObservedAt: now,
    ...(returning ? { lookMode: 'detecting' as const, absenceAnchorAt: now, noDetectAfterLimit: false } : {}),
  };

  if (s.phase === 'menu') {
    // メニュー中は数えない（FR4.3）。数えていた対象はここで打ち切り、途切れの保留は捨てる
    return { ...base, ...settleActive(s, now), pendingGap: null };
  }

  const catIn = observation.cat === 'looking' || observation.cat === 'visible_unknown'; // D1：映っている（見ているかは分からない）もネコの時間
  const humanIn = observation.human === 'looking';
  const subject: LookSubject | null = catIn ? 'cat' : humanIn ? 'human' : null; // ネコと人間の両方が見ているときもネコ（FR4.2）
  const someoneThere = observation.cat !== 'absent' || observation.human !== 'absent';

  let counted: Accumulated & { pendingGap: PendingGap };
  if (subject === null) {
    // 対象なし：数えていた対象を打ち切り、途切れの保留を始める（まだ保留していなければ。何も数えていなければ保留しない）
    counted = { ...settleActive(s, now), pendingGap: s.pendingGap ?? (s.activeWatch ? { owner: s.activeWatch.subject, lostAt: now } : null) };
  } else if (s.activeWatch?.subject === subject) {
    counted = { catAccumulatedMs: s.catAccumulatedMs, humanAccumulatedMs: s.humanAccumulatedMs, activeWatch: s.activeWatch, pendingGap: s.pendingGap };
  } else {
    // 別の対象（または何も数えていない）から、対象が決まった。前の対象を打ち切り、同じ対象が 5 秒以内に戻ったときだけ途切れを入れる（D7・FR7.4）
    const settled = settleActive(s, now);
    const gap = s.pendingGap;
    const gapMs = gap !== null && gap.owner === subject && now - gap.lostAt <= GAP_MS ? now - gap.lostAt : 0;
    counted = {
      catAccumulatedMs: settled.catAccumulatedMs + (subject === 'cat' ? gapMs : 0),
      humanAccumulatedMs: settled.humanAccumulatedMs + (subject === 'human' ? gapMs : 0),
      activeWatch: { subject, since: now },
      pendingGap: null,
    };
  }

  if (someoneThere) {
    // 続ける：「いなくなってから」の数えを戻す
    return { ...base, ...counted, phase: 'playing', absenceAnchorAt: now };
  }
  // 誰もいない：absenceAnchorAt は動かさない（いなくなってから absentEnd で終わる）
  return { ...base, ...counted };
}

/** カメラの状態（WF4）：許可を断られた・部品がない、を覚える。一度でも結果を受け取った遊び（used）は、そのまま used */
export function noteCameraStatus(s: PlaySession, status: 'denied' | 'unsupported'): PlaySession {
  if (s.phase === 'ended' || s.cameraMode === 'used' || s.cameraMode === status) return s;
  return { ...s, cameraMode: status };
}

/** 「α」を認識した → 飼い主メニューを開く。 */
export function openMenu(s: PlaySession, now: number): PlaySession {
  if (s.phase !== 'waiting' && s.phase !== 'playing') return s;
  // メニューを開いている間はネコも人間も数えない（FR4.3）。開いた時点までで打ち切る。途切れの途中なら、その途切れは入れない（FR4.4）
  return { ...s, ...settleActive(s, now), pendingGap: null, phase: 'menu', menuOpenedAt: now };
}

/**
 * 「遊びに戻る」または 10 秒操作なし → メニューを閉じ、閉じた時刻から「いなくなってから」を数え直す。
 * メニューを開いたまま上限（または見分けていない間の 120 分）を過ぎていたら、閉じた時点で終わる（終わる時刻は WF2 の表のとおり）。
 */
export function closeMenu(s: PlaySession, now: number): PlaySession {
  if (s.phase !== 'menu') return s;
  const limit = timeLimitEnd(s, now);
  if (limit !== null) return endSession(s, limit.reason, limit.at);
  return {
    ...s,
    phase: s.firstTouchAt === null ? 'waiting' : 'playing',
    menuOpenedAt: null,
    absenceAnchorAt: now,
  };
}

/** 「遊びを終える」。 */
export function endByOwner(s: PlaySession, now: number): PlaySession {
  if (s.phase === 'ended') return s;
  return endSession(s, 'owner', now);
}

/**
 * アプリが後ろに回った（WF7）。後ろに回る前に、上限（上限なしなら 120 分）の時刻をもう過ぎていたら、そのわけで終える
 * （終わる時刻はそのわけの時刻）。そうでなければ background で、後ろに回った時刻 now で終える。
 * Android で許可を聞いている間は、これを呼ばない（呼び手が `shiftAfterPause` に回す。SD4）。
 */
export function endByBackground(s: PlaySession, now: number): PlaySession {
  if (s.phase === 'ended') return s;
  const limit = timeLimitEnd(s, now);
  if (limit !== null) return endSession(s, limit.reason, limit.at);
  return endSession(s, 'background', now);
}

/**
 * 時間を進める。自動で終わる・メニューが自動で閉じるのはここで決まる（WF2）。
 * fingersDown が true（指が画面に触れたまま）なら、自動では終わらない（指を離した次の tick で決める）。
 * 画面に触らない時間では終わらない（見分けていない間。FR7.5）。
 */
export function tick(s: PlaySession, now: number, fingersDown = false): PlaySession {
  if (s.phase === 'menu') {
    if (s.menuOpenedAt !== null && now - s.menuOpenedAt >= MENU_AUTO_CLOSE_MS) {
      return closeMenu(s, s.menuOpenedAt + MENU_AUTO_CLOSE_MS);
    }
    return s;
  }
  if (s.phase === 'ended' || fingersDown) return s;
  const limit = timeLimitEnd(s, now);
  if (limit !== null) return endSession(s, limit.reason, limit.at);
  if (s.lookMode === 'detecting' && now - s.absenceAnchorAt >= s.absentEndMs) {
    return endSession(s, 'absent', now);
  }
  return s;
}

/**
 * 後ろにいた長さぶん、遊びの時刻をずらす（SD4。Android で許可を聞いている間に後ろに回り、前に戻ったとき）。
 * 数える起点になる時刻を、すべて deltaMs だけ後ろへずらす：`startedAt`・`notDetectingSince`・`absenceAnchorAt`・
 * `menuOpenedAt`（開いているとき）・数えている対象の始めの時刻・途切れの保留の時刻（あるとき）。
 * `firstTouchAt`・`lastTouchAt`・`lastObservedAt` は本物の時刻なので変えない。
 * 終わっているとき・deltaMs が 0 以下（または数でない）のときは何もしない。
 * `durationMs = endedAt − startedAt` は変わらない（後ろにいた時間は、遊んだ時間に入らない）。
 */
export function shiftAfterPause(s: PlaySession, deltaMs: number): PlaySession {
  if (s.phase === 'ended' || !Number.isFinite(deltaMs) || deltaMs <= 0) return s;
  return {
    ...s,
    startedAt: s.startedAt + deltaMs,
    notDetectingSince: s.notDetectingSince + deltaMs,
    absenceAnchorAt: s.absenceAnchorAt + deltaMs,
    menuOpenedAt: s.menuOpenedAt === null ? null : s.menuOpenedAt + deltaMs,
    activeWatch: s.activeWatch === null ? null : { subject: s.activeWatch.subject, since: s.activeWatch.since + deltaMs },
    pendingGap: s.pendingGap === null ? null : { owner: s.pendingGap.owner, lostAt: s.pendingGap.lostAt + deltaMs },
  };
}

/**
 * 飼い主メニューに出す「遊んだ時間」（B-14。FR3.4）：始めてから、メニューを開いた時刻までの時間（ミリ秒）。
 * 結果の大きい数字（`elapsedMs` = endedAt − startedAt）と同じ数え方で、終わりの時刻がメニューを開いた時刻になるだけ。
 * メニューを開いている間は、開いた時刻で止まる（now が進んでも変わらない）。メニューが開いていないときは now までを数える。
 * ネコの数・触った回数には関係しない（触られなくても、見られなくても、始めてからの時間は進む）。
 * 負の数・数でない値は 0 にする（時計の戻り・壊れた入力でも、画面に NaN を出さない）。
 */
export function elapsedAtMenuMs(s: PlaySession, now: number): number {
  const until = s.menuOpenedAt ?? now;
  const elapsed = until - s.startedAt;
  return Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
}

/**
 * 対象ひとつの見ていた時間（ミリ秒。FR4.1〜FR4.5）。
 * 数えている区間（activeWatch）がまだ続いている場合は、now までを数える。
 * 途切れの保留（pendingGap）の間に遊びが終わった場合は、その途切れの分は数えない（最後の途切れは入れない。FR4.5）。
 */
function watchedMs(s: PlaySession, subject: LookSubject, now: number): number {
  const accumulated = subject === 'cat' ? s.catAccumulatedMs : s.humanAccumulatedMs;
  if (s.activeWatch?.subject !== subject) return accumulated;
  return accumulated + Math.max(0, now - s.activeWatch.since);
}

/** ネコが見ていた時間（ミリ秒）。カメラを使わない遊びでは 0。 */
export function catWatchedMs(s: PlaySession, now: number = s.endedAt ?? s.lastObservedAt ?? s.startedAt): number {
  return watchedMs(s, 'cat', now);
}

/** 人間が見ていた時間（ミリ秒）。カメラを使わない遊びでは 0。 */
export function humanWatchedMs(s: PlaySession, now: number = s.endedAt ?? s.lastObservedAt ?? s.startedAt): number {
  return watchedMs(s, 'human', now);
}

/** メニューが自動で閉じるまでの残り秒数（表示用、切り上げ）。 */
export function menuSecondsLeft(s: PlaySession, now: number): number {
  if (s.phase !== 'menu' || s.menuOpenedAt === null) return 0;
  return Math.max(0, Math.ceil((MENU_AUTO_CLOSE_MS - (now - s.menuOpenedAt)) / 1000));
}

/**
 * 始めてから終わるまでの実時間（ミリ秒。FR4.1・FR9.1）。まだ終わっていなければ 0。
 * 上限で終わったときは上限ちょうど（終わる時刻が「遊び始め ＋ 上限」のため）。
 */
export function elapsedMs(s: PlaySession): number {
  if (s.endedAt === null) return 0;
  return Math.max(0, s.endedAt - s.startedAt);
}

/** 上限の分（結果・記録の表示用）：playCap は上限、noCameraLimit は 120。ほかは undefined */
function cappedAtMinutesOf(s: PlaySession): number | undefined {
  if (s.endReason === 'playCap' && s.playCapMs !== null) return Math.round(s.playCapMs / 60_000);
  if (s.endReason === 'noCameraLimit') return NO_CAMERA_LIMIT_MS / 60_000;
  return undefined;
}

/**
 * 触らず・見えた時間も 0 の遊びを、記録にする最短の長さ（ミリ秒。0.4.0 の B-75。BR5.1）。
 * 始めてから終わるまでの時間がこれ以上（ちょうどを含む）なら記録にする。これより短い遊びだけ記録にしない。
 * 触れた遊び・見えた時間がある遊びは、何秒でも記録になる（この長さの決めは当てない）。
 */
export const MIN_UNTOUCHED_RECORD_MS = 10_000;

/**
 * 終わった遊びを記録にするか（WF5。0.4.0 の B-75 で、触らない遊びの扱いを直した。BR1.1〜BR1.5）。
 * 次のどれかなら記録にする。どれでもなければ記録にしない（ごく短い、触らず見えもしなかった遊びだけ）。
 * - 触っている（firstTouchAt がある）：何秒でも記録にする
 * - カメラを使った遊び（used）で、ネコか人間の時間が 0 より大きい：何秒でも記録にする
 * - 始めてから終わるまでの時間が MIN_UNTOUCHED_RECORD_MS 以上（触らなくても、カメラを使わなくても）
 * 時間は、数でない・負なら 0 として比べる（`elapsedMs` 自体は直さない。記録の durationMs は今までどおり）。
 * 大きい数字（durationMs）は、どの場合も endedAt − startedAt。内わけは、カメラを使った遊びだけ（使っていないときは 0）。
 * 本物の記録も仮の記録（saveAwayDraft）も、この関数 1 つで決める（呼び手は直さない）。
 */
export function outcomeOf(s: PlaySession): SessionOutcome {
  const cappedAtMinutes = cappedAtMinutesOf(s);
  const used = s.cameraMode === 'used';
  const catDurationMs = used ? catWatchedMs(s) : 0;
  const humanDurationMs = used ? humanWatchedMs(s) : 0;
  const touched = s.firstTouchAt !== null;
  const seen = used && (catDurationMs > 0 || humanDurationMs > 0);
  const elapsed = elapsedMs(s);
  const safeElapsed = Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
  const longEnough = safeElapsed >= MIN_UNTOUCHED_RECORD_MS;
  if (!touched && !seen && !longEnough) return { recorded: false };
  return {
    recorded: true,
    playedAt: new Date(s.firstTouchAt ?? s.startedAt).toISOString(),
    durationMs: elapsedMs(s),
    cameraUsed: used,
    catDurationMs,
    humanDurationMs,
    cappedAtMinutes,
  };
}
