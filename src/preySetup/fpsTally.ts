/**
 * U9 コマ数の数える関数と、測りの判定（LC11 の純粋な部分。PD9・PD10。cicd-pipeline.md の 0 章の行 1・4・5）。
 * 窓は、1 秒ごとのコマ数の並びを持つので、あとから線を変えて数え直せる（`lowSecondsAt`）。線は引数で受け、表（`MEASURE_LINES`）を直接読まない。
 * 数え方は U1 の `FpsMeter`（`framesPerSecond`・`secondsOf`）と同じ。床 30 のとき、`foldSecond` と同じ結果になる（PT-10）。
 * 判定の順（`classifyRun`）：A：測る前に決まっていた `invalid`（条件票の ×〔窓の 60 秒以上前に書いたものだけ〕・`build debug`）。
 * B：Aでなく、判定した秒に下回った秒が許す数を超える、または平均が線未満 → `miss`（窓が短くても、短くなる前の値で決める）。
 * C：ほかは、窓が短い・動いていた見本の数が足りない → `invalid`。そうでなければ `pass`。
 */
import { framesPerSecond, secondsOf } from '../prey/FpsMeter';
import { avgLineOf, type MeasureLines } from './measureLines';

const SECOND_MS = 1_000;
/** 半端な最後の秒は、これ以上なら判定し、これ未満なら捨てる（捨てた長さは `tailMs`） */
const TAIL_JUDGE_MS = 500;
/** 条件票の × を「窓より前」と数える差（端末の時計と Mac の時計のずれを見込む。この文書の決めで、根拠の資料はない） */
export const BEFORE_WINDOW_MARGIN_MS = 60_000;

export type SecondRow = { fps: number; seconds: number };

export type Tally = {
  startMs: number;
  /** 最後に数えたコマの時刻 */
  lastMs: number;
  secondStartMs: number;
  secondFrames: number;
  frames: number;
  rows: SecondRow[];
};

export type TallyWindow = {
  durationMs: number;
  frames: number;
  avgFps: number;
  rows: readonly SecondRow[];
  tailMs: number;
  /** 窓の長さが有効の長さに届いた */
  valid: boolean;
  /** 1 秒ごとのコマ数の最低（1 秒もなければ -1） */
  lowest1s: number;
};

const finite = (v: unknown): v is number => {
  'worklet';
  return typeof v === 'number' && Number.isFinite(v);
};

export function openTally(startMs: number): Tally {
  'worklet';
  return { startMs, lastMs: startMs, secondStartMs: startMs, secondFrames: 0, frames: 0, rows: [] };
}

/** コマを 1 つ数える。時刻が戻る・数でないときは数えない */
export function addFrame(tally: Tally, tsMs: number): Tally {
  'worklet';
  if (!finite(tsMs) || tsMs < tally.lastMs) return tally;
  const frames = tally.frames + 1;
  const secondFrames = tally.secondFrames + 1;
  const elapsed = tsMs - tally.secondStartMs;
  if (elapsed < SECOND_MS) return { ...tally, lastMs: tsMs, frames, secondFrames };
  const row: SecondRow = { fps: framesPerSecond(secondFrames, elapsed), seconds: secondsOf(elapsed) };
  return { ...tally, lastMs: tsMs, frames, secondFrames: 0, secondStartMs: tsMs, rows: [...tally.rows, row] };
}

/** 窓を閉じる。最後の半端な秒は、0.5 秒以上なら判定し、未満なら捨てる */
export function closeTally(tally: Tally, endMs: number, minWindowMs: number): TallyWindow {
  'worklet';
  const end = finite(endMs) && endMs >= tally.lastMs ? endMs : tally.lastMs;
  const durationMs = Math.max(0, end - tally.startMs);
  const tailElapsed = Math.max(0, end - tally.secondStartMs);
  const rows = [...tally.rows];
  let tailMs = 0;
  if (tailElapsed >= TAIL_JUDGE_MS && tally.secondFrames > 0) {
    rows.push({ fps: framesPerSecond(tally.secondFrames, tailElapsed), seconds: 1 });
  } else {
    tailMs = tailElapsed;
  }
  const lowest1s = rows.length === 0 ? -1 : Math.min(...rows.map((r) => r.fps));
  return {
    durationMs,
    frames: tally.frames,
    avgFps: durationMs > 0 ? framesPerSecond(tally.frames, durationMs) : 0,
    rows,
    tailMs,
    valid: durationMs >= minWindowMs,
    lowest1s,
  };
}

