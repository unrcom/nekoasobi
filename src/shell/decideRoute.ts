/**
 * 画面の振り分け（SD1。NFR5.1・NFR3.3・NFR5.7・NFR10.4）。1 つの純粋な関数で決める。
 * 保存・時計・ログに触れない。投げない。入力は、型の外の値（知らない値）が来ても、決めた形に倒す。
 *
 *   route = loading | unreadable | welcome | home         // home＝S2 とその先。遊びの流れも含む
 *   上から順に、当てはまった行で決める
 *    1 ready が false                                   -> loading
 *    2 playing が true                                  -> previous （遊び中は振り分けを変えない。WF8）
 *    3 readStatus が ok でない（unreadable・知らない値）   -> unreadable
 *    4 phase が not_started か gone                      -> welcome
 *    5 phase が pending・anonymous・linked               -> home
 *    6 phase が知らない値                                -> previous が loading なら unreadable。そうでなければ previous
 *
 * **S0（welcome）を出すのは、行 4 だけ**：読めていて（readStatus が ok）、phase が not_started か gone で、遊び中でない。
 */

export type Route = 'loading' | 'unreadable' | 'welcome' | 'home';

export type RouteInput = {
  ready: boolean;
  /** `'ok'` だけが「読めた」。ほかの値（unreadable・知らない値・なし）は、読めなかった（S0 にも S2 にも進まない側） */
  readStatus: unknown;
  /** 5 つの phase のどれか。ほかの値は「知らない値」（行 6） */
  phase: unknown;
  playing: boolean;
  previous: Route;
};

const ROUTES: readonly Route[] = ['loading', 'unreadable', 'welcome', 'home'];

export function decideRoute(input: RouteInput): Route {
  const previous: Route = ROUTES.includes(input.previous) ? input.previous : 'loading';
  if (input.ready !== true) return 'loading'; // 1
  if (input.playing === true) return previous; // 2
  if (input.readStatus !== 'ok') return 'unreadable'; // 3
  const phase = input.phase;
  if (phase === 'not_started' || phase === 'gone') return 'welcome'; // 4
  if (phase === 'pending' || phase === 'anonymous' || phase === 'linked') return 'home'; // 5
  return previous === 'loading' ? 'unreadable' : previous; // 6
}

/**
 * 行 2 のとき previous が loading・unreadable・welcome だったか（遊びに入れないはずの場面）。
 * 真のとき、振り分けは previous のままで、呼び手が警告 `play_outside_home` を 1 つ残す（SD8）。関数自身はログに触れない。
 */
export function isPlayOutsideHome(input: Pick<RouteInput, 'ready' | 'playing' | 'previous'>): boolean {
  return input.ready === true && input.playing === true && input.previous !== 'home';
}
