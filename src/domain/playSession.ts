/**
 * 遊び1回の状態と時間の数え方（FR2.1〜FR2.5, FR4.1〜FR4.7, FR5.1, FR3.2）。
 * 時刻（ミリ秒）はすべて引数で受け取る。状態は変更せず、新しい状態を返す。
 *
 * 状態：
 *   waiting  … 始まったが、まだネコが触っていない／カメラで見分けられていない
 *   playing  … ネコが一度でも触った、またはカメラでネコ・人間が「見ている」「映っている」になった
 *   menu     … 飼い主メニューを開いている（自動で終わる判定は止める）
 *   ended    … 終わった
 *
 * 時間の数え方（タッチだけ、カメラなし）：
 *   - 遊んだ時間 = ネコが最初に触った時刻 〜 最後に触った時刻
 *   - 自動で終わるまでの起点 = 待機中は開始時刻、遊び中は最後に触った時刻、
 *     メニューを閉じたあとは閉じた時刻
 *   - メニュー中のネコのタッチは遊んだ時間に数えるが、メニューが自動で閉じるまでの数えは戻さない
 *   - 「α」と認識された指や、メニューのボタン操作は catTouch に渡さない（呼び出し側の責任）
 *   - 遊びの長さの上限（FR2.3）。飼い主が設定で選べる（1〜120分、または「上限なし」）。
 *     カメラを使う・使わないに関わらず同じ上限を適用する（v0.2 のこの直し：以前はカメラを
 *     使わない遊びには上限がなかったが、飼い主が選んだ上限は常に効く形に変える）
 *
 * カメラの見分け結果の扱い（FR2 の表、requirements.md）：
 *   - ネコが「見ている」：続ける・終わりの数えを止める・ネコの時間に入れる（確定）
 *   - ネコが「映っている」（見ていない）：続ける・終わりの数えを止める・人間の行に従う
 *     （人間も見ていなければ、どちらの時間にも確定では入れない＝途切れの保留。FR1.2 で下げた端末では
 *     ネコの「見ている」として扱う）
 *   - 人間が「見ている」（ネコは見ていない）：続ける・終わりの数えを止める・人間の時間に入れる（確定）
 *   - 人間が「映っている」だけ、または誰もいない：続けない・終わりの数えを進める（途切れの保留）
 *   - 見分けなし（FR1.4・FR1.5）：今までどおり、触らない時間で終わりを決める。途切れには入れない
 *   - ネコ・人間とも「見ている」なら、ネコだけに時間を入れる（FR4.2）
 *   - メニューを開いている間は、ネコも人間も数えない（FR4.3）
 *
 * 途切れ（FR4.4）の扱い：
 *   表の「※」の行（ネコが映っているだけ・人間が映っているだけ・誰もいない）になった瞬間、
 *   そのときまで確定していた対象（ネコ／人間／どちらも確定していなければ無し）を覚えておく
 *   （pendingOwner）。選んだ秒数（lookGraceMs）以内に、その対象（または、どちらかが）また
 *   「見ている」の確定状態に戻ったときは、外れていた間（途切れ）を、外れる前の対象の時間に
 *   入れる。選んだ秒数を超えたとき、確定する前に別の対象が確定したとき、見分けなしになったとき、
 *   途切れの途中でメニューを開いたとき、または戻らずに遊びが終わったときは、その途切れを入れない
 *   （FR4.4）。遊びが終わるときは最後の途切れを入れず、最後に確定していた時刻までを数える（FR4.5）。
 *   - 設定で選んだ上限（maxDurationMs。null なら上限なし）で終わる。メニューを開いたまま
 *     上限になったときは、メニューを閉じた時点で終わる（FR2.3）
 */

export type PlayPhase = 'waiting' | 'playing' | 'menu' | 'ended';
export type EndReason = 'idle' | 'owner' | 'maxDuration';

export const MENU_AUTO_CLOSE_MS = 10_000;

/** 見分けの対象。 */
export type LookSubject = 'cat' | 'human';