/** 判定した秒のうち、1 秒ごとのコマ数が床を下回った秒の数（重みつき。床ちょうどは数えない） */
export function lowSecondsAt(window: TallyWindow, floorFps: number): number {
  return window.rows.reduce((sum, r) => (r.fps < floorFps ? sum + r.seconds : sum), 0);
}

export function judgedSeconds(window: TallyWindow): number {
  return window.rows.reduce((sum, r) => sum + r.seconds, 0);
}

export type RunResult = 'pass' | 'miss' | 'invalid';

export type RunConditions = {
  /** 条件票の × の項目（書いた時刻。ミリ秒） */
  crossedAtMs: readonly number[];
  build: 'release' | 'debug';
  /** 窓の中で、動いていた見本の数が足りていた（S7 は 7、S8 は 1） */
  enoughRunning: boolean;
  /** 窓の始まりの時刻（条件票の時刻と比べる） */
  windowStartMs: number;
};

/** 測る前に決まっていた `invalid` か（条件票の ×〔窓の 60 秒以上前〕・`build debug`） */
function invalidBeforeMeasure(conditions: RunConditions): boolean {
  if (conditions.build === 'debug') return true;
  return conditions.crossedAtMs.some((at) => at <= conditions.windowStartMs - BEFORE_WINDOW_MARGIN_MS);
}

export function classifyRun(window: TallyWindow, conditions: RunConditions, lines: MeasureLines, isTablet: boolean): RunResult {
  if (invalidBeforeMeasure(conditions)) return 'invalid';
  const low = lowSecondsAt(window, lines.floorFps);
  const averageMiss = window.frames > 0 && window.avgFps < avgLineOf(lines, isTablet);
  if (low > lines.lowSecondsAllowed || averageMiss) return 'miss';
  if (!window.valid || !conditions.enoughRunning) return 'invalid';
  return 'pass';
}

export type Hand = '1' | '2a' | '2b';
export type MeasuredRow = {
  /** 測った回の名前（例：S7-1） */
  id: string;
  /** 測った順 */
  seq: number;
  result: RunResult;
  /** この測りの前に入れた手（入れていなければ null） */
  afterHand: '2a' | '2b' | null;
};

export type NextHand = {
  /** `done`＝合格・`1`＝同じ回を測り直す・`2a`・`2b`＝手を入れてから測る・`stop-ask`＝本人に聞く・`stop-report`＝測るのをやめて本人に知らせる */
  next: 'done' | Hand | 'stop-ask' | 'stop-report';
  /** 測り直す回（`invalid` だけで、値のある行がない回） */
  remeasure: string[];
  screenOk: boolean;
};

const levelRank = (hand: MeasuredRow['afterHand']): number => (hand === null ? 0 : hand === '2a' ? 1 : 2);

/**
 * 次の手（PD10）。同じ回の測り直しで `pass` になっても、手を入れずに測り直した行は数えない（`miss` が残る）。
 * 手を入れたあとの行は数える。`pass` のあとの悪い測り直しは、先の `pass` を変えない。同じ回が 3 回続けて `invalid` なら `stop-report`。
 */
export function nextHand(rows: readonly MeasuredRow[]): NextHand {
  const ids = [...new Set(rows.map((r) => r.id))];
  const remeasure: string[] = [];
  let worst = 0; // 0：miss なし・1：2a が要る・2：2b が要る・3：stop-ask
  let stopReport = false;
  for (const id of ids) {
    let state: { result: 'pass' | 'miss'; level: MeasuredRow['afterHand'] } | undefined;
    let streak = 0;
    for (const r of rows.filter((x) => x.id === id).sort((a, b) => a.seq - b.seq)) {
      if (r.result === 'invalid') {
        streak += 1;
        continue;
      }
      streak = 0;
      if (state === undefined) state = { result: r.result, level: r.afterHand };
      else if (state.result === 'miss' && levelRank(r.afterHand) > levelRank(state.level)) state = { result: r.result, level: r.afterHand };
    }
    if (streak >= 3) stopReport = true;
    if (state === undefined) remeasure.push(id);
    else if (state.result === 'miss') worst = Math.max(worst, levelRank(state.level) + 1);
  }
  if (stopReport) return { next: 'stop-report', remeasure, screenOk: false };
  if (worst >= 3) return { next: 'stop-ask', remeasure, screenOk: false };
  if (worst === 2) return { next: '2b', remeasure, screenOk: false };
  if (worst === 1) return { next: '2a', remeasure, screenOk: false };
  if (remeasure.length > 0) return { next: '1', remeasure, screenOk: false };
  return { next: 'done', remeasure, screenOk: ids.length > 0 };
}

