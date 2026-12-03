/**
 * U9 見本の状態の決め（LC5。PD1・4.5 の図）。純粋（`'worklet'`）。
 * phase：loading（用意している）・running（動いている）・stopped（止めた：S7 は 5 秒、S8 は押した）・hidden（見えないので休んでいる）・
 * still（動きを減らす。止まった絵）・error（描けなかった）。
 * `epoch` は、動いた時間を 0 に戻す印（また出た・動きを減らすがオフに戻った）。これが変わると、毎コマの仕事は古い知らせを捨て、時間を数え直す。
 * `token` は、最後に見た「また出た」の合図の数。
 */
export type PreviewPhase = 'loading' | 'running' | 'stopped' | 'hidden' | 'still' | 'error';

export type PreviewState = { phase: PreviewPhase; token: number; epoch: number };

export type PreviewInput = {
  /** 世界ができて、動きを減らす設定の答えも来た */
  ready: boolean;
  /** 世界を作れなかった・描けなかった */
  failed: boolean;
  reduceMotion: boolean;
  /** 見えている：画面が前に出ている ∧ アプリが前面 ∧ 行が画面の中 */
  visible: boolean;
  /** S7 の「また出た」の合図の数。S8 は渡さない（0 のまま） */
  token: number;
};

export function initialPreviewState(token = 0): PreviewState {
  'worklet';
  return { phase: 'loading', token, epoch: 0 };
}

const make = (prev: PreviewState, phase: PreviewPhase, token: number, resetRun: boolean): PreviewState => {
  'worklet';
  const epoch = resetRun ? prev.epoch + 1 : prev.epoch;
  return phase === prev.phase && token === prev.token && epoch === prev.epoch ? prev : { phase, token, epoch };
};

/** 動いたあと（また出た・動きを減らすがオフ）に、見えていれば動き、見えていなければ休む */
const runOrRest = (prev: PreviewState, input: PreviewInput, resetRun: boolean): PreviewState => {
  'worklet';
  return make(prev, input.visible ? 'running' : 'hidden', input.token, resetRun);
};

/** 入力が変わったときの次の状態。変わらないときは、同じ物を返す */
export function decidePreview(prev: PreviewState, input: PreviewInput): PreviewState {
  'worklet';
  if (prev.phase === 'error' || input.failed) return make(prev, 'error', input.token, false);
  if (!input.ready) return make(prev, 'loading', prev.phase === 'loading' ? prev.token : input.token, false);
  const again = input.token !== prev.token;
  if (prev.phase === 'loading') {
    if (input.reduceMotion) return make(prev, 'still', input.token, false);
    return runOrRest(prev, input, false);
  }
  if (input.reduceMotion) return make(prev, 'still', input.token, false);
  switch (prev.phase) {
    case 'still':
      return runOrRest(prev, input, true); // オフに戻った：0 秒から
    case 'stopped':
      // 止めたまま。S7 がまた出たときだけ、止めたあとも 5 秒を数え直す
      return again ? runOrRest(prev, input, true) : make(prev, 'stopped', input.token, false);
    case 'running':
      if (again) return runOrRest(prev, input, true);
      return input.visible ? prev : make(prev, 'hidden', input.token, false);
    case 'hidden':
      if (again) return runOrRest(prev, input, true);
      return input.visible ? make(prev, 'running', input.token, false) : prev; // 続きから
    default:
      return prev;
  }
}

/** S8 の見本を押した：動いている→止めた・止めた→動く（0 秒から）。ほかは何もしない（休んでいる見本は絵を出さない） */
export function pressPreview(prev: PreviewState): PreviewState {
  'worklet';
  if (prev.phase === 'running') return make(prev, 'stopped', prev.token, false);
  if (prev.phase === 'stopped') return make(prev, 'running', prev.token, true);
  return prev;
}

/** S7 の 5 秒たった知らせ（世代 `epoch` つき）。古い世代・動いていないときは捨てる */
export function timeUpPreview(prev: PreviewState, epoch: number): PreviewState {
  'worklet';
  if (epoch !== prev.epoch || prev.phase !== 'running') return prev;
  return make(prev, 'stopped', prev.token, false);
}

/** 毎コマの進め方：動いた時間を足し、止める時間に届いたか（`stopAfterMs` が null なら止めない）。負・数でない時間は足さない */
export function advancePreview(runMs: number, dtMs: number, stopAfterMs: number | null): { runMs: number; timeUp: boolean } {
  'worklet';
  const dt = typeof dtMs === 'number' && Number.isFinite(dtMs) && dtMs > 0 ? dtMs : 0;
  const next = runMs + dt;
  return { runMs: next, timeUp: stopAfterMs !== null && next >= stopAfterMs };
}