/** 対象ひとつぶんの、現在の見ている状態（カメラから）。見分けなしは null（呼び出し側が渡さない）。 */
export type LookObservation = Readonly<{
  cat: 'looking' | 'visible' | 'absent';
  human: 'looking' | 'visible' | 'absent';
}>;

/**
 * 確定した対象（ネコ／人間）の、現在数えている区間。確定している対象がなければ null。
 * ネコ・人間とも「見ている」のときはネコだけが確定する（FR4.2）。
 */
type ActiveWatch = Readonly<{ subject: LookSubject; since: number }> | null;

/** 途切れの保留（表の「※」の行の間）。確定していた対象がなければ null（＝そもそも入れようがない）。 */
type PendingGap = Readonly<{ owner: LookSubject; lostAt: number }> | null;

export type PlaySession = Readonly<{
  phase: PlayPhase;
  idleMs: number;
  startedAt: number;
  firstTouchAt: number | null;
  lastTouchAt: number | null;
  /** 自動で終わるまでを数える起点 */
  idleAnchorAt: number;
  menuOpenedAt: number | null;
  endedAt: number | null;
  endReason: EndReason | null;
  /** カメラを使う遊びか（FR2.2・FR4.4 の挙動が有効になる）。 */
  cameraEnabled: boolean;
  /** 途切れをもとの状態に含める長さ（ミリ秒。FR7.1）。 */
  lookGraceMs: number;
  /** 遊びの長さの上限（ミリ秒。FR2.3）。飼い主の設定次第で、カメラの有無に関わらず適用する。null は上限なし。 */
  maxDurationMs: number | null;
  /** ネコ・人間それぞれに、これまで確定して積算した時間（ミリ秒）。 */
  catAccumulatedMs: number;
  humanAccumulatedMs: number;
  /** 今、確定して数えている区間（なければ null）。 */
  activeWatch: ActiveWatch;
  /** 途切れの保留中の情報（なければ null）。 */
  pendingGap: PendingGap;
  /**
   * 最後に「見分けの結果が得られた」時刻（observeLook に observation（null 以外）が
   * 渡された最後の時刻。FR4.5「最後に見分けた時刻まで」はこれを指す）。
   * 一度も結果を受け取っていなければ null（FR1.5：カメラが使えない端末もこのまま）。
   * 見分けなし（observation が null）を渡されたときは更新しない。
   */
  lastObservedAt: number | null;
}>;

export type SessionOutcome =
  | {
      recorded: true;
      playedAt: string;
      /**
       * 記録・表示の大きい数字（FR4.1・FR9.1。v0.2 ループバック2）。始めてから終わるまでの
       * 実時間（startedAt 〜 endedAt）。終わった理由（飼い主が終えた・いなくなって終わった・
       * 上限に達して終わった）に関わらず同じ出し方にそろえる。上限で終わったときは上限ちょうど。
       */
      durationMs: number;
      /**
       * カメラを使ったか（FR9.1。v0.2 ループバック2）。結果画面・記録一覧で、ネコ・人間の
       * 内訳を出すか「分けていません」を出すかの判定に使う（ネコ・人間の時間が両方 0 でも、
       * カメラあり/なしを取り違えないため）。
       */
      cameraUsed: boolean;
      /** カメラを使う遊びのときだけ入る。カメラを使わない遊びでは undefined（v0.1 互換）。 */
      catDurationMs?: number;
      humanDurationMs?: number;
      /** 上限（分。FR2.3）に達して終わったときだけ入る。それ以外は undefined（結果画面・記録一覧の表示用）。 */
      cappedAtMinutes?: number;
    }
  | { recorded: false };

export type StartSessionOptions = {
  /** カメラを使う遊びにするか（FR2.2・FR4.4 を有効にする）。既定は false（v0.1 のタッチだけ）。 */
  cameraEnabled?: boolean;
  /** 途切れを見ていた時間に入れる長さ（秒。FR7.1）。既定は 60 秒。 */
  lookGraceSeconds?: number;
  /**
   * 遊びの長さの上限（分。FR2.3）。飼い主の設定（PlaySettings.playCapMinutes）から渡す。
   * カメラの有無に関わらず適用する。null は「上限なし」。既定は 5 分（settingsStore の初期値と同じ）。
   */
  maxDurationMinutes?: number | null;
};