/**
 * ログ 2 行（形は `monitoring-design.md` の 4.1 のとおり。Build and Test の数える式（`cicd-pipeline.md` の 7.5）が前提にしている形）。
 * `label` は、S7 は `previews`（固定）・S8 は獲物の種類の id。2 行目の `low-seconds N of M below F fps (P prey)` は U8 と同じ頭で、`tail`・`valid`・`pass` をあとに足す。
 */
export function fpsLines(
  screen: 'S7' | 'S8',
  label: string,
  window: TallyWindow,
  preyCount: number,
  result: RunResult,
  lines: MeasureLines,
  build: 'release' | 'debug',
): [string, string] {
  const low = lowSecondsAt(window, lines.floorFps);
  const judged = judgedSeconds(window);
  const seconds = (window.durationMs / 1000).toFixed(1);
  // 判定した秒が 1 つもない窓は、`min` を `n/a` にする（-1.0 と読みまちがえない）。`valid no` の窓は、`pass` を `n/a` にする（参考で、合否に使わない。monitoring-design.md の 4.1）
  const min = judged === 0 ? 'n/a' : window.lowest1s.toFixed(1);
  const pass = !window.valid ? 'n/a' : result === 'pass' ? 'yes' : 'no';
  return [
    `[fps] ${screen} ${label} ${seconds}s average ${window.avgFps.toFixed(1)} fps min ${min} fps (${preyCount} prey) build ${build}`,
    `[fps] ${screen} ${label} ${seconds}s low-seconds ${low} of ${judged} below ${lines.floorFps} fps (${preyCount} prey) tail ${(window.tailMs / 1000).toFixed(1)}s valid ${window.valid ? 'yes' : 'no'} pass ${pass}`,
  ];
}

export type ParsedFpsLines = {
  screen: string;
  label: string;
  seconds: number;
  avgFps: number;
  /** 判定した秒が 1 つもない窓は null（`min n/a`） */
  lowest1s: number | null;
  build: string;
  lowSeconds: number;
  ofSeconds: number;
  floor: number;
  prey: number;
  tailSec: number;
  valid: boolean;
  /** `valid no` の窓は null（`pass n/a`。合否に使わない） */
  pass: boolean | null;
};

/** ログ 2 行を読む（形に合わなければ null）。測りの記録を写す道具が使う */
export function parseFpsLines(line1: string, line2: string): ParsedFpsLines | null {
  const a = /^\[fps\] (S7|S8) (\S+) ([\d.]+)s average (-?[\d.]+) fps min (-?[\d.]+|n\/a) fps \((\d+) prey\) build (release|debug)$/.exec(line1);
  const b = /^\[fps\] (S7|S8) (\S+) ([\d.]+)s low-seconds (\d+) of (\d+) below (\d+) fps \((\d+) prey\) tail ([\d.]+)s valid (yes|no) pass (yes|no|n\/a)$/.exec(line2);
  if (!a || !b || a[1] !== b[1] || a[2] !== b[2]) return null;
  return {
    screen: a[1],
    label: a[2],
    seconds: Number(a[3]),
    avgFps: Number(a[4]),
    lowest1s: a[5] === 'n/a' ? null : Number(a[5]),
    prey: Number(a[6]),
    build: a[7],
    lowSeconds: Number(b[4]),
    ofSeconds: Number(b[5]),
    floor: Number(b[6]),
    tailSec: Number(b[8]),
    valid: b[9] === 'yes',
    pass: b[10] === 'n/a' ? null : b[10] === 'yes',
  };
}