export function startSession(now: number, idleSeconds: number, options: StartSessionOptions = {}): PlaySession {
  if (!Number.isFinite(idleSeconds) || idleSeconds <= 0) {
    throw new RangeError(`idleSeconds must be positive: ${idleSeconds}`);
  }
  const lookGraceSeconds = options.lookGraceSeconds ?? 60;
  if (!Number.isFinite(lookGraceSeconds) || lookGraceSeconds < 0) {
    throw new RangeError(`lookGraceSeconds must not be negative: ${lookGraceSeconds}`);
  }
  const maxDurationMinutes = options.maxDurationMinutes === undefined ? 5 : options.maxDurationMinutes;
  if (maxDurationMinutes !== null && (!Number.isFinite(maxDurationMinutes) || maxDurationMinutes <= 0)) {
    throw new RangeError(`maxDurationMinutes must be positive or null: ${maxDurationMinutes}`);
  }
  return {
    phase: 'waiting',
    idleMs: idleSeconds * 1000,
    startedAt: now,
    firstTouchAt: null,
    lastTouchAt: null,
    idleAnchorAt: now,
    menuOpenedAt: null,
    endedAt: null,
    endReason: null,
    cameraEnabled: options.cameraEnabled ?? false,
    lookGraceMs: lookGraceSeconds * 1000,
    maxDurationMs: maxDurationMinutes === null ? null : maxDurationMinutes * 60_000,
    catAccumulatedMs: 0,
    humanAccumulatedMs: 0,
    activeWatch: null,
    pendingGap: null,
    lastObservedAt: null,
  };
}

/** ネコが触った（「α」でなかった指の動き）。 */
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
    idleAnchorAt: Math.max(s.idleAnchorAt, now),
  };
}

/** 確定した対象の区間を now の時点までで打ち切り、積算する。 */
function settleActive(s: PlaySession, now: number): Pick<PlaySession, 'catAccumulatedMs' | 'humanAccumulatedMs' | 'activeWatch'> {
  if (s.activeWatch === null) return { catAccumulatedMs: s.catAccumulatedMs, humanAccumulatedMs: s.humanAccumulatedMs, activeWatch: null };
  const elapsed = Math.max(0, now - s.activeWatch.since);
  if (s.activeWatch.subject === 'cat') {
    return { catAccumulatedMs: s.catAccumulatedMs + elapsed, humanAccumulatedMs: s.humanAccumulatedMs, activeWatch: null };
  }
  return { catAccumulatedMs: s.catAccumulatedMs, humanAccumulatedMs: s.humanAccumulatedMs + elapsed, activeWatch: null };
}

/**
 * カメラの見分け結果を受け取る（FR1.1〜FR1.4, FR2.1〜FR2.5, FR4.1〜FR4.5）。
 * `observation` が null のときは見分けなし（FR1.4・FR1.5）として扱う：続き方は今までどおり
 * 触らない時間（idleMs）で決め、確定していた区間は打ち切り、途切れの保留も諦める（途切れに入れない）。
 *
 * 確定する対象（FR2 の表）：
 *   - ネコが「見ている」→ cat（ネコ・人間とも見ているときもネコ。FR4.2）
 *   - 人間が「見ている」（ネコは見ていない）→ human
 *   - それ以外（ネコが映っているだけ・人間が映っているだけ・誰もいない）→ 確定なし（途切れの保留）
 *
 * 途切れ（FR4.4）：確定なしになった瞬間に、それまで確定していた対象を pendingGap として覚える。
 * lookGraceMs 以内に確定に戻ったときは、途切れの時間を pendingGap.owner の時間に入れる（対象が
 * 変わっても owner の時間に入る。例：ネコの途切れの最中に人間が確定しても、途切れ分はネコに入る）。
 */
export function observeLook(s: PlaySession, now: number, observation: LookObservation | null): PlaySession {
  if (s.phase === 'ended' || !s.cameraEnabled) return s;
  const menuOpen = s.phase === 'menu';

  if (observation === null) {
    // 見分けなし：確定していた区間は打ち切り、途切れの保留も諦める（FR1.4・FR4.4）。
    // lastObservedAt は更新しない（見分けの結果を受け取ったわけではないため）。
    return { ...s, ...settleActive(s, now), pendingGap: null };
  }

  const catLooking = observation.cat === 'looking';
  const humanLooking = observation.human === 'looking' && !catLooking; // FR4.2：両方見ているときはネコだけ
  const confirmedSubject: LookSubject | null = catLooking ? 'cat' : humanLooking ? 'human' : null;
  // ネコが「見ている」か「映っている」間は続ける（FR2 の表）。人間が「見ている」間も続ける。
  const anyoneLookingOrVisible = catLooking || observation.cat === 'visible' || observation.human !== 'absent';

  if (menuOpen) {
    // メニュー中は数えない（FR4.3）。確定区間はここまでで打ち切り、途切れの途中なら諦める（FR4.4）。
    return { ...s, ...settleActive(s, now), pendingGap: null, lastObservedAt: now };
  }

  let next: Pick<PlaySession, 'catAccumulatedMs' | 'humanAccumulatedMs' | 'activeWatch' | 'pendingGap'>;
  if (confirmedSubject === null) {
    // 確定なし（※の行）：確定区間を打ち切り、途切れの保留を始める（まだ保留していなければ）
    const settled = settleActive(s, now);
    const pendingGap: PendingGap = s.pendingGap ?? (s.activeWatch ? { owner: s.activeWatch.subject, lostAt: now } : null);
    next = { ...settled, pendingGap };
  } else if (s.activeWatch?.subject === confirmedSubject) {
    // すでに同じ対象を数えている
    next = { catAccumulatedMs: s.catAccumulatedMs, humanAccumulatedMs: s.humanAccumulatedMs, activeWatch: s.activeWatch, pendingGap: s.pendingGap };
  } else {
    // 別の対象（または何も確定していない状態）から、確定した対象に変わった
    const settled = settleActive(s, now); // 直前に確定していたものがあれば打ち切る（通常は無い想定）
    if (s.pendingGap !== null && now - s.pendingGap.lostAt <= s.lookGraceMs) {
      // 途切れ以内に戻った（FR4.4）。途切れの時間（lostAt 〜 now）を pendingGap.owner に入れ、
      // 新しい確定区間は now から始める（途切れの分はここで積算済みなので、二重に数えない）
      const gapMs = now - s.pendingGap.lostAt;
      const owner = s.pendingGap.owner;
      const catAccumulatedMs = settled.catAccumulatedMs + (owner === 'cat' ? gapMs : 0);
      const humanAccumulatedMs = settled.humanAccumulatedMs + (owner === 'human' ? gapMs : 0);
      next = { catAccumulatedMs, humanAccumulatedMs, activeWatch: { subject: confirmedSubject, since: now }, pendingGap: null };
    } else {
      next = { ...settled, activeWatch: { subject: confirmedSubject, since: now }, pendingGap: null };
    }
  }

  if (anyoneLookingOrVisible) {
    // 続ける・終わりの数えを止める（FR2.1）
    return { ...s, ...next, phase: 'playing', idleAnchorAt: Math.max(s.idleAnchorAt, now), lastObservedAt: now };
  }
  // 人間が「映っている」だけ、または誰もいない：続けない・終わりの数えを進める（idleAnchorAt は動かさない）
  return { ...s, ...next, lastObservedAt: now };
}

/** 「α」を認識した → 飼い主メニューを開く。 */
export function openMenu(s: PlaySession, now: number): PlaySession {
  if (s.phase !== 'waiting' && s.phase !== 'playing') return s;
  // メニューを開いている間はネコも人間も数えない（FR4.3）。開いた時点までで打ち切る。
  // 途切れの途中でメニューを開いたら、その途切れは入れない（FR4.4）ので pendingGap もここで諦める。
  return { ...s, ...settleActive(s, now), pendingGap: null, phase: 'menu', menuOpenedAt: now };
}

/**
 * 「遊びに戻る」または10秒操作なし → メニューを閉じ、閉じた時刻から数え直す。
 * メニューを開いたまま上限（maxDurationMs）を過ぎていたら、閉じた時点で終わる（FR2.3 の例外）。
 */
export function closeMenu(s: PlaySession, now: number): PlaySession {
  if (s.phase !== 'menu') return s;
  if (s.maxDurationMs !== null && now - s.startedAt >= s.maxDurationMs) {
    return { ...s, phase: 'ended', endedAt: now, endReason: 'maxDuration', menuOpenedAt: null };
  }
  return {
    ...s,
    phase: s.firstTouchAt === null ? 'waiting' : 'playing',
    menuOpenedAt: null,
    idleAnchorAt: now,
  };
}

/** 「遊びを終える」。 */
export function endByOwner(s: PlaySession, now: number): PlaySession {
  if (s.phase === 'ended') return s;
  return { ...s, phase: 'ended', endedAt: now, endReason: 'owner', menuOpenedAt: null };
}

/**
 * 時間を進める。自動で終わる・メニューが自動で閉じるのはここで決まる。
 * fingersDown が true（指が画面に触れたまま）なら、自動では終わらない。
 *
 * 遊びの長さの上限（maxDurationMs。飼い主の設定、FR2.3）に達したら終わる。カメラの有無に
 * 関わらず適用する。メニューを開いたまま上限になったときは、ここでは終わらせず、メニューを
 * 閉じた時点で終わらせる（下記の例外）。
 */
export function tick(s: PlaySession, now: number, fingersDown = false): PlaySession {
  if (s.phase === 'menu') {
    if (s.menuOpenedAt !== null && now - s.menuOpenedAt >= MENU_AUTO_CLOSE_MS) {
      return closeMenu(s, s.menuOpenedAt + MENU_AUTO_CLOSE_MS);
    }
    return s;
  }
  if (s.phase === 'ended' || fingersDown) return s;
  if (s.maxDurationMs !== null && now - s.startedAt >= s.maxDurationMs) {
    return { ...s, phase: 'ended', endedAt: now, endReason: 'maxDuration' };
  }
  if (now - s.idleAnchorAt >= s.idleMs) {
    return { ...s, phase: 'ended', endedAt: now, endReason: 'idle' };
  }
  return s;
}

/** 遊んだ時間（最初〜最後のタッチ）。触られていなければ 0。カメラを使わない遊びで使う。 */
export function playedMs(s: PlaySession): number {
  if (s.firstTouchAt === null || s.lastTouchAt === null) return 0;
  return s.lastTouchAt - s.firstTouchAt;
}

/**
 * 対象ひとつの見ていた時間（ミリ秒。FR4.1〜FR4.5）。
 * 確定区間（activeWatch）がまだ続いている場合は、now までを数える
 * （呼び出し側が、終わった時刻・最後に見分けた時刻などを now として渡す。FR4.5）。
 * 途切れの判定待ち（pendingGap）の間に遊びが終わった場合は、その途切れの分は数えない
 * （最後の途切れは入れない。FR4.5）。
 */
function watchedMs(s: PlaySession, subject: LookSubject, now: number): number {
  const accumulated = subject === 'cat' ? s.catAccumulatedMs : s.humanAccumulatedMs;
  if (s.activeWatch?.subject !== subject) return accumulated;
  return accumulated + Math.max(0, now - s.activeWatch.since);
}

/** ネコが見ていた時間（ミリ秒。FR4.1・FR4.2・FR4.5）。カメラを使わない遊びでは 0。 */
export function catWatchedMs(s: PlaySession, now: number = s.endedAt ?? s.lastObservedAt ?? s.startedAt): number {
  return watchedMs(s, 'cat', now);
}

/** 人間が見ていた時間（ミリ秒。FR4.1・FR4.2・FR4.5）。カメラを使わない遊びでは 0。 */
export function humanWatchedMs(s: PlaySession, now: number = s.endedAt ?? s.lastObservedAt ?? s.startedAt): number {
  return watchedMs(s, 'human', now);
}

/** 自動で終わるまでの残り（メニュー中・終了後は null）。 */
export function remainingIdleMs(s: PlaySession, now: number): number | null {
  if (s.phase !== 'waiting' && s.phase !== 'playing') return null;
  return Math.max(0, s.idleMs - (now - s.idleAnchorAt));
}

/** メニューが自動で閉じるまでの残り秒数（表示用、切り上げ）。 */
export function menuSecondsLeft(s: PlaySession, now: number): number {
  if (s.phase !== 'menu' || s.menuOpenedAt === null) return 0;
  return Math.max(0, Math.ceil((MENU_AUTO_CLOSE_MS - (now - s.menuOpenedAt)) / 1000));
}

/**
 * 始めてから終わるまでの実時間（ミリ秒。FR4.1・FR9.1。v0.2 ループバック2）。
 * まだ終わっていなければ 0。上限（FR2.3）で終わったときは上限ちょうどになる
 * （tick・closeMenu が、上限に達した時刻を endedAt にするため）。
 */
export function elapsedMs(s: PlaySession): number {
  if (s.endedAt === null) return 0;
  return Math.max(0, s.endedAt - s.startedAt);
}

/**
 * 終わった遊びを記録にするか。
 * - カメラを使わない遊び、またはカメラを試みたが一度も見分けの結果が得られなかった端末
 *   （FR1.5：カメラが使えない端末は見分けなしと同じに動く）：一度も触られなかったら
 *   記録しない（v0.1 のまま。FR4.7）。触っていれば記録する
 * - カメラで一度でも見分けの結果が得られた遊び：1回でも触っていれば、見ていた時間が
 *   0 でも記録を作る（FR4.7）。触っておらず、ネコ・人間とも見ていた時間が 0 なら記録を作らない
 *
 * 記録・表示の大きい数字（durationMs）は、どの場合も「始めてから終わるまでの実時間」
 * （elapsedMs）にそろえる（FR4.1・FR9.1。v0.2 ループバック2）。カメラを使った遊びのときだけ、
 * その下に出す内訳として catDurationMs・humanDurationMs（見ていた時間）を入れる。cameraUsed で、
 * 内訳を出すか「分けていません」を出すかを判定する（ネコ・人間が両方 0 でも取り違えない）。
 */
export function outcomeOf(s: PlaySession): SessionOutcome {
  // 上限（FR2.3）に達して終わったときだけ、その分数を結果に入れる（表示用）。
  const cappedAtMinutes = s.endReason === 'maxDuration' && s.maxDurationMs !== null ? Math.round(s.maxDurationMs / 60_000) : undefined;
  const cameraUsed = s.cameraEnabled && s.lastObservedAt !== null;
  if (!cameraUsed) {
    // カメラなし・断られた・使えない端末：一度も触らなければ記録しない（FR4.7）。
    // 触っていれば、始めてから終わるまでの実時間を記録する（内訳は出さない。FR3.3）。
    if (s.firstTouchAt === null) return { recorded: false };
    return {
      recorded: true,
      playedAt: new Date(s.firstTouchAt).toISOString(),
      durationMs: elapsedMs(s),
      cameraUsed: false,
      cappedAtMinutes,
    };
  }
  const catDurationMs = catWatchedMs(s);
  const humanDurationMs = humanWatchedMs(s);
  const touched = s.firstTouchAt !== null;
  if (!touched && catDurationMs === 0 && humanDurationMs === 0) return { recorded: false };
  const playedAtMs = s.firstTouchAt ?? s.startedAt;
  return {
    recorded: true,
    playedAt: new Date(playedAtMs).toISOString(),
    durationMs: elapsedMs(s),
    cameraUsed: true,
    catDurationMs,
    humanDurationMs,
    cappedAtMinutes,
  };
}
